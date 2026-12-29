import test from "node:test";
import assert from "node:assert/strict";
import { assess, decide, judgeModel } from "../../src/worker/clef.ts";
import { polish, changedParts } from "../../src/worker/polish.ts";
import { mcp } from "../../src/worker/mcp.ts";
const context = { instructions: "", examples: [], edits: [], tendencies: [] };
test("reject malformed model probabilities instead of guessing a score", async () => {
  for (const value of [
    undefined,
    "0.9",
    false,
    NaN,
    -1,
    1.1,
    { type: "score", noul: 1 },
  ]) {
    await assert.rejects(
      decide(
        { AI: { run: () => ({ answers: { a: value } }) } },
        judgeModel({}),
        {},
        { a: "question" },
      ),
      /Invalid decision/,
    );
  }
  const r = await assess(
    {
      AI: { run: () => ({ answers: { clear: 0.5, natural: 1, concise: 0 } }) },
    },
    context,
    "文章",
  );
  assert.equal(r.score, 50);
  assert.equal("voice" in r.probabilities, false);
});
test("polish filters deterministic and semantic changes before ranking, preserves original on ties", async () => {
  const original = "3件です。";
  let candidates = ["4件です。", "3件ではありません。", "3件あります。"];
  const env = {
    FUMIIRO_MODEL: "test",
    AI: {
      run(model, input) {
        if (model === "test") return { response: candidates.shift() };
        const { draft } = JSON.parse(input.state);
        assert.notEqual(draft, "4件です。");
        return {
          answers: {
            clear: draft === original ? 0.3 : 1,
            concise: 0.9,
            natural: 0.9,
            preserved: draft.includes("ません") ? 0.2 : 0.96,
            restrained: 0.95,
          },
        };
      },
    },
  };
  const r = await polish(env, context, original, null);
  assert.equal(r.selected, 3);
  assert.equal(r.text, "3件あります。");
  assert.deepEqual(r.options[0].rejected, ["numbers"]);
  assert.deepEqual(r.options[1].rejected, ["meaning"]);
  candidates = [original, original, "3件ではありません。"];
  assert.equal((await polish(env, context, original, null)).selected, 0);
  for (const [s, key] of [
    ["# 見出し", "headings"],
    ["https://example.org", "urls"],
    ["`cli run`", "code"],
    ["~~~js\ncode\n~~~", "code"],
    ["---\ntitle: a\n---", "metadata"],
  ])
    assert.ok(changedParts(s, s.replace(/[a-z見]/, "X")).includes(key));
});
test("MCP classification is marked writable and cannot override human decisions", async () => {
  const rpc = async (method, params) =>
    (
      await mcp({ id: 1, jsonrpc: "2.0", method, params }, () =>
        Response.json({ ok: true }),
      )
    ).json();
  const {
    result: { tools },
  } = await rpc("tools/list");
  assert.equal(
    tools.find((t) => t.name === "classify").annotations.readOnlyHint,
    false,
  );
  assert.equal(
    tools.find((t) => t.name === "evaluate").annotations.readOnlyHint,
    true,
  );
  assert.equal(
    (
      await rpc("tools/call", {
        name: "classify",
        arguments: { project: "one", id: 1, decision: "style" },
      })
    ).error.code,
    -32602,
  );
});
