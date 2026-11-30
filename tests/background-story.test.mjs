import assert from "node:assert/strict";
import test from "node:test";
import { createOpenAIStoryFetch, resolveStoryJobReasoningEffort } from "../app/api/story-provider.js";
import {
  createDrawingDigest,
  createStoryContinuityId,
  createStoryJobToken,
  readArtToken,
  readStoryJobToken,
} from "../app/api/generation-token.js";
import {
  createBackgroundStoryResponse,
} from "../app/api/generate-story/background-story-generator.js";
import {
  cancelStoryStatusResponse,
  createStoryStatusResponse,
} from "../app/api/generate-story-status/story-status.js";

const apiKey = "test-api-key";
const planningImage = "data:image/jpeg;base64,AAAA";
const artReferenceImage = "data:image/webp;base64,BBBB";

const fourSentences = (seed) => Array.from({ length: 4 }, (_, index) => (
  `${seed} sentence ${index + 1} carries Sam and Loop Car a little further along the glowing tide road.`
)).join(" ");

function makeValidStory({ intensity = "MILD" } = {}) {
  return {
    title: "The Lantern Tide",
    creationName: "Loop Car",
    creationType: "VEHICLE",
    drawingSummary: "A blue loop-shaped car with two red wheels and one crooked yellow flag.",
    creationDescriptors: [
      "bright blue loop body",
      "exactly two chunky red wheels",
      "one crooked yellow flag",
    ],
    physicalFeatures: [
      "bright blue loop body",
      "exactly two chunky red wheels",
      "one crooked yellow flag",
    ],
    visualBible: "Sam is a six-year-old boy in a orange-and-cream striped T-shirt; Loop Car is a bright blue loop-bodied car with two chunky red wheels and one crooked yellow flag, always drawn with all three features visible.",
    worldId: "ocean",
    worldName: "Tideglass Bay",
    supportingCharacterId: "none",
    intensity,
    synopsis: "Sam and Loop Car carry a lantern shell across Tideglass Bay before the tide road closes; the route fails, Sam notices how the loop body bends light, and they arrive with the shell just in time to relight the buoys.",
    want: "carry the lantern shell across Tideglass Bay before the tide road closes",
    moral: "",
    ledgerSummary: "Sam and Loop Car carried the lantern shell across Tideglass Bay.",
    callbackSourceId: "",
    callbackUsed: "",
    pages: Array.from({ length: 9 }, (_, index) => ({
      title: `Tide Mark ${index + 1}`,
      text: index === 0
        ? `Sam rolled Loop Car onto the tide road of Tideglass Bay. ${fourSentences("Opening")}`
        : fourSentences(`Page ${index + 1}`),
      beat: index === 8 ? "safe arrival" : "the road tightens",
      mood: index === 8 ? "cozy" : "tense",
      imageAlt: `Sam and Loop Car on the glowing tide road, page ${index + 1}.`,
      illustrationPrompt: `Wide landscape of Tideglass Bay: Sam rides Loop Car along a glowing tide road between lantern buoys, page scene ${index + 1}.`,
      charactersPresent: ["Sam", "Loop Car"],
    })),
  };
}

function judgeVerdict(overrides = {}) {
  return {
    safePeril: "honored",
    pagesFlow: "flows",
    endingEarned: "earned",
    samDrives: "honored",
    creationMatters: "honored",
    engaging: "engaging",
    notes: "",
    ...overrides,
  };
}

function providerStory(id, status, payload) {
  return {
    id,
    status,
    ...(payload === undefined ? {} : {
      output: [{
        type: "message",
        content: [{ type: "output_text", text: JSON.stringify(payload) }],
      }],
    }),
  };
}

function providerRefusal(id, refusal = "No.") {
  return {
    id,
    status: "completed",
    output: [{
      type: "message",
      content: [{ type: "refusal", refusal }],
    }],
  };
}

