import assert from "node:assert/strict";
import test from "node:test";
import {
  createArtTokenFromDrawingDigest,
  createPageOneAnchorToken,
  createProvisionalArtTokenFromDrawingDigest,
  createStoryContinuityId,
  createStoryJobToken,
  pageOneAnchorMatchesToken,
  readArtToken,
  readStoryJobToken,
} from "../app/api/generation-token.js";
import { createStoryStatusResponse } from "../app/api/generate-story-status/story-status.js";
import {
  applyStreamEvent,
  buildPartialStory,
  consumeProseEventStream,
  extractPartialProse,
  inspectDeterministicEarlyPage,
} from "../app/api/generate-story-status/prose-stream.js";

const apiKey = "incremental-test-key";
const drawingDigest = "drawing-digest-that-is-long-enough-for-a-job-pass";

function fixture() {
  const creationName = "Loop Car";
  const descriptors = [
    "bright blue loop-shaped body",
    "exactly two chunky red wheels",
    "one crooked yellow flag",
  ];
  const outlinePages = Array.from({ length: 9 }, (_, index) => ({
    pageNumber: index + 1,
    scene: index === 0
      ? `Explore Doodle Island with the ${descriptors[2]}. A paper obstacle blocks clue 1. The clue changes the route at step 1.`
      : `Follow clue ${index + 1} across Doodle Island. A paper obstacle blocks clue ${index + 1}. The clue changes the route at step ${index + 1}.`,
    charactersPresent: ["Sam", creationName],
  }));
  const outline = {
    creationName,
    drawingSummary: "A blue loop car with two red wheels and a crooked yellow flag.",
    creationDescriptors: descriptors,
    visualBible: "Warm watercolor and colored-pencil Doodle Island scenes keep the blue loop body, two red wheels, and crooked yellow flag exactly consistent.",
    want: `Explore Doodle Island with the ${descriptors[2]}`,
    synopsis: "Sam wants to explore Doodle Island with the one crooked yellow flag. Paper obstacles block each clue along the glowing roads until the route falls apart at the worst moment. Sam's eager push makes it worse, but then he notices the crooked flag leaning toward the one firm line. Following it turns the wheel marks into a route, and they ride home to the shore where they began.",
    villainMenace: "",
    villainReveal: "",
    villainClue1: "",
    villainClue2: "",
    chekhovElement: descriptors[2],
    page1ClosingImage: "Sam and Loop Car beside the newly glowing road",
    moral: "Careful listening helps good ideas grow.",
    pages: outlinePages,
  };
  const pageOne = {
    title: "The crooked clue",
    text: `Sam said he wanted to ${outline.want}. “Which way would you choose?” he asked Loop Car as its ${descriptors[2]} bobbed over a blank patch of Doodle Island. He slowed the exactly two chunky red wheels, listened to a faint papery rustle, and noticed the flag lean toward a blue line hidden beneath the folded shore. Loop Car waited while Sam compared the line with its bright blue loop-shaped body. Together they followed the tiny mark until it widened into a glowing road.`,
    beat: "setting out",
    mood: "wondrous",
    imageAlt: "Sam and Loop Car discover a glowing road on Doodle Island.",
    illustrationPrompt: "Show Sam and Loop Car alone beside a folded paper shore as the crooked yellow flag points toward a glowing blue road.",
    charactersPresent: ["Sam", creationName],
  };
  const pageTwo = {
    title: "A road that sings",
    text: "Loop Car rolled onto the glowing line, and every careful wheel turn made a different paper note. Sam listened instead of racing ahead. A low note curved left, a bright note curled right, and the quietest one revealed a bridge sketched beneath the sand. Loop Car traced the tune with its wheels while Sam clapped the rhythm back. Therefore the musical road rose into a gentle ramp, carrying both friends toward the next folded hill without adding anyone else to their adventure.",
    beat: "the road sings",
    mood: "curious",
    imageAlt: "Sam and Loop Car follow a musical glowing road toward a paper hill.",
    illustrationPrompt: "Show only Sam and Loop Car following a musical glowing road that curls into a paper ramp beneath a warm watercolor sky.",
    charactersPresent: ["Sam", creationName],
  };
  const header = {
    title: "Sam and the Loop Road",
    creationName,
    creationType: "VEHICLE",
    drawingSummary: outline.drawingSummary,
    creationDescriptors: descriptors,
    physicalFeatures: descriptors,
    visualBible: outline.visualBible,
    worldId: "ocean",
    worldName: "Tideglass Bay",
    supportingCharacterId: "none",
    intensity: "ADVENTURE",
    synopsis: outline.synopsis,
    want: outline.want,
    moral: "",
    ledgerSummary: "Sam and Loop Car followed the singing road home.",
    callbackSourceId: "",
    callbackUsed: "",
  };
  const context = {
    scenarioId: "ocean",
    scenario: "Tideglass Bay — tide roads, lantern buoys, and glassy shallows",
    badGuyId: null,
    badGuy: null,
    selectedInterests: [],
    drawingHint: creationName,
    readingLevel: "age-7-9",
    intensity: "ADVENTURE",
  };
  return { outline, header, context, pageOne, pageTwo };
}

