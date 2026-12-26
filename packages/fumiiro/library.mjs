const embeddingModel = "@cf/baai/bge-m3";

export function sections(body) {
  const chunks = [];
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
async function embed(env, text) {
  const { data } = await env.AI.run(embeddingModel, { text });
  if (data?.length !== text.length || data.some((v) => v.length !== 1024))
    throw new Error("Unexpected embedding dimensions");
  return data;
}
export async function stage(env, input) {
  const { source, title, body, project } = input;
  if (
    typeof source !== "string" ||
    !source.trim() ||
    source.length > 300 ||
    typeof title !== "string" ||
    !title.trim() ||
    title.length > 500 ||
    typeof body !== "string" ||
    !body.trim() ||
    body.length > 150000
  )
    return new Response(null, { status: 400 });
  const key = JSON.stringify({ project, source, title, body });
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(key),
  );
  const id = Array.from(new Uint8Array(hash).slice(0, 24), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  const hit = await env.DB.prepare(
    "SELECT chunks FROM documents WHERE project=? AND id=?",
  )
    .bind(project, id)
    .first();
  if (hit) return Response.json({ id, chunks: hit.chunks, cached: true });
  const chunks = sections(body);
  if (!chunks.length || chunks.length > 256)
    return new Response(null, { status: 422 });
  const vectors = [];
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
  await env.DB.prepare(
    "INSERT OR IGNORE INTO documents(project,id,source,chunks) VALUES(?,?,?,?)",
  )
    .bind(project, id, source, chunks.length)
    .run();
  return Response.json({ id, chunks: chunks.length, cached: false });
}
export async function activate(env, project, ids) {
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 1000 ||
    ids.some((id) => typeof id !== "string" || !/^[0-9a-f]{48}$/.test(id))
  )
    return new Response(null, { status: 400 });
  const json = JSON.stringify(ids);
  const row = await env.DB.prepare(
    "SELECT COUNT(DISTINCT source) AS n FROM documents WHERE project=? AND id IN (SELECT value FROM json_each(?))",
  )
    .bind(project, json)
    .first();
  if (row.n !== ids.length) return new Response(null, { status: 409 });
  await env.DB.prepare(
    "INSERT OR REPLACE INTO library(project,ids) VALUES(?,?)",
  )
    .bind(project, json)
    .run();
  return Response.json({ documents: ids.length });
}
export async function search(env, project, text) {
  const row = await env.DB.prepare("SELECT ids FROM library WHERE project=?")
    .bind(project)
    .first();
  if (!row) return [];
  const active = new Set(JSON.parse(row.ids));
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
    const { source, title, chunks } = await object.json();
    if (chunks[n]) examples.push({ source, title, text: chunks[n] });
    if (examples.length === 3) break;
  }
  return examples;
}
