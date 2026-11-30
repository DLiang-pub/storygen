import assert from "node:assert/strict";
import test from "node:test";
import { storyDesignFixture } from "./helpers/story-design-fixture.mjs";
import { ORIGINAL_WORLD_ID, normalizeStoryDesign, normalizeStorySetting } from "../app/story-design.js";
import { STORY_VILLAINS } from "../app/story-assets.js";
import {
  applyLockedOutlineToStory,
  buildProseProviderRequest,
  buildPageRepairProviderRequest,
  buildStoryContractClassifierRequest,
  inspectPageRepairOutput,
  inspectProseProviderOutput,
  inspectStoryContractProviderOutput,
  pageRepairSchema,
  parseStoryInput,
  proseSchema,
  repairablePageNumbers,
  STORY_INTENSITIES,
  storyContractClassifierSchema,
  storyContractHasBlockingFailure,
  stripPageLabelPrefix,
  validateStory,
} from "../app/api/generate-story/story-generator.js";

const planningImage = "data:image/jpeg;base64,AAAA";
const artReferenceImage = "data:image/webp;base64,BBBB";
const villainProfile = STORY_VILLAINS["sootcap-collector"];
const villainName = villainProfile.name;

function parsedContext(overrides = {}) {
  const parsed = parseStoryInput({
    imageDataUrl: planningImage,
    artReferenceDataUrl: artReferenceImage,
    scenario: "ocean",
    badGuy: null,
    interests: [],
    drawingHint: "Loop Car",
    ...overrides,
  });
  assert.equal(parsed.ok, true, JSON.stringify(parsed.response ? "input rejected" : ""));
  return parsed.context;
}

const seventyWords = (seed) => Array.from({ length: 4 }, (_, index) => (
  `${seed} sentence ${index + 1} carries Sam and Loop Car a little further along the glowing tide road.`
)).join(" ");

function makeStory({
  creationName = "Loop Car",
  badGuyName = "",
  intensity = "ADVENTURE",
} = {}) {
  const baseCast = ["Sam", creationName];
  return {
    title: "The Lantern Tide",
    creationName,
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
        ? `Sam rolled Loop Car onto the tide road of Tideglass Bay with the lantern shell aboard. ${seventyWords("Opening")}`
        : badGuyName && index >= 3 && index <= 7
          ? `${badGuyName} pressed closer along the tide road. ${seventyWords("Chase")}`
          : seventyWords(`Page ${index + 1}`),
      beat: index === 0 ? "setting out" : index === 8 ? "safe arrival" : "the road tightens",
      mood: index === 8 ? "cozy" : "tense",
      imageAlt: `Sam and ${creationName} on the glowing tide road, page ${index + 1}.`,
      illustrationPrompt: `Wide landscape of Tideglass Bay: Sam rides ${creationName} along a glowing tide road between lantern buoys, page scene ${index + 1}.`,
      charactersPresent: badGuyName && index >= 3 && index <= 7
        ? [...baseCast, badGuyName]
        : [...baseCast],
    })),
  };
}

