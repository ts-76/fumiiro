import * as v from "valibot";

const item = v.object({
  id: v.number(),
  pairs: v.number(),
  lastRevision: v.number(),
  trainedAt: v.string(),
  validation: v.nullable(
    v.object({ correct: v.number(), total: v.number(), ties: v.number() }),
  ),
  tendencies: v.array(v.object({ label: v.string(), weight: v.number() })),
});
const result = v.object({
  text: v.string(),
  sources: v.optional(v.array(v.string()), []),
});
const responses = {
  session: v.object({ email: v.string() }),
  create: v.object({ project: v.string() }),
  undo: v.object({ removed: v.boolean() }),
  document: v.object({
    title: v.string(),
    body: v.string(),
    source: v.string(),
  }),
  projects: v.object({ projects: v.array(v.string()) }),
  profile: v.object({
    total: v.number(),
    pending: v.number(),
    instructions: v.string(),
    model: v.nullable(item),
  }),
  configure: v.object({ instructions: v.string() }),
  history: v.object({
    models: v.array(item),
    revisions: v.array(
      v.object({
        id: v.number(),
        chosen: v.string(),
        rejected: v.string(),
        reason: v.string(),
        recorded_at: v.string(),
      }),
    ),
  }),
  train: v.object({ model: item }),
  review: result,
  rewrite: result,
  prefer: v.object({ recorded: v.boolean(), informative: v.boolean() }),
  rank: v.object({
    ranking: v.array(v.object({ index: v.number(), score: v.number() })),
  }),
  "documents-list": v.object({
    documents: v.array(
      v.object({
        source: v.string(),
        id: v.string(),
        chunks: v.number(),
        indexed_at: v.string(),
      }),
    ),
  }),
  documents: v.object({ id: v.string() }),
  activate: v.object({ documents: v.number() }),
  search: v.object({
    examples: v.array(v.object({ source: v.string(), text: v.string() })),
  }),
};
export type Data<K extends keyof typeof responses> = v.InferOutput<
  (typeof responses)[K]
>;
export async function request<K extends keyof typeof responses>(
  key: K,
  input: object,
): Promise<Data<K>> {
  const r = await fetch("/v1/" + key, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
    redirect: "manual",
    credentials: "same-origin",
    cache: "no-store",
  });
  if (r.type === "opaqueredirect" || r.status === 401 || r.status === 403)
    throw new Error("Cloudflare Accessの認証を確認して再試行してください。");
  const json = await r.json().catch(() => null);
  if (!r.ok)
    throw Error(json?.error || "処理に失敗しました（" + r.status + "）");
  return v.parse(responses[key], json) as Data<K>;
}
export type Run = (job: () => Promise<unknown>) => Promise<void>;
export const dateTime = (utc: string) =>
  new Date(utc.replace(" ", "T") + "Z").toLocaleString("ja-JP", {
    dateStyle: "short",
    timeStyle: "short",
  });
