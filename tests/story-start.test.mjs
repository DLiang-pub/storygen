import assert from "node:assert/strict";
import test from "node:test";
import {
  freshStoryRequest,
  hasValidStoryCreation,
  localPreparationNeedsRestart,
  preparationStatusRequests,
  storyInputFields,
} from "../app/story-start.ts";

const photographedCreation = Object.freeze({
  planningDrawingDataUrl: "data:image/webp;base64,planning-photo",
  artDrawingDataUrl: "data:image/webp;base64,art-photo",
  drawingHint: "  Sam’s red car  ",
});

test("legacy saved jobs replay the exact original drawing fields without a new mode", () => {
  const originalFields = {
    imageDataUrl: photographedCreation.planningDrawingDataUrl,
    artReferenceDataUrl: photographedCreation.artDrawingDataUrl,
    drawingHint: photographedCreation.drawingHint,
  };
  const replayed = storyInputFields(photographedCreation);
  assert.deepEqual(replayed, originalFields);
  assert.equal(JSON.stringify(replayed), JSON.stringify(originalFields));
  assert.equal(Object.hasOwn(replayed, "storyMode"), false);
  assert.equal(replayed.drawingHint, "  Sam’s red car  ", "replay must not renormalize already signed input");
  assert.deepEqual(storyInputFields({ ...photographedCreation, storyMode: "creation" }), {
    storyMode: "creation",
    ...originalFields,
  });
});

test("Sam adventures omit all previous drawing input even when another book left photos in memory", () => {
  const selectedAdventure = Object.freeze({ ...photographedCreation, storyMode: "sam-adventure" });
  assert.deepEqual(storyInputFields(selectedAdventure), { storyMode: "sam-adventure" });
  assert.deepEqual(storyInputFields({ storyMode: "sam-adventure", planningDrawingDataUrl: "", artDrawingDataUrl: "", drawingHint: "" }), { storyMode: "sam-adventure" });
  assert.equal(selectedAdventure.planningDrawingDataUrl, photographedCreation.planningDrawingDataUrl);
  assert.equal(selectedAdventure.artDrawingDataUrl, photographedCreation.artDrawingDataUrl);
  assert.equal(selectedAdventure.drawingHint, photographedCreation.drawingHint);
});

test("creation metadata accepts an explicit Sam adventure and rejects forged or contradictory modes", () => {
  const sam = { storyMode: "sam-adventure", creationType: "NONE", creationName: "", drawingSummary: "", physicalFeatures: [] };
  assert.equal(hasValidStoryCreation(sam), true);
  for (const change of [
    { storyMode: undefined }, { storyMode: "creation" }, { storyMode: "unknown" }, { storyMode: null },
    { creationType: "VEHICLE" }, { creationType: "CHARACTER" }, { creationType: undefined },
    { creationName: "A pretend car" }, { creationName: undefined },
    { drawingSummary: "A drawing that was never uploaded." }, { drawingSummary: undefined },
    { physicalFeatures: ["invented red wheels"] }, { physicalFeatures: undefined },
  ]) assert.equal(hasValidStoryCreation({ ...sam, ...change }), false, JSON.stringify(change));

  const creation = { creationName: "Loop Car", creationType: "VEHICLE", drawingSummary: "A blue loop car.", physicalFeatures: ["blue body", "four wheels", "loop roof"] };
  assert.equal(hasValidStoryCreation(creation), true, "legacy books remain valid without a mode");
  for (const creationType of ["VEHICLE", "CHARACTER", "STRUCTURE", "OTHER"]) {
    assert.equal(hasValidStoryCreation({ ...creation, storyMode: "creation", creationType }), true);
  }
  for (const change of [
    { storyMode: "unknown" }, { storyMode: "sam-adventure" }, { creationType: "NONE" },
    { physicalFeatures: [] }, { physicalFeatures: ["one feature", "two features"] },
    { physicalFeatures: ["blue body", "four wheels", "loop roof", "red nose", "long fin", "tiny horn"] },
    { physicalFeatures: ["blue body", "four wheels", "  "] },
    { physicalFeatures: ["blue body", "four wheels", 3] },
  ]) assert.equal(hasValidStoryCreation({ ...creation, ...change }), false, JSON.stringify(change));
});

test("private preparation restarts only stopped or expired jobs, preserving valid collection", () => {
  const now = 1_800_000_000_000;
  const preparation = { jobId: "prep-saved-book", capability: "a".repeat(64), expiresAt: now + 60_000 };
  assert.equal(localPreparationNeedsRestart(null, now), false);
  assert.equal(localPreparationNeedsRestart({}, now), false, "legacy provider jobs use their existing recovery path");
  for (const status of ["queued", "running", "complete"]) {
    assert.equal(localPreparationNeedsRestart({ localPreparation: { ...preparation, status } }, now), false, status);
    assert.equal(localPreparationNeedsRestart({ localPreparation: { ...preparation, status, expiresAt: undefined } }, now), false, `${status} before an expiry is reported`);
    assert.equal(localPreparationNeedsRestart({ localPreparation: { ...preparation, status, expiresAt: now } }, now), true, `${status} at expiry`);
    assert.equal(localPreparationNeedsRestart({ localPreparation: { ...preparation, status, expiresAt: now - 1 } }, now), true, `${status} after expiry`);
  }
  for (const status of ["failed", "needs-attention", "cancelled"]) {
    assert.equal(localPreparationNeedsRestart({ localPreparation: { ...preparation, status } }, now), true, status);
  }
});


