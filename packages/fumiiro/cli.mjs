#!/usr/bin/env node
import { lstat, readFile } from "node:fs/promises";
import { basename } from "node:path";
import { stdin } from "node:process";
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";

const usage = `fumiiro review|rewrite [--project NAME] [FILE]
fumiiro sync --project NAME (--dry-run|--replace) FILE...
fumiiro search --project NAME "query"
fumiiro projects
fumiiro profile|history|train|documents-list --project NAME
fumiiro configure --project NAME "style instructions"
fumiiro prefer --project NAME CHOSEN_FILE REJECTED_FILE [REASON]
fumiiro rank --project NAME FILE FILE...`;

async function post(route, payload) {
  const { FUMIIRO_ENDPOINT, FUMIIRO_TOKEN } = process.env;
  if (!FUMIIRO_ENDPOINT || !FUMIIRO_TOKEN)
    throw new Error("Set FUMIIRO_ENDPOINT and FUMIIRO_TOKEN");
  const url = new URL("/v1/" + route, FUMIIRO_ENDPOINT);
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      ["127.0.0.1", "localhost"].includes(url.hostname)
    )
  )
    throw new Error("HTTPS required");
  const response = await fetch(url, {
    method: "POST",
    redirect: "error",
    headers: {
      authorization: "Bearer " + FUMIIRO_TOKEN,
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok)
    throw new Error("Fumiiro " + route + " HTTP " + response.status);
  return response.json();
}

async function main() {
  const {
    values,
    positionals: [task, ...args],
  } = parseArgs({
    allowPositionals: true,
    options: {
      project: { type: "string" },
      replace: { type: "boolean" },
      "dry-run": { type: "boolean" },
      help: { type: "boolean" },
    },
  });
  if (values.help) return console.log(usage);
  const { project, replace, "dry-run": dry } = values;
  if (project !== undefined && !/^[a-zA-Z0-9_-]{1,64}$/.test(project))
    throw new Error("Invalid project name");
  if (task !== "sync" && (replace || dry)) throw new Error(usage);
  if (
    [
      "projects",
      "profile",
      "history",
      "train",
      "configure",
      "prefer",
      "rank",
      "documents-list",
    ].includes(task)
  ) {
    if (task !== "projects" && !project) throw new Error(usage);
    const payload = { project };
    const read = (file) => readFile(file, "utf8");
    if (task === "configure" && args.length === 1)
      payload.instructions = args[0];
    else if (task === "prefer" && [2, 3].includes(args.length)) {
      payload.chosen = await read(args[0]);
      payload.rejected = await read(args[1]);
      payload.reason = args[2];
    } else if (task === "rank" && args.length >= 2 && args.length <= 10)
      payload.candidates = await Promise.all(args.map(read));
    else if (args.length || ["rank", "prefer", "configure"].includes(task))
      throw new Error(usage);
    const result = await post(task, payload);
    if (task === "rank")
      for (const item of result.ranking) item.file = args[item.index];
    return console.log(JSON.stringify(result, null, 2));
  }
  if (task === "sync") {
    if (
      !project ||
      !args.length ||
      args.length > 1000 ||
      Boolean(replace) === Boolean(dry)
    )
      throw new Error(usage);
    const sources = new Set();
    const docs = [];
    for (const file of args) {
      const source = basename(file);
      if (sources.has(source)) throw new Error("Duplicate filename: " + source);
      sources.add(source);
      const info = await lstat(file);
      if (!info.isFile() || info.size > 600000)
        throw new Error("Expected a regular UTF-8 text file: " + source);
      const body = new TextDecoder("utf-8", { fatal: true }).decode(
        await readFile(file),
      );
      if (!body.trim() || body.includes("\0") || body.length > 150000)
        throw new Error("Invalid text: " + source);
      const title = body.match(/^#\s+(.+)$/m)?.[1].slice(0, 500) || source;
      docs.push({ project, source, title, body });
    }
    if (dry)
      return console.log(
        JSON.stringify({ project, files: [...sources] }, null, 2),
      );
    const ids = [];
    for (const doc of docs) ids.push((await post("documents", doc)).id);
    return console.log(
      JSON.stringify(await post("activate", { project, ids })),
    );
  }
  if (
    replace ||
    dry ||
    args.length > 1 ||
    !["review", "rewrite", "search"].includes(task)
  )
    throw new Error(usage);
  if (task === "search") {
    if (!project || !args[0]) throw new Error(usage);
    return console.log(
      JSON.stringify(await post(task, { project, text: args[0] }), null, 2),
    );
  }
  const draft = args[0] ? await readFile(args[0], "utf8") : await text(stdin);
  const result = await post(task, { project, text: draft });
  if (typeof result.text !== "string" || !result.text.trim())
    throw new Error("Empty response");
  if (result.sources?.length)
    console.error("Sources:", JSON.stringify(result.sources));
  console.log(result.text);
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
