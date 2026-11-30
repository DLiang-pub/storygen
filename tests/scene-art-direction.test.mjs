import assert from "node:assert/strict";
import test from "node:test";
import { createArtToken, readArtToken } from "../app/api/generation-token.js";
import { buildImagePrompt, createPageImageResponse, vehicleStateForPage } from "../app/api/generate-page-image/page-image-generator.js";
import { buildVehicleStatePrompt, createVehicleStatesResponse } from "../app/api/generate-vehicle-states/vehicle-state-generator.js";
import { HOME_BASE, STORY_WORLDS, villainContextPlateForPage, worldPlateForPage } from "../app/story-assets.js";

const SECRET = "scene-art-test-key";
const DRAWING = "data:image/jpeg;base64,AAAA";

function scene(overrides = {}) {
  return {
    locationKind: "landmark",
    location: "The rooftop fountain beside a suspended postal bridge",
    timeOfDay: "day",
    lighting: "Clear afternoon sunlight reflected by turquoise water",
    framing: "medium",
    action: "Sam parks the intact red car beside the fountain and studies a blue clue.",
    vehicleState: "unchanged",
    vehicleChange: "",
    tension: "curious",
    ...overrides,
  };
}

function story(overrides = {}) {
  return {
    title: "The Rooftop Delivery",
    storyTitle: "The Rooftop Delivery",
    creationName: "Red Car",
    creationType: "VEHICLE",
    drawingSummary: "A red car with four black wheels and a blue wing.",
    creationDescriptors: ["four black wheels", "red body", "one blue wing"],
    physicalFeatures: ["four black wheels", "red body", "one blue wing"],
    visualBible: "Watercolor and pencil on warm paper. Red body, four black wheels and one blue wing; preserve Sam's canonical appearance.",
    worldId: "city",
    worldName: "Lantern City",
    supportingCharacterId: "none",
    intensity: "ADVENTURE",
    moral: "",
    badGuy: null,
    scenePlanVersion: 1,
    vehicleStatesRequired: false,
    pages: Array.from({ length: 9 }, (_, index) => ({
      title: `Delivery ${index + 1}`,
      text: "Sam parks the intact red car beside the rooftop fountain and studies a blue clue.",
      beat: "Follow the clue",
      mood: "curious",
      illustrationPrompt: "Sam in his intact red car beside the rooftop fountain, in clear afternoon sunlight.",
      charactersPresent: ["Sam", "Red Car"],
      scene: scene(),
    })),
    ...overrides,
  };
}

function paintPrompt(plan, pageNumber) {
  return buildImagePrompt(plan, "Lantern City", null, pageNumber, plan.pages[pageNumber - 1].charactersPresent, "Canonical identity references.");
}

function reference() {
  return new Blob([new Uint8Array(180).fill(7)], { type: "image/webp" });
}

function providerImage() {
  const bytes = Buffer.alloc(192, 9);
  bytes.write("RIFF", 0, "ascii");
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WEBP", 8, "ascii");
  return bytes.toString("base64");
}

async function tokenFor(plan) {
  return createArtToken({
    story: plan,
    drawingHint: "Red Car",
    drawingDataUrl: DRAWING,
    scenario: "city",
    badGuy: null,
  }, SECRET);
}

