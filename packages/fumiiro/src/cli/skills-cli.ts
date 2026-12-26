import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, delimiter, isAbsolute } from "node:path";
import { catalog } from "../shared/catalog.ts";

function present(path: string, mode: number) {
  try {
    accessSync(path, mode);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function inspectSkill(
  item: (typeof catalog)[number],
  cwd = process.cwd(),
  home = homedir(),
  env = process.env,
) {
  const roots = [cwd, home].flatMap((root) =>
    [".agents", ".claude", ".codex"].map((dir) => join(root, dir, "skills")),
  );
  for (const root of [env.CODEX_HOME, env.CLAUDE_CONFIG_DIR])
    if (root) roots.push(join(root, "skills"));
  const installed = roots.some((root) =>
    present(join(root, item.name, "SKILL.md"), constants.R_OK),
  );
  const cli = item.cli
    ? (env.PATH ?? "")
        .split(delimiter)
        .filter(isAbsolute)
        .some((dir) =>
          present(
            join(dir, item.cli + (process.platform === "win32" ? ".exe" : "")),
            constants.X_OK,
          ),
        )
    : undefined;
  return { installed, cli };
}

export function showSkills(args: string[]) {
  const items =
    args.length === 0
      ? catalog
      : args.length === 2 && args[0] === "info"
        ? catalog.filter((s) => s.name === args[1])
        : [];
  if (!items.length)
    throw Error(
      "fumiiro skills [info " + catalog.map((s) => s.name).join("|") + "]",
    );
  const state = (ok: boolean) => (ok ? "検出" : "未検出");
  console.log("外部スキル（すべて任意）");
  for (const item of items) {
    const { installed, cli } = inspectSkill(item);
    console.log(
      "\n" +
        item.name +
        (item.recommended ? "（おすすめ）" : "") +
        " · " +
        item.description,
    );
    console.log(
      "  Skill " +
        state(installed) +
        (item.cli ? " ／ CLI " + state(!!cli) : ""),
    );
    if (args.length || !installed)
      console.log("  導入手順 (" + item.license + ") " + item.repository);
    if (item.cli && (args.length || !cli))
      console.log("  " + item.note + "\n  " + item.releases);
  }
  console.log(
    "\n標準ディレクトリと PATH 上のファイルのみ確認。インストールや実行は行いません。",
  );
}
