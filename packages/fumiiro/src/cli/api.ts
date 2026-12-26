import { accessHeaders } from "./access-client.ts";
import { endpoint } from "./project.ts";
import type { WritingProfile } from "./markdown.ts";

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
  const response = await fetch(url, {
    method: "POST",
    redirect: "manual",
    headers: {
      ...accessHeaders(url),
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  });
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
