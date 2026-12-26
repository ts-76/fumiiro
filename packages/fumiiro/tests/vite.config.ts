import { cloudflare } from "@cloudflare/vite-plugin";
import { bindings } from "cf/config";
import { defineConfig } from "vite";

export default defineConfig({
  publicDir: ".cloudflare/output/v1/workers/default/assets",
  server: { host: "127.0.0.1", port: 8977, strictPort: true },
  plugins: [
    cloudflare({
      persistState: { path: ".cloudflare/studio-test" },
      remoteBindings: false,
      experimental: { headersAndRedirectsDevModeSupport: true },
      config: () => ({
        worker: {
          name: "fumiiro-local",
          entrypoint: "tests/worker.mjs",
          compatibilityDate: "2026-12-01",
          compatibilityFlags: ["nodejs_als"],
          env: {
            DB: bindings.d1({
              name: "test",
              id: "00000000-0000-4000-8000-000000000001",
            }),
          },
        },
      }),
    }),
  ],
});
