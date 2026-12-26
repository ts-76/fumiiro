# Developing Fumiiro

## Development

Use Node.js 24 and pnpm 11. Run `pnpm install --frozen-lockfile`, then `pnpm dev`. Run `pnpm check` for type checking, unit tests and a build.

The active product is in [packages/fumiiro](packages/fumiiro/). Use strict, erasable TypeScript on Node 24 and mark type-only imports with `import type`.

| Directory | Responsibility |
| --- | --- |
| [src/cli](packages/fumiiro/src/cli/) | Commands, configuration, Git hooks and self-hosted deployment |
| [src/worker](packages/fumiiro/src/worker/) | Access, REST, MCP, retrieval, inference and preference learning |
| [src/shared](packages/fumiiro/src/shared/) | Document IDs, writing features, release metadata and optional skills |
| [src/studio](packages/fumiiro/src/studio/) | React and Astryx dashboard |
| [routes](packages/fumiiro/routes/) | Void HTTP routes |
| [migrations](packages/fumiiro/migrations/) | D1 schema changes |
| [media](packages/fumiiro/media/) | Source for the README header and introduction video |
| [scripts](packages/fumiiro/scripts/) | Skill bundling, packaging and release verification |
| [tests](packages/fumiiro/tests/) | Node unit tests, Playwright and local fixtures |
| [skills](skills/) | Official skills shared by local installation and MCP |

Run `pnpm check` from the root. For Studio or MCP changes, run `pnpm --filter fumiiro test:studio` with Chrome installed. Before release, run `pnpm --filter fumiiro package:cli`. See the [release checklist](packages/fumiiro/RELEASE.md) and [CLI guide](packages/fumiiro/CLI.md). Keep tests synthetic and omit credentials and production drafts.

Keep `cli.mjs` for existing hooks. Implement changes in TypeScript. Do not edit the generated skill bundle or dist directly.
