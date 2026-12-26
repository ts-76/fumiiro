import {
  readFileSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { catalog } from "../../src/shared/catalog.ts";
import { inspectSkill } from "../../src/cli/skills-cli.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { parse } from "yaml";
import worker, { handleAuthorized } from "../../src/worker/index.ts";

const protocol = "2026-07-28",
  prefix = "io.modelcontextprotocol/";
const _meta = {
  [prefix + "protocolVersion"]: protocol,
  [prefix + "clientInfo"]: { name: "test", version: "1" },
  [prefix + "clientCapabilities"]: {},
};
function request(method, params = {}, extra = {}) {
  const name =
    method === "resources/read"
      ? params.uri
      : method === "tools/call"
        ? params.name
        : undefined;
  return new Request("https://test.invalid/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "mcp-protocol-version": protocol,
      "mcp-method": method,
      ...(name ? { "mcp-name": name } : {}),
      ...extra,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params: { _meta, ...params },
    }),
  });
}
async function rpc(method, params) {
  const r = await handleAuthorized(request(method, params), {});
  const data = await r.json();
  assert.equal(data.error, undefined);
  assert.equal(data.result.resultType, "complete");
  return data.result;
}
test("MCP skill manifest and bytes agree and contain no user data", async () => {
  const discover = await rpc("server/discover");
  assert.deepEqual(discover.capabilities.extensions[prefix + "skills"], {});
  assert.ok(discover.supportedVersions.includes(protocol));
  const { skills } = await rpc("skills/list");
  assert.deepEqual(
    skills.map((s) => s.frontmatter.name),
    ["fumiiro-writer", "fumiiro-reviewer", "fumiiro-learner"],
  );
  const list = await rpc("resources/list");
  assert.equal(list.resources.length, 6);
  for (const entry of skills) {
    const { uri, frontmatter, resources } = entry;
    assert.deepEqual((await rpc("skills/get", { uri })).skill, entry);
    const fallback = await rpc("tools/call", {
      name: "writing_guide",
      arguments: { skill: frontmatter.name },
    });
    for (const resource of resources) {
      const [{ text }] = (await rpc("resources/read", { uri: resource.uri }))
        .contents;
      const file = resource.uri.slice("skill://".length);
      assert.equal(
        text,
        readFileSync(
          new URL("../../../../skills/" + file, import.meta.url),
          "utf8",
        ),
      );
      assert.ok(fallback.content[0].text.includes(text));
      assert.equal(resource.size, Buffer.byteLength(text));
      assert.equal(
        resource.digest,
        "sha256:" + createHash("sha256").update(text).digest("hex"),
      );
      if (resource.uri === uri)
        assert.deepEqual(parse(text.split("---")[1]), frontmatter);
      assert.ok(!text.includes("articles-for-zenn"));
    }
  }
});
test("reject unknown URIs, untrusted origins, absent authentication and mismatched headers", async () => {
  for (const method of ["skills/get", "resources/read"]) {
    const req = request(method, { uri: "skill://fumiiro-writer/../secrets" });
    assert.equal(
      (await (await handleAuthorized(req, {})).json()).error.code,
      -32602,
    );
  }
  assert.equal((await worker.fetch(request("skills/list"), {})).status, 401);
  assert.equal(
    (
      await worker.fetch(
        request("skills/list", {}, { origin: "https://other.invalid" }),
        {},
      )
    ).status,
    403,
  );
  const mismatch = await handleAuthorized(
    request("skills/list", {}, { "mcp-method": "tools/call" }),
    {},
  );
  assert.equal(mismatch.status, 400);
  assert.equal((await mismatch.json()).error.code, -32020);
  assert.equal((await handleAuthorized(request("unknown"), {})).status, 404);
});
test("recommendations expose metadata only and work on tool-only hosts", async () => {
  const response = await handleAuthorized(
    new Request("https://test.invalid/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "recommend_skills" },
      }),
    }),
    {},
  );
  const items = JSON.parse((await response.json()).result.content[0].text);
  assert.deepEqual(items, catalog);
  assert.ok(items.every((item) => item.optional && !item.instructions));
  const { tools } = await rpc("tools/list");
  assert.ok(
    !tools.find((t) => t.name === "rewrite").inputSchema.properties.editor,
  );
});
test("inspect local files separately without executing external programs", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "fumiiro-skills-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { PATH: dir },
    inspect = () =>
      inspectSkill(
        catalog.find((s) => s.name === "suiko"),
        dir,
        dir,
        env,
      );
  assert.deepEqual(inspect(), { installed: false, cli: false });
  const root = join(dir, ".agents", "skills", "suiko");
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "SKILL.md"), "");
  assert.deepEqual(inspect(), { installed: true, cli: false });
  writeFileSync(
    join(dir, process.platform === "win32" ? "suiko.exe" : "suiko"),
    "#!/bin/sh\nexit 1",
    { mode: 0o755 },
  );
  assert.deepEqual(inspect(), { installed: true, cli: true });
});
