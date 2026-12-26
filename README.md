![Fumiiro — Your past self, holding the red pen. Japanese writing review, guided by your own articles](docs/assets/header.en.png)

# Fumiiro（文色）

[日本語](README.ja.md) · [Deployment](docs/deployment.md) · [Usage](docs/usage.md)

Fumiiro reviews and revises Japanese drafts using your own past articles as the reference. It runs in your Cloudflare account.

[![Play the 50-second introduction, in Japanese](docs/assets/fumiiro-intro.ja.png)](docs/assets/fumiiro-intro.ja.mp4)

## Why Fumiiro

AI editing can tidy your sentences and still lose your voice. These are [actual outputs](packages/fumiiro/media/README.md) from the same draft and the same model. Both invite the reader to try a tool. The second uses the friendly tone of the author's published articles.

| Without references | With your articles |
|---|---|
| 興味のある方は、ぜひ試して**ほしい。** | 興味のある方は、ぜひ試して**みてください！** |

- **Your articles set the style** — Fumiiro picks up to three registered articles close to your draft and uses them with past edits. It shows which articles it used.
- **Good sentences stay as they are** — `polish` compares three candidates with your original and returns the original if none scores higher. It drops candidates when it detects changed numbers, URLs, code or headings.
- **Your edits become examples** — Collect candidates from Git history. Only the edits you approve are sent for training.
- **Drafts go to your own Worker** — Articles and edits are stored in your Cloudflare account. There is no server run by the Fumiiro maintainers in between.
- **Works with agents** — Use the CLI, MCP or the bundled writing skills. Agents can look up your style before they start a draft.

Automated checks can miss mistakes. Compare the result with your draft before you accept it.

## Deploy to Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ts-76/fumiiro)

After deploying, [configure Cloudflare Access and D1](docs/deployment.md#workers-builds). Using your own articles as references also requires Vectorize. The [standalone CLI](docs/deployment.md#standalone-cli) can provision these resources for you.

## Review a draft against your articles

Install Node.js 24 or later and `cloudflared`, then run these commands in the repository that holds your articles. Replace the URL with your Worker endpoint.

```sh
npm install -g fumiiro
fumiiro login https://YOUR-WORKER
fumiiro init --project my-writing --folder articles --published-only
fumiiro sync                          # confirm and register your articles
fumiiro review draft.md               # print suggestions
fumiiro rewrite draft.md > revised.md # print a revised draft
diff -u draft.md revised.md
```

`--published-only` selects articles with `published: true` in their front matter. Processing runs on Cloudflare and usage charges may apply.

## Guides

- [Sync reference documents](docs/usage.md#reference-documents) · [Collect Git revisions](docs/usage.md#local-git-revision-collection)
- [View project activity in Studio](docs/usage.md#studio-and-preferences)
- [Use agent skills](docs/usage.md#agent-skills) · [Connect over MCP](docs/usage.md#remote-mcp)
- [Development](CONTRIBUTING.md) · [MIT license](LICENSE.md)
