import { build } from "esbuild";
import { readFile, writeFile, glob, mkdir, copyFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { version, asset, allowed } from "./release.mjs";
const files = {};
for (const root of ["ssr", "client", "migrations"]) {
  const cwd = root === "migrations" ? "." : "dist";
  for await (const path of glob(root + "/**/*", { cwd })) {
    const key = path.replaceAll("\\", "/");
    if (!allowed.test(key)) continue;
    files[key] = (await readFile(cwd + "/" + path)).toString("base64");
  }
}
for (const name of [
  "ssr/index.js",
  "client/index.html",
  "client/_headers",
  "migrations/0001_library.sql",
  "migrations/0002_feedback.sql",
  "migrations/0003_decisions.sql",
])
  if (!files[name]) throw Error("Missing " + name);
const bytes = gzipSync(
  JSON.stringify(
    Object.fromEntries(
      Object.entries(files).sort(([a], [b]) => a.localeCompare(b, "en")),
    ),
  ),
);
const hash = createHash("sha256").update(bytes).digest("hex");
await writeFile("dist/" + asset, bytes);
await writeFile("dist/" + asset + ".sha256", hash + "  " + asset + "\n");
const dir = "dist/npm";
await mkdir(dir, { recursive: true });
await build({
  entryPoints: ["cli.mjs"],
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
