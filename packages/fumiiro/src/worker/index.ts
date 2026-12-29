import type { Action, Operation, Env, Inference } from "./types.ts";
import type { PreferenceOperation } from "./preferences.ts";
import type { Effort } from "../shared/effort.ts";
import { accessIdentity } from "./access.ts";
import { classifierModel, judgeModel, assess } from "./clef.ts";
import { compose, evidence } from "../shared/prompt.ts";
import { generate, GenerationError } from "./generate.ts";
import { plan, classify, cases, suggest } from "./cases.ts";
import { polish, preference } from "./polish.ts";
import {
  actions,
  preferences,
  profile,
  preferenceWeights,
} from "./preferences.ts";
import { mcp } from "./mcp.ts";
import { safeParse } from "valibot";
import { schemas } from "./validation.ts";
import {
  embeddingModel,
  documentBody,
  stage,
  activate,
  search,
} from "./library.ts";
// Finding issues needs less reasoning than rewriting in the author's voice.
// Only the default model is known to accept this level.
const reviewEffort: Record<string, Effort> = { "@cf/qwen/qwen3.8-27b": "low" };

export default {
  async fetch(request: Request, env: Env) {
    if (
      request.headers.has("origin") &&
      request.headers.get("origin") !== new URL(request.url).origin
    )
      return new Response(null, { status: 403 });
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const identity = await accessIdentity(request, env);
    if (!identity) return new Response(null, { status: 401 });
    return handleAuthorized(request, env, identity);
  },
};
export async function handleAuthorized(
  request: Request,
  env: Env,
  identity: { email: string },
) {
  const path = new URL(request.url).pathname;
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return new Response(null, { status: 415 });
  if (path === "/v1/overview") {
    let vectors = null;
    try {
      const info = await env.INDEX?.describe();
      vectors =
        info?.vectorCount ??
        (info as { vectorsCount?: number })?.vectorsCount ??
        null;
    } catch {
      // Index metadata is optional. Never block the document list on it.
    }
    return Response.json(
      {
        judge: judgeModel(env),
        classifier: classifierModel(env),
        generation: env.FUMIIRO_MODEL ?? null,
        embedding: env.INDEX ? embeddingModel : null,
        vectors,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  if (path === "/v1/session")
    return Response.json(identity, {
      headers: { "Cache-Control": "no-store" },
    });
  if (Number(request.headers.get("content-length")) > 1_200_000)
    return new Response(null, { status: 413 });
  const input = await request.json().catch(() => null);
  if (path === "/mcp")
    return mcp(
      input,
      (name, args) => invoke("/v1/" + name, args, env),
      request.headers,
    );
  return invoke(path, input, env);
}
function isPreference(op: Operation): op is PreferenceOperation {
  return actions.some((action) => action === op.action);
}
async function invoke(path: string, raw: unknown, env: Env): Promise<Response> {
  const key = path.slice(4);
  if (!path.startsWith("/v1/") || !Object.hasOwn(schemas, key))
    return new Response(null, { status: 404 });
  const actionKey = key as Action;
  const drafting = key === "review" || key === "rewrite";
  const parsed = safeParse(schemas[actionKey], raw);
  if (!parsed.success) {
    const oversized =
      (drafting || key === "search") &&
      raw &&
      typeof raw === "object" &&
      "text" in raw &&
      typeof raw.text === "string" &&
      raw.text.length > 16000;
    return Response.json(
      { error: "入力内容を確認してください。" },
      { status: oversized ? 413 : 400 },
    );
  }
  // Valibot validates the payload with the schema selected by the route.
  const op = { action: actionKey, input: parsed.output } as Operation;
  try {
    if (isPreference(op))
      return env.DB
        ? await preferences(env.DB, op)
        : new Response(null, { status: 503 });
    const { action, input } = op;
    if (
      (!drafting || input.project !== undefined) &&
      (!env.DB || !env.DOCUMENTS || !env.INDEX)
    )
      return new Response("Library bindings required", { status: 503 });
    const project = input.project;
    if (action === "analysis-plan") return await plan(env, input.project);
    if (action === "decision" || action === "classify")
      return await classify(env, input, action === "decision");
    if (action === "suggest") return await suggest(env, input.project);
    const respond = (data: unknown) =>
      Response.json(data, { headers: { "Cache-Control": "no-store" } });
    if (action === "cases")
      return respond({ edits: await cases(env, input.project, input.text) });
    if (action === "document")
      return await documentBody(env, input.project, input.id);
    if (action === "documents") return await stage(env, input);
    if (action === "activate")
      return await activate(env, input.project, input.ids, input.expected);
    const examples = project ? await search(env, project, input.text) : [];
    if (action === "search")
      return Response.json(
        { examples },
        { headers: { "Cache-Control": "no-store" } },
      );
    const style = project
      ? await profile(env.DB, project, input.purpose)
      : null;
    const edits = project ? await cases(env, project, input.text) : [];
    if (action === "context")
      return respond({ ...style, documents: examples, edits });
    const references = {
      sources: examples.map((e) => e.source),
      revisionIds: edits.map((e) => e.id),
    };
    const context = evidence(style, examples, edits);
    const models: Inference = {
      AI: env.AI,
      FUMIIRO_MODEL:
        ("model" in input ? input.model : undefined) ?? env.FUMIIRO_MODEL,
      FUMIIRO_JUDGE_MODEL:
        ("judge" in input ? input.judge : undefined) ?? env.FUMIIRO_JUDGE_MODEL,
    };
    if (action === "evaluate" || action === "polish") {
      const weights = await preferenceWeights(env.DB, input.project);
      if (action === "evaluate")
        return respond({
          model: judgeModel(models),
          ...(await assess(models, context, input.text)),
          preference: preference(input.text, weights),
          ...references,
        });
      return respond({
        model: judgeModel(models),
        generationModel: models.FUMIIRO_MODEL,
        ...(await polish(models, context, input.text, weights, input.effort)),
        ...references,
      });
    }
    const model = models.FUMIIRO_MODEL;
    const { system, input: content } = compose(action, input.text, context);
    const text = await generate(
      models,
      system,
      content,
      input.effort ?? (action === "review" ? reviewEffort[model] : undefined),
    );
    return Response.json(
      {
        text: text.trim(),
        model,
        ...(project ? references : {}),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof GenerationError)
      return Response.json({ error: error.message }, { status: error.status });
    return new Response(null, { status: 502 });
  }
}