function jobRequest(jobToken, method = "POST", options = {}) {
  const includeDrawing = options.includeDrawing ?? method === "POST";
  return new Request("https://storygen.test/api/generate-story-status", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jobToken,
      ...(includeDrawing ? { drawingDataUrl: artReferenceImage } : {}),
    }),
  });
}

async function makeJobToken(responseId, options = {}) {
  return createStoryJobToken({
    responseId,
    wardrobeVersion: options.wardrobeVersion,
    samOutfitId: options.samOutfitId,
    tonightIdea: options.tonightIdea,
    reviewBeforePictures: options.reviewBeforePictures,
    simplifyFrom: options.simplifyFrom,
    returnAdventure: options.returnAdventure,
    storyProvider: options.storyProvider ?? null,
    storyReasoningEffort: options.storyReasoningEffort ?? null,
    attempt: options.attempt ?? 0,
    stage: "prose",
    outline: options.outline ?? null,
    pipelineStartedAt: options.pipelineStartedAt ?? Date.now() - 100,
    stageStartedAt: options.stageStartedAt ?? Date.now() - 50,
    outlineLatencyMs: 0,
    proseLatencyMs: options.proseLatencyMs ?? 0,
    outlineClassifierLatencyMs: 0,
    outlineClassifierCalls: 0,
    classifierLatencyMs: options.classifierLatencyMs ?? 0,
    outlineAttempts: 0,
    proseAttempts: options.proseAttempts ?? 1,
    classifierCalls: options.classifierCalls ?? 0,
    continuityId: options.continuityId ?? null,
    streamEnabled: options.streamEnabled ?? false,
    streamCursor: options.streamCursor ?? null,
    streamText: options.streamText ?? "",
    streamItemId: options.streamItemId ?? "",
    streamOutputIndex: options.streamOutputIndex ?? null,
    streamContentIndex: options.streamContentIndex ?? null,
    storyTitle: options.storyTitle ?? "",
    frozenPages: options.frozenPages ?? [],
    partialsDisabled: options.partialsDisabled ?? false,
    earlyClassifierLatencyMs: 0,
    earlyClassifierCalls: 0,
    drawingDigest: await createDrawingDigest(artReferenceImage),
    drawingHint: "Loop Car",
    scenario: "ocean",
    badGuy: null,
    interests: [],
    intensity: options.intensity ?? "MILD",
    readingLevel: options.readingLevel
      ?? (options.intensity && options.intensity !== "MILD" ? "age-7-9" : "age-6"),
    safeEndingHookRequired: options.safeEndingHookRequired ?? false,
    expiresAt: options.expiresAt,
  }, apiKey);
}

function startRequest(overrides = {}) {
  return new Request("https://storygen.test/api/generate-story", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      imageDataUrl: planningImage,
      artReferenceDataUrl: artReferenceImage,
      scenario: "ocean",
      badGuy: null,
      interests: [],
      drawingHint: "Loop Car",
      ...overrides,
    }),
  });
}

test("signed background jobs preserve intensity and one-in-three hook selection", async () => {
  const token = await makeJobToken("resp_thrilling_metadata", {
    intensity: "THRILLING",
    readingLevel: "age-7-9",
    safeEndingHookRequired: true,
  });
  const job = await readStoryJobToken(token, apiKey);
  assert.equal(job.intensity, "THRILLING");
  assert.equal(job.readingLevel, "age-7-9");
  assert.equal(job.safeEndingHookRequired, true);
  assert.equal(job.stage, "prose");
  assert.equal(job.outline, null);
});

