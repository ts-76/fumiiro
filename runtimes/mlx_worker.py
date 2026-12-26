"""Local text QLoRA on Apple Silicon. One worker process per job."""

import json
import math
import os
import random
import shutil
import sys
import time
from pathlib import Path

import mlx.core as mx
import mlx.optimizers as optim
from chatml import encode, examples
from mlx import nn
from mlx.utils import tree_flatten
from mlx_lm import generate, load
from mlx_lm.models.gemma4_text import logit_softcap
from mlx_lm.tuner.trainer import grad_checkpoint
from mlx_lm.tuner.utils import linear_to_lora_layers, load_adapters
from mlx_models import MLX_MODELS


def load_base(config, adapter=None):
    if not mx.metal.is_available():
        raise RuntimeError("MLX requires an available Metal device")
    mx.random.seed(42)
    mx.set_cache_limit(256 * 1024**2)
    path = os.environ.get("ARKOR_MLX_MODEL_DIR") or config["model"]
    model, tokenizer = load(path)
    architecture, depth = MLX_MODELS[config["model"]]
    if model.model_type != architecture or len(model.layers) != depth:
        raise ValueError("Checkpoint architecture does not match the configured model")
    if architecture == "gemma4" and not model.language_model.tie_word_embeddings:
        raise ValueError("Expected tied Gemma embeddings")
    if architecture == "qwen2" and not model.args.tie_word_embeddings:
        raise ValueError("Expected tied TinySwallow embeddings")
    for layer in model.layers:
        projection = (
            layer.self_attn.q_proj
            if hasattr(layer, "self_attn")
            else layer.conv.in_proj
        )
        if getattr(projection, "bits", None) != 4:
            raise ValueError("Expected 4-bit decoder projections")
    if adapter:
        model = load_adapters(model, str(adapter))
        model.eval()
    return model, tokenizer


def loss(model, inputs, targets):
    # Project the tied output head only at supervised positions
    # and recompute each tile on the backward pass instead of retaining it.
    lm = model.language_model if model.model_type == "gemma4" else model
    softcap = getattr(lm, "final_logit_softcapping", None)
    hidden = lm.model(inputs)[:, -targets.shape[1] :]

    @mx.checkpoint
    def tile(states, labels):
        logits = lm.model.embed_tokens.as_linear(states)
        if softcap is not None:
            logits = logit_softcap(softcap, logits)
        return nn.losses.cross_entropy(
            logits.astype(mx.float32), mx.stop_gradient(labels), reduction="sum"
        )

    return (
        sum(
            tile(hidden[:, i : i + 64], targets[:, i : i + 64])
            for i in range(0, targets.shape[1], 64)
        )
        / targets.shape[1]
    )


def evaluate(model, rows):
    total = tokens = 0
    for ids, labels in rows:
        inputs = mx.array([ids[:-1]])
        target = mx.array([[label for label in labels[1:] if label != -100]])
        total += loss(model, inputs, target).item() * target.size
        tokens += target.size
    if not tokens:
        raise ValueError("No supervised tokens")
    return total / tokens


def score_epoch(output, model, valid, epoch):
    model.eval()
    metric = evaluate(model, valid)
    if not math.isfinite(metric):
        raise ValueError("Nonfinite validation loss")
    print("SCORE", epoch, metric, flush=True)
    (output / f"eval-{epoch}.json").write_text(
        json.dumps({"epoch": epoch, "loss": metric})
    )
    return metric


