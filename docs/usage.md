# Using Fumiiro

[README](../README.md) · [Deployment](deployment.md) · [日本語](usage.ja.md)

Run these examples with the installed CLI. From the repository root, you can substitute `node packages/fumiiro/src/cli/index.ts` for `fumiiro`.

## Review and rewrite

```sh
fumiiro review draft.md
fumiiro rewrite draft.md > revised.md
diff -u draft.md revised.md
```

Both commands accept stdin. Use sections of at most 16,000 UTF-16 code units. The Worker accepts POST requests at `/v1/review` and `/v1/rewrite` with a valid Access session and JSON `{"text":"..."}`. Responses use the same JSON shape. The default model is [Qwen 3.8 27B](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/). See [Choosing models](#choosing-models) to change it or to use a local model.

## Reasoning effort

Use `--effort` with `review`, `rewrite` or `polish` to change how much the model reasons for a single run. Over MCP, pass the same value as `effort`. This requires version 0.3.1 or later of both the CLI and the Worker. A 0.3.0 Worker ignores it.

```sh
fumiiro review --effort medium draft.md
fumiiro rewrite --effort low draft.md > revised.md
```

- By default, `review` uses `low` with the standard model. `rewrite` and `polish` use the model's own default, which is the maximum, `xhigh`, for Qwen 3.8 27B.
- Lower levels can save time and cost, but may follow your style less closely or raise less accurate review comments.
- Accepted values are `low`, `medium`, `high` and `xhigh`. Support varies by model. Qwen 3.8 27B accepts `low`, `medium` and `xhigh`.
- A section can take two to three minutes. If you see a timeout message, split the draft by heading or try `--effort low`.

## Choosing models

With CLI 0.6.0 or later, `~/.config/fumiiro/models.jsonc` selects the models that write and score drafts. Without it, the Worker configuration applies.

```sh
fumiiro models                                          # show settings and check connections
fumiiro models set generation ollama YOUR-MODEL         # write with Ollama
fumiiro models set judge ollama clef-2                  # score with Ollama
fumiiro models set generation omlx YOUR-MODEL           # write with oMLX
fumiiro models set generation workers-ai @cf/qwen/qwen3.8-27b
fumiiro models reset                                    # follow the Worker again
```

`generation` writes text for `review`, `rewrite` and `polish`. `judge` scores drafts for `evaluate` and `polish`. Replace `YOUR-MODEL` with a model installed on your server. If the name is not found, `fumiiro models` lists the available ones.

Edit the file for other settings.

```jsonc
{
  "generation": {
    "provider": "ollama",
    "model": "YOUR-MODEL",
    "contextLength": 32768, // Ollama only. Defaults to 32768
    "effort": "low" // none, low, medium, high or xhigh. Defaults to the model's own
  },
  "judge": {
    "provider": "omlx",
    "model": "YOUR-CLEF-MODEL",
    "url": "http://127.0.0.1:8000/v1", // only if it differs from the default
    "apiKeyEnv": "LOCAL_API_KEY" // name of the environment variable that holds the key, if any
  }
}
```

| provider | Default address | Generation | Scoring |
| --- | --- | --- | --- |
| `workers-ai` | Your Worker | Workers AI | Workers AI |
| `ollama` | `http://127.0.0.1:11434` | `/api/chat` | `/v1/systemone` |
| `omlx` | `http://127.0.0.1:8000/v1` | `/chat/completions` | `/systemone` |
| `openai-compatible` | None (`url` required) | `/chat/completions` | `/systemone`, if supported |

Use `openai-compatible` for LM Studio, llama.cpp, mlx-lm and other servers with an OpenAI-compatible API, for example `fumiiro models set generation openai-compatible YOUR-MODEL --url http://127.0.0.1:1234/v1`.

### Settings for one project

Add `--project` to change the settings of a single project.

```sh
fumiiro models set generation ollama YOUR-MODEL --project my-writing
fumiiro models --project my-writing        # show what this project uses
fumiiro models reset --project my-writing  # follow the shared settings again
```

They are stored under `projects` in the same `models.jsonc`. `generation` and `judge` are separate: a role without a project setting uses the shared one.

```jsonc
{
  "generation": { "provider": "ollama", "model": "YOUR-MODEL" },
  "projects": {
    "my-writing": {
      "generation": { "provider": "workers-ai", "model": "@cf/qwen/qwen3.8-27b" }
    }
  }
}
```

In a folder with `fumiiro.jsonc`, drafts use that project's settings without `--project`, and so does `fumiiro models` without arguments. `set` and `reset` change the shared settings unless you add `--project`.

### Notes on local models

- As of 0.6.0, local connections have been tested against simulated servers that follow the official specifications, not yet against real Ollama or oMLX installations.
- **What Cloudflare receives**: with a project, the first 4,000 characters of the draft still go to the Worker to find reference passages and edits, even when a local model writes the text. Run `review` or `rewrite` without `--project`, outside a folder with `fumiiro.jsonc`, to avoid contacting the Worker. Past articles and policies then have no effect.
- Without a local `judge`, `evaluate` sends the whole draft to the Worker as before. `polish` runs only when `generation` and `judge` are both local or both on Workers AI.
- Running `evaluate` and `polish` locally also requires Worker 0.6.0 or later. `analyze`, `suggest` and retrieval always run on the Worker.
- Scoring needs a model that supports `/v1/systemone`, such as Clef. The thresholds are fixed values chosen for Clef, so other decision models give different results.
- These settings apply to the CLI only. MCP tools use the Worker's models.
- Local servers receive one request at a time. `polish` writes three drafts and can take a while.
- Fumiiro asks Ollama to fail instead of trimming a draft that does not fit `contextLength`. Larger values need more memory. For oMLX and others, set the context length on the server.
- Addresses are not allowed in `fumiiro.jsonc`, so that a repository you cloned cannot choose where your drafts go. Drafts sent to another computer over `http://` are not encrypted.

### Changing the Worker's default models

Worker variables set the defaults for everyone, including MCP clients. Only Workers AI models are supported.

| Variable | Purpose | Default |
| --- | --- | --- |
| `FUMIIRO_MODEL` | Review and rewriting | `@cf/qwen/qwen3.8-27b` |
| `FUMIIRO_JUDGE_MODEL` | Scoring | `@cf/cloudflare/clef-2` |
| `FUMIIRO_CLASSIFIER_MODEL` | Classifying past edits | `@cf/cloudflare/clef-flash` |

For a Worker created with `fumiiro deploy`, change the variables in the Cloudflare dashboard. `fumiiro upgrade` keeps them. When deploying from the repository, edit `vars` in `cloudflare.*.local.json`. For Deploy to Cloudflare, edit `cloudflare.config.ts`, then deploy again. Edits that were already classified are not classified again.

## Reference documents

For optional project-based retrieval, follow the [library setup](deployment.md#studio-and-reference-search) and use the commands below. Explicit file arguments skip publication filtering. Configured sync applies the source filters in fumiiro.jsonc. Replace sets the entire active collection. Previous versions remain stored. Everyone admitted by Access can manage all projects. The full configuration also supports Studio, preference learning and remote MCP. See [license](../LICENSE.md).

```sh
fumiiro sync --project team --dry-run guide.md memo.txt
fumiiro sync --project team --replace guide.md memo.txt
fumiiro search --project team "meeting notes"
fumiiro review --project team draft.txt
fumiiro rewrite --project team draft.txt > revised.txt
```

To save the sources in fumiiro.jsonc, run `init` in your project. Repeat `--folder` to import several folders.

```sh
fumiiro init --project my-writing --folder articles --folder notes
fumiiro sync --dry-run
fumiiro sync
```

- Since 0.5.0, `init` sets `"paths": true`, which identifies documents by their path, such as `articles/index.md`. When it is missing or `false`, documents are identified by filename alone, and sync stops if two folders contain the same filename. When several repositories share a project, a document with the same path is replaced by the one synced last.
- After you add `"paths": true` to an existing file, the next sync registers documents again under their paths. Earlier entries stored by filename alone leave the active collection only when their content is identical. Entries for changed documents remain, so use `--replace` to replace the whole collection.

## Studio and preferences

With the full configuration and all D1 migrations through 0005 applied, open the Worker root and sign in with Cloudflare Access. Studio shows models, active documents, Vectorize counts and preference history, and lets you edit writing policies. Follow the CLI guide to sync a new project, then refresh Studio. Use the CLI to sync examples and compare drafts. Access to the write APIs is unchanged. Record only explicit human choices. Both texts and the reason are stored in D1.

```sh
fumiiro configure --project team "Concise, polite announcements"
fumiiro prefer --project team chosen.txt rejected.txt
fumiiro train --project team
fumiiro rank --project team first.txt second.txt
fumiiro history --project team
```

A pairwise logistic model learns eight Japanese writing features from up to 1,000 recent pairs. At ten informative pairs it reports agreement on the newest fifth before fitting the final weights on all informative pairs. Ranking scores are relative. Review and rewrite receive the strongest tendencies as hints. This does not change the underlying language model.

### Writing policies

Use the 文体方針 page to edit the policy for the whole project and for each purpose, such as announcements or blog posts. Each holds up to 2,000 characters and is the same setting as `configure` in the CLI. If the policy was changed elsewhere, Studio reports it instead of overwriting it.

Policies take precedence over learned tendencies, reference passages and edits. When a learned tendency does not suit you, select 打ち消す to add a sentence that counters it, or write your own.

```sh
fumiiro profile --project writing --markdown
fumiiro configure --project writing --append "Keep first-person wording"
fumiiro configure --project writing --purpose notice "Follow the structure of past announcements"
```

`--append` adds to the end of the current policy and requires version 0.4.0 or later of both the CLI and the Worker. It saves nothing if the policy changes in the meantime. Without it, `configure` replaces the whole text and the previous policy is not kept. Pass an empty string to clear a policy.

A policy is an instruction to the model, so it may not always be followed. `rewrite` and `polish` keep headings and their order, so policies about structure apply when writing something new.

## Agent Skills

The [official skills](../skills/) are the source for both local installation and the authenticated Worker. The build includes each SKILL.md and its listed reference. [Skills over MCP](https://skills.extensions.modelcontextprotocol.io/specification/beta/skills) clients can load them without installing files. For tool-only clients use `writing_guide` with `skill` set to `fumiiro-writer`, `fumiiro-reviewer` or `fumiiro-learner`. For optional third-party recommendations use `recommend_skills` or `fumiiro skills`. No third-party skill is bundled or executed by Fumiiro.

## Remote MCP

Connect an MCP client to `/mcp` with Streamable HTTP (JSON responses) and a current Access session via the cf-access-token header or approved Access service credentials. Read-only tools include projects, profile, search, review, rewrite, history, rank, evaluate, polish, analysis-plan, decision, cases and suggest. The feedback, prefer, train and classify tools write data. See the [CLI guide](../packages/fumiiro/CLI.md) for the Clef workflow, costs and manual review.

## Local Git revision collection

From a client repository, run `fumiiro revisions --project team --folder docs --branch main install`. Add `--published-only` for documents marked as published in front matter. Use the same options for each action. Hooks collect local candidate pairs after commits, merges and rewrites. Review with `list`, use `approve ID` or `skip ID`, then `send` to transmit only approved pairs. Training remains explicit. Use `uninstall` to remove managed hooks. See the [workflow](usage.ja.md) for filtering and retention details.
