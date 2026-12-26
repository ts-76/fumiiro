"""Train full MLX epochs from local ChatML files and select by validation loss."""

import argparse
import json
import os
import shutil
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"

from mlx_models import MLX_MODELS
from mlx_worker import train


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path, help="Directory with train.jsonl and eval.jsonl")
    parser.add_argument("output", type=Path, help="New job directory")
    parser.add_argument("--model", required=True, choices=MLX_MODELS)
    parser.add_argument("--epochs", type=int, required=True)
    parser.add_argument("--layers", type=int, default=4)
    parser.add_argument("--rank", type=int, default=8)
    parser.add_argument("--alpha", type=float, default=16)
    parser.add_argument("--max-length", type=int, default=4096)
    parser.add_argument("--learning-rate", type=float, default=1e-4)
    parser.add_argument("--weight-decay", type=float, default=0.01)
    args = parser.parse_args()
    if args.epochs < 1:
        parser.error("epochs must be positive")
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=False)
    counts = {}
    for name in ("train", "eval"):
        path = output / f"{name}.jsonl"
        shutil.copyfile(args.data / path.name, path)
        with path.open() as source:
            counts[name] = sum(1 for _ in source)
        if not counts[name]:
            raise ValueError(f"Empty dataset: {path}")
    manifest = args.data / "manifest.json"
    if manifest.is_file():
        snapshot = output / manifest.name
        shutil.copyfile(manifest, snapshot)
        metadata = json.loads(snapshot.read_text())
        if metadata.get("model", args.model) != args.model or any(
            metadata.get(f"{name}Rows", count) != count for name, count in counts.items()
        ):
            raise ValueError("Dataset and manifest do not match")
    config = {
        "model": args.model,
        "datasetSource": {"type": "local", "path": str(output / "train.jsonl")},
        "validationSource": {"type": "local", "path": str(output / "eval.jsonl")},
        "runtime": "mlx",
        "numLayers": args.layers,
        "gradientCheckpointing": True,
        "loraR": args.rank,
        "loraAlpha": args.alpha,
        "maxLength": args.max_length,
        "loadIn4bit": True,
        "maxSteps": args.epochs * counts["train"],
        "learningRate": args.learning_rate,
        "batchSize": 1,
        "lrSchedulerType": "cosine",
        "weightDecay": args.weight_decay,
        "datasetFormat": {"type": "chatml"},
        "local": True,
        "trainOnResponsesOnly": True,
    }
    (output / "config.json").write_text(json.dumps(config, indent=2))
    train(output, config)


if __name__ == "__main__":
    main()
