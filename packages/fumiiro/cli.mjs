#!/usr/bin/env node
import { accessHeaders } from "./access-client.mjs";
import { config, endpoint, init, login, studio, sync } from "./project.mjs";
import { readFile } from "node:fs/promises";

import { stdin } from "node:process";
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";

const usage = `fumiiro login [HTTPS_ORIGIN] | studio | status
fumiiro init [--project NAME --folder DIR --published-only]
fumiiro deploy|upgrade [--account ID --name NAME --email OWNER --dry-run --yes --bundle FILE]
fumiiro review|rewrite [--project NAME] [FILE]
fumiiro sync [--project NAME] [--dry-run] [--replace] [--yes] [FILE...]
fumiiro search --project NAME "query"
fumiiro projects
fumiiro profile|history|train|documents-list --project NAME
fumiiro configure --project NAME "style instructions"
fumiiro prefer --project NAME CHOSEN_FILE REJECTED_FILE [REASON]
fumiiro rank --project NAME FILE FILE...
fumiiro revisions --project NAME --branch main --folder DIR [--published-only] install|collect|list|approve|skip|send|uninstall [ID...]`;

async function post(route, payload) {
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
      yes: { type: "boolean" },
      account: { type: "string" },
      name: { type: "string" },
      email: { type: "string" },
      bundle: { type: "string" },
      help: { type: "boolean" },
      folder: { type: "string" },
      branch: { type: "string" },
      "published-only": { type: "boolean" },
    },
  });
  if (!task || values.help) return console.log(usage);
  const { replace, "dry-run": dry } = values;
  if (
    task !== "sync" &&
    task !== "deploy" &&
    task !== "upgrade" &&
    (replace || dry || values.yes)
  )
    throw Error(usage);
  if (
    !["revisions", "init"].includes(task) &&
    (values.folder || values.branch || values["published-only"])
  )
    throw Error(usage);
  if (task === "login" && args.length < 2) return login(args[0]);
  if (task === "studio" && !args.length) return studio();
  if (task === "init" && !args.length) return init(values);
  if (["deploy", "upgrade"].includes(task) && !args.length)
    return (await import("./deploy.mjs")).deploy(task, values);
  const settings =
    task === "projects" || (values.project && (task !== "sync" || args.length))
      ? {}
      : config();
  const project = values.project ?? settings.project;
  if (task === "status" && project && !args.length) {
    const { model, total, pending } = await post("profile", { project });
    console.log(
      JSON.stringify(
        {
          endpoint: endpoint(),
          project,
          documents: (await post("documents-list", { project })).documents
            .length,
          total,
          pending,
          model: model?.id ?? null,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (project !== undefined && !/^[a-zA-Z0-9_-]{1,64}$/.test(project))
    throw new Error("Invalid project name");
  if (task === "revisions") {
    if (replace || dry) throw new Error(usage);
    const { revisions } = await import("./revisions.mjs");
    return revisions(
      {
        project,
        folder: values.folder,
        branch: values.branch,
        publishedOnly: values["published-only"],
      },
      args,
      post,
    );
  }
  if (values.folder || values.branch || values["published-only"])
    throw new Error(usage);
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
    if (!project || (!args.length && project !== settings.project))
      throw Error(usage);
    return sync({
      project,
      sources: settings.sources,
      files: args,
      dry,
      replace,
      yes: values.yes,
      post,
    });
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
