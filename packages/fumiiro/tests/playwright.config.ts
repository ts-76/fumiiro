import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:8977";
export default defineConfig({
  testMatch: "**/*.spec.ts",
  use: { baseURL, channel: process.env.CI ? undefined : "chrome" },
  webServer: {
    cwd: process.cwd(),
    command:
      "cf d1 migrations apply 00000000-0000-4000-8000-000000000001 --local --dir migrations --persist-to .cloudflare/studio-test && vite --config tests/vite.config.ts",
    url: baseURL,
    reuseExistingServer: false,
  },
});
