import assert from "node:assert/strict";
import test from "node:test";
import { createArtToken, createStoryContinuityId, createDrawingDigest, createStoryReviewToken, authorizeReviewedStory, readArtToken, createStoryJobToken, readStoryJobToken } from "../app/api/generation-token.js";
import { createReviewAuthorizationResponse } from "../app/api/approve-story/review-authorization.js";
import { createPageImageResponse } from "../app/api/generate-page-image/page-image-generator.js";
import { createPageNarrationResponse } from "../app/api/generate-page-narration/page-narration-generator.js";
import { createVehicleStatesResponse } from "../app/api/generate-vehicle-states/vehicle-state-generator.js";
import { parseStoryPreferences, storyPreferencePrompt } from "../app/story-preferences.js";
import { parseStoryInput, storyContextFromJob, buildProseProviderRequest, buildPageRepairProviderRequest } from "../app/api/generate-story/story-generator.js";
import { storyDirectionFields, freshStoryRequest } from "../app/story-start.ts";

const secret = "review-test-secret";
const bridge = "ab".repeat(32);
const origin = "http://127.0.0.1:3810";
const runtime = { STORYGEN2_RUNTIME_KIND: "private-local", STORYGEN2_PREPARATION_SECRET: bridge, OPENAI_API_KEY: secret };
const plan = {
  storyMode: "sam-adventure", title: "The Lost Egg", creationType: "NONE", creationName: "", drawingSummary: "", creationDescriptors: [], physicalFeatures: [],
  worldId: "jungle", worldName: "Jungle Falls", want: "Return the egg to its nest", synopsis: "Sam finds an egg. He follows footprints. He returns it to its nest.",
  pages: Array.from({ length: 9 }, (_, index) => ({ title: `Page ${index + 1}`, text: "Sam follows the footprints to the nest.", charactersPresent: ["Sam"] })),
};
async function passes() {
  const continuityId = await createStoryContinuityId({ responseId: "resp_review", drawingDigest: await createDrawingDigest("") }, secret);
  const artToken = await createArtToken({ story: plan, drawingHint: "", scenario: "jungle", badGuy: null, continuityId }, secret);
  return { artToken, reviewToken: await createStoryReviewToken(artToken, secret), continuityId };
}
const request = (body, headers = {}) => new Request(`${origin}/api/approve-story`, { method: "POST", headers: { Origin: origin, Authorization: `Bearer ${bridge}`, ...headers }, body: JSON.stringify(body) });

test("a review pass is domain-separated from every media API and cannot be forged", async () => {
  const { artToken, reviewToken } = await passes();
  assert.equal(await readArtToken(reviewToken, secret), null);
  assert.equal(await authorizeReviewedStory(artToken, secret), null);
  assert.equal(await authorizeReviewedStory(`${reviewToken}x`, secret), null);
  assert.equal(await authorizeReviewedStory(reviewToken, "wrong-key"), null);
  let calls = 0;
  for (const createResponse of [createPageImageResponse, createPageNarrationResponse, createVehicleStatesResponse]) {
    const response = await createResponse(request({ artToken: reviewToken, pageNumber: 1 }), { apiKey: secret, fetchImpl: () => { calls += 1; throw new Error("No provider call expected"); } });
    assert.ok(response.status >= 400);
  }
  assert.equal(calls, 0);
});

test("approval after several days preserves the plan and continuity, with fresh bounded media lifetimes", async () => {
  const { reviewToken, continuityId } = await passes();
  const approvedAt = Date.now() + 3 * 86400000;
  const first = await authorizeReviewedStory(reviewToken, secret, approvedAt);
  assert.deepEqual(first, await authorizeReviewedStory(reviewToken, secret, approvedAt), "retry must not rotate spending keys");
  const art = await readArtToken(first.artToken, secret);
  const narration = await readArtToken(first.narrationToken, secret);
  assert.equal(art.continuityId, continuityId);
  assert.equal(narration.continuityId, continuityId);
  assert.equal(art.pages.length, 9);
  assert.equal(art.pages[3].text, plan.pages[3].text);
  assert.equal(art.expiresAt, approvedAt + 7200000);
  assert.equal(narration.expiresAt, approvedAt + 30 * 86400000);
  assert.equal(narration.kind, "narration");
  assert.equal(await authorizeReviewedStory(reviewToken, secret, Date.now() + 8 * 86400000), null);
});

