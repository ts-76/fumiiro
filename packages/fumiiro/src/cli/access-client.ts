import { execFileSync } from "node:child_process";
export function accessHeaders(url: URL): Record<string, string> {
  if (
    url.protocol === "http:" &&
    ["127.0.0.1", "localhost"].includes(url.hostname)
  )
    return {};
  const id = process.env.CF_ACCESS_CLIENT_ID,
    secret = process.env.CF_ACCESS_CLIENT_SECRET;
  if (id && secret)
    return { "CF-Access-Client-Id": id, "CF-Access-Client-Secret": secret };
  try {
    const jwt = execFileSync(
      "cloudflared",
      ["access", "token", "--app", url.origin],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    ).trim();
    if (jwt) return { "cf-access-token": jwt };
  } catch {}
  throw Error("Run cloudflared access login " + url.origin);
}
