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
import { createBackgroundStoryResponse } from "../app/api/generate-story/background-story-generator.js";
import {
  buildPageRepairProviderRequest,
  inspectPageRepairOutput,
  parseStoryInput,
  validateStory,
} from "../app/api/generate-story/story-generator.js";
import {
  buildPartialStory,
  extractPartialProse,
  frozenPageCorrection,
  frozenStoryIsPreserved,
  inspectDeterministicEarlyPage,
} from "../app/api/generate-story-status/prose-stream.js";

const SECRET = "scene-contract-regression-key";
const DRAWING_DIGEST = "drawing-digest-long-enough-for-private-test-passes";
const IMAGE = "data:image/jpeg;base64,AAAA";
const fingerprint = {
  storyType: "mystery", centralProblem: "moving route signs", setPiece: "the singing tide road",
  resolution: "follow the flag's reflection", emotionalArc: "curiosity to relief",
  featurePayoff: "the crooked yellow flag", villainRole: "none",
};

function fixture(modern = true) {
  const descriptors = ["bright blue loop body", "exactly two chunky red wheels", "one crooked yellow flag"];
  const parsed = parseStoryInput({ imageDataUrl: IMAGE, scenario: "ocean", badGuy: null, intensity: "ADVENTURE", drawingHint: "Loop Car" });
  assert.equal(parsed.ok, true);
  const story = {
    title: "The Lantern Tide", creationName: "Loop Car", creationType: "VEHICLE",
    drawingSummary: "A blue loop car with two red wheels and a crooked yellow flag.",
    creationDescriptors: descriptors, physicalFeatures: descriptors,
    visualBible: "Sam is a six-year-old boy in a orange-and-cream striped T-shirt. Loop Car has a bright blue loop body, exactly two chunky red wheels and one crooked yellow flag.",
    worldId: "ocean", worldName: "Tideglass Bay", supportingCharacterId: "none", intensity: "ADVENTURE",
    synopsis: "Sam and Loop Car follow a singing road across Tideglass Bay. The signs point in different directions, but Sam notices the crooked flag reflecting the true route in the water and steers them safely to the lantern pier.",
    want: "find the true route across the singing tide road", moral: "",
    ledgerSummary: "Sam and Loop Car followed the flag's reflection to the lantern pier.", callbackSourceId: "", callbackUsed: "",
    ...(modern ? { adventureFingerprint: fingerprint, narrationGuide: "One warm narrator; read Loop Car's reactions with a quiet smile." } : {}),
    pages: Array.from({ length: 9 }, (_, index) => ({
      title: `Tide Mark ${index + 1}`,
      text: Array.from({ length: 4 }, (_, sentence) => `The tide road at turn ${sentence + 1} carries Sam and Loop Car a little further toward the quiet lantern pier.`).join(" "),
      beat: index === 8 ? "safe arrival" : "follow the reflection", mood: index === 8 ? "relieved" : "curious",
      imageAlt: "Sam and Loop Car follow the singing road beside the lantern pier.",
      illustrationPrompt: "Sam rides Loop Car along the singing tide road beside lantern buoys, following the crooked yellow flag's reflection in the water.",
      charactersPresent: ["Sam", "Loop Car"],
      ...(modern ? {
        scene: { locationKind: "landmark", location: "The singing tide road beside the lantern pier", timeOfDay: "day", lighting: "Gentle afternoon sunlight on the water", framing: "wide", action: "Sam follows the crooked flag's reflection along the singing tide road.", vehicleState: "unchanged", vehicleChange: "", tension: index === 8 ? "relieved" : "curious" },
        narrationDirection: "Pause gently before the discovery.",
      } : {}),
    })),
  };
  assert.equal(validateStory(story, "Loop Car", parsed.context).ok, true);
  return { story, context: parsed.context };
}

async function artToken(story, extra = {}) {
  return createArtTokenFromDrawingDigest({ story, drawingHint: "Loop Car", drawingDigest: DRAWING_DIGEST, scenario: "ocean", badGuy: null, ...extra }, SECRET);
}

function output(value) {
  return { output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(value) }] }] };
}

