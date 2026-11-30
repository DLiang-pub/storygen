import { samOutfit } from "./sam-wardrobe.js";
import { ORIGINAL_WORLD_ID, normalizeStoryDesign } from "./story-design.js";
import { parseReturnAdventure, STORY_FEEDBACK_VALUES } from "./story-preferences.js";
// Shared by the phone and private Mac. A backup contains reading material,
// never generation credentials, source photos or arbitrary remote URLs.
export const BOOK_MEDIA_REQUEST_LIMIT = 13_500_000;
export const BOOK_ID_PATTERN = /^[a-z0-9_-]{1,160}$/iu;
export const BOOK_UPLOAD_PATTERN = /^[a-f0-9]{32}$/u;
export const BOOK_MEDIA_PATTERN = /^(image|audio)-[1-9]$/u;
export class BookFormatError extends Error {}
const IMAGE_TYPES = ["image/webp", "image/png", "image/jpeg"];
const feedbackValues = [null, ...STORY_FEEDBACK_VALUES];

function text(value, limit, fallback = "") {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || value.length > limit) throw new BookFormatError("A book field is too long or incomplete.");
  return value;
}
function timestamp(value) {
  if (!Number.isFinite(value) || value < 0 || value > 8.64e15) throw new BookFormatError("The saved book date is invalid.");
  return value;
}
function strings(value, count, limit) {
  if (!Array.isArray(value) || value.length > count) throw new BookFormatError("The book details are incomplete.");
  return value.map((item) => text(item, limit));
}
export function normalizeBookPreferences(value = {}) {
  const feedback = value.feedback ?? { choice: null, updatedAt: 0 };
  const favorite = value.favorite ?? { value: false, updatedAt: 0 };
  if (!feedbackValues.includes(feedback.choice) || typeof favorite.value !== "boolean") throw new BookFormatError("The book preferences are invalid.");
  return { feedback: { choice: feedback.choice, updatedAt: timestamp(feedback.updatedAt) },
    favorite: { value: favorite.value, updatedAt: timestamp(favorite.updatedAt) } };
}

