import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { buffer } from "node:stream/consumers";
import { accessHeaders } from "./access-client.ts";
import { endpoint } from "./project.ts";
import type { WritingProfile } from "./markdown.ts";

const minutes = 15;
// Node's fetch gives up if headers take over 300 seconds. A long section can
// need more while the model is reasoning. Redirects are never followed.
export function open(
  url: URL,
  headers: Record<string, string>,
  body?: string,
): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const request = (url.protocol === "http:" ? http : https).request(
      url,
      {
        method: body === undefined ? "GET" : "POST",
        headers: {
          ...headers,
          ...(body !== undefined && {
            "content-type": "application/json",
            "content-length": Buffer.byteLength(body),
          }),
        },
        timeout: minutes * 60_000,
      },
      resolve,
    );
    request.on("timeout", () =>
      request.destroy(Error(minutes + "分以内に応答がありませんでした。")),
    );
    request.on("error", reject);
    request.end(body);
  });
}
async function send(url: URL, headers: Record<string, string>, body: string) {
  const response = await open(url, headers, body);
  const status = response.statusCode ?? 502;
  const content = await buffer(response);
  return new Response([204, 205, 304].includes(status) ? null : content, {
    status,
  });
}
type Generation = {
  text: string;
  model?: string;
  sources?: string[];
  revisionIds?: number[];
};
type Responses = {
  profile: WritingProfile & {
    total: number;
    pending: number;
    analyzed: number;
    examples: number;
    uncertain: number;
  };
  context: WritingProfile & {
    documents: { source: string; text: string }[];
    edits: { id: number; before: string; after: string }[];
    weights?: number[] | null;
  };
  polish: { generationModel?: string; model: string };
  evaluate: { model: string };
  "documents-list": { documents: { source: string; id: string }[] };
  documents: { id: string };
  "analysis-plan": { ids: number[] };
  rank: { ranking: { index: number; score: number; file?: string }[] };
  review: Generation;
  rewrite: Generation;
};
export async function post<K extends string>(
  route: K,
  payload: object,
): Promise<K extends keyof Responses ? Responses[K] : unknown> {
  const url = new URL("/v1/" + route, endpoint());
  const response = await send(url, accessHeaders(url), JSON.stringify(payload));
  if (response.status === 302 || response.status === 401)
    throw Error("Run cloudflared access login " + url.origin);
  if (!response.ok) {
    const detail = [400, 404, 409, 413, 502, 503, 504].includes(response.status)
      ? (await response.json().catch(() => null))?.error
      : null;
    throw new Error(
      "Fumiiro " +
        route +
        " HTTP " +
        response.status +
        (typeof detail === "string" ? " " + detail : ""),
    );
  }
  return response.json();
}
