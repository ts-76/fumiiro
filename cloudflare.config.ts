import { bindings, defineConfig } from "cf/config";

const index = process.env.FUMIIRO_VECTORIZE_INDEX;
const domain = process.env.CF_ACCESS_TEAM_DOMAIN;
const audience = process.env.CF_ACCESS_AUD;

export default defineConfig({
  worker: {
    name: "fumiiro",
    compatibilityDate: "2026-12-01",
    previewUrls: false,
    env: {
      AI: bindings.ai(),
      ASSETS: bindings.assets(),
      DB: bindings.d1(),
      DOCUMENTS: bindings.r2(),
      FUMIIRO_MODEL: bindings.text("@cf/qwen/qwen3.8-27b"),
      ...(index && { INDEX: bindings.vectorize({ name: index }) }),
      ...(domain &&
        audience && {
          CF_ACCESS_TEAM_DOMAIN: bindings.text(domain),
          CF_ACCESS_AUD: bindings.text(audience),
        }),
    },
  },
});
