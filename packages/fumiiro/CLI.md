# Fumiiro

Self-hosted writing review and style preferences. Node.js 24+, Wrangler 4 and cloudflared.

```sh
fumiiro deploy --dry-run
fumiiro deploy
fumiiro login https://YOUR-WORKER
fumiiro init --project writing --folder articles --published-only
fumiiro sync --dry-run
fumiiro sync
fumiiro status
fumiiro review draft.md
fumiiro studio
```

Set up Cloudflare Zero Trust with a login method, workers.dev and R2 first. Deployment needs a Cloudflare API token with permissions for Access apps and policies, organization read, Workers, D1, R2, Vectorize and AI. Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID if Wrangler login lacks permissions. Charges may apply. Use a fresh Worker name. Install the new CLI version before running `fumiiro upgrade`. Deployment state is stored under ~/.config/fumiiro. Never commit it.

The CLI has no analytics or hosted relay. Drafts, references and approved revisions go directly to your configured Worker. Your Cloudflare account processes and stores data. Verify the destination and project before sending. The CLI only downloads the Worker release from GitHub during deployment or upgrade. Use --bundle FILE with the matching release archive to avoid this request. npm, GitHub and Cloudflare may receive network metadata when contacted.

Edit fumiiro.jsonc to choose source patterns and optional frontmatter filters. The published filter uses local metadata, not publication status on a website. Explicit file arguments skip these filters. Sync merges by filename. Use --replace only to replace the entire active set. Removed references remain stored. Git hooks collect locally only. Use `fumiiro --help` for commands.

## Clef and revision examples (0.2.0)

Upgrade the Worker and apply migrations through 0003 before using these commands. All examples assume a configured project. Add `--project NAME` outside the repository.

```sh
fumiiro evaluate draft.md
fumiiro analyze --dry-run
fumiiro analyze --yes 12 15
fumiiro decision 12
fumiiro decision 12 style
fumiiro train
fumiiro cases draft.md
fumiiro suggest
fumiiro polish draft.md
```

- `evaluate` uses Clef 2 to rate clarity, concision, natural language and, when supported by examples or preferences, voice. The score is a heuristic. It does not validate facts.
- `analyze` previews IDs from your Worker. With `--yes`, Clef-flash classifies up to 25 existing revision pairs per run. Without explicit IDs it takes the newest unclassified pairs. Use explicit IDs to process the exact list you reviewed. Retry with the same IDs to skip completed work.
- `decision ID` reads a pair and its probabilities. Add `style` to use it or `exclude` to keep it out. Re-run `train` after changing eligibility. Ambiguous pairs are held for review. Unclassified human choices remain eligible for statistical training. Only style examples are indexed for retrieval.
- `cases` returns up to three similar edits. Project review and rewrite also use these edits. `suggest` generates a policy from at least two style examples and checks it with Clef 2. Review before applying with `configure`.
- `polish` requests three drafts, checks protected text, then evaluates eligible alternatives with Clef 2 and your preference model. JSON contains the chosen text and candidate diagnostics. Selection 0 keeps the original. No file or preference is updated.

Inference, embeddings, storage and queries can incur Cloudflare charges. Classification sends pairs and reasons to Workers AI in your configured account. D1 stores decisions and Vectorize stores embeddings of the before text for style examples. Exclusion immediately removes examples from retrieval via D1 filtering. Previously indexed vectors may remain stored. No model fine-tuning or automatic approval is performed.
