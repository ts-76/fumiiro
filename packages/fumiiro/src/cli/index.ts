#!/usr/bin/env node
import { showSkills } from "./skills-cli.ts";
import { markdown } from "./markdown.ts";
import { post } from "./api.ts";
import { efforts, type Effort } from "../shared/effort.ts";
import { draft as write, inspect, score } from "./local.ts";
import { file, models, reset, roles, set, type Provider } from "./models.ts";
import {
  config,
  endpoint,
  init,
  login,
  studio,
  sync,
  validName,
} from "./project.ts";
import { readFile } from "node:fs/promises";

import { stdin } from "node:process";
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";

const usage = `fumiiro login [HTTPS_ORIGIN] | studio | status
fumiiro skills [info NAME]
fumiiro models [--project NAME] [reset [generation|judge]]
fumiiro models [--project NAME] set generation|judge workers-ai|ollama|omlx|openai-compatible MODEL [--url URL]
fumiiro init [--project NAME --folder DIR [--folder DIR...] --published-only]
fumiiro deploy|upgrade [--account ID --name NAME --email OWNER --dry-run --yes --bundle FILE]
fumiiro context [--project NAME] [--purpose NAME] [--markdown] "topic"
fumiiro profile [--project NAME] [--purpose NAME] [--markdown]
fumiiro review|rewrite [--project NAME] [--purpose NAME] [--effort low|medium|high|xhigh] [FILE]
fumiiro feedback --project NAME --purpose NAME [--skills NAME,NAME] EVENT_ID VARIANT accepted|edited|rejected
fumiiro report --project NAME
fumiiro evaluate|polish|cases [--project NAME] [--effort LEVEL (polish)] [FILE]
fumiiro analyze --project NAME [--dry-run | --yes] [ID...]
fumiiro decision --project NAME ID [style|exclude]
fumiiro suggest --project NAME
fumiiro sync [--project NAME] [--dry-run] [--replace] [--yes] [FILE...]
fumiiro search --project NAME "query"
fumiiro projects
fumiiro history|train|documents-list --project NAME
fumiiro configure --project NAME [--purpose NAME] [--append] "style instructions"
fumiiro prefer --project NAME CHOSEN_FILE REJECTED_FILE [REASON]
fumiiro rank --project NAME FILE FILE...
fumiiro revisions --project NAME --branch main --folder DIR [--published-only] install|collect|list|approve|skip|send|uninstall [ID...]`;

