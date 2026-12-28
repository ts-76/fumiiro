import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  symlinkSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { endpoint, sync } from "../../src/cli/project.ts";
import { required } from "../../src/shared/release.ts";
import { provision, unpack } from "../../src/cli/deploy.ts";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { documentId } from "../../src/shared/document-id.ts";
function temp(t) {
  const root = mkdtempSync(join(tmpdir(), "fumiiro-privacy-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
test("init and dry-run are offline; hidden, excluded, scheduled and unpublished files stay local", (t) => {
  const cwd = temp(t);
  mkdirSync(join(cwd, "docs/drafts"), { recursive: true });
  const write = (file, value) => writeFileSync(join(cwd, file), value);
  const input = "---\npublished: true\n---\n本文";
  for (const file of ["ok.md", "drafts/a.md", ".private.md"])
    write("docs/" + file, input);
  write(
    "docs/future.md",
    input.replace("true", "true\npublished_at: 2030-01-01"),
  );
  write("docs/private.md", input.replace("true", "false"));
  write(
    "offline.mjs",
    'import net from "node:net";net.Socket.prototype.connect=()=>{throw Error("Unexpected network")};globalThis.fetch=net.Socket.prototype.connect',
  );
  const call = (...args) =>
    execFileSync(
      process.execPath,
      [
        "--import",
        "./offline.mjs",
        fileURLToPath(new URL("../../src/cli/index.ts", import.meta.url)),
        ...args,
      ],
      { cwd, env: { HOME: cwd }, stdio: "pipe", encoding: "utf8" },
    );
  call("init", "--project", "demo", "--folder", "docs", "--published-only");
  assert.deepEqual(JSON.parse(call("sync", "--dry-run")).files, ["docs/ok.md"]);
  symlinkSync(join(cwd, "docs/ok.md"), join(cwd, "docs/link.md"));
  assert.throws(() => call("sync", "--dry-run"), /symlink/);
  write(
    "fumiiro.jsonc",
    '{"project":"demo","endpoint":"https://untrusted.example"}',
  );
  assert.throws(() => call("review", "docs/ok.md"), /Invalid fumiiro.jsonc/);
});
test("sync tells folders apart by path and renames only identical documents", async (t) => {
  const cwd = temp(t);
  const write = (path, value) => {
    mkdirSync(join(cwd, path, ".."), { recursive: true });
    writeFileSync(join(cwd, path), value);
  };
  const cli = (...args) =>
    execFileSync(
      process.execPath,
      [
        fileURLToPath(new URL("../../src/cli/index.ts", import.meta.url)),
        ...args,
      ],
      { cwd, env: { HOME: cwd }, stdio: "pipe", encoding: "utf8" },
    );
  const files = (...args) =>
    JSON.parse(cli("sync", "--dry-run", ...args)).files.sort();
  for (const path of [
    "articles/index.md",
    "articles/drafts/x.md",
    "notes/index.md",
    "notes/changed.md",
  ])
    write(path, "---\npublished: true\n---\n" + path);
  cli(
    "init",
    "--project",
    "demo",
    "--published-only",
    "--folder",
    "articles",
    "--folder",
    "notes/",
    "--folder",
    "notes",
  );
  const config = JSON.parse(readFileSync(join(cwd, "fumiiro.jsonc"), "utf8"));
  assert.deepEqual(config.sources[0].include, [
    "articles/**/*.md",
    "notes/**/*.md",
  ]);
  const all = ["articles/index.md", "notes/changed.md", "notes/index.md"];
  assert.deepEqual(files(), all);
  assert.deepEqual(files("--project", "demo", "notes/index.md"), [all[2]]);
  assert.deepEqual(files("--project", "other", "notes/index.md"), ["index.md"]);
  // The same file selected by two sources is not a duplicate.
  config.sources.push({ include: ["notes/*.md"] });
  write("fumiiro.jsonc", JSON.stringify(config));
  assert.deepEqual(files(), all);
  // Existing settings keep identifying documents by filename.
  delete config.paths;
  write("fumiiro.jsonc", JSON.stringify(config));
  assert.throws(() => files(), /Duplicate filename: index\.md.*"paths": true/);
  assert.throws(
    () => cli("revisions", "--folder", "a", "--folder", "b", "list"),
    /fumiiro revisions/,
  );

  const previous = [process.cwd(), process.env.FUMIIRO_ENDPOINT];
  process.chdir(cwd);
  process.env.FUMIIRO_ENDPOINT = "http://127.0.0.1:8977";
  t.after(() => {
    process.chdir(previous[0]);
    if (previous[1]) process.env.FUMIIRO_ENDPOINT = previous[1];
    else delete process.env.FUMIIRO_ENDPOINT;
  });
  const project = "demo";
  const stored = (source, path) =>
    documentId({
      project,
      source,
      title: source,
      body: readFileSync(path, "utf8"),
    });
  let docs = [
    { source: "index.md", id: await stored("index.md", all[0]) },
    { source: "changed.md", id: "other-content" },
  ];
  let uploads = 0;
  const post = async (action, data) => {
    if (action === "documents-list") return { documents: docs };
    if (action === "documents") {
      uploads++;
      const id = await documentId(data);
      names.set(id, data.source);
      return { id };
    }
    assert.deepEqual(
      data.expected,
      docs.map((d) => d.id),
    );
    docs = data.ids.map((id) => ({ id, source: names.get(id) }));
  };
  const names = new Map(docs.map((d) => [d.id, d.source]));
  const run = (replace) =>
    sync({
      project,
      paths: true,
      sources: [config.sources[0]],
      files: [],
      yes: true,
      replace,
      post,
    });
  const active = () => docs.map((d) => d.source).sort();
  await run();
  assert.deepEqual(active(), [
    "articles/index.md",
    "changed.md",
    ...all.slice(1),
  ]);
  await run();
  assert.equal(uploads, 3);
  await run(true);
  assert.deepEqual(active(), all);
});
test("origin cannot contain credentials, paths, or remote HTTP", () => {
  for (const url of [
    "https://foo:pass@server.example",
    "https://test.example/sub",
    "http://example.org",
    "https://example.org/?x=1",
  ])
    assert.throws(() => endpoint(url));
});
test("incremental sync skips unchanged content and retains remote-only documents", async (t) => {
  const cwd = temp(t),
    file = join(cwd, "sample.md");
  const previous = process.env.FUMIIRO_ENDPOINT;
  process.env.FUMIIRO_ENDPOINT = "http://127.0.0.1:8977";
  t.after(() => {
    if (previous) process.env.FUMIIRO_ENDPOINT = previous;
    else delete process.env.FUMIIRO_ENDPOINT;
  });
  let docs = [{ source: "remote.md", id: "remote" }],
    uploads = 0;
  const post = async (action, data) => {
    if (action === "documents-list") return { documents: docs };
    if (action === "documents") {
      uploads++;
      return { id: await documentId(data) };
    }
    assert.equal(action, "activate");
    assert.deepEqual(
      data.expected,
      docs.map((d) => d.id),
    );
    assert.equal(data.ids[0], "remote");
    docs = [docs[0], { source: "sample.md", id: data.ids[1] }];
  };
  for (const body of ["one", "one", "two"]) {
    writeFileSync(file, body);
    await sync({ project: "demo", files: [file], yes: true, post });
  }
  assert.equal(uploads, 2);
});
test("self-hosting sets owner-only Access before storage and upgrades reuse all bindings", async () => {
  const state = {
    account: "a".repeat(32),
    name: "studio",
    email: "test@example.org",
  };
  const created = [];
  const request = async (url, body) => {
    const path = url.split(state.account + "/")[1];
    if (body) created.push(path);
    if (path === "access/apps")
      assert.equal(body.policies[0].include[0].email.email, state.email);
    return {
      "workers/subdomain": { subdomain: "demo" },
      "workers/scripts": state.version ? [{ id: "studio" }] : [],
      "workers/scripts/studio/settings": {
        bindings: [
          { name: "DB", id: state.db },
          { name: "DOCUMENTS", bucket_name: state.bucket },
          { name: "INDEX", index_name: state.index },
        ],
      },
      "access/organizations": { auth_domain: "demo.cloudflareaccess.com" },
      "access/apps": { id: "app", aud: "aud" },
      "access/apps/app": {
        type: "self_hosted",
        domain: "studio.demo.workers.dev",
        aud: "aud",
      },
      "access/apps/app/policies": [
        { decision: "allow", include: [{ email: { email: state.email } }] },
      ],
      "d1/database": { uuid: "db" },
    }[path];
  };
  const config = await provision(state, request, () => {});
  assert.deepEqual(created, [
    "access/apps",
    "d1/database",
    "r2/buckets",
    "vectorize/v2/indexes",
  ]);
  state.version = "previous";
  created.length = 0;
  assert.deepEqual(await provision(state, request, () => {}), config);
  assert.equal(created.length, 0);
  assert.equal(config.previewUrls, false);
});
test("invalid worker checksums and traversal are refused", async (t) => {
  const data = gzipSync(
    JSON.stringify(
      Object.fromEntries(["../unwanted", ...required].map((k) => [k, "YQ=="])),
    ),
  );
  await assert.rejects(unpack(data, temp(t), "bad"), /checksum/);
  await assert.rejects(
    unpack(data, temp(t), createHash("sha256").update(data).digest("hex")),
    /Unexpected bundle path/,
  );
});
