// Regression cover for the paid relaunch loop.
//
// A stream cursor and a partial revision are only comparable within one prose
// pass. When those numbers were compared across passes, a new pass — whose
// cursor legitimately restarts near zero — read as a rollback. The device then
// kept replaying the previous outline-stage job pass, and every poll made the
// server redo outline completion and launch another paid prose response.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { mergePendingStoryJob } from "../app/story-storage.ts";
import { createProsePassId } from "../app/api/generation-token.js";
import {
  claimProseLaunch,
  readProseLaunchClaim,
  releaseProseLaunchClaim,
} from "../app/api/prose-launch-claim.js";

function pendingJob(overrides = {}) {
  return {
    version: 1,
    requestId: "request-1",
    jobToken: "token-old",
    startedAt: 1_000,
    updatedAt: 1_000,
    planningDrawingDataUrl: "data:image/jpeg;base64,AAAA",
    artDrawingDataUrl: "data:image/jpeg;base64,BBBB",
    drawingHint: "Loop Car",
    scenario: "doodle-island",
    badGuy: null,
    interests: [],
    readingLevel: "age-6",
    ...overrides,
  };
}

test("a new prose pass is adopted even when its cursor restarts lower", () => {
  const existing = pendingJob({ passId: "pass-a", streamCursor: 1881, partialRevision: 1 });
  const incoming = pendingJob({
    jobToken: "token-new",
    passId: "pass-b",
    streamCursor: 2,
    partialRevision: 0,
    updatedAt: 2_000,
  });

  const merged = mergePendingStoryJob(existing, incoming);
  assert.equal(merged.jobToken, "token-new");
  assert.equal(merged.passId, "pass-b");
  assert.equal(merged.streamCursor, 2);
});

test("rollback inside one pass is still refused", () => {
  const existing = pendingJob({
    passId: "pass-a",
    streamCursor: 1881,
    partialRevision: 2,
    jobToken: "token-ahead",
  });
  const delayedDuplicate = pendingJob({
    jobToken: "token-behind",
    passId: "pass-a",
    streamCursor: 400,
    partialRevision: 1,
    updatedAt: 2_000,
  });

  const merged = mergePendingStoryJob(existing, delayedDuplicate);
  assert.equal(merged.jobToken, "token-ahead");
  assert.equal(merged.streamCursor, 1881);
  assert.equal(merged.partialRevision, 2);
});

test("a pass without an identity never pins the device to a stale job pass", () => {
  // Older responses carry no passId. Treating that as "same pass" would
  // reintroduce the loop, so an unknown pass is always adopted.
  const existing = pendingJob({ streamCursor: 900, partialRevision: 2 });
  const incoming = pendingJob({ jobToken: "token-new", streamCursor: 1, partialRevision: 0 });
  assert.equal(mergePendingStoryJob(existing, incoming).jobToken, "token-new");
});

test("the pass identity is stable per response and leaks no provider id", async () => {
  const responseId = "resp_0eb35920fc242540006a677ddc39c081a08dc259d3b2a60ca8";
  const first = await createProsePassId({ responseId }, "test-key");
  const again = await createProsePassId({ responseId }, "test-key");
  const other = await createProsePassId({ responseId: "resp_different" }, "test-key");

  assert.equal(first, again);
  assert.notEqual(first, other);
  assert.ok(first.length >= 32);
  assert.ok(!first.includes(responseId));
  assert.ok(!first.includes("resp_"));
  // A different deployment secret must not produce the same identity.
  assert.notEqual(first, await createProsePassId({ responseId }, "other-key"));
  assert.equal(await createProsePassId({ responseId: "" }, "test-key"), "");
});

class MemoryClaimDb {
  constructor() {
    this.rows = new Map();
  }

  prepare = (query) => {
    const chain = {
      bind: (...values) => ({
        first: async () => {
          if (!query.includes("SELECT")) return null;
          const [key, now] = values;
          const row = this.rows.get(key);
          return row && row.expiresAt > now
            ? { proseResponseId: row.proseResponseId }
            : null;
        },
        run: async () => {
          if (query.includes("DELETE")) {
            this.rows.delete(values[0]);
            return {};
          }
          const [key, proseResponseId, expiresAt, now] = values;
          const existing = this.rows.get(key);
          // Mirrors the conditional upsert: a live claim always wins.
          if (!existing || existing.expiresAt <= now) {
            this.rows.set(key, { proseResponseId, expiresAt });
          }
          return {};
        },
      }),
    };
    return chain;
  };
}

const outlineId = "resp_outline_aaaaaaaaaaaaaaaa";
const proseId = "resp_prose_bbbbbbbbbbbbbbbb";

test("one outline can only ever claim one prose pass", async () => {
  const database = new MemoryClaimDb();
  assert.equal(await readProseLaunchClaim({ database, outlineResponseId: outlineId }), "");

  const first = await claimProseLaunch({
    database,
    outlineResponseId: outlineId,
    proseResponseId: proseId,
  });
  assert.equal(first.ok, true);
  assert.equal(first.proseResponseId, proseId);

  // A concurrent poll that launched its own response loses and learns which
  // response it must cancel and reuse instead.
  const second = await claimProseLaunch({
    database,
    outlineResponseId: outlineId,
    proseResponseId: "resp_prose_cccccccccccccccc",
  });
  assert.equal(second.ok, false);
  assert.equal(second.proseResponseId, proseId);

  // Every later replay of the same outline reuses the winner.
  assert.equal(await readProseLaunchClaim({ database, outlineResponseId: outlineId }), proseId);
});

