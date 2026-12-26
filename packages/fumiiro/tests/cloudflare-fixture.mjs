import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
const bindings = [
  { name: "DB", id: "01234567-1234-4234-8234-123456789abc" },
  { name: "INDEX", index_name: "demo-style" },
  { name: "DOCUMENTS", bucket_name: "demo-documents" },
];
const deployed = existsSync(join(process.env.HOME, "deployed"));
globalThis.fetch = async (url, init) => {
  assert.equal(init.headers.authorization, "Bearer fixture");
  const prefix =
    "https://api.cloudflare.com/client/v4/accounts/" + "a".repeat(32) + "/";
  assert.ok(url.startsWith(prefix));
  const path = url.slice(prefix.length);
  if (deployed) assert.equal(init.method, "GET");
  const result = {
    "access/organizations": { auth_domain: "team.cloudflareaccess.com" },
    "workers/subdomain": { subdomain: "site" },
    "workers/scripts": deployed ? [{ id: "demo" }] : [],
    "workers/scripts/demo/settings": { bindings },
    "access/apps": { id: "owner", aud: "app" },
    "access/apps/owner": {
      domain: "demo.site.workers.dev",
      type: "self_hosted",
      aud: "app",
    },
    "access/apps/owner/policies": [
      {
        decision: "allow",
        include: [{ email: { email: "owner@example.org" } }],
      },
    ],
    "d1/database": { uuid: bindings[0].id },
    "r2/buckets": {},
    "vectorize/v2/indexes": {},
  }[path];
  assert.ok(result, path);
  return Response.json({ success: true, result });
};
