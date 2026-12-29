import { build } from "esbuild";
import { readFile, writeFile, glob, mkdir, copyFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { version, asset, allowed, required } from "../src/shared/release.ts";
import { output } from "../src/shared/cloudflare.ts";
const files: Record<string, string> = {};
for (const root of ["workers", "migrations"]) {
  const cwd = root === "migrations" ? "." : output;
  for await (const path of glob(root + "/**/*", { cwd })) {
    const key = path.replaceAll("\\", "/");
    if (!allowed.test(key)) continue;
    files[key] = (await readFile(cwd + "/" + path)).toString("base64");
  }
}
files["config.json"] = (await readFile(output + "/config.json")).toString(
  "base64",
);
const worker = "workers/default/worker.config.json";
const template = JSON.parse(Buffer.from(files[worker], "base64").toString());
delete template.env;
for (const key of Object.keys(template.manifest.modules)) {
  if (key.endsWith(".map")) delete template.manifest.modules[key];
  else if (!files["workers/default/bundle/" + key])
    throw Error("Missing module " + key);
}
files[worker] = Buffer.from(JSON.stringify(template)).toString("base64");
for (const name of required) if (!files[name]) throw Error("Missing " + name);
const bytes = gzipSync(
  JSON.stringify(
    Object.fromEntries(
      Object.entries(files).sort(([a], [b]) => a.localeCompare(b, "en")),
    ),
  ),
);
// Normalize the gzip OS byte before hashing. The existing 0.6.1 asset
// was built on macOS (19). Future archives use the portable unknown OS (255).
bytes[9] = version === "0.6.1" ? 19 : 255;
const hash = createHash("sha256").update(bytes).digest("hex");
await writeFile("dist/" + asset, bytes);
await writeFile("dist/" + asset + ".sha256", hash + "  " + asset + "\n");
const dir = "dist/npm";
await mkdir(dir, { recursive: true });
await build({
  entryPoints: ["src/cli/index.ts"],
  outfile: dir + "/cli.mjs",
  bundle: true,
  platform: "node",
  mainFields: ["module", "main"],
  format: "esm",
  target: "node24",
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
  define: { __FUMIIRO_DIGEST__: JSON.stringify(hash) },
  legalComments: "inline",
});
const licenses = await Promise.all(
  [
    "../../LICENSE.md",
    "node_modules/jsonc-parser/LICENSE.md",
    "node_modules/yaml/LICENSE",
  ].map((path) => readFile(path, "utf8")),
);
await writeFile(dir + "/LICENSE.md", licenses.join("\n\n---\n\n"));
await copyFile("CLI.md", dir + "/README.md");
await writeFile(
  dir + "/package.json",
  JSON.stringify(
    {
      name: "fumiiro",
      version,
      description:
        "Self-hosted writing review and style preferences on Cloudflare",
      type: "module",
      license: "MIT",
      repository: {
        type: "git",
        url: "git+https://github.com/ts-76/fumiiro.git",
        directory: "packages/fumiiro",
      },
      engines: { node: ">=24" },
      bin: { fumiiro: "cli.mjs" },
      files: ["cli.mjs", "LICENSE.md", "README.md"],
      publishConfig: { access: "public" },
    },
    null,
    2,
  ) + "\n",
);
