import type { DB, Operation } from "./types.ts";
import { purposePolicy, feedback, report } from "./writing.ts";
import { desc, eq, sql } from "drizzle-orm";
import { database, profiles, revisions, models } from "./db.ts";
import { features, labels } from "../shared/features.ts";
export { features };
const dot = (a: number[], b: number[]) =>
  a.reduce((sum, x, i) => sum + x * b[i], 0);
const delta = (a: number[], b: number[]) => a.map((x, i) => x - b[i]);
function fit(rows: number[][]) {
  const w = labels.map(() => 0);
  for (let step = 0; step < 60; step++) {
    const grad = w.map((x) => -0.03 * x);
    for (const x of rows) {
      const factor = 1 / (1 + Math.exp(dot(w, x))) / rows.length;
      for (let i = 0; i < w.length; i++) grad[i] += factor * x[i];
    }
    for (let i = 0; i < w.length; i++) w[i] += 0.5 * grad[i];
  }
  return w;
}
function describe(model: typeof models.$inferSelect | null | undefined) {
  if (!model) return null;
  const weights: number[] = JSON.parse(model.weights);
  const tendencies = weights
    .map((w, i) => ({ label: labels[i], weight: +w.toFixed(3) }))
    .filter((x) => Math.abs(x.weight) > 0.05)
    .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
  return {
    id: model.id,
    lastRevision: model.last_revision,
    pairs: model.pairs,
    stale: Boolean(model.stale),
    trainedAt: model.trained_at,
    validation: JSON.parse(model.validation ?? "null"),
    tendencies,
  };
}
export const actions = [
  "report",
  "feedback",
  "projects",
  "create",
  "undo",
  "profile",
  "configure",
  "prefer",
  "history",
  "train",
  "rank",
  "documents-list",
] as const;
const bad = (message: string, status = 400) =>
  Response.json({ error: message }, { status });
