import assert from "node:assert/strict";
import test from "node:test";
import { parseStoryInput, buildProseProviderRequest, buildPageRepairProviderRequest, buildStoryContractClassifierRequest, inspectProseProviderOutput, inspectStoryContractProviderOutput, validateStory, storyContextFromJob } from "../app/api/generate-story/story-generator.js";
import { createBackgroundStoryResponse } from "../app/api/generate-story/background-story-generator.js";
import { createStoryStatusResponse } from "../app/api/generate-story-status/story-status.js";
import { inspectDeterministicEarlyPage, buildPartialStory } from "../app/api/generate-story-status/prose-stream.js";
import { createArtToken, createDrawingDigest, createStoryJobToken, readArtToken, readStoryJobToken } from "../app/api/generation-token.js";
import { createPageImageResponse, buildImagePrompt } from "../app/api/generate-page-image/page-image-generator.js";
import { createPageNarrationResponse } from "../app/api/generate-page-narration/page-narration-generator.js";
import { createArtworkContinuationToken, readArtworkContinuationToken } from "../app/api/artwork-continuation.js";

const KEY = "sam-adventure-test-key";
const IMAGE = "data:image/jpeg;base64,AAAA";
const request = (path, body) => new Request(`https://storygen.test/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const verdict = { safePeril: "honored", pagesFlow: "flows", endingEarned: "earned", samDrives: "honored", creationMatters: "honored", engaging: "engaging", notes: "" };
const provider = (id, value) => ({ id, status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(value) }] }] });
function story(intensity = "ADVENTURE") {
  return {
    storyMode: "sam-adventure", title: "The Bridge Beside the Falls", creationType: "NONE", creationName: "", drawingSummary: "", creationDescriptors: [], physicalFeatures: [],
    visualBible: "Sam is a fictional six-year-old child with dark brown skin, springy black curls and round teal glasses, a orange-and-cream striped T-shirt, navy overalls and yellow sneakers. Broad green leaves frame a shallow stream and a low wooden bridge beside the waterfall.",
    worldId: "jungle", worldName: "Jungle Falls", supportingCharacterId: "none", intensity,
    synopsis: "Sam follows a jungle trail to a waterfall. He finds the little bridge stuck against a branch. He sees where the branch catches and moves it from the dry bank. The bridge swings back. He crosses and enjoys the view.",
    want: "Sam wants to reach the waterfall lookout.", moral: "", ledgerSummary: "Sam moved a fallen branch and crossed the small jungle bridge.", callbackSourceId: "", callbackUsed: "", narrationGuide: "A warm narrator, with gentle wonder and a relaxed ending.",
    pages: Array.from({ length: 9 }, (_, index) => ({
      title: `The Jungle Trail ${index + 1}`,
      text: "Sam stopped beside the jungle bridge and looked at the waterfall. A branch lay across the near end, so the bridge could not swing into place. He crouched on the dry bank and followed the branch with his eyes. One end was caught beneath a small stone. He could move that stone first. Then the branch would slide free, and he would have a clear way across to the lookout.",
      beat: "Look at the bridge", mood: "curious", imageAlt: "Sam crouches on the dry bank beside a low wooden bridge.", illustrationPrompt: "One landscape scene of Sam crouching beside the low jungle bridge, studying a branch caught underneath a small stone, with a waterfall behind the far bank.", charactersPresent: ["Sam"], narrationDirection: "Pause briefly as Sam studies the branch.",
      scene: { locationKind: "landmark", location: "The dry bank beside the low jungle bridge", timeOfDay: "day", lighting: "Warm sunlight filtering through broad green leaves", framing: "medium", action: "Sam crouches on the dry bank and studies the branch caught under a stone.", tension: index === 8 ? "relieved" : "curious", vehicleState: "unchanged", vehicleChange: "" },
    })),
  };
}
function context(intensity = "ADVENTURE") {
  const result = parseStoryInput({ storyMode: "sam-adventure", scenario: "jungle", intensity, badGuy: null });
  assert.equal(result.ok, true);
  return result.context;
}
async function jobToken(overrides = {}) {
  return createStoryJobToken({ responseId: "resp_sam_story", attempt: 0, stage: "prose", drawingDigest: await createDrawingDigest(""), drawingHint: "", scenario: "jungle", badGuy: null, interests: [], intensity: "ADVENTURE", readingLevel: "age-6", storyMode: "sam-adventure", storyProvider: "sol", ...overrides }, KEY);
}
async function artToken(plan = story()) {
  return createArtToken({ story: plan, drawingHint: "", scenario: "jungle", badGuy: null }, KEY);
}
const reference = () => new Blob([new Uint8Array(180).fill(7)], { type: "image/webp" });
function providerImage() {
  const bytes = Buffer.alloc(192, 9); bytes.write("RIFF", 0, "ascii"); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write("WEBP", 8, "ascii"); return bytes.toString("base64");
}

test("no-upload input is explicit, with no image or pretend creation; legacy upload remains required", () => {
  assert.equal(parseStoryInput({ scenario: "jungle" }).ok, false);
  assert.equal(parseStoryInput({ storyMode: "anything", imageDataUrl: IMAGE }).ok, false);
  assert.equal(parseStoryInput({ storyMode: "sam-adventure", imageDataUrl: IMAGE }).ok, false);
  assert.equal(parseStoryInput({ storyMode: "creation", imageDataUrl: IMAGE }).ok, true);
  assert.equal(parseStoryInput({ storyMode: "sam-adventure", continuationMode: "same-vehicle" }).ok, false);
  assert.equal(parseStoryInput({ storyMode: "sam-adventure", creationId: "old-car" }).ok, false);
  const ctx = context();
  assert.equal(ctx.artReferenceDataUrl, ""); assert.equal(ctx.planningImageDataUrl, ""); assert.equal(ctx.drawingHint, "");
  const launch = buildProseProviderRequest(ctx, null);
  assert.deepEqual(launch.input[0].content.map((item) => item.type), ["input_text"]);
  assert.match(launch.input[0].content[0].text, /average 65–90 words per page across exactly nine pages/);
  assert.match(launch.input[0].content[0].text, /Sam is the main hero/);
  assert.deepEqual(launch.text.format.schema.properties.creationType.enum, ["NONE"]);
  assert.equal(launch.text.format.schema.properties.creationDescriptors.maxItems, 0);
  assert.equal(buildProseProviderRequest(context("THRILLING"), null).input[0].content[0].text.includes("average 75–100 words"), true);
});

test("no-upload story validates, freezes, repairs and remembers only its explicit mode", async () => {
  const plan = story(); const ctx = context();
  assert.equal(validateStory(plan, "", ctx).ok, true);
  assert.equal(validateStory(plan, "", { intensity: "ADVENTURE" }).ok, false);
  assert.equal(validateStory({ ...plan, creationName: "Imaginary Car" }, "", ctx).ok, false);
  assert.equal(validateStory({ ...plan, pages: plan.pages.map((page) => ({ ...page, scene: { ...page.scene, vehicleState: "adapted", vehicleChange: "New wings" } })) }, "", ctx).ok, false);
  const inspected = inspectProseProviderOutput(provider("resp_story", plan), ctx, null);
  assert.equal(inspected.kind, "valid", JSON.stringify(inspected.validation));
  assert.equal(inspected.story.storyMode, "sam-adventure");
  const { pages, ...header } = plan;
  assert.equal(inspectDeterministicEarlyPage({ header, pages, pageNumber: 1, context: ctx }).kind, "valid");
  assert.equal(inspectDeterministicEarlyPage({ header, pages, pageNumber: 1, context: { ...ctx, storyMode: "creation" } }).kind, "invalid");
  const partial = buildPartialStory({ storyMode: "sam-adventure", storyTitle: plan.title, storyHeader: header, frozenPages: [pages[0]] });
  assert.equal(partial.storyMode, "sam-adventure"); assert.deepEqual(partial.physicalFeatures, []);
  const repair = buildPageRepairProviderRequest(ctx, null, plan, [3], { errors: [{ message: "Clarify the action." }] });
  assert.match(repair.input[0].content[0].text, /Sam is the sole main hero/);
  const judge = buildStoryContractClassifierRequest(ctx, null, plan);
  assert.match(judge.input[0].content[0].text, /creationMatters is honored by definition/);
  assert.equal(inspectStoryContractProviderOutput(provider("resp_judge", { ...verdict, creationMatters: "violated" }), ctx).kind, "valid");
  const parsed = parseStoryInput({ storyMode: "sam-adventure", recentAdventures: [{ id: "sam-story-1", storyMode: "sam-adventure", creationType: "NONE", creationName: "", physicalFeatures: [], worldId: "jungle", summary: plan.ledgerSummary }] });
  assert.equal(parsed.ok, true); assert.equal(parsed.context.recentAdventures[0].creationType, "NONE");
});

test("no-upload launch, signed polling and final media passes retain the mode", async () => {
  const launched = await createBackgroundStoryResponse(request("generate-story", { storyMode: "sam-adventure", scenario: "jungle", intensity: "ADVENTURE" }), {
    apiKey: KEY, storyProvider: "sol", fetchImpl: async (_url, init) => {
      assert.equal(JSON.parse(init.body).input[0].content.some((item) => item.type === "input_image"), false);
      return Response.json({ id: "resp_sam_start", status: "queued" });
    },
  });
  assert.equal(launched.status, 202);
  const initial = await readStoryJobToken((await launched.json()).jobToken, KEY);
  assert.equal(initial.storyMode, "sam-adventure"); assert.equal(storyContextFromJob(initial).storyMode, "sam-adventure");
  const response = await createStoryStatusResponse(request("generate-story-status", { jobToken: await jobToken() }), {
    apiKey: KEY, fetchImpl: async (_url, init) => Response.json(init.method === "GET" ? provider("resp_sam_story", story()) : provider("resp_judge", verdict)),
  });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  const result = await response.json();
  assert.equal(result.storyMode, "sam-adventure");
  assert.equal((await readArtToken(result.artToken, KEY)).storyMode, "sam-adventure");
  assert.equal((await readArtToken(result.narrationToken, KEY)).storyMode, "sam-adventure");
});

test("a no-upload full correction never waits for a nonexistent drawing", async () => {
  const calls = [];
  const response = await createStoryStatusResponse(request("generate-story-status", { jobToken: await jobToken() }), {
    apiKey: KEY, fetchImpl: async (_url, init) => {
      const body = init.body ? JSON.parse(init.body) : null; calls.push(body);
      if (!body) return Response.json(provider("resp_sam_story", story()));
      if (body.text.format.name === "storygen_story_judge") return Response.json(provider("resp_judge", { ...verdict, pagesFlow: "breaks", notes: "Explain how Sam crosses." }));
      assert.equal(body.input[0].content.some((item) => item.type === "input_image"), false);
      return Response.json({ id: "resp_sam_retry", status: "queued" });
    },
  });
  assert.equal(response.status, 202);
  const result = await response.json(); assert.notEqual(result.needsDrawingReference, true);
  assert.equal(calls.length, 3); assert.equal((await readStoryJobToken(result.jobToken, KEY)).storyMode, "sam-adventure");
});

test("no-upload art uses canonical Sam, omits the drawing, and keeps the signed page-one anchor", async () => {
  const token = await artToken(); let paintCalls = 0; let checks = 0;
  const options = {
    apiKey: KEY,
    loadCanonicalReferences: async () => ({ style: reference(), sam: reference(), world: reference() }),
    checkPageCharacter: true,
    checkPageCharacterImpl: async ({ timeoutMs }) => { assert.equal(timeoutMs, 30_000); checks++; return { kind: "verdict", verdict: { sameChild: true, sameIllustrationStyle: true, photographic: false, score: 90 } }; },
    fetchImpl: async (_url, init) => {
      paintCalls++; const files = init.body.getAll("image[]");
      assert.equal(files.length, paintCalls === 1 ? 3 : 4);
      assert.ok(files.some((file) => file.name === "sam-character-reference.webp"));
      assert.equal(files.some((file) => file.name === "sam-uploaded-creation.jpg"), false);
      assert.match(init.body.get("prompt"), /Sam adventure with no uploaded creation/);
      assert.doesNotMatch(init.body.get("prompt"), /his creation's useful feature|Sam’s creation|two distinct focal characters/);
      return Response.json({ data: [{ b64_json: providerImage() }] });
    },
  };
  const first = await createPageImageResponse(request("generate-page-image", { artToken: token, pageNumber: 1 }), options);
  assert.equal(first.status, 200, JSON.stringify(await first.clone().json()));
  const anchor = await first.json();
  assert.equal((await createPageImageResponse(request("generate-page-image", { artToken: token, pageNumber: 2 }), options)).status, 400);
  const second = await createPageImageResponse(request("generate-page-image", { artToken: token, pageNumber: 2, pageOneAnchorDataUrl: anchor.imageDataUrl, pageOneAnchorToken: anchor.pageOneAnchorToken }), options);
  assert.equal(second.status, 200); assert.equal(paintCalls, 2); assert.equal(checks, 2);
  const forgedMode = await createPageImageResponse(request("generate-page-image", { artToken: token, pageNumber: 1, drawingDataUrl: IMAGE, storyMode: "creation" }), options);
  assert.equal(forgedMode.status, 400); assert.equal(paintCalls, 2);
});

test("one-person casts remain readable for both legacy creation books and no-upload narration", async () => {
  const plan = story();
  const legacy = { ...plan, storyMode: undefined, creationType: "VEHICLE", creationName: "Old Car", drawingSummary: "A red car.", creationDescriptors: ["red body", "four wheels", "blue roof"], physicalFeatures: ["red body", "four wheels", "blue roof"] };
  legacy.pages = legacy.pages.map((page, index) => ({ ...page, charactersPresent: index === 2 ? ["Sam"] : ["Sam", "Old Car"] }));
  const legacyToken = await createArtToken({ story: legacy, drawingHint: "Old Car", drawingDataUrl: IMAGE, scenario: "jungle", badGuy: null }, KEY);
  assert.ok(await readArtToken(legacyToken, KEY), "a valid signed one-person scene must not make every page's pass unreadable");
  const narration = await createPageNarrationResponse(request("generate-page-narration", { artToken: await artToken(), pageNumber: 4 }), { apiKey: KEY, fetchImpl: async (_url, init) => { assert.equal(JSON.parse(init.body).input, `${plan.pages[3].title}.\n\n${plan.pages[3].text}`); return new Response(new Uint8Array(512).fill(7)); } });
  assert.equal(narration.status, 200);
  const prompt = buildImagePrompt({ ...plan, storyTitle: plan.title, scenePlanVersion: 1, badGuy: null }, "Jungle Falls", null, 1, ["Sam"], "Canonical references.");
  assert.match(prompt, /Sam is the only figure/);
});

test("fresh final outfits are signed; a pinned early outfit survives world-header drift; legacy jobs stay unchanged", async () => {
  for (const setup of [{}, {wardrobeVersion:1}, {wardrobeVersion:1,samOutfitId:'snow-blue'}]) {
    const response = await createStoryStatusResponse(request('generate-story-status', {jobToken:await jobToken(setup)}), {
      apiKey:KEY, fetchImpl:async (_url,init) => Response.json(init.method==='GET' ? provider('resp_sam_story',{...story(),samOutfitId:'castle-blue'}) : provider('resp_judge',verdict)),
    });
    assert.equal(response.status,200,await response.clone().text());
    const result=await response.json();
    const signed=await readArtToken(result.artToken,KEY);
    if (!setup.wardrobeVersion) assert.equal(result.samOutfitId,undefined);
    else if(setup.samOutfitId) assert.equal(result.samOutfitId,'snow-blue');
    else assert.ok(['trail-ochre','trail-teal'].includes(result.samOutfitId));
    assert.equal(signed.samOutfitId,result.samOutfitId);
    assert.equal((await readArtToken(result.narrationToken,KEY)).samOutfitId,result.samOutfitId);
  }
});

test("page painting, a failed identity check and its repaint all use the signed outfit, ignoring request overrides", async () => {
  const plan={...story(),samOutfitId:'trail-ochre'};
  const token=await artToken(plan); let paintCalls=0, checks=0;
  const response=await createPageImageResponse(request('generate-page-image',{artToken:token,pageNumber:1,samOutfitId:'snow-blue'}),{
    apiKey:KEY,checkPageCharacter:true,
    loadCanonicalReferences:async()=>({style:reference(),sam:reference(),world:reference()}),
    checkPageCharacterImpl:async(args)=>{
      assert.equal(args.samOutfitId,'trail-ochre'); checks++;
      return {kind:'verdict',verdict:{sameChild:checks>1,sameIllustrationStyle:true,photographic:false,score:checks>1?90:40}};
    },
    fetchImpl:async(_url,init)=>{
      paintCalls++; const prompt=init.body.get('prompt');
      assert.match(prompt,/ochre short-sleeved overshirt/);
      assert.match(prompt,/clothes are NOT this book/);
      assert.doesNotMatch(prompt,/cobalt padded coat/);
      if(paintCalls>1) assert.match(prompt,/Do not restore/);
      return Response.json({data:[{b64_json:providerImage()}]});
    },
  });
  assert.equal(response.status,200,await response.clone().text());
  assert.equal(paintCalls,2); assert.equal(checks,2);
});

test("an interrupted optional repaint keeps the original picture and its continuity anchor", async () => {
  const token = await artToken();
  for (const failure of [new Error("Network connection lost."), new DOMException("Timed out", "TimeoutError")]) {
    let paints = 0;
    const response = await createPageImageResponse(request("generate-page-image", { artToken: token, pageNumber: 1 }), {
      apiKey: KEY, checkPageCharacter: true,
      loadCanonicalReferences: async () => ({ style: reference(), sam: reference(), world: reference() }),
      checkPageCharacterImpl: async () => ({ kind: "verdict", verdict: { sameChild: false, sameIllustrationStyle: true, photographic: false, score: 40 } }),
      fetchImpl: async () => {
        if (++paints === 2) throw failure;
        return Response.json({ data: [{ b64_json: providerImage() }] });
      },
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.imageDataUrl, `data:image/webp;base64,${providerImage()}`);
    assert.equal(typeof body.pageOneAnchorToken, "string");
    assert.equal(paints, 2, "no extra paid attempt after an uncertain repaint");
  }
});

test("an illustrated, recognisable Sam with a soft style difference keeps the first-page anchor without a paid redraw", async () => {
  const token = await artToken();
  let paints = 0;
  const response = await createPageImageResponse(request("generate-page-image", { artToken: token, pageNumber: 1 }), {
    apiKey: KEY, checkPageCharacter: true,
    loadCanonicalReferences: async () => ({ style: reference(), sam: reference(), world: reference() }),
    checkPageCharacterImpl: async () => ({ kind: "verdict", verdict: { sameChild: true, sameIllustrationStyle: false, photographic: false, score: 64 } }),
    fetchImpl: async () => { paints++; return Response.json({ data: [{ b64_json: providerImage() }] }); },
  });
  assert.equal(response.status, 200);
  assert.equal(typeof (await response.json()).pageOneAnchorToken, "string");
  assert.equal(paints, 1);
});

test("first-paint disconnections are not silently resubmitted and null responses are incomplete results", async () => {
  const token = await artToken();
  for (const failure of ["disconnect", "null"]) {
    let paints = 0;
    const response = await createPageImageResponse(request("generate-page-image", { artToken: token, pageNumber: 1 }), {
      apiKey: KEY,
      loadCanonicalReferences: async () => ({ style: reference(), sam: reference(), world: reference() }),
      fetchImpl: async () => { paints++; if (failure === "disconnect") throw new Error("Network connection lost."); return Response.json(null); },
    });
    assert.equal(response.status, failure === "disconnect" ? 500 : 502);
    assert.equal(paints, 1);
  }
});

test("a slow rich-quality first painting is delivered without buying a repaint that cannot finish in time", async () => {
  let now = Date.now(), paints = 0;
  const claims = [];
  const token = await artToken();
  const response = await createPageImageResponse(request("generate-page-image", { artToken: token, pageNumber: 1 }), {
    apiKey: KEY, nowImpl: () => now, checkPageCharacter: true,
    claimGeneration: async (claim) => { claims.push(claim.kind); return { ok: true }; },
    loadCanonicalReferences: async () => ({ style: reference(), sam: reference(), world: reference() }),
    checkPageCharacterImpl: async ({ timeoutMs }) => { assert.equal(timeoutMs, 18_000); return { kind: "verdict", verdict: { sameChild: false, sameIllustrationStyle: true, photographic: false, score: 40 } }; },
    fetchImpl: async (_url, init) => {
      paints++; now += 120_000;
      assert.equal(init.body.get("model"), "gpt-image-2.6-sunburst");
      assert.equal(init.body.get("quality"), "high");
      assert.equal(init.body.get("complexity"), "medium");
      return Response.json({ data: [{ b64_json: providerImage() }] });
    },
  });
  assert.equal(response.status, 200);
  assert.equal(paints, 1);
  assert.equal(claims.includes("repaint"), false);
  assert.equal((await response.json()).imageDataUrl, `data:image/webp;base64,${providerImage()}`);
});

test("pending page artwork resumes its signed operation without another spending claim", async () => {
  for (const maxStartAttempts of [1, 2]) {
    const body = { artToken: await artToken(), pageNumber: 1, intensity: "ADVENTURE" };
    let claims = 0, paints = 0;
    const options = {
      apiKey: KEY, allowArtworkContinuation: true,
      loadCanonicalReferences: async () => ({ style: reference(), sam: reference(), world: reference() }),
      claimGeneration: async () => { claims++; return { ok: true }; },
      fetchImpl: async (_url, init) => {
        paints++;
        if (paints === 1) {
          assert.equal(new Headers(init.headers).has("x-storygen-max-start-attempts"), false);
          return Response.json({ error: { code: "image_job_pending", continuationStartAttempts: maxStartAttempts } }, { status: 502 });
        }
        assert.equal(new Headers(init.headers).get("x-storygen-max-start-attempts"), String(maxStartAttempts));
        return Response.json({ data: [{ b64_json: providerImage() }] });
      },
    };
    const pendingResponse = await createPageImageResponse(request("generate-page-image", body), options);
    assert.equal(pendingResponse.status, 502);
    const pending = await pendingResponse.json();
    assert.equal(pending.artworkPending, true); assert.equal(pending.retryableArtwork, true);
    const signed = await readArtworkContinuationToken(pending.continuationToken, { body, scope: "page-image" }, KEY);
    assert.equal(signed.maxStartAttempts, maxStartAttempts);
    assert.equal(await readArtworkContinuationToken(pending.continuationToken, { body, scope: "vehicle-states" }, KEY), null);
    assert.equal(claims, 1); assert.equal(paints, 1);
    const completed = await createPageImageResponse(request("generate-page-image", { ...body, continuationToken: pending.continuationToken }), options);
    assert.equal(completed.status, 200, await completed.clone().text());
    assert.equal(typeof (await completed.json()).pageOneAnchorToken, "string");
    assert.equal(claims, 1, "checking the same saved image consumes no new paid allowance");
    assert.equal(paints, 2);
  }
});

test("page continuation forgery, changed request, wrong endpoint and public replay fail before claiming or painting", async () => {
  const body = { artToken: await artToken(), pageNumber: 1, intensity: "ADVENTURE" };
  const continuationToken = await createArtworkContinuationToken({ body, scope: "page-image", maxStartAttempts: 1 }, KEY);
  const wrongScope = await createArtworkContinuationToken({ body, scope: "vehicle-states", maxStartAttempts: 1 }, KEY);
  let claims = 0, paints = 0, references = 0;
  const options = {
    apiKey: KEY, allowArtworkContinuation: true,
    loadCanonicalReferences: async () => { references++; return { style: reference(), sam: reference(), world: reference() }; },
    claimGeneration: async () => { claims++; return { ok: true }; },
    fetchImpl: async () => { paints++; return Response.json({ data: [{ b64_json: providerImage() }] }); },
  };
  for (const [payload, override] of [
    [{ ...body, continuationToken: "forged" }, {}],
    [{ ...body, intensity: "MILD", continuationToken }, {}],
    [{ ...body, continuationToken: wrongScope }, {}],
    [{ ...body, continuationToken }, { allowArtworkContinuation: false }],
  ]) {
    const result = await createPageImageResponse(request("generate-page-image", payload), { ...options, ...override });
    assert.equal(result.status, 403, await result.clone().text());
  }
  assert.equal(claims, 0); assert.equal(paints, 0); assert.equal(references, 0);
});

test("an uncertain page start drops the free continuation and requires a fresh claim for replacement", async () => {
  const body = { artToken: await artToken(), pageNumber: 1 };
  let claims = 0, paints = 0;
  const options = {
    apiKey: KEY, allowArtworkContinuation: true,
    loadCanonicalReferences: async () => ({ style: reference(), sam: reference(), world: reference() }),
    claimGeneration: async () => { claims++; return { ok: true }; },
    fetchImpl: async (_url, init) => {
      paints++;
      if (paints === 1) return Response.json({ error: { code: "image_job_pending", continuationStartAttempts: 1 } }, { status: 502 });
      if (paints === 2) {
        assert.equal(new Headers(init.headers).get("x-storygen-max-start-attempts"), "1");
        return Response.json({ error: { code: "image_start_retryable", continuationStartAttempts: 2 } }, { status: 502 });
      }
      assert.equal(new Headers(init.headers).has("x-storygen-max-start-attempts"), false);
      return Response.json({ data: [{ b64_json: providerImage() }] });
    },
  };
  const pending = await (await createPageImageResponse(request("generate-page-image", body), options)).json();
  const uncertain = await createPageImageResponse(request("generate-page-image", { ...body, continuationToken: pending.continuationToken }), options);
  assert.equal(uncertain.status, 502);
  const lostStart = await uncertain.json();
  assert.equal(lostStart.retryableArtwork, true);
  assert.equal(lostStart.artworkPending, undefined); assert.equal(lostStart.continuationToken, undefined);
  assert.equal(claims, 1); assert.equal(paints, 2, "no inner paid retry bypasses the claim");
  assert.equal((await createPageImageResponse(request("generate-page-image", body), options)).status, 200);
  assert.equal(claims, 2); assert.equal(paints, 3);
});

test("saved-image polls do not spend checks and a replay cannot buy an unbounded paid judge", async () => {
  const body = { artToken: await artToken(), pageNumber: 1 };
  let imageCalls = 0, checkClaims = 0, checks = 0;
  const options = {
    apiKey: KEY, allowArtworkContinuation: true, checkPageCharacter: true,
    loadCanonicalReferences: async () => ({ style: reference(), sam: reference(), world: reference() }),
    claimGeneration: async () => ({ ok: true }),
    claimCharacterCheck: async () => ++checkClaims <= 1 ? { ok: true } : { ok: false, status: 429, reason: "art-check" },
    checkPageCharacterImpl: async () => { checks++; return { kind: "verdict", verdict: { sameChild: true, sameIllustrationStyle: true, photographic: false, score: 95 } }; },
    fetchImpl: async () => ++imageCalls <= 2
      ? Response.json({ error: { code: "image_job_pending", continuationStartAttempts: 1 } }, { status: 502 })
      : Response.json({ data: [{ b64_json: providerImage() }] }),
  };
  let pending = await (await createPageImageResponse(request("generate-page-image", body), options)).json();
  pending = await (await createPageImageResponse(request("generate-page-image", { ...body, continuationToken: pending.continuationToken }), options)).json();
  assert.equal(checkClaims, 0); assert.equal(checks, 0);
  const resumed = { ...body, continuationToken: pending.continuationToken };
  assert.equal((await createPageImageResponse(request("generate-page-image", resumed), options)).status, 200);
  assert.equal(checkClaims, 1); assert.equal(checks, 1);
  assert.equal((await createPageImageResponse(request("generate-page-image", resumed), options)).status, 429);
  assert.equal(checks, 1, "no judge or repaint is called after the delivery allowance is exhausted");
});
