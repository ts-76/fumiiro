import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "fumiiro",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_als"],
    previewUrls: false,
  },
});
