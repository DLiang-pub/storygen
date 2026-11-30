import { samOutfit } from "../sam-wardrobe.js";
import { parseStoryPreferences } from "../story-preferences.js";
import { normalizeScene, sceneStoryMetadata } from "../story-scene-plan.js";
import { customVillainSnapshotMatchesId } from "./custom-villain-snapshot.js";
import { ORIGINAL_WORLD_ID, normalizeStoryDesign } from "../story-design.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
export const STORY_PIPELINE_LIFETIME_MS = 25 * 60 * 1000;
export const STORY_JOB_LIFETIME_MS = STORY_PIPELINE_LIFETIME_MS;
export const ART_TOKEN_LIFETIME_MS = 2 * 60 * 60 * 1000;
// Narration outlives art on purpose. The two-hour art pass is a spending guard
// for expensive image generation, and narration inherited it by accident — so a
// story made in the afternoon had no AI voice by bedtime, silently. Reading a
// saved story aloud is cheap and should work for as long as the shelf keeps it.
export const NARRATION_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
export const STORY_REVIEW_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_FROZEN_EARLY_PAGES = 2;
// Must cover MAX_PROSE_STREAM_TEXT_LENGTH in prose-stream.js: a stream the
// resume path accepts has to fit back into the job token it mints.
const MAX_STREAM_TEXT_LENGTH = 48_000;
const DEFAULT_VEHICLE_DAMAGE_FIRST_PAGE = 5;
const DEFAULT_VEHICLE_UPGRADE_FIRST_PAGE = 8;
const MAX_VEHICLE_STATE_ACTION_LENGTH = 520;

export function refreshedStoryJobExpiry(pipelineStartedAt, now = Date.now()) {
  const startedAt = Number.isFinite(pipelineStartedAt) ? pipelineStartedAt : now;
  return startedAt + STORY_PIPELINE_LIFETIME_MS;
}

export async function createArtToken({
  story,
  drawingHint,
  drawingDataUrl,
  scenario,
  badGuy,
  expiresAt,
  continuityId,
  customVillainSnapshot = null,
}, secret) {
  return createArtTokenFromDrawingDigest({
    story,
    drawingHint,
    drawingDigest: await createDrawingDigest(story.storyMode === "sam-adventure" ? "" : drawingDataUrl),
    scenario: story.worldId ?? scenario,
    badGuy,
    expiresAt,
    continuityId,
    customVillainSnapshot,
  }, secret);
}

export async function createArtTokenFromDrawingDigest({
  story,
  drawingHint,
  drawingDigest,
  scenario,
  badGuy,
  expiresAt = Date.now() + ART_TOKEN_LIFETIME_MS,
  continuityId = null,
  customVillainSnapshot = null,
}, secret) {
  return createSignedArtToken({
    story,
    drawingHint,
    drawingDigest,
    scenario,
    badGuy,
    expiresAt,
    continuityId,
    kind: "final",
    customVillainSnapshot,
  }, secret);
}

export async function createProvisionalArtTokenFromDrawingDigest({
  story,
  drawingHint,
  drawingDigest,
  scenario,
  badGuy,
  continuityId,
  expiresAt = Date.now() + ART_TOKEN_LIFETIME_MS,
  customVillainSnapshot = null,
}, secret) {
  if (!Array.isArray(story?.pages)
    || story.pages.length < 1
    || story.pages.length > MAX_FROZEN_EARLY_PAGES
    || !isContinuityId(continuityId)) {
    throw new Error("A provisional art pass needs one or two frozen pages and a continuity id.");
  }
  return createSignedArtToken({
    story,
    drawingHint,
    drawingDigest,
    scenario,
    badGuy,
    expiresAt,
    continuityId,
    kind: "provisional",
    customVillainSnapshot,
  }, secret);
}

export async function createNarrationTokenFromDrawingDigest({
  story,
  drawingHint,
  drawingDigest,
  scenario,
  badGuy,
  continuityId,
  expiresAt = Date.now() + NARRATION_TOKEN_LIFETIME_MS,
  customVillainSnapshot = null,
}, secret) {
  return createSignedArtToken({
    story,
    drawingHint,
    drawingDigest,
    scenario,
    badGuy,
    expiresAt,
    continuityId,
    kind: "narration",
    customVillainSnapshot,
  }, secret);
}

