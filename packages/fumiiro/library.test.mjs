import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.mjs";
import { sections } from "./library.mjs";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    readFileSync(
      new URL("./migrations/0001_library.sql", import.meta.url),
      "utf8",
    ),
  );
  db.exec(
    readFileSync(
      new URL("./migrations/0002_feedback.sql", import.meta.url),
      "utf8",
    ),
  );
  const store = new Map(),
    vectors = [],
    prompts = [];
  const env = {
    FUMIIRO_TOKEN: "test",
    FUMIIRO_MODEL: "model",
    DB: {
      prepare(sql) {
        return {
          bind(...args) {
            const s = db.prepare(sql);
            return {
              first: () => s.get(...args),
              run: () => ({ meta: s.run(...args) }),
              all: () => ({ results: s.all(...args) }),
            };
          },
        };
      },
    },
    DOCUMENTS: {
      put: (key, s) => store.set(key, s),
      get: (key) => new Response(store.get(key)),
    },
    INDEX: {
      upsert: (rows) => vectors.push(...rows),
      query: (_, opts) => ({
        matches: vectors.filter((v) => v.namespace === opts.namespace),
      }),
    },
    AI: {
      run(model, input) {
        if (model === "model") {
          prompts.push(input.messages);
          return { response: "校正後" };
        }
        assert.equal(model, "@cf/baai/bge-m3");
        return { data: input.text.map(() => Array(1024).fill(0.1)) };
      },
    },
  };
  const call = (path, data) =>
    worker.fetch(
      new Request("https://example.org/v1/" + path, {
        method: "POST",
        headers: { authorization: "Bearer test" },
        body: JSON.stringify(data),
      }),
      env,
    );
  return { call, prompts, vectors, env };
}
test("stage, activate and retrieve only current sources in the requested project", async () => {
  const { call, prompts, vectors } = fixture();
  const doc = {
    project: "letters",
    source: "a.txt",
    title: "連絡",
    body: "まず結論です。",
  };
  const upload = async (data) => (await call("documents", data)).json();
  const { id } = await upload(doc);
  assert.equal((await upload(doc)).cached, true);
  assert.equal(vectors.length, 1);
  const search = async (project) =>
    (await (await call("search", { project, text: "結論" })).json()).examples;
  assert.deepEqual(await search("letters"), []);
  assert.equal(
    (await call("activate", { project: "other", ids: [id] })).status,
    409,
  );
  assert.equal(
    (await call("activate", { project: "letters", ids: [id] })).status,
    200,
  );
  assert.deepEqual(await search("other"), []);
  const newer = await upload({ ...doc, body: "こんにちは。" });
  assert.equal(
    (await call("activate", { project: "letters", ids: [id, newer.id] }))
      .status,
    409,
  );
  assert.equal((await search("letters"))[0].text, doc.body);
  await call("activate", { project: "letters", ids: [newer.id] });
  assert.deepEqual(
    (await search("letters")).map((e) => e.text),
    ["こんにちは。"],
  );
  for (const task of ["review", "rewrite"]) {
    const result = await (
      await call(task, { project: "letters", text: "原稿" })
    ).json();
    assert.deepEqual(result.sources, ["a.txt"]);
    assert.deepEqual(JSON.parse(prompts.at(-1)[1].content), {
      参考文: ["こんにちは。"],
      原稿: "原稿",
    });
  }
});
test("reject missing project, invalid embeddings and interrupted uploads", async () => {
  const { call, env } = fixture();
  assert.equal((await call("search", { text: "x" })).status, 400);
  const doc = { project: "x", source: "x", title: "x", body: "文" };
  env.INDEX.upsert = () => {
    throw new Error("offline");
  };
  assert.equal((await call("documents", doc)).status, 502);
  env.AI.run = () => ({ data: [[1]] });
  assert.equal((await call("documents", doc)).status, 502);
});
test("plain text and Markdown are supported without required metadata", () => {
  assert.deepEqual(
    sections("文章。\n\n## 理由\n理由です。\n~~~ts\ncode\n~~~"),
    ["文章。", "## 理由\n理由です。"],
  );
  assert.equal(sections("文".repeat(3200)).length, 3);
});
test("CLI sync, search and rewrite with synthetic files over loopback", async (t) => {
  const { env, vectors } = fixture();
  const server = createServer(async (req, res) => {
    const r = await worker.fetch(
      new Request("http://localhost" + req.url, {
        method: req.method,
        headers: req.headers,
        body: await text(req),
      }),
      env,
    );
    res.writeHead(r.status);
    res.end(await r.text());
  });
  server.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const dir = await mkdtemp(join(tmpdir(), "fumiiro-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "sample.txt"), "お知らせです。");
  await writeFile(join(dir, "memo.md"), "# 議事録\n試作します。");
  const run = async (...args) => {
    const child = spawn(
      process.execPath,
      [
        fileURLToPath(new URL("./cli.mjs", import.meta.url)),
        ...args,
        "--project",
        "demo",
      ],
      {
        cwd: dir,
        env: {
          FUMIIRO_ENDPOINT: "http://127.0.0.1:" + server.address().port,
          FUMIIRO_TOKEN: "test",
        },
      },
    );
    const [[code], out, err] = await Promise.all([
      once(child, "close"),
      text(child.stdout),
      text(child.stderr),
    ]);
    assert.equal(code, 0, err);
    return out.trim();
  };
  await run("sync", "--dry-run", "sample.txt");
  assert.equal(vectors.length, 0);
  assert.equal(
    JSON.parse(await run("sync", "--replace", "sample.txt", "memo.md"))
      .documents,
    2,
  );
  assert.equal(JSON.parse(await run("search", "試作")).examples.length, 2);
  assert.equal(await run("rewrite", "sample.txt"), "校正後");
  await run("sync", "--replace", "memo.md");
  assert.deepEqual(
    JSON.parse(await run("search", "試作")).examples.map((e) => e.source),
    ["memo.md"],
  );
});

test("manual choice, idempotent training, temporal validation and project isolation", async () => {
  const { call, prompts, env } = fixture();
  const post = async (route, input = {}) => {
    const response = await call(route, { project: "demo", ...input });
    assert.equal(response.status, 200);
    return response.json();
  };
  await post("configure", { instructions: "先に結論" });
  const pair = { chosen: "そうです。", rejected: "そうだ。" };
  assert.equal((await post("prefer", pair)).recorded, true);
  assert.equal((await post("prefer", pair)).recorded, false);
  for (let i = 1; i < 10; i++)
    await post("prefer", { chosen: i + "です。", rejected: i + "だ。" });
  const { model } = await post("train");
  assert.equal(model.pairs, 10);
  assert.equal(model.validation.correct, 2);
  assert.equal((await post("train")).model.id, model.id);
  assert.equal((await post("history")).revisions.length, 10);
  assert.deepEqual((await post("projects")).projects, ["demo"]);
  assert.equal((await post("profile", { project: "other" })).model, null);
  const candidates = ["晴れだ。", "晴れです。"];
  assert.equal((await post("rank", { candidates })).ranking[0].index, 1);
  assert.equal(
    (await call("rank", { project: "other", candidates })).status,
    409,
  );
  await post("review", { text: "原稿" });
  assert.match(prompts.at(-1)[0].content, /先に結論.*敬体/);
  const rpc = async (method, params) =>
    worker
      .fetch(
        new Request("https://example.org/mcp", {
          method: "POST",
          headers: { authorization: "Bearer test" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        }),
        env,
      )
      .then((r) => r.json());
  assert.equal((await rpc("initialize", {})).result.serverInfo.name, "fumiiro");
  assert.equal(
    (
      await rpc("tools/call", {
        name: "rank",
        arguments: { project: "demo", candidates },
      })
    ).result.isError,
    false,
  );
  assert.equal(
    (await rpc("tools/call", { name: "activate" })).error.code,
    -32602,
  );
});
