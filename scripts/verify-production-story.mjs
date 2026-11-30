#!/usr/bin/env node

import { randomBytes } from "node:crypto";
import {
  mkdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";
import {
  dirname,
  extname,
  resolve,
} from "node:path";
import { pathToFileURL } from "node:url";
import { countStoryOnomatopoeia } from "../app/api/generate-story/story-generator.js";
import { normalizeAdventureFingerprint, normalizeScene } from "../app/story-scene-plan.js";

const STORY_PIPELINE_TIMEOUT_MS = 25 * 60 * 1000;
const STORY_START_REQUEST_TIMEOUT_MS = 25_000;
const STORY_STATUS_REQUEST_TIMEOUT_MS = 75_000;
const PAGE_IMAGE_REQUEST_TIMEOUT_MS = 150_000;
const PAGE_NARRATION_REQUEST_TIMEOUT_MS = 70_000;
const IMAGE_CONCURRENCY = 4;
const NARRATION_CONCURRENCY = 3;
const MAX_IMAGE_BYTES = 3_400_000;
const MAX_NARRATION_BYTES = 4_000_000;
const imageTypes = new Map([
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".png", "image/png"],
  [".webp", "image/webp"],
]);

class VerificationStageError extends Error {
  constructor(stage, message, generationFailure = null) {
    super(message);
    this.name = "VerificationStageError";
    this.stage = stage;
    this.generationFailure = sanitizeGenerationFailure(generationFailure);
  }
}

export function parseVerificationArguments(argv) {
  const options = {
    baseUrl: "",
    imagePath: "",
    label: "",
    scenario: "",
    villain: "",
    intensity: "",
    readingLevel: "",
    storyProvider: "",
    interests: [],
    outputPath: "",
    imageDirectory: "",
    audioDirectory: "",
    deferArtUntilFinal: false,
    storyOnly: false,
    recentAdventurePath: "",
    confirmPaid: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const nextValue = () => {
      const next = argv[index + 1];
      if (!next || next.startsWith("--")) {
        throw new Error(`${argument} needs a value.`);
      }
      index += 1;
      return next;
    };
    if (argument === "--base-url") options.baseUrl = nextValue();
    else if (argument === "--image") options.imagePath = nextValue();
    else if (argument === "--label") options.label = nextValue();
    else if (argument === "--scenario") options.scenario = nextValue();
    else if (argument === "--villain") {
      const villain = nextValue();
      options.villain = villain === "none" ? null : villain;
    } else if (argument === "--reading-level") options.readingLevel = nextValue();
    else if (argument === "--story-provider") options.storyProvider = nextValue();
    else if (argument === "--intensity") options.intensity = nextValue().toUpperCase();
    else if (argument === "--interest") options.interests.push(nextValue());
    else if (argument === "--output") options.outputPath = nextValue();
    else if (argument === "--image-dir") options.imageDirectory = nextValue();
    else if (argument === "--audio-dir") options.audioDirectory = nextValue();
    else if (argument === "--recent-adventure") options.recentAdventurePath = nextValue();
    else if (argument === "--defer-art-until-final") options.deferArtUntilFinal = true;
    else if (argument === "--story-only") options.storyOnly = true;
    else if (argument === "--confirm-paid") options.confirmPaid = true;
    else if (argument === "--help" || argument === "-h") options.help = true;
    else throw new Error(`Unknown option: ${argument}`);
  }

  return options;
}

export function validateVerificationOptions(options) {
  if (!options.confirmPaid) {
    throw new Error(
      options.storyOnly
        ? "Add --confirm-paid to acknowledge one paid story pipeline; --story-only makes no vehicle-state, page-illustration, or narration calls."
        : "Add --confirm-paid to acknowledge one paid story pipeline, one vehicle-state sheet when required by the vehicle story, nine page illustrations, and nine narration calls.",
    );
  }
  let parsedBaseUrl;
  try {
    parsedBaseUrl = new URL(options.baseUrl);
  } catch {
    throw new Error("--base-url must be a valid HTTPS URL.");
  }
  const tailnetHttp = parsedBaseUrl.protocol === "http:"
    && /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(parsedBaseUrl.hostname);
  const loopbackHttp = (parsedBaseUrl.protocol === "http:"
    && ["127.0.0.1", "localhost", "[::1]"].includes(parsedBaseUrl.hostname))
    // A Tailscale address is WireGuard-encrypted end to end, which is the
    // in-transit protection the HTTPS rule exists to guarantee.
    || tailnetHttp;
  if (parsedBaseUrl.protocol !== "https:" && !loopbackHttp) {
    throw new Error("--base-url must use HTTPS, except for a loopback-only local verification.");
  }
  if (!options.imagePath) throw new Error("Provide a local JPEG, PNG, or WebP with --image.");
  if (!options.outputPath) throw new Error("Provide the sanitized JSON destination with --output.");
  if (!options.label.trim() || options.label.trim().length > 90) {
    throw new Error("--label must contain 1–90 characters.");
  }
  if (!options.scenario.trim()) throw new Error("Provide --scenario.");
  if (options.villain !== null && !String(options.villain).trim()) {
    throw new Error("Provide --villain, or use --villain none.");
  }
  if (options.storyProvider && !["sol6", "sol", "claude", "astra", "openai"].includes(options.storyProvider)) {
    throw new Error("--story-provider must be sol6, sol, claude, astra, or openai.");
  }
  if (options.intensity && !["MILD", "ADVENTURE", "THRILLING"].includes(options.intensity)) {
    throw new Error("--intensity must be mild, adventure, or thrilling.");
  }
  // Intensity changes excitement and length; all new recipes use age-six
  // language. Reading-level-only invocations retain their legacy mapping below.
  const derivedReadingLevel = options.intensity ? "age-6" : "";
  if (!options.readingLevel && derivedReadingLevel) {
    options.readingLevel = derivedReadingLevel;
  }
  if (!["age-6", "age-7-9"].includes(options.readingLevel)) {
    throw new Error(
      "Provide --intensity mild|adventure|thrilling (or the legacy --reading-level age-6|age-7-9).",
    );
  }
  if (derivedReadingLevel && options.readingLevel !== derivedReadingLevel) {
    throw new Error("--reading-level conflicts with --intensity; intensity is the single story control.");
  }
  if (!options.intensity) {
    options.intensity = options.readingLevel === "age-6" ? "MILD" : "ADVENTURE";
  }
  if (options.interests.length > 2 || options.interests.some((value) => !value.trim())) {
    throw new Error("Use --interest at most twice, with a non-empty value each time.");
  }
  if (options.storyOnly && options.audioDirectory) {
    throw new Error("--audio-dir cannot be combined with --story-only because story-only never requests narration.");
  }
  if (options.storyOnly && options.imageDirectory) {
    throw new Error("--image-dir cannot be combined with --story-only because story-only never requests page art.");
  }
  const extension = extname(options.imagePath).toLowerCase();
  if (!imageTypes.has(extension)) {
    throw new Error("--image must be a JPEG, PNG, or WebP file.");
  }
  return parsedBaseUrl;
}

