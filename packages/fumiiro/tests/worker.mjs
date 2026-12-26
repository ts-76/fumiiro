// Local D1 fixture only. Production routes always use worker.fetch.
import { handleAuthorized } from "../src/worker/index.ts";
export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (
      url.hostname !== "127.0.0.1" ||
      request.method !== "POST" ||
      request.headers.get("origin") !== url.origin
    )
      return new Response(null, { status: 403 });
    return handleAuthorized(request, env, { email: "test@example.org" });
  },
};
