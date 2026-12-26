import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const output = ".cloudflare/output/v1";
type Profile = {
  name: string;
  vars: Record<string, string>;
  database?: { id: string; name: string };
  bucket?: string;
  index?: string;
};

export function workerConfig({ name, vars, database, bucket, index }: Profile) {
  return {
    name,
    compatibilityDate: "2026-12-01",
    workersDev: true,
    previewUrls: false,
    env: {
      ...Object.fromEntries(
        Object.entries(vars).map(([key, value]) => [
          key,
          { type: "text", value },
        ]),
      ),
      AI: { type: "ai" },
      ASSETS: { type: "assets" },
      ...(database && { DB: { type: "d1", ...database } }),
      ...(bucket && { DOCUMENTS: { type: "r2", name: bucket } }),
      ...(index && { INDEX: { type: "vectorize", name: index } }),
    },
  };
}

export async function configureOutput(
  dir: string,
  config: ReturnType<typeof workerConfig>,
) {
  const file = join(dir, output, "workers/default/worker.config.json");
  const template = JSON.parse(await readFile(file, "utf8"));
  await writeFile(file, JSON.stringify({ ...template, ...config }));
}
