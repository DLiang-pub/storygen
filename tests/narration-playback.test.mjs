import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";
import { narrationCacheKey } from "../app/story-storage.ts";

const source = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
const stopping = source.slice(source.indexOf("  const stopReading = useCallback("), source.indexOf("  const refreshStoryAllowance = useCallback("));
const navigation = source.slice(source.indexOf("  const selectReaderPage = useCallback("), source.indexOf("  const loadOrCreatePageNarration = useCallback("));
const reading = source.slice(source.indexOf("  const readAloud = () => {"), source.indexOf("  const upsertArchivedSummary ="));
const controlSource = ts.transpileModule(`${stopping}\n${navigation}\n${reading}\nglobalThis.controls = { readAloud, stopReading, pauseReading, selectReaderPage, turnPage, goToPage };`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;

function harness({ generated = true } = {}) {
  const ref = (current) => ({ current });
  const context = {
    useCallback: (callback) => callback,
    page: 0,
    isSpeaking: false,
    speechRun: ref(0),
    narrationPositionRef: ref(null),
    narrationPlaybackFinish: ref(null),
    narrationAudioEl: ref(null),
    narrationObjectUrl: ref(null),
    narrationCacheKeysRef: ref(new Set()),
    activeStoryIdRef: ref("story-playback"),
    activeStoryRef: ref([{ title: "Quiet Wheels", text: "Sam eased forward, listening to the tiny wheels.", alt: "A car." }]),
    storyDesignRef: ref({ narrationGuide: "Clear, warm reading." }),
    narrationTokenRef: ref("signed-narration-pass"),
    artTokenRef: ref("signed-art-pass"),
    pageRef: ref(0),
    SILENT_UNLOCK_WAV: "data:audio/wav;base64,silent",
    savedPositions: [],
    clearedPositions: [],
    utterances: [],
    playSources: [],
    narrationCacheKey,
    saveNarrationPosition: async (position) => context.savedPositions.push(position),
    clearNarrationPosition: async (id) => context.clearedPositions.push(id),
    clearStoredPageNarration: async () => undefined,
    loadOrCreatePageNarration: async () => generated ? new Uint8Array(512).buffer : null,
    setIsSpeaking: (value) => { context.isSpeaking = value; },
    setNarrationPaused: (value) => { context.paused = value; },
    setNarrationStatus: (value) => { context.status = value; },
    setVoiceDisclosureVisible: () => undefined,
    setCachedNarrationKeys: () => undefined,
    setPage: (value) => { context.page = value; },
    Blob,
    URL: { createObjectURL: () => `blob:test-${Math.random()}`, revokeObjectURL: () => undefined },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    window: {
      sessionStorage: { getItem: () => "shown", setItem: () => undefined },
      setTimeout: (callback, delay) => delay > 1000 ? 0 : setTimeout(callback, delay),
      speechSynthesis: { cancel: () => undefined, speak: (utterance) => context.utterances.push(utterance) },
    },
  };
  context.Audio = class {
    constructor() { this.currentTime = 0; this.duration = 60; this.paused = true; this.ended = false; }
    set src(value) {
      this._src = value;
      this.currentTime = 0;
      setImmediate(() => this.onloadedmetadata?.());
    }
    get src() { return this._src; }
    play() { this.paused = false; context.playSources.push(this.src); return Promise.resolve(); }
    pause() { this.paused = true; this.onpause?.(); }
  };
  vm.createContext(context);
  vm.runInContext(controlSource, context);
  return context;
}

async function until(predicate) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  assert.fail("Playback did not reach the expected state");
}

test("pause and user-gesture resume continue an MP3 at its saved time without advancing the page", async () => {
  const h = harness();
  h.controls.readAloud();
  await until(() => h.status === "AI-generated narration");
  assert.equal(h.playSources[0], h.SILENT_UNLOCK_WAV, "the first real tap still unlocks iPhone media playback");
  const audio = h.narrationAudioEl.current;
  audio.currentTime = 17.25;
  h.controls.readAloud();
  assert.equal(h.isSpeaking, false);
  assert.equal(h.paused, true);
  assert.equal(h.savedPositions.at(-1).pageNumber, 1);
  assert.equal(h.savedPositions.at(-1).seconds, 17.25);
  assert.equal(h.page, 0);
  h.controls.readAloud();
  await until(() => h.status === "AI-generated narration" && audio.currentTime === 17.25);
  assert.equal(h.page, 0);
  audio.currentTime = 23.5;
  audio.pause(); // Operating-system interruption follows the same resumable path.
  assert.equal(h.paused, true);
  assert.equal(h.isSpeaking, false);
  assert.equal(h.savedPositions.at(-1).seconds, 23.5);
  h.controls.stopReading();
});