test("starting again keeps the stopped request's choices and strips every previous paid pass", () => {
  const stopped = {
    ...photographedCreation, version: 1, requestId: "stopped-story-request", requestFingerprint: "saved-recipe",
    storyProvider: "astra", startedAt: 1, updatedAt: 2, scenario: "jungle", badGuy: "minecraft-zombie",
    villainResolution: "escape", companionTrait: "over-cautious", interests: [], readingLevel: "age-6", intensity: "ADVENTURE",
    creationId: "the-original-car", continuationMode: "same-world", recentAdventures: [], supportingCharacter: "none",
    jobToken: "old-pass", localPreparation: { jobId: "old-job", capability: "old-secret", status: "needs-attention" },
    partialStory: { title: "Old opening" }, partialRevision: 2, streamCursor: 80, partialPageOneAnchorToken: "old-anchor", passId: "old-pass-id",
  };
  const fresh = freshStoryRequest(stopped, "fresh-story-request", 500);
  assert.equal(fresh.requestId, "fresh-story-request");
  assert.equal(fresh.startedAt, 500); assert.equal(fresh.updatedAt, 500);
  assert.equal(fresh.storyProvider, "astra"); assert.equal(fresh.storyReasoningEffort, "low"); assert.equal(fresh.storyMode, "creation");
  for (const field of ["planningDrawingDataUrl", "artDrawingDataUrl", "drawingHint", "scenario", "badGuy", "intensity", "creationId", "continuationMode"])
    assert.equal(fresh[field], stopped[field], field);
  for (const field of ["jobToken", "localPreparation", "partialStory", "partialRevision", "streamCursor", "partialPageOneAnchorToken", "passId"])
    assert.equal(Object.hasOwn(fresh, field), false, field);
  assert.equal(stopped.jobToken, "old-pass", "does not mutate the previous request");
  const sam = freshStoryRequest({ ...stopped, storyMode: "sam-adventure", planningDrawingDataUrl: "", artDrawingDataUrl: "", drawingHint: "", creationId: "" }, "fresh-sam-request", 600);
  assert.deepEqual(storyInputFields(sam), { storyMode: "sam-adventure" });
  assert.equal(sam.creationId, "");
});


test("a stopped preparation with verified resume support does not offer a new paid story", () => {
  const now = 1_800_000_000_000;
  const localPreparation = { status: "needs-attention", canResume: true, expiresAt: now + 60_000 };
  assert.equal(localPreparationNeedsRestart({ localPreparation }, now), false);
  assert.equal(localPreparationNeedsRestart({ localPreparation: { ...localPreparation, expiresAt: now - 1 } }, now), true);
  assert.equal(localPreparationNeedsRestart({ localPreparation: { ...localPreparation, canResume: false } }, now), true);
});

test("artwork recovery is explicit, one-shot and never inferred from cached eligibility", () => {
  const preparation = { jobId: "saved-job", capability: "a".repeat(64), status: "needs-attention", canResume: false, canRetryArtwork: true, artworkRetryRevision: 2 };
  const automatic = preparationStatusRequests();
  assert.equal(automatic(preparation).action, "status");
  assert.equal(automatic({ ...preparation, canResume: true }).action, "status", "hydration cannot resume even legacy recovery");
  const confirmed = preparationStatusRequests({ retryRevision: 2 });
  assert.deepEqual(confirmed(preparation), { jobId: preparation.jobId, capability: preparation.capability, action: "resume", retryMissingImages: true, retryRevision: 2 });
  assert.deepEqual(confirmed(preparation), { jobId: preparation.jobId, capability: preparation.capability, action: "status" }, "lost responses are followed only by status reads");
  assert.equal(confirmed({ ...preparation, artworkRetryRevision: 3 }).action, "status", "a later failure needs another confirmation");
  assert.equal(preparationStatusRequests({ resumeMedia: true })(preparation).action, "status", "ordinary collection is not artwork consent");
  assert.equal(preparationStatusRequests({ resumeMedia: true })({ ...preparation, canResume: true }).action, "resume");
  assert.equal(localPreparationNeedsRestart({ localPreparation: preparation }), false);
  assert.equal(localPreparationNeedsRestart({ localPreparation: { ...preparation, status: "cancelled" } }), true);
  assert.equal(localPreparationNeedsRestart({ localPreparation: { ...preparation, expiresAt: 1 } }), true);
});
