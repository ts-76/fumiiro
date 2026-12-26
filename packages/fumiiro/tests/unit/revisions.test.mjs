import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { extract } from "../../src/cli/revisions.ts";

const old = "今回はこの設定を試してみたので紹介する。";
const next = "今回はこの設定を試してみたので紹介します。";
test("filters facts, links, fenced code, block movement and metadata", () => {
  assert.equal(extract(old, next).length, 1);
  for (const [a, b] of [
    ["20分", "30分"],
    ["できます", "できません"],
    ["`run`", "`dev`"],
    ["https://x", "https://y"],
  ]) {
    assert.deepEqual(extract(old + a, next + b), []);
  }
  assert.deepEqual(
    extract("~~~\n" + old + "\n~~~", "~~~\n" + next + "\n~~~"),
    [],
  );
  assert.deepEqual(extract(old + "\n" + next, next + "\n" + old), []);
});
function repo(t) {
  const cwd = mkdtempSync(join(tmpdir(), "fumiiro-revisions-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (program, ...args) =>
    execFileSync(program, args, { cwd, encoding: "utf8", stdio: "pipe" });
  const git = (...args) => run("git", ...args);
  git("init", "-b", "main");
  git("config", "user.email", "test@example.org");
  git("config", "user.name", "Test");
  git("config", "commit.gpgsign", "false");
  mkdirSync(join(cwd, "docs"));
  const commit = (s, pub = true) => {
    writeFileSync(
      join(cwd, "docs", "記事.md"),
      "---\npublished: " + pub + "\n---\n" + s + "\n",
    );
    git("add", "docs");
    git("commit", "-m", "edit");
  };
  const cli = (...args) =>
    run(
      process.execPath,
      fileURLToPath(new URL("../../src/cli/index.ts", import.meta.url)),
      "revisions",
      "--project",
      "test",
      "--folder",
      "docs",
      "--branch",
      "main",
      "--published-only",
      ...args,
    );
  const rows = () =>
    readFileSync(join(cwd, ".git/fumiiro/test/candidates.jsonl"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map(JSON.parse);
  return { cwd, cli, commit, rows, git };
}
test("hooks backfill public edits, preserve decisions and never send without authorization", (t) => {
  const { cwd, commit, cli, rows, git } = repo(t);
  commit(old, false);
  commit(next, false);
  commit(old);
  cli("install");
  assert.deepEqual(rows(), []);
  commit(next);
  assert.equal(rows().length, 1);
  const [r] = rows();
  assert.equal(r.status, "pending");
  assert.equal(r.chosen, next);
  assert.equal(r.rejected, old);
  cli("send");
  assert.equal(rows()[0].status, "pending");
  cli("skip", r.id);
  cli("collect");
  assert.equal(rows()[0].status, "skipped");
  cli("approve", r.id);
  assert.equal(rows()[0].status, "approved");
  git("commit", "--amend", "--no-edit");
  assert.equal(rows()[0].status, "approved");
  commit(next, false);
  assert.deepEqual(rows(), []);
  cli("uninstall");
  assert.equal(existsSync(join(cwd, ".git/hooks/post-commit")), false);
});
test("does not overwrite another hook", (t) => {
  const { cwd, commit, cli } = repo(t);
  commit(old);
  const path = join(cwd, ".git/hooks/post-merge");
  writeFileSync(path, "existing");
  assert.throws(() => cli("install"));
  assert.equal(readFileSync(path, "utf8"), "existing");
});

test("approve and send explicitly, retry safely and do not send twice", async (t) => {
  const { cwd, commit, cli, rows } = repo(t);
  commit(old);
  commit(next);
  cli("collect");
  const [pair] = rows();
  cli("approve", pair.id);
  const { spawn } = await import("node:child_process");
  const { once } = await import("node:events");
  const { createServer } = await import("node:http");
  const { text } = await import("node:stream/consumers");
  let count = 0;
  const server = createServer(async (req, res) => {
    const data = JSON.parse(await text(req));
    assert.equal(req.url, "/v1/prefer");
    assert.equal(data.chosen, next);
    assert.equal(data.rejected, old);
    assert.equal(data.project, "test");
    count++;
    res.writeHead(count === 1 ? 502 : 200);
    res.end("{}");
  });
  server.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  for (const expected of [1, 0, 0]) {
    const child = spawn(
      process.execPath,
      [
        fileURLToPath(new URL("../../src/cli/index.ts", import.meta.url)),
        "revisions",
        "--project",
        "test",
        "--folder",
        "docs",
        "--branch",
        "main",
        "--published-only",
        "send",
      ],
      {
        cwd,
        env: {
          ...process.env,
          FUMIIRO_ENDPOINT: "http://127.0.0.1:" + server.address().port,
        },
      },
    );
    assert.equal((await once(child, "close"))[0], expected);
    assert.equal(rows()[0].status, expected ? "approved" : "sent");
  }
  assert.equal(count, 2);
});