async function createSignedArtToken({
  story,
  drawingHint,
  drawingDigest,
  scenario,
  badGuy,
  expiresAt,
  continuityId,
  kind,
  customVillainSnapshot,
}, secret) {
  const hasContinuity = isContinuityId(continuityId);
  const boundedVillain = badGuy === null
    ? null
    : customVillainSnapshotMatchesId(customVillainSnapshot, badGuy);
  if (typeof badGuy === "string" && badGuy.startsWith("custom-") && !boundedVillain) {
    throw new Error("A custom villain art pass needs its server-resolved snapshot.");
  }
  const storyDesign = normalizeStoryDesign(story.storyDesign);
  const worldId = story.worldId ?? scenario;
  if ((story.storyDesign !== undefined && !storyDesign)
    || (worldId === ORIGINAL_WORLD_ID && (!storyDesign || storyDesign.setting.kind !== "original" || story.worldName !== storyDesign.setting.name))
    || (storyDesign?.setting.kind === "original" && worldId !== ORIGINAL_WORLD_ID)) {
    throw new Error("A story-first art pass needs its complete, matching setting design.");
  }
  const payload = {
    version: hasContinuity ? 3 : 2,
    ...(hasContinuity ? { kind, continuityId } : {}),
    expiresAt,
    scenario,
    badGuy,
    customVillainSnapshot: boundedVillain,
    drawingHint,
    drawingDigest,
    storyTitle: story.title,
    ...(story.storyMode === "sam-adventure" ? { storyMode: "sam-adventure" } : {}),
    ...sceneStoryMetadata(story),
    ...(storyDesign ? { storyDesign } : {}),
    ...(samOutfit(story.samOutfitId) ? { samOutfitId: story.samOutfitId } : {}),
    narrationGuide: boundedArtFact(story.narrationGuide, 600),
    creationName: story.creationName,
    creationType: story.creationType ?? "OTHER",
    drawingSummary: story.drawingSummary,
    visualBible: story.visualBible,
    moral: story.moral,
    creationDescriptors: story.creationDescriptors,
    physicalFeatures: story.physicalFeatures ?? story.creationDescriptors,
    worldId: story.worldId ?? scenario,
    worldName: story.worldName ?? "",
    supportingCharacterId: story.supportingCharacterId ?? "none",
    intensity: story.intensity ?? "MILD",
    costOfFailure: story.costOfFailure ?? "",
    tickingResource: story.tickingResource ?? { name: "", page4: "", page5: "", page6: "" },
    lastingConsequence: story.lastingConsequence ?? "",
    safeEndingHook: story.safeEndingHook ?? "",
    villainWeakness: boundedArtFact(story.villainWeakness, 420),
    page7Insight: boundedArtFact(story.page7Insight, 450),
    page8ChildAction: boundedArtFact(story.page8ChildAction, 450),
    vehicleStateTimeline: story.creationType === "VEHICLE"
      ? vehicleStateTimelineFromStory(story)
      : null,
    ledgerSummary: story.ledgerSummary ?? "",
    callbackSourceId: story.callbackSourceId ?? "",
    callbackUsed: story.callbackUsed ?? "",
    pages: story.pages.map((page, index) => ({
      title: page.title,
      text: page.text,
      beat: page.beat,
      mood: page.mood,
      ...(normalizeScene(page.scene) ? { scene: normalizeScene(page.scene), narrationDirection: boundedArtFact(page.narrationDirection, 220) } : {}),
      illustrationPrompt: page.illustrationPrompt,
      charactersPresent: normalizeArtCharacters(page, story.creationName, badGuy, index, story.storyMode),
    })),
  };
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await sign(encodedPayload, secret);
  return `${encodedPayload}.${signature}`;
}

export async function createDrawingDigest(drawingDataUrl) {
  return digestText(drawingDataUrl);
}

export async function createStoryContinuityId({ responseId, drawingDigest }, secret) {
  if (typeof responseId !== "string" || typeof drawingDigest !== "string") {
    throw new Error("Story continuity needs the original response and drawing digest.");
  }
  return signContinuity(`${responseId}:${drawingDigest}`, secret);
}

/**
 * An opaque, stable identity for one prose pass.
 *
 * A stream cursor and a partial revision only mean anything within a single
 * provider response. Without a way to tell one pass from another, a device
 * cannot distinguish a stale duplicate reply (whose checkpoint must be ignored)
 * from a legitimately new pass that restarts its cursor at zero. This is a
 * keyed digest, so it is stable for a given response and reveals no provider
 * identifier to the browser.
 */
export async function createProsePassId({ responseId }, secret) {
  if (typeof responseId !== "string" || responseId.length === 0) return "";
  return signContinuity(`prose-pass:${responseId}`, secret);
}

