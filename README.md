# Fumiiro（文色）

Japanese writing review and revision through Cloudflare Workers AI. [日本語の手順](README.ja.md)

The CLI sends one Markdown draft to your Worker. It prints suggestions (`review`) or a revised draft (`rewrite`) to stdout. Review the diff before applying edits. No local model or Python environment is needed.

## Setup

1. Deploy [the Worker](packages/fumiiro/worker.mjs) with `wrangler deploy --config packages/fumiiro/wrangler.jsonc`. This uses your Cloudflare account and inference can incur costs.
2. Set a high-entropy shared secret using `wrangler secret put FUMIIRO_TOKEN --config packages/fumiiro/wrangler.jsonc`. Requests fail closed until configured.
3. Provide the same token via your secret manager and set `FUMIIRO_ENDPOINT` to your Worker HTTPS origin. Never commit credentials.

```sh
node packages/fumiiro/cli.mjs review draft.md
node packages/fumiiro/cli.mjs rewrite draft.md > revised.md
node --test packages/fumiiro/worker.test.mjs
```

Both commands accept stdin. Use sections of at most 16,000 UTF-16 code units. The Worker accepts POST requests at `/v1/review` and `/v1/rewrite` with a bearer token and JSON `{"text":"..."}`. Responses use the same JSON shape. The default model is [Qwen 3.8 27B](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/). Model selection lives in the Worker configuration.

This first version uses prompt-based editing. Retrieval, personal preferences and training are planned. The [original Arkor documentation](LEGACY.md) and [local MLX runtime](runtimes/README.md) remain for compatibility. See [license](LICENSE.md).