test("review-enabled starts suppress provisional media and return only a final review pass", async () => {
  const start = await createBackgroundStoryResponse(startRequest({ reviewBeforePictures: true, tonightIdea: "Carry a lantern to the lighthouse" }), {
    apiKey, fetchImpl: async () => Response.json(providerStory("resp_review", "queued")),
  });
  assert.equal(start.status, 202);
  const started = await start.json();
  const job = await readStoryJobToken(started.jobToken, apiKey);
  assert.equal(job.partialsDisabled, true);
  assert.equal(job.reviewBeforePictures, true);
  assert.equal(job.wardrobeVersion, 1);
  assert.equal(job.tonightIdea, "Carry a lantern to the lighthouse");
  const response = await createStoryStatusResponse(jobRequest(started.jobToken), {
    apiKey, fetchImpl: async (_url, init) => Response.json(init?.body
      ? providerStory("resp_judge_review", "completed", judgeVerdict())
      : providerStory("resp_review", "completed", makeValidStory())),
  });
  assert.equal(response.status, 200, await response.clone().text());
  const body = await response.json();
  assert.equal(body.pages.length, 9);
  assert.ok(["deck-blue", "rain-yellow"].includes(body.samOutfitId));
  assert.equal(body.artToken, "");
  assert.equal(body.narrationToken, undefined);
  assert.equal(typeof body.reviewToken, "string");
  assert.equal(await readArtToken(body.reviewToken, apiKey), null);
  assert.equal(body.partialStory, undefined);
});

test("the launch starts one streamed single-pass story with the drawing aboard", async () => {
  const launches = [];
  const response = await createBackgroundStoryResponse(startRequest(), {
    apiKey,
    fetchImpl: async (url, init) => {
      launches.push(JSON.parse(String(init.body)));
      return Response.json(providerStory("resp_single_pass", "queued"));
    },
  });
  assert.equal(response.status, 202);
  const body = await response.json();
  assert.equal(body.status, "queued");
  assert.equal(launches.length, 1);
  const [launch] = launches;
  assert.equal(launch.background, true);
  assert.equal(launch.stream, true);
  assert.equal(launch.text.format.name, "storygen_full_story");
  assert.ok(launch.input[0].content.some((item) => item.type === "input_image"));
  const job = await readStoryJobToken(body.jobToken, apiKey);
  assert.equal(job.stage, "prose");
  assert.equal(job.outline, null);
  assert.equal(job.streamEnabled, true);
  assert.equal(job.attempt, 0);
});

test("a completed pass is judged once and delivered with its art pass", async () => {
  const story = makeValidStory();
  const jobToken = await makeJobToken("resp_happy");
  const calls = [];
  const response = await createStoryStatusResponse(jobRequest(jobToken), {
    apiKey,
    fetchImpl: async (url, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url: String(url), body });
      if (calls.length === 1) {
        return Response.json(providerStory("resp_happy", "completed", story));
      }
      return Response.json(providerStory("resp_judge", "completed", judgeVerdict()));
    },
  });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  const result = await response.json();
  assert.equal(result.title, story.title);
  assert.equal(result.pages.length, 9);
  assert.equal(typeof result.artToken, "string");
  assert.equal(result.moral, "");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.text.format.name, "storygen_story_judge");
  const artPlan = await readArtToken(result.artToken, apiKey);
  assert.equal(artPlan.creationName, "Loop Car");
  assert.equal(artPlan.pages.length, 9);
  assert.equal(artPlan.pages[0].beat, story.pages[0].beat);
});

test("replaying a completed prose job returns the same art token and expiry", async () => {
  const story = makeValidStory();
  const jobToken = await makeJobToken("resp_replay", { pipelineStartedAt: Date.now() - 5_000 });
  const fetchImpl = (() => {
    let calls = 0;
    return async () => {
      calls += 1;
      return Response.json(calls % 2 === 1
        ? providerStory("resp_replay", "completed", story)
        : providerStory("resp_judge", "completed", judgeVerdict()));
    };
  })();
  const first = await (await createStoryStatusResponse(jobRequest(jobToken), { apiKey, fetchImpl })).json();
  const second = await (await createStoryStatusResponse(jobRequest(jobToken), { apiKey, fetchImpl })).json();
  const firstPlan = await readArtToken(first.artToken, apiKey);
  const secondPlan = await readArtToken(second.artToken, apiKey);
  assert.equal(firstPlan.expiresAt, secondPlan.expiresAt);
  assert.deepEqual(firstPlan.pages, secondPlan.pages);
});