test("modern stream pages freeze with their scene and performance instructions", () => {
  const { story, context } = fixture();
  const { pages, ...header } = story;
  const extracted = extractPartialProse(JSON.stringify({ ...header, pages: pages.slice(0, 2) }).slice(0, -2));
  assert.equal(extracted.kind, "parsed");
  const frozen = [1, 2].map((pageNumber) => {
    const result = inspectDeterministicEarlyPage({ header: extracted.header, pages: extracted.pages, pageNumber, outline: null, context });
    assert.equal(result.kind, "valid");
    assert.deepEqual(result.page.scene, pages[pageNumber - 1].scene);
    assert.equal(result.page.narrationDirection, pages[pageNumber - 1].narrationDirection);
    return result.page;
  });
  assert.equal(frozenStoryIsPreserved(story, story.title, frozen), true);
  const changedScene = structuredClone(story);
  changedScene.pages[0].scene.framing = "overhead";
  assert.equal(frozenStoryIsPreserved(changedScene, story.title, frozen), false);
  const changedVoice = structuredClone(story);
  changedVoice.pages[1].narrationDirection = "Read this with restrained urgency.";
  assert.equal(frozenStoryIsPreserved(changedVoice, story.title, frozen), false);
  const correction = frozenPageCorrection({ errors: [] }, story.title, frozen);
  const message = correction.errors[0].message;
  const locked = JSON.parse(message.slice(message.indexOf("{")));
  assert.deepEqual(locked.pages[0].scene, frozen[0].scene);
  assert.equal(locked.pages[1].narrationDirection, frozen[1].narrationDirection);
});

test("partial metadata survives a recovery job and provisional-to-final art transition", async () => {
  const { story } = fixture();
  const { pages, ...header } = story;
  const continuityId = await createStoryContinuityId({ responseId: "resp_scene_partial", drawingDigest: DRAWING_DIGEST }, SECRET);
  const token = await createStoryJobToken({
    responseId: "resp_scene_partial", storyProvider: "astra", attempt: 0, stage: "prose", outline: null,
    drawingDigest: DRAWING_DIGEST, drawingHint: "Loop Car", scenario: "ocean", badGuy: null,
    interests: [], intensity: "ADVENTURE", readingLevel: "age-7-9", continuityId,
    frozenPages: pages.slice(0, 2), storyHeader: header, storyTitle: story.title,
    streamEnabled: true, streamCursor: 123, streamText: "",
  }, SECRET);
  const job = await readStoryJobToken(token, SECRET);
  assert.ok(job);
  assert.equal(job.storyProvider, "astra");
  const partial = buildPartialStory(job);
  assert.equal(partial.scenePlanVersion, 1);
  assert.equal(partial.vehicleStatesRequired, false);
  assert.equal(partial.narrationGuide, story.narrationGuide);
  assert.deepEqual(partial.adventureFingerprint, fingerprint);
  assert.deepEqual(partial.pages[1].scene, pages[1].scene);
  const provisionalToken = await createProvisionalArtTokenFromDrawingDigest({ story: partial, drawingHint: "Loop Car", drawingDigest: DRAWING_DIGEST, scenario: "ocean", badGuy: null, continuityId }, SECRET);
  const provisional = await readArtToken(provisionalToken, SECRET);
  assert.ok(provisional);
  assert.equal(provisional.kind, "provisional");
  assert.equal(provisional.narrationGuide, story.narrationGuide);
  assert.equal(provisional.pages[1].narrationDirection, pages[1].narrationDirection);
  const imageDataUrl = "data:image/webp;base64,AAAA";
  const anchor = await createPageOneAnchorToken({ artToken: provisionalToken, imageDataUrl }, SECRET);
  const finalToken = await artToken(story, { continuityId });
  assert.equal(await pageOneAnchorMatchesToken({ token: anchor, artToken: finalToken, imageDataUrl }, SECRET), true);
});

test("normalizable scene states cannot mint art passes that reject their own metadata", async () => {
  const { story } = fixture();
  for (const page of story.pages) page.scene.vehicleState = " unchanged ";
  const unchanged = await readArtToken(await artToken(story), SECRET);
  assert.ok(unchanged);
  assert.equal(unchanged.vehicleStatesRequired, false);
  assert.equal(unchanged.vehicleStateTimeline.damageFirstVisiblePage, null);
  assert.equal(unchanged.pages[0].scene.vehicleState, "unchanged");
  for (let index = 2; index < story.pages.length; index += 1) {
    story.pages[index].scene.vehicleState = " adapted ";
    story.pages[index].scene.vehicleChange = " A folded paper sling hangs under the crooked yellow flag. ";
  }
  const adapted = await readArtToken(await artToken(story), SECRET);
  assert.ok(adapted);
  assert.equal(adapted.vehicleStatesRequired, true);
  assert.equal(adapted.vehicleStateTimeline.damageFirstVisiblePage, null);
  assert.equal(adapted.vehicleStateTimeline.upgradeFirstVisiblePage, 3);
  assert.equal(adapted.pages[2].scene.vehicleChange, "A folded paper sling hangs under the crooked yellow flag.");
});

