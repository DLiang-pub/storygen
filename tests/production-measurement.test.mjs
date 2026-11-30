import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  parseArguments,
  mapWithConcurrencySettled,
  safeDiagnostics,
  summarizeBytes,
  summarizeDurations,
} from "../scripts/measure-production.mjs";
import {
  assertSerializedReportIsSafe,
  createSanitizedStorySection,
  estimateReadingLevel,
  parseVerificationArguments,
  runProductionVerification,
  safeDiagnostics as safeVerificationDiagnostics,
  sanitizeGenerationFailure,
  sanitizeOutline,
  validateVerificationOptions,
} from "../scripts/verify-production-story.mjs";
import { STORY_VILLAINS } from "../app/story-assets.js";

const redlineVillain = STORY_VILLAINS["ribbon-racer"];

test("estimates prose difficulty from sentence length and syllable density", () => {
  const easy = estimateReadingLevel("Sam ran. The car stopped. He fixed it.");
  const quoted = estimateReadingLevel('"Go!" Sam shouted. "Brake!" The car stopped.');
  const richer = estimateReadingLevel(
    "Although the fractured suspension groaned beneath him, Sam accelerated toward the collapsing bridge.",
  );
  assert.equal(easy.wordCount, 8);
  assert.equal(quoted.sentenceCount, 4);
  assert.ok(richer.gradeLevel > easy.gradeLevel);
  assert.ok(richer.estimatedAge >= easy.estimatedAge);
});

test("parses an explicit paid production measurement without accepting hidden credentials", () => {
  const options = parseArguments([
    "--base-url", "https://storygen.example",
    "--image", "/tmp/drawing.jpg",
    "--label", "Loop Car",
    "--scenario", "block-world",
    "--villain", "echo-mole",
    "--intensity", "adventure",
    "--interest", "cars",
    "--confirm-paid",
  ]);

  assert.equal(options.baseUrl, "https://storygen.example");
  assert.equal(options.imagePath, "/tmp/drawing.jpg");
  assert.equal(options.label, "Loop Car");
  assert.equal(options.badGuy, "echo-mole");
  assert.equal(options.intensity, "ADVENTURE");
  assert.equal(options.readingLevel, "age-7-9");
  assert.deepEqual(options.interests, ["cars"]);
  assert.equal(options.confirmPaid, true);
  assert.equal("apiKey" in options, false);
});

test("summarizes page-image measurements and whitelists story diagnostics", () => {
  assert.deepEqual(summarizeDurations([900, 100, 400, 200]), {
    minMs: 100,
    medianMs: 300,
    maxMs: 900,
  });
  assert.deepEqual(summarizeBytes([900, 100, 400, 200]), {
    min: 100,
    median: 300,
    max: 900,
  });
  assert.deepEqual(safeDiagnostics({
    outlineMs: 12.6,
    proseMs: 34.2,
    classifierMs: 9,
    outlinePassedFirstTry: true,
    secret: "do-not-report",
    storyText: "do-not-report",
  }), {
    outlineMs: 13,
    proseMs: 34,
    classifierMs: 9,
    outlinePassedFirstTry: true,
  });
});

test("stops launching paid page work after the first concurrent failure", async () => {
  const started = [];
  const controller = new AbortController();
  const results = await mapWithConcurrencySettled(
    [2, 3, 4, 5, 6],
    2,
    async (pageNumber) => {
      started.push(pageNumber);
      if (pageNumber === 3) throw new Error("provider detail that must not escape");
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 5));
      return { pageNumber };
    },
    controller,
  );

  assert.equal(controller.signal.aborted, true);
  assert.equal(results.some((result) => result?.ok === false && result.pageNumber === 3), true);
  assert.equal(started.includes(4), false);
  assert.equal(started.includes(5), false);
  assert.equal(started.includes(6), false);
  assert.equal(results.filter(Boolean).length, 2);
  assert.equal(results.slice(2).every((result) => result === undefined), true);
  assert.equal(JSON.stringify(results).includes("provider detail"), false);
});

