type Options = {
  project: string;
  branch: string;
  folder: string;
  publishedOnly?: boolean;
};
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
  unlinkSync,
} from "node:fs";
import { join, resolve } from "node:path";

import { features } from "../shared/features.ts";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 128 * 1024 * 1024 });
function body(raw: string, publishedOnly?: boolean) {
  const text = raw.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  const meta = text.match(/^---\n([\s\S]*?)\n---[ \t]*\n/);
  if (
    publishedOnly &&
    (!meta ||
      !/^published:[ \t]*true[ \t]*$/m.test(meta[1]) ||
      /^published_at:/m.test(meta[1]))
  )
    return null;
  return text.slice(meta?.[0].length ?? 0);
}
function lines(text: string) {
  let fence = "";
  const result = [];
  for (const line of text.split("\n")) {
    const marker = line.trimStart().match(/^(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && marker === line.trim()) fence = "";
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    if (/^ {4}|^\t/.test(line)) continue;
    const s = line.trim();
    if (
      s.length < 12 ||
      s.length > 800 ||
      /^(?:[#>|<!@:]|[-*+] |\d+\. )|https?:|\]\(|[<>]|(?:password|secret|token|api[_-]?key)\s*[:=]/i.test(
        s,
      )
    )
      continue;
    if (/[\p{L}]/u.test(s)) result.push(s);
  }
  return [...new Set(result)];
}
function signature(s: string) {
  return JSON.stringify(
    s.match(
      /`[^`]*`|[a-zA-Z0-9][\w.\-+]*|[０-９]+|[一二三四五六七八九十百千万億]+|未検証|未確認|不要|必要|禁止|できない|できません|ない|ません|なく|なかった|可能|のみ|必ず|場合|以降|以前|以上|以下|推奨|[!?！？]|[^\s]+@[^\s]+/gu,
    ) ?? [],
  );
}
function grams(s: string) {
  const text = s.replace(/[\s、。]/g, "");
  return new Set(
    Array.from({ length: text.length - 1 }, (_, i) => text.slice(i, i + 2)),
  );
}
function similarity(a: Set<string>, b: Set<string>) {
  let common = 0;
  for (const key of a) if (b.has(key)) common++;
  return (2 * common) / (a.size + b.size);
}
export function extract(before: string, after: string) {
  const left = lines(before),
    right = lines(after);
  const removed = left.filter((s) => !right.includes(s)),
    added = right.filter((s) => !left.includes(s));
  const candidates: { chosen: string; rejected: string; score: number }[] = [];
  for (const old of removed) {
    const a = grams(old);
    for (const next of added) {
      if (
        Math.min(old.length, next.length) / Math.max(old.length, next.length) <
          0.68 ||
        signature(old) !== signature(next)
      )
        continue;
      const score = similarity(a, grams(next));
      if (score < 0.55 || old.replace(/\s/g, "") === next.replace(/\s/g, ""))
        continue;
      const f = features(old);
      if (features(next).every((v, i) => v === f[i])) continue;
      candidates.push({ chosen: next, rejected: old, score });
    }
  }
  return candidates.filter(
    (c) =>
      !candidates.some(
        (other) =>
          other !== c &&
          (other.chosen === c.chosen || other.rejected === c.rejected) &&
          other.score >= c.score - 0.04,
      ),
  );
}

export function collect({ folder, publishedOnly, branch }: Options) {
  const target = "refs/heads/" + branch;
  const tree = git(
    "-c",
    "core.quotePath=false",
    "ls-tree",
    "-r",
    "--full-tree",
    target,
    "--",
    folder,
  );
  const current = new Map<string, string>();
  for (const line of tree.split("\n")) {
    const match = line.match(
      /^100(?:644|755) blob (\w+)\t(.+\.(?:txt|md|mdx))$/i,
    );
    if (match) current.set(match[2], match[1]);
  }
  const changes = [],
    ids = new Set(current.values());
  let commit = "";
  for (const line of git(
    "-c",
    "core.quotePath=false",
    "log",
    "--first-parent",
    "--diff-merges=first-parent",
    "--format=@%H",
    "--raw",
    "--no-abbrev",
    "--no-renames",
    "--diff-filter=M",
    target,
    "--",
    folder,
  ).split("\n")) {
    if (line.startsWith("@")) {
      commit = line.slice(1);
      continue;
    }
    const m = line.match(
      /^:100(?:644|755) 100(?:644|755) (\w+) (\w+) M\t(.+)$/,
    );
    if (!m || !current.has(m[3])) continue;
    ids.add(m[1]);
    ids.add(m[2]);
    changes.push({ commit, source: m[3], old: m[1], next: m[2] });
  }
  const blobs = new Map<string, string | null>();
  if (ids.size) {
    const buf = execFileSync("git", ["cat-file", "--batch"], {
      input: [...ids].join("\n") + "\n",
      maxBuffer: 128 * 1024 * 1024,
    });
    let offset = 0;
    for (const id of ids) {
      const end = buf.indexOf(10, offset);
      const [oid, type, len] = buf.toString("ascii", offset, end).split(" ");
      if (oid !== id || type !== "blob") throw Error("Incomplete Git history");
      offset = end + 1;
      blobs.set(
        id,
        body(buf.toString("utf8", offset, offset + Number(len)), publishedOnly),
      );
      offset += Number(len) + 1;
    }
  }
  const rows = new Map<
    string,
    {
      id: string;
      source: string;
      commit: string;
      chosen: string;
      rejected: string;
      similarity: number;
      origin: "git";
      status: "pending" | "approved" | "skipped" | "sent";
    }
  >();
  for (const { commit, source, old, next } of changes) {
    const before = blobs.get(old),
      after = blobs.get(next),
      latest = blobs.get(current.get(source)!);
    if (!before || !after || !latest) continue;
    for (const { chosen, rejected, score } of extract(before, after)) {
      if (!latest.includes(chosen) || latest.includes(rejected)) continue;
      const id = hash(JSON.stringify([source, chosen, rejected])).slice(0, 24);
      if (!rows.has(id))
        rows.set(id, {
          id,
          source,
          commit,
          chosen,
          rejected,
          similarity: +score.toFixed(3),
          origin: "git",
          status: "pending",
        });
    }
  }
  return [...rows.values()];
}

function save(path: string, data: string) {
  const tmp = path + "." + randomUUID();
  writeFileSync(tmp, data, { mode: 0o600 });
  renameSync(tmp, path);
}

const hooks = ["post-commit", "post-merge", "post-rewrite"];
function install(root: string, options: Options, remove: boolean) {
  const marker = "# Fumiiro managed revision collector " + options.project;
  const configured = git(
    "config",
    "--get-regexp",
    "^core\\.hookspath$|^core\\.repositoryformatversion$",
  );
  if (/^core\.hookspath /im.test(configured))
    throw Error(
      "Custom hooksPath configured. Add the collect command to your existing hooks.",
    );
  const dir = join(root, "hooks");
  mkdirSync(dir, { recursive: true });
  const paths = hooks.map((h) => join(dir, h));
  for (const path of paths)
    if (
      existsSync(path) &&
      !readFileSync(path, "utf8").startsWith("#!/bin/sh\n" + marker + "\n")
    )
      throw Error("Existing hook preserved: " + path);
  const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
  const command = [
    process.execPath,
    resolve(process.argv[1]),
    "revisions",
    "collect",
    "--project",
    options.project,
    "--folder",
    options.folder,
    "--branch",
    options.branch,
    ...(options.publishedOnly ? ["--published-only"] : []),
  ]
    .map(quote)
    .join(" ");
  for (const path of paths) {
    if (existsSync(path)) unlinkSync(path);
    if (!remove)
      writeFileSync(
        path,
        "#!/bin/sh\n" +
          marker +
          "\n" +
          command +
          " </dev/null >/dev/null || echo 'Fumiiro: collection failed; run revisions collect' >&2\nexit 0\n",
        { mode: 0o755, flag: "wx" },
      );
  }
}

export async function revisions(
  options: Partial<Options>,
  args: string[],
  post: (route: string, body: object) => Promise<unknown>,
) {
  const { project, branch, folder } = options;
  if (
    !project ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(project) ||
    !folder ||
    folder.startsWith("/") ||
    folder.split("/").includes("..") ||
    /[:*?[\n]/.test(folder) ||
    !branch
  )
    throw Error(
      "Specify --project, --branch and a repository-relative --folder",
    );
  if (git("rev-parse", "--show-prefix").trim())
    throw Error("Run from the repository root");
  const root = resolve(git("rev-parse", "--git-common-dir").trim());
  const dir = join(root, "fumiiro", project);
  const path = join(dir, "candidates.jsonl");
  const [action, ...ids] = args;
  if (action === "uninstall") {
    install(root, { ...options, project, branch, folder }, true);
    return;
  }
  if (
    !["collect", "install", "list", "approve", "skip", "send"].includes(action)
  )
    throw Error("Use revisions install|collect|list|approve|skip|send");
  if (["approve", "skip"].includes(action) !== Boolean(ids.length))
    throw Error("Specify IDs only for approve or skip");
  mkdirSync(dir, { recursive: true, mode: 0o700 });

  const snapshot = git("rev-parse", "--verify", "refs/heads/" + branch).trim();
  const rows = collect({ ...options, project, branch, folder });
  // Retain prior decisions separately when an edit is superseded or unpublished.
  const decisionsPath = join(dir, "decisions.json");
  const decisions = existsSync(decisionsPath)
    ? JSON.parse(readFileSync(decisionsPath, "utf8"))
    : {};

  if (action === "install")
    install(root, { ...options, project, branch, folder }, false);
  if (ids.some((id) => !rows.some((x) => x.id === id)))
    throw Error("Unknown or no longer eligible revision");
  for (const row of rows) {
    row.status = decisions[row.id] ?? "pending";
    if (ids.includes(row.id) && row.status !== "sent")
      row.status = action === "approve" ? "approved" : "skipped";
  }
  function persist() {
    if (
      snapshot !== git("rev-parse", "--verify", "refs/heads/" + branch).trim()
    )
      throw Error("Branch changed during collection; retry");
    if (["approve", "skip", "send"].includes(action)) {
      for (const r of rows)
        if (r.status !== "pending") decisions[r.id] = r.status;
      save(decisionsPath, JSON.stringify(decisions));
    }
    save(path, rows.map((x) => JSON.stringify(x) + "\n").join(""));
  }
  persist();
  if (action === "list") {
    for (const r of rows.filter((x) => x.status === "pending"))
      console.log(
        [r.id, r.commit.slice(0, 8), r.source].join(" ") +
          "\n- " +
          r.rejected +
          "\n+ " +
          r.chosen +
          "\n",
      );
    return;
  }
  if (action === "send") {
    for (const r of rows.filter((x) => x.status === "approved")) {
      await post("prefer", {
        origin: "git",
        project,
        chosen: r.chosen,
        rejected: r.rejected,
        reason: ("[git-reviewed] " + r.commit + " " + r.source).slice(0, 500),
      });
      r.status = "sent";
      persist();
    }
  }
  console.log(
    JSON.stringify(
      {
        path,
        total: rows.length,
        counts: Object.fromEntries(
          ["pending", "approved", "skipped", "sent"].map((s) => [
            s,
            rows.filter((x) => x.status === s).length,
          ]),
        ),
      },
      null,
      2,
    ),
  );
}