function prosePrefix({ header, pageOne, pageTwo }) {
  const complete = JSON.stringify({ ...header, pages: [pageOne, pageTwo] });
  return complete.slice(0, -2);
}

function streamEvent(sequenceNumber, delta, overrides = {}) {
  return {
    type: "response.output_text.delta",
    sequence_number: sequenceNumber,
    item_id: "msg_story",
    output_index: 0,
    content_index: 0,
    delta,
    ...overrides,
  };
}

function sseResponse(events, fragmentLength = 17) {
  const text = events.map((event) => `event: ${event.type}\r\ndata: ${JSON.stringify(event)}\r\n\r\n`).join("");
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    start(controller) {
      for (let index = 0; index < text.length; index += fragmentLength) {
        controller.enqueue(encoder.encode(text.slice(index, index + fragmentLength)));
      }
      controller.close();
    },
  }), {
    headers: { "content-type": "text/event-stream" },
  });
}

test("a quiet stream ends at its slice deadline instead of waiting for the socket", async () => {
  // A live event stream that has gone quiet does not tear down until its
  // request is aborted, so awaiting its close turned every five-second read
  // slice into a full twenty-second poll. The slice must return with what it
  // has and let the socket go.
  let cancelCalls = 0;
  const reader = {
    read: () => new Promise(() => {}),
    cancel: () => {
      cancelCalls += 1;
      return new Promise(() => {});
    },
  };
  const startedAt = Date.now();
  const state = await consumeProseEventStream(
    { body: { getReader: () => reader } },
    { responseId: "resp_quiet", cursor: 4, text: "partial" },
    { maxReadMs: 80 },
  );
  const elapsed = Date.now() - startedAt;

  assert.ok(elapsed < 2_000, `a quiet slice should not outlive its deadline: ${elapsed}ms`);
  assert.equal(cancelCalls, 1, "the stream should still be released");
  // Whatever the slice already held is preserved for the next resume.
  assert.equal(state.responseId, "resp_quiet");
  assert.equal(state.cursor, 4);
  assert.equal(state.text, "partial");
  assert.equal(state.terminalResponse, null);
});

test("resumable prose events ignore replayed cursors and keep one output tuple", async () => {
  const prefix = prosePrefix(fixture());
  const midpoint = Math.floor(prefix.length / 2);
  const first = await consumeProseEventStream(sseResponse([
    {
      type: "response.created",
      sequence_number: 0,
      response: { id: "resp_stream_story", status: "in_progress" },
    },
    streamEvent(1, prefix.slice(0, midpoint)),
  ]), {}, { maxReadMs: 1_000 });

  assert.equal(first.responseId, "resp_stream_story");
  assert.equal(first.cursor, 1);
  assert.equal(first.text, prefix.slice(0, midpoint));

  const resumed = await consumeProseEventStream(sseResponse([
    streamEvent(1, "duplicate text that must be ignored"),
    streamEvent(2, "wrong output", { item_id: "msg_other" }),
    streamEvent(3, prefix.slice(midpoint)),
  ]), first, { maxReadMs: 1_000 });
  assert.equal(resumed.cursor, 3);
  assert.equal(resumed.text, prefix);
  assert.equal(resumed.text.includes("duplicate text"), false);
  assert.equal(resumed.text.includes("wrong output"), false);
});