test("a full book near the expanded art-field bounds remains readable through its last page", async () => {
  const { story } = fixture();
  story.visualBible = "v".repeat(900);
  story.narrationGuide = "n".repeat(600);
  story.creationDescriptors = Array(3).fill("d".repeat(100));
  story.physicalFeatures = Array(5).fill("f".repeat(100));
  for (const page of story.pages) {
    page.title = "t".repeat(60);
    page.text = "p".repeat(850);
    page.beat = "b".repeat(60);
    page.mood = "m".repeat(40);
    page.illustrationPrompt = "i".repeat(900);
    page.narrationDirection = "r".repeat(220);
    page.scene.location = "l".repeat(180);
    page.scene.lighting = "s".repeat(120);
    page.scene.action = "a".repeat(260);
    page.scene.vehicleState = "adapted";
    page.scene.vehicleChange = "c".repeat(180);
    page.charactersPresent = ["Sam", "Loop Car", ...Array.from({ length: 6 }, (_, index) => `${index}${"x".repeat(89)}`)];
  }
  const signed = await readArtToken(await artToken(story), SECRET);
  assert.ok(signed, "bounded new scene and narration fields must fit the art token reader");
  assert.equal(signed.pages.length, 9);
  assert.equal(signed.pages[8].scene.action, story.pages[8].scene.action);
  assert.equal(signed.pages[8].narrationDirection, story.pages[8].narrationDirection);
  assert.equal(signed.narrationGuide, story.narrationGuide);
});

test("long valid history is bounded before submission and its launched job remains resumable", async () => {
  const largeFingerprint = Object.fromEntries(Object.keys(fingerprint).map((field) => [field, "x".repeat(160)]));
  const history = Array.from({ length: 20 }, (_, index) => ({ id: `story-${index}`, creationName: "Loop Car", creationType: "VEHICLE", physicalFeatures: Array(5).fill("f".repeat(100)), worldId: "ocean", villainId: null, supportingCharacterId: "none", summary: "s".repeat(220), castNames: ["Pippa", "Jory"], adventureFingerprint: largeFingerprint }));
  let submissions = 0;
  const response = await createBackgroundStoryResponse(new Request("https://storygen.test/api/generate-story", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ imageDataUrl: IMAGE, scenario: "ocean", recentAdventures: history }) }), {
    apiKey: SECRET, storyProvider: "astra",
    fetchImpl: async (_url, init) => {
      submissions += 1;
      const prompt = JSON.parse(init.body).input[0].content[0].text;
      assert.ok(prompt.includes("story-0"));
      return Response.json({ id: "resp_bounded_history", status: "queued" });
    },
  });
  assert.equal(response.status, 202);
  assert.equal(submissions, 1);
  const body = await response.json();
  const job = await readStoryJobToken(body.jobToken, SECRET);
  assert.ok(job, "a successfully launched story must have a readable recovery pass");
  assert.equal(job.recentAdventures.length, 20);
  assert.ok(job.recentAdventures.every(entry => JSON.stringify(entry.castNames) === JSON.stringify(["Pippa", "Jory"])));
  assert.ok(JSON.stringify(job.recentAdventures).length <= 32_000);
  assert.deepEqual(job.recentAdventures.slice(0, 3).map((entry) => entry.id), ["story-0", "story-1", "story-2"]);
  assert.equal(job.storyProvider, "astra");
});

