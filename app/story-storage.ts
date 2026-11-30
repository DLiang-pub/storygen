import { samOutfit } from "./sam-wardrobe.js";
import { ORIGINAL_WORLD_ID, normalizeStoryDesign, normalizeStorySetting, normalizeStoryCastNames } from "./story-design.js";
import { parseStoryPreferences, parseReturnAdventure, STORY_FEEDBACK_VALUES } from "./story-preferences.js";
import { normalizeBookPreferences } from "./story-book-format.js";

export type AdventureFingerprint = {
  storyType: string;
  centralProblem: string;
  setPiece: string;
  resolution: string;
  emotionalArc: string;
  featurePayoff: string;
  villainRole: string;
};

export type StoryScene = {
  locationKind: "home" | "approach" | "landmark" | "hazard" | "interior";
  location: string;
  timeOfDay: "day" | "dawn" | "dusk" | "night";
  lighting: string;
  framing: "wide" | "medium" | "close" | "overhead" | "low-angle";
  action: string;
  vehicleState: "unchanged" | "damaged" | "adapted";
  vehicleChange: string;
  tension: "calm" | "curious" | "suspenseful" | "urgent" | "relieved";
};

export type StoryFeedback = "loved" | "hard-to-follow" | "too-scary" | "too-slow" | "too-similar";
export type BookPreferences = {
  feedback: { choice: StoryFeedback | null; updatedAt: number };
  favorite: { value: boolean; updatedAt: number };
};

export type StoryMode = "creation" | "sam-adventure";

export type StorySetting = {
  kind: "original" | "familiar"; name: string; description: string; palette: string;
  locations: Array<{ name: string; description: string }>;
};
export type StoryDesign = {
  version: 1;
  ideas: Array<{ premise: string; storyType: string; payoff: string }>;
  chosenIdea: number;
  developments: string[];
  setting: StorySetting;
  cast: Array<{ name: string; role: "friend" | "rival" | "opponent" | "bystander"; appearance: string; personality: string }>;
};
export type ReturnAdventure = { id: string; title: string; worldId: string; summary: string; setting?: StorySetting };

export type StoryDesignMetadata = {
  storyDesign?: StoryDesign;
  want?: string;
  synopsis?: string;
  samOutfitId?: string;
  returnAdventure?: ReturnAdventure;
  // Missing mode keeps the contract for books made before Sam-only adventures.
  storyMode?: StoryMode;
  adventureFingerprint?: AdventureFingerprint;
  narrationGuide?: string;
  scenePlanVersion?: 1;
  vehicleStatesRequired?: boolean;
};

export const NARRATION_CACHE_VERSION = "scene-v1-cedar";

export type StoredNarrationPosition = {
  storyId: string;
  pageNumber: number;
  seconds: number;
  textOffset?: number;
  cacheKey: string;
  updatedAt: number;
};

export type StoredStoryPage = {
  title: string;
  text: string;
  image?: string;
  alt: string;
  illustrationPrompt?: string;
  illustrationStatus?: "idle" | "loading" | "ready" | "error";
  illustrationError?: string;
  scene?: StoryScene;
  mood?: string;
  beat?: string;
  narrationDirection?: string;
  narrationUnavailable?: boolean;
};

export type StoryIntensity = "MILD" | "ADVENTURE" | "THRILLING";

export type StoredStory = StoryDesignMetadata & {
  version: 1;
  id: string;
  sourceRequestId?: string;
  title: string;
  creationId?: string;
  creationName: string;
  creationType?: "VEHICLE" | "CHARACTER" | "STRUCTURE" | "OTHER" | "NONE";
  physicalFeatures?: string[];
  drawingSummary: string;
  moral?: string;
  retellTest?: {
    text: string;
    coherent: boolean;
  };
  coverImage?: string;
  drawingHint: string;
  drawingDataUrl: string;
  artToken: string;
  // Authorizes read-aloud only, for ~30 days. Deliberately NOT scrubbed with
  // the art pass: narration going silent two hours after a story was made is
  // the bug this field exists to end.
  narrationToken?: string;
  pageOneAnchorToken: string;
  scenario: string;
  worldId?: string;
  worldName?: string;
  badGuy: string | null;
  supportingCharacterId?: string;
  ledgerSummary?: string;
  callbackSourceId?: string;
  callbackUsed?: string;
  safeEndingHook?: string;
  vehicleStateDataUrl?: string;
  vehicleStateToken?: string;
  interests: string[];
  readingLevel?: "age-6" | "age-7-9";
  intensity?: StoryIntensity;
  pages: StoredStoryPage[];
  lastPage: number;
  expiresAt: number;
  updatedAt: number;
  archivedAt?: number;
};

export type ArchivedStorySummary = {
  storyMode?: StoryMode;
  version: 1;
  id: string;
  title: string;
  creationName: string;
  scenario: string;
  readingLevel?: "age-6" | "age-7-9";
  intensity?: StoryIntensity;
  safeEndingHook?: string;
  pictureCount: number;
  coverImage?: string;
  archivedAt: number;
  updatedAt: number;
};

export type StoredPageNarration = {
  version: 1;
  storyId: string;
  pageNumber: number;
  audioData: ArrayBuffer;
  cacheKey?: string;
  contentType: "audio/mpeg";
  byteLength: number;
  createdAt: number;
};

export type PendingPartialStory = StoryDesignMetadata & {
  title: string;
  creationName: string;
  creationType?: "VEHICLE" | "CHARACTER" | "STRUCTURE" | "OTHER" | "NONE";
  physicalFeatures?: string[];
  drawingSummary: string;
  visualBible: string;
  moral: string;
  worldId?: string;
  worldName?: string;
  supportingCharacterId?: string;
  ledgerSummary?: string;
  callbackSourceId?: string;
  callbackUsed?: string;
  safeEndingHook?: string;
  intensity?: StoryIntensity;
  pages: StoredStoryPage[];
};

export type StoryLedgerEntry = {
  setting?: StorySetting;
  castNames?: string[];
  feedback?: StoryFeedback;
  storyMode?: StoryMode;
  version: 1;
  id: string;
  completedAt: number;
  creationId: string;
  creationName: string;
  creationType: "VEHICLE" | "CHARACTER" | "STRUCTURE" | "OTHER" | "NONE";
  drawingSummary: string;
  physicalFeatures: string[];
  worldId: string;
  worldName: string;
  villainId: string | null;
  villainName?: string;
  supportingCharacterId: string | null;
  summary: string;
  adventureFingerprint?: AdventureFingerprint;
  companionTrait?: string;
  callbackUsed?: string;
  safeEndingHook?: string;
  intensity?: StoryIntensity;
};

export type ReusableVehicle = {
  version: 1;
  creationId: string;
  creationName: string;
  drawingSummary: string;
  physicalFeatures: string[];
  drawingDataUrl: string;
  companionTrait?: string;
  updatedAt: number;
};

export type PendingStoryJob = {
  returnAdventure?: ReturnAdventure;
  tonightIdea?: string;
  reviewBeforePictures?: boolean;
  storyMode?: StoryMode;
  storyProvider?: "sol6" | "sol" | "astra" | "claude" | "openai";
  storyReasoningEffort?: "low" | "medium";
  version: 1;
  requestId: string;
  requestFingerprint: string;
  jobToken?: string;
  localPreparation?: {
    canResume?: boolean;
    canRetryArtwork?: boolean;
    artworkRetryRevision?: number;
    missingPictures?: number;
    reviewRevision?: number;
    canSimplify?: boolean;
    jobId?: string;
    storyId?: string;
    capability: string;
    expiresAt?: number;
    status?: "queued" | "running" | "awaiting-review" | "complete" | "failed" | "needs-attention" | "cancelled";
  };
  startedAt: number;
  updatedAt: number;
  planningDrawingDataUrl: string;
  artDrawingDataUrl: string;
  drawingHint: string;
  scenario: string;
  badGuy: string | null;
  // The selected villain outcome, fixed when the story starts so a
  // resumed story does not quietly change its mind.
  villainResolution?: string;
  // Reused for the same creation and fixed before a request starts.
  companionTrait?: string;
  interests: string[];
  readingLevel: "age-6" | "age-7-9";
  // Optional while legacy in-flight jobs age out; every newly created job
  // writes this field before the first network request.
  intensity?: StoryIntensity;
  recentAdventures?: StoryLedgerEntry[];
  continuationMode?: "fresh" | "same-vehicle" | "same-world";
  supportingCharacter?: string;
  creationId?: string;
  // Opaque identity of the prose pass that produced streamCursor and
  // partialRevision. Those two numbers are only comparable within one pass, so
  // every regression check below is scoped to a matching passId.
  passId?: string;
  streamCursor?: number;
  partialRevision?: 0 | 1 | 2;
  partialStoryId?: string;
  partialStory?: PendingPartialStory;
  provisionalArtToken?: string;
  partialArtExpiresAt?: number;
  partialPageOneAnchorToken?: string;
};

export class StoryStorageUnavailableError extends Error {
  constructor(message = "This browser cannot save StoryGen’s bedtime progress.") {
    super(message);
    this.name = "StoryStorageUnavailableError";
  }
}

/**
 * The record itself was inconsistent, so nothing was written. This is a defect
 * rather than a device running out of room, and it must never be reported to a
 * parent as a storage problem they can act on.
 */
export class StoryRecordInvalidError extends Error {
  constructor(message = "The pending story record is incomplete.") {
    super(message);
    this.name = "StoryRecordInvalidError";
  }
}

