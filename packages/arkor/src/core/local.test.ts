import { afterEach, expect, it, vi } from "vitest";

import { readCredentials } from "./credentials";
import { readState } from "./state";
import { createTrainer } from "./trainer";

afterEach(() => {
  vi.unstubAllEnvs();
});

it("scopes local credentials and state to a loopback controller", async () => {
  vi.stubEnv("ARKOR_LOCAL_TOKEN", "test-only");
  vi.stubEnv("ARKOR_CLOUD_API_URL", "https://example.org");
  await expect(readCredentials()).rejects.toThrow("loopback");
  vi.stubEnv("ARKOR_CLOUD_API_URL", "http://127.0.0.1:4321");
  await expect(readCredentials()).resolves.toMatchObject({
    orgSlug: "local",
    token: "test-only",
  });
  await expect(readState()).resolves.toMatchObject({ projectId: "local" });
});

it("never submits local dataset paths through the old cloud launcher", async () => {
  vi.stubEnv("ARKOR_LOCAL_TOKEN", undefined);
  const trainer = createTrainer({
    name: "local",
    model: "unsloth/gemma-4-E4B-it",
    dataset: { type: "local", path: "private.jsonl" },
  });
  await expect(trainer.start()).rejects.toThrow("self-hosted");
});

it.each([
  "mlx-community/gemma-4-E4B-it-4bit",
  "LiquidAI/LFM2.5-1.2B-JP-202606-MLX-4bit",
  "mlx-community/TinySwallow-1.5B-Instruct-4bit",
] as const)("pairs %s with the local MLX runtime", (model) => {
  const input = {
    name: "mlx",
    model,
    dataset: { type: "local", path: "private.jsonl" },
  } as const;
  expect(() => createTrainer(input)).toThrow("MLX");
  expect(() => createTrainer({ ...input, runtime: "mlx" })).not.toThrow();
  expect(() =>
    createTrainer({ ...input, runtime: "mlx", model: "local:tiny" }),
  ).toThrow("MLX");
  expect(() =>
    createTrainer({
      ...input,
      runtime: "mlx",
      lora: { r: 4, alpha: 8, loadIn4bit: false },
    }),
  ).toThrow("MLX");
});
