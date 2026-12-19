"""Check ChatML against a cached tokenizer without loading model weights."""

import argparse
from pathlib import Path

from transformers import AutoTokenizer
from worker import examples


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("files", nargs="+", type=Path)
    parser.add_argument("--tokenizer", default="unsloth/gemma-4-E4B-it")
    parser.add_argument("--max-length", type=int, default=8192)
    args = parser.parse_args()
    tokenizer = AutoTokenizer.from_pretrained(args.tokenizer, local_files_only=True)
    for path in args.files:
        rows = examples(
            {"datasetSource": {"path": path}, "maxLength": args.max_length}, tokenizer
        )
        lengths = [len(ids) for ids, _ in rows]
        if not lengths:
            raise ValueError(f"{path}: no samples")
        print(f"{path}: {len(lengths)} rows, longest {max(lengths)} tokens")


if __name__ == "__main__":
    main()