export async function createStoryJobToken({
  responseId,
  attempt,
  drawingDigest,
  drawingHint,
  scenario,
  badGuy,
  villainResolution,
  companionTrait,
  interests,
  intensity = null,
  readingLevel,
  safeEndingHookRequired = false,
  recentAdventures = [],
  continuationMode = "fresh",
  supportingCharacter = "none",
  creationId = "",
  customVillainSnapshot = null,
  storyProvider = null,
  storyReasoningEffort = null,
  storyMode = "creation",
  wardrobeVersion,
  samOutfitId,
  tonightIdea = "",
  reviewBeforePictures = false,
  simplifyFrom = null,
  returnAdventure,
  stage = "outline",
  repairPageNumbers = null,
  repairBaseStory = null,
  outline = null,
  pipelineStartedAt = Date.now(),
  stageStartedAt = Date.now(),
  outlineLatencyMs = null,
  outlineAttempts = 0,
  proseLatencyMs = 0,
  proseAttempts = 0,
  outlineClassifierLatencyMs = 0,
  outlineClassifierCalls = 0,
  classifierLatencyMs = 0,
  classifierCalls = 0,
  retellLatencyMs = 0,
  retellCalls = 0,
  retellOutlineRetryUsed = false,
  continuityId = null,
  streamEnabled = false,
  streamCursor = null,
  streamText = "",
  streamItemId = "",
  streamOutputIndex = null,
  streamContentIndex = null,
  storyTitle = "",
  frozenPages = [],
  storyHeader = null,
  partialsDisabled = false,
  earlyClassifierLatencyMs = 0,
  earlyClassifierCalls = 0,
  expiresAt = refreshedStoryJobExpiry(pipelineStartedAt),
}, secret) {
  const usesIncrementalProtocol = isContinuityId(continuityId)
    || streamEnabled
    || streamCursor !== null
    || streamText.length > 0
    || streamItemId.length > 0
    || streamOutputIndex !== null
    || streamContentIndex !== null
    || storyTitle.length > 0
    || frozenPages.length > 0
    || partialsDisabled
    || earlyClassifierLatencyMs > 0
    || earlyClassifierCalls > 0;
  const resolvedIntensity = intensity ?? (readingLevel === "age-7-9" ? "ADVENTURE" : "MILD");
  const payload = {
    version: usesIncrementalProtocol ? 3 : 2,
    expiresAt,
    responseId,
    storyProvider,
    storyReasoningEffort,
    storyMode,
    ...(wardrobeVersion === 1 ? { wardrobeVersion: 1, ...(samOutfit(samOutfitId) ? { samOutfitId } : {}) } : {}),
    tonightIdea, reviewBeforePictures, simplifyFrom, ...(returnAdventure ? { returnAdventure } : {}),
    attempt,
    stage,
    outline,
    pipelineStartedAt,
    stageStartedAt,
    outlineLatencyMs,
    outlineAttempts,
    proseLatencyMs,
    proseAttempts,
    outlineClassifierLatencyMs,
    outlineClassifierCalls,
    classifierLatencyMs,
    classifierCalls,
    retellLatencyMs,
    retellCalls,
    retellOutlineRetryUsed,
    ...(Array.isArray(repairPageNumbers) && repairBaseStory
      ? { repairPageNumbers, repairBaseStory }
      : {}),
    ...(usesIncrementalProtocol ? {
      continuityId,
      streamEnabled,
      streamCursor,
      streamText,
      streamItemId,
      streamOutputIndex,
      streamContentIndex,
      storyTitle,
      frozenPages,
      storyHeader,
      partialsDisabled,
      earlyClassifierLatencyMs,
      earlyClassifierCalls,
    } : {}),
    drawingDigest,
    drawingHint,
    scenario,
    badGuy,
    villainResolution,
    companionTrait,
    interests,
    intensity: resolvedIntensity,
    readingLevel,
    safeEndingHookRequired,
    recentAdventures,
    continuationMode,
    supportingCharacter,
    creationId,
    customVillainSnapshot: badGuy === null
      ? null
      : customVillainSnapshotMatchesId(customVillainSnapshot, badGuy),
  };
  if (typeof badGuy === "string" && badGuy.startsWith("custom-")
    && !payload.customVillainSnapshot) {
    throw new Error("A custom villain story job needs its server-resolved snapshot.");
  }
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await signStoryJob(encodedPayload, secret);
  return `${encodedPayload}.${signature}`;
}

