#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { stdin } from "node:process";
import { text } from "node:stream/consumers";

async function main() {
  const [task, file, ...extra] = process.argv.slice(2);
  if (!["review", "rewrite"].includes(task) || extra.length) {
    throw new Error("Usage: fumiiro review|rewrite [draft.md]");
  }
  const { FUMIIRO_ENDPOINT, FUMIIRO_TOKEN } = process.env;
  if (!FUMIIRO_ENDPOINT || !FUMIIRO_TOKEN)
    throw new Error("Set FUMIIRO_ENDPOINT and FUMIIRO_TOKEN");
  const url = new URL("/v1/" + task, FUMIIRO_ENDPOINT);
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      ["127.0.0.1", "localhost"].includes(url.hostname)
    )
  )
    throw new Error("HTTPS required");
  const draft = file ? await readFile(file, "utf8") : await text(stdin);
  const response = await fetch(url, {
    method: "POST",
    redirect: "error",
    headers: {
      authorization: "Bearer " + FUMIIRO_TOKEN,
      "content-type": "application/json",
    },
    body: JSON.stringify({ text: draft }),
  });
  if (!response.ok) throw new Error("Fumiiro HTTP " + response.status);
  const result = await response.json();
  if (typeof result.text !== "string" || !result.text.trim())
    throw new Error("Empty response");
  console.log(result.text);
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
