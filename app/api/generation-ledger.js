// A bounded, local-only record of how each story-generation stage ended.
//
// Every generation path in StoryGen2 runs with `store: false` and returns
// sanitized errors, which is correct for a child's private stories but leaves
// no evidence behind when a bedtime story fails. Diagnosing a rejection then
// costs another paid production run. This ledger closes that gap with the
// smallest possible record: which stage ended how, on which attempt, with which
// validation codes, and how long it took.
//
// It never stores story text, titles, outlines, prompts, uploaded pictures,
// generated artwork, API credentials, recovery passes, client fingerprints, or
// provider response identifiers. Validation codes are drawn from a fixed
// vocabulary of literals in the source and are filtered against a strict
// pattern before they are written.

const MAX_LEDGER_CODES = 12;
const MAX_LEDGER_CODE_LENGTH = 64;
const LEDGER_CODE_PATTERN = /^[a-z0-9-]+$/u;
export const LEDGER_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const LEDGER_PRUNE_PROBABILITY = 0.05;

const LEDGER_STAGES = new Set(["outline", "prose", "retell", "art"]);
const LEDGER_OUTCOMES = new Set([
  "accepted",
  "accepted-with-advisories",
  "retried",
  "rejected",
]);

export function sanitizeLedgerCodes(codes) {
  if (!Array.isArray(codes)) return [];
  const unique = [];
  for (const code of codes) {
    if (typeof code !== "string") continue;
    const trimmed = code.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_LEDGER_CODE_LENGTH) continue;
    if (!LEDGER_CODE_PATTERN.test(trimmed)) continue;
    if (unique.includes(trimmed)) continue;
    unique.push(trimmed);
    if (unique.length >= MAX_LEDGER_CODES) break;
  }
  return unique;
}

function boundedCount(value, max) {
  return Number.isFinite(value) && value >= 0 ? Math.min(Math.round(value), max) : 0;
}

// Scenario and villain ids are fixed, non-identifying configuration values.
// Anything unrecognized is dropped rather than written through.
function boundedIdentifier(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 40 && LEDGER_CODE_PATTERN.test(trimmed)
    ? trimmed
    : "";
}

export function buildLedgerRow(entry, now) {
  if (!LEDGER_STAGES.has(entry?.stage) || !LEDGER_OUTCOMES.has(entry?.outcome)) return null;
  return {
    recordedAt: now,
    stage: entry.stage,
    outcome: entry.outcome,
    attempt: boundedCount(entry.attempt, 9),
    codes: sanitizeLedgerCodes(entry.codes).join(" "),
    totalWords: boundedCount(entry.totalWords, 100_000),
    stageMs: boundedCount(entry.stageMs, 30 * 60 * 1000),
    totalMs: boundedCount(entry.totalMs, 60 * 60 * 1000),
    scenario: boundedIdentifier(entry.scenario),
    badGuy: boundedIdentifier(entry.badGuy),
    expiresAt: now + LEDGER_RETENTION_MS,
  };
}

/**
 * Records one stage outcome. This is diagnostic bookkeeping on the bedtime
 * path, so it never throws and never blocks a story: any failure is swallowed
 * after a single console warning.
 */
export async function recordGenerationOutcome({
  database,
  entry,
  now = Date.now(),
  randomImpl = Math.random,
}) {
  if (!database) return false;
  const row = buildLedgerRow(entry, now);
  if (!row) return false;

  try {
    await database
      .prepare(
        `INSERT INTO storygen_generation_ledger
          (recorded_at, stage, outcome, attempt, codes, total_words, stage_ms, total_ms, scenario, bad_guy, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        row.recordedAt,
        row.stage,
        row.outcome,
        row.attempt,
        row.codes,
        row.totalWords,
        row.stageMs,
        row.totalMs,
        row.scenario,
        row.badGuy,
        row.expiresAt,
      )
      .run();

    // Retention is enforced opportunistically so the common path stays a single
    // insert on a Worker request that a child is waiting on.
    if (randomImpl() < LEDGER_PRUNE_PROBABILITY) {
      await database
        .prepare("DELETE FROM storygen_generation_ledger WHERE expires_at <= ?")
        .bind(now)
        .run();
    }
    return true;
  } catch (error) {
    console.warn(
      "StoryGen generation ledger write failed",
      error instanceof Error ? error.message : error,
    );
    return false;
  }
}