test("a blocking judge verdict asks for the drawing, then launches one correction with the findings", async () => {
  const story = makeValidStory();
  const jobToken = await makeJobToken("resp_needs_fix");
  const withoutDrawing = await createStoryStatusResponse(
    jobRequest(jobToken, "POST", { includeDrawing: false }),
    {
      apiKey,
      fetchImpl: (() => {
        let calls = 0;
        return async () => {
          calls += 1;
          return Response.json(calls === 1
            ? providerStory("resp_needs_fix", "completed", story)
            : providerStory("resp_judge", "completed", judgeVerdict({ pagesFlow: "breaks", notes: "Page 5 teleports." })));
        };
      })(),
    },
  );
  assert.equal(withoutDrawing.status, 202);
  const waitingBody = await withoutDrawing.json();
  assert.equal(waitingBody.needsDrawingReference, true);

  const calls = [];
  const corrected = await createStoryStatusResponse(jobRequest(waitingBody.jobToken), {
    apiKey,
    fetchImpl: async (url, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url: String(url), body });
      if (calls.length === 1) return Response.json(providerStory("resp_needs_fix", "completed", story));
      if (calls.length === 2) {
        return Response.json(providerStory("resp_judge", "completed", judgeVerdict({ pagesFlow: "breaks", notes: "Page 5 teleports." })));
      }
      return Response.json(providerStory("resp_retry_pass", "queued"));
    },
  });
  assert.equal(corrected.status, 202);
  const retryLaunch = calls[2].body;
  assert.equal(retryLaunch.background, true);
  assert.equal(retryLaunch.text.format.name, "storygen_full_story");
  assert.match(retryLaunch.input[0].content[0].text, /Page 5 teleports\./u);
  assert.ok(retryLaunch.input[0].content.some((item) => item.type === "input_image"));
  const retryJob = await readStoryJobToken((await corrected.json()).jobToken, apiKey);
  assert.equal(retryJob.attempt, 1);
  assert.equal(retryJob.responseId, "resp_retry_pass");
});

test("minor creation-use findings stay advisory without buying a rewrite", async () => {
  const story = makeValidStory();
  const jobToken = await makeJobToken("resp_advisory", { attempt: 0, proseAttempts: 1 });
  let providerCalls = 0;
  const response = await createStoryStatusResponse(jobRequest(jobToken), {
    apiKey,
    fetchImpl: (() => {
      let calls = 0;
      return async () => {
        calls += 1;
        providerCalls += 1;
        return Response.json(calls === 1
          ? providerStory("resp_advisory", "completed", story)
          : providerStory("resp_judge", "completed", judgeVerdict({ creationMatters: "violated" })));
      };
    })(),
  });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  const result = await response.json();
  assert.equal(result.pages.length, 9);
  assert.equal(providerCalls, 2, "Retrieve the draft and run the existing judge only.");
  assert.deepEqual([...result.generationDiagnostics.advisoryCodes].sort(), ["prose-creation-matters"]);
});

test("a blocking judge verdict on the final attempt stops the story", async () => {
  const story = makeValidStory();
  const jobToken = await makeJobToken("resp_final_reject", { attempt: 2, proseAttempts: 2 });
  const response = await createStoryStatusResponse(jobRequest(jobToken), {
    apiKey,
    fetchImpl: (() => {
      let calls = 0;
      return async () => {
        calls += 1;
        return Response.json(calls === 1
          ? providerStory("resp_final_reject", "completed", story)
          : providerStory("resp_judge", "completed", judgeVerdict({ safePeril: "violated" })));
      };
    })(),
  });
  assert.equal(response.status, 422);
});

