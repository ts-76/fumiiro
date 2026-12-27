import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const cli = fileURLToPath(new URL("../../src/cli/index.ts", import.meta.url));
test("CLI sends effort, explains failures and never follows redirects", async (t) => {
  const seen = [];
  let reply;
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    seen.push([req.url, JSON.parse(body)]);
    res.writeHead(reply.status, reply.headers).end(reply.body);
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  const run = (...args) => {
    const child = promisify(execFile)(process.execPath, [cli, ...args], {
      env: {
        HOME: "/nonexistent",
        FUMIIRO_ENDPOINT: "http://127.0.0.1:" + server.address().port,
      },
    });
    child.child.stdin.end("文章だ。");
    return child;
  };
  const args = ["review", "--project", "demo", "--effort", "medium"];
  reply = { status: 200, body: JSON.stringify({ text: "文章です。" }) };
  assert.equal((await run(...args)).stdout, "文章です。\n");
  assert.deepEqual(seen.at(-1), [
    "/v1/review",
    { project: "demo", effort: "medium", text: "文章だ。" },
  ]);
  // Workers before 0.4.0 cannot refuse to overwrite a newer policy.
  const append = ["configure", "--project", "demo", "--append", "一文。"];
  reply = { status: 200, body: JSON.stringify({ instructions: "方針。" }) };
  await assert.rejects(run(...append), /Worker 0\.4\.0/);
  assert.equal(seen.at(-1)[0], "/v1/profile");
  reply = { status: 504, body: JSON.stringify({ error: "時間切れです。" }) };
  await assert.rejects(run(...args), /HTTP 504 時間切れです。/);
  reply = { status: 502 };
  await assert.rejects(run(...args), /HTTP 502\n/);
  const count = seen.length;
  reply = { status: 302, headers: { location: "/v1/elsewhere" } };
  await assert.rejects(run(...args), /cloudflared access login/);
  assert.equal(seen.length, count + 1);
  await assert.rejects(run("review", "--effort", "max"), /fumiiro login/);
  await assert.rejects(run("report", ...args.slice(1)), /fumiiro login/);
  assert.equal(seen.length, count + 1);
});
