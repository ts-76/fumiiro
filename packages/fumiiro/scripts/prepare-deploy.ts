import { readFile, cp, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  workerConfig,
  configureOutput,
  output,
} from "../src/shared/cloudflare.ts";

const profile = process.argv[2];
if (!["basic", "library"].includes(profile))
  throw Error("Choose basic or library");
const dir = join("dist", profile);
await rm(dir, { recursive: true, force: true });
const file = "cloudflare." + profile + ".local.json";
const config = JSON.parse(await readFile(file, "utf8"));
if (
  !config.name ||
  !config.vars?.CF_ACCESS_TEAM_DOMAIN?.endsWith(".cloudflareaccess.com") ||
  config.vars.CF_ACCESS_TEAM_DOMAIN === "your-team.cloudflareaccess.com" ||
  !config.vars.CF_ACCESS_AUD ||
  config.vars.CF_ACCESS_AUD === "YOUR_ACCESS_APPLICATION_AUD"
)
  throw Error("Set Worker name, Cloudflare Access domain and AUD in " + file);
if (
  profile === "library" &&
  (!config.database?.name ||
    !config.database.id ||
    /^0[-0]+$/.test(config.database.id) ||
    !config.bucket ||
    !config.index)
)
  throw Error("Missing library bindings");
await cp(output, join(dir, output), { recursive: true });
await configureOutput(dir, workerConfig(config));
console.log("Prepared", config.name, profile);
