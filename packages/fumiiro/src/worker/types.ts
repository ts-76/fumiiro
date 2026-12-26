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
export interface Env {
  CF_ACCESS_TEAM_DOMAIN: string;
  CF_ACCESS_AUD: string;
  FUMIIRO_MODEL: string;
  DB: DB;
  DOCUMENTS: R2Bucket;
  INDEX: Vectorize;
  AI: {
    run(
      model: string,
      input: Record<string, unknown>,
    ): Promise<{
      data?: number[][];
      answers?: Record<string, number | { type: string; noul: number }>;
      choices?: { message?: { content?: string }; finish_reason?: string }[];
      response?: string;
    }>;
  };
}
export interface Context {
  instructions: string;
  tendencies: { label: string; weight: number }[];
  examples: string[];
  edits: { before: string; after: string }[];
}

declare global {
  interface VoidGeneratedEnvBindings extends Omit<Env, "DB" | "AI"> {}
}