export function safeDiagnostics(value) {
  if (!value || typeof value !== "object") return null;
  const allowedNumbers = [
    "outlineAttempts",
    "proseAttempts",
    "outlineClassifierCalls",
    "earlyClassifierCalls",
    "classifierCalls",
    "retellCalls",
    "outlineMs",
    "proseMs",
    "outlineClassifierMs",
    "earlyClassifierMs",
    "classifierMs",
    "retellMs",
    "totalMs",
  ];
  const result = {};
  for (const field of allowedNumbers) {
    if (Number.isFinite(value[field]) && value[field] >= 0) {
      result[field] = Math.round(value[field]);
    }
  }
  if (typeof value.outlinePassedFirstTry === "boolean") {
    result.outlinePassedFirstTry = value.outlinePassedFirstTry;
  }
  if (typeof value.prosePassedFirstTry === "boolean") {
    result.prosePassedFirstTry = value.prosePassedFirstTry;
  }
  if (typeof value.retellOutlineRegenerated === "boolean") {
    result.retellOutlineRegenerated = value.retellOutlineRegenerated;
  }
  if (Array.isArray(value.advisoryCodes)) {
    result.advisoryCodes = [...new Set(value.advisoryCodes.filter((code) =>
      typeof code === "string" && /^[a-z0-9-]{1,80}$/u.test(code),
    ))].slice(0, 20);
  }
  if (Array.isArray(value.repairedPages)) {
    result.repairedPages = [...new Set(value.repairedPages.filter((page) =>
      Number.isInteger(page) && page >= 1 && page <= 9,
    ))].sort((left, right) => left - right);
  }
  return result;
}

export function sanitizeGenerationFailure(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const allowedStages = new Set([
    "outline_validation",
    "prose_validation",
    "retell_validation",
  ]);
  if (!allowedStages.has(value.stage)) return null;
  const result = {
    stage: value.stage,
    attempt: integerInRange(value.attempt, 1, 3) ?? 1,
    totalWords: Number.isFinite(value.totalWords)
      ? Math.max(0, Math.round(value.totalWords))
      : 0,
    validationCodes: Array.isArray(value.validationCodes)
      ? [...new Set(value.validationCodes)]
          .filter((code) => (
            typeof code === "string"
            && /^[a-z0-9-]{1,80}$/u.test(code)
          ))
          .slice(0, 20)
      : [],
  };
  return result;
}

export function countWords(value) {
  if (typeof value !== "string") return 0;
  return value.trim().split(/\s+/u).filter(Boolean).length;
}

