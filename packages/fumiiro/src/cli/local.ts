import type { IncomingMessage } from "node:http";
import { text } from "node:stream/consumers";
import type { Context, Inference } from "../worker/types.ts";
import type { Effort } from "../shared/effort.ts";
import { assess } from "../worker/clef.ts";
import { generate, GenerationError } from "../worker/generate.ts";
import { polish, preference } from "../worker/polish.ts";
import { compose, evidence } from "../shared/prompt.ts";
import { open, post } from "./api.ts";
import {
  isLocal,
  providers,
  type Connection,
  type Local,
  type Models,
} from "./models.ts";

const minimumWorker = "0.6.0";
// Ollama's usual default of 4,096 tokens is too short for a draft with its
// reference passages.
const defaultContext = 32768;
const where = (c: Local) => providers[c.provider].label + " (" + c.url + ")";
const failed = (message: string) => new GenerationError(message, 502);

async function call(connection: Local, path: string, body?: object) {
  const key =
    connection.apiKeyEnv === undefined
      ? undefined
      : process.env[connection.apiKeyEnv];
  if (connection.apiKeyEnv !== undefined && !key)
    throw failed("環境変数 " + connection.apiKeyEnv + " が空です。");
  let response: IncomingMessage;
  try {
    response = await open(
      new URL(connection.url + path),
      key ? { authorization: "Bearer " + key } : {},
      body && JSON.stringify(body),
    );
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    throw failed(
      where(connection) +
        " に接続できません。起動しているか確認してください。" +
        (code ?? message),
    );
  }
  if (response.statusCode === 200) return response;
  const raw = await text(response).catch(() => "");
  throw failed(
    where(connection) +
      " HTTP " +
      response.statusCode +
      " " +
      detail(json(raw)?.error),
  );
}
function json(value: string) {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}
// Ollama's own API returns a string. OpenAI-style servers return an object.
function detail(error: unknown) {
  const message =
    typeof error === "string"
      ? error
      : (error as { message?: unknown } | undefined)?.message;
  return typeof message === "string" ? message.slice(0, 500) : "";
}
async function* lines(response: IncomingMessage) {
  response.setEncoding("utf8");
  let rest = "";
  for await (const part of response) {
    const rows = (rest + part).split("\n");
    rest = rows.pop()!;
    yield* rows;
  }
  yield rest;
}

// Both servers stream, so a long generation is never cut off by a timeout
// while tokens are still arriving.
async function chat(
  connection: Local,
  messages: unknown,
  effort: string | undefined,
) {
  const ollama = connection.provider === "ollama";
  const response = await call(
    connection,
    ollama ? "/api/chat" : "/chat/completions",
    {
      model: connection.model,
      messages,
      stream: true,
      ...(ollama
        ? {
            // Fail instead of silently dropping the beginning of a draft.
            truncate: false,
            shift: false,
            options: { num_ctx: connection.contextLength ?? defaultContext },
            ...(effort && { think: effort === "none" ? false : effort }),
          }
        : connection.provider === "omlx" && effort === "none"
          ? { enable_thinking: false }
          : effort && { reasoning_effort: effort }),
    },
  );
  let content = "";
  let finish: string | undefined;
  let done = false;
  try {
    for await (const line of lines(response)) {
      const data = ollama ? line : /^data:\s*(.*)$/.exec(line)?.[1];
      if (!data?.trim()) continue;
      if (data.trim() === "[DONE]") {
        done = true;
        continue;
      }
      const event = JSON.parse(data);
      if (event.error)
        throw failed(where(connection) + " " + detail(event.error));
      const choice = event.choices?.[0];
      content +=
        (ollama ? event.message?.content : choice?.delta?.content) ?? "";
      finish = (ollama ? event.done_reason : choice?.finish_reason) ?? finish;
      if (event.done === true) done = true;
    }
  } catch (error) {
    if (error instanceof GenerationError) throw error;
    throw failed(where(connection) + " の応答が途中で切れました。");
  }
  if (!done && !finish)
    throw failed(where(connection) + " の応答が途中で切れました。");
  return {
    choices: [
      {
        // Servers without a reasoning parser leave the reasoning in the text.
        message: {
          content: content.replace(/^\s*<think>[\s\S]*?<\/think>\s*/, ""),
        },
        finish_reason: finish,
      },
    ],
  };
}

async function decision(connection: Local, state: unknown, questions: unknown) {
  // Clef's request format is the same on Workers AI, Ollama and oMLX.
  const response = await call(
    connection,
    (connection.provider === "ollama" ? "/v1" : "") + "/systemone",
    {
      model: connection.model,
      state,
      questions,
      ...(connection.provider === "omlx" && { truncate: false }),
    },
  );
  const result = json(await text(response));
  if (!result?.answers)
    throw failed(where(connection) + " の判定結果を読み取れません。");
  return result;
}

