export async function documentId({ project, source, title, body }) {
  const key = JSON.stringify({ project, source, title, body });
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(key),
  );
  const id = Array.from(new Uint8Array(hash).slice(0, 24), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return id;
}