test("a stream slice closes as soon as the next complete page can be validated", async () => {
  const { header, pageOne, pageTwo } = fixture();
  const headerJson = JSON.stringify({ ...header, pages: [] });
  const pagesMarker = headerJson.lastIndexOf("[]");
  const firstPageDelta = `${headerJson.slice(0, pagesMarker + 1)}${JSON.stringify(pageOne)}`;
  const secondPageDelta = `,${JSON.stringify(pageTwo)}]}`;
  const stopped = await consumeProseEventStream(sseResponse([
    {
      type: "response.created",
      sequence_number: 0,
      response: { id: "resp_stop_after_page", status: "in_progress" },
    },
    streamEvent(1, firstPageDelta),
    streamEvent(2, secondPageDelta),
  ]), {}, {
    maxReadMs: 1_000,
    stopWhen: (state) => extractPartialProse(state.text).pages.length >= 1,
  });

  assert.equal(stopped.cursor, 1);
  assert.equal(extractPartialProse(stopped.text).pages.length, 1);
});

test("a quiet provider stream returns at the slice deadline without waiting for the outer timeout", async () => {
  let cancelCalls = 0;
  const quietResponse = {
    body: {
      getReader() {
        return {
          read: () => new Promise(() => {}),
          cancel: async () => {
            cancelCalls += 1;
          },
        };
      },
    },
  };
  const startedAt = performance.now();
  const result = await Promise.race([
    consumeProseEventStream(quietResponse, {}, { maxReadMs: 15 }),
    new Promise((_, rejectPromise) => {
      setTimeout(
        () => rejectPromise(new Error("stream slice missed its own deadline")),
        200,
      );
    }),
  ]);

  assert.equal(result.status, "in_progress");
  assert.equal(cancelCalls, 1);
  assert.equal(performance.now() - startedAt < 150, true);
});

test("stream event application is deterministic for an older signed checkpoint", () => {
  const initial = {
    cursor: 4,
    text: "accepted",
    itemId: "msg_story",
    outputIndex: 0,
    contentIndex: 0,
  };
  const replayed = structuredClone(initial);
  applyStreamEvent(replayed, streamEvent(4, "-duplicate"));
  assert.deepEqual(replayed, initial);
  applyStreamEvent(replayed, streamEvent(7, "-next"));
  assert.equal(replayed.cursor, 7);
  assert.equal(replayed.text, "accepted-next");
});

test("partial parser finds the structural pages key and validates two balanced pages", () => {
  const value = fixture();
  value.header.drawingSummary = "A drawing whose note literally says \\\"pages\\\": [not a real array].";
  value.outline.drawingSummary = value.header.drawingSummary;
  const extracted = extractPartialProse(prosePrefix(value));

  assert.equal(extracted.kind, "parsed");
  assert.equal(extracted.pages.length, 2);
  const pageOne = inspectDeterministicEarlyPage({
    header: extracted.header,
    pages: extracted.pages,
    pageNumber: 1,
    outline: null,
    context: value.context,
  });
  const pageTwo = inspectDeterministicEarlyPage({
    header: extracted.header,
    pages: extracted.pages,
    pageNumber: 2,
    outline: null,
    context: value.context,
  });
  assert.equal(pageOne.kind, "valid");
  assert.equal(pageTwo.kind, "valid");
  assert.equal(pageOne.page.beat, "setting out");
  assert.equal(pageTwo.page.beat, "the road sings");
  assert.equal(pageTwo.page.mood, "curious");
});

test("deterministic early-page gate rejects a page one without both heroes", () => {
  const value = fixture();
  const extracted = extractPartialProse(prosePrefix(value));
  extracted.pages[0] = {
    ...extracted.pages[0],
    charactersPresent: ["Loop Car"],
  };
  assert.equal(inspectDeterministicEarlyPage({
    header: extracted.header,
    pages: extracted.pages,
    pageNumber: 1,
    outline: null,
    context: value.context,
  }).kind, "invalid");
});

