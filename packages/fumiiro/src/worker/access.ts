import type { Env } from "./types.ts";
import { createRemoteJWKSet, jwtVerify } from "jose";

const keys = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
function signingKeys(issuer: string) {
  if (!keys.has(issuer))
    keys.set(
      issuer,
      createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuer)),
    );
  return keys.get(issuer)!;
}
export async function accessIdentity(
  request: Request,
  env: Env,
  resolver = signingKeys,
) {
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  const domain = env.CF_ACCESS_TEAM_DOMAIN;
  const audience = env.CF_ACCESS_AUD;
  if (
    !token ||
    !audience ||
    !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(domain)
  )
    return null;
  const issuer = "https://" + domain;
  try {
    const { payload } = await jwtVerify(token, resolver(issuer), {
      issuer,
      audience,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "iat"],
    });
    if (payload.type !== "app") return null;
    return {
      email:
        typeof payload.email === "string" ? payload.email : "Cloudflare Access",
    };
  } catch {
    return null;
  }
}