test("manual page changes abandon paused narration and start the selected page at zero", async () => {
  const h = harness();
  h.activeStoryRef.current.push({ title: "A New Road", text: "Sam found another path.", alt: "A road." });
  h.controls.readAloud();
  await until(() => h.status === "AI-generated narration");
  const audio = h.narrationAudioEl.current;
  audio.currentTime = 17.25;
  h.controls.readAloud();
  assert.equal(h.paused, true);
  assert.equal(h.narrationPositionRef.current.seconds, 17.25);

  h.controls.turnPage(1);
  assert.equal(h.page, 1);
  assert.equal(h.pageRef.current, 1);
  assert.equal(h.paused, false);
  assert.equal(h.isSpeaking, false);
  assert.equal(h.narrationPositionRef.current, null);
  assert.equal(h.narrationPlaybackFinish.current, null);
  assert.equal(h.clearedPositions.at(-1), h.activeStoryIdRef.current);

  h.controls.readAloud();
  await until(() => h.status === "AI-generated narration");
  assert.equal(audio.currentTime, 0);
  assert.equal(h.narrationPositionRef.current.pageNumber, 2);
  assert.equal(h.narrationPositionRef.current.seconds, 0);
  assert.equal(h.page, 1);
  h.controls.stopReading();
});

test("manual navigation clamps to available pages and uses the latest page for rapid turns", () => {
  const h = harness();
  h.activeStoryRef.current = Array.from({ length: 9 }, (_, index) => ({
    title: `Page ${index + 1}`, text: "A new adventure.", alt: "A scene.",
  }));
  h.controls.goToPage(99);
  assert.equal(h.page, 8);
  assert.equal(h.pageRef.current, 8);
  h.controls.goToPage(-10);
  assert.equal(h.page, 0);
  assert.equal(h.pageRef.current, 0);
  h.controls.turnPage(1);
  h.controls.turnPage(1);
  assert.equal(h.page, 2);
  assert.equal(h.pageRef.current, 2);
});

test("a clamped same-page navigation preserves a paused narration bookmark", async () => {
  const h = harness();
  h.controls.readAloud();
  await until(() => h.status === "AI-generated narration");
  const audio = h.narrationAudioEl.current;
  audio.currentTime = 17.25;
  h.controls.readAloud();
  const bookmark = h.narrationPositionRef.current;
  const clearedBefore = h.clearedPositions.length;
  h.controls.turnPage(-1);
  h.controls.goToPage(99); // A one-page partial book also clamps to its only page.
  assert.equal(h.page, 0);
  assert.equal(h.paused, true);
  assert.equal(h.narrationPositionRef.current, bookmark);
  assert.equal(h.clearedPositions.length, clearedBefore);
  h.controls.stopReading();
});

test("browser narration resumes from its word boundary after an interruption", async () => {
  const h = harness({ generated: false });
  h.controls.readAloud();
  await until(() => h.utterances.length === 1);
  const initial = h.utterances[0];
  initial.onboundary({ charIndex: 18 });
  h.controls.readAloud();
  assert.equal(h.narrationPositionRef.current.textOffset, 18);
  // A late prefetch must not replace the paused browser voice and replay words.
  h.loadOrCreatePageNarration = async () => new Uint8Array(512).buffer;
  h.controls.readAloud();
  await until(() => h.utterances.length === 2);
  assert.equal(h.utterances[1].text, initial.text.slice(18));
  assert.equal(h.page, 0);
  h.controls.stopReading();
});

