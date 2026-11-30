import assert from "node:assert/strict";
import test from "node:test";
import {
  buildLedgerRow,
  LEDGER_RETENTION_MS,
  recordGenerationOutcome,
} from "../app/api/generation-ledger.js";

class RecordingD1 {
  constructor({ failOn } = {}) {
    this.statements = [];
    this.failOn = failOn ?? null;
  }

  prepare = (query) => {
    const statement = { query, values: [], ran: false };
    this.statements.push(statement);
    const chain = {
      bind: (...values) => {
        statement.values = values;
        return chain;
      },
      first: async () => null,
      run: async () => {
        if (this.failOn && query.includes(this.failOn)) throw new Error("d1 unavailable");
        statement.ran = true;
        return {};
      },
    };
    return chain;
  };
}

const baseEntry = {
  stage: "prose",
  outcome: "rejected",
  attempt: 2,
  codes: ["prose-moral-not-earned", "prose-craft-sentence-rhythm"],
  totalWords: 702,
  stageMs: 41_000,
  totalMs: 96_000,
  scenario: "brick-city",
  badGuy: "brick-snatcher",
};

test("writes one bounded diagnostic row", async () => {
  const database = new RecordingD1();
  const written = await recordGenerationOutcome({
    database,
    entry: baseEntry,
    now: 1_700_000_000_000,
    randomImpl: () => 0.99,
  });

  assert.equal(written, true);
  assert.equal(database.statements.length, 1);
  const [insert] = database.statements;
  assert.match(insert.query, /INSERT INTO storygen_generation_ledger/);
  assert.deepEqual(insert.values, [
    1_700_000_000_000,
    "prose",
    "rejected",
    2,
    "prose-moral-not-earned prose-craft-sentence-rhythm",
    702,
    41_000,
    96_000,
    "brick-city",
    "brick-snatcher",
    1_700_000_000_000 + LEDGER_RETENTION_MS,
  ]);
});

test("never writes story content, free text, or unbounded values", async () => {
  const row = buildLedgerRow({
    ...baseEntry,
    codes: [
      "prose-moral-not-earned",
      // Free text, prose, and anything outside the fixed code vocabulary is
      // dropped rather than written through.
      "Sam lifted the lantern and the dragon lowered its wings.",
      "UPPERCASE-CODE",
      "code with spaces",
      "sql'injection--",
      "x".repeat(200),
      "",
      42,
      null,
      { code: "object" },
      "prose-moral-not-earned",
    ],
    totalWords: Number.POSITIVE_INFINITY,
    stageMs: -5,
    totalMs: 9e15,
    scenario: "a scenario name with spaces",
    badGuy: "brick-snatcher",
  }, 1_000);

  assert.equal(row.codes, "prose-moral-not-earned");
  assert.equal(row.totalWords, 0);
  assert.equal(row.stageMs, 0);
  assert.equal(row.totalMs, 60 * 60 * 1000);
  assert.equal(row.scenario, "");
  assert.equal(row.badGuy, "brick-snatcher");
});

test("caps the number of recorded codes", () => {
  const row = buildLedgerRow({
    ...baseEntry,
    codes: Array.from({ length: 40 }, (_, index) => `prose-page-${index}-outline-beat`),
  }, 1_000);
  assert.equal(row.codes.split(" ").length, 12);
});

test("rejects unknown stages and outcomes rather than recording them", async () => {
  // "art" became a real stage when per-page character scores started landing
  // in the ledger.
  assert.notEqual(buildLedgerRow({ stage: "art", outcome: "accepted" }, 1), null);
  assert.equal(buildLedgerRow({ stage: "narration", outcome: "accepted" }, 1), null);
  assert.equal(buildLedgerRow({ stage: "prose", outcome: "exploded" }, 1), null);
  assert.equal(buildLedgerRow({}, 1), null);

  const database = new RecordingD1();
  assert.equal(
    await recordGenerationOutcome({ database, entry: { stage: "narration", outcome: "accepted" } }),
    false,
  );
  assert.equal(database.statements.length, 0);
});

test("an unavailable or failing ledger never interrupts a story", async () => {
  assert.equal(await recordGenerationOutcome({ entry: baseEntry }), false);
  assert.equal(await recordGenerationOutcome({ database: null, entry: baseEntry }), false);

  const failing = new RecordingD1({ failOn: "INSERT" });
  assert.equal(
    await recordGenerationOutcome({ database: failing, entry: baseEntry }),
    false,
  );

  const brokenDatabase = {
    prepare() {
      throw new Error("binding revoked");
    },
  };
  assert.equal(
    await recordGenerationOutcome({ database: brokenDatabase, entry: baseEntry }),
    false,
  );
});

test("prunes expired rows only occasionally", async () => {
  const pruning = new RecordingD1();
  await recordGenerationOutcome({
    database: pruning,
    entry: baseEntry,
    now: 5_000,
    randomImpl: () => 0.0,
  });
  assert.equal(pruning.statements.length, 2);
  assert.match(pruning.statements[1].query, /DELETE FROM storygen_generation_ledger/);
  assert.deepEqual(pruning.statements[1].values, [5_000]);

  const quiet = new RecordingD1();
  await recordGenerationOutcome({
    database: quiet,
    entry: baseEntry,
    now: 5_000,
    randomImpl: () => 0.5,
  });
  assert.equal(quiet.statements.length, 1);
});
