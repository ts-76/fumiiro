# Run Arkor on one machine

This fork runs the existing TypeScript trainer, Hono Studio and a Python controller on loopback. It requires no Arkor account. The controller keeps one SQLite history per working directory and runs one training or inference process at a time. Use a trusted project only. Studio builds and executes the TypeScript entry point.

## Start with the CPU example

Use macOS or Linux with Node 24, pnpm 11 and uv. Run from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm build
uv sync --project runtimes --locked --python 3.12
cd examples/local
../../runtimes/.venv/bin/python ../../runtimes/local.py dev
```

Open http://127.0.0.1:4000 and click **Run training**. Open **Jobs** to follow loss, cancel a running job or open a completed adapter in **Playground**. The example trains a randomly initialized tiny Llama on two samples with PEFT. It verifies the pipeline. Its output is meaningless as prose.

Stop Studio before switching commands. From the same example directory, run training without the UI, then serve the completed job by ID. Set `ARKOR_INFERENCE_API_KEY` in your environment first.

```sh
../../runtimes/.venv/bin/python ../../runtimes/local.py train
../../runtimes/.venv/bin/python ../../runtimes/local.py serve --adapter JOB_ID --port 8080
```

Send an authenticated POST to `http://127.0.0.1:8080/v1/chat/completions` using `Authorization: Bearer <key>`, `messages` and `max_tokens`. The selected job fixes the adapter. This minimal endpoint uses greedy decoding and loads the model per request. Streaming returns a single content frame on completion. Keep it on loopback.

## Train from your own project

Link this fork's built `packages/arkor` as your project's `arkor` dependency. Run the launcher above with your project as the working directory. Follow [the example](../examples/local/src/arkor/index.ts). The dataset must be a project-local JSONL file with one user and assistant pair per line, optionally preceded by a system message. Response-only training is the default. Long samples and unsupported options fail explicitly. Batch size is one. Dry runs cap training at two steps. Only the final adapter is saved.

For `unsloth/gemma-4-E4B-it`, provision the Hugging Face cache in advance. The launcher runs offline. Use `uv sync --project runtimes --locked --python 3.12 --extra cuda` on a supported NVIDIA machine for 4-bit training. The Gemma GPU path is experimental. Check your data before allocating a GPU.

```sh
runtimes/.venv/bin/python runtimes/validate.py --tokenizer /path/to/tokenizer train.jsonl eval.jsonl
runtimes/.venv/bin/python runtimes/test_local.py -v
```

The validation command uses the actual chat template and checks the assistant prefix and token limit. Run the tests from the repository root after building. The tests start Studio, train on CPU, replay events and reload an adapter through both inference routes.

History and logs are under `.arkor/local/`. Adapters are under `.arkor/local/JOB_ID/adapter/`. Closing the launcher stops active work. Interrupted runs are marked failed on restart. Keep these files private and out of Git. Remote GPU orchestration, R2 and hosted endpoint provisioning are outside this local implementation.

## Training on Apple Silicon (MLX)

Build the fork as above. Run the shell commands from its root on a Mac with Metal. The test uses a tiny random model. Only the download needs network access after installation. Keep the same model directory for training and inference. Use the TypeScript below in your project's `src/arkor/index.ts` and run the local launcher with `train` or `dev` from that project.

```sh
uv sync --project runtimes --locked --python 3.12 --extra mlx
runtimes/.venv/bin/python runtimes/test_mlx.py -v
runtimes/.venv/bin/hf download mlx-community/gemma-4-E4B-it-4bit --revision 475b9088d29754a3379866cf5aeb6b41acd313c2 --local-dir .arkor/gemma-mlx
export ARKOR_MLX_MODEL_DIR="$PWD/.arkor/gemma-mlx"
```

```ts
import { createArkor, createTrainer } from "arkor";

export const arkor = createArkor({
  trainer: createTrainer({
    name: "gemma-mlx",
    runtime: "mlx",
    model: "mlx-community/gemma-4-E4B-it-4bit",
    dataset: { type: "local", path: "train.jsonl" },
    datasetFormat: { type: "chatml" },
    lora: { r: 4, alpha: 8, numLayers: 4, maxLength: 4096, loadIn4bit: true },
    gradientCheckpointing: true,
    batchSize: 1,
    maxSteps: 2,
    learningRate: 0.0001,
  }),
});
```

This trains text only. The 4-bit base stays frozen. LoRA targets projections in the last `numLayers` blocks (default 4). Gradient checkpointing defaults to on. Each step reads one row in file order, wrapping at the end. Omit `maxSteps` for one pass. Start with a short file, then test the longest row before a full run. Check the training log events for response tokens, seconds, gradient norm and peak MLX bytes. The output is an MLX adapter (`adapters.safetensors` and `adapter_config.json`). Use the same runtime to reload it.

### Small Japanese models

To try a smaller Japanese model, use one of these commands in place of the Gemma download above and set the TypeScript `model` to the same ID. When switching models, unset `ARKOR_MLX_MODEL_DIR` and use the per-model Hugging Face cache.

```sh
runtimes/.venv/bin/hf download LiquidAI/LFM2.5-1.2B-JP-202606-MLX-4bit --revision 90aac12667f814fb003a2ced67572af1c2a3c8f4 --local-dir .arkor/lfm
export ARKOR_MLX_MODEL_DIR="$PWD/.arkor/lfm"

runtimes/.venv/bin/hf download mlx-community/TinySwallow-1.5B-Instruct-4bit --revision b5198bc1d0eb53c9fe932b9a1b617e800af0e705 --local-dir .arkor/tinyswallow
export ARKOR_MLX_MODEL_DIR="$PWD/.arkor/tinyswallow"
```

LFM2.5 has 16 blocks and TinySwallow has 28. LFM2.5 targets attention `q_proj` and `out_proj` plus convolution `in_proj` and `out_proj`. TinySwallow and Gemma target `q_proj` and `o_proj`. Validate the data with each tokenizer because token counts vary.

### Compare loss before and after training

Use the same checkpoint as the completed job. From the fork root, pass its directory and one or more held-out files.

```sh
runtimes/.venv/bin/python runtimes/evaluate_mlx.py /path/to/project/.arkor/local/JOB_ID /path/to/eval.jsonl
```

The command reports mean loss per supervised token for `base` and `adapter` using the training mask. Compare within a single tokenizer. Check style and factual accuracy on generated examples separately.
