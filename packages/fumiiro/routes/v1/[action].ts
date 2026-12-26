import { defineHandler } from "void";
import worker from "../../src/worker/index.ts";
export const POST = defineHandler((c) => worker.fetch(c.req.raw, c.env));