test("a cancelled prose pass releases its outline for a corrected launch", async () => {
  const database = new MemoryClaimDb();
  await claimProseLaunch({ database, outlineResponseId: outlineId, proseResponseId: proseId });
  await releaseProseLaunchClaim({ database, outlineResponseId: outlineId });
  assert.equal(await readProseLaunchClaim({ database, outlineResponseId: outlineId }), "");

  const relaunch = await claimProseLaunch({
    database,
    outlineResponseId: outlineId,
    proseResponseId: "resp_prose_dddddddddddddddd",
  });
  assert.equal(relaunch.ok, true);
});

test("the claim rejects malformed identifiers and survives an unavailable database", async () => {
  const database = new MemoryClaimDb();
  assert.equal(await readProseLaunchClaim({ database, outlineResponseId: "../evil" }), "");
  assert.equal(await readProseLaunchClaim({ database, outlineResponseId: 42 }), "");
  assert.equal(await readProseLaunchClaim({ outlineResponseId: outlineId }), "");

  // Without a database the backstop is inert and generation proceeds.
  const claim = await claimProseLaunch({
    outlineResponseId: outlineId,
    proseResponseId: proseId,
  });
  assert.equal(claim.ok, true);
  assert.equal(claim.recorded, false);

  const broken = { prepare() { throw new Error("binding revoked"); } };
  assert.equal(await readProseLaunchClaim({ database: broken, outlineResponseId: outlineId }), "");
  assert.equal(
    (await claimProseLaunch({
      database: broken,
      outlineResponseId: outlineId,
      proseResponseId: proseId,
    })).ok,
    true,
  );
  assert.equal(await releaseProseLaunchClaim({ database: broken, outlineResponseId: outlineId }), false);
});

test("a correction pass still reports the checkpoint its frozen pages need", async () => {
  // The regression: a prose correction has no stream to resume, so it reported
  // no cursor at all. The device then held a partial story with no checkpoint
  // describing it, which is rejected as incomplete and cannot be saved —
  // surfacing to a parent as a browser-storage problem it never was.
  const source = await readFile(
    new URL("../app/api/generate-story-status/story-status.js", import.meta.url),
    "utf8",
  );
  const start = source.indexOf("async function pendingIncrementalProseResponse");
  const body = source.slice(start, source.indexOf("\nasync function ", start + 10));
  assert.match(body, /streamCursor: Number\.isInteger\(job\.streamCursor\) \? job\.streamCursor : 0/);
  assert.match(body, /partialRevision: job\.frozenPages\.length/);
});

test("a saved pending job never holds a partial story without its checkpoint", async () => {
  const storage = await readFile(new URL("../app/story-storage.ts", import.meta.url), "utf8");
  // The invariant the client reset has to respect: no cursor means no partial
  // material of any kind.
  assert.match(
    storage,
    /if \(!hasCursor\) \{\s*return job\.partialStoryId === undefined[\s\S]*?job\.partialPageOneAnchorToken === undefined;/,
  );
  // And an inconsistent record is reported as its own kind of failure.
  assert.match(storage, /export class StoryRecordInvalidError extends Error/);
  assert.match(storage, /return Promise\.reject\(new StoryRecordInvalidError\(\)\)/);
});

function storageNoticeSource(page) {
  const start = page.indexOf("error instanceof StoryRecordInvalidError");
  return start < 0 ? "" : page.slice(start, start + 600);
}

test("the client scopes its rollback guard to a matching pass", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /const samePass = typeof planResult\.passId === "string"/);
  assert.match(page, /checkpointIsCurrent = !responseHasCheckpoint \|\| !samePass/);
  // A new pass must not inherit the previous pass's checkpoint — and the
  // checkpoint must be dropped together with the partial material it
  // describes, or the record becomes unsaveable.
  const reset = /samePass \? \{\} : \{([\s\S]*?)\}\),/.exec(page)?.[1] ?? "";
  for (const field of [
    "streamCursor",
    "partialRevision",
    "partialStoryId",
    "partialStory",
    "provisionalArtToken",
    "partialArtExpiresAt",
    "partialPageOneAnchorToken",
  ]) {
    assert.match(reset, new RegExp(`${field}: undefined`), `pass reset must clear ${field}`);
  }

  // An inconsistent record is a defect, not a device out of room, and must not
  // end a story that is already paid for and still being written.
  assert.match(page, /error instanceof StoryRecordInvalidError/);
  assert.match(storageNoticeSource(page), /could not save a sleep-recovery copy/);

  const storage = await readFile(new URL("../app/story-storage.ts", import.meta.url), "utf8");
  assert.match(storage, /const samePass = existing\.passId !== undefined/);
  assert.match(storage, /const existingHasProgress = samePass/);
});