const latest = async (db: DB, p: string) => {
  const model = await database(db)
    .select()
    .from(models)
    .where(eq(models.project, p))
    .orderBy(desc(models.last_revision))
    .limit(1)
    .get();
  return model?.stale ? null : model;
};
export async function preferenceWeights(
  db: DB,
  project: string,
): Promise<number[] | null> {
  const model = await latest(db, project);
  return model ? JSON.parse(model.weights) : null;
}
export async function profile(db: DB, p: string, purpose?: string) {
  const settings = await database(db)
    .select()
    .from(profiles)
    .where(eq(profiles.project, p))
    .get();
  const model = await latest(db, p);
  const stats = await database(db).get<Record<string, number>>(
    sql`SELECT count(*) AS total, count(CASE WHEN id>${model?.last_revision ?? 0} AND (d.disposition IS NULL OR d.disposition='style') AND EXISTS (SELECT 1 FROM json_each(features) WHERE value != 0) THEN 1 END) AS pending,
    count(d.revision_id) AS analyzed, count(CASE WHEN d.disposition='style' THEN 1 END) AS examples,
    count(CASE WHEN d.disposition='review' THEN 1 END) AS uncertain
    FROM revisions r LEFT JOIN revision_decisions d ON d.revision_id=r.id WHERE r.project=${p}`,
  );
  return {
    project: p,
    purpose,
    purposeInstructions: await purposePolicy(db, p, purpose),
    origins: await database(db).all(
      sql`SELECT origin,count(*) AS total FROM revisions WHERE project=${p} GROUP BY origin`,
    ),
    instructions: settings?.instructions ?? "",
    model: describe(model),
    // The CLI ranks drafts from local models with the unrounded weights.
    weights: model ? (JSON.parse(model.weights) as number[]) : null,
    ...stats,
  };
}
export type PreferenceOperation = Operation<(typeof actions)[number]>;
export async function preferences(
  db: DB,
  { action, input }: PreferenceOperation,
) {
  const p = "project" in input ? input.project : "";
  const orm = database(db);
  switch (action) {
    case "create": {
      const r = await orm.run(
        sql`INSERT OR IGNORE INTO profiles (project,instructions) SELECT ${p},'' WHERE NOT EXISTS(SELECT 1 FROM library WHERE project=${p} UNION SELECT 1 FROM revisions WHERE project=${p})`,
      );
      return r.meta.changes
        ? Response.json({ project: p })
        : bad("同名のプロジェクトがあります。", 409);
    }
    case "undo": {
      const r = await orm.run(
        sql`DELETE FROM revisions WHERE project=${p} AND id=${input.id} AND id>COALESCE((SELECT MAX(last_revision) FROM models WHERE project=${p}),0)`,
      );
      return r.meta.changes
        ? Response.json({ removed: true })
        : bad("学習済みまたは削除済みの記録です。", 409);
    }
    case "projects":
      return Response.json({
        projects: (
          await orm.all<{ project: string }>(
            sql`SELECT project FROM writing_purposes UNION SELECT project FROM profiles UNION SELECT project FROM library UNION SELECT project FROM revisions ORDER BY project`,
          )
        ).map((r) => r.project),
      });
    case "documents-list":
      return Response.json({
        documents: await orm.all(
          sql`SELECT d.id,d.source,d.chunks,d.indexed_at FROM library l JOIN json_each(l.ids) j JOIN documents d ON d.project=l.project AND d.id=j.value WHERE l.project=${p} ORDER BY j.key`,
        ),
      });
    case "feedback":
      return feedback(db, input);
    case "report":
      return Response.json({
        ...(await report(db, p)),
        comparison: await compare(orm, p),
      });
    case "configure": {
      const { purpose, instructions } = input;
      // Editors send the text they loaded so they never overwrite a newer policy.
      const expected = input.expected ?? null;
      const result = await orm.run(
        purpose
          ? sql`INSERT INTO writing_purposes(project,purpose,instructions) VALUES(${p},${purpose},${instructions}) ON CONFLICT(project,purpose) DO UPDATE SET instructions=excluded.instructions WHERE ${expected} IS NULL OR instructions=${expected}`
          : sql`INSERT INTO profiles(project,instructions) VALUES(${p},${instructions}) ON CONFLICT(project) DO UPDATE SET instructions=excluded.instructions WHERE ${expected} IS NULL OR instructions=${expected}`,
      );
      return result.meta.changes
        ? Response.json({ purpose, instructions })
        : bad(
            "別の場所で方針が更新されました。入力内容を控えて、再読み込みしてください。",
            409,
          );
    }
    case "profile":
      return Response.json({
        ...(await profile(db, p, input.purpose)),
        purposes: await orm.all(
          sql`SELECT purpose,instructions FROM writing_purposes WHERE project=${p} AND instructions<>'' ORDER BY purpose`,
        ),
      });
    case "history":
      return Response.json({
        revisions: await orm
          .select({
            id: revisions.id,
            disposition: sql`(SELECT disposition FROM revision_decisions WHERE revision_id=${revisions.id})`,
            origin: revisions.origin,
            chosen: revisions.chosen,
            rejected: revisions.rejected,
            reason: revisions.reason,
            recorded_at: revisions.recorded_at,
          })
          .from(revisions)
          .where(eq(revisions.project, p))
          .orderBy(desc(revisions.id))
          .offset(input.offset)
          .limit(25)
          .all(),
        models: (
          await orm
            .select()
            .from(models)
            .where(eq(models.project, p))
            .orderBy(desc(models.last_revision))
            .limit(10)
            .all()
        ).map(describe),
      });
    case "prefer": {
      const { chosen, rejected, reason = "" } = input;
      const x = delta(features(chosen), features(rejected));
      const result =
        await orm.run(sql`INSERT OR IGNORE INTO revisions(project,chosen,rejected,reason,features,origin)
      SELECT ${p},${chosen},${rejected},${reason},${JSON.stringify(x)},${input.origin ?? (reason.startsWith("[synthetic:") ? "synthetic" : reason.startsWith("[git-reviewed] ") ? "git" : "manual")} WHERE NOT EXISTS(SELECT 1 FROM revisions WHERE project=${p} AND chosen=${rejected} AND rejected=${chosen})`);
      if (
        !result.meta.changes &&
        (await orm.get(
          sql`SELECT id FROM revisions WHERE project=${p} AND chosen=${rejected} AND rejected=${chosen}`,
        ))
      )
        return bad(
          "逆の選択が記録済みです。好みの記録を確認してください。",
          409,
        );
      return Response.json({
        recorded: result.meta.changes > 0,
        informative: x.some(Boolean),
      });
    }
    case "train": {
      const rows = await orm.all<{
        id: number;
        features: string;
        disposition: string | null;
      }>(sql`SELECT r.id,r.features,d.disposition FROM revisions r
 LEFT JOIN revision_decisions d ON d.revision_id=r.id WHERE r.project=${p} ORDER BY r.id DESC LIMIT 1000`);
      const samples = rows
        .filter((r) => !r.disposition || r.disposition === "style")
        .map((r) => JSON.parse(r.features))
        .filter((x) => x.some(Boolean));
      if (!samples.length)
        return bad(
          "文体の特徴が異なる採用・不採用のペアを登録してください。",
          409,
        );
      let validation = null;
      if (samples.length >= 10) {
        const n = Math.floor(samples.length / 5),
          trial = fit(samples.slice(n));
        const margins = samples.slice(0, n).map((x) => dot(trial, x));
        validation = {
          total: n,
          correct: margins.filter((m) => m > 0).length,
          ties: margins.filter((m) => m === 0).length,
        };
      }
      const trained = {
        project: p,
        weights: JSON.stringify(fit(samples)),
        pairs: samples.length,
        last_revision: rows[0].id,
        validation: JSON.stringify(validation),
      };
      await orm
        .insert(models)
        .values(trained)
        .onConflictDoUpdate({
          target: [models.project, models.last_revision],
          set: {
            stale: 0,
            weights: trained.weights,
            pairs: trained.pairs,
            validation: trained.validation,
            trained_at: sql`CURRENT_TIMESTAMP`,
          },
          setWhere: sql`models.stale=1 OR models.weights != excluded.weights OR models.pairs != excluded.pairs OR models.validation IS NOT excluded.validation`,
        })
        .run();
      return Response.json({ model: describe(await latest(db, p)) });
    }
    case "rank": {
      const model = await latest(db, p);
      if (!model) return bad("先に選好モデルを学習してください。", 409);
      const w = JSON.parse(model.weights);
      return Response.json({
        model: describe(model),
        ranking: input.candidates
          .map((text, index) => ({ index, score: dot(w, features(text)) }))
          .sort((a, b) => b.score - a.score),
      });
    }
  }
}

