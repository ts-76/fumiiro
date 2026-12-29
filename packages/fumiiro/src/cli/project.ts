type Source = {
  include: string[];
  exclude?: string[];
  frontmatter?: Record<string, unknown>;
};
type Post = {
  (
    route: "documents-list",
    body: object,
  ): Promise<{ documents: { source: string; id: string }[] }>;
  (route: "documents", body: object): Promise<{ id: string }>;
  (route: "activate", body: object): Promise<unknown>;
};
import { parse as jsonc } from "jsonc-parser";
import { parse as yaml } from "yaml";
import {
  existsSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { glob, lstat, readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join, basename, relative, resolve, isAbsolute } from "node:path";
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { documentId } from "../shared/document-id.ts";
export const home = join(homedir(), ".config", "fumiiro");
export function write(name: string, body: string) {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const dest = join(home, name),
    tmp = dest + "." + process.pid;
  writeFileSync(tmp, body, { mode: 0o600, flag: "wx" });
  renameSync(tmp, dest);
}
export function save(name: string, config: unknown) {
  write(name + ".json", JSON.stringify(config, null, 2) + "\n");
}
export function load(name: string) {
  const f = join(home, name + ".json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : undefined;
}
export function endpoint(
  value = process.env.FUMIIRO_ENDPOINT || load("connection")?.origin,
) {
  if (!value)
    throw Error(
      "Run fumiiro login https://YOUR-WORKER or set FUMIIRO_ENDPOINT",
    );
  const url = new URL(value);
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname))
    )
  )
    throw Error("Expected an HTTPS origin without credentials or path");
  return url.origin;
}
export function login(origin?: string) {
  origin = endpoint(origin);
  if (!origin.startsWith("https://"))
    throw Error("Cloudflare Access requires HTTPS");
  execFileSync("cloudflared", ["access", "login", origin], {
    stdio: ["inherit", "ignore", "inherit"],
  });
  save("connection", { origin });
  console.log("Connected:", origin);
}
export function studio() {
  const origin = endpoint();
  console.log(origin);
  if (process.platform === "darwin") execFileSync("open", [origin]);
  else if (process.platform === "linux" && process.env.DISPLAY)
    execFileSync("xdg-open", [origin]);
  else if (process.platform === "win32")
    execFileSync("rundll32.exe", ["url.dll,FileProtocolHandler", origin]);
}
export async function ask(question: string) {
  if (!process.stdin.isTTY)
    throw Error("Interactive input required: " + question);
  const io = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return (await io.question(question + " ")).trim();
  } finally {
    io.close();
  }
}
const file = "fumiiro.jsonc";
export const validName = (n: unknown) =>
  typeof n === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(n);