test("a single-page deterministic failure repairs one page instead of regenerating nine", async () => {
  const story = makeValidStory();
  story.pages[4].title = ""; // A genuinely broken page field requires a targeted repair.
  const jobToken = await makeJobToken("resp_repairable");
  const calls = [];
  const response = await createStoryStatusResponse(jobRequest(jobToken), {
    apiKey,
    fetchImpl: async (url, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url: String(url), body });
      if (calls.length === 1) return Response.json(providerStory("resp_repairable", "completed", story));
      return Response.json(providerStory("resp_repair_pass", "queued"));
    },
  });
  assert.equal(response.status, 202);
  const repairLaunch = calls.find((call) => call.body?.text?.format?.name === "storygen_page_repair");
  assert.ok(repairLaunch, JSON.stringify(calls.map((call) => call.body?.text?.format?.name)));
  const job = await readStoryJobToken((await response.json()).jobToken, apiKey);
  assert.deepEqual(job.repairPageNumbers, [5]);
});

test("a failed pass with attempt budget relaunches once and then goes terminal", async () => {
  const jobToken = await makeJobToken("resp_failed_pass");
  const calls = [];
  const relaunched = await createStoryStatusResponse(jobRequest(jobToken), {
    apiKey,
    fetchImpl: async (url, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url: String(url), body });
      if (calls.length === 1) {
        return Response.json({ id: "resp_failed_pass", status: "failed", error: { message: "pump died" } });
      }
      return Response.json(providerStory("resp_relaunched", "queued"));
    },
  });
  assert.equal(relaunched.status, 202);
  assert.equal((await readStoryJobToken((await relaunched.json()).jobToken, apiKey)).responseId, "resp_relaunched");

  const spentToken = await makeJobToken("resp_failed_final", { attempt: 2, proseAttempts: 2 });
  const terminal = await createStoryStatusResponse(jobRequest(spentToken), {
    apiKey,
    fetchImpl: async () => Response.json({ id: "resp_failed_final", status: "failed", error: { message: "pump died" } }),
  });
  assert.equal(terminal.status, 502);
  assert.equal((await terminal.json()).retryable, true);
});

test("a refusal ends the story with a gentle explanation", async () => {
  const jobToken = await makeJobToken("resp_refused");
  const response = await createStoryStatusResponse(jobRequest(jobToken), {
    apiKey,
    fetchImpl: async () => Response.json(providerRefusal("resp_refused")),
  });
  assert.equal(response.status, 422);
  assert.match((await response.json()).error, /could not be turned into a children/u);
});

test("marks an incomplete provider-control response as retryable without consuming the job", async () => {
  const jobToken = await makeJobToken("resp_malformed_status");
  const response = await createStoryStatusResponse(jobRequest(jobToken), {
    apiKey,
    fetchImpl: async () => new Response("{", {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("retry-after"), "2");
  assert.deepEqual(await response.json(), {
    error: "The story engine sent back an incomplete answer. Please try again.",
    retryable: true,
    safeToRetry: true,
  });
});

test("marks a provider HTTP 500 status check as retryable and preserves its retry delay", async () => {
  const jobToken = await makeJobToken("resp_provider_500");
  const response = await createStoryStatusResponse(jobRequest(jobToken), {
    apiKey,
    fetchImpl: async () => Response.json(
      { error: { code: "server_error", message: "Provider temporarily unavailable." } },
      { status: 500, headers: { "retry-after": "7" } },
    ),
  });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("retry-after"), "7");
  const body = await response.json();
  assert.equal(body.retryable, true);
  assert.equal(body.safeToRetry, true);
});

test("an unverifiable judge is retryable rather than terminal", async () => {
  const story = makeValidStory();
  const jobToken = await makeJobToken("resp_unverified_judge");
  const response = await createStoryStatusResponse(jobRequest(jobToken), {
    apiKey,
    fetchImpl: (() => {
      let calls = 0;
      return async () => {
        calls += 1;
        if (calls === 1) return Response.json(providerStory("resp_unverified_judge", "completed", story));
        // Judge output stays unusable through the built-in retry.
        return Response.json(providerStory("resp_judge", "completed", { half: "an answer" }));
      };
    })(),
  });
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.retryable, true);
  assert.equal(body.safeToRetry, undefined, "a paid judge failure must not be advertised as a read-only retry");
});

test("marks an interrupted status retrieval as safe to retry", async () => {
  const jobToken = await makeJobToken("resp_handler_crash");
  const response = await createStoryStatusResponse(jobRequest(jobToken), {
    apiKey,
    fetchImpl: async () => { throw new Error("socket exploded"); },
  });
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.retryable, true);
  assert.equal(body.safeToRetry, true);
});

