// The audit fixes in one place: repetition, the announced want, the appended
// moral, the style tier that ships instead of killing, and the villain rename.
import assert from "node:assert/strict";
import test from "node:test";
import {
  canonicalBadGuyId,
  COMPANION_TRAIT_IDS,
  proseValidationIsStyleOnly,
  storyContextFromJob,
} from "../app/api/generate-story/story-generator.js";




test("style-only findings are the tier that ships; safety never is", () => {
  assert.equal(proseValidationIsStyleOnly({ errors: [
    { code: "prose-repetition" },
    { code: "prose-page-1-dialogue-cap" },
    { code: "prose-page-9-moral-appended" },
    { code: "page-4-onomatopoeia" },
    { code: "story-onomatopoeia-total" },
  ] }), true);
  assert.equal(proseValidationIsStyleOnly({ errors: [
    { code: "prose-repetition" },
    { code: "page-6-child-safety-weapon" },
  ] }), false);
  assert.equal(proseValidationIsStyleOnly({ errors: [] }), false);
});


test("legacy villain ids alias to the original asset-library villains everywhere they enter", () => {
  assert.equal(canonicalBadGuyId("block-shambler"), "frostbell-giant");
  assert.equal(canonicalBadGuyId("shadow-dragon"), "cloud-crank");
  assert.equal(canonicalBadGuyId("green-hisser"), "echo-mole");
  assert.equal(canonicalBadGuyId("brick-snatcher"), "patchwork-prowler");

  const context = storyContextFromJob({
    scenario: "block-world",
    badGuy: "green-hisser",
    drawingHint: "",
    intensity: "MILD",
    villainResolution: "outwitted",
  });
  assert.ok(context, "an old token must still resolve");
  assert.equal(context.badGuyId, "echo-mole");
  assert.match(context.badGuy, /Rift Burrower/);
});

test("the companion trait from a token is stable, and an unknown one defaults", () => {
  const withTrait = storyContextFromJob({
    scenario: "turbo-lab", badGuy: null, drawingHint: "", readingLevel: "age-6",
    villainResolution: "none", companionTrait: "show-off",
  });
  assert.equal(withTrait.companionTrait, "show-off");
  const without = storyContextFromJob({
    scenario: "turbo-lab", badGuy: null, drawingHint: "", readingLevel: "age-6",
    villainResolution: "none",
  });
  assert.equal(without.companionTrait, COMPANION_TRAIT_IDS[0]);
});

test("a narration pass reads aloud for 30 days but can never buy an image", async () => {
  const { createNarrationTokenFromDrawingDigest, createStoryContinuityId, readArtToken, NARRATION_TOKEN_LIFETIME_MS } =
    await import("../app/api/generation-token.js");
  const { createPageImageResponse } = await import("../app/api/generate-page-image/page-image-generator.js");
  const { createPageNarrationResponse } = await import("../app/api/generate-page-narration/page-narration-generator.js");

  assert.ok(NARRATION_TOKEN_LIFETIME_MS >= 29 * 24 * 60 * 60 * 1000);

  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const story = {
    title: "T", creationName: "Rig", drawingSummary: "a rig drawing here",
    visualBible: "v".repeat(90), moral: "Trying again works.",
    creationDescriptors: ["a", "b", "c"],
    pages: Array.from({ length: 9 }, (_, i) => ({
      title: `P${i + 1}`, text: "x".repeat(200), beat: "story beat", mood: "warm",
      illustrationPrompt: "y".repeat(60), charactersPresent: ["Sam", "Rig"],
    })),
  };
  const continuityId = await createStoryContinuityId(
    { responseId: "resp_x", drawingDigest: "d".repeat(16) }, "test-key",
  );
  const narrationToken = await createNarrationTokenFromDrawingDigest({
    story, drawingHint: "Rig", drawingDigest: "d".repeat(16),
    scenario: "brick-city", badGuy: null, continuityId,
  }, "test-key");

  // Round-trips as a valid pass...
  const plan = await readArtToken(narrationToken, "test-key");
  assert.equal(plan?.kind, "narration");

  // ...that narration accepts...
  let narrated = 0;
  const narrationResponse = await createPageNarrationResponse(
    new Request("http://localhost/api/generate-page-narration", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ artToken: narrationToken, pageNumber: 1 }),
    }),
    {
      apiKey: "test-key",
      fetchImpl: async () => {
        narrated += 1;
        return new Response(new Uint8Array(2048), {
          headers: { "content-type": "audio/mpeg", "content-length": "2048" },
        });
      },
    },
  );
  assert.equal(narrationResponse.status, 200);
  assert.equal(narrated, 1);

  // ...and the page painter refuses outright, before any spend.
  let painted = 0;
  const imageResponse = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ artToken: narrationToken, pageNumber: 1, drawingDataUrl }),
    }),
    {
      apiKey: "test-key",
      loadCanonicalReferences: async () => ({ sam: new Blob(["N".repeat(160)], { type: "image/webp" }) }),
      fetchImpl: async () => { painted += 1; return Response.json({}); },
    },
  );
  assert.equal(imageResponse.status, 403);
  assert.equal(painted, 0);
});