export function estimateReadingLevel(value) {
  const text = typeof value === "string" ? value.trim() : "";
  const words = text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/gu) ?? [];
  if (words.length === 0) {
    return { gradeLevel: 0, estimatedAge: 6, sentenceCount: 0, wordCount: 0 };
  }
  const sentenceCount = Math.max(
    1,
    (text.match(/[.!?]+(?=["'”’)\]]*(?:\s|$))/gu) ?? []).length,
  );
  const syllableCount = words.reduce((sum, word) => sum + approximateSyllables(word), 0);
  const rawGrade = (0.39 * (words.length / sentenceCount))
    + (11.8 * (syllableCount / words.length))
    - 15.59;
  const gradeLevel = Math.max(0, Math.min(12, Math.round(rawGrade * 10) / 10));
  return {
    gradeLevel,
    estimatedAge: Math.max(6, Math.min(17, Math.round(gradeLevel + 5))),
    sentenceCount,
    wordCount: words.length,
  };
}

export function sanitizeText(value, forbiddenHostname = "") {
  if (typeof value !== "string") return "";
  let result = value
    .replace(
      /data:[a-z0-9.+/-]+;base64,[a-z0-9+/_=-]+/giu,
      "[redacted embedded data]",
    )
    .replace(/\bresp_[a-z0-9_-]+\b/giu, "[redacted provider id]")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu, "");
  if (forbiddenHostname) {
    result = result.replaceAll(forbiddenHostname, "[redacted host]");
  }
  return result;
}

function sanitizeScene(value, text) {
  if (typeof value === "string") return text(value);
  const scene = normalizeScene(value);
  return scene
    ? Object.fromEntries(Object.entries(scene).map(([field, entry]) => [field, text(entry)]))
    : null;
}

function sanitizeStoryMetadata(value, text) {
  const fingerprint = normalizeAdventureFingerprint(value?.adventureFingerprint);
  return {
    ...(value?.scenePlanVersion === 1 ? { scenePlanVersion: 1 } : {}),
    ...(typeof value?.vehicleStatesRequired === "boolean"
      ? { vehicleStatesRequired: value.vehicleStatesRequired }
      : {}),
    narrationGuide: text(value?.narrationGuide).slice(0, 600),
    adventureFingerprint: fingerprint
      ? Object.fromEntries(Object.entries(fingerprint).map(([field, entry]) => [field, text(entry)]))
      : null,
  };
}

function safeStoryProvider(value) {
  return ["sol6", "sol", "claude", "astra", "openai", "legacy"].includes(value) ? value : null;
}

export function sanitizeOutline(outline, forbiddenHostname = "") {
  if (!outline || typeof outline !== "object") return null;
  const text = (value) => sanitizeText(value, forbiddenHostname);
  return {
    ...sanitizeStoryMetadata(outline, text),
    creationName: text(outline.creationName),
    creationType: text(outline.creationType),
    drawingSummary: text(outline.drawingSummary),
    creationDescriptors: stringList(outline.creationDescriptors, text),
    physicalFeatures: stringList(outline.physicalFeatures, text),
    visualBible: text(outline.visualBible),
    worldId: text(outline.worldId),
    worldName: text(outline.worldName),
    intensity: text(outline.intensity),
    costOfFailure: text(outline.costOfFailure),
    tickingResource: sanitizeTickingResource(outline.tickingResource, text),
    lastingConsequence: text(outline.lastingConsequence),
    safeEndingHook: text(outline.safeEndingHook),
    supportingCharacterId: text(outline.supportingCharacterId),
    want: text(outline.want),
    synopsis: text(outline.synopsis),
    villainMenace: text(outline.villainMenace),
    villainReveal: text(outline.villainReveal),
    villainClue1: text(outline.villainClue1),
    villainClue2: text(outline.villainClue2),
    villainMethod: text(outline.villainMethod),
    villainTell: text(outline.villainTell),
    villainWeakness: text(outline.villainWeakness),
    villainScaleAndTemperament: text(outline.villainScaleAndTemperament),
    page7Insight: text(outline.page7Insight),
    page8ChildAction: text(outline.page8ChildAction),
    page8VillainResponse: text(outline.page8VillainResponse),
    page8Counterfactual: text(outline.page8Counterfactual),
    chekhovElement: text(outline.chekhovElement),
    page1ClosingImage: text(outline.page1ClosingImage),
    moral: text(outline.moral),
    ledgerSummary: text(outline.ledgerSummary),
    callbackSourceId: text(outline.callbackSourceId),
    callbackUsed: text(outline.callbackUsed),
    pages: Array.isArray(outline.pages)
      ? outline.pages.slice(0, 9).map((page, index) => ({
          pageNumber: integerInRange(page?.pageNumber, 1, 9) ?? index + 1,
          scene: sanitizeScene(page?.scene, text),
          narrationDirection: text(page?.narrationDirection).slice(0, 220),
          charactersPresent: stringList(page?.charactersPresent, text),
        }))
      : [],
  };
}

export function createSanitizedStorySection(story, forbiddenHostname = "") {
  const text = (value) => sanitizeText(value, forbiddenHostname);
  const pages = Array.isArray(story?.pages) ? story.pages.slice(0, 9) : [];
  const onomatopoeia = countStoryOnomatopoeia({ pages });
  const fullProse = pages.map((page) => page?.text ?? "").join("\n");
  return {
    ...sanitizeStoryMetadata(story, text),
    storyProvider: safeStoryProvider(story?.storyProvider),
    title: text(story?.title),
    synopsis: text(story?.synopsis),
    want: text(story?.want),
    moral: text(story?.moral),
    readingLevel: text(story?.readingLevel),
    intensity: text(story?.intensity),
    costOfFailure: text(story?.costOfFailure),
    tickingResource: sanitizeTickingResource(story?.tickingResource, text),
    lastingConsequence: text(story?.lastingConsequence),
    safeEndingHook: text(story?.safeEndingHook),
    pages: pages.map((page, index) => ({
      pageNumber: index + 1,
      title: text(page?.title),
      scene: sanitizeScene(page?.scene, text),
      narrationDirection: text(page?.narrationDirection).slice(0, 220),
      wordCount: countWords(page?.text),
      charactersPresent: stringList(page?.charactersPresent, text),
      onomatopoeiaCount: onomatopoeia.perPage[index] ?? 0,
    })),
    page8RevealText: text(pages[7]?.text),
    onomatopoeiaTotal: onomatopoeia.total,
    retellTest: story?.retellTest && typeof story.retellTest === "object"
      ? {
          text: text(story.retellTest.text),
          coherent: story.retellTest.coherent === true,
        }
      : null,
    villainProsePages4Through8: pages.slice(3, 8).map((page, index) => ({
      pageNumber: index + 4,
      title: text(page?.title),
      text: text(page?.text),
    })),
    // The audit reads the opening for the humour beat and the companion trait,
    // and the closing line for how the moral lands.
    openingPages1Through3: pages.slice(0, 3).map((page, index) => ({
      pageNumber: index + 1,
      title: text(page?.title),
      text: text(page?.text),
    })),
    page9ClosingText: text(pages[8]?.text),
    totalProseWordCount: pages.reduce((sum, page) => sum + countWords(page?.text), 0),
    readingLevelEstimate: estimateReadingLevel(fullProse),
  };
}

export async function runProductionVerification(options, dependencies = {}) {
  const fetchImpl = dependencies.fetchImpl ?? fetch;
  const parsedBaseUrl = validateVerificationOptions(options);
  const origin = parsedBaseUrl.origin;
  const forbiddenHostname = parsedBaseUrl.hostname;
  const imagePath = resolve(options.imagePath);
  const imageBytes = await readFile(imagePath);
  if (imageBytes.byteLength < 100 || imageBytes.byteLength > MAX_IMAGE_BYTES) {
    throw new Error("The uploaded creation must be between 100 bytes and 3.4 MB.");
  }
  const imageMimeType = imageTypes.get(extname(imagePath).toLowerCase());
  const drawingDataUrl = `data:${imageMimeType};base64,${imageBytes.toString("base64")}`;
  const startedAt = performance.now();
  const sharedController = new AbortController();
  const imageController = new AbortController();
  const narrationController = new AbortController();
  const state = {
    image: createPageLedger(),
    narration: createPageLedger(),
  };
  const report = {
    schemaVersion: 2,
    verifiedAt: new Date().toISOString(),
    target: "redacted HTTPS deployment",
    outcome: "in_progress",
    configuration: {
      scenario: sanitizeText(options.scenario, forbiddenHostname),
      villain: options.villain === null
        ? null
        : sanitizeText(options.villain, forbiddenHostname),
      storyProvider: safeStoryProvider(options.storyProvider),
      readingLevel: options.readingLevel,
      intensity: options.intensity,
      interests: options.interests.map((value) => sanitizeText(value, forbiddenHostname)),
      storyOnly: options.storyOnly === true,
      audioFilesSaved: Boolean(options.audioDirectory) && options.storyOnly !== true,
      imageFilesSaved: Boolean(options.imageDirectory) && options.storyOnly !== true,
      artDeferredUntilFinal: options.deferArtUntilFinal === true && options.storyOnly !== true,
      imageConcurrency: IMAGE_CONCURRENCY,
      narrationConcurrency: NARRATION_CONCURRENCY,
    },
    generation: {
      beatOutline: null,
      story: null,
      diagnostics: null,
      latency: {
        firstPageTextReadableMs: null,
        pageOneArtReadyMs: null,
        fullStoryReadyMs: null,
        allNineImagesReadyMs: null,
      },
      images: [],
      narration: [],
    },
    runState: snapshotLedgers(state),
  };

  let currentJobToken = "";
  let finalStory = null;
  let earlyImageFailure = null;
  const imagePromises = new Map();
  let pageOneResult = null;
  let lastPartialRevision = 0;

  if (options.imageDirectory && options.storyOnly !== true) {
    await mkdir(resolve(options.imageDirectory), { recursive: true });
  }

  const rememberImageFailure = (error) => {
    earlyImageFailure ||= error;
    imageController.abort();
    sharedController.abort();
  };

  // Vehicle stories with declared physical changes paint one state sheet per
  // art pass; concurrent pages share the in-flight request. Legacy vehicle
  // stories keep their required sheet. The
  // sheet's own latency and size land in the report as a distinct stage.
  const vehicleStatePromises = new Map();
  const ensureVehicleStates = (artToken) => {
    if (vehicleStatePromises.has(artToken)) return vehicleStatePromises.get(artToken);
    const promise = (async () => {
      const stateStartedAt = performance.now();
      const result = await postJson({
        fetchImpl,
        url: new URL("/api/generate-vehicle-states", origin),
        origin,
        payload: { artToken, drawingDataUrl },
        timeoutMs: PAGE_IMAGE_REQUEST_TIMEOUT_MS,
        signal: imageController.signal,
        stage: "vehicle_states",
      });
      if (typeof result.body?.imageDataUrl !== "string"
        || typeof result.body?.vehicleStateToken !== "string") {
        throw new VerificationStageError("vehicle_states", "The vehicle-state sheet was incomplete.");
      }
      report.generation.vehicleStates = {
        latencyMs: Math.round(performance.now() - stateStartedAt),
        startedAtMs: Math.round(stateStartedAt - startedAt),
        responseBytes: result.responseBytes,
      };
      return {
        imageDataUrl: result.body.imageDataUrl,
        vehicleStateToken: result.body.vehicleStateToken,
      };
    })();
    vehicleStatePromises.set(artToken, promise);
    promise.catch(() => vehicleStatePromises.delete(artToken));
    return promise;
  };

  const scheduleImage = ({
    pageNumber,
    artToken,
    phase,
  }) => {
    if (imagePromises.has(pageNumber)) return imagePromises.get(pageNumber);
    const promise = (async () => {
      if (pageNumber > 1 && !pageOneResult) {
        const firstPagePromise = imagePromises.get(1);
        if (!firstPagePromise) {
          throw new VerificationStageError("page_art", "Page one was not scheduled.");
        }
        pageOneResult = await firstPagePromise;
      }
      state.image.started.add(pageNumber);
      const pageStartedAt = performance.now();
      const attemptPage = async (vehicleStates) => postJson({
        fetchImpl,
        url: new URL("/api/generate-page-image", origin),
        origin,
        payload: {
          pageNumber,
          drawingDataUrl,
          artToken,
          ...(pageNumber > 1
            ? {
                pageOneAnchorDataUrl: pageOneResult.imageDataUrl,
                pageOneAnchorToken: pageOneResult.pageOneAnchorToken,
              }
            : {}),
          ...(vehicleStates
            ? {
                vehicleStateDataUrl: vehicleStates.imageDataUrl,
                vehicleStateToken: vehicleStates.vehicleStateToken,
              }
            : {}),
        },
        timeoutMs: PAGE_IMAGE_REQUEST_TIMEOUT_MS,
        signal: imageController.signal,
        stage: "page_art",
      });
      try {
        // An intact modern vehicle needs no sheet, including after unrelated
        // 409 errors. Legacy and changed vehicles retain the final-only sheet
        // and defensive retry; provisional sheets cannot be reused by final art.
        const vehicleStatesAllowed = phase === "final"
          && !(finalStory?.scenePlanVersion === 1 && finalStory.vehicleStatesRequired === false);
        const knownVehicle = report.generation.beatOutline?.creationType === "VEHICLE"
          || vehicleStatePromises.has(artToken);
        let vehicleStates = vehicleStatesAllowed && knownVehicle
          ? await ensureVehicleStates(artToken)
          : null;
        let result;
        try {
          result = await attemptPage(vehicleStates);
        } catch (error) {
          if (!vehicleStatesAllowed || vehicleStates || error?.status !== 409) throw error;
          vehicleStates = await ensureVehicleStates(artToken);
          result = await attemptPage(vehicleStates);
        }
        if (typeof result.body?.imageDataUrl !== "string"
          || result.body.imageDataUrl.length < 100) {
          throw new VerificationStageError(
            "page_art",
            `Page ${pageNumber} returned incomplete art.`,
          );
        }
        if (pageNumber === 1
          && typeof result.body.pageOneAnchorToken !== "string") {
          throw new VerificationStageError(
            "page_art",
            "Page one did not return its continuity reference.",
          );
        }
        const completedAtMs = elapsed(startedAt);
        state.image.completed.add(pageNumber);
        const measurement = {
          pageNumber,
          phase,
          latencyMs: Math.round(performance.now() - pageStartedAt),
          startedAtMs: Math.round(pageStartedAt - startedAt),
          completedAtMs,
          responseBytes: result.responseBytes,
          requestBytes: result.requestBytes,
          savedToDisk: Boolean(options.imageDirectory),
        };
        if (options.imageDirectory) {
          const saved = decodeGeneratedImage(result.body.imageDataUrl);
          await writeFile(
            resolve(
              options.imageDirectory,
              `page-${String(pageNumber).padStart(2, "0")}.${saved.extension}`,
            ),
            saved.bytes,
            { mode: 0o600 },
          );
        }
        report.generation.images.push(measurement);
        if (pageNumber === 1) {
          report.generation.latency.pageOneArtReadyMs = completedAtMs;
        }
        return {
          imageDataUrl: result.body.imageDataUrl,
          pageOneAnchorToken: result.body.pageOneAnchorToken,
        };
      } catch (error) {
        state.image.failed.add(pageNumber);
        throw error;
      }
    })();
    imagePromises.set(pageNumber, promise);
    void promise.catch(rememberImageFailure);
    return promise;
  };

  try {
    // A continuation run replays a prior adventure's ledger entry the way the
    // phone client would send it from its adventure map.
    let recentAdventures;
    if (options.recentAdventurePath) {
      const ledgerRaw = JSON.parse(await readFile(resolve(options.recentAdventurePath), "utf8"));
      recentAdventures = Array.isArray(ledgerRaw) ? ledgerRaw.slice(0, 3) : [ledgerRaw];
    }
    const startPayload = {
      imageDataUrl: drawingDataUrl,
      artReferenceDataUrl: drawingDataUrl,
      drawingHint: options.label.trim(),
      scenario: options.scenario,
      badGuy: options.villain,
      interests: options.interests,
      readingLevel: options.readingLevel,
      intensity: options.intensity,
      ...(options.storyProvider ? { storyProvider: options.storyProvider } : {}),
      ...(["astra", "sol6"].includes(options.storyProvider) ? { storyReasoningEffort: "low" } : {}),
      ...(recentAdventures ? { recentAdventures } : {}),
      requestId: `verify_${Date.now()}_${randomBytes(8).toString("base64url")}`,
    };
    let response = await postJson({
      fetchImpl,
      url: new URL("/api/generate-story", origin),
      origin,
      payload: startPayload,
      timeoutMs: STORY_START_REQUEST_TIMEOUT_MS,
      signal: sharedController.signal,
      stage: "story_start",
      allowPending: true,
    });
    let storyResult = response.body;
    let httpStatus = response.status;
    if (typeof storyResult?.jobToken === "string") currentJobToken = storyResult.jobToken;
    capturePartial(storyResult);

    while (isPendingStory(httpStatus, storyResult)) {
      if (earlyImageFailure) throw earlyImageFailure;
      if (!currentJobToken) {
        throw new VerificationStageError(
          "story_status",
          "The pending story did not include its recovery pass.",
        );
      }
      if (performance.now() - startedAt > STORY_PIPELINE_TIMEOUT_MS) {
        throw new VerificationStageError(
          "story_status",
          "The story exceeded the app’s 25-minute recovery window.",
        );
      }
      await abortableDelay(clampRetryDelay(storyResult?.retryAfterMs), sharedController.signal);
      response = await postJson({
        fetchImpl,
        url: new URL("/api/generate-story-status", origin),
        origin,
        payload: {
          jobToken: currentJobToken,
          ...(storyResult?.needsDrawingReference === true
            ? { drawingDataUrl }
            : {}),
        },
        timeoutMs: STORY_STATUS_REQUEST_TIMEOUT_MS,
        signal: sharedController.signal,
        stage: "story_status",
        allowPending: true,
        allowRetryable: true,
      });
      storyResult = response.body;
      httpStatus = response.status;
      if (typeof storyResult?.jobToken === "string") currentJobToken = storyResult.jobToken;
      capturePartial(storyResult);
    }

    if (earlyImageFailure) throw earlyImageFailure;
    if (!Array.isArray(storyResult?.pages)
      || storyResult.pages.length !== 9
      || (options.storyOnly !== true && typeof storyResult.artToken !== "string")) {
      throw new VerificationStageError(
        "story_final",
        "The story finished without nine complete pages.",
      );
    }
    finalStory = storyResult;
    report.generation.latency.fullStoryReadyMs = elapsed(startedAt);
    report.generation.latency.firstPageTextReadableMs ??=
      report.generation.latency.fullStoryReadyMs;
    // Single-pass stories author their metadata directly; the legacy outline
    // rides along only on old builds.
    report.generation.beatOutline = sanitizeOutline(
      storyResult.outline ?? storyResult,
      forbiddenHostname,
    );
    report.generation.story = createSanitizedStorySection(
      storyResult,
      forbiddenHostname,
    );
    report.generation.diagnostics = safeDiagnostics(storyResult.generationDiagnostics);

    if (options.storyOnly !== true) {
      if (!imagePromises.has(1)) {
        scheduleImage({
          pageNumber: 1,
          artToken: storyResult.artToken,
          phase: "final",
        });
      }
      pageOneResult = await imagePromises.get(1);

      if (imagePromises.has(2)) {
        await imagePromises.get(2);
      }
      const remainingPages = Array.from(
        { length: 8 },
        (_, index) => index + 2,
      ).filter((pageNumber) => !imagePromises.has(pageNumber));
      await runPagePool(
        remainingPages,
        IMAGE_CONCURRENCY,
        (pageNumber) => scheduleImage({
          pageNumber,
          artToken: storyResult.artToken,
          phase: "final",
        }),
        imageController,
      );
      await Promise.all(imagePromises.values());
      report.generation.latency.allNineImagesReadyMs = elapsed(startedAt);

      if (options.audioDirectory) {
        await mkdir(resolve(options.audioDirectory), { recursive: true });
      }
      await runPagePool(
        Array.from({ length: 9 }, (_, index) => index + 1),
        NARRATION_CONCURRENCY,
        async (pageNumber) => {
          state.narration.started.add(pageNumber);
          const narrationStartedAt = performance.now();
          try {
            const narration = await postAudio({
              fetchImpl,
              url: new URL("/api/generate-page-narration", origin),
              origin,
              payload: {
                pageNumber,
                artToken: storyResult.artToken,
              },
              timeoutMs: PAGE_NARRATION_REQUEST_TIMEOUT_MS,
              signal: narrationController.signal,
            });
            state.narration.completed.add(pageNumber);
            report.generation.narration.push({
              pageNumber,
              latencyMs: Math.round(performance.now() - narrationStartedAt),
              bytes: narration.audio.byteLength,
              contentType: sanitizeText(narration.contentType, forbiddenHostname),
              savedToDisk: Boolean(options.audioDirectory),
            });
            if (options.audioDirectory) {
              const filename = `page-${String(pageNumber).padStart(2, "0")}.mp3`;
              await writeFile(
                resolve(options.audioDirectory, filename),
                narration.audio,
                { mode: 0o600 },
              );
            }
          } catch (error) {
            state.narration.failed.add(pageNumber);
            throw error;
          }
        },
        narrationController,
      );
    }

    report.outcome = "completed";
  } catch (error) {
    sharedController.abort();
    imageController.abort();
    narrationController.abort();
    if (currentJobToken && !finalStory) {
      await cancelStoryBestEffort({
        fetchImpl,
        origin,
        jobToken: currentJobToken,
      });
    }
    report.outcome = "failed";
    report.failure = {
      stage: safeFailureStage(error),
      message: safeFailureMessage(error),
      ...(error instanceof VerificationStageError && error.generationFailure
        ? { generationFailure: error.generationFailure }
        : {}),
    };
  } finally {
    report.generation.images.sort((left, right) => left.pageNumber - right.pageNumber);
    report.generation.narration.sort((left, right) => left.pageNumber - right.pageNumber);
    report.runState = snapshotLedgers(state);
  }

  return report;

  function capturePartial(result) {
    const partial = result?.partialStory;
    const provisionalArtToken = result?.provisionalArtToken;
    const revision = integerInRange(result?.partialRevision, 1, 2)
      ?? (Array.isArray(partial?.pages)
        ? Math.min(2, partial.pages.length)
        : 0);
    if (!partial || !Array.isArray(partial.pages)
      || (options.storyOnly !== true && typeof provisionalArtToken !== "string")
      || revision <= lastPartialRevision) {
      return;
    }
    lastPartialRevision = revision;
    if (revision >= 1 && report.generation.latency.firstPageTextReadableMs === null) {
      report.generation.latency.firstPageTextReadableMs = elapsed(startedAt);
    }
    if (options.storyOnly || options.deferArtUntilFinal) return;
    // A provisional and final pass have different signed art tokens. Painting
    // a vehicle checkpoint would therefore buy a four-state sheet that cannot
    // be reused by the verified final pass. Keep the readable text checkpoint,
    // but wait for the final token before buying any vehicle art.
    if (partial.creationType === "VEHICLE") return;
    if (revision >= 1 && !imagePromises.has(1)) {
      scheduleImage({
        pageNumber: 1,
        artToken: provisionalArtToken,
        phase: "provisional",
      });
    }
    if (revision >= 2 && !imagePromises.has(2)) {
      scheduleImage({
        pageNumber: 2,
        artToken: provisionalArtToken,
        phase: "provisional",
      });
    }
  }
}

export async function writeSanitizedReport(outputPath, report) {
  const resolvedPath = resolve(outputPath);
  await mkdir(dirname(resolvedPath), { recursive: true });
  const temporaryPath = `${resolvedPath}.tmp-${process.pid}`;
  const serialized = `${JSON.stringify(report, null, 2)}\n`;
  assertSerializedReportIsSafe(serialized);
  await writeFile(temporaryPath, serialized, { mode: 0o600 });
  await rename(temporaryPath, resolvedPath);
}

export function assertSerializedReportIsSafe(serialized) {
  const forbiddenKeys = [
    "\"jobToken\"",
    "\"artToken\"",
    "\"provisionalArtToken\"",
    "\"pageOneAnchorToken\"",
    "\"imageDataUrl\"",
    "\"drawingDataUrl\"",
    "\"providerId\"",
    "\"baseUrl\"",
  ];
  for (const forbidden of forbiddenKeys) {
    if (serialized.includes(forbidden)) {
      throw new Error("The verification report contained a forbidden private field.");
    }
  }
  if (/data:[a-z0-9.+/-]+;base64,/iu.test(serialized)) {
    throw new Error("The verification report contained embedded media.");
  }
  if (/\bresp_[a-z0-9_-]+\b/iu.test(serialized)) {
    throw new Error("The verification report contained a provider identifier.");
  }
}

export async function runPagePool(items, concurrency, task, controller) {
  const queue = [...items];
  let firstFailure = null;
  const workers = Array.from(
    { length: Math.min(concurrency, queue.length) },
    async () => {
      while (!controller.signal.aborted && queue.length > 0) {
        const pageNumber = queue.shift();
        try {
          await task(pageNumber);
        } catch (error) {
          firstFailure ||= error;
          controller.abort();
        }
      }
    },
  );
  await Promise.all(workers);
  if (firstFailure) throw firstFailure;
}

function createPageLedger() {
  return {
    started: new Set(),
    completed: new Set(),
    failed: new Set(),
  };
}

function snapshotLedgers(state) {
  return {
    imagePages: snapshotLedger(state.image),
    narrationPages: snapshotLedger(state.narration),
  };
}

function snapshotLedger(ledger) {
  const allPages = Array.from({ length: 9 }, (_, index) => index + 1);
  return {
    started: sortedNumbers(ledger.started),
    completed: sortedNumbers(ledger.completed),
    failed: sortedNumbers(ledger.failed),
    notStarted: allPages.filter((pageNumber) => !ledger.started.has(pageNumber)),
  };
}

function sortedNumbers(values) {
  return [...values].sort((left, right) => left - right);
}

function stringList(value, sanitizer) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => typeof item === "string")
    .map((item) => sanitizer(item));
}