test("signed v3 recovery pass survives reload with its stream cursor and frozen page", async () => {
  const value = fixture();
  const continuityId = await createStoryContinuityId({
    responseId: "resp_outline_origin",
    drawingDigest,
  }, apiKey);
  const extracted = extractPartialProse(prosePrefix(value));
  const accepted = inspectDeterministicEarlyPage({
    header: extracted.header,
    pages: extracted.pages,
    pageNumber: 1,
    outline: null,
    context: value.context,
  });
  const token = await createStoryJobToken({
    responseId: "resp_stream_story",
    attempt: 0,
    stage: "prose",
    outline: null,
    pipelineStartedAt: Date.now(),
    stageStartedAt: Date.now(),
    outlineLatencyMs: 10,
    outlineAttempts: 1,
    proseLatencyMs: 0,
    proseAttempts: 1,
    outlineClassifierLatencyMs: 4,
    outlineClassifierCalls: 1,
    classifierLatencyMs: 0,
    classifierCalls: 0,
    continuityId,
    streamEnabled: true,
    streamCursor: 17,
    streamText: prosePrefix(value),
    streamItemId: "msg_story",
    streamOutputIndex: 0,
    streamContentIndex: 0,
    storyTitle: value.header.title,
    frozenPages: [accepted.page],
    partialsDisabled: false,
    earlyClassifierLatencyMs: 5,
    earlyClassifierCalls: 1,
    drawingDigest,
    drawingHint: "Loop Car",
    scenario: "ocean",
    badGuy: null,
    interests: [],
    intensity: "ADVENTURE",
    readingLevel: "age-7-9",
  }, apiKey);
  const recovered = await readStoryJobToken(token, apiKey);

  assert.equal(recovered.version, 3);
  assert.equal(recovered.streamCursor, 17);
  assert.equal(recovered.streamItemId, "msg_story");
  assert.deepEqual(recovered.frozenPages, [accepted.page]);
  assert.equal(buildPartialStory(recovered).pages.length, 1);
});

test("page-one anchor made from a provisional pass remains valid for the final pass", async () => {
  const value = fixture();
  const continuityId = await createStoryContinuityId({
    responseId: "resp_outline_origin",
    drawingDigest,
  }, apiKey);
  const extracted = extractPartialProse(prosePrefix(value));
  const acceptedPages = [1, 2].map((pageNumber) => inspectDeterministicEarlyPage({
    header: extracted.header,
    pages: extracted.pages,
    pageNumber,
    outline: null,
    context: value.context,
  }).page);
  const partialStory = { ...value.header, pages: acceptedPages.slice(0, 1) };
  const provisionalArtToken = await createProvisionalArtTokenFromDrawingDigest({
    story: partialStory,
    drawingHint: "Loop Car",
    drawingDigest,
    scenario: "ocean",
    badGuy: null,
    continuityId,
  }, apiKey);
  const anchorImage = "data:image/webp;base64,UklGRmZha2VhbmNob3I=";
  const anchor = await createPageOneAnchorToken({
    artToken: provisionalArtToken,
    imageDataUrl: anchorImage,
  }, apiKey);

  const filler = Array.from({ length: 7 }, (_, index) => ({
    ...acceptedPages[1],
    title: `Later page ${index + 3}`,
  }));
  const finalArtToken = await createArtTokenFromDrawingDigest({
    story: { ...value.header, pages: [...acceptedPages, ...filler] },
    drawingHint: "Loop Car",
    drawingDigest,
    scenario: "ocean",
    badGuy: null,
    continuityId,
  }, apiKey);
  assert.equal((await readArtToken(provisionalArtToken, apiKey)).kind, "provisional");
  assert.equal((await readArtToken(finalArtToken, apiKey)).kind, "final");
  assert.equal(await pageOneAnchorMatchesToken({
    token: anchor,
    artToken: finalArtToken,
    imageDataUrl: anchorImage,
  }, apiKey), true);

  const differentContinuity = await createStoryContinuityId({
    responseId: "resp_different_origin",
    drawingDigest,
  }, apiKey);
  const unrelatedFinalToken = await createArtTokenFromDrawingDigest({
    story: { ...value.header, pages: [...acceptedPages, ...filler] },
    drawingHint: "Loop Car",
    drawingDigest,
    scenario: "ocean",
    badGuy: null,
    continuityId: differentContinuity,
  }, apiKey);
  assert.equal(await pageOneAnchorMatchesToken({
    token: anchor,
    artToken: unrelatedFinalToken,
    imageDataUrl: anchorImage,
  }, apiKey), false);
});

