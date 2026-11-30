import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  clearStoredPageNarration,
  getPendingStoryResumeDisposition,
  isPendingStoryJobExpired,
  loadStoredPageNarration,
  MAX_STORED_NARRATION_BYTES,
  PENDING_STORY_JOB_TTL_MS,
  saveStoredPageNarration,
  loadStoryFeedback,
  updateStoryFeedback,
  loadStoryLedger,
  recordCompletedStory,
  feedbackHistoryFromStory,
} from "../app/story-storage.ts";

const storageUrl = new URL("../app/story-storage.ts", import.meta.url);

function memoryIndexedDb(records) {
  return {
    open() {
      const openRequest = {};
      queueMicrotask(() => {
        openRequest.result = {
          objectStoreNames: { contains: () => true },
          close() {},
          transaction() {
            const transaction = {};
            const finish = () => queueMicrotask(() => transaction.oncomplete?.());
            transaction.objectStore = () => ({
              get(key) {
                const request = {};
                queueMicrotask(() => {
                  request.result = records.get(key);
                  request.onsuccess?.();
                  finish();
                });
                return request;
              },
              put(value, key) {
                const request = {};
                queueMicrotask(() => {
                  records.set(key, value);
                  request.result = key;
                  request.onsuccess?.();
                  finish();
                });
                return request;
              },
              count(range) {
                const request = {};
                queueMicrotask(() => {
                  request.result = [...records.keys()].filter((key) => key >= range.lower && key <= range.upper).length;
                  request.onsuccess?.();
                  finish();
                });
                return request;
              },
              delete(key) {
                const request = {};
                queueMicrotask(() => {
                  records.delete(key);
                  request.onsuccess?.();
                  finish();
                });
                return request;
              },
            });
            return transaction;
          },
        };
        openRequest.onsuccess?.();
      });
      return openRequest;
    },
  };
}

const feedbackBook = { version: 1, id: "book-feedback", storyMode: "sam-adventure", title: "Sam and the Lost Egg", updatedAt: Date.now(), creationName: "", creationType: "NONE", creationId: "", drawingSummary: "", physicalFeatures: [], worldId: "jungle", worldName: "Jungle Falls", scenario: "jungle", badGuy: null, ledgerSummary: "Sam found an egg and returned it to the nest.", intensity: "ADVENTURE" };

test("feedback survives ledger replacement, can be cleared, and uses separate per-book records", async (t) => {
  const previous = globalThis.indexedDB;
  const records = new Map();
  globalThis.indexedDB = memoryIndexedDb(records);
  t.after(() => { globalThis.indexedDB = previous; });
  const entry = feedbackHistoryFromStory(feedbackBook);
  assert.ok(entry);
  await recordCompletedStory(entry);
  await updateStoryFeedback(entry.id, "hard-to-follow");
  assert.equal(await loadStoryFeedback(entry.id), "hard-to-follow");
  assert.equal((await loadStoryLedger())[0].feedback, "hard-to-follow");
  await recordCompletedStory({ ...entry, feedback: "loved" }); // A stale book/ledger write cannot replace a rating.
  assert.equal((await loadStoryLedger())[0].feedback, "hard-to-follow");
  await updateStoryFeedback(entry.id, null);
  assert.equal(await loadStoryFeedback(entry.id), null);
  assert.equal((await loadStoryLedger())[0].feedback, undefined);
  await assert.rejects(updateStoryFeedback(entry.id, "invalid"));
  assert.equal(feedbackHistoryFromStory({ ...feedbackBook, storyMode: undefined, creationType: undefined }), null);
});

test("an optional feedback read failure preserves usable story history", async (t) => {
  const previous = globalThis.indexedDB;
  const entry = feedbackHistoryFromStory(feedbackBook);
  const records = new Map([["story-ledger:v1", [entry]]]);
  const database = memoryIndexedDb(records);
  let opens = 0;
  globalThis.indexedDB = { open() { if (++opens > 1) throw new Error("Optional rating unavailable"); return database.open(); } };
  t.after(() => { globalThis.indexedDB = previous; });
  assert.deepEqual(await loadStoryLedger(), [entry]);
});