test("production harness never logs passes, story text, prompts, or image payloads", async () => {
  const source = await readFile(
    new URL("../scripts/measure-production.mjs", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(source, /OPENAI_API_KEY/);
  assert.doesNotMatch(source, /console\.log/);
  assert.doesNotMatch(source, /JSON\.stringify\(\s*storyResult\s*[,)]/);
  assert.doesNotMatch(source, /productionOrigin:/);
  assert.doesNotMatch(source, /responseBody\?\.error/);
  assert.match(source, /--confirm-paid/);
  assert.match(source, /parsedBaseUrl\.protocol !== "https:"/);
  assert.match(source, /safeDiagnostics\(storyResult\.generationDiagnostics\)/);
  assert.match(source, /capturePartial\(storyResult\)/);
  assert.match(source, /firstPageTextReadableMs/);
  assert.match(source, /phase: "provisional"/);
  assert.match(source, /fullStoryReadyMs/);
  assert.match(source, /allNineReadyMs/);
  assert.match(source, /pageOneAnchorToken: pageOne\.pageOneAnchorToken/);
});

test("the full verifier requires explicit paid consent and permits only HTTPS or local loopback", () => {
  const baseArguments = [
    "--image", "/tmp/drawing.png",
    "--label", "Loop Car",
    "--scenario", "block-world",
    "--villain", "echo-mole",
    "--intensity", "mild",
    "--output", "/tmp/verification.json",
    "--defer-art-until-final",
    "--story-only",
    "--confirm-paid",
  ];
  const local = parseVerificationArguments([
    "--base-url", "http://127.0.0.1:3112",
    ...baseArguments,
  ]);
  assert.equal(validateVerificationOptions(local).origin, "http://127.0.0.1:3112");
  assert.equal(local.deferArtUntilFinal, true);
  assert.equal(local.storyOnly, true);
  assert.equal(local.intensity, "MILD");
  assert.equal(local.readingLevel, "age-6");
  const remote = parseVerificationArguments([
    "--base-url", "https://storygen.example",
    ...baseArguments,
  ]);
  assert.equal(validateVerificationOptions(remote).origin, "https://storygen.example");
  const unsafe = parseVerificationArguments([
    "--base-url", "http://storygen.example",
    ...baseArguments,
  ]);
  assert.throws(() => validateVerificationOptions(unsafe), /HTTPS/);
  assert.throws(
    () => validateVerificationOptions({ ...remote, confirmPaid: false }),
    /one paid story pipeline; --story-only makes no vehicle-state, page-illustration, or narration calls/,
  );
  assert.throws(
    () => validateVerificationOptions({ ...remote, storyOnly: false, confirmPaid: false }),
    /one vehicle-state sheet when required by the vehicle story, nine page illustrations, and nine narration calls/,
  );
  assert.throws(
    () => validateVerificationOptions({ ...remote, audioDirectory: "/tmp/audio" }),
    /cannot be combined with --story-only/,
  );
  assert.throws(
    () => validateVerificationOptions({ ...remote, imageDirectory: "/tmp/images" }),
    /cannot be combined with --story-only/,
  );
  assert.throws(
    () => validateVerificationOptions({ ...remote, intensity: "THRILLING", readingLevel: "age-7-9" }),
    /single story control/,
  );
});

test("the full verifier keeps craft evidence but rejects credentials and embedded media", () => {
  const outline = sanitizeOutline({
    creationName: "Loop Car",
    drawingSummary: "A blue loop car.",
    creationDescriptors: ["blue loop", "red wheels", "yellow flag"],
    visualBible: "Warm watercolor.",
    intensity: "ADVENTURE",
    costOfFailure: "The rescue bridge will collapse into the tide.",
    tickingResource: {
      name: "bridge integrity",
      page4: "three braces hold",
      page5: "two braces hold",
      page6: "the last brace splits",
    },
    lastingConsequence: "Loop Car's yellow flag tears away and remains lost.",
    safeEndingHook: "",
    want: "finish Loop Car's lantern test before moonrise",
    villainMenace: `${redlineVillain.name} lines up a ramming strike against Loop Car's only bridge.`,
    villainReveal: `${redlineVillain.name} destroys each route so no rival can enter its barricaded circuit.`,
    villainClue1: redlineVillain.tell,
    villainClue2: "Burgundy armour chips lie beside the bridge's broken support.",
    villainMethod: redlineVillain.method,
    villainTell: redlineVillain.tell,
    villainWeakness: redlineVillain.weakness,
    villainScaleAndTemperament: redlineVillain.scaleAndTemperament,
    page7Insight: "Sam realizes the glowing boost shutters lock the rival's steering, so Loop Car's yellow flag can draw a false straight line toward the fallen barrier.",
    page8ChildAction: "Sam plants the yellow flag along the false line and clears the lane before the boost begins.",
    page8VillainResponse: `${redlineVillain.name} charges after the false lead and wedges itself against its own fallen barrier.`,
    page8Counterfactual: "fails_without_child",
    chekhovElement: "blue loop",
    page1ClosingImage: "Sam and Loop Car cup one lantern beam",
    moral: "Share the light.",
    pages: Array.from({ length: 9 }, (_, index) => ({
      pageNumber: index + 1,
      goal: `Goal ${index + 1}`,
      obstacle: `Obstacle ${index + 1}`,
      turn: `Turn ${index + 1}`,
      link: { connective: index ? "therefore" : "start", cause: "cause", effect: "effect" },
      emotion: "watchful",
      charactersPresent: ["Sam", "Loop Car", ...(index >= 3 && index <= 7 ? [redlineVillain.name] : [])],
      moralThread: "Sam shares what he notices.",
    })),
  });
  assert.equal(outline.pages.length, 9);
  assert.equal(outline.want, "finish Loop Car's lantern test before moonrise");
  assert.equal(outline.intensity, "ADVENTURE");
  assert.equal(outline.costOfFailure, "The rescue bridge will collapse into the tide.");
  assert.equal(outline.tickingResource.page6, "the last brace splits");
  assert.match(outline.lastingConsequence, /remains lost/);
  assert.equal(outline.villainClue1, redlineVillain.tell);
  assert.equal(outline.villainClue2, "Burgundy armour chips lie beside the bridge's broken support.");
  assert.equal(outline.villainMenace, `${redlineVillain.name} lines up a ramming strike against Loop Car's only bridge.`);
  assert.equal(outline.villainMethod, redlineVillain.method);
  assert.equal(outline.villainTell, redlineVillain.tell);
  assert.equal(outline.villainWeakness, redlineVillain.weakness);
  assert.equal(outline.villainScaleAndTemperament, redlineVillain.scaleAndTemperament);
  assert.match(outline.page7Insight, /boost shutters lock the rival's steering/);
  assert.match(outline.page8ChildAction, /plants the yellow flag along the false line/);
  assert.equal(outline.page8VillainResponse, `${redlineVillain.name} charges after the false lead and wedges itself against its own fallen barrier.`);
  assert.equal(outline.page8Counterfactual, "fails_without_child");
  assert.doesNotThrow(() => assertSerializedReportIsSafe(JSON.stringify({ outline })));
  assert.throws(
    () => assertSerializedReportIsSafe(JSON.stringify({ artToken: "secret" })),
    /forbidden private field/,
  );
  assert.throws(
    () => assertSerializedReportIsSafe(JSON.stringify({ image: "data:image/png;base64,AAAA" })),
    /embedded media/,
  );
});

test("story-only verification calls no vehicle-state, page-art, or narration endpoint", async () => {
  const calledPaths = [];
  const outline = {
    creationName: "Loop Car",
    creationType: "VEHICLE",
    villainMethod: redlineVillain.method,
    villainTell: redlineVillain.tell,
    villainWeakness: redlineVillain.weakness,
    villainScaleAndTemperament: redlineVillain.scaleAndTemperament,
    page7Insight: "Sam sees that the boost shutters lock the rival's steering, and Loop Car's flag can mark a false straight line.",
    page8ChildAction: "Sam plants the flag toward the fallen barrier and races clear before the boost begins.",
    page8VillainResponse: `${redlineVillain.name} follows the decoy line and wedges itself against its own barrier.`,
    page8Counterfactual: "fails_without_child",
    pages: Array.from({ length: 9 }, (_, index) => ({
      pageNumber: index + 1,
      scene: `Scene ${index + 1}`,
      charactersPresent: ["Sam", "Loop Car", ...(index >= 3 && index <= 7 ? [redlineVillain.name] : [])],
    })),
  };
  const story = {
    title: "Loop Car and the False Line",
    moral: "Use what you notice.",
    readingLevel: "age-6",
    intensity: "MILD",
    outline,
    pages: Array.from({ length: 9 }, (_, index) => ({
      title: `Page ${index + 1}`,
      text: `Sam drives Loop Car through scene ${index + 1}.`,
      charactersPresent: ["Sam", "Loop Car", ...(index >= 3 && index <= 7 ? [redlineVillain.name] : [])],
    })),
  };
  const options = parseVerificationArguments([
    "--base-url", "https://storygen.example",
    "--image", fileURLToPath(new URL("fixtures/live/red-wing-car.png", import.meta.url)),
    "--label", "Loop Car",
    "--scenario", "city",
    "--villain", "ribbon-racer",
    "--intensity", "mild",
    "--output", "/tmp/story-only-verification.json",
    "--story-only",
    "--confirm-paid",
  ]);

  const report = await runProductionVerification(options, {
    fetchImpl: async (url) => {
      calledPaths.push(url.pathname);
      assert.equal(url.pathname, "/api/generate-story");
      return new Response(JSON.stringify(story), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  assert.equal(report.outcome, "completed");
  assert.equal(report.configuration.storyOnly, true);
  assert.equal(report.configuration.intensity, "MILD");
  assert.equal(report.configuration.audioFilesSaved, false);
  assert.equal(report.configuration.artDeferredUntilFinal, false);
  assert.deepEqual(calledPaths, ["/api/generate-story"]);
  assert.deepEqual(report.generation.images, []);
  assert.deepEqual(report.generation.narration, []);
  assert.equal("vehicleStates" in report.generation, false);
  assert.equal(report.generation.latency.pageOneArtReadyMs, null);
  assert.equal(report.generation.latency.allNineImagesReadyMs, null);
  assert.deepEqual(report.runState.imagePages, {
    started: [],
    completed: [],
    failed: [],
    notStarted: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  });
  assert.deepEqual(report.runState.narrationPages, {
    started: [],
    completed: [],
    failed: [],
    notStarted: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  });
  assert.equal(report.generation.beatOutline.page8Counterfactual, "fails_without_child");
  assert.equal(report.generation.beatOutline.page8ChildAction, outline.page8ChildAction);
  assert.equal(report.generation.beatOutline.page8VillainResponse, outline.page8VillainResponse);
});

test("vehicle verification skips provisional art and buys exactly one final state sheet", async () => {
  const requests = [];
  const outline = {
    creationName: "Loop Car",
    creationType: "VEHICLE",
    villainMethod: redlineVillain.method,
    villainTell: redlineVillain.tell,
    villainWeakness: redlineVillain.weakness,
    villainScaleAndTemperament: redlineVillain.scaleAndTemperament,
    page7Insight: "Sam sees the locked steering and points his bright flag at the barrier.",
    page8ChildAction: "Sam sweeps the flag into a false straight lane and races clear.",
    page8VillainResponse: `${redlineVillain.name} follows the false lane and wedges itself.`,
    page8Counterfactual: "fails_without_child",
    pages: Array.from({ length: 9 }, (_, index) => ({
      pageNumber: index + 1,
      scene: `Scene ${index + 1}`,
      charactersPresent: ["Sam", "Loop Car"],
    })),
  };
  const pages = Array.from({ length: 9 }, (_, index) => ({
    title: `Page ${index + 1}`,
    text: `Sam drives Loop Car through scene ${index + 1}.`,
    charactersPresent: ["Sam", "Loop Car"],
  }));
  const finalArtToken = "signed-final-art-token";
  const provisionalArtToken = "signed-provisional-art-token";
  const imageDataUrl = `data:image/webp;base64,${"A".repeat(128)}`;
  const jsonResponse = (body) => new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
  const options = parseVerificationArguments([
    "--base-url", "https://storygen.example",
    "--image", fileURLToPath(new URL("fixtures/live/red-wing-car.png", import.meta.url)),
    "--label", "Loop Car",
    "--scenario", "city",
    "--villain", "ribbon-racer",
    "--intensity", "mild",
    "--output", "/tmp/vehicle-verification.json",
    "--confirm-paid",
  ]);

  const report = await runProductionVerification(options, {
    fetchImpl: async (url, init) => {
      const payload = JSON.parse(init.body);
      requests.push({ path: url.pathname, payload });
      if (url.pathname === "/api/generate-story") {
        return jsonResponse({
          title: "Loop Car and the False Line",
          moral: "Use what you notice.",
          readingLevel: "age-6",
          intensity: "MILD",
          creationType: "VEHICLE",
          outline,
          pages,
          artToken: finalArtToken,
          partialRevision: 1,
          partialStory: {
            creationType: "VEHICLE",
            pages: pages.slice(0, 1),
          },
          provisionalArtToken,
        });
      }
      if (url.pathname === "/api/generate-vehicle-states") {
        assert.equal(payload.artToken, finalArtToken);
        return jsonResponse({
          imageDataUrl,
          vehicleStateToken: "signed-final-state-token",
        });
      }
      if (url.pathname === "/api/generate-page-image") {
        assert.equal(payload.artToken, finalArtToken);
        assert.equal(payload.vehicleStateToken, "signed-final-state-token");
        return jsonResponse({
          imageDataUrl,
          ...(payload.pageNumber === 1
            ? { pageOneAnchorToken: "signed-page-one-anchor" }
            : {}),
        });
      }
      if (url.pathname === "/api/generate-page-narration") {
        assert.equal(payload.artToken, finalArtToken);
        return new Response(Buffer.alloc(128), {
          status: 200,
          headers: { "content-type": "audio/mpeg" },
        });
      }
      throw new Error(`Unexpected endpoint: ${url.pathname}`);
    },
  });

  const stateRequests = requests.filter(({ path }) => path === "/api/generate-vehicle-states");
  const imageRequests = requests.filter(({ path }) => path === "/api/generate-page-image");
  assert.equal(report.outcome, "completed");
  assert.equal(stateRequests.length, 1);
  assert.equal(imageRequests.length, 9);
  assert.equal(requests.some(({ payload }) => payload.artToken === provisionalArtToken), false);
  assert.equal(report.generation.images.every(({ phase }) => phase === "final"), true);
  assert.equal(report.generation.vehicleStates.responseBytes > 0, true);
});

test("the full verifier retains only safe terminal generation evidence", () => {
  assert.deepEqual(sanitizeGenerationFailure({
    stage: "prose_validation",
    attempt: 2,
    totalWords: 701.6,
    validationCodes: [
      "prose-page-2-outline-beat",
      "prose-page-2-outline-beat",
      "not safe",
      "prose-page-7-outline-beat",
    ],
    storyText: "must not escape",
    providerId: "resp_must_not_escape",
  }), {
    stage: "prose_validation",
    attempt: 2,
    totalWords: 702,
    validationCodes: [
      "prose-page-2-outline-beat",
      "prose-page-7-outline-beat",
    ],
  });
  assert.equal(sanitizeGenerationFailure({ stage: "provider_raw" }), null);
});

function modernVerificationStory(vehicleStatesRequired = false) {
  return {
    title: "Loop Car and the Floating Bells",
    moral: "Listen before you rush.",
    synopsis: "Sam follows a quiet bell across a floating market.",
    want: "find the missing bell before the market closes",
    readingLevel: "age-6",
    intensity: "MILD",
    creationName: "Loop Car",
    creationType: "VEHICLE",
    scenePlanVersion: 1,
    vehicleStatesRequired,
    narrationGuide: "Speak softly; let each bell leave a short pause.",
    adventureFingerprint: {
      storyType: "mystery",
      centralProblem: "a missing bell",
      setPiece: "floating market",
      resolution: "follow the echo using the hollow loop",
      emotionalArc: "impatience becomes attention",
      featurePayoff: "the hollow loop catches the bell's echo",
      villainRole: "absent",
    },
    pages: Array.from({ length: 9 }, (_, index) => ({
      title: `Page ${index + 1}`,
      text: `Sam listens to Loop Car in the floating market on page ${index + 1}.`,
      charactersPresent: ["Sam", "Loop Car"],
      narrationDirection: "Pause before the quiet bell rings.",
      scene: {
        locationKind: "landmark",
        location: "The floating market",
        timeOfDay: "dusk",
        lighting: "Warm lantern reflections",
        framing: index === 2 ? "close" : "wide",
        action: "Sam tilts the hollow loop toward the faint bell.",
        vehicleState: vehicleStatesRequired && index >= 2 ? "adapted" : "unchanged",
        vehicleChange: vehicleStatesRequired && index >= 2 ? "A paper listening funnel rests in the loop." : "",
        tension: index === 2 ? "suspenseful" : "curious",
      },
    })),
  };
}

function verificationOptions(...extra) {
  return parseVerificationArguments([
    "--base-url", "https://storygen.example",
    "--image", fileURLToPath(new URL("fixtures/live/red-wing-car.png", import.meta.url)),
    "--label", "Loop Car",
    "--scenario", "city",
    "--villain", "none",
    "--intensity", "mild",
    "--output", "/tmp/modern-verification.json",
    "--confirm-paid",
    ...extra,
  ]);
}

const verificationJson = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json" },
});

test("explicit story providers reach only the story pipeline and appear in the sanitized report", async () => {
  for (const storyProvider of ["sol6", "sol", "claude", "astra", "openai"]) {
    const options = verificationOptions("--story-only", "--story-provider", storyProvider);
    const calls = [];
    const story = { ...modernVerificationStory(), storyProvider };
    const report = await runProductionVerification(options, {
      fetchImpl: async (url, init) => {
        calls.push(url.pathname);
        assert.equal(url.pathname, "/api/generate-story");
        assert.equal(JSON.parse(init.body).storyProvider, storyProvider);
        return verificationJson(story);
      },
    });
    assert.equal(report.outcome, "completed");
    assert.equal(report.configuration.storyProvider, storyProvider);
    assert.equal(report.generation.story.storyProvider, storyProvider);
    assert.deepEqual(calls, ["/api/generate-story"]);
    assert.deepEqual(report.generation.images, []);
    assert.deepEqual(report.generation.narration, []);
    assert.equal("vehicleStates" in report.generation, false);
    assert.deepEqual(report.generation.beatOutline.pages[2].scene, story.pages[2].scene);
    assert.deepEqual(report.generation.story.adventureFingerprint, story.adventureFingerprint);
    assert.equal(report.generation.story.narrationGuide, story.narrationGuide);
    assert.equal(report.generation.story.pages[2].narrationDirection, story.pages[2].narrationDirection);
    assert.doesNotThrow(() => assertSerializedReportIsSafe(JSON.stringify(report)));
    assert.throws(
      () => validateVerificationOptions({ ...options, confirmPaid: false }),
      /--confirm-paid/,
    );
  }
});

test("provider selection validates before any paid request and remains optional", async () => {
  let calls = 0;
  await assert.rejects(runProductionVerification(verificationOptions("--story-provider", "unknown"), {
    fetchImpl: async () => { calls += 1; throw new Error("must not call"); },
  }), /--story-provider must be sol6, sol, claude, astra, or openai/);
  assert.equal(calls, 0);
  assert.throws(() => parseVerificationArguments(["--story-provider"]), /needs a value/);
  const report = await runProductionVerification(verificationOptions("--story-only"), {
    fetchImpl: async (_url, init) => {
      assert.equal("storyProvider" in JSON.parse(init.body), false);
      return verificationJson(modernVerificationStory());
    },
  });
  assert.equal(report.outcome, "completed");
  assert.equal(report.configuration.storyProvider, null);
  assert.equal(report.generation.story.storyProvider, null);
});

test("modern scenes, narration directions, and fingerprints are whitelisted and sanitized", () => {
  const story = modernVerificationStory();
  story.pages[0].scene.location = "storygen.example market resp_location";
  story.pages[0].scene.artToken = "private-scene-token";
  story.pages[0].narrationDirection = "Pause at storygen.example before resp_voice.";
  story.adventureFingerprint.centralProblem = "Find resp_bell at storygen.example";
  story.adventureFingerprint.jobToken = "private-fingerprint-token";
  story.narrationGuide = "Listen at storygen.example; resp_guide data:audio/mpeg;base64,AAAA";
  story.storyProvider = "resp_private_provider";
  story.artToken = "private-story-token";
  const outline = sanitizeOutline(story, "storygen.example");
  const section = createSanitizedStorySection(story, "storygen.example");
  for (const sanitized of [outline, section]) {
    assert.equal(sanitized.scenePlanVersion, 1);
    assert.equal(sanitized.vehicleStatesRequired, false);
    assert.equal(sanitized.pages[0].scene.location, "[redacted host] market [redacted provider id]");
    assert.equal(sanitized.adventureFingerprint.centralProblem, "Find [redacted provider id] at [redacted host]");
    assert.equal(sanitized.narrationGuide, "Listen at [redacted host]; [redacted provider id] [redacted embedded data]");
    assert.equal(sanitized.pages[0].narrationDirection, "Pause at [redacted host] before [redacted provider id].");
    const json = JSON.stringify(sanitized);
    assert.doesNotThrow(() => assertSerializedReportIsSafe(json));
    assert.doesNotMatch(json, /private-|storygen\.example|resp_/u);
  }
  assert.equal(section.storyProvider, null);
  assert.equal(sanitizeOutline({ pages: [{ scene: "Legacy garage opening" }] }).pages[0].scene, "Legacy garage opening");
});

test("modern vehicle verification buys a sheet only for declared physical changes", async () => {
  for (const required of [false, true]) {
    const requests = [];
    const imageDataUrl = `data:image/webp;base64,${"A".repeat(128)}`;
    const report = await runProductionVerification(verificationOptions(), {
      fetchImpl: async (url, init) => {
        const payload = JSON.parse(init.body);
        requests.push({ path: url.pathname, payload });
        if (url.pathname === "/api/generate-story") {
          return verificationJson({ ...modernVerificationStory(required), artToken: "modern-art-pass" });
        }
        if (url.pathname === "/api/generate-vehicle-states") {
          assert.equal(required, true, "An unchanged modern car must not buy a state sheet");
          return verificationJson({ imageDataUrl, vehicleStateToken: "modern-state-pass" });
        }
        if (url.pathname === "/api/generate-page-image") {
          assert.equal("vehicleStateToken" in payload, required);
          assert.equal("vehicleStateDataUrl" in payload, required);
          if (required) assert.equal(payload.vehicleStateToken, "modern-state-pass");
          return verificationJson({
            imageDataUrl,
            ...(payload.pageNumber === 1 ? { pageOneAnchorToken: "modern-anchor-pass" } : {}),
          });
        }
        if (url.pathname === "/api/generate-page-narration") {
          return new Response(Buffer.alloc(128), { status: 200, headers: { "content-type": "audio/mpeg" } });
        }
        throw new Error(`Unexpected endpoint: ${url.pathname}`);
      },
    });
    assert.equal(report.outcome, "completed");
    assert.equal(requests.filter(({ path }) => path === "/api/generate-vehicle-states").length, required ? 1 : 0);
    assert.equal(requests.filter(({ path }) => path === "/api/generate-page-image").length, 9);
    assert.equal(requests.filter(({ path }) => path === "/api/generate-page-narration").length, 9);
    assert.equal("vehicleStates" in report.generation, required);
    assert.equal(report.generation.story.vehicleStatesRequired, required);
  }
});

test("an unrelated art conflict never triggers a state-sheet purchase for an intact modern car", async () => {
  const calls = [];
  const report = await runProductionVerification(verificationOptions(), {
    fetchImpl: async (url) => {
      calls.push(url.pathname);
      if (url.pathname === "/api/generate-story") {
        return verificationJson({ ...modernVerificationStory(), artToken: "modern-art-pass" });
      }
      assert.equal(url.pathname, "/api/generate-page-image");
      return verificationJson({ error: "A continuity reference is invalid." }, 409);
    },
  });
  assert.equal(report.outcome, "failed");
  assert.deepEqual(calls, ["/api/generate-story", "/api/generate-page-image"]);
  assert.equal("vehicleStates" in report.generation, false);
});


test("new verification intensity recipes use age-six language and legacy reading-only recipes remain valid", () => {
  for (const intensity of ["mild", "adventure", "thrilling"]) {
    const options = verificationOptions("--intensity", intensity);
    options.readingLevel = "";
    validateVerificationOptions(options);
    assert.equal(options.readingLevel, "age-6");
    assert.equal(options.intensity, intensity.toUpperCase());
    assert.doesNotThrow(() => validateVerificationOptions({ ...options, readingLevel: "age-6" }));
  }
  for (const [readingLevel, intensity] of [["age-6", "MILD"], ["age-7-9", "ADVENTURE"]]) {
    const options = verificationOptions();
    options.intensity = "";
    options.readingLevel = readingLevel;
    validateVerificationOptions(options);
    assert.equal(options.intensity, intensity);
    assert.equal(options.readingLevel, readingLevel, "legacy selection remains distinguishable in the report");
  }
});

test("verification diagnostics retain only bounded advisory codes and repaired page numbers", () => {
  const diagnostics = safeVerificationDiagnostics({
    totalMs: 12.7,
    advisoryCodes: ["page-4-lexical-wound-injury", "page-4-lexical-wound-injury", "resp_private", "https://private.example", "x".repeat(81), 7,
      ...Array.from({ length: 30 }, (_, index) => `advisory-${index}`)],
    repairedPages: [9, 1, 9, 0, 10, 1.5, "2", null],
    storyText: "private story text", providerId: "resp_private", capability: "private capability",
  });
  assert.equal(diagnostics.totalMs, 13);
  assert.equal(diagnostics.advisoryCodes.length, 20);
  assert.equal(diagnostics.advisoryCodes[0], "page-4-lexical-wound-injury");
  assert.ok(diagnostics.advisoryCodes.every((code) => /^[a-z0-9-]{1,80}$/u.test(code)));
  assert.deepEqual(diagnostics.repairedPages, [1, 9]);
  assert.equal("storyText" in diagnostics, false);
  assert.equal("providerId" in diagnostics, false);
  assert.equal("capability" in diagnostics, false);
  assert.doesNotThrow(() => assertSerializedReportIsSafe(JSON.stringify(diagnostics)));
  assert.deepEqual(safeVerificationDiagnostics({ advisoryCodes: "untrusted", repairedPages: { 1: true } }), {});
});
