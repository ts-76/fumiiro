// Void emits both Cloudflare CLI output and a Wrangler-compatible Worker.
// Package the latter with the explicitly selected self-hosted bindings.
import { readFile, writeFile, access } from "node:fs/promises";
import ts from "typescript";
const profile = process.argv[2];
if (!["basic", "library"].includes(profile))
  throw Error("Choose basic or library");
const file =
  profile === "library" ? "wrangler.library.jsonc" : "wrangler.jsonc";
const { config, error } = ts.parseConfigFileTextToJson(
  file,
  await readFile(file, "utf8"),
);
if (error) throw Error("Invalid JSONC in " + file);
if (
  !config.vars?.CF_ACCESS_TEAM_DOMAIN ||
  !config.vars?.CF_ACCESS_AUD ||
  config.vars.CF_ACCESS_AUD === "YOUR_ACCESS_APPLICATION_AUD"
)
  throw Error("Set Cloudflare Access domain and AUD in " + file);
if (
  profile === "library" &&
  (!config.d1_databases?.some((d) => d.binding === "DB") ||
    !config.r2_buckets?.some((b) => b.binding === "DOCUMENTS") ||
    !config.vectorize?.some((i) => i.binding === "INDEX"))
)
  throw Error("Missing library bindings");
await access("dist/ssr/index.js");
await access("dist/client/index.html");
config.main = "./ssr/index.js";
config.assets = { directory: "./client", binding: "ASSETS" };
config.preview_urls = false;
config.compatibility_flags = [
  ...new Set([...(config.compatibility_flags ?? []), "nodejs_als"]),
];
for (const db of config.d1_databases ?? [])
  if (db.migrations_dir) db.migrations_dir = "../" + db.migrations_dir;
await writeFile(
  "dist/wrangler." + profile + ".json",
  JSON.stringify(config, null, 2),
);
console.log("Prepared", config.name, profile);
