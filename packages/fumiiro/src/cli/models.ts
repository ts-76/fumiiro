import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  applyEdits,
  modify,
  parse,
  visit,
  type Edit,
  type ParseError,
} from "jsonc-parser";
import { efforts } from "../shared/effort.ts";
import { home, validName, write } from "./project.ts";

// Connections belong to this computer, never to fumiiro.jsonc: a cloned
// repository must not be able to choose where drafts are sent.
const name = "models.jsonc";
export const file = join(home, name);
export const roles = ["generation", "judge"] as const;
export type Role = (typeof roles)[number];

// Ollama limits the context per request only in its own API. The others speak
// the OpenAI protocol and set the context when the server loads a model.
export const providers = {
  "workers-ai": { label: "Workers AI" },
  ollama: { label: "Ollama", url: "http://127.0.0.1:11434" },
  omlx: { label: "oMLX", url: "http://127.0.0.1:8000/v1" },
  "openai-compatible": { label: "OpenAI互換サーバー" },
} as const;
export type Provider = keyof typeof providers;
export interface Connection {
  provider: Provider;
  model: string;
  url?: string;
  apiKeyEnv?: string;
  effort?: string;
  contextLength?: number;
}
export type Local = Connection & { url: string };
export type Models = Partial<Record<Role, Connection>>;

const invalid = (role: string, detail: string) =>
  Error(file + " の " + role + ": " + detail);

function check(role: Role, value: unknown, path: string): Connection {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw invalid(path, "設定の形式が正しくありません。");
  const { provider, model, url, apiKeyEnv, effort, contextLength, ...rest } =
    value as Record<string, unknown>;
  if (typeof provider !== "string" || !Object.hasOwn(providers, provider))
    throw invalid(
      path,
      "provider は " + Object.keys(providers).join("、") + " から選びます。",
    );
  if (Object.keys(rest).length)
    throw invalid(path, "使えない項目です: " + Object.keys(rest).join("、"));
  if (typeof model !== "string" || !model.trim())
    throw invalid(path, "model にモデル名を指定してください。");
  const local = provider !== "workers-ai";
  // Refuse settings that would otherwise be ignored without notice.
  if (!local && (url ?? apiKeyEnv ?? effort) !== undefined)
    throw invalid(path, "workers-ai で使えるのは model だけです。");
  if (!local && !/^@(?:cf|hf)\/[\w.-]+\/[\w.-]+$/.test(model))
    throw invalid(path, "model は @cf/ か @hf/ で始まる名前です。");
  if (
    effort !== undefined &&
    (role !== "generation" ||
      !["none", ...efforts].some((level) => level === effort))
  )
    throw invalid(
      path,
      "effort は generation だけに none、" +
        efforts.join("、") +
        " で指定します。",
    );
  if (
    contextLength !== undefined &&
    (provider !== "ollama" ||
      role !== "generation" ||
      !Number.isSafeInteger(contextLength) ||
      Number(contextLength) < 2048)
  )
    throw invalid(
      path,
      "contextLength は ollama の generation だけに2048以上の整数で指定します。",
    );
  if (
    apiKeyEnv !== undefined &&
    (typeof apiKeyEnv !== "string" || !/^[A-Za-z_]\w*$/.test(apiKeyEnv))
  )
    throw invalid(path, "apiKeyEnv にはキーではなく環境変数の名前を書きます。");
  const preset = providers[provider as Provider];
  const address = url ?? ("url" in preset ? preset.url : undefined);
  if (local && !validUrl(address))
    throw invalid(
      path,
      "url に接続先を http:// か https:// で指定してください。",
    );
  return {
    ...(value as Connection),
    ...(local && { url: (address as string).replace(/\/+$/, "") }),
  };
}
function validUrl(value: unknown) {
  if (typeof value !== "string" || !URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    ["http:", "https:"].includes(url.protocol) &&
    !(url.username || url.password || url.search || url.hash)
  );
}

interface Settings extends Models {
  projects?: Record<string, Models>;
}
const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const read = () => (existsSync(file) ? readFileSync(file, "utf8") : "{}");
function section(value: unknown, path: string, extra: string[] = []): Models {
  if (!isObject(value))
    throw invalid(path || "全体", "設定の形式が正しくありません。");
  const allowed: string[] = [...roles, ...extra];
  const unknown = Object.keys(value).filter((k) => !allowed.includes(k));
  if (unknown.length)
    throw invalid(
      path || "全体",
      "使える項目は " + allowed.join("、") + " です: " + unknown.join("、"),
    );
  return Object.fromEntries(
    roles
      .filter((role) => value[role] !== undefined)
      .map((role) => [role, check(role, value[role], path + role)]),
  );
}
function validate(body: string): Settings {
  const errors: ParseError[] = [];
  const data = parse(body, errors, { allowTrailingComma: true });
  if (errors.length) throw Error(file + " をJSONとして読み取れません。");
  const shared = section(data, "", ["projects"]);
  const { projects = {} } = data;
  if (!isObject(projects))
    throw invalid("projects", "設定の形式が正しくありません。");
  return {
    ...shared,
    projects: Object.fromEntries(
      Object.entries(projects).map(([project, value]) => {
        if (!validName(project))
          throw invalid(
            "projects",
            "プロジェクト名が正しくありません: " + project,
          );
        return [project, section(value, "projects." + project + ".")];
      }),
    ),
  };
}
// Each role falls back to the shared setting on its own.
export function models(project?: string): Models {
  const { projects = {}, ...shared } = validate(read());
  return project !== undefined && Object.hasOwn(projects, project)
    ? { ...shared, ...projects[project] }
    : shared;
}

export function isLocal(connection?: Connection): connection is Local {
  return !!connection && connection.provider !== "workers-ai";
}

// jsonc-parser leaves a stray comma when it removes the entry before one.
function dropTrailingCommas(body: string) {
  const edits: Edit[] = [];
  let comma: number | undefined;
  const clear = () => {
    comma = undefined;
  };
  visit(
    body,
    {
      onSeparator: (character, offset) => {
        comma = character === "," ? offset : undefined;
      },
      onObjectProperty: clear,
      onObjectEnd: () => {
        if (comma !== undefined)
          edits.push({ offset: comma, length: 1, content: "" });
        clear();
      },
    },
    { allowTrailingComma: true },
  );
  return applyEdits(body, edits);
}

// Edit in place to keep comments and the other entries.
function edit(path: string[], change: (current: unknown) => unknown) {
  const body = dropTrailingCommas(read());
  let current: unknown = parse(body);
  for (const key of path)
    current =
      isObject(current) && Object.hasOwn(current, key)
        ? current[key]
        : undefined;
  const next = change(current);
  const edited =
    next === undefined && current === undefined
      ? body
      : applyEdits(
          body,
          modify(body, path, next, {
            formattingOptions: { insertSpaces: true, tabSize: 2 },
          }),
        );
  validate(edited);
  write(name, edited.trimEnd() + "\n");
}
const scope = (project?: string) =>
  project === undefined ? [] : ["projects", project];
export function set(role: Role, value: Connection, project?: string) {
  edit([...scope(project), role], (current) =>
    isObject(current) && current.provider === value.provider
      ? { ...current, ...value }
      : value,
  );
}
export function reset(role?: Role, project?: string) {
  if (role) edit([...scope(project), role], () => undefined);
  else if (project !== undefined) edit(scope(project), () => undefined);
  else for (const r of roles) edit([r], () => undefined);
}