export async function readStoryJobToken(token, secret) {
  if (typeof token !== "string" || token.length > 220_000) return null;
  const [encodedPayload, signature, extra] = token.split(".");
  if (!encodedPayload || !signature || extra) return null;
  const expected = await signStoryJob(encodedPayload, secret);
  if (!constantTimeEqual(signature, expected)) return null;

  try {
    const payload = JSON.parse(decoder.decode(fromBase64Url(encodedPayload)));
    if ((payload?.version !== 2 && payload?.version !== 3)
      || !Number.isFinite(payload.expiresAt) || payload.expiresAt < Date.now()) return null;
    if (!parseStoryPreferences(payload)) return null;
    payload.storyMode ??= "creation";
    if (!["creation", "sam-adventure"].includes(payload.storyMode)) return null;
    if (payload.wardrobeVersion !== undefined && payload.wardrobeVersion !== 1) return null;
    if (payload.samOutfitId !== undefined && (payload.wardrobeVersion !== 1 || !samOutfit(payload.samOutfitId))) return null;
    if (payload.storyProvider != null && !["sol6", "sol", "claude", "astra", "openai"].includes(payload.storyProvider)) return null;
    if (payload.storyReasoningEffort != null && !["low", "medium"].includes(payload.storyReasoningEffort)) return null;
    payload.outlineClassifierLatencyMs ??= 0;
    payload.outlineClassifierCalls ??= 0;
    payload.retellLatencyMs ??= 0;
    payload.retellCalls ??= 0;
    payload.retellOutlineRetryUsed ??= false;
    payload.recentAdventures ??= [];
    payload.continuationMode ??= "fresh";
    payload.supportingCharacter ??= "none";
    payload.creationId ??= "";
    payload.customVillainSnapshot ??= null;
    // A pass minted before intensity existed was planned under the old gentle
    // rules; upgrading it to ADVENTURE made its locked non-empty moral fail
    // every prose attempt deterministically. It stays what it was — and it is
    // independent of the reading-level metadata carried by that older pass.
    payload.intensity ??= payload.outline?.intensity ?? "MILD";
    payload.safeEndingHookRequired ??= false;
    if (typeof payload.responseId !== "string" || !/^resp_[a-z0-9_-]+$/iu.test(payload.responseId)) return null;
    // Attempts 0–2: the outline gets two corrections before the story dies.
    if (!Number.isInteger(payload.attempt) || payload.attempt < 0 || payload.attempt > 2) return null;
    if (payload.stage !== "outline" && payload.stage !== "prose") return null;
    if (!Number.isFinite(payload.pipelineStartedAt) || !Number.isFinite(payload.stageStartedAt)) return null;
    const pipelineExpiresAt = payload.pipelineStartedAt + STORY_PIPELINE_LIFETIME_MS;
    if (payload.expiresAt > pipelineExpiresAt || pipelineExpiresAt < Date.now()) return null;
    if (payload.outlineLatencyMs !== null && (!Number.isFinite(payload.outlineLatencyMs) || payload.outlineLatencyMs < 0)) return null;
    if (!Number.isInteger(payload.outlineAttempts) || payload.outlineAttempts < 0 || payload.outlineAttempts > 3) return null;
    if (!Number.isFinite(payload.proseLatencyMs) || payload.proseLatencyMs < 0) return null;
    if (!Number.isInteger(payload.proseAttempts) || payload.proseAttempts < 0 || payload.proseAttempts > 2) return null;
    if (!Number.isFinite(payload.outlineClassifierLatencyMs) || payload.outlineClassifierLatencyMs < 0) return null;
    if (!Number.isInteger(payload.outlineClassifierCalls)
      || payload.outlineClassifierCalls < 0 || payload.outlineClassifierCalls > 4) return null;
    if (!Number.isFinite(payload.classifierLatencyMs) || payload.classifierLatencyMs < 0) return null;
    if (!Number.isInteger(payload.classifierCalls) || payload.classifierCalls < 0 || payload.classifierCalls > 8) return null;
    if (!Number.isFinite(payload.retellLatencyMs) || payload.retellLatencyMs < 0) return null;
    if (!Number.isInteger(payload.retellCalls) || payload.retellCalls < 0 || payload.retellCalls > 2) return null;
    if (typeof payload.retellOutlineRetryUsed !== "boolean") return null;
    if (payload.version === 3) {
      if (!isContinuityId(payload.continuityId)) return null;
      if (typeof payload.streamEnabled !== "boolean") return null;
      if (payload.streamCursor !== null
        && (!Number.isInteger(payload.streamCursor)
          || payload.streamCursor < 0
          || payload.streamCursor > Number.MAX_SAFE_INTEGER)) return null;
      if (typeof payload.streamText !== "string"
        || payload.streamText.length > MAX_STREAM_TEXT_LENGTH) return null;
      if (typeof payload.streamItemId !== "string"
        || payload.streamItemId.length > 200) return null;
      if (payload.streamOutputIndex !== null
        && (!Number.isInteger(payload.streamOutputIndex)
          || payload.streamOutputIndex < 0
          || payload.streamOutputIndex > 20)) return null;
      if (payload.streamContentIndex !== null
        && (!Number.isInteger(payload.streamContentIndex)
          || payload.streamContentIndex < 0
          || payload.streamContentIndex > 20)) return null;
      if (typeof payload.storyTitle !== "string" || payload.storyTitle.length > 90) return null;
      if (!Array.isArray(payload.frozenPages)
        || payload.frozenPages.length > MAX_FROZEN_EARLY_PAGES
        || !payload.frozenPages.every(isFrozenPage)) return null;
      // The accepted stream header survives the streamText being dropped, so
      // a partial story keeps its metadata after both early pages freeze.
      payload.storyHeader ??= null;
      const headerDesign = payload.storyHeader?.storyDesign;
      const normalizedHeaderDesign = headerDesign === undefined ? null : normalizeStoryDesign(headerDesign);
      if (headerDesign !== undefined && !normalizedHeaderDesign) return null;
      if (payload.storyHeader !== null
        && (typeof payload.storyHeader !== "object"
          || Array.isArray(payload.storyHeader)
          || JSON.stringify(payload.storyHeader).length > (normalizedHeaderDesign ? 18_000 : 8_000))) return null;
      if (typeof payload.partialsDisabled !== "boolean") return null;
      if (!Number.isFinite(payload.earlyClassifierLatencyMs)
        || payload.earlyClassifierLatencyMs < 0) return null;
      if (!Number.isInteger(payload.earlyClassifierCalls)
        || payload.earlyClassifierCalls < 0
        || payload.earlyClassifierCalls > 4) return null;
    } else {
      payload.continuityId = null;
      payload.streamEnabled = false;
      payload.streamCursor = null;
      payload.streamText = "";
      payload.streamItemId = "";
      payload.streamOutputIndex = null;
      payload.streamContentIndex = null;
      payload.storyTitle = "";
      payload.frozenPages = [];
      payload.storyHeader = null;
      payload.partialsDisabled = false;
      payload.earlyClassifierLatencyMs = 0;
      payload.earlyClassifierCalls = 0;
    }
    // Single-pass jobs carry no outline (the creative pass authors the whole
    // story); a legacy two-stage prose token still validates its outline.
    if (payload.stage === "prose" && payload.outline !== null
      && (typeof payload.outline !== "object" || !Array.isArray(payload.outline.pages) || payload.outline.pages.length !== 9)) return null;
    if (payload.outline !== null && JSON.stringify(payload.outline).length > 40_000) return null;
    if (typeof payload.drawingDigest !== "string" || payload.drawingDigest.length < 20) return null;
    if (typeof payload.drawingHint !== "string" || payload.drawingHint.length > 90) return null;
    if (typeof payload.scenario !== "string") return null;
    if (payload.badGuy !== null && typeof payload.badGuy !== "string") return null;
    if (payload.customVillainSnapshot !== null) {
      const boundedVillain = customVillainSnapshotMatchesId(
        payload.customVillainSnapshot,
        payload.badGuy,
      );
      if (!boundedVillain) return null;
      payload.customVillainSnapshot = boundedVillain;
    } else if (typeof payload.badGuy === "string" && payload.badGuy.startsWith("custom-")) {
      return null;
    }
    // Absent on a pass written before villain endings existed.
    if (payload.villainResolution !== undefined
      && payload.villainResolution !== null
      && typeof payload.villainResolution !== "string") return null;
    if (payload.companionTrait !== undefined
      && payload.companionTrait !== null
      && typeof payload.companionTrait !== "string") return null;
    if (payload.repairPageNumbers !== undefined) {
      if (!Array.isArray(payload.repairPageNumbers)
        || payload.repairPageNumbers.length < 1
        || payload.repairPageNumbers.length > 3
        || !payload.repairPageNumbers.every((page) => Number.isInteger(page) && page >= 1 && page <= 9)
        || !payload.repairBaseStory
        || typeof payload.repairBaseStory !== "object"
        || !Array.isArray(payload.repairBaseStory.pages)
        || payload.repairBaseStory.pages.length !== 9) return null;
    }
    if (!Array.isArray(payload.interests) || payload.interests.length > 2
      || !payload.interests.every((interest) => typeof interest === "string")) return null;
    if (payload.readingLevel !== "age-6" && payload.readingLevel !== "age-7-9") return null;
    if (!["MILD", "ADVENTURE", "THRILLING"].includes(payload.intensity)) return null;
    // Reading age is independent of excitement. Accept both historical and
    // current reading-level values; the enums, signature and expiry still gate it.
    if (typeof payload.safeEndingHookRequired !== "boolean") return null;
    if (payload.intensity !== "THRILLING" && payload.safeEndingHookRequired) return null;
    if (!Array.isArray(payload.recentAdventures)
      || payload.recentAdventures.length > 20
      || JSON.stringify(payload.recentAdventures).length > 35_000) return null;
    if (!["fresh", "same-vehicle", "same-world"].includes(payload.continuationMode)) return null;
    if (typeof payload.supportingCharacter !== "string" || payload.supportingCharacter.length > 80) return null;
    if (typeof payload.creationId !== "string" || payload.creationId.length > 160) return null;
    return payload;
  } catch {
    return null;
  }
}

