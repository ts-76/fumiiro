const labels = [
  "文の長さ",
  "段落の長さ",
  "敬体の割合",
  "感嘆符の頻度",
  "読点の頻度",
  "箇条書きの割合",
  "一人称の頻度",
  "疑問文の頻度",
];
export function features(text) {
  const prose = text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .trim();
  const sentences =
    prose.split(/[。！？!?\n]+/).filter((s) => s.trim()).length || 1;
  const paragraphs = prose.split(/\n\s*\n/).length;
  const count = (re) => (prose.match(re) || []).length / sentences;
  return [
    prose.length / sentences / 80,
    prose.length / paragraphs / 250,
    count(/(?:です|ます|でした|ました|ません)[。！？!?\n]/g),
    count(/[！!]/g),
    count(/、/g),
    count(/^\s*[-*] /gm),
    count(/自分|私|僕/g),
    count(/[？?]/g),
  ].map((x) => Math.min(x, 2));
}
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const delta = (a, b) => a.map((x, i) => x - b[i]);
function fit(rows) {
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
function describe(model) {
  if (!model) return null;
  const weights = JSON.parse(model.weights);
  const tendencies = weights
    .map((w, i) => ({ label: labels[i], weight: +w.toFixed(3) }))
    .filter((x) => Math.abs(x.weight) > 0.05)
    .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
  return {
    id: model.id,
    pairs: model.pairs,
    trainedAt: model.trained_at,
    validation: JSON.parse(model.validation),
    tendencies,
  };
}
export const actions = [
  "projects",
  "profile",
  "configure",
  "prefer",
  "history",
  "train",
  "rank",
  "documents-list",
];
const bad = (message, status = 400) =>
  Response.json({ error: message }, { status });
const valid = (s) => typeof s === "string" && s.trim() && s.length <= 16000;
const latest = (db, p) =>
  db
    .prepare(
      "SELECT * FROM models WHERE project=? ORDER BY last_revision DESC LIMIT 1",
    )
    .bind(p)
    .first();
export async function profile(db, p) {
  const settings = await db
    .prepare("SELECT instructions FROM profiles WHERE project=?")
    .bind(p)
    .first();
  const model = await latest(db, p);
  return { instructions: settings?.instructions ?? "", model: describe(model) };
}
export async function preferences(db, action, input) {
  const {
    project: p,
    chosen,
    rejected,
    reason = "",
    instructions,
    candidates,
  } = input;
  const all = async (sql, ...args) =>
    (
      await db
        .prepare(sql)
        .bind(...args)
        .all()
    ).results;
  switch (action) {
    case "projects":
      return Response.json({
        projects: (
          await all(
            "SELECT project FROM profiles UNION SELECT project FROM library UNION SELECT project FROM revisions ORDER BY project",
          )
        ).map((r) => r.project),
      });
    case "documents-list":
      return Response.json({
        documents: await all(
          "SELECT source,chunks,indexed_at FROM documents WHERE project=? AND id IN (SELECT value FROM json_each((SELECT ids FROM library WHERE project=?))) ORDER BY source",
          p,
          p,
        ),
      });
    case "configure":
      if (typeof instructions !== "string" || instructions.length > 2000)
        return bad("Profile must be at most 2000 characters");
      await db
        .prepare(
          "INSERT OR REPLACE INTO profiles(project,instructions) VALUES(?,?)",
        )
        .bind(p, instructions)
        .run();
      return Response.json({ instructions });
    case "profile":
      return Response.json(await profile(db, p));
    case "history":
      return Response.json({
        revisions: await all(
          "SELECT id,chosen,rejected,reason,recorded_at FROM revisions WHERE project=? ORDER BY id DESC LIMIT 25",
          p,
        ),
        models: (
          await all(
            "SELECT * FROM models WHERE project=? ORDER BY last_revision DESC LIMIT 10",
            p,
          )
        ).map(describe),
      });
    case "prefer": {
      if (
        !valid(chosen) ||
        !valid(rejected) ||
        chosen.trim() === rejected.trim() ||
        typeof reason !== "string" ||
        reason.length > 500
      )
        return bad("Two distinct texts required");
      const x = delta(features(chosen), features(rejected));
      const result = await db
        .prepare(
          "INSERT OR IGNORE INTO revisions(project,chosen,rejected,reason,features) VALUES(?,?,?,?,?)",
        )
        .bind(p, chosen, rejected, reason, JSON.stringify(x))
        .run();
      return Response.json({
        recorded: result.meta.changes > 0,
        informative: x.some(Boolean),
      });
    }
    case "train": {
      const rows = await all(
        "SELECT id,features FROM revisions WHERE project=? ORDER BY id DESC LIMIT 1000",
        p,
      );
      const samples = rows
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
      await db
        .prepare(
          "INSERT OR IGNORE INTO models(project,weights,pairs,last_revision,validation) VALUES(?,?,?,?,?)",
        )
        .bind(
          p,
          JSON.stringify(fit(samples)),
          samples.length,
          rows[0].id,
          JSON.stringify(validation),
        )
        .run();
      return Response.json({ model: describe(await latest(db, p)) });
    }
    case "rank": {
      if (
        !Array.isArray(candidates) ||
        candidates.length < 2 ||
        candidates.length > 10 ||
        !candidates.every(valid)
      )
        return bad("2–10 candidates required");
      const model = await latest(db, p);
      if (!model) return bad("先に選好モデルを学習してください。", 409);
      const w = JSON.parse(model.weights);
      return Response.json({
        model: describe(model),
        ranking: candidates
          .map((text, index) => ({ index, score: dot(w, features(text)) }))
          .sort((a, b) => b.score - a.score),
      });
    }
  }
}
