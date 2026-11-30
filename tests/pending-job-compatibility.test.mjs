import assert from "node:assert/strict";
import test from "node:test";
import { createDrawingDigest, createStoryJobToken, readStoryJobToken } from "../app/api/generation-token.js";
import { applyLockedOutlineToStory, buildProseProviderRequest, storyContextFromJob } from "../app/api/generate-story/story-generator.js";
import { frozenStoryIsPreserved } from "../app/api/generate-story-status/prose-stream.js";

const key = "pending-compatibility-test-key";
const base = {
  responseId: "resp_pending_compatibility", attempt: 0, stage: "prose",
  drawingDigest: await createDrawingDigest("data:image/webp;base64,BBBB"),
  drawingHint: "Loop Car", scenario: "city", badGuy: null, interests: [],
};

test("signed jobs accept old and current reading ages independently of intensity", async () => {
  for (const intensity of ["MILD", "ADVENTURE", "THRILLING"]) {
    for (const readingLevel of ["age-6", "age-7-9"]) {
      const token = await createStoryJobToken({ ...base, intensity, readingLevel }, key);
      const job = await readStoryJobToken(token, key);
      assert.ok(job, `${intensity}/${readingLevel}`);
      assert.equal(job.intensity, intensity);
      assert.equal(job.readingLevel, readingLevel);
      const context = storyContextFromJob(job);
      assert.equal(context.intensity, intensity);
      assert.equal(context.readingLevel, "age-6");
      assert.match(buildProseProviderRequest(context, null).input[0].content[0].text, /READING LEVEL — AGE 6 AT EVERY INTENSITY/u);
      // A correction of an older job can reissue age-six metadata and resume.
      const corrected = await createStoryJobToken({ ...job, responseId: "resp_corrected_compatibility", attempt: 1, readingLevel: context.readingLevel }, key);
      assert.ok(await readStoryJobToken(corrected, key));
    }
  }
});

test("reading-age independence retains enum, signature and expiry checks", async () => {
  for (const overrides of [
    { intensity: "UNKNOWN", readingLevel: "age-6" },
    { intensity: "THRILLING", readingLevel: "age-99" },
    { intensity: "ADVENTURE", readingLevel: "age-6", expiresAt: Date.now() - 1000 },
  ]) {
    assert.equal(await readStoryJobToken(await createStoryJobToken({ ...base, ...overrides }, key), key), null);
  }
  const token = await createStoryJobToken({ ...base, intensity: "THRILLING", readingLevel: "age-6" }, key);
  assert.equal(await readStoryJobToken(token, "wrong-key"), null);
  const [payload, signature] = token.split(".");
  const changed = `${payload[0] === "a" ? "b" : "a"}${payload.slice(1)}.${signature}`;
  assert.equal(await readStoryJobToken(changed, key), null);
});

test("metadata bounding preserves the exact directions on already frozen pages", () => {
  const page = {
    title: "The Quiet Turn", text: "Sam steered Loop Car beside the quiet pool.",
    beat: "a quiet turn", mood: "warm", imageAlt: "Sam beside Loop Car.",
    illustrationPrompt: "Sam and Loop Car stand beside a quiet reflecting pool.", charactersPresent: ["Sam", "Loop Car"],
    scene: { locationKind: "landmark", location: "The courtyard pool", timeOfDay: "dusk", lighting: "Warm lamps beside the water", framing: "wide", action: "Sam rests one hand on the car's roof.", vehicleState: "unchanged", vehicleChange: "", tension: "calm" },
    narrationDirection: "  Pause.\nThen  smile.  ",
  };
  const story = { title: "The Quiet Turn", creationName: "Loop Car", creationType: "VEHICLE", creationDescriptors: ["blue body", "two wheels", "red wings"], pages: [page] };
  const finished = applyLockedOutlineToStory(story, null);
  assert.equal(finished.pages[0].narrationDirection, page.narrationDirection);
  assert.equal(frozenStoryIsPreserved(finished, story.title, [page]), true);
});
