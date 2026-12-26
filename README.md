# Fumiiro（文色）

Japanese writing review and revision through Cloudflare Workers AI. [日本語の手順](README.ja.md)

The CLI sends one UTF-8 draft to your Worker. It prints suggestions (`review`) or a revised draft (`rewrite`) to stdout. Review the diff before applying edits. No local model or Python environment is needed.

## Setup

1. Deploy [the Worker](packages/fumiiro/worker.mjs) with `wrangler deploy --config packages/fumiiro/wrangler.jsonc`. This uses your Cloudflare account and inference can incur costs.
2. Set a high-entropy shared secret using `wrangler secret put FUMIIRO_TOKEN --config packages/fumiiro/wrangler.jsonc`. Requests fail closed until configured.
3. Provide the same token via your secret manager and set `FUMIIRO_ENDPOINT` to your Worker HTTPS origin. Never commit credentials.

```sh
node packages/fumiiro/cli.mjs review draft.md
node packages/fumiiro/cli.mjs rewrite draft.md > revised.md
node --test packages/fumiiro/*.test.mjs
```

Both commands accept stdin. Use sections of at most 16,000 UTF-16 code units. The Worker accepts POST requests at `/v1/review` and `/v1/rewrite` with a bearer token and JSON `{"text":"..."}`. Responses use the same JSON shape. The default model is [Qwen 3.8 27B](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/). Model selection lives in the Worker configuration.

For optional project-based retrieval, follow the [library setup](README.ja.md) and use the commands below. Only explicitly listed files are uploaded, regardless of publication status. Replace sets the entire active collection. Previous versions remain stored. A shared token has access to every project. Preference learning is planned. The [original Arkor documentation](LEGACY.md) and [local MLX runtime](runtimes/README.md) remain for compatibility. See [license](LICENSE.md).

```sh
cd packages/fumiiro
node cli.mjs sync --project team --dry-run guide.md memo.txt
node cli.mjs sync --project team --replace guide.md memo.txt
node cli.mjs search --project team "meeting notes"
node cli.mjs review --project team draft.txt
node cli.mjs rewrite --project team draft.txt > revised.txt
```

For retrieval, configure a private R2 bucket (`DOCUMENTS`), D1 database (`DB`) and a 1024-dimensional cosine Vectorize index (`INDEX`). Copy `wrangler.library.example.jsonc` to `wrangler.library.jsonc`, set your resource names and D1 ID, and apply `migrations/` before deploying with that config. Keep using the library config for subsequent deployments.
