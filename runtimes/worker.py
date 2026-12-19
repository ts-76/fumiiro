"""One offline PEFT run per process. Stdout is the controller protocol."""

import json
import math
import sys
from pathlib import Path

import torch
from peft import LoraConfig, PeftModel, get_peft_model, prepare_model_for_kbit_training
from transformers import AutoModelForCausalLM, AutoTokenizer, get_scheduler


def load(config):
    torch.manual_seed(42)
    if config["model"] == "local:tiny":
        # Real random weights and optimizer steps, no downloads or useful language skills.
        from transformers import LlamaConfig, LlamaForCausalLM

        torch.set_num_threads(1)
        model = LlamaForCausalLM(
            LlamaConfig(
                vocab_size=259,
                hidden_size=32,
                intermediate_size=64,
                num_hidden_layers=1,
                num_attention_heads=2,
                num_key_value_heads=2,
                max_position_embeddings=512,
                pad_token_id=0,
                bos_token_id=1,
                eos_token_id=2,
            )
        )
        return model, None
    name = config["model"]
    if name != "unsloth/gemma-4-E4B-it":
        raise ValueError("Unsupported local model")
    tokenizer = AutoTokenizer.from_pretrained(name, local_files_only=True)
    options = {
        "local_files_only": True,
        "dtype": "auto",
        "device_map": {"": "cuda" if torch.cuda.is_available() else "cpu"},
    }
    if config.get("loadIn4bit"):
        if not torch.cuda.is_available():
            raise ValueError("4-bit training requires CUDA and bitsandbytes")
        from transformers import BitsAndBytesConfig

        options["quantization_config"] = BitsAndBytesConfig(
            load_in_4bit=True, bnb_4bit_quant_type="nf4"
        )
    return AutoModelForCausalLM.from_pretrained(name, **options), tokenizer


def encode(tokenizer, messages, prompt=False):
    if tokenizer is None:
        text = "".join(f"{m['role']}: {m['content']}\n" for m in messages)
        text += "assistant: " if prompt else ""
        return [1] + [b + 3 for b in text.encode()] + ([] if prompt else [2])
    return tokenizer.apply_chat_template(
        messages, tokenize=True, add_generation_prompt=prompt, return_dict=False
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


def train(output, config):
    model, tokenizer = load(config)
    samples = list(examples(config, tokenizer))
    if not samples:
        raise ValueError("No examples")
    if config.get("loadIn4bit"):
        model = prepare_model_for_kbit_training(model)
    model = get_peft_model(
        model,
        LoraConfig(
            task_type="CAUSAL_LM",
            r=config.get("loraR", 8),
            lora_alpha=config.get("loraAlpha", 16),
            target_modules=["q_proj", "v_proj"],
        ),
    )
    steps = config.get("maxSteps", len(samples))
    if config.get("dryRun"):
        steps = min(steps, 2)
    if not isinstance(steps, int) or steps < 1:
        raise ValueError("Expected positive maxSteps")
    params = [p for p in model.parameters() if p.requires_grad]
    optimizer = torch.optim.AdamW(
        params,
        lr=config.get("learningRate", 1e-4),
        weight_decay=config.get("weightDecay", 0.01),
    )
    schedule = get_scheduler(
        config.get("lrSchedulerType", "cosine"),
        optimizer,
        num_warmup_steps=config.get("warmupSteps", 0),
        num_training_steps=steps,
    )
    model.train()
    for step in range(1, steps + 1):
        ids, labels = samples[(step - 1) % len(samples)]
        optimizer.zero_grad()
        loss = model(
            input_ids=torch.tensor([ids], device=model.device),
            labels=torch.tensor([labels], device=model.device),
            use_cache=False,
        ).loss
        if not math.isfinite(loss.item()):
            raise ValueError("Nonfinite loss")
        loss.backward()
        torch.nn.utils.clip_grad_norm_(params, 1.0, error_if_nonfinite=True)
        optimizer.step()
        print(
            "ARKOR "
            + json.dumps(
                {
                    "step": step,
                    "loss": loss.item(),
                    "learningRate": schedule.get_last_lr()[0],
                }
            ),
            flush=True,
        )
        schedule.step()
    model.save_pretrained(output / "adapter", safe_serialization=True)


def infer(config, request, adapter):
    model, tokenizer = load(config)
    if adapter:
        model = PeftModel.from_pretrained(model, adapter)
    model.eval()
    ids = encode(tokenizer, request["messages"], True)
    budget = min(
        request.get("max_tokens", 128),
        model.config.get_text_config().max_position_embeddings - len(ids),
    )
    if budget < 1:
        raise ValueError("Prompt exceeds the context window")
    with torch.inference_mode():
        out = model.generate(
            torch.tensor([ids], device=model.device),
            max_new_tokens=budget,
            do_sample=False,
        )
    result = out[0, len(ids) :].tolist()
    if tokenizer is None:
        return bytes(i - 3 for i in result if i >= 3).decode(errors="replace")
    return tokenizer.decode(result, skip_special_tokens=True)


if __name__ == "__main__":
    output = Path(sys.argv[1])
    config = json.loads((output / "config.json").read_text())
    if len(sys.argv) == 2:
        train(output, config)
    else:
        answer = infer(
            config,
            json.load(sys.stdin),
            output / "adapter" if sys.argv[2] == "adapter" else None,
        )
        print(json.dumps(answer))
