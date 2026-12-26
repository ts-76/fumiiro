import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  mkdirSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { asset } from "./release.mjs";
const tmp = mkdtempSync(join(tmpdir(), "fumiiro-npm-"));
const env = {
  HOME: tmp,
  PATH: process.env.PATH,
  npm_config_offline: "true",
  npm_config_audit: "false",
  npm_config_fund: "false",
};
function command(cwd, exe, args) {
  return execFileSync(exe, args, { cwd, env, encoding: "utf8", stdio: "pipe" });
}
try {
  const packed = JSON.parse(
    command(resolve("dist/npm"), "npm", [
      "pack",
      "--ignore-scripts",
      "--json",
      "--pack-destination",
      resolve("dist"),
    ]),
  );
  const pack = packed.fumiiro ?? packed[0];
  assert.deepEqual(pack.files.map((f) => f.path).sort(), [
    "LICENSE.md",
    "README.md",
    "cli.mjs",
    "package.json",
  ]);
  command(tmp, "npm", [
    "install",
    "--offline",
    "--ignore-scripts",
    resolve("dist", pack.filename),
  ]);
  const cli = join(tmp, "node_modules/.bin/fumiiro");
  const call = (...args) => command(tmp, cli, args);
  assert.match(call("--help"), /fumiiro sync/);
  call("deploy", "--dry-run", "--bundle", resolve("dist", asset));
  call("init", "--project", "demo", "--folder", "docs", "--published-only");
  mkdirSync(join(tmp, "docs"));
  writeFileSync(
    join(tmp, "docs/example.md"),
    "---\npublished: true\n---\nExample",
  );
  writeFileSync(join(tmp, "docs/draft.md"), "Private");
  assert.deepEqual(JSON.parse(call("sync", "--dry-run")).files, ["example.md"]);
  assert.throws(() => call("review", "docs/draft.md"), /FUMIIRO_ENDPOINT/);
  const bundle = readFileSync(
    join(tmp, "node_modules/fumiiro/cli.mjs"),
    "utf8",
  );
  assert.ok(!bundle.includes(process.cwd()));
  const local = join(tmp, "bin");
  mkdirSync(local);
  const script = join(local, "wrangler");
  writeFileSync(
    script,
    `#!/bin/sh
set -eu
unset NODE_OPTIONS CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID
if [ "$1" = d1 ]; then
  "$WRANGLER" d1 migrations apply DB --local --persist-to "$HOME/test-db" --force
elif [ "$1" = deploy ]; then
  "$WRANGLER" deploy --dry-run
  touch "$HOME/deployed"
else
  exit 1
fi
`,
    { mode: 0o700 },
  );
  Object.assign(env, {
    PATH: local + ":" + env.PATH,
    WRANGLER: resolve("node_modules/.bin/wrangler"),
    CLOUDFLARE_API_TOKEN: "fixture",
    NODE_OPTIONS:
      "--import=" +
      new URL("./tests/cloudflare-fixture.mjs", import.meta.url).href,
  });
  call(
    "deploy",
    "--yes",
    "--email",
    "owner@example.org",
    "--account",
    "a".repeat(32),
    "--name",
    "demo",
    "--bundle",
    resolve("dist", asset),
  );
  call("upgrade", "--yes", "--bundle", resolve("dist", asset));
  assert.ok(
    !readFileSync(
      join(tmp, ".config/fumiiro/deployment.json"),
      "utf8",
    ).includes("fixture"),
  );
  console.log(
    "Verified",
    pack.filename,
    pack.size,
    "bytes",
    pack.files.map((f) => f.path),
  );
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