function providerBody(value, id) {
  return {
    id,
    output: value === null ? [] : [{
      type: "message",
      content: [{ type: "output_text", text: JSON.stringify(value) }],
    }],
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

test("intensity is the single generation control and legacy reading levels map safely", () => {
  assert.deepEqual(STORY_INTENSITIES, ["MILD", "ADVENTURE", "THRILLING"]);
  assert.equal(parsedContext({}).intensity, "MILD");
  assert.equal(parsedContext({ readingLevel: "age-7-9" }).intensity, "ADVENTURE");
  assert.equal(parsedContext({ intensity: "THRILLING" }).intensity, "THRILLING");
  assert.equal(parsedContext({ intensity: "THRILLING" }).readingLevel, "age-6");
});

test("the creative brief frees the story shape and keeps only the three promises", () => {
  const context = parsedContext({ intensity: "THRILLING" });
  const prompt = buildProseProviderRequest(context, null).input[0].content[0].text;
  assert.match(prompt, /Choose the most promising of your three ideas/u);
  assert.match(prompt, /Sam and the creation are the heroes/u);
  assert.match(prompt, /The ending pays off what the beginning set up/u);
  assert.match(prompt, /page 9 lands physically safe/u);
  assert.match(prompt, /set moral to the empty string/u);
  // Safety is about actual events, not a ban on individual words.
  assert.match(prompt, /serious injury or death of a living figure/u);
  assert.match(prompt, /machine failure, ordinary figures of speech/u);
  assert.doesNotMatch(prompt, /never use die|Never write knife/u);
  // No fixed beat plan, home base is optional, and no locked metadata fields.
  assert.doesNotMatch(prompt, /page 1 begins in Sam's fixed Workroom Garage/u);
  assert.match(prompt, /Workroom Garage is always available as a cozy place/u);
  assert.doesNotMatch(prompt, /tickingResource|costOfFailure|chekhovElement|page7Insight/u);
});

test("the parent label is preserved and the drawing decides the creation", () => {
  const context = parsedContext({ drawingHint: "Red Wing Car" });
  const prompt = buildProseProviderRequest(context, null).input[0].content[0].text;
  assert.match(prompt, /"Red Wing Car" — preserve this exact spelling as creationName/u);
  assert.match(prompt, /Classify creationType as VEHICLE, CHARACTER, STRUCTURE, or OTHER from what is actually drawn/u);
});

test("an explicit world is honored while auto-world may invent a story-specific setting", () => {
  const explicit = buildProseProviderRequest(parsedContext({ scenario: "snow" }), null)
    .input[0].content[0].text;
  assert.match(explicit, /Set tonight's story in Snowbell Pass \(worldId "snow"\)/u);
  const auto = buildProseProviderRequest(parsedContext({ scenario: "auto-world" }), null)
    .input[0].content[0].text;
  assert.match(auto, /You may invent a fresh setting/u);
  assert.match(auto, /- city: Lantern City/u);
});

test("a selected villain locks name and look while its habits stay inspiration", () => {
  const context = parsedContext({ badGuy: "sootcap-collector" });
  const prompt = buildProseProviderRequest(context, null).input[0].content[0].text;
  assert.match(prompt, new RegExp(`Tonight's villain is ${villainName}`, "u"));
  assert.match(prompt, /Picture reference only, not a description to recite in the prose/u);
  assert.match(prompt, /no technical weak-point puzzle is required/u);
  const noVillain = buildProseProviderRequest(parsedContext({ badGuy: null }), null)
    .input[0].content[0].text;
  assert.match(noVillain, /No catalogue villain tonight/u);
});

test("the single-pass request reads the drawing and a correction repeats the findings", () => {
  const context = parsedContext({});
  const withImage = buildProseProviderRequest(
    { ...context, planningImageDataUrl: planningImage },
    null,
    { background: true },
  );
  assert.equal(withImage.background, true);
  assert.equal(withImage.input[0].content.length, 2);
  assert.equal(withImage.input[0].content[1].type, "input_image");
  assert.equal(withImage.text.format.name, "storygen_full_story");
  const withoutImage = buildProseProviderRequest({ ...context, planningImageDataUrl: "" }, null);
  assert.equal(withoutImage.input[0].content.length, 1);
  const corrected = buildProseProviderRequest(context, null, {
    previousValidation: { ok: false, totalWords: 0, errors: [{ code: "prose-flow", message: "Page 5 jumps." }] },
  }).input[0].content[0].text;
  assert.match(corrected, /Page 5 jumps\./u);
});

test("the story schema requires the model's own plan, metadata, and per-page delivery", () => {
  assert.ok(proseSchema.required.includes("synopsis"));
  assert.ok(proseSchema.required.includes("want"));
  assert.ok(proseSchema.required.includes("worldId"));
  const page = proseSchema.properties.pages.items;
  for (const field of ["beat", "mood", "imageAlt", "illustrationPrompt", "charactersPresent"]) {
    assert.ok(page.required.includes(field), field);
  }
  assert.equal(proseSchema.properties.pages.minItems, 9);
  assert.equal(page.properties.text.maxLength, 850);
});

test("a complete single-pass story validates at every intensity", () => {
  for (const intensity of STORY_INTENSITIES) {
    const validation = validateStory(makeStory({ intensity }), "Loop Car", {
      scenarioId: "ocean",
      scenario: "Tideglass Bay — a sheltered ocean bay",
      intensity,
    });
    assert.deepEqual(validation.errors, [], `${intensity}: ${JSON.stringify(validation.errors)}`);
    assert.ok(validation.totalWords > 500);
  }
});

test("a stated moral is rejected at every intensity", () => {
  const story = { ...makeStory({}), moral: "Sharing is caring." };
  const validation = validateStory(story, "Loop Car", { scenarioId: "ocean", intensity: "ADVENTURE" });
  assert.ok(validation.errors.some((error) => error.code === "moral-empty"));
});

test("Sam and the creation must anchor page one and stay present as heroes", () => {
  const noSam = makeStory({});
  noSam.pages[0].charactersPresent = ["Loop Car"];
  const validation = validateStory(noSam, "Loop Car", { scenarioId: "ocean", intensity: "ADVENTURE" });
  assert.ok(validation.errors.some((error) => error.code === "story-heroes-page-1"));

  const missingCreation = makeStory({});
  for (let index = 3; index < 9; index += 1) {
    missingCreation.pages[index].charactersPresent = ["Sam"];
  }
  const presence = validateStory(missingCreation, "Loop Car", { scenarioId: "ocean", intensity: "ADVENTURE" });
  assert.ok(presence.errors.some((error) => error.code === "story-heroes-presence"));
});

test("the story world must be committed, named exactly, and honor an explicit selection", () => {
  const wrongName = { ...makeStory({}), worldName: "Glimmer Bay" };
  assert.ok(validateStory(wrongName, "Loop Car", { scenarioId: "ocean", intensity: "ADVENTURE" })
    .errors.some((error) => error.code === "story-world-name"));
  const unknown = { ...makeStory({}), worldId: "moon-base", worldName: "Moon Base" };
  assert.ok(validateStory(unknown, "Loop Car", { scenarioId: "auto-world", intensity: "ADVENTURE" })
    .errors.some((error) => error.code === "story-world-id"));
  const mismatch = validateStory(makeStory({}), "Loop Car", { scenarioId: "snow", intensity: "ADVENTURE" });
  assert.ok(mismatch.errors.some((error) => error.code === "story-world-selection"));
});

test("the requested intensity is copied exactly", () => {
  const story = { ...makeStory({ intensity: "MILD" }) };
  const validation = validateStory(story, "Loop Car", { scenarioId: "ocean", intensity: "THRILLING" });
  assert.ok(validation.errors.some((error) => error.code === "story-intensity"));
});

test("lexical concerns are advisory while contextual safety remains the delivery gate", () => {
  const safe = makeStory({ intensity: "THRILLING" });
  safe.pages[4].text += " The battery will be dead by dawn, and the engine could die before the pass. Icicles hung like daggers overhead.";
  const safeValidation = validateStory(safe, "Loop Car", { scenarioId: "ocean", intensity: "THRILLING" });
  assert.deepEqual(safeValidation.errors, [], JSON.stringify(safeValidation.errors));

  const deadly = makeStory({ intensity: "THRILLING" });
  deadly.pages[4].text += " The dragon died on the rocks.";
  assert.ok(validateStory(deadly, "Loop Car", { scenarioId: "ocean", intensity: "THRILLING" })
    .advisories.some((error) => error.code === "page-5-lexical-death"));

  const armed = makeStory({ intensity: "THRILLING" });
  armed.pages[4].text += " The villain grabbed a knife from the workbench.";
  assert.ok(validateStory(armed, "Loop Car", { scenarioId: "ocean", intensity: "THRILLING" })
    .advisories.some((error) => error.code === "page-5-lexical-weapon"));

  const unsafeSynopsis = { ...makeStory({ intensity: "THRILLING" }) };
  unsafeSynopsis.synopsis += " The gull almost died in the storm.";
  assert.ok(validateStory(unsafeSynopsis, "Loop Car", { scenarioId: "ocean", intensity: "THRILLING" })
    .advisories.some((error) => error.code.startsWith("story-synopsis-lexical-")));
});

test("word bands keep pages inside the shorter bedtime budget", () => {
  const thin = makeStory({ intensity: "ADVENTURE" });
  thin.pages[4].text = "Sam and Loop Car rolled quietly on and on across the long bright tide road together tonight while the lanterns glowed softly.";
  assert.ok(validateStory(thin, "Loop Car", { scenarioId: "ocean", intensity: "ADVENTURE" })
    .errors.some((error) => error.code === "page-5-completeness"));

  const bloated = makeStory({ intensity: "ADVENTURE" });
  for (const page of bloated.pages) {
    page.text = `${seventyWords("Long")} ${seventyWords("Longer")}`.slice(0, 840);
  }
  assert.ok(validateStory(bloated, "Loop Car", { scenarioId: "ocean", intensity: "ADVENTURE" })
    .errors.some((error) => (
      error.code === "story-word-count-high" || error.code.endsWith("-word-limit")
    )));
});

test("the exact parent label anchors the saved creation name", () => {
  const renamed = { ...makeStory({}), creationName: "Loop Kart" };
  assert.ok(validateStory(renamed, "Loop Car", { scenarioId: "ocean", intensity: "ADVENTURE" })
    .errors.some((error) => error.code === "label-creation-name"));
});

test("a phone's punctuation in the creation label does not buy a whole-story rewrite", () => {
  const label = "Sam’s sports car.";
  const story = makeStory({ creationName: label });
  story.pages = story.pages.map((page) => ({ ...page, text: page.text.replaceAll("Loop Car", "Sam's sports car") }));
  const recipe = { scenarioId: "ocean", intensity: "ADVENTURE" };
  assert.equal(validateStory(story, label, recipe).errors.some((error) => error.code.startsWith("label")), false);
  const renamed = { ...story, creationName: "Other Car" };
  assert.ok(validateStory(renamed, label, recipe).errors.some((error) => error.code === "label-creation-name"));
  const absent = { ...story, pages: story.pages.map((page) => ({ ...page, text: page.text.replaceAll("Sam's sports car", "Sam's sports carpet") })) };
  assert.ok(validateStory(absent, label, recipe).advisories.some((note) => note.code === "label-story-text"));
});

test("natural references to the creation do not buy a complete prose rewrite", () => {
  const label = "Sam’s sports car.";
  const story = makeStory({ creationName: label });
  story.pages = story.pages.map((page) => ({ ...page, text: page.text.replaceAll("Loop Car", "his sports car") }));
  const validation = validateStory(story, label, { scenarioId: "ocean", intensity: "ADVENTURE" });
  assert.equal(validation.errors.some(error => error.code.startsWith("label")), false);
  assert.ok(validation.advisories.some(note => note.code === "label-story-text"));
});

test("an ocean story can say beach and shore without forcing a paid rewrite for catalogue words", () => {
  const story = makeStory({});
  story.pages = story.pages.map((page) => ({ ...page, text: page.text.replaceAll("Tideglass Bay", "the beach").replaceAll("tide road", "shore") }));
  const recipe = { scenarioId: "ocean", intensity: "ADVENTURE" };
  assert.equal(validateStory(story, "Loop Car", recipe).errors.some((error) => error.code === "recipe-scenario-story"), false);
  const wrongPlace = { ...story, pages: story.pages.map((page) => ({ ...page, text: "Sam drove Loop Car through a dry desert. Sand covered the dunes." })) };
  assert.equal(validateStory(wrongPlace, "Loop Car", recipe).errors.some((error) => error.code === "recipe-scenario-story"), true);
});

test("a selected villain must actually appear and a no-villain story stays villain-free", () => {
  const context = parsedContext({ badGuy: "sootcap-collector", intensity: "ADVENTURE" });
  const absent = validateStory(makeStory({}), "Loop Car", {
    scenarioId: "ocean",
    badGuy: context.badGuy,
    intensity: "ADVENTURE",
  });
  assert.ok(absent.errors.some((error) => error.code === "recipe-villain-story"));

  const present = validateStory(makeStory({ badGuyName: villainName }), "Loop Car", {
    scenarioId: "ocean",
    badGuy: context.badGuy,
    intensity: "ADVENTURE",
  });
  assert.deepEqual(present.errors, [], JSON.stringify(present.errors));

  const stray = makeStory({});
  stray.pages[4].text += ` Then ${villainName} loomed out of the fog.`;
  assert.ok(validateStory(stray, "Loop Car", { scenarioId: "ocean", badGuy: null, intensity: "ADVENTURE" })
    .errors.some((error) => error.code === "recipe-no-villain"));
});

test("strips numeric and word-form page labels while preserving evocative titles", () => {
  assert.equal(stripPageLabelPrefix("Page 4: The Storm"), "The Storm");
  assert.equal(stripPageLabelPrefix("Chapter Two — Over the Bay"), "Over the Bay");
  assert.equal(stripPageLabelPrefix("The Lantern Tide"), "The Lantern Tide");
});

test("inspectProseProviderOutput validates and finalizes a single-pass story", () => {
  const context = parsedContext({ readingLevel: "age-7-9" });
  const inspection = inspectProseProviderOutput(
    providerBody(makeStory({ intensity: "ADVENTURE" }), "resp_story_pass"),
    { ...context, drawingHint: "Loop Car" },
    null,
  );
  assert.equal(inspection.kind, "valid", JSON.stringify(inspection.validation?.errors));
  // Finalization backfills the legacy lock fields downstream art still reads.
  assert.equal(inspection.story.costOfFailure, "");
  assert.equal(inspection.story.tickingResource.name, "");
  assert.equal(inspection.story.moral, "");
  assert.equal(inspection.story.pages[0].beat, "setting out");
});

test("applyLockedOutlineToStory without an outline is a safe finalization", () => {
  const story = makeStory({});
  story.pages[0].title = "Page 1: Setting Out";
  const finalized = applyLockedOutlineToStory(story, null);
  assert.equal(finalized.pages[0].title, "Setting Out");
  assert.equal(finalized.safeEndingHook, "");
  assert.equal(finalized.villainMethod, "");
  assert.deepEqual(finalized.physicalFeatures, story.creationDescriptors);
});

test("the combined judge sees the pages and returns the explicit listening verdict and retelling schema", () => {
  const context = parsedContext({ badGuy: "sootcap-collector", intensity: "THRILLING" });
  const request = buildStoryContractClassifierRequest(context, null, makeStory({ badGuyName: villainName, intensity: "THRILLING" }));
  const promptText = request.input[0].content[0].text;
  assert.match(promptText, /Judge this finished nine-page bedtime story/u);
  assert.match(promptText, /Tide Mark 5/u);
  assert.match(promptText, new RegExp(villainName, "u"));
  assert.match(promptText, /A villain may obstruct routes or damage unoccupied machines or structures/u);
  assert.deepEqual(
    storyContractClassifierSchema.required,
    ["childRetelling", "listeningEase", "safePeril", "pagesFlow", "endingEarned", "samDrives", "creationMatters", "engaging", "notes"],
  );
});

test("a logically consistent but hard-to-retell story fails the listening gate", () => {
  const context = parsedContext({});
  const verdict = { ...judgeVerdict(), childRetelling: { goal: "Sam wants to go home.", problem: "A gate blocks him.", solution: "Sam balances weights to turn a wheel that releases a rope." }, listeningEase: "too-complex", notes: "Page 5 requires three mechanical steps. Replace them with one ordinary action." };
  const inspected = inspectStoryContractProviderOutput(providerBody(verdict, "resp_listening"), context);
  assert.equal(inspected.kind, "invalid");
  assert.equal(storyContractHasBlockingFailure(inspected.validation), true);
  assert.deepEqual(inspected.validation.errors.map((error) => error.code), ["prose-listening-ease"]);
  assert.match(inspected.validation.errors[0].message, /do not explain them at greater length/);
  assert.equal(inspectStoryContractProviderOutput(providerBody({ ...verdict, listeningEase: "easy", childRetelling: { ...verdict.childRetelling, solution: "Sam goes around the gate." }, notes: "" }), context).kind, "valid");
  assert.equal(inspectStoryContractProviderOutput(providerBody({ ...verdict, childRetelling: { goal: "Sam wants to go home." } }), context).kind, "incomplete");
  assert.equal(inspectStoryContractProviderOutput(providerBody(judgeVerdict()), context).kind, "valid", "accepted legacy judges retain their original schema");
});

test("judge verdicts block unsafe, incoherent, flat or passive stories", () => {
  const context = parsedContext({});
  const clean = inspectStoryContractProviderOutput(providerBody(judgeVerdict(), "resp_judge"), context);
  assert.equal(clean.kind, "valid");

  const unsafe = inspectStoryContractProviderOutput(
    providerBody(judgeVerdict({ safePeril: "violated", notes: "Page 6 shows a real injury." }), "resp_judge"),
    context,
  );
  assert.equal(unsafe.kind, "invalid");
  assert.ok(unsafe.validation.errors.some((error) => (
    error.code === "prose-safety" && error.message.includes("Page 6 shows a real injury.")
  )));
  assert.equal(storyContractHasBlockingFailure(unsafe.validation), true);

  const flat = inspectStoryContractProviderOutput(
    providerBody(judgeVerdict({ engaging: "flat", samDrives: "violated" }), "resp_judge"),
    context,
  );
  assert.equal(flat.kind, "invalid");
  assert.equal(storyContractHasBlockingFailure(flat.validation), true);

  const incomplete = inspectStoryContractProviderOutput(
    providerBody({ safePeril: "honored" }, "resp_judge"),
    context,
  );
  assert.equal(incomplete.kind, "incomplete");
});

test("only failures that name a single page are repairable", () => {
  assert.deepEqual(repairablePageNumbers({
    errors: [{ code: "page-5-child-safety-death" }, { code: "page-5-word-limit" }],
  }), [5]);
  assert.equal(repairablePageNumbers({
    errors: [{ code: "page-5-child-safety-death" }, { code: "prose-flow" }],
  }), null);
  assert.equal(repairablePageNumbers({
    errors: [{ code: "story-word-count-high" }],
  }), null);
});

test("the repair schema demands complete replacement pages including beat and mood", () => {
  const schema = pageRepairSchema(1);
  const page = schema.properties.pages.items;
  for (const field of ["beat", "mood", "imageAlt", "illustrationPrompt", "charactersPresent"]) {
    assert.ok(page.required.includes(field), field);
  }
});

test("a valid repair merges into the base story; the other pages stay identical", () => {
  const context = parsedContext({ readingLevel: "age-7-9" });
  const baseStory = makeStory({ intensity: "ADVENTURE" });
  const repairedPage = {
    pageNumber: 5,
    title: "The Held Breath",
    text: `Sam held Loop Car steady on the tide road. ${seventyWords("Repaired")}`,
    beat: "the worst moment",
    mood: "hushed",
    imageAlt: "Sam and Loop Car pause between lantern buoys.",
    illustrationPrompt: "Wide landscape of Tideglass Bay at dusk: Sam steadies Loop Car between lantern buoys on the glowing tide road.",
    charactersPresent: ["Sam", "Loop Car"],
  };
  const inspection = inspectPageRepairOutput(
    providerBody({ pages: [repairedPage] }, "resp_repair"),
    { ...context, drawingHint: "Loop Car" },
    null,
    baseStory,
    [5],
  );
  assert.equal(inspection.kind, "valid", JSON.stringify(inspection.validation?.errors));
  assert.equal(inspection.story.pages[4].title, "The Held Breath");
  assert.equal(inspection.story.pages[3].text, baseStory.pages[3].text);
});

test("allows an explicitly harmless fizzle", () => {
  const context = parsedContext({ intensity: "THRILLING" });
  const harmless = makeStory({ intensity: "THRILLING" });
  harmless.pages[5].text += " The spark fizzled out against the wet stone, and nobody was hurt.";
  const inspection = inspectProseProviderOutput(
    providerBody(harmless, "resp_fizzle"),
    { ...context, drawingHint: "Loop Car" },
    null,
  );
  assert.equal(inspection.kind, "valid", JSON.stringify(inspection.validation?.errors));
});

test("treats selected interests as optional guidance rather than a validation requirement", () => {
  const context = parsedContext({ interests: ["dinosaurs"] });
  const validation = validateStory(makeStory({}), "Loop Car", {
    scenarioId: "ocean",
    selectedInterests: context.selectedInterests,
    intensity: "ADVENTURE",
  });
  assert.deepEqual(validation.errors, []);
});

test("a request written before extras were removed still starts a story", () => {
  const parsed = parseStoryInput({
    imageDataUrl: planningImage,
    artReferenceDataUrl: artReferenceImage,
    scenario: "ocean",
    badGuy: null,
    interests: [],
    extras: ["rainbow"],
    readingLevel: "age-6",
  });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.context.intensity, "MILD");
});

test("the same authored scene survives validation, freezing metadata, repair and signing", async () => {
  const { createArtToken, readArtToken } = await import('../app/api/generation-token.js');
  const base = makeStory({ intensity: 'MILD' });
  for (const [index, page] of base.pages.entries()) {
    page.scene = { locationKind: 'landmark', location: 'The rooftop postal fountain', timeOfDay: 'day', lighting: 'Warm afternoon sunlight', framing: index % 2 ? 'close' : 'wide', action: 'Sam studies a clue beside the intact Loop Car.', vehicleState: 'unchanged', vehicleChange: '', tension: index === 8 ? 'calm' : 'curious' };
    page.narrationDirection = 'Pause gently before the discovery.';
  }
  base.narrationGuide = 'Keep one warm narrator and give Loop Car a quiet smile.';
  base.adventureFingerprint = { storyType: 'mystery', centralProblem: 'moving streets', setPiece: 'postal fountain', resolution: 'follow the tyre pattern', emotionalArc: 'curiosity to delight', featurePayoff: 'two red wheels', villainRole: 'none' };
  const context = parsedContext({ intensity: 'MILD' });
  assert.equal(validateStory(base, '', context).ok, true);
  const finalized = applyLockedOutlineToStory(base, null);
  assert.equal(finalized.scenePlanVersion, 1);
  assert.equal(finalized.vehicleStatesRequired, false);
  const token = await createArtToken({ story: finalized, drawingDataUrl: 'data:image/jpeg;base64,AAAA', scenario: 'ocean', badGuy: null }, 'scene-contract-test');
  const signed = await readArtToken(token, 'scene-contract-test');
  assert.deepEqual(signed.pages[4].scene, base.pages[4].scene);
  assert.equal(signed.vehicleStateTimeline.damageFirstVisiblePage, null);
  assert.equal(signed.narrationGuide, base.narrationGuide);
  assert.equal(signed.pages[4].narrationDirection, base.pages[4].narrationDirection);
  const repair = { ...base.pages[4], pageNumber: 5, scene: { ...base.pages[4].scene, framing: 'overhead' } };
  const inspected = inspectPageRepairOutput(providerBody({ pages: [repair] }), context, null, base, [5]);
  assert.equal(inspected.kind, 'valid');
  assert.equal(inspected.story.pages[4].scene.framing, 'overhead');
  const invalid = structuredClone(base);
  invalid.pages[4].scene.vehicleState = 'damaged';
  assert.ok(validateStory(invalid, '', context).errors.some(({code}) => code === 'page-5-scene'));
});

test("villain outcomes no longer prescribe page seven/eight or a locked mechanism", () => {
  const context = parsedContext({ badGuy: Object.keys(STORY_VILLAINS)[0], villainResolution: 'outwitted' });
  const prompt = buildProseProviderRequest(context, null).input[0].content[0].text;
  assert.doesNotMatch(prompt, /page[- ]7 insight|On page 8|locked weakness|locked method/iu);
  assert.match(prompt, /A chase, race, comic mishap/);
  assert.match(prompt, /creation need not be damaged, repaired or upgraded/);
  assert.ok(proseSchema.properties.pages.items.required.includes('scene'));
  assert.ok(proseSchema.required.includes('adventureFingerprint'));
});

test("both story modes separate spoken plot from wardrobe and routine object handling", () => {
  for (const storyMode of ["creation", "sam-adventure"]) {
    const context = storyMode === "creation" ? parsedContext() : parseStoryInput({ storyMode, scenario: "ocean" }).context;
    const request = buildProseProviderRequest(context, null);
    const prompt = request.input[0].content[0].text;
    assert.match(prompt, /one operation, not three developments/);
    assert.match(prompt, /Use that room for eventful action, anticipation, personality/);
    assert.match(prompt, /Never use red shoes or another appearance detail/);
    assert.doesNotMatch(prompt, /yellow sneakers|orange-and-cream striped T-shirt/);
    const schema = request.text.format.schema;
    assert.equal(schema.properties.pages.minItems, 9);
    assert.equal(schema.properties.pages.maxItems, 9);
    assert.match(schema.properties.pages.items.properties.text.description, /spoken story/);
    assert.match(schema.properties.pages.items.properties.beat.description, /meaningfully changes/);
    const judge = buildStoryContractClassifierRequest(context, null, makeStory()).input[0].content[0].text;
    assert.match(judge, /adjacent pages mainly subdivide one routine operation/);
    assert.match(judge, /Do not demand a new obstacle on every page/);
    const repair = buildPageRepairProviderRequest(context, null, makeStory(), [5], { errors: [] }).input[0].content[0].text;
    assert.match(repair, /Summarize routine object handling/);
  }
});

test("twenty compact plot memories survive parsing and inform the existing judge", () => {
  const entry = { id: 'story-old', creationName: 'Loop Car', creationType: 'VEHICLE', worldId: 'ocean', villainId: null, summary: 'Sam found a missing sign.', adventureFingerprint: { storyType: 'mystery', centralProblem: 'lost signs', setPiece: 'roof route', resolution: 'wheel tracks', emotionalArc: 'wonder to relief', featurePayoff: 'red wheels', villainRole: 'none' } };
  const context = parsedContext({ recentAdventures: Array.from({length:20}, (_, i) => ({ ...entry, id: `story-${i}` })) });
  assert.equal(context.recentAdventures.length, 20);
  assert.deepEqual(context.recentAdventures[19].adventureFingerprint, entry.adventureFingerprint);
  const judge = buildStoryContractClassifierRequest(context, null, makeStory()).input[0].content[0].text;
  assert.match(judge, /recentPlots/);
  assert.match(judge, /exactly two chunky red wheels/);
  assert.match(judge, /wheel tracks/);
});


test("generated fingerprint overflow is bounded without rewriting any story text", () => {
  const context = parsedContext({ intensity: "THRILLING" });
  const story = makeStory({ intensity: "THRILLING" });
  const texts = story.pages.map((page) => page.text);
  story.adventureFingerprint = {
    storyType: "  An ordinary adventure  ", centralProblem: "problem ".repeat(70),
    setPiece: "set piece", resolution: "resolution", emotionalArc: "warm ending",
    featurePayoff: "feature payoff ".repeat(70), villainRole: 23, ignored: "extra field",
  };
  story.narrationGuide = "Speak warmly. ".repeat(80);
  story.pages[4].narrationDirection = "Leave a small pause. ".repeat(25);
  const inspection = inspectProseProviderOutput(providerBody(story, "resp_metadata"), context, null);
  assert.equal(inspection.kind, "valid", JSON.stringify(inspection.validation));
  assert.deepEqual(inspection.story.pages.map((page) => page.text), texts);
  const fingerprint = inspection.story.adventureFingerprint;
  assert.equal(fingerprint.storyType, "An ordinary adventure");
  assert.equal(fingerprint.villainRole, "");
  assert.equal(Object.hasOwn(fingerprint, "ignored"), false);
  assert.ok(Object.values(fingerprint).every((field) => typeof field === "string" && field.length <= 160));
  assert.ok(inspection.story.narrationGuide.length <= 600);
  assert.ok(inspection.story.pages[4].narrationDirection.length <= 220);
});

test("unusable optional generated metadata is omitted or emptied instead of blocking a book", () => {
  const context = parsedContext({ intensity: "ADVENTURE" });
  for (const fingerprint of [null, [], "not an object", {}, { centralProblem: [] }]) {
    const story = makeStory({});
    story.adventureFingerprint = fingerprint;
    story.narrationGuide = 99;
    story.pages[2].narrationDirection = { invalid: true };
    const inspection = inspectProseProviderOutput(providerBody(story, "resp_metadata_bad"), context, null);
    assert.equal(inspection.kind, "valid", JSON.stringify(inspection.validation));
    assert.equal(Object.hasOwn(inspection.story, "adventureFingerprint"), false);
    assert.equal(inspection.story.narrationGuide, "");
    assert.equal(inspection.story.pages[2].narrationDirection, "");
  }
});

test("harmless lexical false positives do not force a paid prose repair", () => {
  const phrases = [
    "His tummy felt tight.", "The engine stopped; it had died.", "The wind had died down.",
    "The sound had died away.", "Sam lined up the two axes on the map.",
    "Nobody had any injuries.", "The sky exploded into color.",
  ];
  for (const intensity of STORY_INTENSITIES) {
    const context = parsedContext({ intensity });
    for (const phrase of phrases) {
      const story = makeStory({ intensity });
      story.pages[4].text += ` ${phrase}`;
      const inspection = inspectProseProviderOutput(providerBody(story, "resp_context"), context, null);
      assert.equal(inspection.kind, "valid", `${intensity}: ${phrase}: ${JSON.stringify(inspection.validation)}`);
      assert.ok(!inspection.validation.advisories.some((item) => item.code.includes("babyish")));
    }
  }
  const unsafe = inspectStoryContractProviderOutput(
    providerBody(judgeVerdict({ safePeril: "violated", notes: "Page 5 depicts serious harm to Sam." }), "resp_safety"),
    parsedContext({ intensity: "THRILLING" }),
  );
  assert.equal(unsafe.kind, "invalid");
  assert.equal(storyContractHasBlockingFailure(unsafe.validation), true);
});

test("all intensities keep their length while using simple prose, including repair prompts", () => {
  const targets = { MILD: "50–75", ADVENTURE: "65–90", THRILLING: "75–100" };
  for (const intensity of STORY_INTENSITIES) {
    const context = parsedContext({ intensity });
    assert.equal(context.readingLevel, "age-6");
    const prompt = buildProseProviderRequest(context, null).input[0].content[0].text;
    assert.ok(prompt.includes(`Average ${targets[intensity]} words`));
    assert.ok(prompt.includes(`Set intensity to "${intensity}" exactly`), "the creation writer must receive the exact selected metadata value");
    assert.match(prompt, /one plainly named main goal and a clear causal chain/u);
    assert.match(prompt, /words and cause-and-effect stay clear/u);
    assert.doesNotMatch(prompt, /subordinate clauses|layered motive|two-step problem/u);
    const repair = buildPageRepairProviderRequest(context, null, makeStory({ intensity }), [5], { errors: [] })
      .input[0].content[0].text;
    assert.match(repair, /direct cause and effect for a six-year-old at every intensity/u);
    assert.doesNotMatch(repair, /never use die|Never write knife/u);
    const judge = buildStoryContractClassifierRequest(context, null, makeStory({ intensity }))
      .input[0].content[0].text;
    assert.match(judge, /Judge meaning and context, never isolated words/u);
    assert.doesNotMatch(judge, /every escape stays open|no living figure is hurt/u);
  }
});


test("Minecraft encounters keep their behavior even when a generic trade ending was selected", () => {
  for (const badGuy of ["minecraft-zombie", "minecraft-ender-dragon", "minecraft-creeper"]) {
    const context = parsedContext({ badGuy, villainResolution: "traded-off", intensity: "THRILLING" });
    const request = buildProseProviderRequest(context, null);
    const prompt = request.input[0].content.find((part) => part.type === "input_text").text;
    assert.match(prompt, /Sam earns a safe escape or outwits the mob/);
    assert.match(prompt, /Keep these familiar Minecraft behaviors/);
    assert.doesNotMatch(prompt, /responds to Sam's offer|clever trade possible/);
  }
});


test("the listener check cannot borrow the writer's hidden synopsis or goal", () => {
  const story = makeStory();
  story.want = "HIDDEN_GOAL_NOT_SPOKEN";
  story.synopsis = "HIDDEN_EXPLANATION_NOT_SPOKEN";
  const prompt = buildStoryContractClassifierRequest(parsedContext({}), null, story).input[0].content[0].text;
  assert.doesNotMatch(prompt, /HIDDEN_GOAL_NOT_SPOKEN|HIDDEN_EXPLANATION_NOT_SPOKEN/);
  assert.match(prompt, /spoken pages alone/);
  assert.match(prompt, /removing a dependency or simplifying the action/);
});

test("both story modes bound novelty context and avoid technical catalogue weaknesses", () => {
  const entry = { id: "story-old", creationName: "Loop Car", creationType: "VEHICLE", worldId: "ocean", villainId: null, summary: "Sam found a missing sign." };
  for (const storyMode of ["creation", "sam-adventure"]) {
    const context = parsedContext({ storyMode, ...(storyMode === "sam-adventure" ? { imageDataUrl: undefined, artReferenceDataUrl: undefined, drawingHint: undefined } : {}), badGuy: "frostbell-giant", recentAdventures: Array.from({ length: 20 }, (_, index) => ({ ...entry, id: `past-${index}` })) });
    const prompt = buildProseProviderRequest(context, null).input[0].content[0].text;
    assert.match(prompt, /past-2/);
    assert.match(prompt, /past-19/);
    assert.ok(!prompt.includes(STORY_VILLAINS["frostbell-giant"].weakness));
    assert.match(prompt, /one problem in the listener's attention at a time/);
    assert.match(prompt, /three to five meaningful developments/);
    assert.match(prompt, /precise limb counts/);
  }
});

test("story design is bounded, canonical and rejects duplicate or malformed concepts and cast", () => {
  const source = storyDesignFixture();
  assert.deepEqual(normalizeStoryDesign(source), source);
  assert.deepEqual(normalizeStorySetting(source.setting), source.setting);
  const variants = [
    { ...source, ideas: source.ideas.slice(0, 2) },
    { ...source, chosenIdea: 3 },
    { ...source, developments: [source.developments[0], source.developments[0], source.developments[2]] },
    { ...source, ideas: [source.ideas[0], source.ideas[0], source.ideas[2]] },
    { ...source, cast: [source.cast[0], { ...source.cast[0], name: "miri" }] },
    { ...source, cast: [{ ...source.cast[0], appearance: "x".repeat(321) }] },
    { ...source, setting: { ...source.setting, locations: [] } },
    { ...source, setting: { ...source.setting, imageUrl: "https://example.test/private" } },
  ];
  for (const value of variants) assert.equal(normalizeStoryDesign(value), null);
});

test("new story designs allow original settings and a declared opening cast while legacy worlds remain strict", () => {
  const story = { ...makeStory(), storyDesign: storyDesignFixture(), worldId: ORIGINAL_WORLD_ID, worldName: "Pebble Pocket Beach" };
  story.pages[0].charactersPresent.push("Miri");
  const recipe = { scenarioId: "auto-world", intensity: "ADVENTURE" };
  assert.deepEqual(validateStory(story, "Loop Car", recipe).errors, []);
  assert.ok(validateStory({ ...story, storyDesign: undefined }, "Loop Car", recipe).errors.some(({ code }) => code === "story-world-id"));
  assert.ok(validateStory({ ...story, worldName: "Another place" }, "Loop Car", recipe).errors.some(({ code }) => code === "story-world-name"));
  assert.ok(validateStory(story, "Loop Car", { ...recipe, scenarioId: "snow" }).errors.some(({ code }) => code === "story-world-selection"));
  const background = structuredClone(story); background.pages[0].charactersPresent.push("paraders");
  assert.deepEqual(validateStory(background, "Loop Car", recipe).errors, []);
  for (const reserved of ["Sam", "Loop Car", villainName]) {
    const duplicate = structuredClone(story); duplicate.storyDesign.cast[0].name = reserved;
    assert.ok(validateStory(duplicate, "Loop Car", { ...recipe, villainProfile }).errors.some(({ code }) => code === "story-design-cast"));
  }
  const familiar = structuredClone(story); familiar.worldId = "ocean"; familiar.worldName = "Tideglass Bay";
  familiar.storyDesign.setting.kind = "familiar"; familiar.storyDesign.setting.name = familiar.worldName;
  assert.deepEqual(validateStory(familiar, "Loop Car", { ...recipe, scenarioId: "ocean" }).errors, []);
});

test("an original return preserves its saved place while twenty original plot memories remain usable", () => {
  const design = storyDesignFixture();
  const returnAdventure = { id: "old-original", title: "Pebble Surprise", worldId: ORIGINAL_WORLD_ID, summary: "Sam invented a funny game.", setting: design.setting };
  const context = parsedContext({ intensity: "ADVENTURE", scenario: "auto-world", returnAdventure, recentAdventures: Array.from({ length: 20 }, (_, index) => ({ id: `original-${index}`, worldId: ORIGINAL_WORLD_ID, worldName: design.setting.name, setting: design.setting, summary: "Sam invented a funny game.", creationType: "VEHICLE", creationName: "Loop Car" })) });
  assert.equal(context.scenarioId, ORIGINAL_WORLD_ID);
  assert.equal(context.recentAdventures.length, 20);
  const prompt = buildProseProviderRequest(context, null).input[0].content[0].text;
  assert.match(prompt, /original-19/); assert.ok(prompt.includes(JSON.stringify(design.setting)));
  const story = { ...makeStory(), storyDesign: design, worldId: ORIGINAL_WORLD_ID, worldName: design.setting.name };
  assert.deepEqual(validateStory(story, "Loop Car", context).errors, []);
  const moved = structuredClone(story); moved.storyDesign.setting.description += " An unexplained new mountain stands here.";
  assert.ok(validateStory(moved, "Loop Car", context).errors.some(({ code }) => code === "story-return-setting"));
});

test("story-first pages can vary in length without shrinking the whole story", () => {
  const story = { ...makeStory(), storyDesign: storyDesignFixture(), worldId: ORIGINAL_WORLD_ID, worldName: "Pebble Pocket Beach" };
  story.pages[0].text = "Sam held the wheel and looked ahead. A small shadow raced beside him. It stopped when he stopped. He leaned out to look. A bird blinked up at him, then ran toward the water.";
  const recipe = { scenarioId: "auto-world", intensity: "ADVENTURE" };
  assert.deepEqual(validateStory(story, "Loop Car", recipe).errors, []);
  const missingGoal = inspectStoryContractProviderOutput(providerBody(judgeVerdict({ samDrives: "violated" })), parsedContext());
  assert.equal(storyContractHasBlockingFailure(missingGoal.validation), true);
});

test("streamed original openings preserve their story design and declared cast in partial books", async () => {
  const { buildPartialStory, inspectDeterministicEarlyPage } = await import("../app/api/generate-story-status/prose-stream.js");
  const story = { ...makeStory(), storyDesign: storyDesignFixture(), worldId: ORIGINAL_WORLD_ID, worldName: "Pebble Pocket Beach" };
  story.pages[0].charactersPresent.push("Miri");
  const { pages, ...header } = story;
  const context = parsedContext({ scenario: "auto-world", intensity: "ADVENTURE" });
  const result = inspectDeterministicEarlyPage({ header, pages, pageNumber: 1, outline: null, context });
  assert.equal(result.kind, "valid");
  const partial = buildPartialStory({ storyMode: "creation", storyTitle: story.title, storyHeader: result.header, frozenPages: [result.page] });
  assert.deepEqual(partial.storyDesign, story.storyDesign);
  assert.equal(partial.worldId, ORIGINAL_WORLD_ID);
  assert.deepEqual(partial.pages[0].charactersPresent, ["Sam", "Loop Car", "Miri"]);
  const invalidHeader = { ...header, storyDesign: { ...header.storyDesign, chosenIdea: 4 } };
  assert.equal(inspectDeterministicEarlyPage({ header: invalidHeader, pages, pageNumber: 1, outline: null, context }).kind, "invalid");
});

test("the editor distinguishes a valid earlier illustration moment from a stale persistent state", () => {
  const story = makeStory();
  story.pages[8].text = "Sam and Miri sat beneath the glowing crystals with the lantern shaded. They laughed at a crooked star. Then Miri opened the lantern shade. The crystal stars faded as they left along the safe upper path.";
  story.pages[8].scene = { locationKind: "interior", location: "The crystal room", timeOfDay: "night", lighting: "Crystal glow with the lantern shaded", framing: "medium", action: "Sam and Miri sit together looking at the glowing crystals before opening the lantern.", vehicleState: "unchanged", vehicleChange: "", tension: "calm" };
  const prompt = buildStoryContractClassifierRequest(parsedContext(), null, story).input[0].content[0].text;
  assert.ok(prompt.includes(story.pages[8].text));
  assert.ok(prompt.includes(story.pages[8].scene.action));
  assert.match(prompt, /any one visible moment actually established on that page: its beginning, middle or end/);
  assert.match(prompt, /need not depict the page's final instant/);
  assert.match(prompt, /Still reject a scene that contradicts every moment established on its page/);
  assert.match(prompt, /persistent state already changed on an earlier page without an explained change back/);
  assert.match(prompt, /must never supply an explanation missing from the spoken pages/);
});

test("THRILLING requires consequential action while the editor preserves MILD wonder", () => {
  for (const storyMode of ["creation", "sam-adventure"]) {
    const context = parsedContext({ storyMode, intensity: "THRILLING", badGuy: "minecraft-ender-dragon", ...(storyMode === "sam-adventure" ? { imageDataUrl: undefined, artReferenceDataUrl: undefined, drawingHint: undefined } : {}) });
    const writer = buildProseProviderRequest(context, null).input[0].content[0].text;
    assert.match(writer, /At THRILLING intensity, active pressure changes Sam's available choices/);
    assert.match(writer, /villain is selected, its behavior must affect the unfolding plot/);
    assert.match(writer, /no required chase or fight/);
    const editor = buildStoryContractClassifierRequest(context, null, makeStory({ intensity: "THRILLING" })).input[0].content[0].text;
    assert.match(editor, /THRILLING needs active pressure/);
    assert.match(editor, /select a better view, mark engaging "flat"/);
    assert.match(editor, /selected villain's behavior must affect the unfolding plot/);
    assert.match(editor, /Do not require a chase, fight, greater harm, a fixed page sequence or constant action/);
  }
  const mild = buildStoryContractClassifierRequest(parsedContext({ intensity: "MILD" }), null, makeStory({ intensity: "MILD" })).input[0].content[0].text;
  assert.match(mild, /Quiet observation, discovery and wonder can sustain a MILD story/);
  assert.doesNotMatch(mild, /THRILLING needs active pressure/);
});

test("story-first crowd openings preserve bounded literal cast and require the main heroes", async () => {
  const { inspectDeterministicEarlyPage } = await import("../app/api/generate-story-status/prose-stream.js");
  for (const storyMode of ["creation", "sam-adventure"]) {
    const story = { ...makeStory(), storyDesign: storyDesignFixture(), worldId: ORIGINAL_WORLD_ID, worldName: "Pebble Pocket Beach" };
    if (storyMode === "sam-adventure") {
      Object.assign(story, { storyMode, creationType: "NONE", creationName: "", drawingSummary: "", creationDescriptors: [], physicalFeatures: [] });
      for (const page of story.pages) page.charactersPresent = ["Sam"];
    }
    story.pages[0].charactersPresent.push("paraders", "birds");
    const context = parsedContext({ storyMode, scenario: "auto-world", intensity: "ADVENTURE", ...(storyMode === "sam-adventure" ? { imageDataUrl: undefined, artReferenceDataUrl: undefined, drawingHint: undefined } : {}) });
    const errors = (value) => validateStory(value, storyMode === "creation" ? "Loop Car" : "", context).errors;
    assert.deepEqual(errors(story), []);
    const { pages, ...header } = story;
    assert.equal(inspectDeterministicEarlyPage({ header, pages, pageNumber: 1, outline: null, context }).kind, "valid");
    for (const hero of storyMode === "creation" ? ["Sam", "Loop Car"] : ["Sam"]) {
      const missing = structuredClone(story);
      missing.pages[0].charactersPresent = missing.pages[0].charactersPresent.filter((name) => name !== hero);
      assert.ok(errors(missing).some(({ code }) => code === "story-heroes-page-1"));
      assert.equal(inspectDeterministicEarlyPage({ header, pages: missing.pages, pageNumber: 1, outline: null, context }).kind, "invalid");
    }
    const overcrowded = structuredClone(story); overcrowded.pages[0].charactersPresent.push(...Array(8).fill("guests"));
    assert.ok(errors(overcrowded).some(({ code }) => code === "page-1-cast-shape"));
    const unbounded = structuredClone(story); unbounded.pages[0].charactersPresent.push("x".repeat(91));
    assert.ok(errors(unbounded).some(({ code }) => code === "page-1-cast-shape"));
    const legacy = structuredClone(story); delete legacy.storyDesign; legacy.worldId = "ocean"; legacy.worldName = "Tideglass Bay";
    assert.ok(errors(legacy).some(({ code }) => code === "story-heroes-page-1"));
  }
});

test("recent one-story cast names guide both writers without introducing a name-based retry gate", () => {
  const entry = { id: "previous-parade", worldId: "city", creationName: "", creationType: "NONE", storyMode: "sam-adventure", summary: "Sam and Pippa carried a parade banner through the city.", castNames: ["Pippa", "Jory"] };
  for (const storyMode of ["creation", "sam-adventure"]) {
    const context = parsedContext({ storyMode, recentAdventures: [entry], ...(storyMode === "sam-adventure" ? { imageDataUrl: undefined, artReferenceDataUrl: undefined, drawingHint: undefined } : {}) });
    assert.deepEqual(context.recentAdventures[0].castNames, ["Pippa", "Jory"]);
    const prompt = buildProseProviderRequest(context, null).input[0].content[0].text;
    assert.match(prompt, /"castNames":\["Pippa","Jory"\]/);
    assert.match(prompt, /avoid reusing a recent one-story character's name for a different new character/);
  }
  const recipe = { scenarioId: "auto-world", intensity: "ADVENTURE", recentAdventures: [entry] };
  const story = { ...makeStory(), storyDesign: storyDesignFixture(), worldId: ORIGINAL_WORLD_ID, worldName: "Pebble Pocket Beach" };
  story.storyDesign.cast[0].name = "Pippa";
  assert.deepEqual(validateStory(story, "Loop Car", recipe).errors, [], "Identity memory is guidance, not another paid-retry trigger.");
  for (const castNames of [null, ["one", "two", "three"], ["x".repeat(71)], ["Pippa", "pippa"], [""]]) {
    assert.equal(parseStoryInput({ storyMode: "sam-adventure", recentAdventures: [{ ...entry, castNames }] }).ok, false);
  }
  assert.equal(parseStoryInput({ storyMode: "sam-adventure", recentAdventures: [{ ...entry, castNames: undefined }] }).ok, true);
});

test("all twenty cast-name memories survive signed-history compaction within its size budget", () => {
  const entry = { id: "s".repeat(158), worldId: "ocean", creationName: "c".repeat(90), creationType: "VEHICLE", physicalFeatures: Array(5).fill("f".repeat(100)), summary: "s".repeat(220), safeEndingHook: "h".repeat(220), villainId: "custom-" + "v".repeat(60), villainName: "v".repeat(80), castNames: ["A".repeat(70), "B".repeat(70)], adventureFingerprint: Object.fromEntries(["storyType", "centralProblem", "setPiece", "resolution", "emotionalArc", "featurePayoff", "villainRole"].map((key) => [key, "p".repeat(160)])) };
  const context = parsedContext({ recentAdventures: Array.from({ length: 20 }, (_, index) => ({ ...entry, id: `${String(index).padStart(2, "0")}${entry.id}` })) });
  assert.equal(context.recentAdventures.length, 20);
  assert.ok(JSON.stringify(context.recentAdventures).length <= 32_000, JSON.stringify(context.recentAdventures).length);
  assert.ok(context.recentAdventures.every((entry) => JSON.stringify(entry.castNames) === JSON.stringify(["A".repeat(70), "B".repeat(70)])));
});