// Present local servers as the AI binding so that prompts, checks and scoring
// stay identical to the Worker.
export function inference({ generation, judge }: Models): Inference {
  let last: Promise<unknown> = Promise.resolve();
  const run = (input: Record<string, unknown>) => {
    if (input.questions && isLocal(judge))
      return decision(judge, input.state, input.questions);
    if (input.messages && isLocal(generation))
      return chat(
        generation,
        input.messages,
        (input.reasoning_effort as string | undefined) ?? generation.effort,
      );
    throw failed("ローカルモデルが設定されていません。");
  };
  return {
    FUMIIRO_MODEL: generation?.model ?? "",
    FUMIIRO_JUDGE_MODEL: judge?.model,
    AI: {
      // One request at a time. Parallel drafts could exhaust local memory.
      run(_model, input) {
        const next = last.then(() => run(input));
        last = next.catch(() => {});
        return next;
      },
    },
  };
}

interface Request {
  project?: string;
  purpose?: string;
  effort?: Effort;
  text: string;
}
const empty: Context = {
  instructions: "",
  tendencies: [],
  examples: [],
  edits: [],
};
async function gather({ project, purpose, text }: Request) {
  if (!text.trim() || text.length > 16000)
    throw Error("原稿は空白以外を含む16,000文字以内にしてください。");
  if (!project) return { context: empty, references: {}, weights: null };
  // The Worker searches with the beginning of a draft. Send nothing more.
  const found = await post("context", {
    project,
    purpose,
    text: text.slice(0, 4000),
  });
  return {
    context: evidence(found, found.documents, found.edits),
    references: {
      sources: found.documents.map((d) => d.source),
      revisionIds: found.edits.map((e) => e.id),
    },
    weights: found.weights,
  };
}

export async function draft(
  task: "review" | "rewrite",
  request: Request,
  models: Models,
) {
  const { generation } = models;
  if (!isLocal(generation)) {
    const result = await post(task, { ...request, model: generation?.model });
    confirm(generation, result.model);
    return result;
  }
  const { context, references } = await gather(request);
  const { system, input } = compose(task, request.text, context);
  return {
    text: await generate(inference(models), system, input, request.effort),
    ...references,
  };
}

export async function score(
  task: "evaluate" | "polish",
  request: Request,
  models: Models,
) {
  const { generation, judge } = models;
  if (task === "polish" && isLocal(generation) !== isLocal(judge))
    throw Error(
      "polish では generation と judge の両方をローカルにするか、両方を Workers AI にしてください。",
    );
  if (!isLocal(judge)) {
    const result = await post(task, {
      ...request,
      judge: judge?.model,
      ...(task === "polish" && { model: generation?.model }),
    });
    confirm(judge, result.model);
    if ("generationModel" in result || task === "polish")
      confirm(
        generation,
        (result as { generationModel?: string }).generationModel,
      );
    return result;
  }
  const { context, references, weights } = await gather(request);
  if (weights === undefined)
    throw Error(
      "ローカルでの判定には Worker " + minimumWorker + " 以降が必要です。",
    );
  const env = inference(models);
  return {
    model: judge.model,
    ...(task === "evaluate"
      ? {
          ...(await assess(env, context, request.text)),
          preference: preference(request.text, weights),
        }
      : {
          generationModel: env.FUMIIRO_MODEL,
          ...(await polish(
            env,
            context,
            request.text,
            weights,
            request.effort,
          )),
        }),
    ...references,
  };
}
// Workers before 0.6.0 ignore the requested model and use their default.
function confirm(requested: Connection | undefined, used: string | undefined) {
  if (requested && requested.model !== used)
    console.error(
      "指定したモデルは使われていません。Worker を " +
        minimumWorker +
        " 以降に更新してください: " +
        requested.model,
    );
}

export async function inspect(connection: Connection | undefined) {
  if (!isLocal(connection))
    return {
      provider: "workers-ai",
      model: connection?.model ?? "Workerの設定に従う",
    };
  const ollama = connection.provider === "ollama";
  try {
    const list = json(
      await text(await call(connection, ollama ? "/api/tags" : "/models")),
    );
    const available: string[] = (
      (ollama ? list?.models : list?.data) ?? []
    ).map((m: { name?: string; id?: string }) => (ollama ? m.name : m.id));
    const found = available.some(
      (m) =>
        m === connection.model ||
        (ollama && m === connection.model + ":latest"),
    );
    return {
      ...connection,
      status: found ? "利用できます" : "モデルが見つかりません",
      ...(!found && { available }),
    };
  } catch (error) {
    return { ...connection, status: (error as Error).message };
  }
}