function pattern(p: string) {
  if (
    typeof p !== "string" ||
    !p ||
    isAbsolute(p) ||
    p.includes("\\") ||
    p.split("/").some((s) => s === ".." || s.startsWith(".")) ||
    /[{}!]/.test(p)
  )
    throw Error("Use relative patterns inside this project");
  return p;
}
export async function init(values: {
  project?: string;
  folder?: string[];
  "published-only"?: boolean;
}) {
  if (existsSync(file)) throw Error(file + " already exists");
  const project = values.project || (await ask("Project name:"));
  if (!validName(project)) throw Error("Invalid project name");
  const folders = [
    ...new Set(
      (
        values.folder ??
        (
          await ask("Source directories, comma separated (e.g. articles):")
        ).split(",")
      ).map((f) => pattern(f.trim().replace(/\/+$/, ""))),
    ),
  ];
  const published =
    values["published-only"] ??
    (process.stdin.isTTY
      ? (
          await ask("Only published: true without published_at? [Y/n]")
        ).toLowerCase() !== "n"
      : true);
  const source = {
    include: folders.map((f) => f + "/**/*.md"),
    exclude: folders.map((f) => f + "/drafts/**"),
    ...(published ? { frontmatter: { published: true } } : {}),
  };
  writeFileSync(
    file,
    JSON.stringify({ project, paths: true, sources: [source] }, null, 2) + "\n",
    {
      flag: "wx",
    },
  );
  console.log(
    "Created fumiiro.jsonc locally. Preview with fumiiro sync --dry-run",
  );
}
export function config(): {
  project?: string;
  paths?: boolean;
  sources?: Source[];
} {
  if (!existsSync(file)) return {};
  const errors: import("jsonc-parser").ParseError[] = [],
    c = jsonc(readFileSync(file, "utf8"), errors, { allowTrailingComma: true });
  if (
    errors.length ||
    !validName(c?.project) ||
    !["undefined", "boolean"].includes(typeof c.paths) ||
    Object.keys(c).some((k) => !["project", "paths", "sources"].includes(k))
  )
    throw Error(
      "Invalid fumiiro.jsonc. Only project, paths and sources are allowed.",
    );
  return c;
}
function matches(body: string, filter?: Record<string, unknown>) {
  if (!filter) return true;
  const meta = body.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!meta) return false;
  let data;
  try {
    data = yaml(meta[1], { maxAliasCount: 0, logLevel: "silent" });
  } catch {
    throw Error("Invalid YAML frontmatter");
  }
  return (
    data &&
    (!filter.published || !("published_at" in Object(data))) &&
    Object.entries(filter).every(
      ([k, v]) => Object.hasOwn(Object(data), k) && data[k] === v,
    )
  );
}
export async function sync({
  project,
  paths,
  sources,
  files,
  dry,
  replace,
  yes,
  post,
}: {
  project: string;
  paths?: boolean;
  sources?: Source[];
  files: string[];
  dry?: boolean;
  replace?: boolean;
  yes?: boolean;
  post: Post;
}) {
  const docs = new Map<
      string,
      import("../shared/document-id.ts").DocumentInput
    >(),
    added = new Map<string, string>(),
    root = await realpath(".");
  async function add(path: string, sourceConfig?: Source) {
    const name = basename(path),
      inside = relative(".", path).replaceAll("\\", "/"),
      source =
        paths && !isAbsolute(inside) && !inside.startsWith("../")
          ? inside
          : name;
    if (
      sourceConfig &&
      (!/\.(md|markdown|txt)$/i.test(name) ||
        path
          .split(/[\\/]/)
          .some((s) => s.startsWith(".") || s === "node_modules"))
    )
      return;
    const info = await lstat(path);
    if (
      !info.isFile() ||
      info.size > 600000 ||
      source.length > 300 ||
      (sourceConfig && (await realpath(path)) !== resolve(root, path))
    )
      throw Error("Expected a regular file without symlinks: " + source);
    const body = new TextDecoder("utf-8", { fatal: true }).decode(
      await readFile(path),
    );
    if (!matches(body, sourceConfig?.frontmatter)) return;
    if (!body.trim() || body.includes("\0") || body.length > 150000)
      throw Error("Invalid text: " + source);
    // Overlapping patterns may select the same file twice.
    if (added.get(source) === resolve(path)) return;
    if (docs.has(source))
      throw Error(
        "Duplicate filename: " +
          source +
          (paths
            ? ""
            : '. Set "paths": true in fumiiro.jsonc to tell folders apart'),
      );
    const title = body.match(/^#\s+(.+)$/m)?.[1].slice(0, 500) || name;
    docs.set(source, { project, source, title, body });
    added.set(source, resolve(path));
    if (docs.size > 1000) throw Error("At most 1000 documents");
  }
  if (files.length) {
    for (const path of files) await add(path);
  } else {
    if (!Array.isArray(sources) || !sources.length)
      throw Error("Run fumiiro init or specify files");
    for (const source of sources) {
      if (
        !Array.isArray(source.include) ||
        !source.include.length ||
        Object.keys(source).some(
          (k) => !["include", "exclude", "frontmatter"].includes(k),
        ) ||
        (source.frontmatter !== undefined &&
          (!source.frontmatter ||
            typeof source.frontmatter !== "object" ||
            Array.isArray(source.frontmatter)))
      )
        throw Error("Invalid sources entry");
      for await (const path of glob(source.include.map(pattern), {
        exclude: ["**/node_modules/**", ...(source.exclude ?? []).map(pattern)],
      }))
        await add(path, source);
    }
  }
  const preview = { project, files: [...docs.keys()] };
  if (dry) return console.log(JSON.stringify(preview, null, 2));
  if (!docs.size) throw Error("No documents selected");
  const current = (await post("documents-list", { project })).documents;
  const ids = new Map(current.map((d) => [d.source, d.id]));
  const changed = [];
  for (const doc of docs.values())
    if (ids.get(doc.source) !== (await documentId(doc))) changed.push(doc);
  // Rename documents stored by filename alone, but only when the content proves
  // they are the same: another repository may own a file with the same name.
  const renamed = new Set<string>();
  for (const doc of docs.values()) {
    const source = basename(doc.source);
    if (
      !docs.has(source) &&
      ids.has(source) &&
      ids.get(source) === (await documentId({ ...doc, source }))
    )
      renamed.add(source);
  }
  const removed = current.filter(
    (d) => !docs.has(d.source) && (replace || renamed.has(d.source)),
  );
  if (
    ids.size -
      removed.length +
      changed.filter((d) => !ids.has(d.source)).length >
    1000
  )
    throw Error("At most 1000 documents");
  if (changed.length || removed.length) {
    console.error(
      JSON.stringify({
        destination: endpoint(),
        project,
        upload: changed.map((d) => d.source),
        remove: removed.map((d) => d.source),
      }),
    );
    if (
      !yes &&
      !(files.length && replace) &&
      (await ask("Sync these documents? [y/N]")) !== "y"
    )
      return;
    for (const doc of changed)
      ids.set(doc.source, (await post("documents", doc)).id);
    for (const d of removed) ids.delete(d.source);
    await post("activate", {
      project,
      ids: [...ids.values()],
      expected: current.map((d) => d.id),
    });
  }
  console.log(
    JSON.stringify({
      documents: ids.size,
      uploaded: changed.length,
      removed: removed.length,
    }),
  );
}