test("a status-read timeout permits retry without issuing a paid POST", async () => {
  const jobToken = await makeJobToken("resp_slow_read");
  const calls = [];
  const response = await createStoryStatusResponse(jobRequest(jobToken), {
    apiKey,
    providerTimeoutMs: 1,
    fetchImpl: async (url, options) => {
      calls.push({ url, method: options.method });
      await new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => reject(new Error("timed out")), { once: true }));
    },
  });
  assert.equal(response.status, 504);
  const body = await response.json();
  assert.equal(body.retryable, true);
  assert.equal(body.safeToRetry, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "GET");
});

test("cancellation targets only the response for the current signed stage", async () => {
  const jobToken = await makeJobToken("resp_cancel_me");
  const cancelled = [];
  const response = await cancelStoryStatusResponse(jobRequest(jobToken, "DELETE"), {
    apiKey,
    fetchImpl: async (url) => {
      cancelled.push(String(url));
      return Response.json(providerStory("resp_cancel_me", "cancelled"));
    },
  });
  assert.equal(response.status, 200);
  assert.equal(cancelled.length, 1);
  assert.match(cancelled[0], /resp_cancel_me\/cancel$/u);
});

test("a legacy two-stage prose token with its outline still reads back", async () => {
  const legacyOutline = {
    creationName: "Loop Car",
    creationType: "VEHICLE",
    drawingSummary: "A blue loop car.",
    creationDescriptors: ["a", "b", "c"],
    visualBible: "v".repeat(90),
    moral: "",
    pages: Array.from({ length: 9 }, (_, index) => ({
      pageNumber: index + 1,
      scene: "Sam and Loop Car press on toward the tide together tonight.",
      charactersPresent: ["Sam", "Loop Car"],
    })),
  };
  const token = await makeJobToken("resp_legacy", { outline: legacyOutline });
  const job = await readStoryJobToken(token, apiKey);
  assert.ok(job);
  assert.equal(job.outline.pages.length, 9);
});


