import assert from "node:assert/strict";
import test from "node:test";
import {
  createArtToken,
  createVehicleStateToken,
  readArtToken,
  vehicleStateMatchesToken,
} from "../app/api/generation-token.js";
import {
  createVehicleStatesResponse,
  VEHICLE_STATE_MODEL,
  VEHICLE_STATE_ORDER,
} from "../app/api/generate-vehicle-states/vehicle-state-generator.js";
import { createArtworkContinuationToken, readArtworkContinuationToken } from "../app/api/artwork-continuation.js";

const API_KEY = "private-vehicle-test-key";
const DRAWING_DATA_URL = "data:image/jpeg;base64,AAAA";
const OTHER_DRAWING_DATA_URL = "data:image/jpeg;base64,AQID";

function storyPlan(creationType = "VEHICLE", title = "The Red Wing Run") {
  return {
    title,
    creationName: creationType === "VEHICLE" ? "Red Wing Car" : "Stick Pal",
    creationType,
    drawingSummary: creationType === "VEHICLE"
      ? "A red cardboard car with four black wheels and one blue wing."
      : "A purple stick figure with long arms.",
    visualBible: "Warm watercolor, colored pencil texture, rounded child-built forms.",
    moral: "A careful look can reveal the useful part.",
    intensity: "ADVENTURE",
    lastingConsequence: creationType === "VEHICLE"
      ? "The blue wing tip breaks off and remains behind in the ravine."
      : "",
    page8ChildAction: creationType === "VEHICLE"
      ? "Sam catches the release lever with the shortened blue wing and pulls it down."
      : "",
    creationDescriptors: creationType === "VEHICLE"
      ? ["four black wheels", "red body", "one blue wing"]
      : ["purple line body", "two long arms"],
    physicalFeatures: creationType === "VEHICLE"
      ? ["exactly four black wheels", "one blue wing", "two yellow headlamps"]
      : ["two long arms", "round purple head"],
    pages: Array.from({ length: 9 }, (_, index) => ({
      title: `Page ${index + 1}`,
      text: `Signed story text for page ${index + 1}.`,
      beat: `Beat ${index + 1}`,
      mood: index === 8 ? "safe at home" : "curious",
      illustrationPrompt: creationType === "VEHICLE" && index === 4
        ? "Paint the page-5 impact bending the blue wing and knocking its tip into the ravine."
        : `Paint the locked scene for page ${index + 1}.`,
      charactersPresent: ["Sam", creationType === "VEHICLE" ? "Red Wing Car" : "Stick Pal"],
    })),
  };
}

async function artTokenFor(creationType = "VEHICLE", drawingDataUrl = DRAWING_DATA_URL, title) {
  return createArtToken({
    story: storyPlan(creationType, title),
    drawingHint: creationType === "VEHICLE" ? "my red wing car" : "my stick pal",
    drawingDataUrl,
    scenario: "city",
    badGuy: null,
    expiresAt: Date.now() + 60 * 60 * 1000,
  }, API_KEY);
}

function vehicleRequest(artToken, drawingDataUrl = DRAWING_DATA_URL) {
  return new Request("https://storygen.test/api/generate-vehicle-states", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ artToken, drawingDataUrl }),
  });
}

function styleAnchor() {
  const bytes = new Uint8Array(256).fill(17);
  return new Blob([bytes], { type: "image/webp" });
}

function validWebpBase64() {
  const bytes = Buffer.alloc(192, 7);
  bytes.write("RIFF", 0, "ascii");
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WEBP", 8, "ascii");
  return bytes.toString("base64");
}