// The signed payload includes nine scene plans. Allow their bounded UTF-8
// encoding, including multibyte text, without weakening field validation.
export const MAX_ART_TOKEN_LENGTH = 200_000;

export async function readArtToken(token, secret) {
  if (typeof token !== "string" || token.length > MAX_ART_TOKEN_LENGTH) return null;
  const [encodedPayload, signature, extra] = token.split(".");
  if (!encodedPayload || !signature || extra) return null;
  const expected = await sign(encodedPayload, secret);
  if (!constantTimeEqual(signature, expected)) return null;

  try {
    const payload = JSON.parse(decoder.decode(fromBase64Url(encodedPayload)));
    if ((payload?.version !== 1 && payload?.version !== 2 && payload?.version !== 3)
      || !Number.isFinite(payload.expiresAt) || payload.expiresAt < Date.now()) return null;
    payload.storyMode ??= "creation";
    if (!["creation", "sam-adventure"].includes(payload.storyMode)) return null;
    if (payload.storyMode === "sam-adventure" && (payload.creationType !== "NONE"
      || payload.creationName !== "" || payload.drawingSummary !== ""
      || !Array.isArray(payload.creationDescriptors) || payload.creationDescriptors.length !== 0
      || !Array.isArray(payload.physicalFeatures) || payload.physicalFeatures.length !== 0
      || !(await drawingMatchesToken("", payload.drawingDigest)))) return null;
    if (payload.storyMode !== "sam-adventure" && payload.creationType === "NONE") return null;
    if (payload.samOutfitId !== undefined && !samOutfit(payload.samOutfitId)) return null;
    if (payload.storyDesign !== undefined) {
      const design = normalizeStoryDesign(payload.storyDesign);
      if (!design || (design.setting.kind === "original" && payload.worldId !== ORIGINAL_WORLD_ID)) return null;
      payload.storyDesign = design;
    }
    if (payload.worldId === ORIGINAL_WORLD_ID && (payload.storyDesign?.setting.kind !== "original"
      || payload.worldName !== payload.storyDesign.setting.name)) return null;
    payload.customVillainSnapshot ??= null;
    payload.intensity ??= "MILD";
    payload.costOfFailure ??= "";
    payload.tickingResource ??= { name: "", page4: "", page5: "", page6: "" };
    payload.lastingConsequence ??= "";
    payload.safeEndingHook ??= "";
    payload.villainWeakness ??= "";
    payload.page7Insight ??= "";
    payload.page8ChildAction ??= "";
    if (payload.scenePlanVersion !== undefined && payload.scenePlanVersion !== 1) return null;
    if (payload.scenePlanVersion === 1) {
      const derived = sceneStoryMetadata(payload);
      if (derived.scenePlanVersion !== 1 || derived.vehicleStatesRequired !== payload.vehicleStatesRequired) return null;
    }
    payload.vehicleStateTimeline = payload.creationType === "VEHICLE"
      ? vehicleStateTimelineFromStory(payload)
      : null;
    if (!["MILD", "ADVENTURE", "THRILLING"].includes(payload.intensity)
      || typeof payload.costOfFailure !== "string" || payload.costOfFailure.length > 240
      || !payload.tickingResource || typeof payload.tickingResource !== "object"
      || ["name", "page4", "page5", "page6"].some((field) => typeof payload.tickingResource[field] !== "string")
      || typeof payload.lastingConsequence !== "string" || payload.lastingConsequence.length > 240
      || typeof payload.safeEndingHook !== "string" || payload.safeEndingHook.length > 220
      || typeof payload.villainWeakness !== "string" || payload.villainWeakness.length > 420
      || typeof payload.page7Insight !== "string" || payload.page7Insight.length > 450
      || typeof payload.page8ChildAction !== "string" || payload.page8ChildAction.length > 450
      || (payload.creationType === "VEHICLE"
        && payload.scenePlanVersion !== 1 && !isVehicleStateTimeline(payload.vehicleStateTimeline))) return null;
    if (payload.customVillainSnapshot !== null) {
      const boundedVillain = customVillainSnapshotMatchesId(
        payload.customVillainSnapshot,
        payload.badGuy,
      );
      if (!boundedVillain) return null;
      payload.customVillainSnapshot = boundedVillain;
    } else if (typeof payload.badGuy === "string" && payload.badGuy.startsWith("custom-")) {
      return null;
    }
    if (!Array.isArray(payload.pages)) return null;
    if (payload.version === 3) {
      if (!isContinuityId(payload.continuityId)
        || (payload.kind !== "final" && payload.kind !== "provisional"
          && payload.kind !== "narration")) return null;
      if ((payload.kind === "final" || payload.kind === "narration")
        && payload.pages.length !== 9) return null;
      if (payload.kind === "provisional"
        && (payload.pages.length < 1 || payload.pages.length > MAX_FROZEN_EARLY_PAGES)) return null;
    } else if (payload.pages.length !== 9) return null;
    if (payload.version === 1 && payload.badGuy !== null) return null;
    if ((payload.version === 2 || payload.version === 3)
      && !payload.pages.every((page) => Array.isArray(page?.charactersPresent)
      && page.charactersPresent.length >= 1
      && page.charactersPresent.length <= 8
      && page.charactersPresent.every((character) => typeof character === "string" && character.length > 0 && character.length <= 90))) return null;
    return payload;
  } catch {
    return null;
  }
}