test("defines a versioned pending story job and stale-tab-safe persistence API", async () => {
  const storage = await readFile(storageUrl, "utf8");

  assert.match(storage, /export type PendingStoryJob = \{[\s\S]*?version: 1;/);
  assert.match(storage, /requestId: string;/);
  assert.match(storage, /requestFingerprint: string;/);
  assert.match(storage, /jobToken\?: string;/);
  assert.match(storage, /startedAt: number;/);
  assert.match(storage, /updatedAt: number;/);
  assert.match(storage, /planningDrawingDataUrl: string;/);
  assert.match(storage, /artDrawingDataUrl: string;/);
  assert.match(storage, /drawingHint: string;/);
  assert.match(storage, /scenario: string;/);
  assert.match(storage, /badGuy: string \| null;/);
  assert.match(storage, /interests: string\[\];/);
  assert.match(storage, /readingLevel: "age-6" \| "age-7-9";/);
  assert.match(storage, /intensity\?: StoryIntensity;/);
  assert.match(storage, /recentAdventures\?: StoryLedgerEntry\[\];/);
  assert.match(storage, /continuationMode\?: "fresh" \| "same-vehicle" \| "same-world";/);
  assert.match(storage, /supportingCharacter\?: string;/);
  assert.match(storage, /creationId\?: string;/);
  assert.match(storage, /const PENDING_STORY_KEY = "pending-story";/);
  assert.match(storage, /export async function loadPendingStoryJob\(\)/);
  assert.match(storage, /export function savePendingStoryJob\(job: PendingStoryJob\)/);
  assert.match(storage, /export async function clearPendingStoryJob\(expectedRequestId\?: string\)/);
  assert.match(storage, /expectedRequestId && pending\.requestId !== expectedRequestId/);
});

test("defines the local adventure ledger and reusable-vehicle records", async () => {
  const storage = await readFile(storageUrl, "utf8");

  assert.match(storage, /export type StoryLedgerEntry = \{[\s\S]*?creationType: "VEHICLE" \| "CHARACTER" \| "STRUCTURE" \| "OTHER" \| "NONE";[\s\S]*?physicalFeatures: string\[\];[\s\S]*?worldId: string;[\s\S]*?villainId: string \| null;[\s\S]*?supportingCharacterId: string \| null;[\s\S]*?summary: string;[\s\S]*?safeEndingHook\?: string;[\s\S]*?intensity\?: StoryIntensity;/);
  assert.match(storage, /export type ReusableVehicle = \{[\s\S]*?creationId: string;[\s\S]*?physicalFeatures: string\[\];[\s\S]*?drawingDataUrl: string;/);
  assert.match(storage, /const STORY_LEDGER_KEY = "story-ledger:v1";/);
  assert.match(storage, /const REUSABLE_VEHICLE_KEY = "reusable-vehicle:v1";/);
  assert.match(storage, /export async function loadStoryLedger\(\)/);
  assert.match(storage, /export function recordCompletedStory\(entry: StoryLedgerEntry\)/);
  assert.match(storage, /existing\.filter\(\(item\) => item\.id !== entry\.id\)/);
  assert.match(storage, /export async function loadReusableVehicle\(\)/);
  assert.match(storage, /export function saveReusableVehicle\(vehicle: ReusableVehicle\)/);
});

test("auto-resume policy distinguishes visibility, stale pre-token work, and expired token work", () => {
  const now = 1_800_000_000_000;
  const baseJob = {
    version: 1,
    requestId: "start_resume_policy",
    requestFingerprint: "resume-policy",
    startedAt: now - PENDING_STORY_JOB_TTL_MS + 1,
    updatedAt: now - PENDING_STORY_JOB_TTL_MS + 1,
    planningDrawingDataUrl: "data:image/webp;base64,planning",
    artDrawingDataUrl: "data:image/webp;base64,art",
    drawingHint: "a brick car",
    scenario: "cave",
    badGuy: "echo-mole",
    interests: [],
    readingLevel: "age-6",
  };

  assert.equal(PENDING_STORY_JOB_TTL_MS, 25 * 60 * 1000);
  assert.equal(getPendingStoryResumeDisposition(baseJob, true, now), "auto");
  assert.equal(getPendingStoryResumeDisposition(baseJob, false, now), "wait-until-visible");

  const staleNoToken = {
    ...baseJob,
    startedAt: now - PENDING_STORY_JOB_TTL_MS,
    updatedAt: now - PENDING_STORY_JOB_TTL_MS,
  };
  assert.equal(getPendingStoryResumeDisposition(staleNoToken, true, now), "manual");
  assert.equal(getPendingStoryResumeDisposition(staleNoToken, false, now), "manual");
  assert.equal(isPendingStoryJobExpired(staleNoToken, now), false);

  const expiredTokenJob = { ...staleNoToken, jobToken: "signed-provider-job" };
  assert.equal(getPendingStoryResumeDisposition(expiredTokenJob, true, now), "expired");
  assert.equal(getPendingStoryResumeDisposition(expiredTokenJob, false, now), "expired");
  assert.equal(isPendingStoryJobExpired(expiredTokenJob, now), true);

  const readablePartialJob = {
    ...expiredTokenJob,
    streamCursor: 12,
    partialRevision: 1,
    partialStoryId: "partial_storage_ttl",
    partialStory: {
      title: "The Saved Beginning",
      creationName: "Loop Car",
      drawingSummary: "A blue loop car.",
      visualBible: "Warm watercolor continuity.",
      moral: "Careful ideas can light a path.",
      pages: [{
        title: "Bent Light",
        text: "Sam held the warm little car as it hummed.",
        alt: "Sam and the blue loop car.",
        illustrationPrompt: "Show Sam and the blue loop car.",
        illustrationStatus: "idle",
      }],
    },
    provisionalArtToken: "signed-provisional-art-token",
    partialArtExpiresAt: now + 60_000,
  };
  assert.equal(getPendingStoryResumeDisposition(readablePartialJob, true, now), "manual");
  assert.equal(getPendingStoryResumeDisposition(readablePartialJob, false, now), "manual");
  assert.equal(isPendingStoryJobExpired(readablePartialJob, now), false);
});

test("loading drops an expired token job but preserves readable or pre-token work for manual recovery", async () => {
  const now = Date.now();
  const records = new Map();
  const originalIndexedDb = globalThis.indexedDB;
  globalThis.indexedDB = memoryIndexedDb(records);
  try {
    const staleBase = {
      version: 1,
      requestId: "start_storage_ttl",
      requestFingerprint: "storage-ttl",
      startedAt: now - PENDING_STORY_JOB_TTL_MS,
      updatedAt: now - PENDING_STORY_JOB_TTL_MS,
      planningDrawingDataUrl: "data:image/webp;base64,planning",
      artDrawingDataUrl: "data:image/webp;base64,art",
      drawingHint: "",
      scenario: "cave",
      badGuy: null,
      interests: [],
      readingLevel: "age-6",
    };

    records.set("pending-story", { ...staleBase, jobToken: "expired-provider-job" });
    const { loadPendingStoryJob } = await import("../app/story-storage.ts");
    assert.equal(await loadPendingStoryJob(), null);
    assert.equal(records.has("pending-story"), false);

    records.set("pending-story", staleBase);
    assert.deepEqual(await loadPendingStoryJob(), staleBase);
    assert.deepEqual(records.get("pending-story"), staleBase);

    const readablePartialJob = {
      ...staleBase,
      jobToken: "expired-provider-job-with-readable-pages",
      streamCursor: 8,
      partialRevision: 1,
      partialStoryId: "partial_storage_load",
      partialStory: {
        title: "The Saved Beginning",
        creationName: "Loop Car",
        drawingSummary: "A blue loop car.",
        visualBible: "Warm watercolor continuity.",
        moral: "Careful ideas can light a path.",
        pages: [{
          title: "Bent Light",
          text: "Sam held the warm little car as it hummed.",
          alt: "Sam and the blue loop car.",
          illustrationPrompt: "Show Sam and the blue loop car.",
          illustrationStatus: "idle",
        }],
      },
      provisionalArtToken: "signed-provisional-art-token",
      partialArtExpiresAt: now + 60_000,
    };
    records.set("pending-story", readablePartialJob);
    assert.deepEqual(await loadPendingStoryJob(), readablePartialJob);
    assert.deepEqual(records.get("pending-story"), readablePartialJob);
  } finally {
    if (originalIndexedDb === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = originalIndexedDb;
  }
});

test("the client routes cold-load and lifecycle auto-resume through the visibility-aware policy", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");

  assert.match(
    page,
    /getPendingStoryResumeDisposition\(\s*pending,\s*document\.visibilityState === "visible",\s*\)/,
  );
  assert.match(page, /if \(resumeDisposition === "auto"\) resumePendingStoryRef\.current\(pending\)/);
  assert.match(
    page,
    /if \(pending\) \{[\s\S]*?setDrawingUrl\(pending\.planningDrawingDataUrl\);[\s\S]*?setSurpriseWorld\(pending\.scenario === OPEN_WORLD_SCENARIO\);[\s\S]*?setSelectedScenario\(canonicalStoryWorldId\(pending\.scenario\)\);[\s\S]*?setSelectedIntensity\(pending\.intensity \?\? intensityFromLegacy\(pending\.readingLevel\)\);/,
  );
  assert.match(
    page,
    /const visible = document\.visibilityState === "visible";[\s\S]*?if \(!visible\) \{[\s\S]*?return;[\s\S]*?getPendingStoryResumeDisposition\(pending, true\)/,
  );
  assert.match(
    page,
    /if \(resumeDisposition === "expired"\) \{[\s\S]*?clearPendingStoryJob\(pending\.requestId\)/,
  );
});

test("retains expired current stories while scrubbing short-lived art credentials", async () => {
  const storage = await readFile(storageUrl, "utf8");

  assert.doesNotMatch(
    storage,
    /if \(!story \|\| story\.version !== 1 \|\| story\.expiresAt <= Date\.now\(\) \|\| story\.pages\.length !== 9\)/,
  );
  assert.match(storage, /const scrubbedStory = scrubExpiredArtPass\(story\);/);
  assert.match(storage, /const storedStory = story\.expiresAt <= Date\.now\(\) \? scrubExpiredArtPass\(normalizedStory\) : normalizedStory;/);
  assert.match(storage, /function scrubExpiredArtPass\(story: StoredStory\): StoredStory \{/);
  assert.match(storage, /drawingDataUrl: "",[\s\S]*?artToken: "",[\s\S]*?pageOneAnchorToken: ""/);
  assert.match(
    storage,
    /pages: story\.pages\.map\(\(page\) => page\.image \? \{[\s\S]*?illustrationStatus: "ready" as const,[\s\S]*?\} : \{[\s\S]*?illustrationStatus: "error" as const,[\s\S]*?art pass ended/,
  );
});

test("pending and current writes reject explicitly when IndexedDB is unavailable", async () => {
  const storage = await readFile(storageUrl, "utf8");

  assert.match(storage, /export class StoryStorageUnavailableError extends Error/);
  assert.match(
    storage,
    /export function saveStoredStory\(story: StoredStory\) \{[\s\S]*?Promise\.reject\(new StoryStorageUnavailableError\(\)\)/,
  );
  assert.match(
    storage,
    /export function savePendingStoryJob\(job: PendingStoryJob\) \{[\s\S]*?Promise\.reject\(new StoryStorageUnavailableError/,
  );
  assert.match(
    storage,
    /export async function loadPendingStoryJob\(\) \{[\s\S]*?throw new StoryStorageUnavailableError/,
  );
});

test("stores and retrieves compact per-page MP3 narration without changing the story record", async () => {
  const records = new Map();
  const originalIndexedDb = globalThis.indexedDB;
  globalThis.indexedDB = memoryIndexedDb(records);
  try {
    const audioData = new Uint8Array(512).fill(23).buffer;
    await saveStoredPageNarration({
      storyId: "story-123-abc",
      pageNumber: 4,
      audioData,
      createdAt: 1_800_000_000_000,
    });

    const stored = await loadStoredPageNarration("story-123-abc", 4);
    assert.equal(stored.version, 1);
    assert.equal(stored.storyId, "story-123-abc");
    assert.equal(stored.pageNumber, 4);
    assert.equal(stored.contentType, "audio/mpeg");
    assert.equal(stored.byteLength, audioData.byteLength);
    assert.deepEqual(new Uint8Array(stored.audioData), new Uint8Array(audioData));
    assert.equal(records.has("current"), false);

    assert.equal(await clearStoredPageNarration("story-123-abc", 4), true);
    assert.equal(await loadStoredPageNarration("story-123-abc", 4), null);
  } finally {
    if (originalIndexedDb === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = originalIndexedDb;
  }
});

test("rejects oversized or malformed narration cache entries", async () => {
  const storage = await readFile(storageUrl, "utf8");

  assert.equal(MAX_STORED_NARRATION_BYTES, 4_000_000);
  assert.match(storage, /audioData\.byteLength > MAX_STORED_NARRATION_BYTES/);
  assert.match(storage, /contentType !== "audio\/mpeg"/);
  assert.match(storage, /deleteStoryNarrations\(store, storyId\)/);
  assert.match(
    storage,
    /export async function removeArchivedStory[\s\S]*?deleteStoryNarrations\(store, storyId\)/,
  );
  assert.match(
    storage,
    /export async function clearStoredStory[\s\S]*?deleteStoryNarrations\(store, current\.id\)/,
  );
});

test("narration identities include prose, directions, guide, mood, and voice version", async () => {
  const { narrationCacheKey } = await import("../app/story-storage.ts");
  const page = { title: "The quiet race", text: "Sam eased the car forward.", mood: "curious", narrationDirection: "A small wondering pause." };
  const baseline = await narrationCacheKey(page, "Warm, clear storyteller.");
  assert.equal(await narrationCacheKey({ ...page }, "Warm, clear storyteller."), baseline);
  for (const [field, value] of Object.entries({ title: "The night race", text: "Sam stopped the car.", mood: "relieved", narrationDirection: "Gentle relief." })) {
    assert.notEqual(await narrationCacheKey({ ...page, [field]: value }, "Warm, clear storyteller."), baseline, field);
  }
  assert.notEqual(await narrationCacheKey(page, "A different guide."), baseline);
  assert.notEqual(await narrationCacheKey(page, "Warm, clear storyteller.", "next-voice-version"), baseline);
  const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  try {
    Object.defineProperty(globalThis, "crypto", { configurable: true, value: {} });
    const httpKey = await narrationCacheKey(page, "Warm, clear storyteller.");
    assert.match(httpKey, /^scene-v1-cedar:local-[a-f0-9]{16}$/u);
    assert.equal(await narrationCacheKey(page, "Warm, clear storyteller."), httpKey);
    assert.notEqual(await narrationCacheKey({ ...page, text: "Changed words." }, "Warm, clear storyteller."), httpKey);
  } finally {
    if (originalCrypto) Object.defineProperty(globalThis, "crypto", originalCrypto);
    else delete globalThis.crypto;
  }
});

test("versioned caches cannot replay stale prose and legacy saved audio stays explicitly available", async () => {
  const records = new Map();
  const originalIndexedDb = globalThis.indexedDB;
  globalThis.indexedDB = memoryIndexedDb(records);
  try {
    const audioData = new Uint8Array(512).fill(23).buffer;
    await saveStoredPageNarration({ storyId: "story-cache-test", pageNumber: 1, audioData });
    assert.equal(await loadStoredPageNarration("story-cache-test", 1, "new-key"), null);
    assert.ok(await loadStoredPageNarration("story-cache-test", 1, "new-key", true));
    await saveStoredPageNarration({ storyId: "story-cache-test", pageNumber: 1, audioData, cacheKey: "new-key" });
    assert.ok(await loadStoredPageNarration("story-cache-test", 1, "new-key"));
    assert.equal(await loadStoredPageNarration("story-cache-test", 1, "changed-text-key", true), null);
    assert.ok(await loadStoredPageNarration("story-cache-test", 1, "new-key"), "a cache miss must not delete offline audio");
  } finally {
    if (originalIndexedDb === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = originalIndexedDb;
  }
});

test("narration bookmarks retain exact page and time across a reload and clear at the end", async () => {
  const { loadNarrationPosition, saveNarrationPosition, clearNarrationPosition } = await import("../app/story-storage.ts");
  const records = new Map();
  const originalIndexedDb = globalThis.indexedDB;
  globalThis.indexedDB = memoryIndexedDb(records);
  try {
    const position = { storyId: "story-bookmark", pageNumber: 4, seconds: 17.25, textOffset: 31, cacheKey: "scene-version:words", updatedAt: Date.now() };
    await saveNarrationPosition(position);
    assert.deepEqual(await loadNarrationPosition(position.storyId), position);
    await saveNarrationPosition({ ...position, pageNumber: 10, seconds: -1 });
    assert.deepEqual(await loadNarrationPosition(position.storyId), position, "an invalid bookmark must not erase the last valid position");
    await clearNarrationPosition(position.storyId);
    assert.equal(await loadNarrationPosition(position.storyId), null);
  } finally {
    if (originalIndexedDb === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = originalIndexedDb;
  }
});

test("only an explicit modern signed no-change story skips the vehicle sheet", async () => {
  const { needsVehicleStateSheet, storyDesignMetadata, isAdventureFingerprint } = await import("../app/story-storage.ts");
  assert.equal(needsVehicleStateSheet("VEHICLE", {}), true);
  assert.equal(needsVehicleStateSheet("VEHICLE", { vehicleStatesRequired: false }), true);
  assert.equal(needsVehicleStateSheet("VEHICLE", { scenePlanVersion: 1, vehicleStatesRequired: false }), false);
  assert.equal(needsVehicleStateSheet("VEHICLE", { scenePlanVersion: 1, vehicleStatesRequired: true }), true);
  assert.equal(needsVehicleStateSheet("CHARACTER", {}), false);
  const fingerprint = Object.fromEntries(["storyType", "centralProblem", "setPiece", "resolution", "emotionalArc", "featurePayoff", "villainRole"].map((key) => [key, key]));
  const metadata = { scenePlanVersion: 1, vehicleStatesRequired: false, adventureFingerprint: fingerprint, narrationGuide: "Warm and attentive." };
  assert.deepEqual(storyDesignMetadata(metadata), metadata);
  assert.equal(isAdventureFingerprint({ ...fingerprint, setPiece: "x".repeat(161) }), false);
  assert.deepEqual(storyDesignMetadata({ narrationGuide: "x".repeat(601) }), {});
});

test("private preparation survives the old 25-minute timeout and never auto-restarts uncertainty", () => {
  const now = Date.now();
  const job = { startedAt: now - 60 * 60 * 1000, localPreparation: { jobId: "prep-test", capability: "a".repeat(64), expiresAt: now + 6 * 24 * 60 * 60 * 1000, status: "running" } };
  assert.equal(isPendingStoryJobExpired(job, now), false);
  assert.equal(getPendingStoryResumeDisposition(job, true, now), "auto");
  assert.equal(getPendingStoryResumeDisposition(job, false, now), "wait-until-visible");
  for (const status of ["failed", "needs-attention", "cancelled"]) {
    assert.equal(getPendingStoryResumeDisposition({ ...job, localPreparation: { ...job.localPreparation, status } }, true, now), "manual");
  }
  assert.equal(isPendingStoryJobExpired(job, job.localPreparation.expiresAt), true);
  assert.equal(getPendingStoryResumeDisposition(job, true, job.localPreparation.expiresAt), "expired");
});

test("twenty compact adventures and a preparation capability survive pending-job storage", async () => {
  const { savePendingStoryJob, loadPendingStoryJob } = await import("../app/story-storage.ts");
  const records = new Map();
  const originalIndexedDb = globalThis.indexedDB;
  globalThis.indexedDB = memoryIndexedDb(records);
  try {
    const now = Date.now();
    const entry = { version: 1, id: "story-previous", completedAt: now, creationId: "creation-same", creationName: "Loop Car", creationType: "VEHICLE", drawingSummary: "A blue car.", physicalFeatures: ["blue body", "four wheels", "loop roof"], worldId: "city", worldName: "Lantern City", villainId: null, supportingCharacterId: null, summary: "Sam solved the quiet race.", companionTrait: "over-cautious" };
    const job = { version: 1, requestId: "start_preparation_test", requestFingerprint: "recipe-test", startedAt: now, updatedAt: now, planningDrawingDataUrl: "data:image/webp;base64,planning", artDrawingDataUrl: "data:image/webp;base64,art", drawingHint: "Loop Car", scenario: "auto-world", badGuy: null, interests: [], readingLevel: "age-6", recentAdventures: Array.from({ length: 20 }, (_, i) => ({ ...entry, id: `story-${i}` })), localPreparation: { capability: "a".repeat(64), storyId: "story-preparing", status: "queued" } };
    await savePendingStoryJob(job);
    const restored = await loadPendingStoryJob();
    assert.equal(restored.recentAdventures.length, 20);
    assert.deepEqual(restored.localPreparation, job.localPreparation);
    assert.equal(restored.recentAdventures[0].companionTrait, "over-cautious");
    await assert.rejects(savePendingStoryJob({ ...job, recentAdventures: [...job.recentAdventures, entry] }));
  } finally {
    if (originalIndexedDb === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = originalIndexedDb;
  }
});


test("Sam adventures keep their explicit mode through metadata, pending recovery, and the ledger", async () => {
  const { savePendingStoryJob, loadPendingStoryJob, recordCompletedStory, loadStoryLedger, storyDesignMetadata } = await import("../app/story-storage.ts");
  const records = new Map();
  const originalIndexedDb = globalThis.indexedDB;
  globalThis.indexedDB = memoryIndexedDb(records);
  try {
    const now = Date.now();
    const entry = { version: 1, storyMode: "sam-adventure", id: "story-sam", completedAt: now, creationId: "", creationName: "", creationType: "NONE", drawingSummary: "", physicalFeatures: [], worldId: "jungle", worldName: "Jungle Falls", villainId: null, supportingCharacterId: null, summary: "Sam found the lost bell beside the waterfall." };
    const job = { version: 1, storyProvider: "sol", storyMode: "sam-adventure", requestId: "start_sam_storage", creationId: "", requestFingerprint: "sam-recipe", startedAt: now, updatedAt: now, planningDrawingDataUrl: "", artDrawingDataUrl: "", drawingHint: "", scenario: "jungle", badGuy: null, interests: [], readingLevel: "age-6", recentAdventures: [entry], localPreparation: { capability: "b".repeat(64), storyId: "story-sam-preparing", status: "running" } };
    await savePendingStoryJob(job);
    assert.deepEqual(await loadPendingStoryJob(), job);
    const sol6Job = { ...job, storyProvider: "sol6", storyReasoningEffort: "low", updatedAt: now + 1 };
    await savePendingStoryJob(sol6Job);
    assert.deepEqual(await loadPendingStoryJob(), sol6Job);
    assert.deepEqual(storyDesignMetadata({ storyMode: "sam-adventure", scenePlanVersion: 1 }), { storyMode: "sam-adventure", scenePlanVersion: 1 });
    assert.deepEqual(storyDesignMetadata({}), {}, "legacy records must not gain a new request field");
    assert.deepEqual(storyDesignMetadata({ storyMode: "unexpected" }), {});
    await recordCompletedStory(entry);
    assert.deepEqual(await loadStoryLedger(), [entry]);
    const legacyEntry = { ...entry, id: "story-prior-build", storyMode: undefined, creationId: "old-vehicle-id", creationType: "VEHICLE", creationName: "Loop Car", drawingSummary: "A blue loop car.", physicalFeatures: ["blue body", "four wheels", "loop roof"] };
    await assert.rejects(recordCompletedStory({ ...legacyEntry, creationId: "" }), "creation-ledger IDs remain required");
    await recordCompletedStory(legacyEntry);
    assert.equal((await loadStoryLedger()).length, 2, "legacy and Sam records coexist without migration");
    for (const change of [
      { storyMode: undefined }, { storyMode: "creation" }, { storyMode: "unexpected" },
      { planningDrawingDataUrl: "data:image/webp;base64,AA==" },
      { artDrawingDataUrl: "data:image/webp;base64,AA==" },
      { drawingHint: "a car" }, { continuationMode: "same-vehicle" }, { creationId: "old-vehicle-id" },
    ]) await assert.rejects(savePendingStoryJob({ ...job, ...change }), JSON.stringify(change));
    for (const change of [{ storyMode: undefined }, { storyMode: "creation" }, { creationId: "old-vehicle-id" }, { creationType: "OTHER" }, { creationName: "Car" }, { physicalFeatures: ["blue hood", "red wheels", "tall roof"] }]) {
      await assert.rejects(recordCompletedStory({ ...entry, ...change }), JSON.stringify(change));
    }
    const legacy = { ...job, requestId: "start_legacy_unchanged", planningDrawingDataUrl: "data:image/webp;base64,AA==", artDrawingDataUrl: "data:image/webp;base64,AA==", recentAdventures: [] };
    delete legacy.storyMode;
    await savePendingStoryJob(legacy);
    assert.deepEqual(await loadPendingStoryJob(), legacy);
    assert.equal(Object.hasOwn(await loadPendingStoryJob(), "storyMode"), false);
  } finally {
    if (originalIndexedDb === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = originalIndexedDb;
  }
});

test("Sam adventure checkpoints retain readable pages without a fake creation", async () => {
  const { savePendingStoryJob, loadPendingStoryJob } = await import("../app/story-storage.ts");
  const records = new Map();
  const originalIndexedDb = globalThis.indexedDB;
  globalThis.indexedDB = memoryIndexedDb(records);
  try {
    const now = Date.now();
    const partialStory = { storyMode: "sam-adventure", title: "The Lost Bell", creationType: "NONE", creationName: "", drawingSummary: "", physicalFeatures: [], visualBible: "Sam follows the riverside path in the afternoon.", moral: "", pages: [{ title: "A Little Ring", text: "Sam heard a bell beside the waterfall.", alt: "Sam beside the stream.", illustrationPrompt: "Show Sam alone beside the stream.", illustrationStatus: "idle" }] };
    const job = { version: 1, storyMode: "sam-adventure", requestId: "start_sam_partial", requestFingerprint: "sam-partial", startedAt: now, updatedAt: now, planningDrawingDataUrl: "", artDrawingDataUrl: "", drawingHint: "", scenario: "jungle", badGuy: null, interests: [], readingLevel: "age-6", streamCursor: 2, partialRevision: 1, partialStoryId: "story-sam-partial", partialStory, provisionalArtToken: "signed-art-token", partialArtExpiresAt: now + 60_000 };
    await savePendingStoryJob(job);
    assert.deepEqual((await loadPendingStoryJob()).partialStory, partialStory);
    await assert.rejects(savePendingStoryJob({ ...job, partialStory: { ...partialStory, storyMode: undefined } }));
    await assert.rejects(savePendingStoryJob({ ...job, partialStory: { ...partialStory, creationName: "Pretend car" } }));
    const legacyPartial = { ...partialStory, storyMode: undefined, creationType: "VEHICLE", creationName: "Loop Car", drawingSummary: "A blue car.", physicalFeatures: ["blue hood", "red wheels", "tall roof"] };
    await assert.rejects(savePendingStoryJob({ ...job, partialStory: legacyPartial }), "a checkpoint cannot silently switch modes");
  } finally {
    if (originalIndexedDb === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = originalIndexedDb;
  }
});

test("Sam books save, reopen, and archive without an uploaded drawing", async () => {
  const { saveStoredStory, loadStoredStory, archiveStoredStory, loadArchivedStory } = await import("../app/story-storage.ts");
  const records = new Map();
  const originalIndexedDb = globalThis.indexedDB;
  const originalKeyRange = globalThis.IDBKeyRange;
  globalThis.indexedDB = memoryIndexedDb(records);
  globalThis.IDBKeyRange = { bound: (lower, upper) => ({ lower, upper }) };
  try {
    const now = Date.now();
    const story = { version: 1, id: "story-sam-shelf", creationId: "", storyMode: "sam-adventure", title: "The Lost Bell", creationType: "NONE", creationName: "", drawingSummary: "", physicalFeatures: [], drawingHint: "", drawingDataUrl: "", artToken: "signed-art-token", narrationToken: "signed-narration-token", pageOneAnchorToken: "signed-anchor-token", scenario: "jungle", badGuy: null, interests: [], lastPage: 0, expiresAt: now + 60_000, updatedAt: now, pages: Array.from({ length: 9 }, (_, index) => ({ title: `Page ${index + 1}`, text: "Sam followed the clear path.", alt: "Sam beside the stream.", image: "data:image/webp;base64,AA==", illustrationStatus: "ready" })) };
    story.pages[5].narrationUnavailable = true;
    await saveStoredStory(story);
    assert.deepEqual(await loadStoredStory(), story);
    for (const change of [{ storyMode: undefined }, { storyMode: "creation" }, { creationId: "old-vehicle-id" }, { creationType: "VEHICLE" }, { creationName: "Fake car" }, { drawingDataUrl: "data:image/webp;base64,AA==" }]) {
      await assert.rejects(saveStoredStory({ ...story, ...change }), JSON.stringify(change));
    }
    const summary = await archiveStoredStory(story);
    assert.equal(summary.storyMode, "sam-adventure");
    assert.equal(summary.creationName, "");
    assert.equal(summary.pictureCount, 9);
    const reopened = await loadArchivedStory(story.id);
    assert.equal(reopened.storyMode, "sam-adventure");
    assert.equal(reopened.creationType, "NONE");
    assert.equal(reopened.creationId, "");
    assert.equal(reopened.drawingDataUrl, "");
    assert.equal(reopened.pages.length, 9);
    assert.equal(reopened.pages[5].narrationUnavailable, true, "device voice fallback survives shelving and reopening");
    assert.equal(reopened.narrationToken, story.narrationToken);
    assert.equal(reopened.artToken, "", "completed art still expires normally");
    assert.equal(await loadStoredStory(), null);
  } finally {
    if (originalIndexedDb === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = originalIndexedDb;
    if (originalKeyRange === undefined) delete globalThis.IDBKeyRange;
    else globalThis.IDBKeyRange = originalKeyRange;
  }
});


test("unfinished Sam books keep recoverable artwork credentials on the shelf without a drawing", async () => {
  const { archiveStoredStory, saveArchivedStory, loadArchivedStory } = await import("../app/story-storage.ts");
  const records = new Map();
  const originalIndexedDb = globalThis.indexedDB;
  const originalKeyRange = globalThis.IDBKeyRange;
  globalThis.indexedDB = memoryIndexedDb(records);
  globalThis.IDBKeyRange = { bound: (lower, upper) => ({ lower, upper }) };
  try {
    const now = Date.now();
    const story = { version: 1, id: "story-sam-art-recovery", storyMode: "sam-adventure", title: "The Lost Bell", creationId: "", creationType: "NONE", creationName: "", drawingSummary: "", physicalFeatures: [], drawingHint: "", drawingDataUrl: "", artToken: "signed-sam-art-token", narrationToken: "signed-sam-narration-token", pageOneAnchorToken: "signed-sam-anchor-token", scenario: "jungle", badGuy: null, interests: [], lastPage: 0, expiresAt: now + 60_000, updatedAt: now, pages: Array.from({ length: 9 }, (_, index) => ({ title: `Page ${index + 1}`, text: "Sam followed the clear path.", alt: "Sam beside the stream.", ...(index === 0 ? { image: "data:image/webp;base64,AA==", illustrationStatus: "ready" } : { illustrationPrompt: "Sam explores the path.", illustrationStatus: "idle" }) })) };
    await archiveStoredStory(story);
    const reopened = await loadArchivedStory(story.id);
    assert.equal(reopened.artToken, story.artToken);
    assert.equal(reopened.pageOneAnchorToken, story.pageOneAnchorToken);
    assert.equal(reopened.storyMode, "sam-adventure");
    assert.equal(reopened.drawingDataUrl, "");
    assert.equal(reopened.creationId, "");
    assert.equal(reopened.pages[1].illustrationStatus, "idle");
    const updated = { ...reopened, pages: reopened.pages.map((page, index) => index === 1 ? { ...page, image: "data:image/webp;base64,AQ==", illustrationStatus: "ready" } : page) };
    await saveArchivedStory(updated);
    assert.equal((await loadArchivedStory(story.id)).pages[1].image, updated.pages[1].image);
    await saveArchivedStory({ ...updated, expiresAt: now - 1000 });
    const expired = await loadArchivedStory(story.id);
    assert.equal(expired.storyMode, "sam-adventure");
    assert.equal(expired.artToken, "");
    assert.equal(expired.pageOneAnchorToken, "");
    assert.equal(expired.narrationToken, story.narrationToken);
    assert.equal(expired.pages[1].image, updated.pages[1].image);
    assert.equal(expired.pages[2].illustrationStatus, "error");
    assert.equal(expired.pages.length, 9);
  } finally {
    if (originalIndexedDb === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = originalIndexedDb;
    if (originalKeyRange === undefined) delete globalThis.IDBKeyRange;
    else globalThis.IDBKeyRange = originalKeyRange;
  }
});

test("twenty books reopen intact; a full shelf rejects only new books and preserves current progress", async (t) => {
  const { archiveStoredStory, loadArchivedStory, loadStoredStory, saveStoredStory, removeArchivedStory, MAX_ARCHIVED_STORIES } = await import("../app/story-storage.ts");
  const records = new Map();
  const priorDb = globalThis.indexedDB, priorRange = globalThis.IDBKeyRange;
  globalThis.indexedDB = memoryIndexedDb(records);
  globalThis.IDBKeyRange = { bound: (lower, upper) => ({ lower, upper }) };
  t.after(() => { globalThis.indexedDB = priorDb; globalThis.IDBKeyRange = priorRange; });
  const now = Date.now();
  const book = (number) => ({ ...feedbackBook, id: `book-${number}`, title: `Adventure ${number}`, interests: [], lastPage: 0, updatedAt: now + number,
    expiresAt: now + 60_000, drawingHint: "", drawingDataUrl: "", artToken: "", narrationToken: "saved-speech", pageOneAnchorToken: "",
    pages: Array.from({ length: 9 }, (_, index) => ({ title: `Page ${index + 1}`, text: "Sam found the egg.", alt: "Sam at the nest.", image: "data:image/webp;base64,AA==", illustrationStatus: "ready" })) });
  assert.equal(MAX_ARCHIVED_STORIES, 20);
  for (let number = 1; number <= 20; number += 1) await archiveStoredStory(book(number));
  // Reopen through the persistence API, not from an in-memory shelf list.
  for (let number = 1; number <= 20; number += 1) {
    const saved = await loadArchivedStory(`book-${number}`);
    assert.equal(saved.title, `Adventure ${number}`);
    assert.equal(saved.pages.length, 9);
    assert.equal(saved.narrationToken, "saved-speech");
  }
  await saveStoredStory(book(21));
  const audio = new Uint8Array(128).fill(7).buffer;
  await saveStoredPageNarration({ storyId: "book-21", pageNumber: 1, cacheKey: "test-cache", audioData: audio, contentType: "audio/mpeg", createdAt: now });
  await assert.rejects(archiveStoredStory(book(21)), /already has 20 stories/);
  assert.equal((await loadStoredStory()).id, "book-21");
  assert.equal((await loadStoredPageNarration("book-21", 1, "test-cache")).byteLength, 128);
  await archiveStoredStory({ ...book(20), lastPage: 8 });
  assert.equal((await loadArchivedStory("book-20")).lastPage, 8, "existing book updates at capacity");
  assert.equal(await removeArchivedStory("book-1"), true);
  await archiveStoredStory(book(21));
  assert.equal(await loadArchivedStory("book-1"), null);
  assert.equal((await loadArchivedStory("book-21")).id, "book-21");
  assert.equal(await loadStoredStory(), null);
});

function transactionalBookDb(records, failWrite = () => false) {
  return { open() {
    const opening = {};
    queueMicrotask(() => {
      opening.result = { objectStoreNames: { contains: () => true }, close() {}, transaction() {
        const working = new Map(structuredClone([...records]));
        let pending = 0, closed = false;
        const transaction = { abort() { if (closed) return; closed = true; transaction.onabort?.(); } };
        const operation = (action) => {
          pending++; const request = {};
          queueMicrotask(() => {
            if (closed) return;
            try { request.result = action(); request.onsuccess?.(); }
            catch (error) { request.error = transaction.error = error; request.onerror?.(); transaction.onerror?.(); transaction.abort(); }
            pending--;
            if (!pending && !closed) { closed = true; records.clear(); for (const [key, value] of working) records.set(key, value); transaction.oncomplete?.(); }
          });
          return request;
        };
        const entries = (range) => [...working].filter(([key]) => !range || (key >= range.lower && key <= range.upper));
        transaction.objectStore = () => ({ get: (key) => operation(() => working.get(key)),
          put: (value, key) => operation(() => { if (failWrite(key)) throw new Error("Simulated full phone storage"); working.set(key, value); return key; }),
          delete: (key) => operation(() => working.delete(key)), count: (range) => operation(() => entries(range).length),
          getAll: (range) => operation(() => entries(range).map(([, value]) => value)), getAllKeys: (range) => operation(() => entries(range).map(([key]) => key)) });
        return transaction;
      } };
      opening.onsuccess?.();
    });
    return opening;
  } };
}

test("Mac round-trip restores pictures, cached voice, lineage and favorites without tokens or disturbing Tonight", async (t) => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const os = await import("node:os"), path = await import("node:path"), ts = await import("typescript");
  const { BookLibrary } = await import("../scripts/local/book-library.mjs");
  const { bookFixture, audioBytes } = await import("./helpers/book-fixture.mjs");
  const storage = await import("../app/story-storage.ts");
  const filename = new URL("../app/book-library.ts", import.meta.url);
  const source = (await readFile(filename, "utf8"))
    .replace('"./story-storage"', JSON.stringify(new URL("../app/story-storage.ts", import.meta.url).href))
    .replace('"./story-book-format.js"', JSON.stringify(new URL("../app/story-book-format.js", import.meta.url).href));
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const client = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
  const root = await mkdtemp(path.join(os.tmpdir(), "storygen-book-roundtrip-"));
  const library = new BookLibrary({ root }); await library.initialize();
  const previous = { indexedDB: globalThis.indexedDB, IDBKeyRange: globalThis.IDBKeyRange, fetch: globalThis.fetch };
  const records = new Map(); globalThis.indexedDB = transactionalBookDb(records);
  globalThis.IDBKeyRange = { bound: (lower, upper) => ({ lower, upper }) };
  const calls = [];
  let failPreferenceSync = true;
  let failRead = false;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/local-books", "restoring never calls a paid API");
    const body = JSON.parse(options.body); calls.push(body.action);
    if (body.action === "read" && failRead) throw new Error("Mac disconnected");
    if (body.action === "preferences" && failPreferenceSync) throw new Error("Connection lost after successful commit");
    try { return Response.json(await library.action(body)); } catch (error) { return Response.json({ error: error.message }, { status: error.status ?? 500 }); }
  };
  t.after(async () => { Object.assign(globalThis, previous); await rm(root, { recursive: true, force: true }); });
  const story = bookFixture("roundtrip-book", Date.now() - 1000);
  await storage.archiveStoredStory(story);
  await storage.updateStoryFavorite(story.id, true); await updateStoryFeedback(story.id, "loved");
  const cacheKey = await storage.narrationCacheKey(story.pages[0], story.narrationGuide);
  await saveStoredPageNarration({ storyId: story.id, pageNumber: 1, audioData: Uint8Array.from(audioBytes).buffer, cacheKey, createdAt: Date.now() });
  const result = await client.backUpBook(story.id);
  assert.equal(result.narrationCount, 1);
  assert.equal(result.preferencesPending, true, "a committed backup stays successful if the optional preference refresh disconnects");
  const beforeReuse = calls.length;
  assert.equal((await client.backUpBook(story.id)).preferencesPending, true);
  assert.deepEqual(calls.slice(beforeReuse), ["read", "preferences"], "an existing Mac copy needs no repeated media uploads, even if preference sync fails");
  failRead = true;
  const beforeDisconnect = calls.length;
  await assert.rejects(client.backUpBook(story.id), /Mac disconnected/);
  assert.deepEqual(calls.slice(beforeDisconnect), ["read"], "a disconnect cannot start a replacement upload");
  failRead = false;
  failPreferenceSync = false;
  assert.equal((await client.listMacBooks()).books.length, 1);
  assert.equal(client.filterShelf([{ id: story.id, title: story.title }, { id: "other", title: "Another Book" }], "  BOAT ", true, new Set([story.id])).length, 1);
  assert.equal(client.filterShelf([{ id: story.id, title: story.title }], "", true, new Set()).length, 0);
  await storage.removeArchivedStory(story.id);
  const current = bookFixture("tonights-unfinished-book"); await storage.saveStoredStory(current);
  records.set("pending-story", { requestId: "untouched-request" });
  await client.restoreMacBook(story.id);
  const restored = await storage.loadArchivedStory(story.id);
  assert.deepEqual(restored.pages.map((page) => page.image), story.pages.map((page) => page.image));
  assert.deepEqual(restored.returnAdventure, story.returnAdventure);
  assert.equal(restored.artToken, ""); assert.equal(restored.narrationToken, "");
  const clip = await loadStoredPageNarration(story.id, 1, await storage.narrationCacheKey(restored.pages[0], restored.narrationGuide));
  assert.deepEqual(Buffer.from(clip.audioData), audioBytes);
  assert.equal((await storage.loadStoredStory()).id, current.id); assert.equal(records.get("pending-story").requestId, "untouched-request");
  assert.equal((await storage.loadBookPreferences(story.id)).favorite.value, true); assert.equal(await loadStoryFeedback(story.id), "loved");
  assert.equal((await loadStoryLedger()).some((entry) => entry.id === story.id), true);
  await storage.updateStoryFavorite(story.id, false); await updateStoryFeedback(story.id, null);
  await client.restoreMacBook(story.id);
  assert.equal((await storage.loadBookPreferences(story.id)).favorite.value, false, "newer local un-favorite wins");
  assert.equal(await loadStoryFeedback(story.id), null, "newer local cleared rating wins");
  assert.equal(calls.filter((action) => action === "commit").length, 1);
});

test("full-shelf and mid-transaction restore failures preserve all existing phone records", async (t) => {
  const storage = await import("../app/story-storage.ts");
  const { bookFixture } = await import("./helpers/book-fixture.mjs");
  const previous = { indexedDB: globalThis.indexedDB, IDBKeyRange: globalThis.IDBKeyRange };
  const records = new Map(); let failOn = "";
  globalThis.indexedDB = transactionalBookDb(records, (key) => key === failOn);
  globalThis.IDBKeyRange = { bound: (lower, upper) => ({ lower, upper }) };
  t.after(() => Object.assign(globalThis, previous));
  const preferences = { feedback: { choice: null, updatedAt: 1 }, favorite: { value: false, updatedAt: 1 } };
  for (let index = 0; index < 20; index++) await storage.restoreBookToShelf(bookFixture(`book-${index}`), [], preferences);
  records.set("current", bookFixture("current-story")); records.set("pending-story", { requestId: "pending-unchanged" });
  const before = structuredClone([...records]);
  await assert.rejects(storage.restoreBookToShelf(bookFixture("twenty-first"), [], preferences), /already has 20/);
  assert.deepEqual([...records], before);
  await storage.restoreBookToShelf(bookFixture("book-19"), [], preferences);
  await storage.removeArchivedStory("book-0");
  const afterRemoval = structuredClone([...records]);
  failOn = "story-feedback:twenty-first";
  await assert.rejects(storage.restoreBookToShelf(bookFixture("twenty-first"), [], preferences), /full phone storage/);
  assert.deepEqual([...records], afterRemoval, "archive, audio, preferences and ledger commit together or not at all");
});

test("original story design, return setting, fingerprints and new feedback survive phone shelving and recovery", async () => {
  const { storyDesignFixture } = await import("./helpers/story-design-fixture.mjs");
  const { bookFixture } = await import("./helpers/book-fixture.mjs");
  const storage = await import("../app/story-storage.ts");
  const records = new Map();
  const originalIndexedDb = globalThis.indexedDB;
  const originalKeyRange = globalThis.IDBKeyRange;
  globalThis.indexedDB = memoryIndexedDb(records);
  globalThis.IDBKeyRange = { bound: (lower, upper) => ({ lower, upper }) };
  try {
    const storyDesign = storyDesignFixture();
    const adventureFingerprint = { storyType: "playful contest", centralProblem: "a lumpy skipping stone", setPiece: "a surprising splash", resolution: "invent a new game", emotionalArc: "disappointed to delighted", featurePayoff: "", villainRole: "none" };
    const story = { ...bookFixture("original-story-phone"), storyDesign, adventureFingerprint,
      scenario: "original-world", worldId: "original-world", worldName: storyDesign.setting.name,
      returnAdventure: { id: "first-splash", title: "The First Splash", worldId: "original-world", summary: "Sam met Miri beside the sunny pebble shore.", setting: storyDesign.setting } };
    await storage.saveStoredStory(story);
    assert.deepEqual((await storage.loadStoredStory()).storyDesign, storyDesign);
    await storage.archiveStoredStory(story);
    const reopened = await storage.loadArchivedStory(story.id);
    assert.deepEqual(reopened.storyDesign, storyDesign);
    assert.deepEqual(reopened.returnAdventure, story.returnAdventure);
    const entry = storage.feedbackHistoryFromStory(reopened);
    assert.deepEqual(entry.setting, storyDesign.setting);
    assert.deepEqual(entry.adventureFingerprint, adventureFingerprint);
    await storage.recordCompletedStory(entry);
    for (const choice of ["too-slow", "too-similar"]) {
      await storage.updateStoryFeedback(story.id, choice);
      assert.equal(await storage.loadStoryFeedback(story.id), choice);
      assert.equal((await storage.loadStoryLedger())[0].feedback, choice);
    }
    const now = Date.now();
    const pending = { version: 1, storyProvider: "astra", storyReasoningEffort: "low", storyMode: "sam-adventure",
      requestId: "start_original_return", requestFingerprint: "original-return", startedAt: now, updatedAt: now,
      planningDrawingDataUrl: "", artDrawingDataUrl: "", drawingHint: "", scenario: "original-world", badGuy: null,
      interests: [], readingLevel: "age-6", recentAdventures: [entry], returnAdventure: story.returnAdventure,
      localPreparation: { capability: "b".repeat(64), storyId: "returning-original-book", status: "queued" } };
    await storage.savePendingStoryJob(pending);
    const restored = await storage.loadPendingStoryJob();
    assert.deepEqual(restored.returnAdventure.setting, storyDesign.setting);
    assert.deepEqual(restored.recentAdventures[0].setting, storyDesign.setting);
    assert.equal(storage.hasValidStoryDesignMetadata({ ...story, storyDesign: undefined }), false);
    assert.equal(storage.hasValidStoryDesignMetadata({ ...story, worldId: "city" }), false);
    const familiar = { ...story, worldId: "city", storyDesign: { ...storyDesign, setting: { ...storyDesign.setting, kind: "familiar" } } };
    assert.equal(storage.hasValidStoryDesignMetadata(familiar), true);
    assert.equal(storage.hasValidStoryDesignMetadata({ ...familiar, worldName: "A different place" }), false);
    await assert.rejects(storage.saveStoredStory({ ...story, id: "invalid-original", storyDesign: undefined }));
    await assert.rejects(storage.recordCompletedStory({ ...entry, id: "invalid-original-history", setting: undefined }));
  } finally {
    if (originalIndexedDb === undefined) delete globalThis.indexedDB; else globalThis.indexedDB = originalIndexedDb;
    if (originalKeyRange === undefined) delete globalThis.IDBKeyRange; else globalThis.IDBKeyRange = originalKeyRange;
  }
});

test("phone story history reconstructs and preserves compact cast names without changing old books", async (t) => {
  const { storyDesignFixture } = await import("./helpers/story-design-fixture.mjs");
  const previous = globalThis.indexedDB;
  const records = new Map(); globalThis.indexedDB = memoryIndexedDb(records);
  t.after(() => { globalThis.indexedDB = previous; });
  const design = storyDesignFixture(); design.cast[0].name = "Pippa";
  const book = { ...feedbackBook, worldId: "original-world", worldName: design.setting.name, storyDesign: design };
  const unchangedBook = structuredClone(book);
  const entry = feedbackHistoryFromStory(book);
  assert.deepEqual(entry.castNames, ["Pippa"]);
  await recordCompletedStory(entry);
  assert.deepEqual((await loadStoryLedger())[0].castNames, ["Pippa"]);
  const oldEntry = { ...entry }; delete oldEntry.castNames;
  await recordCompletedStory(oldEntry);
  assert.deepEqual((await loadStoryLedger())[0].castNames, ["Pippa"], "An older ledger write cannot erase known identity memory.");
  for (const castNames of [["one", "two", "three"], ["x".repeat(71)], ["Pippa", "pippa"]]) {
    await assert.rejects(recordCompletedStory({ ...entry, castNames }), /incomplete/);
  }
  assert.deepEqual(book, unchangedBook);
  assert.equal(feedbackHistoryFromStory(feedbackBook).castNames, undefined);
});