test("generates the signed vehicle state sheet from the style anchor and matching upload", async () => {
  const artToken = await artTokenFor();
  const signedPlan = await readArtToken(artToken, API_KEY);
  assert.deepEqual(signedPlan.vehicleStateTimeline, {
    damageFirstVisiblePage: 5,
    upgradeFirstVisiblePage: 8,
    damageAction: "Paint the page-5 impact bending the blue wing and knocking its tip into the ravine.",
    upgradeAction: "Sam catches the release lever with the shortened blue wing and pulls it down.",
  });
  let providerUrl;
  let providerInit;
  let claimInput;
  const imageBase64 = validWebpBase64();

  const response = await createVehicleStatesResponse(vehicleRequest(artToken), {
    apiKey: API_KEY,
    loadStyleAnchor: async () => styleAnchor(),
    claimGeneration: async (input) => {
      claimInput = input;
      return { ok: true };
    },
    fetchImpl: async (url, init) => {
      providerUrl = url;
      providerInit = init;
      return Response.json({ data: [{ b64_json: imageBase64 }] });
    },
  });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.equal(body.imageDataUrl, `data:image/webp;base64,${imageBase64}`);
  assert.equal(typeof body.vehicleStateToken, "string");
  assert.equal(await vehicleStateMatchesToken({
    token: body.vehicleStateToken,
    artToken,
    imageDataUrl: body.imageDataUrl,
  }, API_KEY), true);

  assert.equal(providerUrl, "https://api.openai.com/v1/images/edits");
  assert.equal(providerInit.method, "POST");
  assert.equal(providerInit.headers.Authorization, `Bearer ${API_KEY}`);
  const form = providerInit.body;
  assert.equal(VEHICLE_STATE_MODEL, "gpt-image-2.6-sunburst");
  assert.equal(form.get("model"), VEHICLE_STATE_MODEL);
  assert.equal(form.get("size"), "1536x1024");
  assert.equal(form.get("quality"), "high");
  assert.equal(form.get("stream"), "true");
  assert.equal(form.get("partial_images"), "1");
  assert.equal(form.get("output_format"), "webp");
  assert.equal(form.get("output_compression"), "82");
  assert.equal(form.has("input_fidelity"), false);
  assert.deepEqual(
    form.getAll("image[]").map((image) => image.name),
    ["storygen-style-anchor.webp", "uploaded-vehicle-reference.jpg"],
  );
  const prompt = form.get("prompt");
  assert.match(prompt, /Reference image 1 is StoryGen’s definitive picture-book style anchor/);
  assert.match(prompt, /Reference image 2 is the authoritative uploaded vehicle/);
  assert.match(prompt, /TOP-LEFT BUILT; TOP-RIGHT DAMAGED; BOTTOM-LEFT UPGRADED; BOTTOM-RIGHT NIGHT-LIT/);
  assert.match(prompt, /exactly four black wheels/);
  assert.match(prompt, /one blue wing/);
  assert.match(prompt, /first visible damage is locked to page 5/iu);
  assert.match(prompt, /page-5 impact bending the blue wing/iu);
  assert.match(prompt, /successful field workaround first becomes visible on page 8/iu);
  assert.match(prompt, /catches the release lever with the shortened blue wing/iu);
  assert.match(prompt, /No Sam, people, drivers, passengers/);
  assert.deepEqual(VEHICLE_STATE_ORDER, ["built", "damaged", "upgraded", "night-lit"]);
  assert.equal(claimInput.artToken, artToken);
  assert.ok(claimInput.tokenExpiresAt > Date.now());
  assert.doesNotMatch(JSON.stringify(body), new RegExp(API_KEY));
});

test("a bounded server-supplied state timeline survives signing and overrides the grammar fallback", async () => {
  const story = storyPlan();
  story.vehicleStateTimeline = {
    damageFirstVisiblePage: 6,
    upgradeFirstVisiblePage: 8,
    damageAction: "The page-6 collapse buckles the left mudguard.",
    upgradeAction: "Sam braces the buckled guard against the release rail on page 8.",
  };
  const artToken = await createArtToken({
    story,
    drawingHint: "my red wing car",
    drawingDataUrl: DRAWING_DATA_URL,
    scenario: "city",
    badGuy: null,
    expiresAt: Date.now() + 60 * 60 * 1000,
  }, API_KEY);
  assert.deepEqual((await readArtToken(artToken, API_KEY)).vehicleStateTimeline, story.vehicleStateTimeline);
});

