import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Short-lived counters only. No uploaded pictures, story text, generated
// artwork, raw IP addresses, or other child content is stored here.
export const requestLimits = sqliteTable("storygen_request_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

// One prose pass per outline. A device that keeps replaying an outline-stage
// job pass — because it rejected a newer one, or because it is running an older
// build — must never be able to start an unbounded series of paid prose
// responses. The first launch claims the outline; later attempts reuse it.
export const proseLaunches = sqliteTable("storygen_prose_launches", {
  outlineResponseId: text("outline_response_id").primaryKey(),
  proseResponseId: text("prose_response_id").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

// Legacy short-lived relay rows are retained in the schema solely so existing
// private databases remain migration-compatible. The current OpenAI pipeline
// does not read or write them.
export const legacyStoryStreams = sqliteTable("storygen_claude_streams", {
  id: text("id").primaryKey(),
  claimKey: text("claim_key").notNull().unique(),
  status: text("status").notNull(),
  text: text("text").notNull(),
  error: text("error"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

// Bounded diagnostic counters describing how each generation stage ended, so a
// failed bedtime story can be understood without paying for another production
// run. Codes come from a fixed vocabulary. No story text, prompts, pictures,
// credentials, recovery passes, or provider identifiers are written here.
export const generationLedger = sqliteTable("storygen_generation_ledger", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  recordedAt: integer("recorded_at").notNull(),
  stage: text("stage").notNull(),
  outcome: text("outcome").notNull(),
  attempt: integer("attempt").notNull(),
  codes: text("codes").notNull(),
  totalWords: integer("total_words").notNull(),
  stageMs: integer("stage_ms").notNull(),
  totalMs: integer("total_ms").notNull(),
  scenario: text("scenario").notNull(),
  badGuy: text("bad_guy").notNull(),
  expiresAt: integer("expires_at").notNull(),
});
