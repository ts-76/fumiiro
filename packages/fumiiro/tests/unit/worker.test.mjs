import assert from "node:assert/strict";
import test from "node:test";
import worker, { handleAuthorized } from "../../src/worker/index.ts";

const call = (task, run, text = "文章だ。", denied = false) =>
  (denied ? worker.fetch : handleAuthorized)(
    new Request("https://example.org/v1/" + task, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    }),
    { FUMIIRO_MODEL: "model", AI: { run } },
  );
test("reject unauthorized, empty and oversized requests before inference", async () => {
  assert.equal((await call("review", null, "文章", true)).status, 401);
  assert.equal((await call("review", null, "")).status, 400);
  assert.equal((await call("review", null, "a".repeat(16001))).status, 413);
});
test("review and rewrite use separate instructions and support both response formats", async () => {
  const prompts = [];
  for (const task of ["review", "rewrite"]) {
    const response = await call(task, (model, input) => {
      assert.equal(model, "model");
      prompts.push(input.messages[0].content);
      assert.equal(input.messages[1].content, "文章だ。");
      return task === "review"
        ? { response: "案" }
        : { choices: [{ message: { content: "案" } }] };
    });
    assert.deepEqual(await response.json(), { text: "案", model: "model" });
  }
  assert.notEqual(prompts[0], prompts[1]);
});
test("do not return truncated output or upstream errors", async () => {
  assert.equal(
    (
      await call("rewrite", () => ({
        choices: [{ finish_reason: "length", message: { content: "途中" } }],
      }))
    ).status,
    502,
  );
  assert.equal(
    (
      await call("rewrite", () => {
        throw new Error("private");
      })
    ).status,
    502,
  );
});

test("MCP requires authorization and rejects cross-origin requests", async () => {
  for (const [headers, status] of [
    [{}, 401],
    [
      {
        origin: "https://other.example",
        authorization: "Bearer private-token",
      },
      403,
    ],
  ]) {
    const denied = await worker.fetch(
      new Request("https://example.org/mcp", { method: "POST", headers }),
      {},
    );
    assert.equal(denied.status, status);
  }
});

test("overview is protected and exposes only model names and index size", async () => {
  const req = () =>
    new Request("https://example.org/v1/overview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
  const env = {
    FUMIIRO_MODEL: "current",
    INDEX: { describe: async () => ({ vectorCount: 0, secret: "hidden" }) },
  };
  assert.equal((await worker.fetch(req(), env)).status, 401);
  const r = await handleAuthorized(req(), env);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), {
    judge: "@cf/cloudflare/clef-2",
    classifier: "@cf/cloudflare/clef-flash",
    generation: "current",
    embedding: "@cf/baai/bge-m3",
    vectors: 0,
  });
  env.INDEX.describe = async () => {
    throw Error("unavailable");
  };
  assert.equal(
    (await (await handleAuthorized(req(), env)).json()).vectors,
    null,
  );
});

test("a request can choose a Workers AI model and nothing else", async () => {
  const used = [];
  const request = (model) =>
    handleAuthorized(
      new Request("https://example.org/v1/review", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "文章だ。", model }),
      }),
      {
        FUMIIRO_MODEL: "@cf/qwen/qwen3.8-27b",
        AI: {
          run(name, { reasoning_effort }) {
            used.push([name, reasoning_effort]);
            return { response: "案" };
          },
        },
      },
    );
  assert.equal(
    (await (await request("@cf/example/other")).json()).model,
    "@cf/example/other",
  );
  await request();
  // The default model's reasoning level is not assumed for another model.
  assert.deepEqual(used, [
    ["@cf/example/other", undefined],
    ["@cf/qwen/qwen3.8-27b", "low"],
  ]);
  for (const model of ["https://example.org", "openai/gpt", "@cf/a/b/../c", ""])
    assert.equal((await request(model)).status, 400);
  assert.equal(used.length, 2);
});
test("Worker variables replace the scoring models", async () => {
  const r = await handleAuthorized(
    new Request("https://example.org/v1/overview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }),
    {
      FUMIIRO_MODEL: "a",
      FUMIIRO_JUDGE_MODEL: "b",
      FUMIIRO_CLASSIFIER_MODEL: "c",
    },
  );
  const { generation, judge, classifier } = await r.json();
  assert.deepEqual([generation, judge, classifier], ["a", "b", "c"]);
});
