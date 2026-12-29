import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { handleAuthorized } from "../../src/worker/index.ts";
const worker = { fetch: handleAuthorized };
import { sections } from "../../src/worker/library.ts";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    readFileSync(
      new URL("../../migrations/0001_library.sql", import.meta.url),
      "utf8",
    ),
  );
  db.exec(
    readFileSync(
      new URL("../../migrations/0002_feedback.sql", import.meta.url),
      "utf8",
    ),
  );
  db.exec("PRAGMA foreign_keys=ON");
  db.exec(
    readFileSync(
      new URL("../../migrations/0003_decisions.sql", import.meta.url),
      "utf8",
    ),
  );
  db.exec(
    readFileSync(
      new URL("../../migrations/0004_writing.sql", import.meta.url),
      "utf8",
    ),
  );
  db.exec(
    readFileSync(
      new URL("../../migrations/0005_outcome_skills.sql", import.meta.url),
      "utf8",
    ),
  );
  const store = new Map(),
    vectors = [],
    prompts = [];
  const env = {
    FUMIIRO_MODEL: "model",
    DB: {
      prepare(sql) {
        return {
          bind(...args) {
            const s = db.prepare(sql);
            return {
              raw: async () => s.all(...args).map(Object.values),
              run: () => ({ meta: s.run(...args) }),
              all: async () => ({ results: s.all(...args) }),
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
        headers: { "content-type": "application/json" },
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
        fileURLToPath(new URL("../../src/cli/index.ts", import.meta.url)),
        ...args,
        "--project",
        "demo",
      ],
      {
        cwd: dir,
        env: {
          FUMIIRO_ENDPOINT: "http://127.0.0.1:" + server.address().port,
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
  // Files sharing a name in two folders stay separate through the Worker.
  for (const folder of ["a", "b"]) {
    await mkdir(join(dir, folder));
    await writeFile(join(dir, folder, "index.md"), folder + "の試作です。");
  }
  await run("init", "--folder", "a", "--folder", "b", "--published-only");
  const settings = JSON.parse(
    await readFile(join(dir, "fumiiro.jsonc"), "utf8"),
  );
  delete settings.sources[0].frontmatter;
  await writeFile(join(dir, "fumiiro.jsonc"), JSON.stringify(settings));
  await run("sync", "--replace", "--yes");
  assert.deepEqual(
    JSON.parse(await run("documents-list"))
      .documents.map((d) => d.source)
      .sort(),
    ["a/index.md", "b/index.md"],
  );
  await rm(join(dir, "fumiiro.jsonc"));
  await run("sync", "--replace", "memo.md");
  assert.deepEqual(
    JSON.parse(await run("search", "試作")).examples.map((e) => e.source),
    ["memo.md"],
  );
  const { calls } = fakeAI(env);
  await run("prefer", "sample.txt", "memo.md");
  const plan = JSON.parse(await run("analyze", "--dry-run"));
  assert.equal(plan.total, 1);
  assert.equal(calls.length, 0);
  assert.equal(JSON.parse(await run("analyze", "--yes")).disposition, "style");
  assert.equal(
    JSON.parse(await run("decision", String(plan.ids[0]))).disposition,
    "style",
  );
  assert.equal(
    JSON.parse(await run("evaluate", "memo.md")).revisionIds.length,
    1,
  );
  assert.equal(JSON.parse(await run("cases", "memo.md")).edits.length, 1);
  assert.equal(JSON.parse(await run("polish", "memo.md")).selected, 0);
  assert.equal(
    JSON.parse(await run("decision", String(plan.ids[0]), "exclude"))
      .disposition,
    "exclude",
  );
  assert.equal(JSON.parse(await run("status")).pending, 0);
  assert.match(await run("context", "--markdown", "試作"), /memo.md/);
  assert.match(await run("profile", "--markdown"), /文体方針/);
  await run("configure", "結論から書く。");
  await run("configure", "--append", "一人称を減らさない。");
  await run("configure", "--purpose", "notice", "--append", "型に合わせる。");
  const profile = await run("profile", "--markdown");
  assert.match(profile, /> 結論から書く。\n> 一人称を減らさない。/);
  assert.match(profile, /## 用途 · notice\n> 型に合わせる。/);
  assert.equal(
    JSON.parse(
      await run(
        "feedback",
        "--purpose",
        "blog",
        "--skills",
        "yomiyasu,suiko",
        "doc-1",
        "plain",
        "accepted",
      ),
    ).recorded,
    true,
  );
  assert.equal(JSON.parse(await run("report")).outcomes[0].total, 1);
  assert.deepEqual(JSON.parse(await run("report")).outcomes[0].skills, [
    "suiko",
    "yomiyasu",
  ]);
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
          headers: { "content-type": "application/json" },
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
test("document preview is project scoped and stale edits cannot replace newer selections", async () => {
  const { call } = fixture();
  const project = "sources";
  const upload = async (source) =>
    (
      await (
        await call("documents", {
          project,
          source,
          title: source,
          body: "見本です。",
        })
      ).json()
    ).id;
  const a = await upload("a.md"),
    b = await upload("b.md");
  const apply = (ids, expected) => call("activate", { project, ids, expected });
  assert.equal((await apply([b, a], [])).status, 200);
  const list = await (await call("documents-list", { project })).json();
  assert.deepEqual(
    list.documents.map((d) => d.id),
    [b, a],
  );
  assert.equal(
    (await (await call("document", { project, id: a })).json()).body,
    "見本です。",
  );
  assert.equal(
    (await call("document", { project: "other", id: a })).status,
    404,
  );
  assert.equal((await apply([b], [b, a])).status, 200);
  assert.equal((await apply([a], [b, a])).status, 409);
  assert.equal((await call("document", { project, id: a })).status, 404);
  assert.equal((await apply([], [b])).status, 200);
  assert.equal((await apply([a], [])).status, 200);
});
test("new choices can be undone until training, opposite duplicates are refused", async () => {
  const { call } = fixture();
  const send = (action, input = {}) =>
    call(action, { project: "owner", ...input });
  const pair = { chosen: "採用です。", rejected: "採用だ。" };
  assert.equal((await send("create")).status, 200);
  assert.equal((await send("create")).status, 409);
  await send("prefer", pair);
  assert.equal(
    (await send("prefer", { chosen: pair.rejected, rejected: pair.chosen }))
      .status,
    409,
  );
  const latest = async () =>
    (await (await send("history")).json()).revisions[0].id;
  const pending = async () => (await (await send("profile")).json()).pending;
  assert.equal(await pending(), 1);
  assert.equal((await send("undo", { id: await latest() })).status, 200);
  assert.equal(await pending(), 0);
  await send("prefer", pair);
  await send("train");
  assert.equal(await pending(), 0);
  assert.equal((await send("undo", { id: await latest() })).status, 409);
});

function fakeAI(env) {
  const fallback = env.AI.run;
  const calls = [];
  const answers = {
    style: 0.95,
    correction: 0.01,
    meaning: 0.01,
    concise: 0.91,
  };
  env.AI.run = (model, input) => {
    if (!input.questions) return fallback(model, input);
    assert.equal(model, "@cf/cloudflare/" + input.model);
    calls.push({ model, state: JSON.parse(input.state) });
    return {
      answers: Object.fromEntries(
        Object.keys(input.questions).map((k) => [
          k,
          { type: "noul", noul: answers[k] ?? 0.5 },
        ]),
      ),
    };
  };
  return { answers, calls };
}

test("classification preview, review, manual decision, scoped retrieval and undo", async () => {
  const { call, env, prompts, vectors } = fixture();
  const { answers, calls } = fakeAI(env);
  const send = async (action, args = {}) => {
    const r = await call(action, { project: "one", ...args });
    assert.equal(r.status, 200, action);
    return r.json();
  };
  await send("prefer", { chosen: "試します。", rejected: "試す。" });
  await send("prefer", { chosen: "調べます。", rejected: "調べる。" });
  const plan = await send("analysis-plan");
  assert.equal(plan.total, 2);
  assert.deepEqual(calls, []);
  const [id, second] = plan.ids;
  assert.equal((await call("classify", { project: "else", id })).status, 404);
  assert.equal((await send("classify", { id })).disposition, "style");
  assert.equal((await send("classify", { id })).cached, true);
  assert.equal(calls.length, 1);
  answers.style = 0.55;
  assert.equal((await send("classify", { id: second })).disposition, "review");
  assert.equal(vectors.length, 1);
  assert.deepEqual((await send("analysis-plan")).review, [second]);
  assert.equal(
    (await send("decision", { id: second })).probabilities.style,
    0.55,
  );
  const text = "調べる。";
  assert.deepEqual((await send("cases", { project: "else", text })).edits, []);
  assert.equal((await send("cases", { text })).edits[0].id, id);
  await send("classify", { id: second, decision: "style" });
  assert.equal((await send("suggest")).proposal, "校正後");
  assert.equal((await send("profile")).instructions, "");
  await send("rewrite", { text });
  assert.equal(JSON.parse(prompts.at(-1)[1].content).修正事例.length, 2);
  const result = await send("evaluate", { text });
  assert.equal(result.model, "@cf/cloudflare/clef-2");
  assert.equal(result.revisionIds.length, 2);
  assert.equal(calls.at(-1).state.edits[0].after, "調べます。");
  const other = "@cf/cloudflare/clef-flash";
  assert.equal((await send("evaluate", { text, judge: other })).model, other);
  assert.equal(calls.at(-1).model, other);
  await send("classify", { id, decision: "exclude" });
  await send("undo", { id: second });
  assert.deepEqual((await send("cases", { text })).edits, []);
  assert.equal((await call("train", { project: "one" })).status, 409);
});
test("classification failure is retryable, corrections excluded on retraining", async () => {
  const { call, env } = fixture();
  const { answers } = fakeAI(env);
  const post = async (action, args = {}) =>
    call(action, { project: "retrain", ...args });
  for (const chosen of ["試します。", "試すよ。"])
    await post("prefer", { chosen, rejected: "試す。" });
  assert.equal((await (await post("train")).json()).model.pairs, 2);
  const {
    ids: [id, second],
  } = await (await post("analysis-plan")).json();
  const upsert = env.INDEX.upsert;
  env.INDEX.upsert = () => {
    throw Error("offline");
  };
  assert.equal((await post("classify", { id })).status, 502);
  env.INDEX.upsert = upsert;
  assert.equal((await (await post("analysis-plan")).json()).total, 2);
  await post("classify", { id });
  answers.correction = 0.9;
  assert.equal(
    (await (await post("classify", { id: second })).json()).disposition,
    "exclude",
  );
  assert.equal((await (await post("profile")).json()).model, null);
  assert.equal((await (await post("train")).json()).model.pairs, 1);
});

test("policies outrank tendencies and editors never overwrite newer text", async () => {
  const { call, prompts } = fixture();
  const send = (action, args = {}) => call(action, { project: "one", ...args });
  const configure = async (args) => (await send("configure", args)).status;
  await send("prefer", { chosen: "試します。", rejected: "試す。" });
  await send("train");
  assert.equal(await configure({ instructions: "一", expected: "" }), 200);
  assert.equal(await configure({ instructions: "二", expected: "" }), 409);
  assert.equal(await configure({ instructions: "二", expected: "一" }), 200);
  // The CLI replaces the text without a precondition.
  assert.equal(await configure({ instructions: "常体のままにする" }), 200);
  for (const [purpose, instructions, expected, status] of [
    ["notice", "型に合わせる", "", 200],
    ["notice", "別の内容", "", 409],
    ["blog", "問いかけを残す", "", 200],
    ["blog", "", "問いかけを残す", 200],
  ])
    assert.equal(await configure({ purpose, instructions, expected }), status);
  const profile = await (await send("profile")).json();
  assert.equal(profile.instructions, "常体のままにする");
  assert.deepEqual(profile.purposes, [
    { purpose: "notice", instructions: "型に合わせる" },
  ]);
  const other = await (await call("profile", { project: "two" })).json();
  assert.deepEqual(other.purposes, []);
  await send("review", { text: "試す。", purpose: "notice" });
  assert.match(
    prompts.at(-1)[0].content,
    /こちらを優先）：常体のままにする\n型に合わせる 内容を維持できる場合のみ参考にする傾向：敬体/,
  );
});

test("explicit outcomes are scoped, retries do not inflate rates and synthetic choices never count as human validation", async () => {
  const { call } = fixture();
  const send = (action, data = {}) =>
    call(action, { project: "test", ...data });
  const data = {
    eventId: "v1",
    purpose: "blog",
    variant: "with-context",
    outcome: "accepted",
  };
  assert.equal((await (await send("feedback", data)).json()).recorded, true);
  assert.equal((await (await send("feedback", data)).json()).recorded, false);
  assert.equal(
    (await send("feedback", { ...data, outcome: "edited" })).status,
    409,
  );
  assert.equal(
    (await send("feedback", { ...data, text: "private" })).status,
    400,
  );
  await send("feedback", { ...data, eventId: "v2", outcome: "edited" });
  const summary = async (project = "test") =>
    (await send("report", { project })).json();
  assert.equal((await summary("other")).outcomes.length, 0);
  assert.equal((await summary()).outcomes[0].unchangedRate, 0.5);
  const tagged = { ...data, eventId: "v3", skills: ["yomiyasu", "suiko"] };
  assert.equal((await (await send("feedback", tagged)).json()).recorded, true);
  assert.equal(
    (
      await (
        await send("feedback", { ...tagged, skills: ["suiko", "yomiyasu"] })
      ).json()
    ).recorded,
    false,
  );
  assert.equal(
    (await send("feedback", { ...tagged, skills: ["suiko"] })).status,
    409,
  );
  assert.equal(
    (await send("feedback", { ...tagged, skills: ["unknown"] })).status,
    400,
  );
  assert.equal((await summary()).outcomes.length, 2);
  await send("prefer", {
    chosen: "見本です。",
    rejected: "見本だ。",
    reason: "[synthetic:style-v3] test",
  });
  assert.equal((await summary()).comparison.available, false);
  for (let i = 0; i < 10; i++)
    await send("prefer", {
      chosen: i + "です。",
      rejected: i + "だ。",
      origin: i % 2 ? "manual" : "git",
    });
  await send("prefer", {
    chosen: "後日の見本です。",
    rejected: "後日の見本だ。",
    origin: "synthetic",
  });
  const result = await summary();
  assert.equal(result.comparison.synthetic, 1);
  assert.equal(result.comparison.total, 2);
  assert.equal(result.comparison.withHuman.correct, 2);
  assert.equal(result.origins.find((r) => r.origin === "synthetic").total, 2);
  assert.equal((await (await send("profile")).json()).model, null);
});
test("context is scoped and requires no text generation or tracking", async () => {
  const { call, prompts } = fixture();
  const args = { project: "test", purpose: "blog" };
  await call("configure", { ...args, instructions: "短い段落" });
  const query = async (purpose) =>
    (await call("context", { ...args, purpose, text: "紹介" })).json();
  assert.equal((await query("blog")).purposeInstructions, "短い段落");
  assert.equal((await query("sns")).purposeInstructions, "");
  assert.deepEqual(prompts, []);
  assert.deepEqual(
    (await (await call("report", { project: "test" })).json()).outcomes,
    [],
  );
});

test("writing migration preserves ambiguous prior origins", () => {
  const db = new DatabaseSync(":memory:");
  const migrate = (name) =>
    db.exec(
      readFileSync(
        new URL("../../migrations/" + name + ".sql", import.meta.url),
        "utf8",
      ),
    );
  migrate("0002_feedback");
  for (const reason of [
    "[synthetic:style-v3] note",
    "[git-reviewed] note",
    "note",
  ])
    db.prepare(
      "INSERT INTO revisions(project,chosen,rejected,reason,features) VALUES('a',?,'x',?,'[]')",
    ).run(reason, reason);
  migrate("0004_writing");
  assert.deepEqual(
    db
      .prepare("SELECT origin FROM revisions ORDER BY id")
      .all()
      .map((r) => r.origin),
    ["synthetic", "git", "unknown"],
  );
  db.close();
});
