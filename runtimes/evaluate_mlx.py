"""Compare a completed MLX adapter against its base on local ChatML files."""

import argparse
import json
import os
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"

from chatml import examples
from mlx_lm.tuner.utils import load_adapters
from mlx_worker import evaluate, load_base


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
