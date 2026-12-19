"""Small, offline Metal test. Run with the mlx extra installed."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import mlx.core as mx
import mlx_worker
from mlx import nn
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


class MLXTest(unittest.TestCase):
    def test_masked_loss_and_adapter_roundtrip(self):
        model = tiny_model()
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
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(mlx_worker, "load_base", return_value=(model, None)),
            patch.object(mlx_worker, "examples", return_value=[(ids, labels)]),
        ):
            mlx_worker.train(
                Path(tmp), {"model": "tiny", "numLayers": 2, "maxSteps": 2}
            )
            restored = load_adapters(tiny_model(), str(Path(tmp) / "adapter"))
            self.assertTrue(mx.allclose(model(inputs), restored(inputs)).item())
            self.assertFalse(mx.array_equal(model(inputs), tiny_model()(inputs)).item())


if __name__ == "__main__":
    unittest.main()
