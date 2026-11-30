// A broken page names itself; fixing it must not regenerate the other eight.
// The repair pass rewrites only the failing pages with the printed neighbours
// frozen, and the merged story re-enters the normal gates.
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPageRepairProviderRequest,
  inspectPageRepairOutput,
  repairablePageNumbers,
} from "../app/api/generate-story/story-generator.js";

test("only failures that name a single page are repairable", () => {
  assert.deepEqual(
    repairablePageNumbers({ errors: [{ code: "page-7-title" }] }),
    [7],
  );
  assert.deepEqual(
    repairablePageNumbers({ errors: [
      { code: "page-8-word-limit" },
      { code: "page-8-completeness" },
    ] }),
    [8],
  );
  assert.deepEqual(
    repairablePageNumbers({ errors: [
      { code: "page-3-prompt" },
      { code: "page-6-onomatopoeia" },
      { code: "page-8-cast-shape" },
    ] }),
    [3, 6, 8],
  );
  // A story-wide finding disqualifies the whole batch.
  assert.equal(
    repairablePageNumbers({ errors: [
      { code: "page-7-title" },
      { code: "prose-flow" },
    ] }),
    null,
  );
  // More than three pages is a rewrite, not a repair.
  assert.equal(
    repairablePageNumbers({ errors: [
      { code: "page-2-word-limit" },
      { code: "page-4-word-limit" },
      { code: "page-6-word-limit" },
      { code: "page-8-word-limit" },
    ] }),
    null,
  );
  assert.equal(repairablePageNumbers({ errors: [] }), null);
  assert.equal(repairablePageNumbers(undefined), null);
});

const fourSentences = (seed) => Array.from({ length: 4 }, (_, index) => (
  `${seed} sentence ${index + 1} carries Sam and Rig a little further toward the far light tonight.`
)).join(" ");

function repairFixture() {
  const story = {
    title: "The Far Light",
    creationName: "Rig",
    creationType: "VEHICLE",
    drawingSummary: "a rig drawing here",
    creationDescriptors: ["bright red hull", "two black wheels", "one bent flag"],
    physicalFeatures: ["bright red hull", "two black wheels", "one bent flag"],
    visualBible: "v".repeat(90),
    worldId: "ocean",
    worldName: "Tideglass Bay",
    supportingCharacterId: "none",
    intensity: "MILD",
    synopsis: "Sam wants to reach the far lighthouse before the tide turns. The harbour route washes out at the worst moment and his eager first push strands them on the beam. Then Sam notices the bright red hull can shelter the lamp, crosses the smarter way, and carries the light home.",
    want: "reach the far lighthouse before the tide turns",
    moral: "",
    ledgerSummary: "Sam and Rig carried the last lamp to the far lighthouse.",
    callbackSourceId: "",
    callbackUsed: "",
    pages: Array.from({ length: 9 }, (_, index) => ({
      title: `Harbour Mark ${index + 1}`,
      text: `Original page ${index + 1}${index === 0 ? " on the tide roads of Tideglass Bay" : ""}. ${fourSentences(`Page ${index + 1}`)}`,
      beat: `beat ${index + 1}`,
      mood: "tense",
      imageAlt: `Sam and Rig on page ${index + 1}.`,
      illustrationPrompt: "y".repeat(60),
      charactersPresent: ["Sam", "Rig"],
    })),
  };
  return { story };
}

const context = {
  scenarioId: "ocean",
  scenario: "Tideglass Bay — tide roads, lantern buoys, and glassy shallows",
  badGuy: null,
  badGuyId: null,
  villainResolution: "none",
  companionTrait: "over-cautious",
  drawingHint: "Rig",
  readingLevel: "age-6",
  intensity: "MILD",
  selectedInterests: [],
};

