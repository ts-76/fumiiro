import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:8977";
export default defineConfig({
  use: { baseURL, channel: "chrome" },
  webServer: {
    command:
      "wrangler d1 migrations apply test --local --config wrangler.json --persist-to ../.wrangler/studio-test-clef && wrangler dev --local --config wrangler.json --persist-to ../.wrangler/studio-test-clef --port 8977",
    url: baseURL,
    reuseExistingServer: false,
  },
});
