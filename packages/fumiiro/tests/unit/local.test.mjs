import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const cli = fileURLToPath(new URL("../../src/cli/index.ts", import.meta.url));

// One synthetic server stands in for the Worker, Ollama and oMLX.
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), "fumiiro-models-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const seen = [];
  const replies = new Map();
  const load = { now: 0, most: 0 };
  const server = createServer(async (req, res) => {
    load.most = Math.max(load.most, ++load.now);
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const request = {
      path: req.url,
      body: raw ? JSON.parse(raw) : undefined,
      authorization: req.headers.authorization,
    };
    seen.push(request);
    const reply = replies.get(req.url);
    const {
      status = 200,
      body = "",
      cut,
    } = typeof reply === "function"
      ? reply(request)
      : (reply ?? { status: 404 });
    await new Promise((resolve) => setTimeout(resolve, 10));
    load.now--;
    res.writeHead(status);
    // Split bytes so lines and multibyte characters cross chunk boundaries.
    const bytes = Buffer.from(
      typeof body === "string" ? body : JSON.stringify(body),
    );
    for (let i = 0; i < bytes.length; i += 7)
      res.write(bytes.subarray(i, i + 7));
    if (cut) setTimeout(() => res.destroy(), 20);
    else res.end();
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const file = join(home, ".config/fumiiro/models.jsonc");
  return {
    seen,
    replies,
    load,
    origin,
    file,
    configure(value) {
      mkdirSync(join(home, ".config/fumiiro"), { recursive: true });
      writeFileSync(
        file,
        typeof value === "string" ? value : JSON.stringify(value),
      );
    },
    run(args, input = "文章だ。", env = {}) {
      const child = promisify(execFile)(process.execPath, [cli, ...args], {
        cwd: home,
        env: { HOME: home, FUMIIRO_ENDPOINT: origin, ...env },
      });
      child.child.stdin.end(input);
      return child;
    },
  };
}
const ndjson = (...events) => ({
  body: events.map((e) => JSON.stringify(e) + "\n").join(""),
});
const ollama = (content) =>
  ndjson(
    { message: { thinking: "検討" }, done: false },
    { message: { content: content.slice(0, 2) }, done: false },
    { message: { content: content.slice(2) }, done: false },
    { message: { content: "" }, done: true, done_reason: "stop" },
  );
const sse = (...events) => ({
  body:
    ": keep-alive\n\n" +
    events.map((e) => "data: " + JSON.stringify(e) + "\n\n").join("") +
    "data: [DONE]\n\n",
});
const delta = (delta, finish_reason = null) => ({
  choices: [{ delta, finish_reason }],
});
const context = {
  instructions: "丁寧に。",
  model: { tendencies: [{ label: "感嘆符", weight: 0.5 }] },
  weights: [0, 0, 0, 0, 0, 0, 0, 0],
  documents: [{ source: "a.md", text: "手本です。" }],
  edits: [{ id: 3, before: "だ", after: "です" }],
};

test("Ollama reviews a draft without contacting the Worker", async (t) => {
  const f = await fixture(t);
  f.configure({
    generation: { provider: "ollama", model: "demo", url: f.origin + "/" },
  });
  f.replies.set("/api/chat", ollama("指摘はありません。"));
  assert.equal((await f.run(["review"])).stdout, "指摘はありません。\n");
  assert.deepEqual(
    f.seen.map((r) => r.path),
    ["/api/chat"],
  );
  const { messages, ...body } = f.seen[0].body;
  assert.deepEqual(body, {
    model: "demo",
    stream: true,
    truncate: false,
    shift: false,
    options: { num_ctx: 32768 },
  });
  assert.equal(messages[1].content, "文章だ。");

  f.configure({
    generation: {
      provider: "ollama",
      model: "demo",
      url: f.origin,
      effort: "none",
      contextLength: 8192,
    },
  });
  await f.run(["review"]);
  assert.equal(f.seen.at(-1).body.think, false);
  assert.equal(f.seen.at(-1).body.options.num_ctx, 8192);
  await f.run(["review", "--effort", "high"]);
  assert.equal(f.seen.at(-1).body.think, "high");
});

test("oMLX uses references but the Worker only sees the search text", async (t) => {
  const f = await fixture(t);
  f.configure({
    generation: {
      provider: "omlx",
      model: "demo",
      url: f.origin + "/v1",
      apiKeyEnv: "LOCAL_KEY",
    },
  });
  f.replies.set("/v1/context", { body: context });
  f.replies.set(
    "/v1/chat/completions",
    sse(
      delta({ reasoning_content: "検討" }),
      delta({ content: "<think>検討</think>\n文章" }),
      delta({ content: "です。" }, "stop"),
    ),
  );
  const args = ["rewrite", "--project", "demo", "--purpose", "blog"];
  const long = "あ".repeat(4000) + "秘密。";
  await assert.rejects(f.run(args, long), /LOCAL_KEY/);
  const { stdout, stderr } = await f.run(args, long, { LOCAL_KEY: "k" });
  assert.equal(stdout, "文章です。\n");
  assert.match(stderr, /a\.md/);
  const [worker, local] = f.seen.slice(-2);
  assert.deepEqual(worker.body, {
    project: "demo",
    purpose: "blog",
    text: "あ".repeat(4000),
  });
  assert.equal(worker.authorization, undefined);
  assert.equal(local.authorization, "Bearer k");
  assert.equal(local.body.reasoning_effort, undefined);
  assert.match(local.body.messages[0].content, /丁寧に。.*感嘆符を増やす/);
  const input = JSON.parse(local.body.messages[1].content);
  assert.deepEqual(input.参考文, ["手本です。"]);
  assert.equal(input.原稿, long);
  await f.run([...args, "--effort", "low"], "文。", { LOCAL_KEY: "k" });
  assert.equal(f.seen.at(-1).body.reasoning_effort, "low");
});

test("polish generates and scores locally, one request at a time", async (t) => {
  const f = await fixture(t);
  const both = {
    generation: { provider: "ollama", model: "demo", url: f.origin },
    judge: { provider: "ollama", model: "clef-2", url: f.origin },
  };
  f.configure(both);
  f.replies.set("/v1/context", { body: context });
  const drafts = ["4件だ。", "3件です。", "3件だよ。"];
  f.replies.set("/api/chat", () => ollama(drafts.shift()));
  f.replies.set("/v1/systemone", ({ body }) => {
    assert.equal(body.model, "clef-2");
    assert.equal("truncate" in body, false);
    const { draft } = JSON.parse(body.state);
    const noul = draft === "3件です。" ? 0.97 : 0.7;
    return {
      body: {
        answers: Object.fromEntries(
          Object.keys(body.questions).map((k) => [k, { type: "noul", noul }]),
        ),
      },
    };
  });
  const args = ["polish", "--project", "demo"];
  const result = JSON.parse((await f.run(args, "3件だ。")).stdout);
  assert.equal(result.text, "3件です。");
  assert.equal(result.selected, 2);
  assert.deepEqual(result.options[0].rejected, ["numbers"]);
  assert.deepEqual(result.revisionIds, [3]);
  assert.equal(f.load.most, 1);
  assert.equal(f.seen.filter((r) => r.path === "/v1/context").length, 1);
  assert.ok(!f.seen.some((r) => r.path === "/v1/polish"));

  const score = JSON.parse(
    (await f.run(["evaluate", "--project", "demo"], "3件です。")).stdout,
  );
  assert.equal(score.score, 97);
  assert.equal(score.preference, 0);

  // Without the judge, the draft would have to leave this computer.
  const count = f.seen.length;
  f.configure({ generation: both.generation });
  await assert.rejects(f.run(args), /generation と judge の両方/);
  assert.equal(f.seen.length, count);

  f.configure(both);
  f.replies.set("/v1/context", { body: { ...context, weights: undefined } });
  await assert.rejects(f.run(args), /Worker 0\.6\.0/);
});

test("local failures are reported instead of returning partial text", async (t) => {
  const f = await fixture(t);
  const local = { provider: "ollama", model: "demo", url: f.origin };
  f.configure({ generation: local });
  const part = { message: { content: "途中" }, done: false };
  const end = { message: { content: "" }, done: true, done_reason: "length" };
  for (const [reply, message] of [
    [ndjson(part, end), /途中で終わりました/],
    [ndjson(part, { error: "runner stopped" }), /runner stopped/],
    [ndjson(part), /途中で切れました/],
    [{ ...ndjson(part), cut: true }, /途中で切れました/],
    [{ body: "<html>" }, /途中で切れました/],
    [{ status: 400, body: { error: "prompt is too long" } }, /too long/],
    [{ status: 401, body: { error: { message: "no key" } } }, /401 no key/],
    [{ status: 302 }, /HTTP 302/],
  ]) {
    f.replies.set("/api/chat", reply);
    await assert.rejects(f.run(["rewrite"]), (error) => {
      assert.match(error.stderr, message);
      assert.equal(error.stdout, "");
      return true;
    });
  }
  const count = f.seen.length;
  await assert.rejects(f.run(["review"], "あ".repeat(16001)), /16,000/);
  assert.equal(f.seen.length, count);
  f.configure({ generation: { ...local, url: "http://127.0.0.1:1" } });
  await assert.rejects(f.run(["review"]), /Ollama .*接続できません/);
});

test("models saves settings, keeps comments and checks the server", async (t) => {
  const f = await fixture(t);
  f.replies.set("/api/tags", { body: { models: [{ name: "demo:latest" }] } });
  f.replies.set("/v1/models", { body: { data: [{ id: "other" }] } });
  const show = async (...args) =>
    JSON.parse((await f.run(["models", ...args])).stdout);
  assert.equal((await show()).generation.provider, "workers-ai");
  assert.equal(existsSync(f.file), false);
  const set = ["set", "generation", "ollama", "demo", "--url", f.origin];
  assert.equal((await show(...set)).generation.status, "利用できます");
  assert.equal(statSync(f.file).mode & 0o777, 0o600);

  f.configure(`{
  // 手元のMac
  "generation": { "provider": "ollama", "model": "old", "contextLength": 8192, "url": "${f.origin}" },
}`);
  const { generation } = await show("set", "generation", "ollama", "demo");
  assert.equal(generation.contextLength, 8192);
  assert.equal(generation.url, f.origin);
  const judge = ["set", "judge", "omlx", "clef", "--url", f.origin + "/v1"];
  assert.deepEqual((await show(...judge)).judge.available, ["other"]);
  const saved = readFileSync(f.file, "utf8");
  assert.match(saved, /手元のMac/);

  for (const args of [
    ["set", "generation", "unknown", "demo"],
    ["set", "generation", "openai-compatible", "demo"],
    ["set", "generation", "workers-ai", "demo"],
    ["set", "generation", "ollama", "demo", "--url", "file:///etc"],
    ["set", "other", "ollama", "demo"],
    ["reset", "other"],
  ])
    await assert.rejects(show(...args));
  assert.equal(readFileSync(f.file, "utf8"), saved);
  assert.equal((await show("reset", "judge")).judge.provider, "workers-ai");
  assert.match(readFileSync(f.file, "utf8"), /手元のMac/);
  assert.equal((await show("reset")).generation.provider, "workers-ai");

  for (const generation of [
    { provider: "omlx", model: "a", contextLength: 8192 },
    { provider: "ollama", model: "a", apiKey: "secret" },
    { provider: "ollama", model: "a", apiKeyEnv: "sk-secret" },
    { provider: "ollama", model: "a", effort: "max" },
    { provider: "ollama", model: "a", url: "http://a:b@example.org" },
  ]) {
    f.configure({ generation });
    await assert.rejects(show(), /models\.jsonc/);
  }
});

test("Workers AI models are requested and older Workers are noticed", async (t) => {
  const f = await fixture(t);
  const model = "@cf/example/writer";
  f.configure({ generation: { provider: "workers-ai", model } });
  f.replies.set("/v1/review", { body: { text: "案", model } });
  assert.equal((await f.run(["review"])).stderr, "");
  assert.equal(f.seen.at(-1).body.model, model);
  f.replies.set("/v1/review", { body: { text: "案" } });
  assert.match((await f.run(["review"])).stderr, /0\.6\.0/);
  f.configure({});
  assert.equal((await f.run(["review"])).stderr, "");
  assert.equal("model" in f.seen.at(-1).body, false);
});

test("projects override each role and fall back to the shared settings", async (t) => {
  const f = await fixture(t);
  f.replies.set("/api/tags", { body: { models: [] } });
  f.replies.set("/api/chat", ollama("案です。"));
  f.replies.set("/v1/context", { body: context });
  const show = async (...args) =>
    JSON.parse((await f.run(["models", ...args])).stdout);
  const set = (model, ...args) =>
    show("set", "generation", "ollama", model, "--url", f.origin, ...args);
  f.configure("{\n  // 共通\n}");
  await set("shared");
  assert.equal((await set("own", "--project", "blog")).project, "blog");
  await show("set", "judge", "ollama", "clef", "--url", f.origin);
  assert.match(readFileSync(f.file, "utf8"), /共通/);

  const used = async (...args) => {
    await f.run(["review", ...args]);
    return f.seen.at(-1).body.model;
  };
  assert.equal(await used("--project", "blog"), "own");
  assert.equal(await used("--project", "other"), "shared");
  // Names inherited by every object are not settings.
  assert.equal(await used("--project", "constructor"), "shared");
  assert.equal(await used(), "shared");
  const blog = await show("--project", "blog");
  assert.equal(blog.judge.model, "clef");

  // fumiiro.jsonc selects a project but cannot carry a connection.
  const settings = join(dirname(f.file), "../../fumiiro.jsonc");
  writeFileSync(settings, '{"project":"blog"}');
  assert.equal(await used(), "own");
  assert.equal((await show()).generation.model, "own");
  assert.equal((await set("shared")).generation.model, "shared");
  writeFileSync(settings, '{"project":"blog","models":{}}');
  await assert.rejects(show(), /Invalid fumiiro\.jsonc/);
  rmSync(settings);

  await show("reset", "generation", "--project", "blog");
  assert.equal(await used("--project", "blog"), "shared");
  await set("own", "--project", "blog");
  await show("reset", "--project", "blog");
  assert.equal(await used("--project", "blog"), "shared");
  await show("reset", "--project", "absent");
  await assert.rejects(show("--project", "a/b"), /Invalid project name/);

  for (const projects of [
    [],
    { blog: { other: {} } },
    { "a/b": {} },
    { blog: { generation: { provider: "ollama" } } },
  ]) {
    f.configure({ projects });
    await assert.rejects(show(), /models\.jsonc/);
  }
});
