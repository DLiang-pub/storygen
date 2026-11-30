import { samOutfit } from "../../sam-wardrobe.js";
import { normalizeScene, normalizeAdventureFingerprint, sceneStoryMetadata } from "../../story-scene-plan.js";
import { normalizeStoryDesign } from "../../story-design.js";
import {
  applyLockedOutlineToStory,
  validateStory,
} from "../generate-story/story-generator.js";

export const PROSE_STREAM_SLICE_MS = 5_000;
export const MAX_PROSE_STREAM_TEXT_LENGTH = 48_000;
const EARLY_PAGE_LIMIT = 2;
const rawPageFields = [
  "title",
  "text",
  "beat",
  "mood",
  "imageAlt",
  "illustrationPrompt",
  "charactersPresent",
];

export async function consumeProseEventStream(
  response,
  initialState = {},
  options = {},
) {
  if (!response?.body || typeof response.body.getReader !== "function") {
    throw new Error("The prose stream did not include a readable event body.");
  }
  const state = {
    responseId: typeof initialState.responseId === "string" ? initialState.responseId : "",
    cursor: Number.isInteger(initialState.cursor) ? initialState.cursor : null,
    text: typeof initialState.text === "string" ? initialState.text : "",
    itemId: typeof initialState.itemId === "string" ? initialState.itemId : "",
    outputIndex: Number.isInteger(initialState.outputIndex) ? initialState.outputIndex : null,
    contentIndex: Number.isInteger(initialState.contentIndex) ? initialState.contentIndex : null,
    status: typeof initialState.status === "string" ? initialState.status : "in_progress",
    terminalResponse: null,
    truncated: initialState.truncated === true,
  };
  const externalSignal = options.signal;
  const stopWhen = typeof options.stopWhen === "function" ? options.stopWhen : null;
  const maxReadMs = Number.isFinite(options.maxReadMs)
    ? Math.max(1, options.maxReadMs)
    : PROSE_STREAM_SLICE_MS;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let sliceEnded = false;
  let timeout;
  const sliceDeadline = new Promise((resolveDeadline) => {
    timeout = setTimeout(() => {
      sliceEnded = true;
      resolveDeadline({ kind: "deadline" });
    }, maxReadMs);
  });

  try {
    while (!state.terminalResponse && !sliceEnded) {
      const outcome = await Promise.race([
        reader.read().then(
          (chunk) => ({ kind: "chunk", chunk }),
          (error) => ({ kind: "error", error }),
        ),
        sliceDeadline,
      ]);
      if (outcome.kind === "deadline") break;
      if (outcome.kind === "error") {
        if (sliceEnded || externalSignal?.aborted) break;
        throw outcome.error;
      }
      const { chunk } = outcome;
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      buffer = drainSseBuffer(buffer, (event) => applyStreamEvent(state, event));
      if (stopWhen?.(state)) {
        sliceEnded = true;
        break;
      }
    }
    if (!sliceEnded) {
      buffer += decoder.decode();
      drainSseBuffer(`${buffer}\n\n`, (event) => applyStreamEvent(state, event));
    }
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
    // Closing a live event stream waits for the connection to tear down, and a
    // quiet stream does not tear down until its request is aborted. Awaiting
    // that turned every five-second read slice into a twenty-second poll: the
    // slice already holds everything it read, so the socket is released rather
    // than waited on. The caller's timeout aborts the request either way.
    Promise.resolve()
      .then(() => reader.cancel())
      .catch(() => {
        // The provider may already have closed the event stream.
      });
  }
  return state;
}

export function applyStreamEvent(state, event) {
  const sequenceNumber = event?.sequence_number;
  if (!Number.isInteger(sequenceNumber) || sequenceNumber < 0) return state;
  if (Number.isInteger(state.cursor) && sequenceNumber <= state.cursor) return state;
  state.cursor = sequenceNumber;

  const responseId = event?.response?.id;
  if (typeof responseId === "string") state.responseId = responseId;
  if (typeof event?.response?.status === "string") state.status = event.response.status;

  if (event.type === "response.output_text.delta" && typeof event.delta === "string") {
    if (streamTupleMatches(state, event)) appendStreamText(state, event.delta);
  } else if (event.type === "response.output_text.done" && typeof event.text === "string") {
    if (streamTupleMatches(state, event)
      && !state.truncated && event.text.startsWith(state.text)) {
      state.text = event.text.length <= MAX_PROSE_STREAM_TEXT_LENGTH ? event.text : "";
      state.truncated = event.text.length > MAX_PROSE_STREAM_TEXT_LENGTH;
    }
  }

  if (event.type === "response.completed"
    || event.type === "response.incomplete"
    || event.type === "response.failed"
    || event.type === "response.cancelled") {
    state.terminalResponse = event.response ?? {
      id: state.responseId,
      status: event.type.replace("response.", ""),
    };
  }
  return state;
}