async function main() {
  const {
    values,
    positionals: [task, ...args],
  } = parseArgs({
    allowPositionals: true,
    options: {
      project: { type: "string" },
      skills: { type: "string" },
      purpose: { type: "string" },
      effort: { type: "string" },
      markdown: { type: "boolean" },
      append: { type: "boolean" },
      replace: { type: "boolean" },
      "dry-run": { type: "boolean" },
      yes: { type: "boolean" },
      account: { type: "string" },
      name: { type: "string" },
      email: { type: "string" },
      bundle: { type: "string" },
      url: { type: "string" },
      help: { type: "boolean" },
      folder: { type: "string", multiple: true },
      branch: { type: "string" },
      "published-only": { type: "boolean" },
    },
  });
  if (!task || values.help) return console.log(usage);
  const { replace, "dry-run": dry, purpose, skills, effort } = values;
  if (values.markdown && !["context", "profile"].includes(task))
    throw Error(usage);
  if (values.append && task !== "configure") throw Error(usage);
  if (skills !== undefined && task !== "feedback") throw Error(usage);
  if (values.url !== undefined && !(task === "models" && args[0] === "set"))
    throw Error(usage);
  if (
    effort !== undefined &&
    (!["review", "rewrite", "polish"].includes(task) ||
      !efforts.some((level) => level === effort))
  )
    throw Error(usage);
  if (
    purpose !== undefined &&
    (![
      "configure",
      "profile",
      "context",
      "evaluate",
      "polish",
      "review",
      "rewrite",
      "feedback",
    ].includes(task) ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(purpose))
  )
    throw Error(usage);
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
  if (task === "skills") return showSkills(args);
  if (task === "models") {
    const [action, target, provider, model] = args;
    const role = roles.find((r) => r === target);
    if (values.project !== undefined && !validName(values.project))
      throw Error("Invalid project name");
    if (action === "set" && role && args.length === 4)
      set(
        role,
        {
          provider: provider as Provider,
          model,
          ...(values.url && { url: values.url }),
        },
        values.project,
      );
    else if (action === "reset" && (args.length === 1 || (role && !args[2])))
      reset(role, values.project);
    else if (args.length) throw Error(usage);
    // After a change, show the settings that were changed.
    const project = values.project ?? (action ? undefined : config().project);
    const { generation, judge } = models(project);
    return console.log(
      JSON.stringify(
        {
          file,
          project: project ?? "全プロジェクト共通",
          generation: await inspect(generation),
          judge: await inspect(judge),
        },
        null,
        2,
      ),
    );
  }
  if (task === "init" && !args.length) {
    await init(values);
    console.log("任意の外部スキルと導入手順は fumiiro skills で確認できます。");
    return;
  }
  if (["deploy", "upgrade"].includes(task) && !args.length)
    return (await import("./deploy.ts")).deploy(task, values);
  const settings =
    task === "projects" || (values.project && task !== "sync") ? {} : config();
  const project = values.project ?? settings.project;
  if (task === "status" && project && !args.length) {
    const { model, total, pending, analyzed, examples, uncertain } = await post(
      "profile",
      {
        project,
      },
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
    if (replace || dry || (values.folder?.length ?? 0) > 1)
      throw new Error(usage);
    const { revisions } = await import("./revisions.ts");
    return revisions(
      {
        project,
        folder: values.folder?.[0],
        branch: values.branch,
        publishedOnly: values["published-only"],
      },
      args,
      post,
    );
  }
  if (values.folder || values.branch || values["published-only"])
    throw new Error(usage);
  const print = (result: unknown) =>
    console.log(JSON.stringify(result, null, 2));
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
  if (task === "context" || task === "profile") {
    if (!project || args.length !== (task === "context" ? 1 : 0))
      throw Error(usage);
    const result = await post(task, { project, purpose, text: args[0] });
    return values.markdown ? console.log(markdown(result)) : print(result);
  }
  if (task === "feedback") {
    if (!project || !purpose || args.length !== 3) throw Error(usage);
    const [eventId, variant, outcome] = args;
    return print(
      await post(task, {
        project,
        purpose,
        eventId,
        variant,
        outcome,
        skills: skills?.split(","),
      }),
    );
  }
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
    if (task === "evaluate" || task === "polish")
      return print(
        await score(
          task,
          { project, purpose, effort: effort as Effort, text: draft },
          models(project),
        ),
      );
    return print(await post(task, { project, text: draft }));
  }
  if (
    [
      "suggest",
      "projects",
      "report",
      "history",
      "train",
      "configure",
      "prefer",
      "rank",
      "documents-list",
    ].includes(task)
  ) {
    if (task !== "projects" && !project) throw new Error(usage);
    const payload: Record<string, unknown> = { project, purpose };
    const read = (file: string) => readFile(file, "utf8");
    if (task === "configure" && args.length === 1) {
      payload.instructions = args[0];
      if (values.append) {
        const added = args[0].trim();
        if (!added) throw Error(usage);
        const current = await post("profile", { project, purpose });
        // Older Workers ignore the precondition and would overwrite silently.
        if (!current.purposes)
          throw Error("--append requires Worker 0.4.0 or later");
        const saved =
          (purpose ? current.purposeInstructions : current.instructions) ?? "";
        payload.expected = saved;
        payload.instructions = [saved.trimEnd(), added]
          .filter(Boolean)
          .join("\n");
      }
    } else if (task === "prefer" && [2, 3].includes(args.length)) {
      payload.chosen = await read(args[0]);
      payload.rejected = await read(args[1]);
      payload.reason = args[2];
    } else if (task === "rank" && args.length >= 2 && args.length <= 10)
      payload.candidates = await Promise.all(args.map(read));
    else if (args.length || ["rank", "prefer", "configure"].includes(task))
      throw new Error(usage);
    if (task !== "rank") return print(await post(task, payload));
    const result = await post(task, payload);
    for (const item of result.ranking) item.file = args[item.index];
    return console.log(JSON.stringify(result, null, 2));
  }
  if (task === "sync") {
    if (!project || (!args.length && project !== settings.project))
      throw Error(usage);
    return sync({
      project,
      // Settings of one project must not name documents of another.
      paths:
        args.length && project !== settings.project
          ? undefined
          : settings.paths,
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
    (task !== "review" && task !== "rewrite" && task !== "search")
  )
    throw new Error(usage);
  if (task === "search") {
    if (!project || !args[0]) throw new Error(usage);
    return console.log(
      JSON.stringify(await post(task, { project, text: args[0] }), null, 2),
    );
  }
  const draft = args[0] ? await readFile(args[0], "utf8") : await text(stdin);
  if (process.stderr.isTTY)
    console.error("処理しています。長い原稿では数分かかることがあります。");
  const result = await write(
    task,
    { project, purpose, effort: effort as Effort, text: draft },
    models(project),
  );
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
