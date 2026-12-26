# Fumiiro（文色）

[日本語](README.ja.md) · [Deployment](docs/deployment.md) · [Usage](docs/usage.md)

Fumiiro is a self-hosted tool for reviewing and revising Japanese drafts. Give each project its own reference texts and examples of edits you accepted to guide future suggestions.

## Deploy to Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ts-76/fumiiro)

After deploying, [configure Cloudflare Access and D1](docs/deployment.md#workers-builds). Reference search and Studio also require Vectorize. The [standalone CLI](docs/deployment.md#standalone-cli) can provision these resources for you.

## Review a draft

Install Node.js 24 or later and `cloudflared`. Replace the URL with your Worker endpoint.

```sh
npm install -g fumiiro
fumiiro login https://YOUR-WORKER
fumiiro review draft.md
fumiiro rewrite draft.md > revised.md
diff -u draft.md revised.md
```

`review` prints suggestions. `rewrite` prints a revised draft. Your text goes directly to your Worker for processing on Cloudflare. Usage charges may apply.

## Guides

- [Sync reference documents](docs/usage.md#reference-documents) · [Collect Git revisions](docs/usage.md#local-git-revision-collection)
- [View project activity in Studio](docs/usage.md#studio-and-preferences)
- [Use agent skills](docs/usage.md#agent-skills) · [Connect over MCP](docs/usage.md#remote-mcp)
- [Development](CONTRIBUTING.md) · [MIT license](LICENSE.md)