def train(output, config):
    model, tokenizer = load_base(config)
    rows = list(examples(config, tokenizer))
    if not rows:
        raise ValueError("No training samples")
    steps = config.get("maxSteps", len(rows))
    if config.get("dryRun"):
        steps = min(2, steps)
    rank = config.get("loraR", 8)
    layers = config.get("numLayers", 4)
    if not all(type(x) is int and x > 0 for x in (rank, layers, steps)) or layers > len(
        model.layers
    ):
        raise ValueError("Invalid rank, layer count or steps")
    order = list(range(len(rows)))
    scores = {}
    validation = config.get("validationSource")
    if validation:
        if config.get("dryRun") or steps % len(rows):
            raise ValueError("Validation requires complete epochs")
        valid = list(examples({**config, "datasetSource": validation}, tokenizer))
        score_epoch(output, model, valid, 0)
    # LFM2 alternates attention and short convolution blocks, ending in a convolution.
    keys = ["self_attn.q_proj", "self_attn.o_proj"]
    if model.model_type == "lfm2":
        keys = [
            "self_attn.q_proj",
            "self_attn.out_proj",
            "conv.in_proj",
            "conv.out_proj",
        ]
    params = {
        "rank": rank,
        "scale": config.get("loraAlpha", 16) / rank,
        "dropout": 0.0,
        "keys": keys,
    }
    model.freeze()
    linear_to_lora_layers(model, layers, params)
    if config.get("gradientCheckpointing", True):
        grad_checkpoint(model.layers[0])
    model.train()
    lr = config.get("learningRate", 1e-4)
    optimizer = optim.AdamW(
        learning_rate=lr, weight_decay=config.get("weightDecay", 0.01)
    )
    schedule = config.get("lrSchedulerType", "cosine")
    warmup = config.get("warmupSteps", 0)
    if (
        schedule not in ("cosine", "constant", "linear")
        or not isinstance(warmup, int)
        or warmup < 0
    ):
        raise ValueError("Invalid learning rate schedule")
    value_grad = nn.value_and_grad(model, loss)
    for step in range(steps):
        start = time.monotonic()
        epoch, offset = divmod(step, len(rows))
        if validation and offset == 0:
            order = list(range(len(rows)))
            random.Random(42 + epoch).shuffle(order)
        ids, labels = rows[order[offset]]
        targets = [label for label in labels[1:] if label != -100]
        if not targets:
            raise ValueError("No supervised tokens")
        progress = max(0, step - warmup) / max(1, steps - warmup)
        factor = {
            "constant": 1.0,
            "linear": 1 - progress,
            "cosine": 0.5 * (1 + math.cos(math.pi * progress)),
        }[schedule]
        rate = lr * ((step + 1) / warmup if step < warmup else factor)
        optimizer.learning_rate = rate
        value, grads = value_grad(model, mx.array([ids[:-1]]), mx.array([targets]))
        grads, norm = optim.clip_grad_norm(grads, 1.0)
        mx.eval(value, norm, grads)
        if not math.isfinite(value.item()) or not math.isfinite(norm.item()):
            raise ValueError("Nonfinite MLX loss or gradient")
        optimizer.update(model, grads)
        mx.eval(model.trainable_parameters(), optimizer.state)
        print(
            "ARKOR "
            + json.dumps(
                {
                    "step": step + 1,
                    "loss": value.item(),
                    "learningRate": rate,
                    "tokens": len(ids),
                    "responseTokens": len(targets),
                    "seconds": time.monotonic() - start,
                    "peakBytes": mx.get_peak_memory(),
                    "gradientNorm": norm.item(),
                }
            ),
            flush=True,
        )
        if validation and offset + 1 == len(rows):
            number = epoch + 1
            save_adapter(output / f"epoch-{number}", model, config, params, layers)
            scores[number] = score_epoch(output, model, valid, number)
            model.train()
    if validation:
        best = min(scores, key=scores.get)
        shutil.copytree(output / f"epoch-{best}", output / "adapter")
        print("BEST", best, output)
    else:
        save_adapter(output / "adapter", model, config, params, layers)


def save_adapter(directory, model, config, params, layers):
    directory.mkdir()
    weights = dict(tree_flatten(model.trainable_parameters()))
    if not weights or not any(
        mx.any(v != 0).item() for k, v in weights.items() if k.endswith("lora_b")
    ):
        raise ValueError("No updated LoRA weights")
    mx.save_safetensors(str(directory / "adapters.safetensors"), weights)
    (directory / "adapter_config.json").write_text(
        json.dumps(
            {
                "fine_tune_type": "lora",
                "num_layers": layers,
                "lora_parameters": params,
                "model": config["model"],
            }
        )
    )


def infer(config, request, adapter):
    model, tokenizer = load_base(config, adapter)
    prompt = encode(tokenizer, request["messages"], True)
    return generate(
        model,
        tokenizer,
        prompt=prompt,
        max_tokens=request.get("max_tokens", 128),
        verbose=False,
    )


if __name__ == "__main__":
    output = Path(sys.argv[1])
    config = json.loads((output / "config.json").read_text())
    if len(sys.argv) == 2:
        train(output, config)
    else:
        print(
            json.dumps(
                infer(
                    config,
                    json.load(sys.stdin),
                    output / "adapter" if sys.argv[2] == "adapter" else None,
                )
            )
        )