function sanitizeTickingResource(value, sanitizer) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { name: "", page4: "", page5: "", page6: "" };
  }
  return {
    name: sanitizer(value.name),
    page4: sanitizer(value.page4),
    page5: sanitizer(value.page5),
    page6: sanitizer(value.page6),
  };
}

function decodeGeneratedImage(dataUrl) {
  if (typeof dataUrl !== "string") {
    throw new VerificationStageError("page_art", "Page art did not contain a savable image.");
  }
  const match = /^data:image\/(webp|png|jpeg);base64,([a-z0-9+/=]+)$/iu.exec(dataUrl);
  if (!match) {
    throw new VerificationStageError("page_art", "Page art used an unsupported image format.");
  }
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.byteLength < 100 || bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new VerificationStageError("page_art", "Page art was incomplete or oversized.");
  }
  return {
    bytes,
    extension: match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase(),
  };
}

function approximateSyllables(word) {
  const normalized = word.replace(/'(?:s|d|ll|re|ve|m)$/u, "");
  if (normalized.length <= 3) return 1;
  const withoutSilentEnding = normalized
    .replace(/(?:[^aeiou]e|ed|es)$/u, "")
    .replace(/^y/u, "");
  return Math.max(1, (withoutSilentEnding.match(/[aeiouy]+/gu) ?? []).length);
}

function integerInRange(value, minimum, maximum) {
  return Number.isInteger(value) && value >= minimum && value <= maximum
    ? value
    : null;
}

function elapsed(startedAt) {
  return Math.round(performance.now() - startedAt);
}

function isPendingStory(httpStatus, result) {
  return httpStatus === 202
    || result?.status === "queued"
    || result?.status === "in_progress";
}

function clampRetryDelay(value) {
  return Number.isFinite(value)
    ? Math.min(5_000, Math.max(750, Math.round(value)))
    : 1_200;
}

async function abortableDelay(milliseconds, signal) {
  if (signal.aborted) {
    throw new VerificationStageError("cancelled", "A sibling request failed.");
  }
  await new Promise((resolvePromise, rejectPromise) => {
    const timeout = setTimeout(resolvePromise, milliseconds);
    const stop = () => {
      clearTimeout(timeout);
      rejectPromise(new VerificationStageError("cancelled", "A sibling request failed."));
    };
    signal.addEventListener("abort", stop, { once: true });
  });
}

async function postJson({
  fetchImpl,
  url,
  origin,
  payload,
  timeoutMs,
  signal,
  stage,
  allowPending = false,
  allowRetryable = false,
}) {
  const requestBody = JSON.stringify(payload);
  const startedAt = performance.now();
  let response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Origin: origin,
      },
      body: requestBody,
      signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), signal]),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    throw new VerificationStageError(
      stage,
      timedOut
        ? `${stageLabel(stage)} exceeded its app deadline.`
        : `${stageLabel(stage)} lost its connection or was cancelled.`,
    );
  }
  const responseText = await response.text();
  let responseBody;
  try {
    responseBody = JSON.parse(responseText);
  } catch {
    throw new VerificationStageError(
      stage,
      `${stageLabel(stage)} returned a non-JSON response with status ${response.status}.`,
    );
  }
  if (!response.ok
    && allowRetryable
    && responseBody?.retryable === true
    && (response.status === 503 || response.status === 504)) {
    const retryAfterSeconds = Number.parseInt(response.headers.get("retry-after") ?? "2", 10);
    return {
      body: {
        status: "in_progress",
        retryAfterMs: Number.isFinite(retryAfterSeconds)
          ? Math.min(10_000, Math.max(1_000, retryAfterSeconds * 1_000))
          : 2_000,
      },
      status: 202,
      latencyMs: Math.round(performance.now() - startedAt),
      responseBytes: Buffer.byteLength(responseText),
    };
  }
  if (!response.ok && !(allowPending && response.status === 202)) {
    const stageError = new VerificationStageError(
      stage,
      `${stageLabel(stage)} returned status ${response.status}; remote details were withheld.`,
      responseBody?.generationFailure,
    );
    stageError.status = response.status;
    throw stageError;
  }
  return {
    body: responseBody,
    status: response.status,
    latencyMs: Math.round(performance.now() - startedAt),
    responseBytes: Buffer.byteLength(responseText),
    requestBytes: Buffer.byteLength(requestBody),
  };
}

