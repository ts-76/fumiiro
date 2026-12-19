"""Compare a completed MLX adapter against its base on local ChatML files."""

import argparse
import json
import os
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"

import mlx.core as mx
from chatml import examples
from mlx_lm.tuner.utils import load_adapters
from mlx_worker import load_base, loss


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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", type=Path)
    parser.add_argument("files", nargs="+", type=Path)
    args = parser.parse_args()
    config = json.loads((args.job / "config.json").read_text())
    if config.get("runtime") != "mlx":
        raise ValueError("Expected an MLX job")
    model, tokenizer = load_base(config)
    datasets = {
        path: list(examples({**config, "datasetSource": {"path": path}}, tokenizer))
        for path in args.files
    }
    base = {path: evaluate(model, rows) for path, rows in datasets.items()}
    model = load_adapters(model, str(args.job / "adapter"))
    model.eval()
    for path, rows in datasets.items():
        print(
            json.dumps(
                {
                    "file": str(path),
                    "rows": len(rows),
                    "base": base[path],
                    "adapter": evaluate(model, rows),
                }
            )
        )


if __name__ == "__main__":
    main()
