import type { DB, Input } from "./types.ts";
import { sql } from "drizzle-orm";
import { database } from "./db.ts";

export async function purposePolicy(db: DB, project: string, purpose?: string) {
  if (!purpose) return "";
  const row = await database(db).get<{ instructions: string }>(
    sql`SELECT instructions FROM writing_purposes WHERE project=${project} AND purpose=${purpose}`,
  );
  return row?.instructions ?? "";
}

export async function feedback(
  db: DB,
  { project, eventId, purpose, variant, outcome, skills }: Input<"feedback">,
) {
  const used = [...new Set(skills)].sort().join(",");
  const orm = database(db);
  const result = await orm.run(
    sql`INSERT OR IGNORE INTO writing_outcomes(project,event_id,purpose,variant,outcome,skills) VALUES(${project},${eventId},${purpose},${variant},${outcome},${used})`,
  );
  if (result.meta.changes) return Response.json({ recorded: true });
  const existing = await orm.get(
    sql`SELECT 1 FROM writing_outcomes WHERE project=${project} AND event_id=${eventId} AND purpose=${purpose} AND variant=${variant} AND outcome=${outcome} AND skills=${used}`,
  );
  return existing
    ? Response.json({ recorded: false })
    : Response.json(
        { error: "同じIDで異なる記録があります。" },
        { status: 409 },
      );
}

export async function report(db: DB, project: string) {
  const orm = database(db);
  const outcomes = await orm.all<{
    month: string;
    purpose: string;
    variant: string;
    skills: string;
    total: number;
    accepted: number;
    edited: number;
    rejected: number;
  }>(sql`SELECT substr(recorded_at,1,7) AS month,purpose,variant,skills,count(*) AS total,
 sum(outcome='accepted') AS accepted,sum(outcome='edited') AS edited,sum(outcome='rejected') AS rejected
 FROM writing_outcomes WHERE project=${project} GROUP BY month,purpose,variant,skills ORDER BY month DESC,purpose,variant,skills`);
  const origins = await orm.all(
    sql`SELECT origin,count(*) AS total FROM revisions WHERE project=${project} GROUP BY origin`,
  );
  return {
    project,
    origins,
    outcomes: outcomes.map((r) => ({
      ...r,
      skills: r.skills ? r.skills.split(",") : [],
      unchangedRate: r.accepted / r.total,
    })),
  };
}