// A review pass cannot authorize pictures or speech. Its separate signature
// domain preserves the validated plan until a parent approves this revision.
export async function createStoryReviewToken(artToken, secret, now = Date.now()) {
  const plan = await readArtToken(artToken, secret);
  if (!plan || plan.kind !== "final") throw new Error("Only a finished story can be reviewed.");
  const payload = toBase64Url(encoder.encode(JSON.stringify({ version: 1, expiresAt: now + STORY_REVIEW_LIFETIME_MS, plan })));
  return `${payload}.${await sign(`story-review:${payload}`, secret)}`;
}

export async function authorizeReviewedStory(token, secret, now = Date.now()) {
  if (typeof token !== "string" || token.length > MAX_ART_TOKEN_LENGTH + 2000) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra || !constantTimeEqual(signature, await sign(`story-review:${payload}`, secret))) return null;
  try {
    const review = JSON.parse(decoder.decode(fromBase64Url(payload)));
    if (review.version !== 1 || !Number.isFinite(review.expiresAt) || review.expiresAt <= now
      || review.plan?.kind !== "final") return null;
    const mint = async (kind, lifetime) => {
      const encoded = toBase64Url(encoder.encode(JSON.stringify({ ...review.plan, kind, expiresAt: now + lifetime })));
      return `${encoded}.${await sign(encoded, secret)}`;
    };
    const artToken = await mint("final", ART_TOKEN_LIFETIME_MS);
    if (!await readArtToken(artToken, secret)) return null;
    // Keep continuityId intact: refreshing a pass never resets its media budget.
    return { artToken, narrationToken: await mint("narration", NARRATION_TOKEN_LIFETIME_MS) };
  } catch { return null; }
}

/**
 * Locks the four-state sheet to the causal grammar instead of inferring state
 * from a page number at paint time. Current outlines do not expose dedicated
 * state-transition fields, so the safe fallback is the fixed story grammar:
 * page 5 causes the damage and page 8 performs the successful workaround.
 * A future server-produced outline may supply narrower signed page numbers.
 */