test("the repair request freezes the printed neighbours and rewrites only the target", () => {
  const { story } = repairFixture();
  const request = buildPageRepairProviderRequest(
    context, null, story, [7],
    { errors: [{ code: "page-7-title", message: "Open page 7 exactly where page 6 ended." }] },
    { background: true, previousResponseId: "resp_unstored_prose" },
  );
  const prompt = request.input[0].content[0].text;
  assert.match(prompt, /Rewrite only page 7/);
  assert.match(prompt, /PAGE 6 — PRINTED, FINAL, DO NOT CHANGE/);
  assert.match(prompt, /PAGE 7 — REWRITE THIS PAGE/);
  assert.match(prompt, /PAGE 8 — PRINTED, FINAL, DO NOT CHANGE/);
  // The printed pages travel as full text; the target rides as reference only.
  assert.match(prompt, /Original page 6\./);
  assert.match(prompt, /The failed draft, for reference only/);
  // Untouched distant pages are not shipped at all.
  assert.ok(!prompt.includes("Original page 2."));
  assert.match(prompt, /Open page 7 exactly where page 6 ended/);
  // The synopsis anchors the rewrite in the whole story.
  assert.match(prompt, /THE STORY SO FAR/);
  assert.match(prompt, /far lighthouse before the tide turns/);
  // Safety rides along.
  assert.match(prompt, /serious injury or death of a living figure/);
  assert.match(prompt, /machine failure, ordinary figures of speech/);
  assert.doesNotMatch(prompt, /never use die|Never write knife/);
  assert.equal(request.text.format.name, "storygen_page_repair");
  assert.equal(request.text.format.schema.properties.pages.minItems, 1);
  assert.equal(request.background, true);
  assert.equal(request.store, false);
  assert.equal(request.previous_response_id, undefined);
});

test("a valid repair merges into the base story; the other pages stay identical", () => {
  const { story } = repairFixture();
  const replacement = {
    pageNumber: 7,
    title: "The Turn",
    text: `Still clinging above the same dark water, Sam looked at the rail. ${fourSentences("Repaired")}`,
    beat: "the smarter way",
    mood: "determined",
    imageAlt: "Sam and Rig crossing the beam above the harbour.",
    illustrationPrompt: "z".repeat(60),
    charactersPresent: ["Sam", "Rig"],
  };
  const inspection = inspectPageRepairOutput(
    { output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ pages: [replacement] }) }] }] },
    context, null, story, [7],
  );
  assert.equal(inspection.kind, "valid", JSON.stringify(inspection.validation?.errors));
  assert.equal(inspection.story.pages[6].title, "The Turn");
  assert.equal(inspection.story.pages[6].beat, "the smarter way");
  for (const index of [0, 1, 2, 3, 4, 5, 7, 8]) {
    assert.equal(inspection.story.pages[index].text, story.pages[index].text, `page ${index + 1} must not change`);
  }
});

test("a repair answering for the wrong page is incomplete, never merged", () => {
  const { story } = repairFixture();
  const wrongPage = {
    pageNumber: 5,
    title: "Wrong", text: "w".repeat(200), beat: "wrong beat", mood: "tense",
    imageAlt: "wrong page alt",
    illustrationPrompt: "z".repeat(60), charactersPresent: ["Sam", "Rig"],
  };
  assert.equal(
    inspectPageRepairOutput(
      { output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ pages: [wrongPage] }) }] }] },
      context, null, story, [7],
    ).kind,
    "incomplete",
  );
  // A missing page from a two-page repair is equally unusable.
  assert.equal(
    inspectPageRepairOutput(
      { output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ pages: [wrongPage] }) }] }] },
      context, null, story, [5, 7],
    ).kind,
    "incomplete",
  );
});

test("a repair that breaks a deterministic gate is invalid and reports the page", () => {
  const { story } = repairFixture();
  const malformed = {
    pageNumber: 7,
    title: "",
    text: `Sam followed the path toward the far lamp. ${fourSentences("Repaired")}`,
    beat: "the smarter way",
    mood: "determined",
    imageAlt: "Sam and Rig crossing the beam above the harbour.",
    illustrationPrompt: "z".repeat(60),
    charactersPresent: ["Sam", "Rig"],
  };
  const inspection = inspectPageRepairOutput(
    { output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ pages: [malformed] }) }] }] },
    context, null, story, [7],
  );
  assert.equal(inspection.kind, "invalid");
  assert.ok(inspection.validation.errors.some((error) => error.code === "page-7-title"));
});


test("lexical death wording in a repair is advisory before the mandatory semantic judge", () => {
  const { story } = repairFixture();
  const replacement = { ...story.pages[6], pageNumber: 7,
    text: `The engine stopped; it had died. ${fourSentences("Repaired")}` };
  const inspection = inspectPageRepairOutput(
    { output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ pages: [replacement] }) }] }] },
    context, null, story, [7],
  );
  assert.equal(inspection.kind, "valid", JSON.stringify(inspection.validation));
  assert.ok(inspection.validation.advisories.some((note) => note.code === "page-7-lexical-death"));
  assert.equal(repairablePageNumbers(inspection.validation), null);
});