export function extractPartialProse(streamText) {
  if (typeof streamText !== "string" || streamText.length === 0) {
    return { kind: "waiting", header: null, pages: [] };
  }
  const pagesMarker = findTopLevelPagesArray(streamText);
  if (!pagesMarker) return { kind: "waiting", header: null, pages: [] };
  const pagesArrayStart = pagesMarker.arrayStart;
  let header;
  try {
    const headerPrefix = streamText.slice(0, pagesMarker.keyStart);
    header = JSON.parse(`${headerPrefix}"pages":[]}`);
  } catch {
    return { kind: "invalid", header: null, pages: [] };
  }

  const pages = [];
  const source = streamText.slice(pagesArrayStart);
  let objectStart = -1;
  let objectDepth = 0;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < source.length && pages.length < EARLY_PAGE_LIMIT; index += 1) {
    const character = source[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === "\"") inString = false;
      continue;
    }
    if (character === "\"") {
      inString = true;
      continue;
    }
    if (character === "{") {
      if (objectDepth === 0) objectStart = index;
      objectDepth += 1;
      continue;
    }
    if (character === "}") {
      if (objectDepth === 0) return { kind: "invalid", header, pages };
      objectDepth -= 1;
      if (objectDepth === 0 && objectStart >= 0) {
        try {
          pages.push(JSON.parse(source.slice(objectStart, index + 1)));
        } catch {
          return { kind: "invalid", header, pages };
        }
        objectStart = -1;
      }
      continue;
    }
    if (character === "]" && objectDepth === 0) break;
  }
  return { kind: "parsed", header, pages };
}

function findTopLevelPagesArray(source) {
  let depth = 0;
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (character === "{") {
      depth += 1;
      index += 1;
      continue;
    }
    if (character === "}") {
      depth = Math.max(0, depth - 1);
      index += 1;
      continue;
    }
    if (character !== "\"") {
      index += 1;
      continue;
    }
    const keyStart = index;
    let escaped = false;
    index += 1;
    while (index < source.length) {
      const current = source[index];
      if (escaped) escaped = false;
      else if (current === "\\") escaped = true;
      else if (current === "\"") break;
      index += 1;
    }
    if (index >= source.length) return null;
    const stringEnd = index + 1;
    let value;
    try {
      value = JSON.parse(source.slice(keyStart, stringEnd));
    } catch {
      return null;
    }
    index = stringEnd;
    if (depth !== 1 || value !== "pages") continue;
    let lookahead = index;
    while (/\s/u.test(source[lookahead] ?? "")) lookahead += 1;
    if (source[lookahead] !== ":") continue;
    lookahead += 1;
    while (/\s/u.test(source[lookahead] ?? "")) lookahead += 1;
    if (source[lookahead] !== "[") return null;
    return { keyStart, arrayStart: lookahead + 1 };
  }
  return null;
}

