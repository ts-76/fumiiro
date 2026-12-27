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
const responses = {
  overview: v.object({
    judge: v.optional(v.string()),
    classifier: v.optional(v.string()),
    generation: v.nullable(v.string()),
    embedding: v.nullable(v.string()),
    vectors: v.nullable(v.number()),
  }),
  session: v.object({ email: v.string() }),
  document: v.object({
    title: v.string(),
    body: v.string(),
    source: v.string(),
  }),
  projects: v.object({ projects: v.array(v.string()) }),
  report: v.object({
    origins: v.array(v.object({ origin: v.string(), total: v.number() })),
    outcomes: v.array(
      v.object({
        month: v.string(),
        purpose: v.string(),
        variant: v.string(),
        skills: v.array(v.string()),
        accepted: v.number(),
        edited: v.number(),
        rejected: v.number(),
        unchangedRate: v.number(),
      }),
    ),
    comparison: v.variant("available", [
      v.object({ available: v.literal(false), human: v.number() }),
      v.object({
        available: v.literal(true),
        total: v.number(),
        syntheticOnly: v.object({ correct: v.number() }),
        withHuman: v.object({ correct: v.number() }),
      }),
    ]),
  }),
  profile: v.object({
    total: v.number(),
    pending: v.number(),
    analyzed: v.optional(v.number()),
    examples: v.optional(v.number()),
    uncertain: v.optional(v.number()),
    instructions: v.string(),
    purposes: v.array(
      v.object({ purpose: v.string(), instructions: v.string() }),
    ),
    model: v.nullable(item),
  }),
  configure: v.object({ instructions: v.string() }),
  history: v.object({
    models: v.array(item),
    revisions: v.array(
      v.object({
        id: v.number(),
        disposition: v.optional(
          v.nullable(v.picklist(["style", "review", "exclude"])),
        ),
        chosen: v.string(),
        rejected: v.string(),
        origin: v.string(),
        reason: v.string(),
        recorded_at: v.string(),
      }),
    ),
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
export const dateTime = (utc: string) =>
  new Date(utc.replace(" ", "T") + "Z").toLocaleString("ja-JP", {
    dateStyle: "short",
    timeStyle: "short",
  });