async function postAudio({
  fetchImpl,
  url,
  origin,
  payload,
  timeoutMs,
  signal,
}) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
        Origin: origin,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), signal]),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    throw new VerificationStageError(
      "narration",
      timedOut
        ? "Narration exceeded its app deadline."
        : "Narration lost its connection or was cancelled.",
    );
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new VerificationStageError(
      "narration",
      `Narration returned status ${response.status}; remote details were withheld.`,
    );
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("audio/mpeg")) {
    await response.body?.cancel().catch(() => undefined);
    throw new VerificationStageError(
      "narration",
      "Narration returned an unexpected content type.",
    );
  }
  const arrayBuffer = await response.arrayBuffer();
  if (arrayBuffer.byteLength < 100 || arrayBuffer.byteLength > MAX_NARRATION_BYTES) {
    throw new VerificationStageError(
      "narration",
      "Narration returned an incomplete or oversized audio file.",
    );
  }
  return {
    audio: Buffer.from(arrayBuffer),
    contentType,
  };
}

async function cancelStoryBestEffort({
  fetchImpl,
  origin,
  jobToken,
}) {
  try {
    await fetchImpl(new URL("/api/generate-story-status", origin), {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
      },
      body: JSON.stringify({ jobToken }),
      signal: AbortSignal.timeout(STORY_START_REQUEST_TIMEOUT_MS),
    });
  } catch {
    // The local report still records the stop. This cancellation is best effort.
  }
}

