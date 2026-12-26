type Deployment = {
  name: string;
  account: string;
  email: string;
  version?: string;
  domain?: string;
  deploying?: boolean;
  app?: string;
  aud?: string;
  db?: string;
  bucket?: string;
  index?: string;
};
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { gunzipSync } from "node:zlib";
import { ask, save, load } from "./project.ts";
import {
  asset,
  version,
  allowed,
  required,
  digest,
} from "../shared/release.ts";

import {
  workerConfig,
  configureOutput,
  output as buildDir,
} from "../shared/cloudflare.ts";
export async function unpack(
  bytes: Buffer,
  dir: string,
  expected: string | null | undefined,
) {
  if (
    !expected ||
    createHash("sha256").update(bytes).digest("hex") !== expected
  )
    throw Error("Worker bundle checksum mismatch");
  const files: Record<string, string> = JSON.parse(
    gunzipSync(bytes, { maxOutputLength: 64 * 1024 * 1024 }).toString("utf8"),
  );
  if (required.some((key) => !files[key])) throw Error("Incomplete bundle");
  for (const [path, data] of Object.entries(files)) {
    if (!allowed.test(path)) throw Error("Unexpected bundle path");
    const output = join(
      dir,
      path.startsWith("migrations/") ? "." : buildDir,
      path,
    );
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, Buffer.from(data, "base64"), { flag: "wx" });
  }
}
function cf(cwd: string, args: string[], account: string) {
  execFileSync("cf", args, {
    cwd,
    env: {
      ...process.env,
      CF_SEND_TELEMETRY: "false",
      CLOUDFLARE_ACCOUNT_ID: account,
    },
    stdio: "inherit",
  });
}
async function getBundle(path?: string) {
  if (path) return readFile(path);
  const url =
    "https://github.com/ts-76/fumiiro/releases/download/v" +
    version +
    "/" +
    asset;
  const r = await fetch(url);
  if (!r.ok)
    throw Error(
      "Unable to fetch " + asset + " from GitHub Releases: " + r.status,
    );
  return Buffer.from(await r.arrayBuffer());
}
function client(token: string) {
  return async (path: string, body?: object) => {
    const r = await fetch("https://api.cloudflare.com/client/v4" + path, {
      method: body ? "POST" : "GET",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
    });
    const data = await r.json();
    if (!r.ok || !data.success)
      throw Error(
        "Cloudflare " +
          path.split("?")[0] +
          " HTTP " +
          r.status +
          " (code " +
          data.errors?.[0]?.code +
          ")",
      );
    return data.result;
  };
}
export async function provision(
  state: Deployment,
  request: ReturnType<typeof client>,
  persist: () => void,
) {
  const base = "/accounts/" + state.account + "/";
  const api = (path: string, body?: object) => request(base + path, body);
  const { name, email } = state;
  const team = (await api("access/organizations")).auth_domain;
  const sub = (await api("workers/subdomain")).subdomain;
  if (!sub || !team?.endsWith(".cloudflareaccess.com"))
    throw Error("Configure Zero Trust and workers.dev first");
  if (!/^[a-z0-9-]+$/.test(sub)) throw Error("Invalid workers.dev subdomain");
  const domain = name + "." + sub + ".workers.dev";
  if (state.domain && state.domain !== domain)
    throw Error("Worker domain changed");
  const script = (await api("workers/scripts")).find(
    (s: { id: string }) => s.id === name,
  );
  if (!state.version && script && !state.deploying)
    throw Error("Worker already exists. Choose another name.");
  const vars: Record<string, string> = {};
  if (script && (state.version || state.deploying)) {
    const details = await api("workers/scripts/" + name + "/settings");
    for (const b of details.bindings)
      if (b.type === "plain_text") vars[b.name] = b.text;
    const db = details.bindings.find(
      (b: { name: string }) => b.name === "DB",
    )?.id;
    if (
      !state.db ||
      db !== state.db ||
      details.bindings.find((b: { name: string }) => b.name === "DOCUMENTS")
        ?.bucket_name !== state.bucket ||
      details.bindings.find((b: { name: string }) => b.name === "INDEX")
        ?.index_name !== state.index
    )
      throw Error("Storage bindings changed. Refusing to overwrite.");
  }
  if (state.version && !script) throw Error("Managed Worker missing");
  if (!state.domain) {
    state.domain = domain;
    persist();
  }
  if (!state.app) {
    const app = await api("access/apps", {
      name: "Fumiiro " + name,
      type: "self_hosted",
      domain,
      session_duration: "24h",
      http_only_cookie_attribute: true,
      policies: [
        {
          name: "Owner",
          decision: "allow",
          include: [{ email: { email } }],
          precedence: 1,
        },
      ],
    });
    state.app = app.id;
    state.aud = app.aud;
    persist();
  }
  const app = await api("access/apps/" + state.app);
  if (
    !state.aud ||
    app.aud !== state.aud ||
    app.domain !== domain ||
    app.type !== "self_hosted"
  )
    throw Error("Check Access application");
  const policies: {
    decision: string;
    include: { email?: { email: string } }[];
  }[] = await api("access/apps/" + state.app + "/policies");
  if (
    !policies.some(
      (p) =>
        p.decision === "allow" &&
        p.include.some((i) => i.email?.email === email),
    ) ||
    policies.some((p) => p.decision === "bypass")
  )
    throw Error("Check Access owner policy");
  if (!state.db) {
    state.db = (await api("d1/database", { name })).uuid;
    if (!state.db) throw Error("Missing database ID");
    persist();
  }
  if (!state.bucket) {
    const bucket = name + "-documents";
    await api("r2/buckets", { name: bucket });
    state.bucket = bucket;
    persist();
  }
  if (!state.index) {
    const index = name + "-style";
    await api("vectorize/v2/indexes", {
      name: index,
      config: { dimensions: 1024, metric: "cosine" },
    });
    state.index = index;
    persist();
  }
  return workerConfig({
    name,
    vars: {
      FUMIIRO_MODEL: "@cf/qwen/qwen3.8-27b",
      ...vars,
      CF_ACCESS_AUD: state.aud!,
      CF_ACCESS_TEAM_DOMAIN: team,
    },
    database: { name, id: state.db! },
    bucket: state.bucket,
    index: state.index,
  });
}
export async function deploy(
  task: string,
  v: {
    name?: string;
    account?: string;
    email?: string;
    bundle?: string;
    yes?: boolean;
    "dry-run"?: boolean;
  },
) {
  const upgrade = task === "upgrade";
  const previous = load("deployment");
  if (upgrade && !previous?.version)
    throw Error("No deployment managed by this CLI");
  if (!upgrade && previous?.version)
    throw Error("Already deployed. Use fumiiro upgrade");
  const name = v.name ?? previous?.name ?? "fumiiro";
  if (!/^[a-z][a-z0-9-]{1,48}[a-z0-9]$/.test(name))
    throw Error("Invalid Worker name");
  const plan = {
    task,
    name,
    version,
    asset,
    resources: [
      "Cloudflare Access",
      "D1",
      "R2",
      "Vectorize",
      "Workers AI",
      "Worker + Studio",
    ],
  };
  if (v["dry-run"]) {
    if (v.bundle) {
      const dir = await mkdtemp(join(tmpdir(), "fumiiro-check-"));
      try {
        await unpack(await readFile(v.bundle), dir, digest);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
    return console.log(JSON.stringify(plan, null, 2));
  }
  if (!digest) throw Error("Use the packaged CLI for deployment");
  const dir = await mkdtemp(join(tmpdir(), "fumiiro-deploy-"));
  try {
    const token = process.env.CLOUDFLARE_API_TOKEN;
    if (!token) throw Error("Set CLOUDFLARE_API_TOKEN for deployment");
    cf(dir, ["--version"], "");
    const api = client(token);
    let account =
      v.account ?? previous?.account ?? process.env.CLOUDFLARE_ACCOUNT_ID;
    if (!account) {
      const accounts = await api("/accounts");
      accounts.forEach((a: { name: string }, i: number) =>
        console.error(i + 1, a.name),
      );
      account = accounts[Number(await ask("Account number:")) - 1]?.id;
    }
    if (!/^[a-f0-9]{32}$/.test(account)) throw Error("Specify --account ID");
    const email =
      v.email ?? previous?.email ?? (await ask("Owner email for Access:"));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw Error("Specify --email");
    if (
      previous &&
      (account !== previous.account ||
        name !== previous.name ||
        email !== previous.email)
    )
      throw Error("Deployment settings do not match the saved installation");
    console.error(JSON.stringify({ ...plan, account, email }));
    if (
      !v.yes &&
      (await ask(
        "Provision or update this Cloudflare deployment? Costs may apply. [y/N]",
      )) !== "y"
    )
      return;
    await unpack(await getBundle(v.bundle), dir, digest);
    const state = previous ?? { name, account, email };
    const config = await provision(state, api, () => save("deployment", state));
    await configureOutput(dir, config);
    cf(
      dir,
      ["d1", "migrations", "apply", state.db!, "--dir", "migrations"],
      account,
    );
    state.deploying = true;
    save("deployment", state);
    cf(dir, ["deploy", "--prebuilt", "--no-provision"], account);
    delete state.deploying;
    state.version = version;
    save("deployment", state);
    console.log("fumiiro login https://" + state.domain);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
