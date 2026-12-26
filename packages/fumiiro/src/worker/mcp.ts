interface RpcRequest {
  id?: string | number;
  jsonrpc?: string;
  method?: string;
  params?: {
    _meta?: {
      "io.modelcontextprotocol/protocolVersion"?: string;
      "io.modelcontextprotocol/clientInfo"?: { name: string; version: string };
      "io.modelcontextprotocol/clientCapabilities"?: object;
    };
    uri?: string;
    protocolVersion?: string;
    name?: string;
    arguments?: Record<string, unknown>;
  };
}
import { catalog, skillNames } from "../shared/catalog.ts";
import { efforts } from "../shared/effort.ts";
import { resources, guide, manifests } from "./skills.ts";
import { version } from "../shared/release.ts";
const definitions: Record<string, [string, string[]]> = {
  recommend_skills: ["任意の外部スキルの導入先を案内。自動導入はしない", []],
  writing_guide: ["Fumiiroの執筆スキルを取得（Skills非対応のホスト用）", []],
  context: [
    "執筆前にテーマに近い文書・修正事例・文体方針を取得",
    ["project", "text"],
  ],
  report: ["出所別の履歴、採否集計、選好モデルの比較", ["project"]],
  feedback: [
    "本人が明示した採否だけを記録。同じeventIdは再利用しない",
    ["project", "eventId", "purpose", "variant", "outcome"],
  ],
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
      readOnlyHint: !["prefer", "train", "classify", "feedback"].includes(name),
    },
    inputSchema: {
      type: "object",
      properties: {
        ...([
          "context",
          "profile",
          "review",
          "rewrite",
          "polish",
          "evaluate",
        ].includes(name)
          ? { purpose: { type: "string", description: "用途別の方針名" } }
          : {}),
        ...(["review", "rewrite", "polish"].includes(name)
          ? {
              effort: {
                type: "string",
                enum: efforts,
                description:
                  "推論量。省略時は既定値。時間切れや急ぎの場合は low",
              },
            }
          : {}),
        ...(name === "writing_guide"
          ? {
              skill: {
                type: "string",
                enum: manifests.map((s) => s.frontmatter.name),
              },
            }
          : {}),
        ...(name === "feedback"
          ? {
              skills: {
                type: "array",
                items: { type: "string", enum: skillNames },
                maxItems: skillNames.length,
                uniqueItems: true,
              },
            }
          : {}),
        ...Object.fromEntries(
          required.map((k) => [
            k,
            k === "outcome"
              ? { type: "string", enum: ["accepted", "edited", "rejected"] }
              : k === "id"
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
      },
      required,
      additionalProperties: false,
    },
  }),
);
const current = "2026-07-28";
const earlierVersions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const supportedVersions = [current, ...earlierVersions];
const info = { name: "fumiiro", version };
const capabilities = {
  tools: {},
  resources: {},
  extensions: { "io.modelcontextprotocol/skills": {} },
};