// Compare two temporary models on the same later, non-synthetic choices.
// Do not replace the active model or mix synthetic targets into validation.
async function compare(orm: ReturnType<typeof database>, p: string) {
  const rows = await orm.all<{ id: number; origin: string; features: string }>(
    sql`SELECT r.id,origin,features FROM revisions r LEFT JOIN revision_decisions d ON d.revision_id=r.id WHERE project=${p} AND (d.disposition IS NULL OR d.disposition='style') AND origin IN ('git','manual','synthetic') ORDER BY r.id DESC LIMIT 1000`,
  );
  const samples = rows
    .map((r) => ({ id: r.id, origin: r.origin, x: JSON.parse(r.features) }))
    .filter((r) => r.x.some(Boolean));
  const choices = samples.filter((r) => r.origin !== "synthetic");
  const human = choices.map((r) => r.x);
  const n = Math.floor(human.length / 5);
  const cutoff = choices[n - 1]?.id ?? Infinity;
  const synthetic = samples
    .filter((r) => r.origin === "synthetic" && r.id < cutoff)
    .map((r) => r.x);
  if (human.length < 10 || !synthetic.length)
    return {
      available: false,
      human: human.length,
      synthetic: synthetic.length,
    };
  const test = human.slice(0, n);
  const measure = (training: number[][]) => {
    const weights = fit(training);
    const margins = test.map((x) => dot(weights, x));
    return {
      correct: margins.filter((x) => x > 0).length,
      ties: margins.filter((x) => x === 0).length,
    };
  };
  return {
    available: true,
    synthetic: synthetic.length,
    human: human.length,
    total: n,
    syntheticOnly: measure(synthetic),
    withHuman: measure([...synthetic, ...human.slice(n)]),
  };
}