test("vehicle state tokens bind both the exact art pass and exact WebP digest", async () => {
  const artToken = await artTokenFor("VEHICLE", DRAWING_DATA_URL, "First Run");
  const otherArtToken = await artTokenFor("VEHICLE", DRAWING_DATA_URL, "Second Run");
  const imageDataUrl = `data:image/webp;base64,${validWebpBase64()}`;
  const token = await createVehicleStateToken({ artToken, imageDataUrl }, API_KEY);

  assert.equal(await vehicleStateMatchesToken({ token, artToken, imageDataUrl }, API_KEY), true);
  assert.equal(await vehicleStateMatchesToken({
    token,
    artToken: otherArtToken,
    imageDataUrl,
  }, API_KEY), false);
  assert.equal(await vehicleStateMatchesToken({
    token,
    artToken,
    imageDataUrl: `${imageDataUrl}AA`,
  }, API_KEY), false);
  assert.equal(await vehicleStateMatchesToken({
    token: `${token.slice(0, -1)}x`,
    artToken,
    imageDataUrl,
  }, API_KEY), false);
  assert.equal(token.includes(artToken), false);
  assert.equal(token.includes(API_KEY), false);
});

test("rejects non-vehicle art passes before loading references, claiming spend, or calling OpenAI", async () => {
  const artToken = await artTokenFor("CHARACTER");
  let styleLoaded = false;
  let claimed = false;
  let providerCalled = false;
  const response = await createVehicleStatesResponse(vehicleRequest(artToken), {
    apiKey: API_KEY,
    loadStyleAnchor: async () => {
      styleLoaded = true;
      return styleAnchor();
    },
    claimGeneration: async () => {
      claimed = true;
      return { ok: true };
    },
    fetchImpl: async () => {
      providerCalled = true;
      return Response.json({ data: [{ b64_json: validWebpBase64() }] });
    },
  });

  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /only available.*vehicles/i);
  assert.equal(styleLoaded, false);
  assert.equal(claimed, false);
  assert.equal(providerCalled, false);
  await assert.rejects(
    createVehicleStateToken({
      artToken,
      imageDataUrl: `data:image/webp;base64,${validWebpBase64()}`,
    }, API_KEY),
    /signed vehicle art pass/i,
  );
});

test("rejects a mismatched upload and an incomplete provider image without signing either", async () => {
  const artToken = await artTokenFor();
  let providerCalls = 0;
  const mismatch = await createVehicleStatesResponse(
    vehicleRequest(artToken, OTHER_DRAWING_DATA_URL),
    {
      apiKey: API_KEY,
      loadStyleAnchor: async () => styleAnchor(),
      fetchImpl: async () => {
        providerCalls += 1;
        return Response.json({ data: [{ b64_json: validWebpBase64() }] });
      },
    },
  );
  assert.equal(mismatch.status, 403);
  assert.equal(providerCalls, 0);

  const incomplete = await createVehicleStatesResponse(vehicleRequest(artToken), {
    apiKey: API_KEY,
    loadStyleAnchor: async () => styleAnchor(),
    claimGeneration: async () => ({ ok: true }),
    fetchImpl: async () => {
      providerCalls += 1;
      return Response.json({ data: [{ b64_json: Buffer.from("not a webp").toString("base64") }] });
    },
  });
  assert.equal(incomplete.status, 502);
  assert.deepEqual(await incomplete.json(), {
    error: "The vehicle state sheet came back incomplete. Try painting it again.",
  });
  assert.equal(providerCalls, 1);
});

