import assert from "node:assert/strict";
import test from "node:test";
import worker from "./worker.mjs";

const call = (task, run, text = "文章だ。", token = "test") =>
  worker.fetch(
    new Request("https://example.org/v1/" + task, {
      method: "POST",
      headers: { authorization: "Bearer " + token },
      body: JSON.stringify({ text }),
    }),
    { FUMIIRO_TOKEN: "test", FUMIIRO_MODEL: "model", AI: { run } },
  );
test("reject unauthorized, empty and oversized requests before inference", async () => {
  assert.equal((await call("review", null, "文章", "wrong")).status, 401);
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
    assert.deepEqual(await response.json(), { text: "案" });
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
