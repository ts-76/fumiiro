"""Small, offline Metal test. Run with the mlx extra installed."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import mlx.core as mx
import mlx_worker
from evaluate_mlx import evaluate
from mlx import nn
from mlx_lm.models import lfm2, qwen2
from mlx_lm.models.gemma4 import Model, ModelArgs
from mlx_lm.tuner.utils import load_adapters


def tiny_model():
    mx.random.seed(1)
    model = Model(
        ModelArgs(
            vocab_size=128,
            text_config={
                "hidden_size": 64,
                "intermediate_size": 128,
                "num_hidden_layers": 4,
                "head_dim": 32,
                "global_head_dim": 32,
                "num_attention_heads": 2,
                "num_kv_shared_layers": 2,
                "sliding_window_pattern": 2,
                "hidden_size_per_layer_input": 32,
                "vocab_size_per_layer_input": 128,
            },
        )
    )
    nn.quantize(model, bits=4, group_size=32)
    return model


def lightweight_model(architecture):
    mx.random.seed(1)
    args = {
        "model_type": architecture.__name__.split(".")[-1],
        "vocab_size": 128,
        "hidden_size": 64,
        "num_hidden_layers": 2,
        "intermediate_size": 128,
        "num_attention_heads": 2,
        "num_key_value_heads": 1,
    }
    if architecture is lfm2:
        args.update(
            max_position_embeddings=512,
            norm_eps=1e-5,
            conv_bias=False,
            conv_L_cache=3,
            block_dim=64,
            block_multiple_of=32,
            block_ffn_dim_multiplier=1.0,
            block_auto_adjust_ff_dim=False,
            layer_types=["full_attention", "conv"],
        )
    else:
        args.update(rms_norm_eps=1e-6, tie_word_embeddings=True)
    model = architecture.Model(architecture.ModelArgs(**args))
    nn.quantize(model, bits=4, group_size=32)
    return model


class MLXTest(unittest.TestCase):
    def test_masked_loss_and_adapter_roundtrip(self):
        self.check_roundtrip(tiny_model)

    def test_lfm2(self):
        self.check_roundtrip(lambda: lightweight_model(lfm2))

    def test_tiny_swallow(self):
        self.check_roundtrip(lambda: lightweight_model(qwen2))

    def test_selects_best_trained_epoch_and_preserves_baseline(self):
        ids = list(range(16))
        rows = [(ids, [-100] * 5 + ids[5:])]
        config = {
            "model": "tiny",
            "numLayers": 2,
            "maxSteps": 3,
            "validationSource": {"path": "eval.jsonl"},
        }
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(mlx_worker, "load_base", return_value=(lightweight_model(qwen2), None)),
            patch.object(mlx_worker, "examples", side_effect=[rows, rows]) as examples,
            patch.object(mlx_worker, "evaluate", side_effect=[0.1, 0.4, 0.2, 0.3]),
        ):
            output = Path(tmp)
            mlx_worker.train(output, config)
            self.assertEqual(examples.call_args.args[0]["datasetSource"], config["validationSource"])
            for epoch, expected in enumerate([0.1, 0.4, 0.2, 0.3]):
                metric = json.loads((output / f"eval-{epoch}.json").read_text())
                self.assertEqual(metric, {"epoch": epoch, "loss": expected})
            for filename in ("adapter_config.json", "adapters.safetensors"):
                self.assertEqual(
                    (output / "adapter" / filename).read_bytes(),
                    (output / "epoch-2" / filename).read_bytes(),
                )

    def check_roundtrip(self, make_model):
        model = make_model()
        ids = list(range(75))
        labels = [-100] * 5 + ids[5:]
        inputs = mx.array([ids[:-1]])
        targets = mx.array([ids[5:]])
        reference = nn.losses.cross_entropy(
            model(inputs)[:, 4:], targets, reduction="mean"
        )
        self.assertAlmostEqual(
            mlx_worker.loss(model, inputs, targets).item(), reference.item(), places=5
        )
        self.assertAlmostEqual(
            evaluate(model, [(ids, labels)]), reference.item(), places=5
        )
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(mlx_worker, "load_base", return_value=(model, None)),
            patch.object(mlx_worker, "examples", return_value=[(ids, labels)]),
        ):
            mlx_worker.train(
                Path(tmp), {"model": "tiny", "numLayers": 2, "maxSteps": 2}
            )
            restored = load_adapters(make_model(), str(Path(tmp) / "adapter"))
            self.assertTrue(mx.allclose(model(inputs), restored(inputs)).item())
            self.assertFalse(mx.array_equal(model(inputs), make_model()(inputs)).item())


if __name__ == "__main__":
    unittest.main()