function request(path, body) {
  return new Request(`https://storygen.test/api/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ drawingDataUrl: DRAWING, ...body }),
  });
}

test("scene-directed references support a non-garage opening and a daytime ending", () => {
  const plan = story();
  assert.equal(worldPlateForPage("city", 1, plan.pages[0].scene), STORY_WORLDS.city.plates.landmark);
  assert.equal(worldPlateForPage("city", 9, plan.pages[8].scene), STORY_WORLDS.city.plates.landmark);
  assert.equal(worldPlateForPage("city", 5, scene({ locationKind: "interior" })), STORY_WORLDS.city.plates.interior);
  assert.equal(worldPlateForPage("city", 3, scene({ locationKind: "home", timeOfDay: "night" })), HOME_BASE.plates.night);
  assert.equal(worldPlateForPage("city", 8, scene({ locationKind: "home", timeOfDay: "day" })), HOME_BASE.plates.day);
  assert.match(paintPrompt(plan, 1), /Exact location: The rooftop fountain/);
  assert.match(paintPrompt(plan, 9), /Time of day: day/);
  assert.doesNotMatch(paintPrompt(plan, 9), /NIGHT-LIT|warm amber or golden light|garage/);
});

test("an intact treasure-hunt car stays intact in both page and state-sheet prompts", () => {
  const plan = story();
  for (let pageNumber = 1; pageNumber <= 9; pageNumber += 1) {
    assert.equal(vehicleStateForPage(plan, pageNumber), "BUILT");
    const prompt = paintPrompt(plan, pageNumber);
    assert.match(prompt, /vehicle is unchanged from the uploaded build/);
    assert.doesNotMatch(prompt, /This page must show DAMAGED|damage first appears on page|workaround first appears|NIGHT-LIT/);
  }
  const statePrompt = buildVehicleStatePrompt(plan);
  assert.match(statePrompt, /If a state does not occur, its quadrant repeats the original build/);
  assert.match(statePrompt, /TOP-RIGHT: Identical to the uploaded build/);
  assert.match(statePrompt, /BOTTOM-LEFT: Identical to the uploaded build/);
  assert.doesNotMatch(statePrompt, /first visible damage is locked to page 5|successful field workaround first becomes visible on page 8|BOTTOM-RIGHT NIGHT-LIT/);
});

test("an early climax and quiet middle follow actual tension rather than legacy page milestones", () => {
  const plan = story({
    intensity: "THRILLING",
    villainWeakness: "The old late-story switch",
    page7Insight: "Sam notices the old late-story switch.",
    page8ChildAction: "Sam activates the old late-story switch.",
    tickingResource: { name: "old battery", page4: "half empty", page5: "almost empty", page6: "empty" },
  });
  plan.pages[1].scene = scene({ tension: "urgent", framing: "low-angle", action: "Sam accelerates through the closing gate before it shuts." });
  plan.pages[5].scene = scene({ tension: "relieved", framing: "wide", action: "Sam rests safely beside the fountain after finishing the delivery." });
  plan.pages[6].scene = scene({ tension: "calm", framing: "close" });
  assert.match(paintPrompt(plan, 2), /Tension: urgent/);
  assert.match(paintPrompt(plan, 2), /Framing: low-angle/);
  assert.match(paintPrompt(plan, 6), /Tension: relieved/);
  assert.match(paintPrompt(plan, 7), /Tension: calm/);
  for (const pageNumber of [2, 6, 7, 8]) {
    assert.doesNotMatch(paintPrompt(plan, pageNumber), /darkest, most turbulent|PAGE 6 DEPLETION PEAK|PAGE 7 DISCOVERY ONLY|PAGE 8 ACTIVATION|old late-story switch|UNRESOLVED RESOURCE/);
  }
  assert.equal(villainContextPlateForPage("patchwork-prowler", 6, "THRILLING", plan.pages[5].scene), null);
  assert.equal(villainContextPlateForPage("patchwork-prowler", 7, "THRILLING", plan.pages[6].scene), null);
  assert.equal(villainContextPlateForPage("patchwork-prowler", 2, "THRILLING", plan.pages[1].scene)?.kind, "menace");
});

test("an adaptation without damage never acquires a mandatory damage or night state", () => {
  const plan = story({ vehicleStatesRequired: true });
  for (let index = 2; index < 9; index += 1) {
    plan.pages[index].scene = scene({
      vehicleState: "adapted",
      vehicleChange: "A paper parcel sling is tied under the blue wing; all four wheels and original parts remain intact.",
      action: index === 2 ? "Sam ties a paper parcel sling under the blue wing." : "Sam drives with the parcel sling beneath the blue wing.",
    });
  }
  assert.equal(vehicleStateForPage(plan, 2), "BUILT");
  assert.equal(vehicleStateForPage(plan, 3), "ADAPTED");
  assert.equal(vehicleStateForPage(plan, 9), "FINAL");
  assert.match(paintPrompt(plan, 3), /paper parcel sling is tied under the blue wing/);
  assert.doesNotMatch(paintPrompt(plan, 3), /do not show the successful workaround before page 8/);
  const sheet = buildVehicleStatePrompt(plan);
  assert.match(sheet, /TOP-RIGHT: Identical to the uploaded build/);
  assert.match(sheet, /BOTTOM-LEFT: Page 3, adapted/);
  assert.match(sheet, /BOTTOM-RIGHT FINAL: Page 9, adapted/);
  assert.match(sheet, /Time of day: day/);
});

test("plans without scenes retain legacy reference and vehicle behavior", () => {
  const plan = story({ scenePlanVersion: undefined });
  for (const page of plan.pages) delete page.scene;
  assert.equal(worldPlateForPage("city", 1), HOME_BASE.plates.day);
  assert.equal(worldPlateForPage("city", 5), STORY_WORLDS.city.plates.hazard);
  assert.equal(vehicleStateForPage(plan, 5), "DAMAGED");
  assert.equal(vehicleStateForPage(plan, 9), "NIGHT-LIT");
  assert.match(buildVehicleStatePrompt(plan), /first visible damage is locked to page 5/);
  assert.equal(villainContextPlateForPage("patchwork-prowler", 7, "ADVENTURE")?.kind, "lair");
});

test("signed unchanged scenes paint without a vehicle sheet and retain the page-one anchor gate", async () => {
  const plan = story();
  const artToken = await tokenFor(plan);
  const signed = await readArtToken(artToken, SECRET);
  assert.equal(signed.scenePlanVersion, 1);
  assert.equal(signed.vehicleStatesRequired, false);
  assert.deepEqual(signed.pages[0].scene, plan.pages[0].scene);
  let selection;
  let providerCalls = 0;
  let characterChecks = 0;
  let now = 10_000;
  const ledgerRows = [];
  const options = {
    apiKey: SECRET,
    nowImpl: () => now,
    ledgerDatabase: {
      prepare(sql) {
        return { bind(...values) {
          return { async run() { if (sql.startsWith("INSERT")) ledgerRows.push(values); } };
        } };
      },
    },
    checkPageCharacter: true,
    checkPageCharacterImpl: async () => {
      characterChecks += 1;
      now += 100;
      return { kind: "verdict", verdict: { sameChild: true, sameIllustrationStyle: true, photographic: false, score: 90 } };
    },
    loadCanonicalReferences: async (value) => {
      selection = value;
      return { style: reference(), sam: reference(), world: reference() };
    },
    fetchImpl: async (_url, init) => {
      providerCalls += 1;
      now += 1_200;
      assert.equal(init.body.getAll("image[]").length, 4);
      assert.match(init.body.get("prompt"), /signed landmark location/);
      return Response.json({ data: [{ b64_json: providerImage() }] });
    },
  };
  const response = await createPageImageResponse(request("generate-page-image", {
    artToken,
    pageNumber: 1,
    scene: scene({ locationKind: "home" }), // Request data cannot override a signed scene.
  }), options);
  assert.equal(response.status, 200);
  assert.equal(providerCalls, 1);
  assert.equal(characterChecks, 1);
  assert.equal(ledgerRows.length, 1);
  assert.equal(ledgerRows[0][6], 1_300, "art stage timing includes painting and the character verdict");
  assert.deepEqual(selection.scene, plan.pages[0].scene);
  assert.equal(typeof (await response.json()).pageOneAnchorToken, "string");
  const withoutAnchor = await createPageImageResponse(request("generate-page-image", { artToken, pageNumber: 2 }), options);
  assert.equal(withoutAnchor.status, 400);
  assert.equal(providerCalls, 1);
});

test("signed unchanged stories cannot spend on an unused state sheet", async () => {
  const artToken = await tokenFor(story());
  let paidCalls = 0;
  const response = await createVehicleStatesResponse(request("generate-vehicle-states", { artToken }), {
    apiKey: SECRET,
    loadStyleAnchor: async () => reference(),
    fetchImpl: async () => { paidCalls += 1; throw new Error("Unexpected paid call"); },
  });
  assert.equal(response.status, 409);
  assert.equal(paidCalls, 0);
});

test("signed changed stories still require their state sheet before painting", async () => {
  const plan = story({ vehicleStatesRequired: true });
  plan.pages[2].scene = scene({ vehicleState: "damaged", vehicleChange: "The blue wing tip is bent upward.", action: "A loose parcel bends the wing tip." });
  const artToken = await tokenFor(plan);
  const response = await createPageImageResponse(request("generate-page-image", { artToken, pageNumber: 1 }), { apiKey: SECRET });
  assert.equal(response.status, 409);
});

test("signed adaptation-only scenes keep their state sheet and page-one anchor through later painting", async () => {
  const plan = story({ vehicleStatesRequired: true });
  for (let index = 2; index < 9; index += 1) {
    plan.pages[index].scene = scene({
      vehicleState: "adapted",
      vehicleChange: "A paper parcel sling is tied under the blue wing; every original part is intact.",
      action: "Sam drives with the paper parcel sling tucked under the blue wing.",
    });
  }
  const artToken = await tokenFor(plan);
  const sheetResponse = await createVehicleStatesResponse(request("generate-vehicle-states", { artToken }), {
    apiKey: SECRET,
    loadStyleAnchor: async () => reference(),
    fetchImpl: async (_url, init) => {
      assert.match(init.body.get("prompt"), /TOP-RIGHT: Identical to the uploaded build/);
      assert.match(init.body.get("prompt"), /BOTTOM-LEFT: Page 3, adapted/);
      return Response.json({ data: [{ b64_json: providerImage() }] });
    },
  });
  assert.equal(sheetResponse.status, 200);
  const sheet = await sheetResponse.json();
  const paintedPrompts = [];
  const paintOptions = {
    apiKey: SECRET,
    loadCanonicalReferences: async () => ({ style: reference(), sam: reference(), world: reference() }),
    fetchImpl: async (_url, init) => {
      paintedPrompts.push(init.body.get("prompt"));
      return Response.json({ data: [{ b64_json: providerImage() }] });
    },
  };
  const body = { artToken, vehicleStateDataUrl: sheet.imageDataUrl, vehicleStateToken: sheet.vehicleStateToken };
  const firstResponse = await createPageImageResponse(request("generate-page-image", { ...body, pageNumber: 1 }), paintOptions);
  assert.equal(firstResponse.status, 200);
  const first = await firstResponse.json();
  const laterResponse = await createPageImageResponse(request("generate-page-image", {
    ...body,
    pageNumber: 3,
    pageOneAnchorDataUrl: first.imageDataUrl,
    pageOneAnchorToken: first.pageOneAnchorToken,
  }), paintOptions);
  assert.equal(laterResponse.status, 200);
  assert.match(paintedPrompts[0], /Use BUILT as the closest identity reference/);
  assert.match(paintedPrompts[1], /Use ADAPTED as the closest identity reference/);
  assert.match(paintedPrompts[1], /paper parcel sling is tied under the blue wing/);
  assert.doesNotMatch(paintedPrompts[1], /This page must show DAMAGED|do not show the successful workaround before page 8/);
});