export async function mcp(
  msg: RpcRequest,
  invoke: (name: string, args: Record<string, unknown>) => Promise<Response>,
  headers?: Headers,
) {
  const id = msg?.id ?? null;
  const meta = msg?.params?._meta;
  const requested =
    meta?.["io.modelcontextprotocol/protocolVersion"] ??
    headers?.get("mcp-protocol-version");
  const modern = requested === current;
  const send = (body: object, status = 200) =>
    Response.json(
      { jsonrpc: "2.0", id, ...body },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  const error = (code: number, message: string, status = 200, data?: unknown) =>
    send({ error: { code, message, data } }, status);
  const result = (values: object, cache = false) =>
    send({
      result: modern
        ? {
            resultType: "complete",
            ...(cache ? { ttlMs: 60000, cacheScope: "private" } : {}),
            ...values,
          }
        : values,
    });
  if (msg?.jsonrpc !== "2.0" || typeof msg.method !== "string")
    return error(-32600, "Invalid Request");
  if (requested && !supportedVersions.includes(requested))
    return error(-32022, "Unsupported protocol version", 400, {
      supported: supportedVersions,
      requested,
    });
  const { method, params = {} } = msg;
  if (!params || typeof params !== "object" || Array.isArray(params))
    return error(-32602, "Invalid params");
  if (
    headers?.has("mcp-protocol-version") &&
    meta?.["io.modelcontextprotocol/protocolVersion"] &&
    headers.get("mcp-protocol-version") !== requested
  )
    return error(-32020, "Header mismatch", 400);
  if (modern) {
    const client = meta?.["io.modelcontextprotocol/clientInfo"];
    if (
      headers &&
      (headers.get("mcp-protocol-version") !==
        meta?.["io.modelcontextprotocol/protocolVersion"] ||
        headers.get("mcp-method") !== method ||
        (method === "tools/call" && headers.get("mcp-name") !== params.name) ||
        (method === "resources/read" && headers.get("mcp-name") !== params.uri))
    )
      return error(-32020, "Header mismatch", 400);
    if (
      !client?.name ||
      !client?.version ||
      !meta?.["io.modelcontextprotocol/clientCapabilities"]
    )
      return error(-32602, "Missing client metadata");
  }
  if (msg.id === undefined) return new Response(null, { status: 202 });
  if (method === "initialize")
    return result({
      protocolVersion:
        params.protocolVersion &&
        earlierVersions.includes(params.protocolVersion)
          ? params.protocolVersion
          : earlierVersions[0],
      capabilities,
      serverInfo: info,
    });
  if (method === "server/discover")
    return result(
      {
        supportedVersions,
        capabilities,
        _meta: { ["io.modelcontextprotocol/serverInfo"]: info },
        instructions:
          "Use the fumiiro-writer skill for project-specific writing. On tool-only hosts call writing_guide.",
        ...(!modern
          ? { resultType: "complete", ttlMs: 60000, cacheScope: "private" }
          : {}),
      },
      true,
    );
  if (method === "ping") return result({});
  if (method === "skills/list") return result({ skills: manifests }, true);
  if (method === "skills/get") {
    const skill = manifests.find((s) => s.uri === params.uri);
    return skill ? result({ skill }, true) : error(-32602, "Unknown skill");
  }
  if (method === "resources/templates/list")
    return result({ resourceTemplates: [] }, true);
  if (method === "resources/list")
    return result(
      {
        resources: resources.map(({ uri, name, mimeType, text }) => ({
          uri,
          name,
          mimeType,
          size: new TextEncoder().encode(text).length,
        })),
      },
      true,
    );
  if (method === "resources/read") {
    const item = resources.find((r) => r.uri === params.uri);
    if (!item) return error(-32602, "Unknown resource");
    return result(
      {
        contents: [{ uri: item.uri, text: item.text, mimeType: item.mimeType }],
      },
      true,
    );
  }
  if (method === "tools/list") return result({ tools }, true);
  if (method !== "tools/call")
    return error(-32601, "Method not found", modern ? 404 : 200);
  const { name, arguments: args = {} } = params;
  const tool = tools.find((t) => t.name === name);
  if (
    !name ||
    !tool ||
    !args ||
    typeof args !== "object" ||
    Array.isArray(args) ||
    tool.inputSchema.required.some((k) => !Object.hasOwn(args, k)) ||
    Object.keys(args).some(
      (k) => !Object.hasOwn(tool.inputSchema.properties, k),
    )
  )
    return error(-32602, "Invalid tool or arguments");
  if (name === "recommend_skills")
    return result({
      content: [{ type: "text", text: JSON.stringify(catalog) }],
    });
  if (name === "writing_guide") {
    const text = guide(typeof args.skill === "string" ? args.skill : undefined);
    return text
      ? result({ content: [{ type: "text", text }] })
      : error(-32602, "Unknown skill");
  }
  const response = await invoke(name, args);
  return result({
    isError: !response.ok,
    content: [
      {
        type: "text",
        text: (await response.text()) || "HTTP " + response.status,
      },
    ],
  });
}