test("readiness requires saved pictures and either cached narration or an explicit device-voice fallback", () => {
  const ready = source.slice(source.indexOf("  const readyForTonight ="), source.indexOf("  const activeStoryIsArchived ="));
  const code = ts.transpileModule(`${ready}\nglobalThis.ready = readyForTonight;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const state = { storyStillWriting: false, storyUsesDrawing: true, activeStory: Array(9), activeStoryId: "story-ready", paintedPageCount: 9, cachedPictureStatus: { storyId: "story-ready", count: 8 }, narrationReadyCount: 9, deviceVoicePageCount: 0 };
  const check = (overrides) => { const h = { ...state, ...overrides }; vm.runInNewContext(code, h); return h.ready; };
  assert.equal(check({}), false, "an image visible only in memory is not ready for tonight");
  assert.equal(check({ cachedPictureStatus: { storyId: "story-ready", count: 9 }, narrationReadyCount: 8 }), false);
  assert.equal(check({ cachedPictureStatus: { storyId: "story-ready", count: 9 } }), true);
  assert.equal(check({ cachedPictureStatus: { storyId: "story-ready", count: 9 }, narrationReadyCount: 8, deviceVoicePageCount: 1 }), true);
  assert.equal(check({ cachedPictureStatus: { storyId: "different-story", count: 9 } }), false);
});

test("Back to studio aborts phone polling but preserves private preparation and its capability", () => {
  const cancelSource = source.slice(source.indexOf("  const cancelStoryPlanning = () => {"), source.indexOf("  const requestStoryCreation = () => {"));
  const code = ts.transpileModule(`${cancelSource}\nglobalThis.cancel = cancelStoryPlanning;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const pending = { requestId: "start_prepared", localPreparation: { jobId: "server-job", capability: "a".repeat(64) } };
  const calls = [];
  const context = {
    storyPlanJobToken: { current: "" }, pendingStoryJobRef: { current: pending }, storyPlanningRun: { current: 1 },
    storyPlanController: { current: new AbortController() }, creatingStory: { current: true },
    cancelRequest: (controller) => { calls.push("stop-phone-poll"); controller.abort(); },
    setGenerationError: () => undefined, setView: (view) => calls.push(view),
    setPendingStoryJob: (job) => calls.push(job),
    cancelBackgroundStoryJob: () => calls.push("cancel-provider"),
    clearPendingStoryJob: async () => calls.push("erase-capability"),
  };
  vm.createContext(context);
  vm.runInContext(code, context);
  context.cancel();
  assert.equal(context.pendingStoryJobRef.current, pending);
  assert.equal(context.creatingStory.current, false);
  assert.deepEqual(calls, ["stop-phone-poll", "studio", pending]);
});

test("phone hiding pauses narration and polling without sending server cancellation", () => {
  const start = source.indexOf("    const resumeWhenReady = () => {");
  const end = source.indexOf("\n    };", start) + "\n    };".length;
  const code = ts.transpileModule(`${source.slice(start, end)}\nglobalThis.onHidden = resumeWhenReady;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const calls = [];
  const context = {
    document: { visibilityState: "hidden" }, setDocumentVisible: () => undefined,
    narrationPlaybackFinish: { current: () => undefined }, pauseReading: () => calls.push("pause-narration"),
    pendingStoryJobRef: { current: { localPreparation: { capability: "a".repeat(64) } } },
    storyPlanController: { current: new AbortController() }, cancelRequest: (controller) => { calls.push("stop-phone-poll"); controller.abort(); },
  };
  vm.createContext(context);
  vm.runInContext(code, context);
  context.onHidden();
  assert.deepEqual(calls, ["pause-narration", "stop-phone-poll"]);
  assert.ok(context.pendingStoryJobRef.current.localPreparation.capability);
});

test("collection and storage failures preserve an accepted preparation for status-only retry", () => {
  const start = source.indexOf("      const recoverable = Boolean(currentPendingJob.localPreparation)");
  assert.ok(start >= 0, "all private import failures must be recoverable");
  const end = source.indexOf(";", start) + 1;
  const code = `${source.slice(start, end)}\nglobalThis.recoverableResult = recoverable;`;
  const errorTypes = { StoryConnectionError: class extends Error {}, StoryRequestTimeoutError: class extends Error {}, StoryRecoveryError: class extends Error {} };
  for (const error of [new Error("FileReader failed"), new Error("IndexedDB quota exceeded"), new Error("Audio cache write failed")]) {
    const context = { ...errorTypes, currentPendingJob: { localPreparation: { jobId: "already-paid", capability: "a".repeat(64) } }, error };
    vm.runInNewContext(code, context);
    assert.equal(context.recoverableResult, true);
  }
  assert.match(source, /!recoverable && !readablePartialJob/);
  assert.match(source, /const nextStatusRequest = preparationStatusRequests\(recovery\)/);
  assert.match(source, /preparation\.jobId\s*\? nextStatusRequest\(preparation\)/);
});

test("explicit discard can cancel a lost submit response without launching work again", () => {
  const start = source.indexOf("function cancelLocalPreparation(");
  const end = source.indexOf("\nfunction preparedMediaUrl", start);
  const code = ts.transpileModule(`${source.slice(start, end)}\nglobalThis.cancel = cancelLocalPreparation;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const calls = [];
  const context = { fetch: (_url, init) => { calls.push(JSON.parse(init.body)); return Promise.resolve(); } };
  vm.createContext(context);
  vm.runInContext(code, context);
  context.cancel({ capability: "a".repeat(64) }, "start_lost_response");
  assert.deepEqual(calls[0], { action: "cancel", capability: "a".repeat(64), requestId: "start_lost_response" });
  assert.equal(calls.some((call) => call.action === "submit"), false);
});


test("private audio imports finish before publishing the final story for cold-load dedup", () => {
  const saving = source.slice(source.indexOf("// Publish the finished private book"), source.indexOf("const completedEntry: StoryLedgerEntry"));
  assert.ok(saving.indexOf("await saveStoredPageNarration") >= 0);
  assert.ok(saving.indexOf("await saveStoredPageNarration") < saving.indexOf("await saveStoredStory(initialRecord)"));
  const creating = source.slice(source.indexOf("const createStory = async"), source.indexOf("const cancelStoryPlanning"));
  assert.ok(creating.indexOf("await saveStoredStory(initialRecord)") < creating.indexOf("await clearPendingStoryJob(startRequestId)", creating.indexOf("await saveStoredStory(initialRecord)")));
});


test("a prepared book imports nine images and eight clips when the missing clip explicitly uses device voice", async () => {
  const start = source.indexOf("            for (let offset = 0; offset < importedStory.pages.length;");
  const end = source.indexOf("            planResult = importedStory;", start);
  assert.ok(start >= 0 && end > start);
  const code = ts.transpileModule(`globalThis.collect = async () => { ${source.slice(start, end)} };`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const urls = [];
  const pages = Array.from({ length: 9 }, (_, index) => ({ imageUrl: `image-${index + 1}`, ...(index === 5 ? { narrationUnavailable: true } : { narrationUrl: `audio-${index + 1}` }) }));
  const h = {
    importedStory: { pages }, preparedNarrations: new Map(), controller: {},
    StoryRecoveryError: class extends Error {}, PAGE_ART_TIMEOUT_MS: 150000, NARRATION_REQUEST_TIMEOUT_MS: 70000,
    requireActiveStoryPlanning: () => {}, preparedMediaUrl: (url) => url,
    withRequestTimeout: (fn) => fn(undefined),
    fetch: async (url) => { urls.push(url); return new Response(new Uint8Array(512), { headers: { "content-type": url.startsWith("image-") ? "image/webp" : "audio/mpeg" } }); },
    imageBlobDataUrl: async () => "data:image/webp;base64,saved-image",
  };
  vm.runInNewContext(code, h);
  await h.collect();
  assert.equal(urls.filter((url) => url.startsWith("image-")).length, 9);
  assert.equal(urls.filter((url) => url.startsWith("audio-")).length, 8);
  assert.equal(h.preparedNarrations.size, 8);
  assert.ok(pages.every((page) => page.imageDataUrl));
  assert.equal(pages[5].narrationUnavailable, true);
  delete pages[5].narrationUnavailable;
  await assert.rejects(h.collect(), /missing a prepared picture or narration/);
});

test("device-voice fallback pages never trigger a replacement paid narration and still use existing cached audio", async () => {
  const start = source.indexOf("  const loadOrCreatePageNarration = useCallback(");
  const end = source.indexOf("  const readAloud = () => {", start);
  const code = ts.transpileModule(`${source.slice(start, end)};globalThis.load = loadOrCreatePageNarration;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  let cached = null;
  const h = {
    useCallback: (callback) => callback,
    activeStoryIdRef: { current: "saved-story" }, activeStoryRef: { current: [{ title: "Page", text: "Sam walks.", narrationUnavailable: true }] },
    storyDesignRef: { current: {} }, narrationCacheKey: async () => "page-key",
    narrationCacheKeysRef: { current: new Set() }, setCachedNarrationKeys: () => {},
    loadStoredPageNarration: async () => cached,
    fetch: () => { assert.fail("must not spend on a replacement narration"); },
  };
  vm.runInNewContext(code, h);
  assert.equal(await h.load("saved-story", 1, "signed-pass"), null);
  cached = { audioData: new Uint8Array(512).buffer };
  assert.equal((await h.load("saved-story", 1, "signed-pass")).byteLength, 512);
});