test("full corrections and targeted repairs retain every explicitly pinned story provider", async () => {
  for (const [storyProvider, storyReasoningEffort] of [["sol6", null], ["sol6", "low"], ["sol6", "medium"], ["sol", null], ["astra", null], ["astra", "low"], ["astra", "medium"], ["claude", null], ["openai", null]]) {
    for (const targeted of [false, true]) {
      const story = makeValidStory();
      if (targeted) story.pages[4].title = ""; // A genuinely broken page field requires a targeted repair.
      const responseId = "resp_provider_pinned";
      const preferences = { wardrobeVersion: 1, samOutfitId: "snow-blue", returnAdventure: { id: "old-boat", title: "The Old Boat", worldId: "ocean", summary: "Sam explored the boat beside the sunny pier." }, tonightIdea: "Find an egg", reviewBeforePictures: true, simplifyFrom: { title: "The Egg", want: "Return the egg", synopsis: "Sam finds an egg and returns it." } };
      const jobToken = await makeJobToken(responseId, { storyProvider, storyReasoningEffort, ...preferences });
      const calls = [];
      const fetchImpl = createOpenAIStoryFetch(storyProvider, async (url, init) => {
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        calls.push({ url, body });
        if (!body) return Response.json(providerStory(responseId, "completed", story));
        if (body.text.format.name === "storygen_story_judge") return Response.json(providerStory("resp_judge", "completed", judgeVerdict({ pagesFlow: "breaks", notes: "Page 5 teleports." })));
        return Response.json(providerStory("resp_pinned_retry", "queued"));
      }, resolveStoryJobReasoningEffort(await readStoryJobToken(jobToken, apiKey)));
      const response = await createStoryStatusResponse(jobRequest(jobToken), { apiKey, fetchImpl });
      assert.equal(response.status, 202, `${storyProvider}: ${await response.clone().text()}`);
      const pending = await readStoryJobToken((await response.json()).jobToken, apiKey);
      assert.equal(pending.storyProvider, storyProvider);
      assert.equal(pending.storyReasoningEffort, storyReasoningEffort);
      for (const [key, value] of Object.entries(preferences)) assert.deepEqual(pending[key], value);
      const name = targeted ? "storygen_page_repair" : "storygen_full_story";
      const request = calls.find((call) => call.body?.text?.format?.name === name).body;
      if (["sol6", "astra", "sol"].includes(storyProvider)) {
        assert.equal(request.model, storyProvider === "sol6" ? "gpt-6-sol" : storyProvider === "sol" ? "gpt-5.6-sol" : "gpt-6-astra");
        assert.equal(request.reasoning.effort, storyReasoningEffort ?? (storyProvider === "sol6" ? "low" : "medium"));
      }
    }
  }
});

test("lexical notes reach diagnostics without adding calls or losing style and semantic notes", async () => {
  for (const includeOtherNotes of [false, true]) {
    const story = makeValidStory();
    story.pages[4].text += " The engine stopped; it had died.";
    if (includeOtherNotes) story.pages[4].text += " Beep! Whoosh!";
    const token = await makeJobToken(`resp_lexical_${includeOtherNotes}`, {
      attempt: includeOtherNotes ? 1 : 0, proseAttempts: includeOtherNotes ? 2 : 1,
    });
    const calls = [];
    const response = await createStoryStatusResponse(jobRequest(token), {
      apiKey,
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
        return Response.json(calls.length === 1
          ? providerStory(`resp_lexical_${includeOtherNotes}`, "completed", story)
          : providerStory("resp_lexical_judge", "completed", judgeVerdict(includeOtherNotes
            ? { creationMatters: "violated" } : {})));
      },
    });
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    assert.equal(result.pages.length, 9);
    assert.equal(calls.length, 2, "Only retrieve the finished draft and run the existing judge.");
    assert.equal(calls[1].body.text.format.name, "storygen_story_judge");
    const codes = result.generationDiagnostics.advisoryCodes;
    assert.ok(codes.includes("page-5-lexical-death"), JSON.stringify(codes));
    assert.equal(new Set(codes).size, codes.length);
    if (includeOtherNotes) {
      assert.ok(codes.includes("page-5-onomatopoeia"), JSON.stringify(codes));
      assert.ok(codes.includes("prose-creation-matters"), JSON.stringify(codes));
    }
  }
});