export const MAX_ARCHIVED_STORIES = 20;
export const MAX_STORED_NARRATION_BYTES = 4_000_000;
export const PENDING_STORY_JOB_TTL_MS = 25 * 60 * 1000;
export type PendingStoryResumeDisposition = "auto" | "wait-until-visible" | "manual" | "expired";

const DATABASE_NAME = "storygen2-local";
const DATABASE_VERSION = 1;
const STORE_NAME = "bedtime-stories";
const CURRENT_STORY_KEY = "current";
const PENDING_STORY_KEY = "pending-story";
const ARCHIVE_KEY_PREFIX = "archive:";
const ARCHIVE_SUMMARY_KEY_PREFIX = "archive-summary:";
const NARRATION_KEY_PREFIX = "narration:";
const NARRATION_POSITION_KEY_PREFIX = "narration-position:";
const STORY_LEDGER_KEY = "story-ledger:v1";
const REUSABLE_VEHICLE_KEY = "reusable-vehicle:v1";
const MAX_LEDGER_ENTRIES = 100;

let writeQueue: Promise<void> = Promise.resolve();

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Story storage could not be opened."));
  });
}

async function runStoreRequest<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      const request = action(transaction.objectStore(STORE_NAME));
      let result!: T;
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => reject(request.error ?? new Error("Story storage request failed."));
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error ?? new Error("Story storage transaction failed."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Story storage transaction was cancelled."));
    });
  } finally {
    database.close();
  }
}

const ADVENTURE_FINGERPRINT_FIELDS = [
  "storyType", "centralProblem", "setPiece", "resolution", "emotionalArc", "featurePayoff", "villainRole",
] as const;

export function isAdventureFingerprint(value: unknown): value is AdventureFingerprint {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const fingerprint = value as Record<string, unknown>;
  return ADVENTURE_FINGERPRINT_FIELDS.every((field) => typeof fingerprint[field] === "string"
    && (fingerprint[field] as string).length <= 160);
}

export function hasValidStoryDesignMetadata(story: StoryDesignMetadata & { worldId?: string; scenario?: string; worldName?: string }) {
  const design = normalizeStoryDesign(story.storyDesign) as StoryDesign | null;
  if (story.storyDesign !== undefined && !design) return false;
  const originalWorld = (story.worldId ?? story.scenario) === ORIGINAL_WORLD_ID;
  if (!design) return !originalWorld;
  return (design.setting.kind === "original") === originalWorld && design.setting.name === story.worldName;
}

export function storyDesignMetadata(story: StoryDesignMetadata): StoryDesignMetadata {
  const returning = parseReturnAdventure(story.returnAdventure) as ReturnAdventure | null;
  const design = normalizeStoryDesign(story.storyDesign) as StoryDesign | null;
  return {
    ...(design ? { storyDesign: design } : {}),
    ...(typeof story.want === "string" && story.want.length <= 500 ? { want: story.want } : {}),
    ...(typeof story.synopsis === "string" && story.synopsis.length <= 1500 ? { synopsis: story.synopsis } : {}),
    ...(returning ? { returnAdventure: returning } : {}),
    ...(samOutfit(story.samOutfitId) ? { samOutfitId: story.samOutfitId } : {}),
    ...(story.storyMode === "creation" || story.storyMode === "sam-adventure" ? { storyMode: story.storyMode } : {}),
    ...(isAdventureFingerprint(story.adventureFingerprint) ? { adventureFingerprint: story.adventureFingerprint } : {}),
    ...(typeof story.narrationGuide === "string" && story.narrationGuide.length <= 600
      ? { narrationGuide: story.narrationGuide } : {}),
    ...(story.scenePlanVersion === 1 ? { scenePlanVersion: 1 as const } : {}),
    ...(typeof story.vehicleStatesRequired === "boolean" ? { vehicleStatesRequired: story.vehicleStatesRequired } : {}),
  };
}

export function needsVehicleStateSheet(creationType: string | undefined, story: StoryDesignMetadata) {
  // Absence of the signed modern flag preserves the old art contract.
  return creationType === "VEHICLE" && !(story.scenePlanVersion === 1 && story.vehicleStatesRequired === false);
}

