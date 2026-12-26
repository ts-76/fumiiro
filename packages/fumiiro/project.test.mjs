import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  symlinkSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { endpoint, sync } from "./project.mjs";
import { provision, unpack } from "./deploy.mjs";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { documentId } from "./document-id.mjs";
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
    'globalThis.fetch=()=>{throw Error("Unexpected network")}',
  );
  const call = (...args) =>
    execFileSync(
      process.execPath,
      [
        "--import",
        "./offline.mjs",
        fileURLToPath(new URL("./cli.mjs", import.meta.url)),
        ...args,
      ],
      { cwd, env: { HOME: cwd }, stdio: "pipe", encoding: "utf8" },
    );
  call("init", "--project", "demo", "--folder", "docs", "--published-only");
  assert.deepEqual(JSON.parse(call("sync", "--dry-run")).files, ["ok.md"]);
  symlinkSync(join(cwd, "docs/ok.md"), join(cwd, "docs/link.md"));
  assert.throws(() => call("sync", "--dry-run"), /symlink/);
  write(
    "fumiiro.jsonc",
    '{"project":"demo","endpoint":"https://untrusted.example"}',
  );
  assert.throws(() => call("review", "docs/ok.md"), /Invalid fumiiro.jsonc/);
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
  assert.equal(config.preview_urls, false);
});
test("invalid worker checksums and traversal are refused", async (t) => {
  const data = gzipSync(
    JSON.stringify(
      Object.fromEntries(
        [
          "../unwanted",
          "ssr/index.js",
          "client/index.html",
          "client/_headers",
          "migrations/0001_library.sql",
          "migrations/0002_feedback.sql",
          "migrations/0003_decisions.sql",
        ].map((k) => [k, "YQ=="]),
      ),
    ),
  );
  await assert.rejects(unpack(data, temp(t), "bad"), /checksum/);
  await assert.rejects(
    unpack(data, temp(t), createHash("sha256").update(data).digest("hex")),
    /Unexpected bundle path/,
  );
});
