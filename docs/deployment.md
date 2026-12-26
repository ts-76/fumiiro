# Deploy and update Fumiiro

[README](../README.md) · [Usage](usage.md) · [日本語](deployment.ja.md)

Use Workers Builds for Git-based updates, the CLI for automated provisioning, or a manual build to reuse existing resources.

## Workers Builds

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ts-76/fumiiro)

Use the repository root and Node 24. [Workers Builds](https://developers.cloudflare.com/workers/platform/deploy-buttons/) runs `npx cf build` and `npx cf deploy --prebuilt` directly. The first deployment requests D1 and R2 provisioning. Storage and Workers AI may incur charges.

1. Protect the entire Worker hostname with an owner-only Access policy. Set Workers Builds **build variables** `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD`. The API rejects requests until configured.
2. For Studio and reference search, create a dedicated Vectorize index (1024 dimensions, cosine), set its name as the build variable `FUMIIRO_VECTORIZE_INDEX`, then rebuild.
3. Verify the D1 database UUID and recovery point. From the cloned repository run `pnpm install --frozen-lockfile` and `pnpm exec cf auth login`. Set `CLOUDFLARE_ACCOUNT_ID` and `D1_DATABASE_ID`, then run `pnpm exec cf d1 migrations apply "$D1_DATABASE_ID" --dir packages/fumiiro/migrations`. Repeat for schema updates. The button skips package deploy scripts.
4. Verify anonymous visits redirect to Access, then run `fumiiro login https://YOUR-WORKER`. Update through the cloned Git repository and Workers Builds. Only CLI-managed deployments use `fumiiro upgrade`.

## Standalone CLI

See the [CLI guide](../packages/fumiiro/CLI.md) for provisioning and privacy details. From a checkout, run `pnpm --filter fumiiro package:cli` to build and verify the standalone npm archive and matching Worker release. Install the local tarball and pass the matching .json.gz to `fumiiro deploy --bundle FILE` before a public release. Run `fumiiro login https://YOUR-WORKER` to use an existing deployment.

## Build Studio and the Worker

Studio uses React 19 and the Astryx Neutral theme. Void handles REST and MCP requests, Valibot validates inputs and Drizzle reads and writes D1.

Run `pnpm install --frozen-lockfile` and then `pnpm --filter fumiiro build` from the repository root before deploying either configuration. Void builds the API routes and Studio together. The library configuration enables project management, reference search and preference learning. Both configurations use the same build.

## Manual setup

1. Protect the entire Worker hostname with a self-hosted Cloudflare Access application. Restrict the Allow policy to your identity and login method. Set `CF_ACCESS_TEAM_DOMAIN` (e.g. `example.cloudflareaccess.com`) and `CF_ACCESS_AUD` (application audience) in the local profile (copy `packages/fumiiro/cloudflare.basic.example.json` to `packages/fumiiro/cloudflare.basic.local.json` for the basic API). Keep preview URLs disabled.
2. Authenticate with `pnpm --filter fumiiro exec cf auth login` or provide `CLOUDFLARE_API_TOKEN`. Select the account with `CLOUDFLARE_ACCOUNT_ID`. Run `pnpm --filter fumiiro deploy:basic` or use the library configuration below. Verify unauthenticated requests are redirected to Access. Retire any previous shared secret. Inference may incur costs.
3. Set `FUMIIRO_ENDPOINT` to your HTTPS origin and run `cloudflared access login "$FUMIIRO_ENDPOINT"`. For automation only, set up a scoped Service Auth policy and supply `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` via your secret manager.

### Studio and reference search

For retrieval, configure a private R2 bucket (`DOCUMENTS`), D1 database (`DB`) and a 1024-dimensional cosine Vectorize index (`INDEX`). Copy `packages/fumiiro/cloudflare.library.example.json` to `packages/fumiiro/cloudflare.library.local.json`, set your resource names and D1 ID, and verify the remote database and recovery point. Run `pnpm --filter fumiiro exec cf d1 migrations apply "$D1_DATABASE_ID" --dir migrations` with the database UUID, then `pnpm --filter fumiiro deploy:library`.
