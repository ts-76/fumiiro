// Deploy to Cloudflare runs cf build from the repository root, bypassing package scripts.
import { execFileSync } from "node:child_process";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
// Alias the tooling dependency so cf build uses Vite for the root builder.
// Bare vp build requires a package target in a workspace.
import { defineConfig } from "vite-plus-tooling";
import config from "./cloudflare.config.ts";

export default defineConfig({
  lint: {
    ignorePatterns: [
      "**/dist/**",
      "**/node_modules/**",
      "**/.void/**",
      "**/.cloudflare/**",
      "**/.wrangler/**",
    ],
  },
  fmt: {
    printWidth: 80,
    sortPackageJson: false,
    ignorePatterns: [
      "**/dist/**",
      "**/node_modules/**",
      "**/.void/**",
      "**/.cloudflare/**",
      "**/.wrangler/**",
      "packages/fumiiro/media/*.html",
      "**/*.md",
      "**/*.mdx",
      "**/*.yaml",
      "**/*.yml",
      "**/package-lock.json",
      "**/*.lock",
      "**/.beads/**",
    ],
  },

  builder: {
    async buildApp(builder) {
      const output = ".cloudflare/output/v1";
      await rm(output, { recursive: true, force: true });
      execFileSync("pnpm", ["--filter", "fumiiro", "build"], {
        stdio: "inherit",
      });
      await cp("packages/fumiiro/" + output, output, { recursive: true });
      const path = output + "/workers/default/worker.config.json";
      const worker = JSON.parse(await readFile(path, "utf8"));
      await writeFile(path, JSON.stringify({ ...worker, ...config.worker }));
      // Void already built the client and Worker together in the package.
      builder.environments.client.isBuilt = true;
    },
  },
});