export function vehicleStateTimelineFromStory(story) {
  if (sceneStoryMetadata(story).scenePlanVersion === 1) {
    const scenes = story.pages.map((page) => normalizeScene(page.scene));
    const damageIndex = scenes.findIndex((scene) => scene.vehicleState === "damaged");
    const adaptedIndex = scenes.findIndex((scene) => scene.vehicleState === "adapted");
    return {
      damageFirstVisiblePage: damageIndex < 0 ? null : damageIndex + 1,
      upgradeFirstVisiblePage: adaptedIndex < 0 ? null : adaptedIndex + 1,
      damageAction: damageIndex < 0 ? "" : scenes[damageIndex].vehicleChange,
      upgradeAction: adaptedIndex < 0 ? "" : scenes[adaptedIndex].vehicleChange,
    };
  }
  const supplied = story?.vehicleStateTimeline;
  const suppliedDamagePage = Number.isInteger(supplied?.damageFirstVisiblePage)
    && supplied.damageFirstVisiblePage >= 4
    && supplied.damageFirstVisiblePage <= 6
    ? supplied.damageFirstVisiblePage
    : DEFAULT_VEHICLE_DAMAGE_FIRST_PAGE;
  const suppliedUpgradePage = Number.isInteger(supplied?.upgradeFirstVisiblePage)
    && supplied.upgradeFirstVisiblePage >= 7
    && supplied.upgradeFirstVisiblePage <= 8
    && supplied.upgradeFirstVisiblePage > suppliedDamagePage
    ? supplied.upgradeFirstVisiblePage
    : DEFAULT_VEHICLE_UPGRADE_FIRST_PAGE;
  const damagePage = storyPage(story, suppliedDamagePage);
  const upgradePage = storyPage(story, suppliedUpgradePage);
  return {
    damageFirstVisiblePage: suppliedDamagePage,
    upgradeFirstVisiblePage: suppliedUpgradePage,
    damageAction: boundedVehicleAction(
      supplied?.damageAction,
      damagePage?.illustrationPrompt,
      damagePage?.text,
      story?.lastingConsequence,
    ),
    upgradeAction: boundedVehicleAction(
      supplied?.upgradeAction,
      story?.page8ChildAction,
      upgradePage?.illustrationPrompt,
      upgradePage?.text,
    ),
  };
}

function storyPage(story, pageNumber) {
  return Array.isArray(story?.pages) ? story.pages[pageNumber - 1] : null;
}

function boundedVehicleAction(...candidates) {
  const value = candidates.find((candidate) => typeof candidate === "string" && candidate.trim());
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/gu, " ").replace(/\s+/gu, " ").trim().slice(0, MAX_VEHICLE_STATE_ACTION_LENGTH)
    : "";
}

function boundedArtFact(value, maxLength) {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/gu, " ").replace(/\s+/gu, " ").trim().slice(0, maxLength)
    : "";
}

function isVehicleStateTimeline(value) {
  return value
    && typeof value === "object"
    && !Array.isArray(value)
    && Number.isInteger(value.damageFirstVisiblePage)
    && value.damageFirstVisiblePage >= 4
    && value.damageFirstVisiblePage <= 6
    && Number.isInteger(value.upgradeFirstVisiblePage)
    && value.upgradeFirstVisiblePage >= 7
    && value.upgradeFirstVisiblePage <= 8
    && value.upgradeFirstVisiblePage > value.damageFirstVisiblePage
    && typeof value.damageAction === "string"
    && value.damageAction.length <= MAX_VEHICLE_STATE_ACTION_LENGTH
    && typeof value.upgradeAction === "string"
    && value.upgradeAction.length <= MAX_VEHICLE_STATE_ACTION_LENGTH;
}

export async function drawingMatchesToken(dataUrl, expectedDigest) {
  if (typeof expectedDigest !== "string") return false;
  return constantTimeEqual(await digestText(dataUrl), expectedDigest);
}

/**
 * Signs the generated four-state vehicle sheet to the exact art pass that paid
 * for it. Keeping this separate from the page-one anchor prevents a state sheet
 * from being replayed as either a page reference or another story's vehicle.
 */
export async function createVehicleStateToken({ artToken, imageDataUrl }, secret) {
  const artPlan = await readArtToken(artToken, secret);
  if (!isVehiclePaintingPlan(artPlan)) {
    throw new Error("Vehicle states require a signed vehicle art pass.");
  }
  if (typeof imageDataUrl !== "string" || !imageDataUrl.startsWith("data:image/webp;base64,")) {
    throw new Error("Vehicle states require a WebP image.");
  }

  const payload = {
    version: 1,
    expiresAt: Math.min(artPlan.expiresAt, Date.now() + ART_TOKEN_LIFETIME_MS),
    artTokenDigest: await digestText(artToken),
    imageDigest: await digestText(imageDataUrl),
  };
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await signVehicleState(encodedPayload, secret);
  return `${encodedPayload}.${signature}`;
}

