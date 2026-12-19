/**
 * Base models the Studio Playground can target without an adapter. This list
 * must mirror what cloud-api accepts on `/v1/inference/chat` for `baseModel`;
 * sending an unsupported value produces a 4xx from upstream.
 */
export const SUPPORTED_BASE_MODELS = ["unsloth/gemma-4-E4B-it"] as const;

export type SupportedBaseModel =
  | (typeof SUPPORTED_BASE_MODELS)[number]
  | "local:tiny"
  | MlxModel;

export const DEFAULT_BASE_MODEL: SupportedBaseModel = SUPPORTED_BASE_MODELS[0];

export const MLX_MODELS = [
  "mlx-community/gemma-4-E4B-it-4bit",
  "LiquidAI/LFM2.5-1.2B-JP-202606-MLX-4bit",
  "mlx-community/TinySwallow-1.5B-Instruct-4bit",
] as const;
export type MlxModel = (typeof MLX_MODELS)[number];
export function isMlxModel(value: unknown): value is MlxModel {
  return (
    typeof value === "string" &&
    (MLX_MODELS as readonly string[]).includes(value)
  );
}
