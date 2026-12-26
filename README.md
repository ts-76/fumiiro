# Fumiiro（文色）

Japanese writing review and revision through Cloudflare Workers AI. [日本語の手順](README.ja.md)

The CLI sends one UTF-8 draft to your Worker. It prints suggestions (`review`) or a revised draft (`rewrite`) to stdout. Review the diff before applying edits. No local model or Python environment is needed.

## Standalone CLI

See the [CLI guide](packages/fumiiro/CLI.md) for provisioning and privacy details. From a checkout, run `pnpm --filter fumiiro package:cli` to build and verify the standalone npm archive and matching Worker release. Install the local tarball and pass the matching .json.gz to `fumiiro deploy --bundle FILE` before a public release. Run `fumiiro login https://YOUR-WORKER` to use an existing deployment.

## Build Studio and the Worker

Studio uses React 19 and the Astryx Neutral theme. Void handles REST and MCP requests, Valibot validates inputs and Drizzle reads and writes D1.

Run `pnpm install --frozen-lockfile` and then `pnpm --filter fumiiro build` from the repository root before deploying either configuration. Void builds the API routes and Studio together. The library configuration enables project management, reference search and preference learning. Both configurations use the same build.

## Basic API setup (for Studio use the library config below)

1. Protect the entire Worker hostname with a self-hosted Cloudflare Access application. Restrict the Allow policy to your identity and login method. Set `CF_ACCESS_TEAM_DOMAIN` (e.g. `example.cloudflareaccess.com`) and `CF_ACCESS_AUD` (application audience) in the chosen Wrangler config. Keep preview URLs disabled.
2. Run `pnpm --filter fumiiro prepare:deploy basic` then `pnpm --filter fumiiro exec wrangler deploy -c dist/wrangler.basic.json` or use the library configuration below. Verify unauthenticated requests are redirected to Access. Retire any previous shared secret. Inference may incur costs.
3. Set `FUMIIRO_ENDPOINT` to your HTTPS origin and run `cloudflared access login "$FUMIIRO_ENDPOINT"`. For automation only, set up a scoped Service Auth policy and supply `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` via your secret manager.

```sh
node packages/fumiiro/cli.mjs review draft.md
node packages/fumiiro/cli.mjs rewrite draft.md > revised.md
node --test packages/fumiiro/*.test.mjs
```

Both commands accept stdin. Use sections of at most 16,000 UTF-16 code units. The Worker accepts POST requests at `/v1/review` and `/v1/rewrite` with a valid Access session and JSON `{"text":"..."}`. Responses use the same JSON shape. The default model is [Qwen 3.8 27B](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/). Model selection lives in the Worker configuration.

For optional project-based retrieval, follow the [library setup](README.ja.md) and use the commands below. Explicit file arguments skip publication filtering. Configured sync applies the source filters in fumiiro.jsonc. Replace sets the entire active collection. Previous versions remain stored. Everyone admitted by Access can manage all projects. The full configuration also supports Studio, preference learning and remote MCP. The [original Arkor documentation](LEGACY.md) and [local MLX runtime](runtimes/README.md) remain for compatibility. See [license](LICENSE.md).

```sh
cd packages/fumiiro
node cli.mjs sync --project team --dry-run guide.md memo.txt
node cli.mjs sync --project team --replace guide.md memo.txt
node cli.mjs search --project team "meeting notes"
node cli.mjs review --project team draft.txt
node cli.mjs rewrite --project team draft.txt > revised.txt
```

For retrieval, configure a private R2 bucket (`DOCUMENTS`), D1 database (`DB`) and a 1024-dimensional cosine Vectorize index (`INDEX`). Copy `wrangler.library.example.jsonc` to `wrangler.library.jsonc`, set your resource names and D1 ID, and apply `migrations/` before deploying with that config. After each build run `pnpm --filter fumiiro prepare:deploy library` and `pnpm --filter fumiiro exec wrangler deploy -c dist/wrangler.library.json`.

## Studio and preferences

With the full configuration and all D1 migrations through 0003 applied, open the Worker root and sign in with Cloudflare Access. Studio is a read-only dashboard for models, active documents, Vectorize counts and preference history. Follow the CLI guide to sync a new project, then refresh Studio. Use the CLI to set instructions, sync examples and compare drafts. Access to the write APIs is unchanged. Record only explicit human choices. Both texts and the reason are stored in D1.

```sh
node cli.mjs configure --project team "Concise, polite announcements"
node cli.mjs prefer --project team chosen.txt rejected.txt
node cli.mjs train --project team
node cli.mjs rank --project team first.txt second.txt
node cli.mjs history --project team
```

A pairwise logistic model learns eight Japanese writing features from up to 1,000 recent pairs. At ten informative pairs it reports agreement on the newest fifth before fitting the final weights on all informative pairs. Ranking scores are relative. Review and rewrite receive the strongest tendencies as hints. This does not change the underlying language model.

Connect an MCP client to `/mcp` with Streamable HTTP (JSON responses) and a current Access session via the cf-access-token header or approved Access service credentials. Read-only tools include projects, profile, search, review, rewrite, history, rank, evaluate, polish, analysis-plan, decision, cases and suggest. The prefer, train and classify tools write data. See the [CLI guide](packages/fumiiro/CLI.md) for the Clef workflow, costs and manual review.

## Local Git revision collection

From a client repository, run `node ../fumiiro/packages/fumiiro/cli.mjs revisions --project team --folder docs --branch main install`. Add `--published-only` for documents marked as published in front matter. Use the same options for each action. Hooks collect local candidate pairs after commits, merges and rewrites. Review with `list`, use `approve ID` or `skip ID`, then `send` to transmit only approved pairs. Training remains explicit. Use `uninstall` to remove managed hooks. See the [workflow](README.ja.md) for filtering and retention details.
