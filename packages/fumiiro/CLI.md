# Fumiiro

Self-hosted writing review and style preferences. Node.js 24+, [Cloudflare CLI](https://developers.cloudflare.com/cf/) (install with `npm install -g cf@1.4.0` for deployment) and cloudflared.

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

Set up Cloudflare Zero Trust with a login method, workers.dev and R2 first. Deployment needs a Cloudflare API token with permissions for Access apps and policies, organization read, Workers, D1, R2, Vectorize and AI. Provide `CLOUDFLARE_API_TOKEN` for deploy and upgrade through a secret manager. Set `CLOUDFLARE_ACCOUNT_ID` or pass `--account` to select an account. Reviewing drafts only needs cloudflared and the configured endpoint. Charges may apply. Use a fresh Worker name. Install the new CLI version before running `fumiiro upgrade`. Deployment state is stored under ~/.config/fumiiro. Never commit it.

The CLI has no analytics or hosted relay. Drafts, references and approved revisions go directly to your configured Worker, or to the model servers you set with `fumiiro models`. Your Cloudflare account processes and stores data. Verify the destination and project before sending. The CLI only downloads the Worker release from GitHub during deployment or upgrade. Use --bundle FILE with the matching release archive to avoid this request. npm, GitHub and Cloudflare may receive network metadata when contacted.

Edit fumiiro.jsonc to choose source patterns and optional frontmatter filters. The published filter uses local metadata, not publication status on a website. Explicit file arguments skip these filters. Repeat `--folder` to import several folders. With `"paths": true`, which init sets, documents are identified by their path in the project. Without it, they are identified by filename alone and duplicates are refused. Use --replace only to replace the entire active set. Removed references remain stored. Git hooks collect locally only. Use `fumiiro --help` for commands.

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

## Choosing models and running them locally (0.6.0)

```sh
fumiiro models
fumiiro models set generation ollama YOUR-MODEL
fumiiro models set judge ollama clef-2
fumiiro models set generation omlx YOUR-MODEL
fumiiro models reset
```

Settings are stored in ~/.config/fumiiro/models.jsonc and apply to the CLI only. Add `--project NAME` to `models`, `models set` or `models reset` for a single project. Roles without a project setting use the shared one. Providers are `workers-ai`, `ollama`, `omlx` and `openai-compatible` (with `--url`). `generation` serves `review`, `rewrite` and `polish`. `judge` serves `evaluate` and `polish` and needs a decision model such as Clef. For a local server you can also set `effort`, `apiKeyEnv` (the name of an environment variable, never the key itself) and, for Ollama, `contextLength` in the file.

Local generation keeps the draft on your computer, except that with a project the first 4,000 characters go to your Worker to find references. Without a local `judge`, `evaluate` sends the whole draft to the Worker. `polish` requires both roles to be local or both on Workers AI. Update the Worker to 0.6.0 to score locally or to choose Workers AI models from the CLI. No D1 migration is required. See [Choosing models](https://github.com/ts-76/fumiiro/blob/main/docs/usage.md#choosing-models).

## Several folders (0.5.0)

```sh
fumiiro init --project writing --folder articles --folder notes
```

To tell files with the same name apart in an existing project, add `"paths": true` to fumiiro.jsonc. The next sync registers documents again under their paths. Earlier entries leave the active set only when their content is identical, so run `fumiiro sync --replace` if you also changed documents. Older CLI versions refuse a file that contains `paths`. No D1 migration is required.

## Writing policies (0.4.0)

Update the CLI and the Worker to 0.4.0 to add to a policy or edit policies in Studio. No D1 migration is required.

```sh
fumiiro profile --project writing --markdown
fumiiro configure --project writing --append "Keep first-person wording"
fumiiro configure --project writing --purpose notice "Follow the structure of past announcements"
```

Policies take precedence over learned tendencies, reference passages and edits. `--append` adds to the end of the current policy and saves nothing if it changes in the meantime. Without it, `configure` replaces the whole text and the previous policy is not kept. Pass an empty string to clear a policy.

## Reasoning effort (0.3.1)

Update the CLI and the Worker to 0.3.1 to use `--effort`. No D1 migration is required.

```sh
fumiiro review --effort medium draft.md
fumiiro rewrite --effort low draft.md > revised.md
```

`review`, `rewrite` and `polish` accept `low`, `medium`, `high` and `xhigh`. Support varies by model. Lower levels can save time and cost, but may follow your style less closely. A long section can take two to three minutes. Split the draft by heading if you see a timeout message.

## Writing skills and outcomes (0.3.0)

Upgrade the Worker and apply D1 migrations through 0005. Connect an Access-authenticated MCP client to `/mcp`. Hosts supporting Skills over MCP can load `fumiiro-writer`, `fumiiro-reviewer` and `fumiiro-learner` on demand. Tool-only clients can call `writing_guide` with the same name in `skill`. For local use, install the corresponding directory from the repository's `skills/` using your agent's skill manager.

```sh
fumiiro skills
fumiiro skills info suiko
fumiiro configure --project writing --purpose blog "Keep the author's opening question."
fumiiro context --project writing --purpose blog --markdown "Getting started"
fumiiro profile --project writing --markdown
fumiiro feedback --project writing --purpose blog --skills yomiyasu,suiko draft-42 codex edited
fumiiro report --project writing
```

The skills commands check standard local skill paths and PATH without executing third-party tools or sending results anywhere. The Worker offers the same optional recommendations via `recommend_skills` without local detection. No third-party skill is bundled or installed.

Context sends a topic to your Worker and may use embeddings. The response can contain private excerpts. Omit `--markdown` for JSON. Feedback records a project-scoped event ID, purpose, variant, outcome and optional list of skills actually used. Use accepted, edited or rejected only for explicit human decisions. A retry with the same ID and values is a no-op. Unlike prefer, feedback stores no draft and does not train the ranking model.