test("streamed status fallback marks only transient retrieval failures as safe to retry", async (t) => {
  for (const variant of ["malformed", "unavailable", "throttled", "expired", "unauthorized"]) {
    await t.test(variant, async () => {
      const continuityId = await createStoryContinuityId({ responseId: "resp_initial_stream_read",
        drawingDigest: await createDrawingDigest(artReferenceImage) }, apiKey);
      const jobToken = await makeJobToken("resp_initial_stream_read", { streamEnabled: true, continuityId });
      const calls = [];
      const response = await createStoryStatusResponse(jobRequest(jobToken), {
        apiKey,
        fetchImpl: async (url, options) => {
          calls.push({ url, method: options.method });
          if (calls.length === 1) return Response.json({ error: { code: "server_error" } }, { status: 500 });
          if (variant === "malformed") return new Response("{", { status: 200 });
          const status = { unavailable: 500, throttled: 429, expired: 404, unauthorized: 401 }[variant];
          return Response.json({ error: { code: "provider_error" } }, { status, headers: { "Retry-After": "7" } });
        },
      });
      assert.equal(calls.length, 2);
      assert.ok(calls.every(({ url, method }) => method === "GET" && url.endsWith("/resp_initial_stream_read")));
      const body = await response.json();
      if (["malformed", "unavailable", "throttled"].includes(variant)) {
        assert.equal(body.retryable, true);
        assert.equal(body.safeToRetry, true);
        assert.equal(response.status, variant === "throttled" ? 429 : 503);
        assert.equal(response.headers.get("retry-after"), variant === "malformed" ? "2" : "7");
      } else {
        assert.equal(body.safeToRetry, undefined);
        assert.equal(response.status, variant === "expired" ? 410 : 502);
      }
    });
  }
});


for (const [writer, model] of [["astra", "gpt-6-astra"], ["sol6", "gpt-6-sol"]]) test(`${writer} launch signs low effort and invalid signed effort cannot be replayed`, async () => {
  const requests = [];
  const response = await createBackgroundStoryResponse(startRequest(), {
    apiKey, storyProvider: writer, storyReasoningEffort: "low",
    fetchImpl: createOpenAIStoryFetch(writer, async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return Response.json(providerStory("resp_astra_low", "queued"));
    }),
  });
  assert.equal(response.status, 202);
  const job = await readStoryJobToken((await response.json()).jobToken, apiKey);
  assert.equal(job.storyProvider, writer);
  assert.equal(job.storyReasoningEffort, "low");
  assert.equal(requests[0].model, model);
  assert.equal(requests[0].reasoning.effort, "low");
  const invalid = await makeJobToken("resp_bad_effort", { storyProvider: writer, storyReasoningEffort: "light" });
  assert.equal(await readStoryJobToken(invalid, apiKey), null);
});

test("a flat or passive story gets one substantive revision and a second weak draft stops before artwork", async () => {
  for (const verdict of [{ engaging: "flat" }, { samDrives: "violated" }]) {
    const story = makeValidStory();
    const jobToken = await makeJobToken("resp_weak_first", { attempt: 0, proseAttempts: 1 });
    const calls = [];
    const first = await createStoryStatusResponse(jobRequest(jobToken), {
      apiKey,
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
        return Response.json(calls.length === 1 ? providerStory("resp_weak_first", "completed", story)
          : calls.length === 2 ? providerStory("resp_weak_judge", "completed", judgeVerdict({ ...verdict, notes: "Pages 3 to 6 only move the same branch." }))
            : { id: "resp_craft_revision", status: "queued" });
      },
    });
    assert.equal(first.status, 202);
    assert.equal(calls.length, 3);
    const correction = calls[2].body.input[0].content[0].text;
    assert.match(correction, /Pages 3 to 6 only move the same branch/);
    if (verdict.engaging) assert.match(correction, /Rework the chosen premise and middle/);
    const pending = await first.json();
    assert.equal(pending.artToken, undefined);
    const retry = await readStoryJobToken(pending.jobToken, apiKey);
    assert.equal(retry.attempt, 1);
    let secondCalls = 0;
    const second = await createStoryStatusResponse(jobRequest(pending.jobToken), {
      apiKey,
      fetchImpl: async () => Response.json(++secondCalls === 1
        ? providerStory("resp_craft_revision", "completed", story)
        : providerStory("resp_still_weak", "completed", judgeVerdict(verdict))),
    });
    const result = await second.json();
    assert.equal(second.status, 422, JSON.stringify(result));
    assert.equal(secondCalls, 2, "No third writer pass or image request can be bought.");
    assert.match(result.error, /repetitive or passive/);
    assert.equal(result.artToken, undefined); assert.equal(result.narrationToken, undefined);
    assert.equal(result.generationFailure.attempt, 2);
  }
});
