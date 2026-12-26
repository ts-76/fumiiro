import http from "node:http";
import https from "node:https";
import { accessHeaders } from "./access-client.ts";
import { endpoint } from "./project.ts";
import type { WritingProfile } from "./markdown.ts";

const minutes = 15;
// Node's fetch gives up if headers take over 300 seconds. A long section can
// need more while the model is reasoning. Redirects are never followed.
function send(url: URL, headers: Record<string, string>, body: string) {
  return new Promise<Response>((resolve, reject) => {
    const request = (url.protocol === "http:" ? http : https).request(
      url,
      {
        method: "POST",
        headers: { ...headers, "content-length": Buffer.byteLength(body) },
        timeout: minutes * 60_000,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () => {
          const status = response.statusCode ?? 502;
          resolve(
            new Response(
              [204, 205, 304].includes(status) ? null : Buffer.concat(chunks),
              { status },
            ),
          );
        });
      },
    );
    request.on("timeout", () =>
      request.destroy(Error(minutes + "分以内に応答がありませんでした。")),
    );
    request.on("error", reject);
    request.end(body);
  });
}
type Generation = { text: string; sources?: string[]; revisionIds?: number[] };
type Responses = {
  profile: WritingProfile & {
    total: number;
    pending: number;
    analyzed: number;
    examples: number;
    uncertain: number;
  };
  context: WritingProfile;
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
  const response = await send(
    url,
    { ...accessHeaders(url), "content-type": "application/json" },
    JSON.stringify(payload),
  );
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
