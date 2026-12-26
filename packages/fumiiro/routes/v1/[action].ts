import { defineHandler } from "void";
import worker from "../../worker.mjs";
export const POST = defineHandler((c) => worker.fetch(c.req.raw, c.env));
