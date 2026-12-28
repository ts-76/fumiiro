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
import { asset } from "../src/shared/release.ts";
const tmp = mkdtempSync(join(tmpdir(), "fumiiro-npm-"));
const env = {
  HOME: tmp,
  PATH: process.env.PATH,
  npm_config_offline: "true",
  npm_config_audit: "false",
  npm_config_fund: "false",
};
function command(cwd: string, exe: string, args: string[]) {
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
  assert.deepEqual(pack.files.map((f: { path: string }) => f.path).sort(), [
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
  const call = (...args: string[]) => command(tmp, cli, args);
  assert.match(call("--help"), /fumiiro sync/);
  assert.match(call("skills"), /yomiyasu/);
  assert.match(
    call("skills", "info", "suiko"),
    /github.com\/nwiizo\/suiko\/releases/,
  );
  assert.throws(() => call("skills", "info", "unknown"));
  call("deploy", "--dry-run", "--bundle", resolve("dist", asset));
  call("init", "--project", "demo", "--folder", "docs", "--published-only");
  mkdirSync(join(tmp, "docs"));
  writeFileSync(
    join(tmp, "docs/example.md"),
    "---\npublished: true\n---\nExample",
  );
  writeFileSync(join(tmp, "docs/draft.md"), "Private");
  assert.deepEqual(JSON.parse(call("sync", "--dry-run")).files, [
    "docs/example.md",
  ]);
  assert.throws(() => call("review", "docs/draft.md"), /FUMIIRO_ENDPOINT/);
  const bundle = readFileSync(
    join(tmp, "node_modules/fumiiro/cli.mjs"),
    "utf8",
  );
  assert.ok(!bundle.includes(process.cwd()));
  // Exercise the installed bin, including the path persisted by Git hooks.
  command(tmp, "git", ["init", "-b", "main"]);
  command(tmp, "git", ["add", "docs/example.md"]);
  command(tmp, "git", [
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=test@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-m",
    "fixture",
  ]);
  const revisions = [
    "revisions",
    "--project",
    "demo",
    "--folder",
    "docs",
    "--branch",
    "main",
  ];
  call(...revisions, "install");
  const snapshot = join(tmp, ".git/fumiiro/demo/candidates.jsonl");
  rmSync(snapshot);
  command(tmp, "sh", [".git/hooks/post-commit"]);
  assert.equal(readFileSync(snapshot, "utf8"), "");
  call(...revisions, "uninstall");
  const local = join(tmp, "bin");
  mkdirSync(local);
  const script = join(local, "cf");
  writeFileSync(
    script,
    `#!/bin/sh
set -eu
unset NODE_OPTIONS CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID
if [ "$*" = "--version" ]; then
  "$CF_BIN" --version
elif [ "$*" = "d1 migrations apply 01234567-1234-4234-8234-123456789abc --dir migrations" ]; then
  "$CF_BIN" "$@" --local --persist-to "$HOME/test-db"
elif [ "$*" = "deploy --prebuilt --no-provision" ]; then
  "$CF_BIN" "$@" --dry-run
  touch "$HOME/deployed"
else
  exit 1
fi
`,
    { mode: 0o700 },
  );
  Object.assign(env, {
    PATH: local + ":" + env.PATH,
    CF_BIN: resolve("node_modules/.bin/cf"),
    CLOUDFLARE_API_TOKEN: "fixture",
    NODE_OPTIONS:
      "--import=" +
      new URL("../tests/cloudflare-fixture.mjs", import.meta.url).href,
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
    pack.files.map((f: { path: string }) => f.path),
  );
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