const continuationRequest = (body) => new Request("https://storygen.test/api/generate-vehicle-states", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

test("pending vehicle artwork resumes the same sheet with a scoped ceiling and no second claim", async () => {
  for (const maxStartAttempts of [1, 2]) {
    const body = { artToken: await artTokenFor(), drawingDataUrl: DRAWING_DATA_URL };
    let claims = 0, paints = 0;
    const options = {
      apiKey: API_KEY, allowArtworkContinuation: true, loadStyleAnchor: async () => styleAnchor(),
      claimGeneration: async () => { claims++; return { ok: true }; },
      fetchImpl: async (_url, init) => {
        paints++;
        if (paints === 1) return Response.json({ error: { code: "image_job_pending", continuationStartAttempts: maxStartAttempts } }, { status: 502 });
        assert.equal(new Headers(init.headers).get("x-storygen-max-start-attempts"), String(maxStartAttempts));
        return Response.json({ data: [{ b64_json: validWebpBase64() }] });
      },
    };
    const first = await createVehicleStatesResponse(continuationRequest(body), options);
    assert.equal(first.status, 502);
    const pending = await first.json();
    assert.equal(pending.artworkPending, true); assert.equal(pending.retryableArtwork, true);
    assert.equal((await readArtworkContinuationToken(pending.continuationToken, { body, scope: "vehicle-states" }, API_KEY)).maxStartAttempts, maxStartAttempts);
    assert.equal(await readArtworkContinuationToken(pending.continuationToken, { body, scope: "page-image" }, API_KEY), null);
    assert.equal(claims, 1); assert.equal(paints, 1);
    const completed = await createVehicleStatesResponse(continuationRequest({ ...body, continuationToken: pending.continuationToken }), options);
    assert.equal(completed.status, 200, await completed.clone().text());
    const result = await completed.json();
    assert.equal(await vehicleStateMatchesToken({ token: result.vehicleStateToken, artToken: body.artToken, imageDataUrl: result.imageDataUrl }, API_KEY), true);
    assert.equal(claims, 1); assert.equal(paints, 2);
  }
});

test("invalid and public vehicle continuations cannot claim spend or reach the image provider", async () => {
  const body = { artToken: await artTokenFor(), drawingDataUrl: DRAWING_DATA_URL };
  const continuationToken = await createArtworkContinuationToken({ body, scope: "vehicle-states", maxStartAttempts: 1 }, API_KEY);
  const wrongScope = await createArtworkContinuationToken({ body, scope: "page-image", maxStartAttempts: 1 }, API_KEY);
  let claims = 0, paints = 0, references = 0;
  const options = {
    apiKey: API_KEY, allowArtworkContinuation: true,
    loadStyleAnchor: async () => { references++; return styleAnchor(); },
    claimGeneration: async () => { claims++; return { ok: true }; },
    fetchImpl: async () => { paints++; return Response.json({ data: [{ b64_json: validWebpBase64() }] }); },
  };
  for (const [payload, override] of [
    [{ ...body, continuationToken: "forged" }, {}],
    [{ ...body, intensity: "MILD", continuationToken }, {}],
    [{ ...body, continuationToken: wrongScope }, {}],
    [{ ...body, continuationToken }, { allowArtworkContinuation: false }],
  ]) {
    const result = await createVehicleStatesResponse(continuationRequest(payload), { ...options, ...override });
    assert.equal(result.status, 403, await result.clone().text());
  }
  assert.equal(claims, 0); assert.equal(paints, 0); assert.equal(references, 0);
});

test("an uncertain vehicle-sheet start cannot carry free continuation into a replacement", async () => {
  const body = { artToken: await artTokenFor(), drawingDataUrl: DRAWING_DATA_URL };
  let claims = 0, paints = 0;
  const options = {
    apiKey: API_KEY, allowArtworkContinuation: true, loadStyleAnchor: async () => styleAnchor(),
    claimGeneration: async () => { claims++; return { ok: true }; },
    fetchImpl: async (_url, init) => {
      paints++;
      if (paints === 1) return Response.json({ error: { code: "image_job_pending", continuationStartAttempts: 1 } }, { status: 502 });
      if (paints === 2) {
        assert.equal(new Headers(init.headers).get("x-storygen-max-start-attempts"), "1");
        return Response.json({ error: { code: "image_start_retryable", continuationStartAttempts: 2 } }, { status: 502 });
      }
      assert.equal(new Headers(init.headers).has("x-storygen-max-start-attempts"), false);
      return Response.json({ data: [{ b64_json: validWebpBase64() }] });
    },
  };
  const pending = await (await createVehicleStatesResponse(continuationRequest(body), options)).json();
  const uncertain = await createVehicleStatesResponse(continuationRequest({ ...body, continuationToken: pending.continuationToken }), options);
  assert.equal(uncertain.status, 502);
  const lostStart = await uncertain.json();
  assert.equal(lostStart.retryableArtwork, true);
  assert.equal(lostStart.artworkPending, undefined); assert.equal(lostStart.continuationToken, undefined);
  assert.equal(claims, 1); assert.equal(paints, 2);
  assert.equal((await createVehicleStatesResponse(continuationRequest(body), options)).status, 200);
  assert.equal(claims, 2); assert.equal(paints, 3);
});
