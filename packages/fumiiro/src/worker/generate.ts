import type { Generation, Inference } from "./types.ts";
import type { Effort } from "../shared/effort.ts";

export class GenerationError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "GenerationError";
    this.status = status;
  }
}
const retry =
  "原稿を見出しごとに分けるか、--effort low（MCP では effort）を指定して再実行してください。";
const incomplete = () =>
  new GenerationError("文章の生成が途中で終わりました。" + retry, 502);

// Workers AI prefixes binding errors with its internal code.
// https://developers.cloudflare.com/workers-ai/platform/errors/
function classify(error: unknown) {
  if (error instanceof GenerationError) return error;
  const { name, message } =
    error instanceof Error ? error : { name: "Unknown", message: "" };
  const code = /^(\d{4}):/.exec(message)?.[1];
  // Keep upstream messages out of responses and logs. They may quote a draft.
  console.error(JSON.stringify({ event: "generation_failed", name, code }));
  if (code === "3007" || code === "3046" || name === "TimeoutError")
    return new GenerationError(
      "校正モデルの応答が時間内に終わりませんでした。" + retry,
      504,
    );
  if (code === "3040")
    return new GenerationError(
      "校正モデルが混み合っています。少し待ってから再実行してください。",
      503,
    );
  return new GenerationError("校正モデルを呼び出せませんでした。", 502);
}

// Workers AI ends a non-streaming call after about 120 seconds, even while the
// model is still reasoning. Streaming keeps long generations alive.
async function collect(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let finish: string | null | undefined;
  let done = false;
  const read = (line: string) => {
    if (!line.startsWith("data:")) return;
    const data = line.slice(5).trim();
    if (data === "[DONE]") {
      done = true;
      return;
    }
    const chunk = JSON.parse(data) as Generation;
    if (chunk.error) throw Error("Stream error");
    const choice = chunk.choices?.[0];
    text += choice?.delta?.content ?? chunk.response ?? "";
    finish = choice?.finish_reason ?? finish;
  };
  while (true) {
    const { value, done: closed } = await reader.read();
    buffer += decoder.decode(value, { stream: !closed });
    const lines = buffer.split(/\r?\n/);
    buffer = closed ? "" : lines.pop()!;
    lines.forEach(read);
    if (closed) break;
  }
  // A closed connection is not proof that the model finished.
  if (!done && !finish) throw incomplete();
  return { text, finish };
}

export async function generate(
  env: Inference,
  system: string,
  input: unknown,
  effort?: Effort,
) {
  try {
    const output = await env.AI.run(env.FUMIIRO_MODEL, {
      messages: [
        { role: "system", content: system },
        {
          role: "user",
          content: typeof input === "string" ? input : JSON.stringify(input),
        },
      ],
      stream: true,
      // Omit the field unless chosen. Models differ in the levels they accept.
      ...(effort && { reasoning_effort: effort }),
    });
    const choice =
      output instanceof ReadableStream ? undefined : output?.choices?.[0];
    const { text, finish } =
      output instanceof ReadableStream
        ? await collect(output)
        : {
            text: choice?.message?.content ?? output?.response,
            finish: choice?.finish_reason,
          };
    if (finish === "length" || typeof text !== "string" || !text.trim())
      throw incomplete();
    return text.trim();
  } catch (error) {
    throw classify(error);
  }
}