test("media approval requires the private bridge, same origin and original recent approval time", async () => {
  const { reviewToken } = await passes();
  const body = { reviewToken, approvedAt: Date.now() };
  assert.equal((await createReviewAuthorizationResponse(request(body), {})).status, 404);
  assert.equal((await createReviewAuthorizationResponse(request(body, { Authorization: "" }), runtime)).status, 404);
  assert.equal((await createReviewAuthorizationResponse(request(body, { Origin: "https://other.test" }), runtime)).status, 403);
  assert.equal((await createReviewAuthorizationResponse(request({ ...body, approvedAt: Date.now() - 7200001 }), runtime)).status, 410);
  assert.equal((await createReviewAuthorizationResponse(request({ ...body, approvedAt: Date.now() + 120000 }), runtime)).status, 410);
  assert.equal((await createReviewAuthorizationResponse(request({ reviewToken }), runtime)).status, 410);
  assert.equal((await createReviewAuthorizationResponse(request({ ...body, reviewToken: "invalid" }), runtime)).status, 410);
  assert.equal((await createReviewAuthorizationResponse(request({ ...body, extra: "x".repeat(210000) }), runtime)).status, 413);
  const response = await createReviewAuthorizationResponse(request(body), runtime);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), await (await createReviewAuthorizationResponse(request(body), runtime)).json());
});

test("idea and simpler-draft inputs are bounded, normalized and optional for legacy requests", () => {
  assert.deepEqual(parseStoryPreferences({}), { tonightIdea: "", reviewBeforePictures: false, simplifyFrom: null });
  assert.equal(parseStoryPreferences({ tonightIdea: "  Find\n an egg  " }).tonightIdea, "Find an egg");
  for (const body of [{ tonightIdea: "x".repeat(241) }, { tonightIdea: {} }, { reviewBeforePictures: "yes" }, { simplifyFrom: {} }, { simplifyFrom: [] }]) {
    assert.equal(parseStoryPreferences(body), null);
    assert.equal(parseStoryInput({ storyMode: "sam-adventure", ...body }).ok, false);
  }
  assert.deepEqual(storyDirectionFields({}), {});
  assert.deepEqual(storyDirectionFields({ tonightIdea: "", reviewBeforePictures: false }), { tonightIdea: "", reviewBeforePictures: false });
  const fresh = freshStoryRequest({ storyMode: "sam-adventure", tonightIdea: "Find the egg", reviewBeforePictures: true, interests: [], localPreparation: { jobId: "old" } }, "new-request", Date.now());
  assert.equal(fresh.tonightIdea, "Find the egg");
  assert.equal(fresh.reviewBeforePictures, true);
  assert.equal(fresh.localPreparation, undefined);
});

test("signed preferences survive restored context, and both writer and page repair preserve their direction", async () => {
  const preferences = { tonightIdea: "Find a dinosaur egg", reviewBeforePictures: true, simplifyFrom: { title: plan.title, want: plan.want, synopsis: plan.synopsis } };
  const token = await createStoryJobToken({ responseId: "resp_preferences", attempt: 0, stage: "prose", drawingDigest: await createDrawingDigest(""), drawingHint: "", scenario: "jungle", badGuy: null, interests: [], intensity: "ADVENTURE", readingLevel: "age-6", storyMode: "sam-adventure", storyProvider: "astra", storyReasoningEffort: "low", ...preferences }, secret);
  const job = await readStoryJobToken(token, secret);
  for (const [key, value] of Object.entries(preferences)) assert.deepEqual(job[key], value);
  const restored = storyContextFromJob(job);
  assert.equal(restored.tonightIdea, preferences.tonightIdea);
  const prose = JSON.stringify(buildProseProviderRequest(restored, null));
  assert.match(prose, /SIMPLIFY THIS DRAFT/);
  assert.match(prose, /Find a dinosaur egg/);
  assert.match(prose, /central purpose, not an extra subplot/);
  const repair = JSON.stringify(buildPageRepairProviderRequest(restored, null, plan, [1], { errors: [{ message: "Page 1 is too short" }] }));
  assert.match(repair, /simple causal chain/);
  assert.match(repair, /Find a dinosaur egg/);
});

