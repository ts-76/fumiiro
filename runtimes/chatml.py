"""Shared single-turn dataset validation and response masking."""

import json
from pathlib import Path


def encode(tokenizer, messages, prompt=False):
    if tokenizer is None:
        text = "".join(f"{m['role']}: {m['content']}\n" for m in messages)
        text += "assistant: " if prompt else ""
        return [1] + [b + 3 for b in text.encode()] + ([] if prompt else [2])
    return tokenizer.apply_chat_template(
        messages,
        tokenize=True,
        add_generation_prompt=prompt,
        return_dict=False,
        enable_thinking=False,
    )


def examples(config, tokenizer):
    path = Path(config["datasetSource"]["path"])
    limit = config.get("maxLength", 512 if tokenizer is None else 8192)
    with path.open() as source:
        for index, line in enumerate(source, 1):
            messages = json.loads(line)["messages"]
            if [m["role"] for m in messages] not in (
                ["user", "assistant"],
                ["system", "user", "assistant"],
            ) or not all(
                isinstance(m["content"], str) and m["content"].strip() for m in messages
            ):
                raise ValueError(f"Invalid single-turn ChatML on line {index}")
            ids = encode(tokenizer, messages)
            if len(ids) > limit:
                raise ValueError(f"Line {index}: {len(ids)} tokens exceeds {limit}")
            labels = ids.copy()
            if config.get("trainOnResponsesOnly", True):
                prefix = encode(tokenizer, messages[:-1], True)
                if ids[: len(prefix)] != prefix or len(prefix) >= len(ids):
                    raise ValueError(f"Chat template prefix mismatch on line {index}")
                labels[: len(prefix)] = [-100] * len(prefix)
            yield ids, labels
