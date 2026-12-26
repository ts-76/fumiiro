import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, SignJWT } from "jose";
import { accessIdentity } from "../../src/worker/access.ts";
import worker from "../../src/worker/index.ts";
test("Access checks application, expiry, issuer, audience and signature", async () => {
  const pair = await generateKeyPair("RS256");
  const env = {
    CF_ACCESS_TEAM_DOMAIN: "test.cloudflareaccess.com",
    CF_ACCESS_AUD: "app",
  };
  const claims = {
    type: "app",
    email: "owner@example.org",
    iss: "https://test.cloudflareaccess.com",
    aud: ["app"],
    exp: Math.floor(Date.now() / 1000) + 120,
  };
  const check = async (patch, key = pair.publicKey) => {
    const jwt = await new SignJWT({ ...claims, ...patch })
      .setProtectedHeader({ alg: "RS256" })
      .setIssuedAt()
      .sign(pair.privateKey);
    return accessIdentity(
      new Request("https://example.com", {
        headers: { "cf-access-jwt-assertion": jwt },
      }),
      env,
      () => key,
    );
  };
  assert.equal((await check({})).email, claims.email);
  for (const patch of [
    { exp: 1 },
    { aud: ["other"] },
    { iss: "https://other.example.com" },
    { type: "org" },
  ])
    assert.equal(await check(patch), null);
  assert.equal(
    await check({}, (await generateKeyPair("RS256")).publicKey),
    null,
  );
  for (const [headers, status] of [
    [{ authorization: "Bearer old" }, 401],
    [{ origin: "https://other.org" }, 403],
  ]) {
    const res = await worker.fetch(
      new Request("https://example.com/v1/train", { method: "POST", headers }),
      env,
    );
    assert.equal(res.status, status);
  }
});