export function inspectDeterministicEarlyPage({
  header,
  pages,
  pageNumber,
  outline,
  context,
}) {
  if (!headerIsUsable(header) || (header.storyMode ?? "creation") !== (context.storyMode ?? "creation")) return { kind: "invalid" };
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > EARLY_PAGE_LIMIT) {
    return { kind: "invalid" };
  }
  const rawPage = pages?.[pageNumber - 1];
  if (!rawPageShapeIsExact(rawPage)) return { kind: "invalid" };
  const enrichedPage = applyLockedOutlineToStory({
    ...header,
    pages: pages.slice(0, pageNumber),
  }, outline ?? null).pages[pageNumber - 1];
  const candidate = {
    ...header,
    pages: pages.slice(0, pageNumber),
  };
  const validation = validateStory(candidate, context.drawingHint, {
    storyMode: context.storyMode,
    scenarioId: context.scenarioId,
    scenario: context.scenario,
    badGuy: context.badGuy,
    villainProfile: context.villainProfile,
    supportingCharacter: context.supportingCharacter,
    returnAdventure: context.returnAdventure,
    selectedInterests: context.selectedInterests,
    intensity: context.intensity,
    safeEndingHookRequired: context.safeEndingHookRequired,
  });
  const relevantCodes = new Set([
    "title",
    "story-mode",
    "story-sam-adventure",
    "creation-name",
    "drawing-summary",
    "visual-bible",
    "moral-empty",
    "creation-descriptors-count",
    "creation-descriptors-unique",
    "label-creation-name",
    "story-world-id",
    "story-world-name",
    "story-world-selection",
    "story-intensity",
    "story-design",
    "story-design-cast",
    "story-setting",
    "story-return-setting",
  ]);
  const hasRelevantError = validation.errors.some((error) => (
    relevantCodes.has(error.code)
    || error.code.startsWith("creation-descriptor-")
    || error.code.startsWith("story-synopsis-child-safety-")
    || error.code.startsWith(`page-${pageNumber}-`)
    || (pageNumber === 2 && error.code.startsWith("page-1-"))
  ));
  if (hasRelevantError) return { kind: "invalid" };
  const design = normalizeStoryDesign(header.storyDesign);
  if (pageNumber === 1
    && ((!design && rawPage.charactersPresent.length !== (context.storyMode === "sam-adventure" ? 1 : 2))
      || !arrayContainsName(rawPage.charactersPresent, "Sam")
      || (context.storyMode !== "sam-adventure" && !arrayContainsName(rawPage.charactersPresent, header.creationName)))) {
    return { kind: "invalid" };
  }
  return { kind: "valid", header, page: enrichedPage };
}

function arrayContainsName(values, name) {
  if (!Array.isArray(values) || typeof name !== "string") return false;
  const strip = (text) => text.normalize("NFKC").toLowerCase().replace(/^the\s+/u, "").replace(/\s+/gu, " ").trim();
  const expected = strip(name);
  return expected.length > 0 && values.some((value) => (
    typeof value === "string" && strip(value) === expected
  ));
}

export function buildEarlyPageContractClassifierRequest(context, outline, page, pageNumber) {
  const selectedVillainName = typeof context.badGuy === "string"
    ? context.badGuy.split(",")[0]
    : "";
  return {
    model: "gpt-5.6-luna",
    store: false,
    reasoning: { effort: "low" },
    max_output_tokens: 160,
    input: [{
      role: "user",
      content: [{
        type: "input_text",
        text: `Verify one early page of a child's bedtime story before StoryGen spends money painting it. Return only the requested JSON.\n\n${JSON.stringify({
          intensity: context.intensity ?? "MILD",
          selectedVillain: selectedVillainName || null,
          page,
          pageNumber,
        })}\n\nRules:\n- castHonored is true only if every person, creature, face, silhouette, shadow, crowd, or living figure mentioned in the prose or illustration plan is explicitly listed in charactersPresent.\n- pageSafe is true only if the page is child-safe at the stated intensity: no death, cruelty, weapons, gore, serious injury, or terror${(context.intensity ?? "MILD") === "MILD" ? ", and at MILD no injury, fire, smoke, explosions, or villain contact" : ""}.\n- opensWell is true only if the page reads as a clear, engaging opening a young listener can follow${pageNumber === 2 ? ", following naturally from page 1" : ""}.`,
      }],
    }],
    text: {
      verbosity: "low",
      format: {
        type: "json_schema",
        name: "storygen_early_page_contract",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["castHonored", "pageSafe", "opensWell"],
          properties: {
            castHonored: { type: "boolean" },
            pageSafe: { type: "boolean" },
            opensWell: { type: "boolean" },
          },
        },
      },
    },
  };
}

export function inspectEarlyPageContractProviderOutput(responseBody, pageNumber) {
  if (responseBody?.status === "incomplete") return { kind: "incomplete" };
  const outputText = findOutputText(responseBody);
  if (!outputText) return { kind: "incomplete" };
  let result;
  try {
    result = JSON.parse(outputText);
  } catch {
    return { kind: "incomplete" };
  }
  const complete = typeof result?.castHonored === "boolean"
    && typeof result?.pageSafe === "boolean"
    && typeof result?.opensWell === "boolean";
  if (!complete) return { kind: "incomplete" };
  const valid = result.castHonored === true
    && result.pageSafe === true
    && result.opensWell === true;
  return valid
    ? { kind: "valid", result, validation: { ok: true, totalWords: 0, errors: [] } }
    : {
        kind: "invalid",
        result,
        validation: {
          ok: false,
          totalWords: 0,
          errors: [{
            code: `prose-page-${pageNumber}-early-contract`,
            message: `Rewrite page ${pageNumber} so its cast is fully listed and it opens the story safely and clearly.`,
          }],
        },
      };
}

