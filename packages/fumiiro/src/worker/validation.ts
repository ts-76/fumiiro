import { skillNames } from "../shared/catalog.ts";
import { efforts } from "../shared/effort.ts";
import * as v from "valibot";
const project = v.pipe(v.string(), v.regex(/^[a-zA-Z0-9_-]{1,64}$/));
const content = (max: number) =>
  v.pipe(
    v.string(),
    v.maxLength(max),
    v.nonEmpty(),
    v.check((x) => !!x.trim()),
  );
const text = content(16000);
const purpose = v.optional(project);
const effort = v.optional(v.picklist(efforts));
// Cloudflare bills the account for these, so only its own models are allowed.
const model = v.optional(
  v.pipe(
    v.string(),
    v.maxLength(100),
    v.regex(/^@(?:cf|hf)\/[\w.-]+\/[\w.-]+$/),
  ),
);
const task = v.pipe(
  v.object({
    project: v.optional(project),
    text,
    purpose,
    effort,
    model,
  }),
  v.check((x) => !x.purpose || !!x.project),
);
const scope = v.object({ project });
const docId = v.pipe(v.string(), v.regex(/^[0-9a-f]{48}$/));
const ids = v.pipe(v.array(docId), v.maxLength(1000));
export const schemas = {
  projects: v.object({}),
  context: v.object({ project, text, purpose }),
  report: scope,
  feedback: v.strictObject({
    project,
    eventId: project,
    purpose: project,
    variant: project,
    skills: v.optional(
      v.pipe(v.array(v.picklist(skillNames)), v.maxLength(skillNames.length)),
      [],
    ),
    outcome: v.picklist(["accepted", "edited", "rejected"]),
  }),
  evaluate: v.object({ project, text, purpose, judge: model }),
  polish: v.object({ project, text, purpose, effort, model, judge: model }),
  cases: v.object({ project, text }),
  suggest: scope,
  "analysis-plan": scope,
  decision: v.object({
    project,
    id: v.pipe(v.number(), v.integer(), v.minValue(1)),
  }),
  classify: v.strictObject({
    project,
    id: v.pipe(v.number(), v.integer(), v.minValue(1)),
    decision: v.optional(v.picklist(["style", "exclude"])),
  }),
  profile: v.object({ project, purpose }),
  history: v.object({
    project,
    offset: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0)), 0),
  }),
  create: scope,
  undo: v.object({
    project,
    id: v.pipe(v.number(), v.integer(), v.minValue(1)),
  }),
  document: v.object({ project, id: docId }),
  train: scope,
  "documents-list": scope,
  review: task,
  rewrite: task,
  search: v.object({ project, text }),
  configure: v.object({
    purpose,
    project,
    instructions: v.pipe(v.string(), v.maxLength(2000)),
    expected: v.optional(v.pipe(v.string(), v.maxLength(2000))),
  }),
  prefer: v.pipe(
    v.object({
      project,
      origin: v.optional(v.picklist(["git", "manual", "synthetic"])),
      chosen: text,
      rejected: text,
      reason: v.optional(v.pipe(v.string(), v.maxLength(500))),
    }),
    v.check((x) => x.chosen.trim() !== x.rejected.trim()),
  ),
  rank: v.object({
    project,
    candidates: v.pipe(v.array(text), v.minLength(2), v.maxLength(10)),
  }),
  documents: v.object({
    project,
    source: content(300),
    title: content(500),
    body: content(150000),
  }),
  activate: v.pipe(
    v.object({ project, ids, expected: v.optional(ids) }),
    v.check((x) => x.ids.length > 0 || !!x.expected?.length),
  ),
};
