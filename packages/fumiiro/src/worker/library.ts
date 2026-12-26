import type { Env, Input } from "./types.ts";
import { documentId } from "../shared/document-id.ts";
import { and, eq, sql } from "drizzle-orm";
import { database, documents, library } from "./db.ts";
export const embeddingModel = "@cf/baai/bge-m3";

export function sections(body: string) {
  const chunks: string[] = [];
  let current = "",
    fence = "";
  function flush() {
    if (current.trim()) chunks.push(current.trim());
    current = "";
  }
  for (const line of body.split(/\r?\n/)) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = "";
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    if (/^#{1,3} /.test(line) || current.length + line.length > 1400) flush();
    for (const part of line.match(/.{1,1400}/gu) ?? [""]) {
      current += part + "\n";
      if (current.length >= 1400) flush();
    }
  }
  flush();
  return chunks;
}
export async function embed(env: Env, text: string[]) {
  const { data } = await env.AI.run(embeddingModel, { text });
  if (data?.length !== text.length || data.some((v) => v.length !== 1024))
    throw new Error("Unexpected embedding dimensions");
  return data;
}
export async function stage(env: Env, input: Input<"documents">) {
  const { source, title, body, project } = input;
  const id = await documentId(input);
  const db = database(env.DB);
  const hit = await db
    .select({ chunks: documents.chunks })
    .from(documents)
    .where(and(eq(documents.project, project), eq(documents.id, id)))
    .get();
  if (hit) return Response.json({ id, chunks: hit.chunks, cached: true });
  const chunks = sections(body);
  if (!chunks.length || chunks.length > 256)
    return new Response(null, { status: 422 });
  const vectors: { id: string; namespace: string; values: number[] }[] = [];
  for (let i = 0; i < chunks.length; i += 8) {
    const batch = chunks.slice(i, i + 8).map((part) => title + "\n" + part);
    const data = await embed(env, batch);
    data.forEach((values, j) =>
      vectors.push({ id: id + ":" + (i + j), namespace: project, values }),
    );
  }
  await env.DOCUMENTS.put(
    "documents/" + project + "/" + id + ".json",
    JSON.stringify({ source, title, body, chunks }),
  );
  await env.INDEX.upsert(vectors);
  await db
    .insert(documents)
    .values({ project, id, source, chunks: chunks.length })
    .onConflictDoNothing()
    .run();
  return Response.json({ id, chunks: chunks.length, cached: false });
}
export async function documentBody(env: Env, project: string, id: string) {
  const active = await database(env.DB).get(
    sql`SELECT 1 as found FROM library, json_each(library.ids) WHERE project=${project} AND value=${id}`,
  );
  if (!active) return new Response(null, { status: 404 });
  const file = await env.DOCUMENTS.get(
    "documents/" + project + "/" + id + ".json",
  );
  if (!file) return new Response(null, { status: 404 });
  const { source, title, body } = await file.json<Input<"documents">>();
  return Response.json(
    { source, title, body },
    { headers: { "Cache-Control": "no-store" } },
  );
}
export async function activate(
  env: Env,
  project: string,
  ids: string[],
  expected?: string[],
) {
  const db = database(env.DB);
  const json = JSON.stringify(ids);
  const row = await db.get<{ n: number }>(
    sql`SELECT COUNT(DISTINCT source) AS n FROM documents WHERE project=${project} AND id IN (SELECT value FROM json_each(${json}))`,
  );
  if (row.n !== ids.length) return new Response(null, { status: 409 });
  const result = await db.run(sql`INSERT INTO library(project,ids)
 SELECT ${project},${json} WHERE ${expected === undefined ? 1 : 0}=1 OR COALESCE((SELECT ids FROM library WHERE project=${project}),'[]')=${JSON.stringify(expected ?? [])}
 ON CONFLICT(project) DO UPDATE SET ids=excluded.ids,synced_at=CURRENT_TIMESTAMP`);
  if (!result.meta.changes)
    return Response.json(
      { error: "別の画面で参考文が更新されました。一覧を再取得してください。" },
      { status: 409 },
    );
  return Response.json({ documents: ids.length });
}
export async function search(env: Env, project: string, text: string) {
  const row = await database(env.DB)
    .select()
    .from(library)
    .where(eq(library.project, project))
    .get();
  if (!row) return [];
  const active = new Set(JSON.parse(row.ids));
  if (!active.size) return [];
  const [vector] = await embed(env, [text.slice(0, 4000)]);
  const { matches } = await env.INDEX.query(vector, {
    topK: 40,
    namespace: project,
  });
  const examples = [];
  for (const match of matches) {
    const [id, n] = match.id.split(":");
    if (!active.delete(id)) continue;
    const object = await env.DOCUMENTS.get(
      "documents/" + project + "/" + id + ".json",
    );
    if (!object) continue;
    const { source, title, chunks } = await object.json<
      Input<"documents"> & { chunks: string[] }
    >();
    if (chunks[Number(n)])
      examples.push({ source, title, text: chunks[Number(n)] });
    if (examples.length === 3) break;
  }
  return examples;
}