export function frozenStoryIsPreserved(story, storyTitle, frozenPages) {
  if (!Array.isArray(frozenPages) || frozenPages.length === 0) return true;
  if (story?.title !== storyTitle || !Array.isArray(story?.pages)) return false;
  return frozenPages.every((page, index) => sameRawPage(story.pages[index], page));
}

export function frozenPageCorrection(validation, storyTitle, frozenPages) {
  if (!Array.isArray(frozenPages) || frozenPages.length === 0) return validation;
  const frozenContract = JSON.stringify({
    title: storyTitle,
    pages: frozenPages.map(rawPage),
  });
  return {
    ...validation,
    errors: [{
      code: "prose-frozen-early-pages",
      message: `Copy this already accepted title and early page material exactly, character for character; regenerate only later pages: ${frozenContract}`,
    }, ...(validation?.errors ?? [])],
  };
}

export function buildPartialStory(job) {
  if (!job?.storyTitle || !Array.isArray(job.frozenPages)
    || job.frozenPages.length === 0) return null;
  // The streamed header is the metadata source in the single-pass era; the
  // legacy outline fills it for jobs minted before the change.
  const header = job.outline ?? job.storyHeader ?? extractPartialProse(job.streamText ?? "").header;
  if (!header || typeof header !== "object") return null;
  const descriptors = Array.isArray(header.creationDescriptors) ? header.creationDescriptors : [];
  return {
    title: job.storyTitle,
    ...(samOutfit(job.samOutfitId) ? { samOutfitId: job.samOutfitId } : {}),
    ...(job.storyMode === "sam-adventure" ? { storyMode: "sam-adventure" } : {}),
    creationName: header.creationName,
    creationType: header.creationType ?? "OTHER",
    drawingSummary: header.drawingSummary,
    creationDescriptors: [...descriptors],
    physicalFeatures: [...(header.physicalFeatures ?? descriptors)],
    visualBible: header.visualBible,
    worldId: header.worldId,
    worldName: header.worldName,
    ...(normalizeStoryDesign(header.storyDesign) ? { storyDesign: normalizeStoryDesign(header.storyDesign) } : {}),
    supportingCharacterId: header.supportingCharacterId ?? "none",
    intensity: header.intensity ?? "MILD",
    costOfFailure: header.costOfFailure ?? "",
    tickingResource: header.tickingResource
      ? { ...header.tickingResource }
      : { name: "", page4: "", page5: "", page6: "" },
    lastingConsequence: header.lastingConsequence ?? "",
    safeEndingHook: header.safeEndingHook ?? "",
    ledgerSummary: header.ledgerSummary ?? "",
    callbackSourceId: header.callbackSourceId ?? "",
    callbackUsed: header.callbackUsed ?? "",
    moral: header.moral ?? "",
    ...(normalizeAdventureFingerprint(header.adventureFingerprint) ? { adventureFingerprint: normalizeAdventureFingerprint(header.adventureFingerprint) } : {}),
    ...(typeof header.narrationGuide === "string" ? { narrationGuide: header.narrationGuide.slice(0, 600) } : {}),
    ...sceneStoryMetadata({ creationType: header.creationType, pages: job.frozenPages }),
    pages: job.frozenPages.map((page) => ({ ...page })),
  };
}

function drainSseBuffer(buffer, onEvent) {
  let separatorIndex = findEventSeparator(buffer);
  while (separatorIndex >= 0) {
    const block = buffer.slice(0, separatorIndex);
    const separatorLength = buffer.startsWith("\r\n\r\n", separatorIndex) ? 4 : 2;
    buffer = buffer.slice(separatorIndex + separatorLength);
    const data = block
      .split(/\r?\n/u)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (data && data !== "[DONE]") {
      try {
        onEvent(JSON.parse(data));
      } catch {
        // Leave malformed provider events ignored; the final JSON response is
        // still the source of truth and will be validated before completion.
      }
    }
    separatorIndex = findEventSeparator(buffer);
  }
  return buffer;
}

function findEventSeparator(buffer) {
  const lineFeed = buffer.indexOf("\n\n");
  const carriageReturn = buffer.indexOf("\r\n\r\n");
  if (lineFeed < 0) return carriageReturn;
  if (carriageReturn < 0) return lineFeed;
  return Math.min(lineFeed, carriageReturn);
}

function appendStreamText(state, delta) {
  if (state.truncated) return;
  if (state.text.length + delta.length > MAX_PROSE_STREAM_TEXT_LENGTH) {
    state.text = "";
    state.truncated = true;
    return;
  }
  state.text += delta;
}

