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
fumiiro evaluate|polish|cases [--project NAME] [FILE]
fumiiro analyze --project NAME [--dry-run | --yes] [ID...]
fumiiro decision --project NAME ID [style|exclude]
fumiiro suggest --project NAME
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
  if (!response.ok) {
    const detail = [400, 404, 409].includes(response.status)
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
    task !== "analyze" &&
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
    const { model, total, pending, analyzed, examples, uncertain } = await post(
      "profile",
      { project },
    );
    console.log(
      JSON.stringify(
        {
          endpoint: endpoint(),
          project,
          documents: (await post("documents-list", { project })).documents
            .length,
          total,
          pending,
          analyzed,
          examples,
          uncertain,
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
  const print = (result) => console.log(JSON.stringify(result, null, 2));
  if (task === "analyze") {
    if (
      !project ||
      replace ||
      (dry && values.yes) ||
      args.length > 25 ||
      args.some((x) => !/^\d+$/.test(x) || !Number.isSafeInteger(+x) || +x < 1)
    )
      throw Error(usage);
    const plan = await post("analysis-plan", { project });
    const ids = args.length ? [...new Set(args.map(Number))] : plan.ids;
    if (!values.yes) return print({ ...plan, ids, endpoint: endpoint() });
    for (const id of ids) print(await post("classify", { project, id }));
    if (!ids.length) print(plan);
    return;
  }
  if (task !== "sync" && (replace || dry)) throw new Error(usage);
  if (task === "decision") {
    if (
      !project ||
      ![1, 2].includes(args.length) ||
      !/^\d+$/.test(args[0]) ||
      (args[1] && !["style", "exclude"].includes(args[1]))
    )
      throw Error(usage);
    const id = Number(args[0]);
    return print(
      await post(args.length === 1 ? "decision" : "classify", {
        project,
        id,
        decision: args[1],
      }),
    );
  }
  if (["evaluate", "polish", "cases"].includes(task)) {
    if (!project || args.length > 1) throw Error(usage);
    const draft = args[0] ? await readFile(args[0], "utf8") : await text(stdin);
    return print(await post(task, { project, text: draft }));
  }
  if (
    [
      "suggest",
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
  if (result.revisionIds?.length)
    console.error("Revisions:", JSON.stringify(result.revisionIds));
  console.log(result.text);
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