test("feedback uses at most five rated memories as taste guidance and respects tonight's choices", () => {
  const recentAdventures = Array.from({ length: 12 }, (_, index) => ({ summary: `Memory ${index}`, feedback: index === 0 ? undefined : index === 1 ? "hard-to-follow" : index === 2 ? "too-scary" : "loved" }));
  const prompt = storyPreferencePrompt({ tonightIdea: "Race the dragon", recentAdventures });
  assert.match(prompt, /Memory 5/);
  assert.doesNotMatch(prompt, /Memory 0|Memory 6/);
  assert.match(prompt, /simplify the causal chain/);
  assert.match(prompt, /soften the threat/);
  assert.match(prompt, /explicit idea and choices take priority/);
});

test("an explicitly selected older adventure pins its world and survives signing and ordinary repairs", async () => {
  const returnAdventure = { id: "old-boat-outside-recent-history", title: "Sam and the Boat", worldId: "ocean", summary: "Sam secured the deserted boat beside the sunny beach." };
  const input = { storyMode: "sam-adventure", scenario: "auto-world", badGuy: null, tonightIdea: "Explore the tide pools", returnAdventure };
  const parsed = parseStoryInput(input);
  assert.equal(parsed.ok, true); assert.equal(parsed.context.scenarioId, "ocean"); assert.equal(parsed.context.continuationMode, "same-world");
  assert.equal(parseStoryInput({ ...input, scenario: "jungle" }).ok, false);
  for (const changed of [{ id: "../other" }, { title: "x".repeat(161) }, { summary: "x".repeat(501) }, { worldId: "unknown" }]) assert.equal(parseStoryPreferences({ returnAdventure: { ...returnAdventure, ...changed } }), null);
  const token = await createStoryJobToken({ responseId: "resp_return", attempt: 0, stage: "prose", drawingDigest: await createDrawingDigest(""), drawingHint: "", scenario: "ocean", badGuy: null, interests: [], intensity: "ADVENTURE", readingLevel: "age-6", storyMode: "sam-adventure", storyProvider: "sol6", storyReasoningEffort: "low", returnAdventure }, secret);
  const job = await readStoryJobToken(token, secret); const context = storyContextFromJob(job);
  assert.deepEqual(context.returnAdventure, returnAdventure);
  const prose = JSON.stringify(buildProseProviderRequest(context, null));
  assert.match(prose, /old-boat-outside-recent-history/); assert.match(prose, /familiar actions are welcome/); assert.match(prose, /concrete reason to care/);
  assert.doesNotMatch(prose, /You may echo.*three most recent/);
  const repair = JSON.stringify(buildPageRepairProviderRequest(context, null, plan, [1], { errors: [{ message: "Too short" }] }));
  assert.match(repair, /old-boat-outside-recent-history/); assert.match(repair, /established reason to care/); assert.match(repair, /Return the egg to its nest/);
  assert.deepEqual(storyDirectionFields({ returnAdventure }), { returnAdventure });
  assert.deepEqual(freshStoryRequest({ ...input, interests: [] }, "new-story").returnAdventure, returnAdventure);
  assert.equal(Object.hasOwn(storyDirectionFields({}), "returnAdventure"), false, "legacy requests retain exact field omission");
});