export async function vehicleStateMatchesToken({ token, artToken, imageDataUrl }, secret) {
  if (typeof token !== "string" || token.length > 2_000
    || typeof artToken !== "string" || typeof imageDataUrl !== "string") return false;
  const [encodedPayload, signature, extra] = token.split(".");
  if (!encodedPayload || !signature || extra) return false;
  const expected = await signVehicleState(encodedPayload, secret);
  if (!constantTimeEqual(signature, expected)) return false;

  try {
    const payload = JSON.parse(decoder.decode(fromBase64Url(encodedPayload)));
    if (payload?.version !== 1
      || !Number.isFinite(payload.expiresAt)
      || payload.expiresAt < Date.now()
      || typeof payload.artTokenDigest !== "string"
      || typeof payload.imageDigest !== "string") return false;
    const artPlan = await readArtToken(artToken, secret);
    if (!isVehiclePaintingPlan(artPlan) || payload.expiresAt > artPlan.expiresAt) return false;
    return constantTimeEqual(payload.artTokenDigest, await digestText(artToken))
      && constantTimeEqual(payload.imageDigest, await digestText(imageDataUrl));
  } catch {
    return false;
  }
}

export async function createPageOneAnchorToken({ artToken, imageDataUrl }, secret) {
  const artPlan = await readArtToken(artToken, secret);
  const payload = artPlan?.version === 3 && isContinuityId(artPlan.continuityId)
    ? {
        version: 2,
        expiresAt: Date.now() + (2 * 60 * 60 * 1000),
        continuityId: artPlan.continuityId,
        imageDigest: await digestText(imageDataUrl),
      }
    : {
        version: 1,
        expiresAt: Date.now() + (2 * 60 * 60 * 1000),
        artTokenDigest: await digestText(artToken),
        imageDigest: await digestText(imageDataUrl),
      };
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await signAnchor(encodedPayload, secret);
  return `${encodedPayload}.${signature}`;
}

export async function pageOneAnchorMatchesToken({ token, artToken, imageDataUrl }, secret) {
  if (typeof token !== "string" || token.length > 2_000) return false;
  const [encodedPayload, signature, extra] = token.split(".");
  if (!encodedPayload || !signature || extra) return false;
  const expected = await signAnchor(encodedPayload, secret);
  if (!constantTimeEqual(signature, expected)) return false;

  try {
    const payload = JSON.parse(decoder.decode(fromBase64Url(encodedPayload)));
    if (!Number.isFinite(payload?.expiresAt) || payload.expiresAt < Date.now()
      || typeof payload.imageDigest !== "string") return false;
    if (!constantTimeEqual(payload.imageDigest, await digestText(imageDataUrl))) return false;
    if (payload.version === 1) {
      return typeof payload.artTokenDigest === "string"
        && constantTimeEqual(payload.artTokenDigest, await digestText(artToken));
    }
    if (payload.version === 2 && isContinuityId(payload.continuityId)) {
      const artPlan = await readArtToken(artToken, secret);
      return artPlan?.version === 3
        && isContinuityId(artPlan.continuityId)
        && constantTimeEqual(payload.continuityId, artPlan.continuityId);
    }
    return false;
  } catch {
    return false;
  }
}

export function artGenerationClaimKey(plan, artToken) {
  return plan?.version === 3 && isContinuityId(plan.continuityId)
    ? `continuity:${plan.continuityId}`
    : artToken;
}

function normalizeArtCharacters(page, creationName, badGuy, index, storyMode) {
  if (Array.isArray(page?.charactersPresent)) {
    const characters = [...new Set(page.charactersPresent
      .filter((character) => typeof character === "string")
      .map((character) => character.trim())
      .filter(Boolean))];
    if (characters.length >= 1 && characters.length <= 8) return characters;
  }
  const characters = storyMode === "sam-adventure" ? ["Sam"] : ["Sam", typeof creationName === "string" && creationName ? creationName : "creation"];
  if (badGuy !== null && index >= 3 && index <= 7) characters.push("villain");
  return characters;
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`storygen-art-token:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value))));
}

async function signAnchor(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`storygen-page-one-anchor:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value))));
}

async function signVehicleState(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`storygen-vehicle-state:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value))));
}

async function signStoryJob(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`storygen-story-job:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value))));
}

async function signContinuity(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`storygen-story-continuity:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value))));
}

async function digestText(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return toBase64Url(new Uint8Array(digest));
}

function isContinuityId(value) {
  return typeof value === "string" && /^[a-z0-9_-]{32,100}$/iu.test(value);
}

function isVehiclePaintingPlan(plan) {
  return plan?.creationType === "VEHICLE"
    && !(plan.version === 3 && plan.kind === "narration");
}

function isFrozenPage(page) {
  if (!page || typeof page !== "object" || Array.isArray(page)) return false;
  if (typeof page.title !== "string" || page.title.length < 2 || page.title.length > 60) return false;
  // Ceiling must match rawPageShapeIsExact in prose-stream.js: a frozen page
  // the accept path allows has to survive the token round-trip.
  if (typeof page.text !== "string" || page.text.length < 180 || page.text.length > 1300) return false;
  if (typeof page.imageAlt !== "string" || page.imageAlt.length < 8 || page.imageAlt.length > 220) return false;
  if (typeof page.illustrationPrompt !== "string"
    || page.illustrationPrompt.length < 40
    || page.illustrationPrompt.length > 900) return false;
  if (typeof page.beat !== "string" || typeof page.mood !== "string") return false;
  return Array.isArray(page.charactersPresent)
    && page.charactersPresent.length >= 2
    && page.charactersPresent.length <= 8
    && page.charactersPresent.every((character) => (
      typeof character === "string" && character.length >= 1 && character.length <= 90
    ));
}

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function constantTimeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}
