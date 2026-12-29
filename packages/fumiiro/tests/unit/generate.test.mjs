import assert from "node:assert/strict";
import test from "node:test";
import { handleAuthorized } from "../../src/worker/index.ts";
import { polish } from "../../src/worker/polish.ts";
import { mcp } from "../../src/worker/mcp.ts";

const qwen = "@cf/qwen/qwen3.8-27b";
const call = (task, run, body = {}, model = "model") =>
  handleAuthorized(
    new Request("https://example.org/v1/" + task, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "文章だ。", ...body }),
    }),
    { FUMIIRO_MODEL: model, AI: { run } },
  );
const delta = (content, finish_reason = null) =>
  "data: " +
  JSON.stringify({ choices: [{ delta: { content }, finish_reason }] }) +
  "\n\n";
// Split into tiny chunks so lines and multibyte characters cross boundaries.
const stream = (text, size = 5) => {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size)
        controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  });
};
const silent = async (t, fn) => {
  const logs = [];
  t.mock.method(console, "error", (line) => logs.push(line));
  await fn();
  return logs.join("\n");
};

test("join a streamed answer without its reasoning", async () => {
  const reasoning =
    'data: {"choices":[{"delta":{"reasoning":"秘密の検討"}}]}\n\n';
  const response = await call("rewrite", (_, input) => {
    assert.equal(input.stream, true);
    return stream(
      ": ping\n\n" +
        reasoning +
        delta("校正した") +
        delta("文章です。") +
        delta("", "stop") +
        'data: {"response":"","usage":{}}\n\ndata: [DONE]\n\n',
    );
  });
  assert.deepEqual(await response.json(), {
    text: "校正した文章です。",
    model: "model",
  });
  const legacy = await call("rewrite", () =>
    stream('data: {"response":"案"}\r\n\r\ndata: [DONE]'),
  );
  assert.deepEqual(await legacy.json(), { text: "案", model: "model" });
});
test("reject streams that are cut off, truncated, empty or malformed", async (t) => {
  await silent(t, async () => {
    for (const body of [
      delta("途中"),
      delta("途中", "length") + "data: [DONE]\n\n",
      "data: [DONE]\n\n",
      delta("途中") + "data: {broken\n\n",
      delta("途中") + 'data: {"error":"private"}\n\n',
    ]) {
      const response = await call("rewrite", () => stream(body));
      assert.equal(response.status, 502);
      const { error } = await response.json();
      assert.ok(error);
      assert.doesNotMatch(error, /途中」|private/);
    }
  });
});
test("explain timeouts and capacity without exposing upstream messages", async (t) => {
  const logs = await silent(t, async () => {
    for (const [message, status, expected] of [
      ["3046: Request timeout 文章だ。", 504, /--effort low/],
      ["3040: busy 文章だ。", 503, /混み合って/],
      ["5000: 文章だ。", 502, /呼び出せません/],
    ]) {
      const response = await call("review", () => {
        throw Error(message);
      });
      assert.equal(response.status, status);
      const { error } = await response.json();
      assert.match(error, expected);
      assert.doesNotMatch(error, /文章だ|busy/);
    }
  });
  assert.match(logs, /"code":"3046"/);
  assert.doesNotMatch(logs, /文章だ/);
});
test("choose reasoning effort per task and let callers override it", async () => {
  const seen = async (task, body, model) => {
    let input;
    const run = (_, value) => ((input = value), { response: "案" });
    const response = await call(task, run, body, model);
    return response.ok ? (input.reasoning_effort ?? null) : response.status;
  };
  assert.equal(await seen("review", {}, qwen), "low");
  assert.equal(await seen("review", { effort: "medium" }, qwen), "medium");
  assert.equal(await seen("rewrite", {}, qwen), null);
  assert.equal(await seen("rewrite", { effort: "low" }, qwen), "low");
  assert.equal(await seen("review", {}, "other"), null);
  assert.equal(await seen("review", { effort: "max" }, qwen), 400);
});
test("polish passes effort on and stops before evaluation if nothing was generated", async (t) => {
  const context = { instructions: "", examples: [], edits: [], tendencies: [] };
  const calls = [];
  const env = {
    FUMIIRO_MODEL: "test",
    AI: {
      run(model, input) {
        calls.push([model, input.reasoning_effort]);
        throw Error("3046: Request timeout");
      },
    },
  };
  await silent(t, () =>
    assert.rejects(polish(env, context, "3件です。", null, "low"), {
      status: 504,
    }),
  );
  assert.deepEqual(calls, Array(3).fill(["test", "low"]));
});
test("MCP offers effort only on generating tools", async () => {
  const response = await mcp(
    { jsonrpc: "2.0", id: 1, method: "tools/list" },
    () => assert.fail(),
  );
  const { tools } = (await response.json()).result;
  assert.deepEqual(
    tools.filter((t) => t.inputSchema.properties.effort).map((t) => t.name),
    ["review", "rewrite", "polish"],
  );
});
