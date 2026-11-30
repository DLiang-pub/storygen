import assert from "node:assert/strict";
import test from "node:test";
import { normalizeBookManifest, normalizeBookPreferences } from "../app/story-book-format.js";
import { parseReturnAdventure, storyPreferencePrompt } from "../app/story-preferences.js";
import { ORIGINAL_WORLD_ID } from "../app/story-design.js";
import { manifestFixture } from "./helpers/book-fixture.mjs";
import { storyDesignFixture } from "./helpers/story-design-fixture.mjs";

function originalBook() {
  const manifest = manifestFixture();
  const storyDesign = storyDesignFixture();
  Object.assign(manifest.story, { storyDesign, scenario: ORIGINAL_WORLD_ID, worldId: ORIGINAL_WORLD_ID, worldName: storyDesign.setting.name,
    returnAdventure: { id: "original-beach", title: "Sam's First Splash", worldId: ORIGINAL_WORLD_ID,
      summary: "Sam and Miri invented a splash game on the pebble shore.", setting: storyDesign.setting } });
  return manifest;
}

test("a portable book retains its complete story design and original return setting without credentials", () => {
  const manifest = originalBook();
  for (const choice of ["too-slow", "too-similar"]) {
    manifest.feedback.choice = choice;
    const normalized = normalizeBookManifest(manifest);
    assert.deepEqual(normalized.story.storyDesign, manifest.story.storyDesign);
    assert.notEqual(normalized.story.storyDesign, manifest.story.storyDesign);
    assert.deepEqual(normalized.story.returnAdventure, manifest.story.returnAdventure);
    assert.equal(normalized.story.worldId, ORIGINAL_WORLD_ID);
    assert.equal(normalized.story.worldName, manifest.story.storyDesign.setting.name);
    assert.equal(normalized.feedback.choice, choice);
    assert.equal(normalized.story.pages.length, 9);
    assert.equal(normalized.story.artToken, "");
    assert.equal(normalized.story.drawingDataUrl, "");
  }
  const legacy = normalizeBookManifest(manifestFixture());
  assert.equal(legacy.story.storyDesign, undefined);
  assert.equal(legacy.story.returnAdventure.setting, undefined);
});

test("invalid original settings and incomplete story designs cannot enter a portable book", () => {
  for (const change of [
    { storyDesign: undefined },
    { worldName: "A different beach" },
    { storyDesign: { ...storyDesignFixture(), ideas: storyDesignFixture().ideas.slice(0, 2) } },
    { storyDesign: { ...storyDesignFixture(), setting: { ...storyDesignFixture().setting, kind: "familiar" } } },
    { storyDesign: { ...storyDesignFixture(), arbitraryImageUrl: "https://untrusted.invalid/picture" } },
  ]) {
    const manifest = originalBook();
    Object.assign(manifest.story, change);
    assert.throws(() => normalizeBookManifest(manifest), /design|setting/iu);
  }
  const malformedReturn = originalBook();
  delete malformedReturn.story.returnAdventure.setting;
  assert.throws(() => normalizeBookManifest(malformedReturn), /return adventure/iu);
  const mismatched = manifestFixture();
  mismatched.story.storyDesign = storyDesignFixture();
  assert.throws(() => normalizeBookManifest(mismatched), /setting/iu, "an original setting cannot masquerade as a catalogue world");
  mismatched.story.storyDesign.setting.kind = "familiar";
  assert.throws(() => normalizeBookManifest(mismatched), /setting/iu, "a familiar setting must retain the book's world name");
  mismatched.story.storyDesign.setting.name = mismatched.story.worldName;
  assert.equal(normalizeBookManifest(mismatched).story.storyDesign.setting.kind, "familiar");
});

test("returning to an original place requires its validated setting while catalogue memories remain compatible", () => {
  const returning = originalBook().story.returnAdventure;
  assert.deepEqual(parseReturnAdventure(returning), returning);
  assert.equal(parseReturnAdventure({ ...returning, setting: undefined }), null);
  assert.equal(parseReturnAdventure({ ...returning, setting: { ...returning.setting, kind: "familiar" } }), null);
  assert.equal(parseReturnAdventure({ ...returning, setting: { ...returning.setting, locations: [] } }), null);
  const legacy = manifestFixture().story.returnAdventure;
  assert.deepEqual(parseReturnAdventure(legacy), legacy);
});

test("pacing and repetition feedback survives preference normalization and guides distinct nine-page stories", () => {
  for (const choice of ["too-slow", "too-similar"]) {
    assert.equal(normalizeBookPreferences({ feedback: { choice, updatedAt: 100 }, favorite: { value: false, updatedAt: 0 } }).feedback.choice, choice);
  }
  const prompt = storyPreferencePrompt({ recentAdventures: [
    { summary: "Sam spent a whole book moving one stone.", feedback: "too-slow" },
    { summary: "Sam rescued another stranded friend with a rope.", feedback: "too-similar" },
  ] });
  assert.match(prompt, /meaningful discovery, decision, complication or payoff/);
  assert.match(prompt, /keep the nine-page length/);
  assert.match(prompt, /different premise, kind of adventure and payoff/);
  assert.match(prompt, /too-slow/);
  assert.match(prompt, /too-similar/);
});