test("status replay returns the same two frozen pages and provisional art pass", async (t) => {
  const originalDateNow = Date.now;
  Date.now = () => 1_900_000_000_000;
  t.after(() => { Date.now = originalDateNow; });
  const value = fixture();
  const prefix = prosePrefix(value);
  const continuityId = await createStoryContinuityId({
    responseId: "resp_outline_origin",
    drawingDigest,
  }, apiKey);
  const initialJobToken = await createStoryJobToken({
    responseId: "resp_stream_status",
    wardrobeVersion: 1,
    attempt: 0,
    stage: "prose",
    outline: null,
    pipelineStartedAt: Date.now(),
    stageStartedAt: Date.now(),
    outlineLatencyMs: 10,
    outlineAttempts: 1,
    proseLatencyMs: 0,
    proseAttempts: 1,
    outlineClassifierLatencyMs: 4,
    outlineClassifierCalls: 1,
    classifierLatencyMs: 0,
    classifierCalls: 0,
    continuityId,
    streamEnabled: true,
    streamCursor: 0,
    streamText: "",
    storyTitle: "",
    frozenPages: [],
    partialsDisabled: false,
    earlyClassifierLatencyMs: 0,
    earlyClassifierCalls: 0,
    drawingDigest,
    drawingHint: "Loop Car",
    scenario: "ocean",
    badGuy: null,
    interests: [],
    intensity: "ADVENTURE",
    readingLevel: "age-7-9",
  }, apiKey);
  const request = () => new Request("https://storygen.test/api/generate-story-status", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jobToken: initialJobToken }),
  });
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (init.method === "GET") {
      // The relay's in-flight retrieval carries the accumulated prose so far.
      return Response.json({
        id: "resp_stream_status",
        status: "in_progress",
        output: [{ type: "message", content: [{ type: "output_text", text: prefix }] }],
      });
    }
    return Response.json({
      id: "resp_early_classifier",
      status: "completed",
      output: [{
        type: "message",
        content: [{
          type: "output_text",
          text: JSON.stringify({
            castHonored: true,
            pageSafe: true,
            opensWell: true,
          }),
        }],
      }],
    });
  };

  const first = await createStoryStatusResponse(request(), {
    apiKey,
    fetchImpl,
    providerTimeoutMs: 1_000,
  });
  const replay = await createStoryStatusResponse(request(), {
    apiKey,
    fetchImpl,
    providerTimeoutMs: 1_000,
  });
  const firstBody = await first.json();
  const replayBody = await replay.json();

  assert.equal(first.status, 202);
  assert.equal(firstBody.partialRevision, 2);
  // The cursor now counts characters read from the relayed pass.
  assert.equal(firstBody.streamCursor, prefix.length);
  assert.equal(firstBody.partialStory.pages.length, 2);
  assert.equal(firstBody.jobToken, replayBody.jobToken);
  assert.equal(firstBody.provisionalArtToken, replayBody.provisionalArtToken);
  const recovered = await readStoryJobToken(firstBody.jobToken, apiKey);
  assert.equal(recovered.frozenPages.length, 2);
  assert.equal(recovered.streamText, "");
  const provisional = await readArtToken(firstBody.provisionalArtToken, apiKey);
  assert.equal(provisional.kind, "provisional");
  assert.equal(provisional.pages.length, 2);
  assert.ok(recovered.samOutfitId);
  assert.equal(provisional.samOutfitId, recovered.samOutfitId);
  assert.equal(firstBody.partialStory.samOutfitId, recovered.samOutfitId);
  assert.equal(calls.filter((call) => call.init.method === "GET").length, 2);
});
