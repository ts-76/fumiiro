import type {
  D1Database,
  R2Bucket,
  Vectorize,
} from "@cloudflare/workers-types";
import type { InferOutput } from "valibot";
import type { schemas } from "./validation.ts";
export type DB = D1Database;
export type Action = keyof typeof schemas;
export type Input<K extends Action> = InferOutput<(typeof schemas)[K]>;
export type Operation<K extends Action = Action> = {
  [P in K]: { action: P; input: Input<P> };
}[K];
export interface Generation {
  choices?: {
    message?: { content?: string };
    delta?: { content?: string | null };
    finish_reason?: string | null;
  }[];
  response?: string;
  error?: unknown;
}
export interface Env {
  CF_ACCESS_TEAM_DOMAIN: string;
  CF_ACCESS_AUD: string;
  FUMIIRO_MODEL: string;
  FUMIIRO_JUDGE_MODEL?: string;
  FUMIIRO_CLASSIFIER_MODEL?: string;
  DB: DB;
  DOCUMENTS: R2Bucket;
  INDEX: Vectorize;
  AI: {
    run(
      model: string,
      input: Record<string, unknown>,
    ): Promise<
      Generation & {
        data?: number[][];
        answers?: Record<string, number | { type: string; noul: number }>;
      }
    >;
  };
}
// Everything generation and scoring need. The CLI supplies local servers here.
export type Inference = Pick<
  Env,
  "AI" | "FUMIIRO_MODEL" | "FUMIIRO_JUDGE_MODEL"
>;
export interface Context {
  instructions: string;
  tendencies: { label: string; weight: number }[];
  examples: string[];
  edits: { before: string; after: string }[];
}

declare global {
  interface VoidGeneratedEnvBindings extends Omit<Env, "DB" | "AI"> {}
}