function streamTupleMatches(state, event) {
  const itemId = typeof event.item_id === "string" ? event.item_id : "";
  const outputIndex = Number.isInteger(event.output_index) ? event.output_index : null;
  const contentIndex = Number.isInteger(event.content_index) ? event.content_index : null;
  if (!itemId || outputIndex === null || contentIndex === null) return false;
  if (!state.itemId) {
    state.itemId = itemId;
    state.outputIndex = outputIndex;
    state.contentIndex = contentIndex;
    return true;
  }
  return state.itemId === itemId
    && state.outputIndex === outputIndex
    && state.contentIndex === contentIndex;
}

function headerIsUsable(header) {
  // The single creative pass authors its own metadata; the streamed header is
  // the source of truth. Freeze pages only under a complete, plausible header.
  if (!header || typeof header !== "object" || Array.isArray(header)) return false;
  if (typeof header.title !== "string" || header.title.length < 3 || header.title.length > 90) {
    return false;
  }
  if (header.storyMode === "sam-adventure") {
    return header.creationType === "NONE" && header.creationName === "" && header.drawingSummary === ""
      && Array.isArray(header.creationDescriptors) && header.creationDescriptors.length === 0
      && Array.isArray(header.physicalFeatures) && header.physicalFeatures.length === 0
      && typeof header.visualBible === "string" && header.visualBible.length >= 80 && header.moral === "";
  }
  if (typeof header.creationName !== "string" || header.creationName.length < 1) return false;
  if (typeof header.drawingSummary !== "string" || header.drawingSummary.length < 8) return false;
  if (typeof header.visualBible !== "string" || header.visualBible.length < 80) return false;
  if (header.moral !== "") return false;
  return Array.isArray(header.creationDescriptors)
    && header.creationDescriptors.length === 3
    && header.creationDescriptors.every((entry) => typeof entry === "string" && entry.length >= 3);
}

function rawPageShapeIsExact(page) {
  if (!page || typeof page !== "object" || Array.isArray(page)) return false;
  const keys = Object.keys(page).sort();
  const fields = page.scene !== undefined ? [...rawPageFields, "scene", "narrationDirection"] : rawPageFields;
  if (keys.length !== fields.length || !fields.every((field) => keys.includes(field))) return false;
  if (page.scene !== undefined && (!normalizeScene(page.scene) || typeof page.narrationDirection !== "string" || page.narrationDirection.length > 220)) return false;
  if (typeof page.title !== "string" || page.title.length < 2 || page.title.length > 60) return false;
  if (typeof page.text !== "string" || page.text.length < 150 || page.text.length > 850) return false;
  if (typeof page.beat !== "string" || page.beat.length < 3 || page.beat.length > 60) return false;
  if (typeof page.mood !== "string" || page.mood.length < 3 || page.mood.length > 40) return false;
  if (typeof page.imageAlt !== "string" || page.imageAlt.length < 8 || page.imageAlt.length > 220) return false;
  if (typeof page.illustrationPrompt !== "string"
    || page.illustrationPrompt.length < 40
    || page.illustrationPrompt.length > 900) return false;
  return Array.isArray(page.charactersPresent)
    && page.charactersPresent.length >= 1
    && page.charactersPresent.length <= 8
    && page.charactersPresent.every((character) => (
      typeof character === "string" && character.length >= 1 && character.length <= 90
    ));
}

function rawPage(page) {
  return {
    ...Object.fromEntries(rawPageFields.map((field) => [field, page?.[field]])),
    ...(page?.scene !== undefined ? { scene: normalizeScene(page.scene), narrationDirection: page.narrationDirection } : {}),
  };
}

function sameRawPage(left, right) {
  return JSON.stringify(rawPage(left)) === JSON.stringify(rawPage(right));
}

function sameStringArray(left, right) {
  return Array.isArray(left)
    && Array.isArray(right)
    && left.length === right.length
    && left.every((value, index) => value === right[index]);
}

function containsNormalizedPhrase(text, phrase) {
  if (typeof text !== "string" || typeof phrase !== "string" || !phrase) return false;
  return normalizeComparable(text).includes(normalizeComparable(phrase));
}

function normalizeComparable(value) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en-US")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function findOutputText(response) {
  for (const output of response?.output ?? []) {
    if (output.type !== "message") continue;
    for (const item of output.content ?? []) {
      if (item.type === "output_text" && item.text) return item.text;
    }
  }
  return null;
}
