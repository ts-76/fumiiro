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