function safeFailureStage(error) {
  return error instanceof VerificationStageError
    ? sanitizeText(error.stage)
    : "verification";
}

function safeFailureMessage(error) {
  if (error instanceof VerificationStageError) return sanitizeText(error.message);
  return "Verification stopped because an unexpected local error occurred.";
}

function stageLabel(stage) {
  const labels = {
    story_start: "Story start",
    story_status: "Story status",
    story_final: "Final story",
    page_art: "Page art",
    vehicle_states: "Vehicle states",
    narration: "Narration",
  };
  return labels[stage] ?? "Request";
}

function usage() {
  return `Run one explicit, paid StoryGen production verification.

By default this calls the deployed app for one story pipeline, one vehicle-state
sheet when required by the vehicle story, nine illustrations, and nine narrations.
With --story-only it calls only the story start and status endpoints: it never
requests vehicle states, illustrations, or narration. It never reads an OpenAI
key. The JSON report excludes recovery passes, art passes, embedded media,
provider IDs, and the deployment hostname.

Usage:
  node scripts/verify-production-story.mjs \\
    --base-url https://your-storygen.example \\
    --image /absolute/path/to/drawing.png \\
    --label "the child’s name for the creation" \\
    --scenario block-world \\
    --villain echo-mole \\
    --intensity adventure \\
    --output /absolute/path/to/verification.json \\
    --confirm-paid

Options:
  --interest cars       Repeat at most twice.
  --villain none        Generate without a villain.
  --intensity LEVEL     mild, adventure, or thrilling. This single control
                        chooses reading level, stakes, menace, and art energy.
  --reading-level LEVEL Legacy compatibility only; prefer --intensity.
  --story-provider NAME  sol6, sol, claude, astra, or openai; omit to use the server default.
  --image-dir /path     Optionally save page-01 through page-09 artwork locally.
  --audio-dir /path     Optionally save page-01.mp3 through page-09.mp3.
  --story-only          Verify story text only; buy no vehicle states, page art,
                        or narration.
  --defer-art-until-final
                        Wait for the retell gate before starting all nine images.

HTTPS protects the uploaded creation in transit. Loopback HTTP on the same Mac
and Tailscale HTTP (WireGuard encrypted end to end) are also accepted. Request
deadlines match the StoryGen browser client. A failed run aborts sibling work,
best-effort cancels an unfinished story, and records started/completed pages.
`;
}

async function main() {
  const options = parseVerificationArguments(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return;
  }
  const report = await runProductionVerification(options);
  await writeSanitizedReport(options.outputPath, report);
  if (report.outcome !== "completed") {
    process.stderr.write("Production verification stopped; the sanitized report records where.\n");
    process.exitCode = 1;
    return;
  }
  process.stdout.write("Production verification completed; the sanitized report was written.\n");
}

const isDirectRun = process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isDirectRun) {
  main().catch((error) => {
    process.stderr.write(
      `Production verification did not start: ${
        error instanceof Error ? error.message : "unknown local error"
      }\n`,
    );
    process.exitCode = 1;
  });
}
