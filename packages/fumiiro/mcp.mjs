const definitions = {
  projects: ["利用できるプロジェクトを一覧表示", []],
  profile: ["文体方針と選好モデルを取得", ["project"]],
  search: ["参考文を検索", ["project", "text"]],
  review: ["文体をレビュー", ["project", "text"]],
  rewrite: ["原稿を校正", ["project", "text"]],
  evaluate: ["Clef 2で原稿と文体の一致度を評価", ["project", "text"]],
  polish: ["校正案を3つ生成し原文と比較（複数回の推論）", ["project", "text"]],
  cases: ["類似する修正事例を検索", ["project", "text"]],
  suggest: ["文体方針を提案。保存はしない", ["project"]],
  "analysis-plan": ["未分類・要確認の修正IDを取得", ["project"]],
  decision: ["分類確率と修正ペアを取得", ["project", "id"]],
  classify: ["承認済みの修正1件を分類し検索用に保存", ["project", "id"]],
  rank: ["学習した好みで候補を順位付け", ["project", "candidates"]],
  history: ["採用・不採用と学習の履歴", ["project"]],
  prefer: [
    "本人が明示的に選んだ文章ペアを記録",
    ["project", "chosen", "rejected"],
  ],
  train: ["記録済みの選好からランキングモデルを学習", ["project"]],
};
const tools = Object.entries(definitions).map(
  ([name, [description, required]]) => ({
    name,
    description,
    annotations: {
      readOnlyHint: !["prefer", "train", "classify"].includes(name),
    },
    inputSchema: {
      type: "object",
      properties: Object.fromEntries(
        required.map((k) => [
          k,
          k === "id"
            ? { type: "integer", minimum: 1 }
            : k === "candidates"
              ? {
                  type: "array",
                  items: { type: "string" },
                  minItems: 2,
                  maxItems: 10,
                }
              : { type: "string" },
        ]),
      ),
      required,
      additionalProperties: false,
    },
  }),
);
export async function mcp(msg, invoke) {
  const id = msg?.id ?? null;
  const send = (body) =>
    Response.json(
      { jsonrpc: "2.0", id, ...body },
      { headers: { "Cache-Control": "no-store" } },
    );
  const error = (code, message) => send({ error: { code, message } });
  if (msg?.jsonrpc !== "2.0" || typeof msg.method !== "string")
    return error(-32600, "Invalid Request");
  if (msg.id === undefined) return new Response(null, { status: 202 });
  if (msg.method === "initialize") {
    const version = msg.params?.protocolVersion;
    return send({
      result: {
        protocolVersion: ["2025-11-25", "2025-06-18", "2025-03-26"].includes(
          version,
        )
          ? version
          : "2025-11-25",
        capabilities: { tools: {} },
        serverInfo: { name: "fumiiro", version: "1.0.0" },
      },
    });
  }
  if (msg.method === "ping") return send({ result: {} });
  if (msg.method === "tools/list") return send({ result: { tools } });
  if (msg.method !== "tools/call") return error(-32601, "Method not found");
  const { name, arguments: args = {} } = msg.params ?? {};
  const tool = tools.find((t) => t.name === name);
  if (
    !tool ||
    !args ||
    typeof args !== "object" ||
    Array.isArray(args) ||
    tool.inputSchema.required.some((k) => !(k in args)) ||
    Object.keys(args).some((k) => !tool.inputSchema.required.includes(k))
  )
    return error(-32602, "Invalid tool or arguments");
  const response = await invoke(name, args);
  return send({
    result: {
      isError: !response.ok,
      content: [
        {
          type: "text",
          text: (await response.text()) || "HTTP " + response.status,
        },
      ],
    },
  });
}