export async function narrationCacheKey(
  page: Pick<StoredStoryPage, "title" | "text" | "mood" | "narrationDirection">,
  narrationGuide = "",
  version = NARRATION_CACHE_VERSION,
) {
  const content = JSON.stringify([version, page.title, page.text, narrationGuide, page.mood ?? "", page.narrationDirection ?? ""]);
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
    return `${version}:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  }
  // Tailscale can serve the private app over HTTP. This digest only identifies
  // a cache entry; it never signs a request or protects a capability.
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < content.length; index += 1) {
    first = Math.imul(first ^ content.charCodeAt(index), 0x01000193) >>> 0;
    second = Math.imul(second ^ content.charCodeAt(index), 0x85ebca6b) >>> 0;
  }
  return `${version}:local-${first.toString(16).padStart(8, "0")}${second.toString(16).padStart(8, "0")}`;
}

function isKnownStoryMode(value: unknown) {
  return value === undefined || value === "creation" || value === "sam-adventure";
}

function hasValidStoryModeCreation(story: {
  storyMode?: StoryMode;
  creationId?: string;
  creationType?: string;
  creationName?: string;
  drawingSummary?: string;
  physicalFeatures?: string[];
}) {
  if (!isKnownStoryMode(story.storyMode)) return false;
  if (story.storyMode === "sam-adventure") {
    return story.creationType === "NONE"
      && (story.creationId === undefined || story.creationId === "")
      && story.creationName === ""
      && story.drawingSummary === ""
      && Array.isArray(story.physicalFeatures)
      && story.physicalFeatures.length === 0;
  }
  return story.creationType !== "NONE";
}

function hasValidStoredStoryMode(story: Partial<StoredStory>) {
  return hasValidStoryModeCreation(story)
    && hasValidStoryDesignMetadata(story)
    && (story.storyMode !== "sam-adventure" || story.drawingDataUrl === "");
}

function isStoryLedgerEntry(value: unknown): value is StoryLedgerEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<StoryLedgerEntry>;
  return entry.version === 1
    && hasValidStoryModeCreation(entry)
    && typeof entry.id === "string"
    && entry.id.length > 0
    && entry.id.length <= 160
    && Number.isFinite(entry.completedAt)
    && Number(entry.completedAt) > 0
    && typeof entry.creationId === "string"
    && (entry.storyMode === "sam-adventure" ? entry.creationId === "" : entry.creationId.length > 0)
    && entry.creationId.length <= 160
    && typeof entry.creationName === "string"
    && entry.creationName.length <= 90
    && (entry.creationType === "VEHICLE"
      || entry.creationType === "CHARACTER"
      || entry.creationType === "STRUCTURE"
      || entry.creationType === "OTHER"
      || (entry.storyMode === "sam-adventure" && entry.creationType === "NONE"))
    && typeof entry.drawingSummary === "string"
    && entry.drawingSummary.length <= 320
    && Array.isArray(entry.physicalFeatures)
    && (entry.storyMode === "sam-adventure" ? entry.physicalFeatures.length === 0 : entry.physicalFeatures.length >= 3)
    && entry.physicalFeatures.length <= 5
    && entry.physicalFeatures.every((feature) => typeof feature === "string" && feature.length >= 3 && feature.length <= 100)
    && typeof entry.worldId === "string"
    && entry.worldId.length > 0
    && entry.worldId.length <= 80
    && typeof entry.worldName === "string"
    && entry.worldName.length > 0
    && entry.worldName.length <= 80
    && (entry.setting === undefined || Boolean(normalizeStorySetting(entry.setting)))
    && (entry.castNames === undefined || Boolean(normalizeStoryCastNames(entry.castNames)))
    && (entry.worldId !== ORIGINAL_WORLD_ID || (entry.setting?.kind === "original" && entry.setting.name === entry.worldName))
    && (entry.villainId === null || typeof entry.villainId === "string")
    && (entry.villainName === undefined || (typeof entry.villainName === "string" && entry.villainName.length <= 80))
    && (entry.supportingCharacterId === null || typeof entry.supportingCharacterId === "string")
    && typeof entry.summary === "string"
    && entry.summary.length >= 10
    && entry.summary.length <= 220
    && (entry.adventureFingerprint === undefined || isAdventureFingerprint(entry.adventureFingerprint))
    && (entry.companionTrait === undefined || (typeof entry.companionTrait === "string" && entry.companionTrait.length <= 80))
    && (entry.callbackUsed === undefined || (typeof entry.callbackUsed === "string" && entry.callbackUsed.length <= 180))
    && (entry.safeEndingHook === undefined || (typeof entry.safeEndingHook === "string" && entry.safeEndingHook.length <= 220))
    && (entry.intensity === undefined
      || entry.intensity === "MILD"
      || entry.intensity === "ADVENTURE"
      || entry.intensity === "THRILLING");
}

function isReusableVehicle(value: unknown): value is ReusableVehicle {
  if (!value || typeof value !== "object") return false;
  const vehicle = value as Partial<ReusableVehicle>;
  return vehicle.version === 1
    && typeof vehicle.creationId === "string"
    && vehicle.creationId.length > 0
    && vehicle.creationId.length <= 160
    && typeof vehicle.creationName === "string"
    && vehicle.creationName.length <= 90
    && typeof vehicle.drawingSummary === "string"
    && vehicle.drawingSummary.length <= 320
    && Array.isArray(vehicle.physicalFeatures)
    && vehicle.physicalFeatures.length >= 3
    && vehicle.physicalFeatures.length <= 5
    && vehicle.physicalFeatures.every((feature) => typeof feature === "string" && feature.length >= 3 && feature.length <= 100)
    && (vehicle.companionTrait === undefined || (typeof vehicle.companionTrait === "string" && vehicle.companionTrait.length <= 80))
    && isDataImage(vehicle.drawingDataUrl)
    && Number.isFinite(vehicle.updatedAt)
    && Number(vehicle.updatedAt) > 0;
}

export async function loadStoryLedger(): Promise<StoryLedgerEntry[]> {
  if (typeof indexedDB === "undefined") return [];
  try {
    await writeQueue.catch(() => undefined);
    const value = await runStoreRequest<unknown>("readonly", (store) => store.get(STORY_LEDGER_KEY));
    if (!Array.isArray(value)) return [];
    const entries = value.filter(isStoryLedgerEntry)
      .sort((left, right) => right.completedAt - left.completedAt).slice(0, MAX_LEDGER_ENTRIES);
    return await Promise.all(entries.map(async (entry) => {
      const feedback = await loadStoryFeedback(entry.id).catch(() => null);
      const rest = { ...entry };
      delete rest.feedback;
      return { ...rest, ...(feedback ? { feedback } : {}) };
    }));
  } catch {
    return [];
  }
}

// Feedback has its own key so an old tab's book autosave, later picture, or
// archive import cannot overwrite a parent's newer rating. Book IDs survive
// moving between Tonight and the shelf.
const feedbackKey = (id: string) => `story-feedback:${id}`;
export async function loadStoryFeedback(storyId: string): Promise<StoryFeedback | null> {
  if (typeof indexedDB === "undefined") return null;
  await writeQueue.catch(() => undefined);
  const record = await runStoreRequest<{ choice?: StoryFeedback } | undefined>("readonly", (store) => store.get(feedbackKey(storyId)));
  return record?.choice && STORY_FEEDBACK_VALUES.includes(record.choice) ? record.choice : null;
}

export function updateStoryFeedback(storyId: string, choice: StoryFeedback | null) {
  if (typeof indexedDB === "undefined") return Promise.reject(new StoryStorageUnavailableError("This browser cannot save story feedback."));
  if (!/^[a-z0-9_-]{1,160}$/iu.test(storyId) || (choice !== null && !STORY_FEEDBACK_VALUES.includes(choice))) {
    return Promise.reject(new StoryRecordInvalidError("That story feedback is incomplete."));
  }
  writeQueue = writeQueue.catch(() => undefined).then(async () => {
    // Keep a dated clear so an older Mac copy cannot resurrect a rating.
    await runStoreRequest("readwrite", (store) => store.put({ choice, updatedAt: Date.now() }, feedbackKey(storyId)));
  });
  return writeQueue;
}

const favoriteKey = (id: string) => `story-favorite:${id}`;
export async function loadBookPreferences(storyId: string): Promise<BookPreferences> {
  if (!isValidStoryId(storyId)) throw new StoryRecordInvalidError("The book ID is invalid.");
  await writeQueue.catch(() => undefined);
  const [feedback, favorite] = await Promise.all([
    runStoreRequest<BookPreferences["feedback"] | undefined>("readonly", (store) => store.get(feedbackKey(storyId))),
    runStoreRequest<BookPreferences["favorite"] | undefined>("readonly", (store) => store.get(favoriteKey(storyId))),
  ]);
  return normalizeBookPreferences({ feedback, favorite }) as BookPreferences;
}

export function updateStoryFavorite(storyId: string, value: boolean) {
  if (!isValidStoryId(storyId) || typeof value !== "boolean") return Promise.reject(new StoryRecordInvalidError("The favorite is invalid."));
  writeQueue = writeQueue.catch(() => undefined).then(() => runStoreRequest("readwrite", (store) => store.put({ value, updatedAt: Date.now() }, favoriteKey(storyId)))).then(() => undefined);
  return writeQueue;
}

/** Recover history for a saved book whose original ledger write was missed. */
export function feedbackHistoryFromStory(story: StoredStory): StoryLedgerEntry | null {
  const castNames = normalizeStoryCastNames(story.storyDesign?.cast.map(({ name }) => name));
  const entry = {
    version: 1, id: story.id, storyMode: story.storyMode, completedAt: story.archivedAt ?? story.updatedAt,
    creationId: story.storyMode === "sam-adventure" ? "" : story.creationId ?? story.id,
    creationName: story.creationName, creationType: story.creationType, drawingSummary: story.drawingSummary,
    physicalFeatures: story.physicalFeatures, worldId: story.worldId ?? story.scenario,
    worldName: story.worldName ?? story.scenario, villainId: story.badGuy,
    supportingCharacterId: story.supportingCharacterId === "none" ? null : story.supportingCharacterId ?? null,
    summary: story.ledgerSummary ?? `Story: ${story.title}`.slice(0, 220), intensity: story.intensity,
    ...(normalizeStorySetting(story.storyDesign?.setting) ? { setting: normalizeStorySetting(story.storyDesign?.setting) as StorySetting } : {}),
    ...(castNames ? { castNames } : {}),
    ...(isAdventureFingerprint(story.adventureFingerprint) ? { adventureFingerprint: story.adventureFingerprint } : {}),
  };
  return isStoryLedgerEntry(entry) ? entry : null;
}

export function recordCompletedStory(entry: StoryLedgerEntry) {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new StoryStorageUnavailableError("This browser cannot remember the adventure map."));
  }
  if (!isStoryLedgerEntry(entry)) return Promise.reject(new StoryRecordInvalidError("The adventure map entry is incomplete."));
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(async () => {
      const database = await openDatabase();
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction(STORE_NAME, "readwrite");
          const store = transaction.objectStore(STORE_NAME);
          const request = store.get(STORY_LEDGER_KEY);
          request.onsuccess = () => {
            const existing = Array.isArray(request.result)
              ? request.result.filter(isStoryLedgerEntry)
              : [];
            const previous = existing.find((item) => item.id === entry.id);
            const remembered = { ...entry, ...(entry.castNames === undefined && previous?.castNames ? { castNames: previous.castNames } : {}) };
            const next = [remembered, ...existing.filter((item) => item.id !== entry.id)]
              .sort((left, right) => right.completedAt - left.completedAt)
              .slice(0, MAX_LEDGER_ENTRIES);
            store.put(next, STORY_LEDGER_KEY);
          };
          request.onerror = () => reject(request.error ?? new Error("The adventure map could not be checked."));
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error ?? new Error("The adventure map could not be saved."));
          transaction.onabort = () => reject(transaction.error ?? new Error("The adventure map save was cancelled."));
        });
      } finally {
        database.close();
      }
    });
  return writeQueue;
}

export async function loadReusableVehicle(): Promise<ReusableVehicle | null> {
  if (typeof indexedDB === "undefined") return null;
  try {
    await writeQueue.catch(() => undefined);
    const value = await runStoreRequest<unknown>("readonly", (store) => store.get(REUSABLE_VEHICLE_KEY));
    return isReusableVehicle(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveReusableVehicle(vehicle: ReusableVehicle) {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new StoryStorageUnavailableError("This browser cannot remember the last vehicle."));
  }
  if (!isReusableVehicle(vehicle)) return Promise.reject(new StoryRecordInvalidError("The reusable vehicle is incomplete."));
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(() => runStoreRequest("readwrite", (store) => store.put(vehicle, REUSABLE_VEHICLE_KEY)))
    .then(() => undefined);
  return writeQueue;
}

export async function loadStoredStory() {
  if (typeof indexedDB === "undefined") return null;
  try {
    const story = await runStoreRequest<StoredStory | undefined>("readonly", (store) => store.get(CURRENT_STORY_KEY));
    if (!story || story.version !== 1 || story.pages.length !== 9 || !hasValidStoredStoryMode(story)) {
      if (story) await clearStoredStory(story.id);
      return null;
    }
    if (story.expiresAt > Date.now()) return story;

    const scrubbedStory = scrubExpiredArtPass(story);
    try {
      await saveStoredStory(scrubbedStory);
    } catch {
      // Keep the readable in-memory copy available even if this device cannot
      // durably commit the credential scrub on this visit.
    }
    return scrubbedStory;
  } catch {
    return null;
  }
}

export function saveStoredStory(story: StoredStory) {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new StoryStorageUnavailableError());
  }
  if (!hasValidStoredStoryMode(story)) return Promise.reject(new StoryRecordInvalidError("The story mode does not match its creation."));
  const normalizedStory = { ...story, ...storyDesignMetadata(story) };
  const storedStory = story.expiresAt <= Date.now() ? scrubExpiredArtPass(normalizedStory) : normalizedStory;
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(async () => {
      const database = await openDatabase();
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction(STORE_NAME, "readwrite");
          const store = transaction.objectStore(STORE_NAME);
          const archiveRequest = store.get(archiveKey(story.id));
          archiveRequest.onsuccess = () => {
            const currentRequest = store.get(CURRENT_STORY_KEY);
            currentRequest.onsuccess = () => {
              const current = currentRequest.result as StoredStory | undefined;
              if (archiveRequest.result) {
                // A stale tab must not recreate a current draft after it was moved to the shelf.
                if (current?.id === storedStory.id) store.delete(CURRENT_STORY_KEY);
                return;
              }
              if (current && current.id !== storedStory.id) {
                const currentArchiveRequest = store.get(archiveKey(current.id));
                currentArchiveRequest.onsuccess = () => {
                  // Moving on to a new draft must not erase narration cached for
                  // the old story when that same book is still on the shelf.
                  if (!currentArchiveRequest.result) deleteStoryNarrations(store, current.id);
                  store.put(storedStory, CURRENT_STORY_KEY);
                };
                currentArchiveRequest.onerror = () => reject(
                  currentArchiveRequest.error ?? new Error("The previous story shelf record could not be checked."),
                );
                return;
              }
              store.put(storedStory, CURRENT_STORY_KEY);
            };
            currentRequest.onerror = () => reject(currentRequest.error ?? new Error("The current story could not be checked."));
          };
          archiveRequest.onerror = () => reject(archiveRequest.error ?? new Error("The story shelf could not be checked."));
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error ?? new Error("The current story could not be saved."));
          transaction.onabort = () => reject(transaction.error ?? new Error("The current story save was cancelled."));
        });
      } finally {
        database.close();
      }
    });
  return writeQueue;
}

function isDataImage(value: unknown) {
  return typeof value === "string"
    && value.length <= 4_000_000
    && /^data:image\/(?:jpeg|png|webp);base64,/iu.test(value);
}

function isPendingPartialPage(value: unknown): value is StoredStoryPage {
  if (!value || typeof value !== "object") return false;
  const page = value as Partial<StoredStoryPage>;
  return typeof page.title === "string"
    && page.title.trim().length > 0
    && typeof page.text === "string"
    && page.text.trim().length > 0
    && typeof page.alt === "string"
    && typeof page.illustrationPrompt === "string"
    && page.illustrationPrompt.trim().length > 0
    && (page.image === undefined || isDataImage(page.image))
    && (page.illustrationStatus === undefined
      || page.illustrationStatus === "idle"
      || page.illustrationStatus === "loading"
      || page.illustrationStatus === "ready"
      || page.illustrationStatus === "error")
    && (page.illustrationError === undefined || typeof page.illustrationError === "string");
}

function isPendingPartialStory(
  value: unknown,
  expectedPageCount: number,
): value is PendingPartialStory {
  if (!value || typeof value !== "object") return false;
  const story = value as Partial<PendingPartialStory>;
  return hasValidStoryModeCreation(story)
    && hasValidStoryDesignMetadata(story)
    && typeof story.title === "string"
    && story.title.trim().length > 0
    && typeof story.creationName === "string"
    && (story.storyMode === "sam-adventure" || story.creationName.trim().length > 0)
    && typeof story.drawingSummary === "string"
    && (story.storyMode === "sam-adventure" || story.drawingSummary.trim().length > 0)
    && typeof story.visualBible === "string"
    && story.visualBible.trim().length > 0
    && typeof story.moral === "string"
    && story.moral.length <= 320
    && (story.safeEndingHook === undefined
      || (typeof story.safeEndingHook === "string" && story.safeEndingHook.length <= 220))
    && (story.intensity === undefined
      || story.intensity === "MILD"
      || story.intensity === "ADVENTURE"
      || story.intensity === "THRILLING")
    && Array.isArray(story.pages)
    && story.pages.length === expectedPageCount
    && story.pages.every(isPendingPartialPage);
}

function hasValidPendingCheckpoint(job: Partial<PendingStoryJob>) {
  const hasCursor = job.streamCursor !== undefined;
  const hasRevision = job.partialRevision !== undefined;
  if (hasCursor !== hasRevision) return false;
  if (!hasCursor) {
    return job.partialStoryId === undefined
      && job.partialStory === undefined
      && job.provisionalArtToken === undefined
      && job.partialArtExpiresAt === undefined
      && job.partialPageOneAnchorToken === undefined;
  }
  if (!Number.isSafeInteger(job.streamCursor) || Number(job.streamCursor) < 0) return false;
  if (job.partialRevision !== 0 && job.partialRevision !== 1 && job.partialRevision !== 2) return false;
  if (job.partialRevision === 0) {
    return job.partialStoryId === undefined
      && job.partialStory === undefined
      && job.provisionalArtToken === undefined
      && job.partialArtExpiresAt === undefined
      && job.partialPageOneAnchorToken === undefined;
  }
  if (typeof job.partialStoryId !== "string"
    || job.partialStoryId.length === 0
    || job.partialStoryId.length > 160
    || !/^[a-z0-9_-]+$/iu.test(job.partialStoryId)
    || !isPendingPartialStory(job.partialStory, job.partialRevision)
    || (job.storyMode ?? "creation") !== (job.partialStory?.storyMode ?? "creation")
    || typeof job.provisionalArtToken !== "string"
    || job.provisionalArtToken.length === 0
    || job.provisionalArtToken.length > 120_000
    || !Number.isFinite(job.partialArtExpiresAt)
    || Number(job.partialArtExpiresAt) <= 0
    || (job.partialPageOneAnchorToken !== undefined
      && (typeof job.partialPageOneAnchorToken !== "string"
        || job.partialPageOneAnchorToken.length === 0
        || job.partialPageOneAnchorToken.length > 4_096))) return false;

  const firstPagePainted = Boolean(job.partialStory?.pages[0]?.image);
  const laterPagePainted = Boolean(job.partialStory?.pages.slice(1).some((page) => page.image));
  if (Boolean(job.partialPageOneAnchorToken) !== firstPagePainted) return false;
  if (laterPagePainted && !firstPagePainted) return false;
  return true;
}

function isPendingStoryJob(value: unknown): value is PendingStoryJob {
  if (!value || typeof value !== "object") return false;
  const job = value as Partial<PendingStoryJob>;
  return job.version === 1
    && parseStoryPreferences(job) !== null
    && isKnownStoryMode(job.storyMode)
    && (job.storyProvider === undefined || ["sol6", "sol", "astra", "claude", "openai"].includes(job.storyProvider))
    && (job.storyReasoningEffort === undefined || ["low", "medium"].includes(job.storyReasoningEffort))
    && typeof job.requestId === "string"
    && job.requestId.length > 0
    && typeof job.requestFingerprint === "string"
    && job.requestFingerprint.length > 0
    && (job.jobToken === undefined || (typeof job.jobToken === "string" && job.jobToken.length > 0))
    && Number.isFinite(job.startedAt)
    && Number.isFinite(job.updatedAt)
    && Number(job.startedAt) > 0
    && Number(job.updatedAt) >= Number(job.startedAt)
    && typeof job.planningDrawingDataUrl === "string"
    && (job.storyMode === "sam-adventure" ? job.planningDrawingDataUrl === "" : job.planningDrawingDataUrl.startsWith("data:image/"))
    && typeof job.artDrawingDataUrl === "string"
    && (job.storyMode === "sam-adventure" ? job.artDrawingDataUrl === "" : job.artDrawingDataUrl.startsWith("data:image/"))
    && typeof job.drawingHint === "string"
    && (job.storyMode !== "sam-adventure" || (job.drawingHint === ""
      && (job.creationId === undefined || job.creationId === "")
      && job.continuationMode !== "same-vehicle"))
    && typeof job.scenario === "string"
    && job.scenario.length > 0
    && (job.badGuy === null || typeof job.badGuy === "string")
    && Array.isArray(job.interests)
    && job.interests.length <= 2
    && job.interests.every((interest) => typeof interest === "string")
    && (job.recentAdventures === undefined
      || (Array.isArray(job.recentAdventures)
        && job.recentAdventures.length <= 20
        && job.recentAdventures.every(isStoryLedgerEntry)))
    && (job.continuationMode === undefined
      || job.continuationMode === "fresh"
      || job.continuationMode === "same-vehicle"
      || job.continuationMode === "same-world")
    && (job.supportingCharacter === undefined || typeof job.supportingCharacter === "string")
    && (job.creationId === undefined || (typeof job.creationId === "string" && job.creationId.length <= 160))
    && (job.readingLevel === "age-6" || job.readingLevel === "age-7-9")
    && (job.intensity === undefined
      || job.intensity === "MILD"
      || job.intensity === "ADVENTURE"
      || job.intensity === "THRILLING")
    && (job.localPreparation === undefined || (Boolean(job.localPreparation)
      && /^[a-f0-9]{64}$/u.test(job.localPreparation.capability ?? "")
      && (job.localPreparation.storyId === undefined || /^[a-z0-9_-]{1,160}$/iu.test(job.localPreparation.storyId))
      && (job.localPreparation.jobId === undefined || /^[a-z0-9_-]{1,160}$/iu.test(job.localPreparation.jobId))
      && (job.localPreparation.status === undefined || ["queued", "running", "awaiting-review", "complete", "failed", "needs-attention", "cancelled"].includes(job.localPreparation.status))
      && (job.localPreparation.reviewRevision === undefined || [0, 1].includes(job.localPreparation.reviewRevision))
      && (job.localPreparation.canSimplify === undefined || typeof job.localPreparation.canSimplify === "boolean")
      && (job.localPreparation.expiresAt === undefined || Number.isFinite(job.localPreparation.expiresAt))))
    && hasValidPendingCheckpoint(job);
}

function pendingPageIdentity(page: StoredStoryPage | undefined) {
  return page
    ? [page.title, page.text, page.alt, page.illustrationPrompt ?? ""].join("\u001f")
    : "";
}

function mergePartialStoryArtwork(
  existing: PendingStoryJob,
  incoming: PendingStoryJob,
): PendingPartialStory | undefined {
  if (!incoming.partialStory) return existing.partialStory;
  if (!existing.partialStory
    || existing.partialStoryId !== incoming.partialStoryId) return incoming.partialStory;
  return {
    ...incoming.partialStory,
    pages: incoming.partialStory.pages.map((page, index) => {
      const previousPage = existing.partialStory?.pages[index];
      if (page.image
        || !previousPage?.image
        || pendingPageIdentity(page) !== pendingPageIdentity(previousPage)) return page;
      return {
        ...page,
        image: previousPage.image,
        illustrationStatus: "ready" as const,
        illustrationError: undefined,
      };
    }),
  };
}

export function mergePendingStoryJob(existing: PendingStoryJob | undefined, incoming: PendingStoryJob) {
  if (!existing || existing.requestId !== incoming.requestId) return incoming;
  // A new prose pass starts its own cursor at zero. Comparing it against the
  // previous pass's cursor would read as a regression and pin this device to a
  // job pass the server has already moved on from, which makes every later poll
  // relaunch the same work. Only compare progress within one pass.
  const samePass = existing.passId !== undefined
    && incoming.passId !== undefined
    && existing.passId === incoming.passId;
  const existingHasProgress = samePass
    && existing.streamCursor !== undefined
    && existing.partialRevision !== undefined;
  const incomingHasProgress = incoming.streamCursor !== undefined && incoming.partialRevision !== undefined;
  const incomingRegresses = existingHasProgress && (!incomingHasProgress
    || Number(incoming.streamCursor) < Number(existing.streamCursor)
    || Number(incoming.partialRevision) < Number(existing.partialRevision));
  if (incomingRegresses) {
    return {
      ...incoming,
      jobToken: existing.jobToken,
      streamCursor: existing.streamCursor,
      partialRevision: existing.partialRevision,
      partialStoryId: existing.partialStoryId,
      partialStory: existing.partialStory,
      provisionalArtToken: existing.provisionalArtToken,
      partialArtExpiresAt: existing.partialArtExpiresAt,
      partialPageOneAnchorToken: existing.partialPageOneAnchorToken,
      startedAt: existing.startedAt,
      updatedAt: Math.max(existing.updatedAt, incoming.updatedAt),
    };
  }

  const partialStory = mergePartialStoryArtwork(existing, incoming);
  const samePartialStory = Boolean(partialStory
    && existing.partialStoryId
    && existing.partialStoryId === incoming.partialStoryId);
  const merged: PendingStoryJob = {
    ...existing,
    ...incoming,
    startedAt: existing.startedAt,
    updatedAt: Math.max(existing.updatedAt, incoming.updatedAt),
    ...(partialStory ? { partialStory } : {}),
  };
  if (samePartialStory
    && !incoming.partialPageOneAnchorToken
    && partialStory?.pages[0]?.image) {
    merged.partialPageOneAnchorToken = existing.partialPageOneAnchorToken;
  } else if (existing.partialStoryId !== incoming.partialStoryId) {
    delete merged.partialPageOneAnchorToken;
  }
  return merged;
}

function pendingStoryJobAge(job: PendingStoryJob, now: number) {
  return Math.max(0, now - job.startedAt);
}

export function isPendingStoryJobExpired(job: PendingStoryJob, now = Date.now()) {
  if (job.localPreparation) return now >= (job.localPreparation.expiresAt ?? job.startedAt + 7 * 24 * 60 * 60 * 1000);
  return Boolean(job.jobToken)
    && !job.partialStory
    && pendingStoryJobAge(job, now) >= PENDING_STORY_JOB_TTL_MS;
}

export function getPendingStoryResumeDisposition(
  job: PendingStoryJob,
  visible: boolean,
  now = Date.now(),
): PendingStoryResumeDisposition {
  if (job.localPreparation) {
    if (isPendingStoryJobExpired(job, now)) return "expired";
    if (["failed", "needs-attention", "cancelled"].includes(job.localPreparation.status ?? "")) return "manual";
    return visible ? "auto" : "wait-until-visible";
  }
  const stale = pendingStoryJobAge(job, now) >= PENDING_STORY_JOB_TTL_MS;
  if (stale && job.partialStory) return "manual";
  if (job.jobToken && stale) return "expired";
  if (!job.jobToken && stale) return "manual";
  return visible ? "auto" : "wait-until-visible";
}

export async function loadPendingStoryJob() {
  if (typeof indexedDB === "undefined") {
    throw new StoryStorageUnavailableError("This browser cannot resume a story that is still being made.");
  }
  await writeQueue.catch(() => undefined);
  const job = await runStoreRequest<PendingStoryJob | undefined>("readonly", (store) => store.get(PENDING_STORY_KEY));
  if (!job) return null;
  if (isPendingStoryJob(job)) {
    if (!isPendingStoryJobExpired(job)) return job;
    await clearPendingStoryJob(job.requestId);
    return null;
  }
  await clearPendingStoryJob();
  return null;
}

export function savePendingStoryJob(job: PendingStoryJob) {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new StoryStorageUnavailableError("This browser cannot save a story that is still being made."));
  }
  if (!isPendingStoryJob(job)) {
    return Promise.reject(new StoryRecordInvalidError());
  }
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(async () => {
      const database = await openDatabase();
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction(STORE_NAME, "readwrite");
          const store = transaction.objectStore(STORE_NAME);
          const readRequest = store.get(PENDING_STORY_KEY);
          readRequest.onsuccess = () => {
            const existing = isPendingStoryJob(readRequest.result) ? readRequest.result : undefined;
            const merged = mergePendingStoryJob(existing, job);
            if (!isPendingStoryJob(merged)) {
              transaction.abort();
              reject(new Error("The pending story checkpoint could not be merged safely."));
              return;
            }
            const writeRequest = store.put(merged, PENDING_STORY_KEY);
            writeRequest.onerror = () => reject(
              writeRequest.error ?? new Error("The pending story checkpoint could not be saved."),
            );
          };
          readRequest.onerror = () => reject(
            readRequest.error ?? new Error("Saved story progress could not be checked."),
          );
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(
            transaction.error ?? new Error("The pending story checkpoint transaction failed."),
          );
          transaction.onabort = () => reject(
            transaction.error ?? new Error("The pending story checkpoint transaction was cancelled."),
          );
        });
      } finally {
        database.close();
      }
    });
  return writeQueue;
}

export async function savePendingStoryPageArtwork(
  requestId: string,
  pageNumber: number,
  imageDataUrl: string,
  pageOneAnchorToken?: string,
): Promise<PendingStoryJob | null> {
  if (typeof indexedDB === "undefined") {
    throw new StoryStorageUnavailableError("This browser cannot save a picture for the story still being made.");
  }
  if (typeof requestId !== "string"
    || requestId.length === 0
    || !Number.isInteger(pageNumber)
    || pageNumber < 1
    || pageNumber > 2
    || !isDataImage(imageDataUrl)
    || (pageOneAnchorToken !== undefined
      && (typeof pageOneAnchorToken !== "string"
        || pageOneAnchorToken.length === 0
        || pageOneAnchorToken.length > 4_096))) {
    throw new Error("The pending page picture is incomplete.");
  }

  let savedJob: PendingStoryJob | null = null;
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(async () => {
      const database = await openDatabase();
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction(STORE_NAME, "readwrite");
          const store = transaction.objectStore(STORE_NAME);
          const readRequest = store.get(PENDING_STORY_KEY);
          readRequest.onsuccess = () => {
            const pending = readRequest.result;
            if (!isPendingStoryJob(pending)
              || pending.requestId !== requestId
              || !pending.partialStory
              || pageNumber > pending.partialStory.pages.length
              || (pageNumber === 1 && !pageOneAnchorToken)
              || (pageNumber > 1 && !pending.partialPageOneAnchorToken)) return;
            const nextPages = pending.partialStory.pages.map((page, index) => index === pageNumber - 1
              ? {
                  ...page,
                  image: imageDataUrl,
                  illustrationStatus: "ready" as const,
                  illustrationError: undefined,
                }
              : page);
            const nextJob: PendingStoryJob = {
              ...pending,
              partialStory: { ...pending.partialStory, pages: nextPages },
              ...(pageNumber === 1 ? { partialPageOneAnchorToken: pageOneAnchorToken } : {}),
              updatedAt: Math.max(Date.now(), pending.updatedAt),
            };
            if (!isPendingStoryJob(nextJob)) {
              transaction.abort();
              reject(new Error("The pending page picture did not match its story checkpoint."));
              return;
            }
            const writeRequest = store.put(nextJob, PENDING_STORY_KEY);
            writeRequest.onsuccess = () => { savedJob = nextJob; };
            writeRequest.onerror = () => reject(
              writeRequest.error ?? new Error("The pending page picture could not be saved."),
            );
          };
          readRequest.onerror = () => reject(
            readRequest.error ?? new Error("Pending story progress could not be checked for its picture."),
          );
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(
            transaction.error ?? new Error("The pending page picture transaction failed."),
          );
          transaction.onabort = () => reject(
            transaction.error ?? new Error("The pending page picture transaction was cancelled."),
          );
        });
      } finally {
        database.close();
      }
    });
  await writeQueue;
  return savedJob;
}

export async function clearPendingStoryJob(expectedRequestId?: string) {
  if (typeof indexedDB === "undefined") {
    throw new StoryStorageUnavailableError("This browser cannot clear its pending story progress.");
  }
  let deleted = false;
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(async () => {
      const database = await openDatabase();
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction(STORE_NAME, "readwrite");
          const store = transaction.objectStore(STORE_NAME);
          const request = store.get(PENDING_STORY_KEY);
          request.onsuccess = () => {
            const pending = request.result as PendingStoryJob | undefined;
            if (!pending || (expectedRequestId && pending.requestId !== expectedRequestId)) return;
            const deleteRequest = store.delete(PENDING_STORY_KEY);
            deleteRequest.onsuccess = () => { deleted = true; };
          };
          request.onerror = () => reject(request.error ?? new Error("Pending story progress could not be checked."));
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error ?? new Error("Pending story progress could not be cleared."));
          transaction.onabort = () => reject(transaction.error ?? new Error("Pending story progress clear was cancelled."));
        });
      } finally {
        database.close();
      }
    });
  await writeQueue;
  return deleted;
}

function archiveKey(storyId: string) {
  return `${ARCHIVE_KEY_PREFIX}${storyId}`;
}

function archiveSummaryKey(storyId: string) {
  return `${ARCHIVE_SUMMARY_KEY_PREFIX}${storyId}`;
}

function narrationKey(storyId: string, pageNumber: number) {
  return `${NARRATION_KEY_PREFIX}${storyId}:${pageNumber}`;
}

function isValidStoryId(storyId: string) {
  return typeof storyId === "string"
    && storyId.length > 0
    && storyId.length <= 160
    && /^[a-z0-9_-]+$/iu.test(storyId);
}

function isValidPageNumber(pageNumber: number) {
  return Number.isInteger(pageNumber) && pageNumber >= 1 && pageNumber <= 9;
}

function isStoredPageNarration(
  value: unknown,
  storyId: string,
  pageNumber: number,
): value is StoredPageNarration {
  if (!value || typeof value !== "object") return false;
  const narration = value as Partial<StoredPageNarration>;
  return narration.version === 1
    && narration.storyId === storyId
    && narration.pageNumber === pageNumber
    && (narration.cacheKey === undefined || (typeof narration.cacheKey === "string" && narration.cacheKey.length <= 160))
    && narration.contentType === "audio/mpeg"
    && narration.audioData instanceof ArrayBuffer
    && narration.audioData.byteLength >= 100
    && narration.audioData.byteLength <= MAX_STORED_NARRATION_BYTES
    && narration.byteLength === narration.audioData.byteLength
    && Number.isFinite(narration.createdAt)
    && Number(narration.createdAt) > 0;
}

function deleteStoryNarrations(store: IDBObjectStore, storyId: string) {
  if (!isValidStoryId(storyId)) return;
  store.delete(`${NARRATION_POSITION_KEY_PREFIX}${storyId}`);
  for (let pageNumber = 1; pageNumber <= 9; pageNumber += 1) {
    store.delete(narrationKey(storyId, pageNumber));
  }
}

export async function loadStoredPageNarration(
  storyId: string,
  pageNumber: number,
  cacheKey?: string,
  allowLegacy = false,
) {
  if (typeof indexedDB === "undefined" || !isValidStoryId(storyId) || !isValidPageNumber(pageNumber)) {
    return null;
  }
  try {
    await writeQueue.catch(() => undefined);
    const narration = await runStoreRequest<StoredPageNarration | undefined>(
      "readonly",
      (store) => store.get(narrationKey(storyId, pageNumber)),
    );
    if (isStoredPageNarration(narration, storyId, pageNumber)) {
      return !cacheKey || narration.cacheKey === cacheKey || (allowLegacy && narration.cacheKey === undefined)
        ? narration : null;
    }
    if (narration) await clearStoredPageNarration(storyId, pageNumber);
    return null;
  } catch {
    return null;
  }
}

export function saveStoredPageNarration({
  storyId,
  pageNumber,
  audioData,
  cacheKey,
  contentType = "audio/mpeg",
  createdAt = Date.now(),
}: {
  storyId: string;
  pageNumber: number;
  audioData: ArrayBuffer;
  cacheKey?: string;
  contentType?: string;
  createdAt?: number;
}) {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new StoryStorageUnavailableError("This browser cannot save live narration."));
  }
  if (!isValidStoryId(storyId)
    || !isValidPageNumber(pageNumber)
    || !(audioData instanceof ArrayBuffer)
    || audioData.byteLength < 100
    || audioData.byteLength > MAX_STORED_NARRATION_BYTES
    || (cacheKey !== undefined && (typeof cacheKey !== "string" || cacheKey.length > 160))
    || contentType !== "audio/mpeg"
    || !Number.isFinite(createdAt)
    || createdAt <= 0) {
    return Promise.reject(new Error("The page narration record is incomplete."));
  }
  const narration: StoredPageNarration = {
    version: 1,
    storyId,
    pageNumber,
    audioData,
    ...(cacheKey ? { cacheKey } : {}),
    contentType: "audio/mpeg",
    byteLength: audioData.byteLength,
    createdAt,
  };
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(async () => {
      await runStoreRequest(
        "readwrite",
        (store) => store.put(narration, narrationKey(storyId, pageNumber)),
      );
    });
  return writeQueue;
}

function isNarrationPosition(value: unknown, storyId: string): value is StoredNarrationPosition {
  if (!value || typeof value !== "object") return false;
  const position = value as Partial<StoredNarrationPosition>;
  return position.storyId === storyId && isValidStoryId(storyId)
    && isValidPageNumber(Number(position.pageNumber))
    && Number.isFinite(position.seconds) && Number(position.seconds) >= 0 && Number(position.seconds) <= 3600
    && (position.textOffset === undefined || (Number.isSafeInteger(position.textOffset) && position.textOffset >= 0 && position.textOffset <= 10000))
    && typeof position.cacheKey === "string" && position.cacheKey.length > 0 && position.cacheKey.length <= 160
    && Number.isFinite(position.updatedAt) && Number(position.updatedAt) > 0;
}

export async function loadNarrationPosition(storyId: string): Promise<StoredNarrationPosition | null> {
  if (typeof indexedDB === "undefined" || !isValidStoryId(storyId)) return null;
  try {
    await writeQueue.catch(() => undefined);
    const value = await runStoreRequest<unknown>("readonly", (store) => store.get(`${NARRATION_POSITION_KEY_PREFIX}${storyId}`));
    return isNarrationPosition(value, storyId) ? value : null;
  } catch { return null; }
}

export function saveNarrationPosition(position: StoredNarrationPosition) {
  if (typeof indexedDB === "undefined" || !isNarrationPosition(position, position.storyId)) return Promise.resolve();
  writeQueue = writeQueue.catch(() => undefined).then(() => runStoreRequest("readwrite",
    (store) => store.put(position, `${NARRATION_POSITION_KEY_PREFIX}${position.storyId}`))).then(() => undefined);
  return writeQueue;
}

export function clearNarrationPosition(storyId: string) {
  if (typeof indexedDB === "undefined" || !isValidStoryId(storyId)) return Promise.resolve();
  writeQueue = writeQueue.catch(() => undefined).then(() => runStoreRequest("readwrite",
    (store) => store.delete(`${NARRATION_POSITION_KEY_PREFIX}${storyId}`))).then(() => undefined);
  return writeQueue;
}

export async function clearStoredPageNarration(storyId: string, pageNumber: number) {
  if (typeof indexedDB === "undefined" || !isValidStoryId(storyId) || !isValidPageNumber(pageNumber)) {
    return false;
  }
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(async () => {
      await runStoreRequest(
        "readwrite",
        (store) => store.delete(narrationKey(storyId, pageNumber)),
      );
    });
  try {
    await writeQueue;
    return true;
  } catch {
    return false;
  }
}

export async function clearStoredPageNarrations(storyId: string) {
  if (typeof indexedDB === "undefined" || !isValidStoryId(storyId)) return false;
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(async () => {
      const database = await openDatabase();
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction(STORE_NAME, "readwrite");
          deleteStoryNarrations(transaction.objectStore(STORE_NAME), storyId);
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error ?? new Error("Saved narration could not be cleared."));
          transaction.onabort = () => reject(transaction.error ?? new Error("Saved narration clear was cancelled."));
        });
      } finally {
        database.close();
      }
    });
  try {
    await writeQueue;
    return true;
  } catch {
    return false;
  }
}

function archiveSummaryRange() {
  return IDBKeyRange.bound(ARCHIVE_SUMMARY_KEY_PREFIX, `${ARCHIVE_SUMMARY_KEY_PREFIX}\uffff`);
}

function archiveRange() {
  return IDBKeyRange.bound(ARCHIVE_KEY_PREFIX, `${ARCHIVE_KEY_PREFIX}\uffff`);
}

function isStoredStory(value: unknown, expectedId?: string): value is StoredStory {
  if (!value || typeof value !== "object") return false;
  const story = value as Partial<StoredStory>;
  return story.version === 1
    && hasValidStoredStoryMode(story)
    && typeof story.id === "string"
    && story.id.length > 0
    && (!expectedId || story.id === expectedId)
    && (story.sourceRequestId === undefined || typeof story.sourceRequestId === "string")
    && typeof story.title === "string"
    && typeof story.creationName === "string"
    && typeof story.scenario === "string"
    && (story.safeEndingHook === undefined || typeof story.safeEndingHook === "string")
    && (story.intensity === undefined
      || story.intensity === "MILD"
      || story.intensity === "ADVENTURE"
      || story.intensity === "THRILLING")
    && Number.isFinite(story.expiresAt)
    && Number.isFinite(story.updatedAt)
    && Array.isArray(story.pages)
    && story.pages.length === 9
    && story.pages.every((page) => Boolean(page) && typeof page === "object");
}

function isArchivedStorySummary(value: unknown): value is ArchivedStorySummary {
  if (!value || typeof value !== "object") return false;
  const summary = value as Partial<ArchivedStorySummary>;
  return summary.version === 1
    && isKnownStoryMode(summary.storyMode)
    && typeof summary.id === "string"
    && summary.id.length > 0
    && (summary.coverImage === undefined || typeof summary.coverImage === "string")
    && (summary.safeEndingHook === undefined || typeof summary.safeEndingHook === "string")
    && (summary.intensity === undefined
      || summary.intensity === "MILD"
      || summary.intensity === "ADVENTURE"
      || summary.intensity === "THRILLING")
    && Number.isFinite(summary.archivedAt);
}

function createArchiveSummary(story: StoredStory, archivedAt: number): ArchivedStorySummary {
  return {
    version: 1,
    id: story.id,
    title: story.title,
    ...(story.storyMode ? { storyMode: story.storyMode } : {}),
    creationName: story.creationName,
    scenario: story.scenario,
    readingLevel: story.readingLevel,
    intensity: story.intensity,
    safeEndingHook: story.safeEndingHook,
    pictureCount: story.pages.filter((page) => Boolean(page.image)).length,
    coverImage: story.coverImage || story.pages[0]?.image,
    archivedAt,
    updatedAt: story.updatedAt,
  };
}

function scrubExpiredArtPass(story: StoredStory): StoredStory {
  // narrationToken is intentionally untouched here.
  return {
    ...story,
    drawingDataUrl: "",
    artToken: "",
    pageOneAnchorToken: "",
    pages: story.pages.map((page) => page.image ? {
      ...page,
      illustrationStatus: "ready" as const,
      illustrationError: undefined,
    } : {
      ...page,
      illustrationStatus: "error" as const,
      illustrationError: "This picture wasn’t finished before its art pass ended.",
    }),
  };
}

function prepareArchivedStory(story: StoredStory, archivedAt: number): StoredStory {
  const pictureCount = story.pages.filter((page) => Boolean(page.image)).length;
  const artPassExpired = story.expiresAt <= Date.now();
  const shouldScrubArtPass = pictureCount === story.pages.length || artPassExpired;
  const preparedStory = artPassExpired ? scrubExpiredArtPass(story) : story;
  return {
    ...preparedStory,
    archivedAt,
    drawingDataUrl: shouldScrubArtPass ? "" : preparedStory.drawingDataUrl,
    artToken: shouldScrubArtPass ? "" : preparedStory.artToken,
    pageOneAnchorToken: shouldScrubArtPass ? "" : preparedStory.pageOneAnchorToken,
  };
}

function mergeArchivedStory(existing: StoredStory, incoming: StoredStory) {
  return {
    ...incoming,
    moral: incoming.moral || existing.moral,
    coverImage: incoming.coverImage || incoming.pages[0]?.image || existing.coverImage || existing.pages[0]?.image,
    drawingDataUrl: incoming.drawingDataUrl || existing.drawingDataUrl,
    artToken: incoming.artToken || existing.artToken,
    pageOneAnchorToken: incoming.pageOneAnchorToken || existing.pageOneAnchorToken,
    pages: incoming.pages.map((page, index) => {
      const existingPage = existing.pages[index];
      if (page.image || !existingPage?.image) return page;
      return {
        ...page,
        image: existingPage.image,
        illustrationStatus: "ready" as const,
        illustrationError: undefined,
      };
    }),
    updatedAt: Math.max(existing.updatedAt, incoming.updatedAt),
  };
}

async function reconcileArchivedRecords() {
  const database = await openDatabase();
  try {
    return await new Promise<ArchivedStorySummary[]>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      const summaryRecordsRequest = store.getAll(archiveSummaryRange());
      const summaryKeysRequest = store.getAllKeys(archiveSummaryRange());
      const requests = [summaryRecordsRequest, summaryKeysRequest];
      let completedRequests = 0;
      let reconciled: ArchivedStorySummary[] = [];
      let settled = false;

      const fail = (error: Error) => {
        if (settled) return;
        settled = true;
        reject(error);
        try { transaction.abort(); } catch { /* The transaction may already be finishing. */ }
      };

      const reconcile = () => {
        const summaryRecords = summaryRecordsRequest.result as unknown[];
        const summaryKeys = summaryKeysRequest.result;
        const validSummaryById = new Map<string, ArchivedStorySummary>();
        const validStoryIds = new Set<string>();

        for (let index = 0; index < summaryRecords.length; index += 1) {
          const key = String(summaryKeys[index]);
          const summary = summaryRecords[index];
          if (isArchivedStorySummary(summary) && key === archiveSummaryKey(summary.id)) {
            validSummaryById.set(summary.id, summary);
          }
        }

        // A cursor clones at most one image-heavy story at a time. Loading every
        // archived page into one array can exhaust mobile Safari's memory.
        const archiveCursorRequest = store.openCursor(archiveRange());
        archiveCursorRequest.onsuccess = () => {
          const cursor = archiveCursorRequest.result;
          if (!cursor) {
            for (let index = 0; index < summaryRecords.length; index += 1) {
              const key = summaryKeys[index];
              const keyText = String(key);
              const storyId = keyText.startsWith(ARCHIVE_SUMMARY_KEY_PREFIX)
                ? keyText.slice(ARCHIVE_SUMMARY_KEY_PREFIX.length)
                : "";
              // A valid full record above has already queued a fresh summary at this key.
              if (!storyId || !validStoryIds.has(storyId)) store.delete(key);
            }
            reconciled = reconciled.sort((left, right) => right.archivedAt - left.archivedAt);
            return;
          }

          const key = String(cursor.key);
          const storyId = key.startsWith(ARCHIVE_KEY_PREFIX) ? key.slice(ARCHIVE_KEY_PREFIX.length) : "";
          const story = cursor.value as unknown;
          if (!storyId || !isStoredStory(story, storyId)) {
            cursor.delete();
            if (storyId) store.delete(archiveSummaryKey(storyId));
            cursor.continue();
            return;
          }

          const priorSummary = validSummaryById.get(story.id);
          const archivedAt = Number.isFinite(story.archivedAt)
            ? Number(story.archivedAt)
            : priorSummary?.archivedAt ?? Date.now();
          const preparedStory = prepareArchivedStory(story, archivedAt);
          const refreshedSummary = createArchiveSummary(preparedStory, archivedAt);
          const pagesChanged = preparedStory.pages.some((page, pageIndex) => {
            const priorPage = story.pages[pageIndex];
            return page.illustrationStatus !== priorPage.illustrationStatus
              || page.illustrationError !== priorPage.illustrationError;
          });
          if (story.archivedAt !== archivedAt
            || preparedStory.drawingDataUrl !== story.drawingDataUrl
            || preparedStory.artToken !== story.artToken
            || preparedStory.pageOneAnchorToken !== story.pageOneAnchorToken
            || pagesChanged) {
            store.put(preparedStory, archiveKey(story.id));
          }
          store.put(refreshedSummary, archiveSummaryKey(story.id));
          validStoryIds.add(story.id);
          reconciled.push(refreshedSummary);
          cursor.continue();
        };
        archiveCursorRequest.onerror = () => fail(archiveCursorRequest.error ?? new Error("The story shelf could not be checked."));
      };

      for (const request of requests) {
        request.onsuccess = () => {
          completedRequests += 1;
          if (completedRequests === requests.length) reconcile();
        };
        request.onerror = () => fail(request.error ?? new Error("The story shelf could not be checked."));
      }
      transaction.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(reconciled);
      };
      transaction.onerror = () => fail(transaction.error ?? new Error("The story shelf could not be refreshed."));
      transaction.onabort = () => fail(transaction.error ?? new Error("The story shelf refresh was cancelled."));
    });
  } finally {
    database.close();
  }
}

export async function listArchivedStorySummaries() {
  if (typeof indexedDB === "undefined") return [];
  let summaries: ArchivedStorySummary[] = [];
  try {
    writeQueue = writeQueue
      .catch(() => undefined)
      .then(async () => { summaries = await reconcileArchivedRecords(); });
    await writeQueue;
    return summaries;
  } catch {
    return [];
  }
}

export async function loadArchivedStory(storyId: string) {
  if (typeof indexedDB === "undefined") return null;
  try {
    await writeQueue.catch(() => undefined);
    const story = await runStoreRequest<StoredStory | undefined>("readonly", (store) => store.get(archiveKey(storyId)));
    if (!story || story.version !== 1 || story.id !== storyId || story.pages.length !== 9 || !hasValidStoredStoryMode(story)) return null;
    if (story.expiresAt <= Date.now() && (story.artToken || story.drawingDataUrl || story.pages.some((page) => !page.image && page.illustrationStatus !== "error"))) {
      const summary = await saveArchivedStory(story);
      const scrubbed = await runStoreRequest<StoredStory | undefined>("readonly", (store) => store.get(archiveKey(summary.id)));
      return scrubbed ?? null;
    }
    return story;
  } catch {
    return null;
  }
}

export async function archiveStoredStory(story: StoredStory): Promise<ArchivedStorySummary> {
  if (typeof indexedDB === "undefined") throw new Error("This browser cannot save a story shelf.");
  if (!hasValidStoredStoryMode(story)) throw new StoryRecordInvalidError("The story mode does not match its creation.");
  story = { ...story, ...storyDesignMetadata(story) };
  let savedSummary: ArchivedStorySummary | null = null;
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(async () => {
      const database = await openDatabase();
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction(STORE_NAME, "readwrite");
          const store = transaction.objectStore(STORE_NAME);
          let rejected = false;
          const fail = (error: Error) => {
            if (rejected) return;
            rejected = true;
            reject(error);
            try { transaction.abort(); } catch { /* The transaction may already be finishing. */ }
          };
          const existingRequest = store.get(archiveKey(story.id));
          existingRequest.onsuccess = () => {
            const existingValue = existingRequest.result as unknown;
            const existing = isStoredStory(existingValue, story.id) ? existingValue : null;
            const writeStory = () => {
              const currentRequest = store.get(CURRENT_STORY_KEY);
              currentRequest.onsuccess = () => {
                const current = currentRequest.result as StoredStory | undefined;
                if (current && current.id !== story.id && !existing) {
                  fail(new Error("A different in-progress story is now saved on this device."));
                  return;
                }
                const archivedAt = existing?.archivedAt ?? Date.now();
                const mergedStory = existing ? mergeArchivedStory(existing, story) : story;
                const archivedStory = prepareArchivedStory(mergedStory, archivedAt);
                savedSummary = createArchiveSummary(archivedStory, archivedAt);
                store.put(archivedStory, archiveKey(story.id));
                store.put(savedSummary, archiveSummaryKey(story.id));
                if (current?.id === story.id) store.delete(CURRENT_STORY_KEY);
              };
              currentRequest.onerror = () => fail(currentRequest.error ?? new Error("The in-progress story could not be checked."));
            };
            if (existing) {
              writeStory();
              return;
            }
            const archiveCountRequest = store.count(archiveRange());
            archiveCountRequest.onsuccess = () => {
              if (archiveCountRequest.result >= MAX_ARCHIVED_STORIES) {
                fail(new Error(`Your story shelf already has ${MAX_ARCHIVED_STORIES} stories. Remove one before saving another.`));
                return;
              }
              writeStory();
            };
            archiveCountRequest.onerror = () => fail(archiveCountRequest.error ?? new Error("The story shelf could not be counted."));
          };
          existingRequest.onerror = () => fail(existingRequest.error ?? new Error("The story shelf could not be checked."));
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => fail(transaction.error ?? new Error("The story shelf could not be updated."));
          transaction.onabort = () => fail(transaction.error ?? new Error("The story shelf update was cancelled."));
        });
      } finally {
        database.close();
      }
    });
  await writeQueue;
  if (!savedSummary) throw new Error("The story could not be saved to the shelf.");
  return savedSummary as ArchivedStorySummary;
}

export async function saveArchivedStory(story: StoredStory): Promise<ArchivedStorySummary> {
  if (typeof indexedDB === "undefined") throw new Error("This browser cannot update a story shelf.");
  if (!hasValidStoredStoryMode(story)) throw new StoryRecordInvalidError("The story mode does not match its creation.");
  story = { ...story, ...storyDesignMetadata(story) };
  let savedSummary: ArchivedStorySummary | null = null;
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(async () => {
      const database = await openDatabase();
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction(STORE_NAME, "readwrite");
          const store = transaction.objectStore(STORE_NAME);
          let rejected = false;
          const fail = (error: Error) => {
            if (rejected) return;
            rejected = true;
            reject(error);
            try { transaction.abort(); } catch { /* The transaction may already be finishing. */ }
          };
          const existingRequest = store.get(archiveKey(story.id));
          existingRequest.onsuccess = () => {
            const existing = existingRequest.result as unknown;
            if (!isStoredStory(existing, story.id)) {
              fail(new Error("This story is no longer on the story shelf."));
              return;
            }
            const archivedAt = existing.archivedAt ?? Date.now();
            const mergedStory = mergeArchivedStory(existing, story);
            const archivedStory = prepareArchivedStory(mergedStory, archivedAt);
            savedSummary = createArchiveSummary(archivedStory, archivedAt);
            store.put(archivedStory, archiveKey(story.id));
            store.put(savedSummary, archiveSummaryKey(story.id));
          };
          existingRequest.onerror = () => fail(existingRequest.error ?? new Error("The saved story could not be checked."));
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => fail(transaction.error ?? new Error("The story shelf could not be updated."));
          transaction.onabort = () => fail(transaction.error ?? new Error("The story shelf update was cancelled."));
        });
      } finally {
        database.close();
      }
    });
  await writeQueue;
  if (!savedSummary) throw new Error("The story shelf could not be updated.");
  return savedSummary as ArchivedStorySummary;
}

export async function removeArchivedStory(storyId: string) {
  if (typeof indexedDB === "undefined") return false;
  let removed = false;
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(async () => {
      const database = await openDatabase();
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction(STORE_NAME, "readwrite");
          const store = transaction.objectStore(STORE_NAME);
          store.delete(archiveKey(storyId));
          store.delete(archiveSummaryKey(storyId));
          deleteStoryNarrations(store, storyId);
          transaction.oncomplete = () => { removed = true; resolve(); };
          transaction.onerror = () => reject(transaction.error ?? new Error("The story could not be removed from the shelf."));
          transaction.onabort = () => reject(transaction.error ?? new Error("The story removal was cancelled."));
        });
      } finally {
        database.close();
      }
    });
  try {
    await writeQueue;
    return removed;
  } catch {
    return false;
  }
}

/** Restore a complete book atomically, without touching Tonight or its job. */
export async function restoreBookToShelf(story: StoredStory, narrations: StoredPageNarration[], preferences: BookPreferences): Promise<ArchivedStorySummary> {
  if (!isStoredStory(story) || !isValidStoryId(story.id) || story.pages.some((page) => !/^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/u.test(page.image ?? ""))
    || narrations.length > 9 || new Set(narrations.map((clip) => clip.pageNumber)).size !== narrations.length
    || narrations.some((clip) => !isStoredPageNarration(clip, story.id, clip.pageNumber) || !isValidPageNumber(clip.pageNumber))) {
    throw new StoryRecordInvalidError("The Mac backup is incomplete. Nothing on this phone was changed.");
  }
  const normalized = normalizeBookPreferences(preferences) as BookPreferences;
  let summary: ArchivedStorySummary | undefined;
  writeQueue = writeQueue.catch(() => undefined).then(async () => {
    const database = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, "readwrite");
        const store = transaction.objectStore(STORE_NAME);
        const fail = (error: Error) => { reject(error); try { transaction.abort(); } catch { /* Already aborted. */ } };
        const existingRequest = store.get(archiveKey(story.id));
        existingRequest.onsuccess = () => {
          const existing = isStoredStory(existingRequest.result, story.id) ? existingRequest.result as StoredStory : null;
          const write = () => {
            if (existing && existing.pages.some((page, index) => page.text !== story.pages[index].text || page.title !== story.pages[index].title)) {
              fail(new StoryRecordInvalidError("A different version of this book is already on this phone.")); return;
            }
            const restored = prepareArchivedStory({ ...story, ...(existing ? { lastPage: existing.lastPage } : {}),
              artToken: "", narrationToken: "", pageOneAnchorToken: "", vehicleStateToken: "", vehicleStateDataUrl: "", drawingDataUrl: "", expiresAt: 0 }, existing?.archivedAt ?? story.archivedAt ?? Date.now());
            summary = createArchiveSummary(restored, restored.archivedAt!);
            store.put(restored, archiveKey(story.id)); store.put(summary, archiveSummaryKey(story.id));
            for (const clip of narrations) {
              const request = store.get(narrationKey(story.id, clip.pageNumber));
              request.onsuccess = () => {
                const prior = request.result;
                if (!isStoredPageNarration(prior, story.id, clip.pageNumber) || prior.cacheKey !== clip.cacheKey || prior.createdAt < clip.createdAt) store.put(clip, narrationKey(story.id, clip.pageNumber));
              };
            }
            for (const [key, value] of [[feedbackKey(story.id), normalized.feedback], [favoriteKey(story.id), normalized.favorite]] as const) {
              const request = store.get(key);
              request.onsuccess = () => { if (!request.result || request.result.updatedAt < value.updatedAt) store.put(value, key); };
            }
            const history = feedbackHistoryFromStory(restored);
            if (history) {
              const request = store.get(STORY_LEDGER_KEY);
              request.onsuccess = () => {
                const prior = Array.isArray(request.result) ? request.result.filter(isStoryLedgerEntry) : [];
                if (!prior.some((entry: StoryLedgerEntry) => entry.id === history.id)) store.put([history, ...prior].sort((a, b) => b.completedAt - a.completedAt).slice(0, MAX_LEDGER_ENTRIES), STORY_LEDGER_KEY);
              };
            }
          };
          if (existing) { write(); return; }
          const count = store.count(archiveRange());
          count.onsuccess = () => {
            if (count.result >= MAX_ARCHIVED_STORIES) { fail(new Error(`Your phone shelf already has ${MAX_ARCHIVED_STORIES} stories. Remove one phone copy before restoring another. The Mac backup is safe.`)); return; }
            write();
          };
        };
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => fail(transaction.error ?? new Error("The backup could not be saved on this phone."));
        transaction.onabort = () => fail(transaction.error ?? new Error("The restore was cancelled. Your phone books are unchanged."));
      });
    } finally { database.close(); }
  });
  await writeQueue;
  if (!summary) throw new Error("The backup could not be restored.");
  return summary;
}

export async function clearStoredStory(expectedStoryId?: string) {
  if (typeof indexedDB === "undefined") return false;
  let deleted = false;
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(async () => {
      const database = await openDatabase();
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction(STORE_NAME, "readwrite");
          const store = transaction.objectStore(STORE_NAME);
          const request = store.get(CURRENT_STORY_KEY);
          request.onsuccess = () => {
            const current = request.result as StoredStory | undefined;
            if (!current || (expectedStoryId && current.id !== expectedStoryId)) return;
            const deleteRequest = store.delete(CURRENT_STORY_KEY);
            deleteRequest.onsuccess = () => { deleted = true; };
            deleteStoryNarrations(store, current.id);
          };
          request.onerror = () => reject(request.error ?? new Error("Saved story could not be checked."));
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error ?? new Error("Saved story could not be cleared."));
          transaction.onabort = () => reject(transaction.error ?? new Error("Saved story clear was cancelled."));
        });
      } finally {
        database.close();
      }
    });
  try {
    await writeQueue;
    return deleted;
  } catch {
    // Device-local persistence is a convenience; the live story remains usable.
    return false;
  }
}