for (const escapedNames of [false, true]) {
  test(`escaped history ${escapedNames ? "including original-world and cast names " : ""}fits its launched recovery pass`, async () => {
    const quotes = '"';
    const castNames = escapedNames ? [quotes.repeat(70), `B${quotes.repeat(69)}`] : ["A".repeat(70), "B".repeat(70)];
    const history = Array.from({ length: 20 }, (_, index) => ({
      id: `${String(index).padStart(2, "0")}${"s".repeat(158)}`,
      worldId: escapedNames ? "original-world" : "ocean",
      ...(escapedNames ? { worldName: quotes.repeat(80) } : {}),
      creationName: (escapedNames ? quotes : "c").repeat(90), creationType: "VEHICLE",
      physicalFeatures: Array(5).fill("f".repeat(100)), summary: quotes.repeat(220), safeEndingHook: "h".repeat(220),
      villainId: `custom-${"v".repeat(60)}`, villainName: "v".repeat(80), castNames,
      adventureFingerprint: Object.fromEntries(Object.keys(fingerprint).map(field => [field, quotes.repeat(160)])),
    }));
    let submissions = 0;
    const response = await createBackgroundStoryResponse(new Request("https://storygen.test/api/generate-story", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storyMode: "sam-adventure", scenario: "auto-world", intensity: "MILD", recentAdventures: history }),
    }), {
      apiKey: SECRET, storyProvider: "astra",
      fetchImpl: async () => { submissions += 1; return Response.json({ id: "resp_escaped_history", status: "queued" }); },
    });
    assert.equal(response.status, 202);
    assert.equal(submissions, 1);
    const job = await readStoryJobToken((await response.json()).jobToken, SECRET);
    assert.ok(job, "serialized escapes must not make a successfully launched story impossible to resume");
    assert.equal(job.recentAdventures.length, 20);
    assert.ok(JSON.stringify(job.recentAdventures).length <= 32_000);
    assert.deepEqual(job.recentAdventures.map(entry => entry.id), history.map(entry => entry.id));
    assert.ok(job.recentAdventures.every(entry => entry.summary.length > 0 && JSON.stringify(entry.castNames) === JSON.stringify(castNames)));
    const reparsed = parseStoryInput({ storyMode: "sam-adventure", recentAdventures: job.recentAdventures });
    assert.equal(reparsed.ok, true);
    assert.deepEqual(reparsed.context.recentAdventures, job.recentAdventures, "continuation parsing must preserve the compact history");
  });
}

test("irreducibly oversized escaped identity memory is rejected before a provider call", async () => {
  const escaped = "\u0000";
  const history = Array.from({ length: 20 }, (_, index) => ({
    id: `${String(index).padStart(2, "0")}${"s".repeat(158)}`, worldId: "original-world", worldName: escaped.repeat(80),
    creationName: escaped.repeat(90), creationType: "VEHICLE", summary: escaped.repeat(220),
    villainId: `custom-${"v".repeat(60)}`, castNames: [escaped.repeat(70), `B${escaped.repeat(69)}`],
  }));
  let submissions = 0;
  const response = await createBackgroundStoryResponse(new Request("https://storygen.test/api/generate-story", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ storyMode: "sam-adventure", recentAdventures: history }),
  }), {
    apiKey: SECRET, storyProvider: "astra",
    fetchImpl: async () => { submissions += 1; throw new Error("An invalid memory must not start a paid request."); },
  });
  assert.equal(response.status, 400);
  assert.equal(submissions, 0);
});

for (const modern of [false, true]) {
  test(`${modern ? "modern" : "legacy"} targeted repair keeps the base story's scene contract`, () => {
    const { story, context } = fixture(modern);
    const request = buildPageRepairProviderRequest(context, null, story, [5], { errors: [{ code: "page-5-title", message: "Improve the short page title." }] });
    const schema = request.text.format.schema.properties.pages.items;
    assert.equal(schema.required.includes("scene"), modern);
    assert.equal(Object.hasOwn(schema.properties, "scene"), modern);
    const repair = { ...story.pages[4], pageNumber: 5, title: "The true reflection" };
    if (modern) {
      repair.scene = { ...repair.scene, framing: "overhead" };
      repair.narrationDirection = "A gentle pause before the reflection appears.";
    }
    const result = inspectPageRepairOutput(output({ pages: [repair] }), context, null, story, [5]);
    assert.equal(result.kind, "valid", JSON.stringify(result.validation?.errors));
    assert.equal(result.story.pages[4].title, repair.title);
    assert.equal(Object.hasOwn(result.story.pages[4], "scene"), modern);
    if (modern) {
      assert.equal(result.story.pages[4].scene.framing, "overhead");
      assert.equal(result.story.pages[4].narrationDirection, repair.narrationDirection);
      assert.equal(result.story.scenePlanVersion, 1);
    }
    for (const index of [0, 1, 2, 3, 5, 6, 7, 8]) assert.deepEqual(result.story.pages[index], story.pages[index]);
  });
}


test("valid multibyte scene and performance fields fit a signed narration pass", async () => {
  const { story, context } = fixture();
  story.narrationGuide = "光".repeat(600);
  for (const page of story.pages) {
    page.illustrationPrompt = "Sam rides Loop Car. " + "光".repeat(875);
    page.narrationDirection = "光".repeat(220);
    page.scene.location = "光".repeat(180);
    page.scene.lighting = "光".repeat(120);
    page.scene.action = "光".repeat(260);
  }
  assert.equal(validateStory(story, "Loop Car", context).ok, true);
  const token = await artToken(story);
  assert.ok(token.length > 65_000);
  const plan = await readArtToken(token, SECRET);
  assert.ok(plan);
  assert.equal(plan.narrationGuide, story.narrationGuide);
});