export function normalizeBookManifest(value) {
  const source = value?.story;
  if (value?.version !== 1 || !source || (typeof source.id !== "string" || !BOOK_ID_PATTERN.test(source.id))
    || !Array.isArray(source.pages) || source.pages.length !== 9) throw new BookFormatError("A backup needs a complete nine-page book.");
  const mode = source.storyMode;
  if (mode !== undefined && !["creation", "sam-adventure"].includes(mode)) throw new BookFormatError("The book mode is invalid.");
  const story = {
    version: 1, id: source.id, title: text(source.title, 160),
    ...(mode ? { storyMode: mode } : {}),
    creationId: text(source.creationId, 160), creationName: text(source.creationName, 160),
    drawingSummary: text(source.drawingSummary, 1000), drawingHint: "", drawingDataUrl: "",
    artToken: "", narrationToken: "", pageOneAnchorToken: "",
    scenario: text(source.scenario, 80), worldId: text(source.worldId, 80, source.scenario),
    worldName: text(source.worldName, 100, source.scenario), badGuy: source.badGuy == null ? null : text(source.badGuy, 160),
    physicalFeatures: strings(source.physicalFeatures ?? [], 5, 200),
    interests: strings(source.interests ?? [], 20, 100),
    lastPage: Number.isInteger(source.lastPage) && source.lastPage >= 0 && source.lastPage < 9 ? source.lastPage : 0,
    expiresAt: 0, updatedAt: timestamp(source.updatedAt), archivedAt: timestamp(source.archivedAt ?? source.updatedAt),
    pages: source.pages.map((page) => {
      if (!page || !page.title || !page.text) throw new BookFormatError("A backup page is incomplete.");
      return { title: text(page.title, 160), text: text(page.text, 12_000), alt: text(page.alt, 3000),
        mood: text(page.mood, 100), beat: text(page.beat, 500), narrationDirection: text(page.narrationDirection, 1500),
        illustrationStatus: "ready", narrationUnavailable: page.narrationUnavailable === true };
    }),
  };
  if (!story.title || !story.scenario) throw new BookFormatError("The book title or world is missing.");
  for (const [key, limit] of Object.entries({ want: 500, synopsis: 1500, moral: 1000, ledgerSummary: 500, safeEndingHook: 500,
    callbackSourceId: 160, callbackUsed: 500, supportingCharacterId: 160, narrationGuide: 600 })) {
    if (source[key] !== undefined) story[key] = text(source[key], limit);
  }
  if (source.creationType !== undefined) {
    if (!["VEHICLE", "CHARACTER", "STRUCTURE", "OTHER", "NONE"].includes(source.creationType)) throw new BookFormatError("The creation type is invalid.");
    story.creationType = source.creationType;
  }
  if (mode === "sam-adventure" && (story.creationType !== "NONE" || story.creationId || story.creationName || story.drawingSummary || story.physicalFeatures.length)) throw new BookFormatError("Sam's adventure has inconsistent creation details.");
  if (mode !== "sam-adventure" && story.creationType === "NONE") throw new BookFormatError("The creation details are inconsistent.");
  if (source.intensity !== undefined) {
    if (!["MILD", "ADVENTURE", "THRILLING"].includes(source.intensity)) throw new BookFormatError("The story intensity is invalid.");
    story.intensity = source.intensity;
  }
  if (source.readingLevel !== undefined) {
    if (!["age-6", "age-7-9"].includes(source.readingLevel)) throw new BookFormatError("The reading level is invalid.");
    story.readingLevel = source.readingLevel;
  }
  if (source.samOutfitId !== undefined) {
    if (!samOutfit(source.samOutfitId)) throw new BookFormatError("The book outfit is invalid.");
    story.samOutfitId = source.samOutfitId;
  }
  if (source.storyDesign !== undefined) {
    const design = normalizeStoryDesign(source.storyDesign);
    if (!design) throw new BookFormatError("The book's story design is invalid.");
    story.storyDesign = design;
  }
  if (story.worldId === ORIGINAL_WORLD_ID && (story.storyDesign?.setting.kind !== "original"
    || story.worldName !== story.storyDesign.setting.name)) throw new BookFormatError("The original story setting is missing or inconsistent.");
  if (story.storyDesign && ((story.storyDesign.setting.kind === "original") !== (story.worldId === ORIGINAL_WORLD_ID)
    || story.storyDesign.setting.name !== story.worldName)) throw new BookFormatError("The book's story setting is inconsistent.");
  if (source.scenePlanVersion === 1) story.scenePlanVersion = 1;
  if (typeof source.vehicleStatesRequired === "boolean") story.vehicleStatesRequired = source.vehicleStatesRequired;
  if (source.adventureFingerprint) {
    story.adventureFingerprint = Object.fromEntries(["storyType", "centralProblem", "setPiece", "resolution", "emotionalArc", "featurePayoff", "villainRole"]
      .map((key) => [key, text(source.adventureFingerprint[key], 160)]));
  }
  if (source.returnAdventure !== undefined) {
    const returning = parseReturnAdventure(source.returnAdventure);
    if (!returning) throw new BookFormatError("The return adventure is invalid.");
    story.returnAdventure = returning;
  }

  if (!Array.isArray(value.media) || value.media.length < 9 || value.media.length > 18) throw new BookFormatError("The backup needs nine pictures.");
  const names = new Set();
  const media = value.media.map((item) => {
    if (!item || (typeof item.name !== "string" || !BOOK_MEDIA_PATTERN.test(item.name)) || names.has(item.name)) throw new BookFormatError("The backup media list is invalid.");
    names.add(item.name);
    const audio = item.name.startsWith("audio-");
    if (!(audio ? item.contentType === "audio/mpeg" : IMAGE_TYPES.includes(item.contentType))
      || !Number.isInteger(item.byteLength) || item.byteLength < (audio ? 100 : 12)
      || item.byteLength > (audio ? 4_000_000 : 10_000_000)) throw new BookFormatError("A saved picture or narration is too large or invalid.");
    if (audio && !(item.createdAt > 0)) throw new BookFormatError("The narration date is invalid.");
    return { name: item.name, contentType: item.contentType, byteLength: item.byteLength,
      ...(audio ? { createdAt: timestamp(item.createdAt) } : {}) };
  });
  for (let page = 1; page <= 9; page++) {
    if (!names.has(`image-${page}`)) throw new BookFormatError("Wait for all nine pictures before backing up this book.");
    story.pages[page - 1].narrationUnavailable = !names.has(`audio-${page}`);
  }
  const manifest = { version: 1, story, media, ...normalizeBookPreferences(value) };
  if (new TextEncoder().encode(JSON.stringify(manifest)).byteLength > 200_000) throw new BookFormatError("The book metadata is too large.");
  return manifest;
}

export function bookSummary(manifest, backedUpAt, revision) {
  const { story } = manifest;
  return { id: story.id, title: story.title, worldName: story.worldName, intensity: story.intensity,
    pictureCount: 9, narrationCount: manifest.media.filter((item) => item.name.startsWith("audio-")).length,
    backedUpAt, revision, ...normalizeBookPreferences(manifest) };
}
