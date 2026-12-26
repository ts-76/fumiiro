import type { DB } from "./types.ts";
import { drizzle } from "drizzle-orm/d1";
import {
  sqliteTable,
  text,
  integer,
  primaryKey,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

const timestamp = () =>
  text()
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`);
const id = () => integer().primaryKey({ autoIncrement: true });
export const documents = sqliteTable(
  "documents",
  {
    project: text().notNull(),
    id: text().notNull(),
    source: text().notNull(),
    chunks: integer().notNull(),
    indexed_at: timestamp(),
  },
  (t) => [primaryKey({ columns: [t.project, t.id] })],
);
export const library = sqliteTable("library", {
  project: text().primaryKey(),
  ids: text().notNull(),
  synced_at: timestamp(),
});
export const profiles = sqliteTable("profiles", {
  project: text().primaryKey(),
  instructions: text().notNull().default(""),
});
export const revisions = sqliteTable("revisions", {
  id: id(),
  project: text().notNull(),
  origin: text().notNull().default("unknown"),
  chosen: text().notNull(),
  rejected: text().notNull(),
  reason: text().notNull(),
  features: text().notNull(),
  recorded_at: timestamp(),
});
export const models = sqliteTable("models", {
  id: id(),
  project: text().notNull(),
  weights: text().notNull(),
  pairs: integer().notNull(),
  last_revision: integer().notNull(),
  validation: text(),
  trained_at: timestamp(),
  stale: integer().notNull().default(0),
});
export const database = (binding: DB) => drizzle(binding);
