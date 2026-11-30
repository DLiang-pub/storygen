import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createArtToken, createPageOneAnchorToken } from "../app/api/generation-token.js";
import { createPageImageResponse } from "../app/api/generate-page-image/page-image-generator.js";
import { createBackgroundStoryResponse } from "../app/api/generate-story/background-story-generator.js";
import {
  HOME_BASE,
  STYLE_ANCHOR_PATH,
  STORY_VILLAINS,
  STORY_WORLDS,
  SUPPORTING_CAST,
} from "../app/story-assets.js";

const validWebpBase64 = Buffer.from(`RIFF0000WEBP${"A".repeat(160)}`).toString("base64");

function makeGeneratedStory(creationName = "The Blue Loop Machine", recipe = {}) {
  const creationDescriptors = [
    `${creationName} has a bright blue loop-shaped body`,
    "exactly two chunky red wheels",
    "one crooked yellow flag",
  ];
  const moral = "Big ideas work best when curiosity and kindness steer them together.";
  const scenarioTitle = recipe.scenarioTitle ?? "Lantern City";
  const worldId = recipe.worldId ?? "city";
  const badGuyName = recipe.badGuyName ?? "";
  const villainPages = new Set(recipe.villainPages ?? (badGuyName ? [4, 5, 6, 7, 8] : []));
  const interestPhrase = recipe.interestPhrase ?? "cars and imaginative vehicle design";
  const interestNarrative = recipe.interestNarrative ?? interestPhrase;
  return {
    title: `Sam and ${creationName}`,
    creationName,
    creationType: recipe.creationType ?? "OTHER",
    drawingSummary: "A blue loop-shaped machine with two red wheels and a yellow flag.",
    visualBible: `${scenarioTitle}. ${creationDescriptors.join("; ")}. Keep every feature exact. Sam keeps his orange striped shirt, navy overalls, and yellow sneakers in every warm watercolor scene. Story ingredient: ${interestPhrase}.`,
    moral,
    creationDescriptors,
    physicalFeatures: [...creationDescriptors],
    worldId,
    worldName: scenarioTitle,
    supportingCharacterId: "none",
    intensity: recipe.intensity ?? "MILD",
    costOfFailure: "",
    tickingResource: { name: "", page4: "", page5: "", page6: "" },
    lastingConsequence: "",
    safeEndingHook: "",
    ledgerSummary: `Sam drove ${creationName} through ${scenarioTitle} and used its crooked flag to bring the lantern route safely home.`,
    callbackSourceId: "",
    callbackUsed: "",
    pages: Array.from({ length: 9 }, (_, index) => {
      const pageNumber = index + 1;
      const villainPresent = badGuyName && villainPages.has(pageNumber);
      return {
        title: `Adventure page ${pageNumber}`,
        text: `Sam and ${index === 0 ? creationName : "his little friend"} hurried into the bright workshop as colorful lights blinked around them. A winding trail of friendly clues led past ramps, towers, and tiny doors. Sam felt a fizzy burst of excitement, took one steady breath, and studied every shape. Then he shared a clever plan, listened to his friends, tested the next step carefully, and laughed when the whole invention answered with a cheerful click under the warm evening sky.${index === 0 ? ` They had arrived in ${scenarioTitle}.` : ""}${index === 1 ? ` A clue involving ${interestNarrative} unlocked the next door.` : ""}${badGuyName && index === 3 ? ` ${badGuyName} blocked the glowing path.` : ""}${badGuyName && index === 7 ? ` ${badGuyName} understood and chose to help.` : ""}${index === 8 ? ` ${moral} “Sharing first works best,” Sam said, patting the warm hull.` : ""}`,
        beat: "story beat",
        mood: "warm",
        imageAlt: `A fresh illustration of Sam and ${creationName} on adventure page ${pageNumber}.`,
        illustrationPrompt: `Use a warm mood. Show Sam steering ${creationName} through the page ${pageNumber} action${villainPresent ? ` while ${badGuyName} watches` : ""}. Keep ${creationDescriptors.join("; ")} clearly visible.`,
        charactersPresent: ["Sam", creationName, ...(villainPresent ? [badGuyName] : [])],
      };
    }),
  };
}

function makeStoryPipelineFixture(creationName = "The Blue Loop Machine", recipe = {}) {
  const scenarioTitle = recipe.scenarioTitle ?? "Lantern City";
  const worldId = recipe.worldId ?? "city";
  const badGuyName = recipe.badGuyName ?? "";
  const villainProfile = badGuyName
    ? Object.values(STORY_VILLAINS).find((villain) => villain.name === badGuyName) ?? null
    : null;
  const creationDescriptors = [
    "bright blue loop body",
    "exactly two chunky red wheels",
    "one crooked yellow flag",
  ];
  const moral = "Shared ideas shine brighter than ideas kept alone.";
  const want = `finish ${creationName}'s lantern test before moonrise`;
  const closingImage = `Sam and ${creationName} frame one bent lantern beam between them`;
  const villainClue1 = villainProfile?.tell ?? "";
  const villainClue2 = "";
  const page7Insight = badGuyName
    ? `Sam realizes the loop body can reach the weakness exactly as planned: ${villainProfile.weakness}`
    : "Sam realizes the loop body can bend lantern light onto the hidden support latch.";
  const page8ChildAction = badGuyName
    ? "Sam drives forward and uses the loop body to trigger the weakness, directly stopping the villain's method."
    : "Sam curves the loop body into the lantern beam and presses the revealed support latch.";
  const page8VillainResponse = badGuyName
    ? `${badGuyName} tries its method once more, is blocked by Sam's move, and gives up the stolen parts needed to clear the bridge.`
    : "";
  const goals = [
    `Sam wants to ${want}.`,
    `Sam follows the bent light into ${scenarioTitle}.`,
    `Sam and ${creationName} cross the bright threshold before it closes.`,
    badGuyName
      ? `Sam must steer ${creationName} past ${badGuyName}, who is blocking the lantern bridge.`
      : "Sam studies why the lantern bridge has stopped unfolding.",
    "Sam tries an ordinary ramp before the route collapses.",
    `Sam keeps ${creationName} moving while every route closes.`,
    "Sam discovers how the bright blue loop body can expose the method's weakness without ending the danger.",
    badGuyName
      ? `Sam uses the blue loop body to stop ${badGuyName}'s method and reclaim the bridge.`
      : "Sam shares the lantern light so everyone can repair the bridge.",
    `Sam and ${creationName} carry their shared light home.`,
  ];
  const turns = [
    `Sam discovers that the bright blue loop body bends lantern light around corners; ${closingImage}.`,
    `The bent light reveals a hidden road into ${scenarioTitle}.`,
    `${creationName} crosses into ${scenarioTitle} before the bright threshold closes${badGuyName ? ` and they see ${villainClue1}` : ""}.`,
    badGuyName
      ? `${badGuyName} enters and performs its one method: ${villainProfile.method}`
      : "A jammed paper gear reveals why the lantern bridge cannot finish unfolding.",
    badGuyName
      ? `${badGuyName} repeats the same method and makes Sam's first ordinary ramp attempt fail: ${villainProfile.method}`
      : "The first ordinary ramp collapses into the ink-dark ravine.",
    badGuyName
      ? `${badGuyName} pushes the same method to its strongest consequence while the bridge cracks: ${villainProfile.method}`
      : `The last bridge plank cracks while ${creationName} hangs above the roaring ravine.`,
    `${page7Insight} The obstacle remains in place.`,
    badGuyName
      ? `${page8ChildAction} ${page8VillainResponse}`
      : "The shared lantern light guides everyone to lock the glowing support latch into place.",
    `Sam and ${creationName} return home knowing shared ideas make brave solutions brighter; ${closingImage}, now with a repaired map between them.`,
  ];
  const outline = {
    creationName,
    creationType: "VEHICLE",
    drawingSummary: "A blue loop-shaped machine with two red wheels and one crooked yellow flag.",
    creationDescriptors,
    physicalFeatures: [...creationDescriptors],
    visualBible: `Sam and ${creationName} travel through ${scenarioTitle} in warm watercolor and colored pencil, with amber lantern light, blue paper paths, cream texture, fixed clothing, and consistent proportions.`,
    worldId,
    worldName: scenarioTitle,
    supportingCharacterId: "none",
    intensity: recipe.intensity ?? "MILD",
    costOfFailure: "",
    tickingResource: { name: "", page4: "", page5: "", page6: "" },
    lastingConsequence: "",
    safeEndingHook: "",
    want,
    villainMenace: badGuyName
      ? `${badGuyName} relentlessly hunts ${creationName}'s lantern light, twisting routes shut and cornering it above a cracking bridge.`
      : "",
    villainResolution: badGuyName ? "understood" : "none",
    villainReveal: badGuyName
      ? `${badGuyName} responds to Sam's action; its tell came from ${villainProfile.method} because it wanted to finish its troublesome task, and it gives up the obstruction.`
      : "",
    villainClue1,
    villainClue2,
    villainMethod: villainProfile?.method ?? "",
    villainTell: villainProfile?.tell ?? "",
    villainWeakness: villainProfile?.weakness ?? "",
    villainScaleAndTemperament: villainProfile?.scaleAndTemperament ?? "",
    chekhovElement: creationDescriptors[0],
    page7Insight,
    page8ChildAction,
    page8VillainResponse,
    page8Counterfactual: "fails_without_child",
    page1ClosingImage: closingImage,
    synopsis: `Sam wants to ${want}. The lantern bridge stops unfolding and every route falls apart at the worst moment. His eager ordinary ramp fails and the bridge cracks over the ink-dark ravine. Then Sam notices the bright blue loop body can bend lantern light onto the hidden support latch. He shares the light, the latch locks, and they carry their shared light home to where they began.`,
    moral,
    ledgerSummary: `Sam drove ${creationName} through ${scenarioTitle} and used its blue loop body to repair the lantern bridge.`,
    callbackSourceId: "",
    callbackUsed: "",
    pages: turns.map((turn, index) => {
      const pageNumber = index + 1;
      const villainPresent = Boolean(badGuyName) && pageNumber >= 4 && pageNumber <= 8;
      const obstacle = pageNumber === 6
        ? "The cracking bridge and closing route leave no time for an ordinary attempt."
        : `A concrete ${scenarioTitle} obstacle complicates this page's goal.`;
      return {
        pageNumber,
        scene: `${goals[index]} ${obstacle} ${turn}`,
        charactersPresent: ["Sam", creationName, ...(villainPresent ? [badGuyName] : [])],
      };
    }),
  };
  const commonForPage = (pageNumber) => `${pageNumber === 1 ? `Inside ${scenarioTitle}, amber lanterns shimmered over blue paper paths while Sam stayed beside ${creationName}.` : "Amber lanterns shimmered over the blue paper paths while Sam stayed beside his little friend."} He felt a fizzy burst of energy, took one steady breath, and studied the newest obstacle. The living creation rolled close as Sam listened, looked again, and chose one careful action instead of rushing.`;
  const pageTitles = [
    "Bent Lantern Light",
    "The Hidden Road",
    "Across the Threshold",
    "Shadow at the Bridge",
    "The Twisted Ramp",
    "No Way Through",
    "The Secret Latch",
    "A Shared Light",
    "The Warm Way Home",
  ];
  const story = {
    title: `Sam and ${creationName}`,
    creationName,
    drawingSummary: outline.drawingSummary,
    creationDescriptors: [...creationDescriptors],
    visualBible: outline.visualBible,
    moral,
    pages: outline.pages.map((beat, index) => {
      const pageNumber = index + 1;
      let action = `They pursued the page ${pageNumber} goal, met its obstacle, and reached the changed situation promised by the outline.`;
      if (pageNumber === 1) {
        action = `Sam lifted the lantern and grinned toward the far hill, ready for the test. He pointed to the ${outline.chekhovElement} and watched it bend a ribbon of lantern light around the nearest corner. ${outline.page1ClosingImage}.`;
      } else if (pageNumber === 4 && badGuyName) {
        action = `${badGuyName} stepped into view for the first time, twisted the lantern bridge shut, and stalked toward the little machine without explaining why.`;
      } else if ([5, 6].includes(pageNumber) && badGuyName) {
        action = `He loomed across the route while Sam and his friend pressed forward through deepening shadows.`;
      } else if (pageNumber === 7) {
        action = `${page7Insight} He steadied the machine for the move, but the blocked bridge did not open yet.`;
      } else if (pageNumber === 8 && badGuyName) {
        action = `${page8ChildAction} ${page8VillainResponse}`;
      }
      const shortForms = (text) => text
        .replaceAll(creationName, "the little machine")
        .replaceAll(badGuyName ? `${badGuyName} ` : "\u0000", "he ")
        .replaceAll(badGuyName || "\u0000", "the gruff ruler");
      const sceneTurn = beat.scene.split(/(?<=\.)\s+/u).at(-1) ?? beat.scene;
      let ending = `The page ended with this turn: ${shortForms(sceneTurn)}`;
      if (pageNumber === 6) {
        ending = badGuyName
          ? `He sealed the last route, the bridge split with a crack, and the little machine tipped above the roaring dark.`
          : `The last plank split with a crack, and the little machine tipped above the roaring dark.`;
      } else if (pageNumber === 9) {
        ending = `Back home, ${shortForms(outline.page1ClosingImage)}, now with a repaired map between them. “Sharing first works best,” Sam said, patting the warm hull.`;
      }
      return {
        title: pageTitles[index],
        text: `${commonForPage(pageNumber)} ${action} ${ending}`,
        imageAlt: `Sam and ${creationName}${villainPresentInBeat(beat, badGuyName) ? ` with ${badGuyName}` : ""} on page ${pageNumber}.`,
        illustrationPrompt: `Show exactly ${beat.charactersPresent.join(", ")} performing the page ${pageNumber} action in ${scenarioTitle}; add no other figures, faces, silhouettes, or characters.`,
        charactersPresent: [...beat.charactersPresent],
      };
    }),
  };
  return {
    outline,
    story,
    outlineClassifier: {
      causalLinks: Array.from({ length: 8 }, (_, index) => ({
        pageNumber: index + 2,
        relationship: index % 2 === 0 ? "causal" : "oppositional",
      })),
      earlyVillainAbsent: true,
      page1WantExplicit: true,
      wantDirectionConsistency: "consistent",
      villainMenace: badGuyName ? "established" : "not_applicable",
      villainMenacePurity: badGuyName ? "menace_only" : "not_applicable",
      villainRevealTiming: badGuyName ? "held_until_page_8" : "not_applicable",
      villainEscalation: badGuyName ? "same_thread" : "not_applicable",
      villainRevealReframe: badGuyName ? "reframes_menace" : "not_applicable",
      page6Ending: "danger",
      page5AttemptOutcome: "fails_and_worsens",
      page7ChekhovSolution: true,
      page7ToPage8Causality: "direct_cause",
      page8ChildActionUsesInsight: true,
      page8Counterfactual: "fails_without_child",
      page8VillainResponse: badGuyName ? "responds_to_child_action" : "not_applicable",
      villainMethodConsistency: badGuyName ? "single_method" : "not_applicable",
      page3TellMatchesMethod: badGuyName ? "honored" : "not_applicable",
      page6WorstFollowsMethod: badGuyName ? "honored" : "not_applicable",
      page8WeaknessDefeatsMethod: badGuyName ? "honored" : "not_applicable",
      resolutionObjectContinuity: "coherent",
      adjacentImpossibilityContradictions: [],
      page8ClueSupport: badGuyName ? "one_clue" : "not_applicable",
      moralFollowsEvents: true,
      page9MirrorsPage1: true,
      page8ResolutionHonored: badGuyName ? "honored" : "not_applicable",
      moralDependsOnVillainChange: false,
      creationTypeGrammar: "honored",
      callbackCount: 0,
      callbackIsSmall: false,
      namedCostAtStart: "not_applicable",
      resourceTightening: "not_applicable",
      lastingConsequence: "not_applicable",
      safePeril: "honored",
      safeEndingHook: "not_applicable",
    },
    classifier: {
      page6Ending: "danger",
      page8ResolutionHonored: badGuyName ? "honored" : "not_applicable",
      moralDependsOnVillainChange: false,
      villainRevealTiming: badGuyName ? "held_until_page_8" : "not_applicable",
      villainEscalation: badGuyName ? "same_thread" : "not_applicable",
      villainRevealReframe: badGuyName ? "reframes_menace" : "not_applicable",
      earlyVillainAbsent: true,
      page1WantExplicit: true,
      wantDirectionConsistency: "consistent",
      page5AttemptOutcome: "fails_and_worsens",
      page7ToPage8Causality: "direct_cause",
      page8ChildActionUsesInsight: true,
      page8Counterfactual: "fails_without_child",
      page8VillainResponse: badGuyName ? "responds_to_child_action" : "not_applicable",
      villainMethodConsistency: badGuyName ? "single_method" : "not_applicable",
      page3TellMatchesMethod: badGuyName ? "honored" : "not_applicable",
      page6WorstFollowsMethod: badGuyName ? "honored" : "not_applicable",
      page8WeaknessDefeatsMethod: badGuyName ? "honored" : "not_applicable",
      resolutionObjectContinuity: "coherent",
      adjacentImpossibilityContradictions: [],
      page8ClueSupport: badGuyName ? "one_clue" : "not_applicable",
      moralFollowsEvents: true,
      page9MirrorsPage1: true,
      allPageCastsHonored: true,
      pageContinuity: Array.from({ length: 8 }, (_, index) => ({
      toPage: index + 2,
      continuity: "continuous",
    })),
      tensionResolvedOnlyAsOutlined: true,
      creationVoiceSignatureUses: 0,
      sentenceRhythmVaried: true,
      earlyLaughPresent: true,
      closingMoralSpokenOrShown: true,
      emotionsEmbodied: true,
      creationTypeGrammar: "honored",
      callbackCount: 0,
      callbackIsSmall: false,
      namedCostAtStart: "not_applicable",
      resourceTightening: "not_applicable",
      lastingConsequence: "not_applicable",
      safePeril: "honored",
      proseRegister: "mild",
      safeEndingHook: "not_applicable",
    },
  };
}

function villainPresentInBeat(beat, badGuyName) {
  return Boolean(badGuyName) && beat.charactersPresent.includes(badGuyName);
}

function makeStoryPipelineFetch(fixture, requests) {
  const values = {
    storygen_beat_outline: fixture.outline,
    storygen_outline_contract_check: fixture.outlineClassifier,
    storygen_locked_outline_prose: fixture.story,
    storygen_story_contract_check: fixture.classifier,
  };
  return async (input, init) => {
    assert.equal(String(input), "https://api.openai.com/v1/responses");
    const request = JSON.parse(String(init?.body));
    requests.push(request);
    const value = values[request.text.format.name];
    assert.ok(value, `Unexpected structured output schema ${request.text.format.name}`);
    return Response.json({
      id: `resp_${requests.length}`,
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(value) }] }],
    });
  };
}

function makeCanonicalReferences(includeVillain = false) {
  return {
    style: new Blob(["S".repeat(160)], { type: "image/webp" }),
    sam: new Blob(["N".repeat(160)], { type: "image/webp" }),
    world: new Blob(["W".repeat(160)], { type: "image/webp" }),
    villain: includeVillain ? new Blob(["V".repeat(160)], { type: "image/webp" }) : undefined,
  };
}

test("keeps the creation workflow behind the book-first home", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, />StoryGen</);
  assert.doesNotMatch(page, />StoryGen 2</);
  assert.match(page, /<h1 id="upload-title">Surprise Sam<\/h1>/);
  assert.match(page, /role="radiogroup" aria-label="Who is going on this adventure\?"/);
  assert.match(page, /role="radio" aria-checked=\{selectedStoryMode === "sam-adventure"\}/);
  assert.match(page, /<strong>Just Sam<\/strong><small>A new adventure\. No photo needed\.<\/small>/);
  assert.match(page, /role="radio" aria-checked=\{selectedStoryMode === "creation"\}/);
  assert.match(page, /selectedStoryMode === "creation" \? <section className="upload-paper"/);
  assert.match(page, /The story shapes the setting, the characters, and Sam’s outfit/);
  assert.match(page, /<strong>Snap his drawing or build\.<\/strong>/);
  assert.doesNotMatch(page, /One creation\. A whole new adventure\./);
  assert.doesNotMatch(page, /Made from Sam’s imagination/);
  assert.doesNotMatch(page, /hero-stat|stat-row|studio-hero/);
  assert.match(page, /type="file"/);
  assert.match(page, /accept="image\/\*"/);
  assert.match(page, /JPG, PNG, WebP or iPhone HEIC/);
  assert.match(page, /What is it\?/);
  assert.match(page, /Skybolt/);
  assert.match(page, /id="drawing-hint" disabled=\{Boolean\(pendingStoryJob\)\} value=\{drawingHint\} maxLength=\{90\}/);
  assert.match(page, /const nightlyCtaCopy = pendingStoryJob[\s\S]*?Continue making tonight’s story[\s\S]*?!drawingUrl/);
  assert.match(page, /className="story-start-dock" id="studio-create"/);
  assert.match(page, /const scenarios: Scenario\[\] = \[[\s\S]*?STORY_WORLDS\.city\.name[\s\S]*?STORY_WORLDS\.workshop\.name[\s\S]*?STORY_WORLDS\.cave\.name[\s\S]*?STORY_WORLDS\.sky\.name[\s\S]*?STORY_WORLDS\.ocean\.name[\s\S]*?STORY_WORLDS\.snow\.name/);
  assert.deepEqual(Object.values(STORY_WORLDS).map((world) => world.name), [
    "Castle Meadow", "Giant Garden", "Fossil Valley",
    "Lantern City", "Tinker Yard", "Echo Caverns", "Ribbon Sky", "Tideglass Bay", "Snowbell Pass",
    "Jungle Falls", "Desert Dunes", "Moon Base",
  ]);
  for (const id of ["jungle", "desert", "lunar"]) {
    assert.match(page, new RegExp(`STORY_WORLDS\\.${id}\\.name`, "u"));
  }
  // Optional extras were removed from the studio. The field stays on saved
  // recipes and job passes, always empty.
  assert.ok(!/setSelectedInterests/u.test(page), "the extras picker should be gone");
  assert.ok(!/extras-title/u.test(page), "the extras section should be gone");
  assert.match(page, /const NO_EXTRAS: string\[\] = \[\];/);
  assert.match(page, /Simple language at every level/);
  assert.match(page, /Chases, close calls, and a safe, warm ending/);
  assert.match(page, /StoryIntensity/);
  assert.match(page, /useState<StoryIntensity>\("MILD"\)/);
  assert.match(page, /readingLevelForIntensity\(completedIntensity\)/);
  assert.match(page, /story\.readingLevel === "age-7-9"/);
  // The compact sheet exposes the full recipe without lengthening the default path.
  assert.match(page, /const villainForScenario: Record<string, VillainId>/);
  assert.match(page, /Surprise villain/);
  assert.match(page, /Bring a favourite villain\?/);
  assert.match(page, /id="intensity-title">Intensity/);
  assert.match(page, /role="radiogroup" onKeyDown=\{handleChoiceKeys\} aria-label="Choose tonight’s story intensity"/);
  assert.match(page, /<strong>Mild<\/strong>/);
  assert.match(page, /<strong>Adventure<\/strong>/);
  assert.match(page, /<strong>Thrilling<\/strong>/);
  assert.match(page, /Save story/);
  assert.match(page, /Save to shelf/);
  assert.match(page, /The story shelf/);
  assert.match(page, /Saved on this device/);
  assert.match(page, /The shelf is ready/);
  assert.match(page, /setStudioSection\("library"\)/);
  assert.match(page, /Opening…" : "Read story"/);
  assert.match(page, /listArchivedStorySummaries\(\)/);
  assert.match(page, /activeStoryLocation === "archive"/);
  assert.match(page, /fetchStoryPlanWithTimeout\("\/api\/generate-story"/);
  assert.match(page, /fetchWithTimeout\("\/api\/generate-page-image"/);
  assert.match(page, /fresh-page-art/);
  assert.doesNotMatch(page, /generated-drawing-card/);
});

test("prepares HEIC photos locally and permits retrying the same file", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const packageManifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(packageManifest.dependencies["heic-to"], "1.5.2");
  assert.match(page, /const HEIF_BRANDS = new Set\(\["heic", "heix", "hevc", "hevx", "mif1", "msf1"\]\)/);
  assert.match(page, /await import\("heic-to\/csp"\)/);
  assert.match(page, /Preparing this photo on your device…/);
  assert.match(page, /id="drawing-upload"[^>]*disabled=\{isPreparingDrawing \|\| Boolean\(pendingStoryJob\)\}/);
  assert.match(page, /event\.currentTarget\.value = ""/);
  assert.match(page, /if \(!pending\?\.partialStory\) cancelArtRequests\(\)/);
  assert.match(page, /Boolean\(pending && openPendingPartialStory\(pending\)\)/);
  assert.doesNotMatch(page, /if \(!resumeJob\?\.partialStory\)/);
  assert.match(page, /That iPhone photo could not be prepared/);
});

test("collapses and persists tonight's recipe with warm family defaults", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

  assert.match(page, /<small id="recipe-title">Excitement &amp; favourite characters<\/small>/);
  assert.match(page, /aria-expanded=\{recipeExpanded\} aria-controls="recipe-choices"/);
  assert.match(page, /id="recipe-choices" hidden=\{!recipeExpanded\}/);
  assert.match(page, /onClick=\{\(\) => setRecipeExpanded\(\(expanded\) => !expanded\)\}/);
  assert.match(page, /type VillainChoice = "match-world" \| VillainId/);
  assert.match(page, /type RecipePreferences = \{[\s\S]*?version: 6;[\s\S]*?intensity: StoryIntensity;[\s\S]*?interests: string\[\];[\s\S]*?\};/);
  assert.match(page, /const DEFAULT_RECIPE: RecipePreferences = \{[\s\S]*?version: 6,[\s\S]*?worldMode: "surprise",[\s\S]*?scenario: "city",[\s\S]*?addBadGuy: false,[\s\S]*?villainChoice: "match-world",[\s\S]*?intensity: "MILD",[\s\S]*?interests: \[\],[\s\S]*?\};/);
  assert.match(page, /const RECIPE_PREFERENCES_KEY = "storygen2-tonights-recipe"/);
  assert.match(page, /window\.localStorage\.getItem\(RECIPE_PREFERENCES_KEY\)/);
  assert.match(page, /if \(!recipePreferencesLoaded\) return;/);
  assert.match(page, /window\.localStorage\.setItem\(RECIPE_PREFERENCES_KEY, JSON\.stringify\(recipe\)\)/);
  assert.match(page, /normalizeRecipePreferences\(JSON\.parse\(storedRecipe\)\)/);
  assert.match(page, /worldMode: candidate\.worldMode === "chosen" && canonicalScenario !== ORIGINAL_WORLD_ID \? "chosen" : "surprise"/);
  assert.match(page, /villainIds\.has\(canonicalVillainId\(candidate\.villainChoice\) as VillainId\)/);
  assert.match(page, /interests: NO_EXTRAS,/);
  assert.match(page, /setSelectedVillain\(recipe\.villainChoice\)/);
  assert.match(page, /setSelectedIntensity\(recipe\.intensity\)/);
  assert.match(page, /villainChoice: selectedVillain/);
  assert.match(page, /intensity: selectedIntensity/);
  assert.match(page, /const requestFingerprint = resumeJob\?\.requestFingerprint \?\? JSON\.stringify\(\{[\s\S]*?villainChoice: selectedVillain,[\s\S]*?intensity: resolvedIntensity,[\s\S]*?readingLevel: resolvedReadingLevel,[\s\S]*?interests: NO_EXTRAS,[\s\S]*?\}\)/);
  assert.match(page, /interests: currentPendingJob\.interests/);
  assert.match(page, /intensity: resolvedIntensity/);
  assert.match(page, /readingLevel: resolvedReadingLevel/);
  assert.match(page, /pageNumber: index \+ 1,[\s\S]*?intensity: storyIntensity/);
  assert.match(page, /drawingDataUrl: vehicleDrawingDataUrl,[\s\S]*?intensity: targetIntensity/);
  assert.match(page, /storyIntensity === "MILD" && storyMoral \? <p>\{storyMoral\}<\/p> : null/);
  assert.match(page, /safeEndingHook: storySafeEndingHook \|\| undefined/);
  assert.match(page, /const fullLedger = resumeJob \? null : await loadStoryLedger\(\)/);
  assert.match(page, /fullLedger\?\.slice\(0, 20\)/);
  assert.match(page, /if \(fullLedger\) setStoryLedger\(fullLedger\)/);
  assert.match(page, /const resolvedSupportingCharacter = resumeJob\?\.supportingCharacter \?\? "none";/);
  assert.doesNotMatch(page, /SUPPORTING_CAST_IDS\[Math\.floor\(Math\.random\(\) \* SUPPORTING_CAST_IDS\.length\)\]/);
  assert.match(page, /className="recipe-sheet-actions"/);
  assert.match(page, />Done<\/button>/);
  assert.match(styles, /@media \(max-width: 640px\)[\s\S]*?\.recipe-sheet \{[^}]*?position: static;/);
  assert.match(styles, /\.recipe-sheet-actions \{[^}]*?flex-direction: column;/);
});

test("uses one exact-version line-icon language and in-app confirmations", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const lockfile = JSON.parse(await readFile(new URL("../package-lock.json", import.meta.url), "utf8"));

  assert.equal(manifest.dependencies["lucide-react"], "1.25.0");
  assert.equal(lockfile.packages["node_modules/lucide-react"].version, "1.25.0");
  assert.match(page, /from "lucide-react"/);
  assert.match(page, /function AppIcon\(/);
  assert.doesNotMatch(page, /\p{Extended_Pictographic}/u);
  assert.doesNotMatch(page, /window\.confirm/);
  assert.match(page, /kind: "replace-draft"/);
  assert.match(page, /kind: "discard-draft"/);
  assert.match(page, /kind: "remove-archive"/);
  assert.match(page, /role="dialog" aria-modal="true"/);
  assert.match(page, /ref=\{confirmDialog\}/);
  assert.match(page, /querySelectorAll<HTMLButtonElement>\("button:not\(:disabled\)"\)/);
  assert.match(page, /document\.body\.style\.overflow = "hidden"/);
  assert.match(page, /event\.key === "Escape" && !confirmBusy/);
  assert.match(page, /event\.key !== "Tab"/);
});

test("keeps canonical references server-side and only retries failed page art on request", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const route = await readFile(new URL("../app/api/generate-page-image/route.ts", import.meta.url), "utf8");
  const worker = await readFile(new URL("../worker/index.ts", import.meta.url), "utf8");
  const viteConfig = await readFile(new URL("../vite.config.ts", import.meta.url), "utf8");
  const committedReferences = [
    STYLE_ANCHOR_PATH,
    ...Object.values(STORY_VILLAINS).map((villain) => villain.reference),
    ...Object.values(SUPPORTING_CAST).map((character) => character.reference),
    ...Object.values(STORY_WORLDS).flatMap((world) => Object.values(world.plates)),
    ...Object.values(HOME_BASE.plates),
  ];

  assert.doesNotMatch(page, /samReferenceDataUrl|villainReferenceDataUrl|loadReferenceDataUrl/);
  assert.match(route, /loadCanonicalReferences/);
  assert.match(route, /STYLE_ANCHOR_PATH/);
  assert.match(route, /worldPlateForPage/);
  assert.match(route, /supportingCharacter/);
  assert.match(route, /storyVillain/);
  assert.match(route, /runtimeEnv\.ASSETS/);
  assert.match(worker, /PRIVATE_REFERENCE_PATHS/);
  assert.match(worker, /url\.searchParams\.get\("url"\)/);
  assert.match(worker, /isPrivateReferencePath\(assetUrl\.pathname\)/);
  assert.match(viteConfig, /binding:\s*"ASSETS"/);
  assert.match(viteConfig, /run_worker_first/);

  assert.match(worker, /pathname\.startsWith\("\/story\/assets\/"\)/);
  assert.match(viteConfig, /"\/story\/assets\/\*"/);
  for (const referencePath of committedReferences) {
    const bytes = await readFile(new URL(`../public${referencePath}`, import.meta.url));
    assert.ok(bytes.length >= 100 && bytes.length < 2_000_000);
    assert.equal(bytes.subarray(0, 4).toString("ascii"), "RIFF");
    assert.equal(bytes.subarray(8, 12).toString("ascii"), "WEBP");
  }

  // An automatic effect must leave an errored page alone, while the visible
  // retry button deliberately opts back into another request.
  assert.match(page, /async \(index: number, retry = false\)/);
  assert.match(page, /\(!retry && storyPage\.illustrationStatus === "error"\)/);
  assert.match(page, /onClick=\{\(\) => void paintPage\(page, true\)\}/);
});

test("shows Minecraft villains first, preserves the original roster, and sends the selected choice", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  const villainSource = page.match(/const builtInVillains: Villain\[\] = \[([\s\S]*?)\n\];/)?.[1];
  assert.ok(villainSource);
  const choices = [...villainSource.matchAll(/\{ id: "([^"]+)"/g)].map(([, id]) => id);
  assert.deepEqual(choices, [
    "minecraft-zombie",
    "minecraft-ender-dragon",
    "minecraft-creeper",
    "patchwork-prowler",
    "torque-toad",
    "gloom-gull",
    "frostbell-giant",
    "cloud-crank",
    "echo-mole",
    "tide-tinkerer",
    "ribbon-racer",
    "sootcap-collector",
  ]);
  assert.equal(new Set(Object.values(STORY_VILLAINS).map((villain) => villain.name)).size, choices.length);
  assert.deepEqual([...choices].sort(), Object.keys(STORY_VILLAINS).sort());
  for (const id of ["minecraft-zombie", "minecraft-ender-dragon", "minecraft-creeper"]) {
    assert.ok(villainSource.includes(`/api/villain-reference?id=${id}`), `${id} picker reference`);
  }
  assert.match(page, /role="radiogroup" onKeyDown=\{handleChoiceKeys\} aria-label="Choose tonight’s villain"/);
  assert.match(page, /setSelectedVillain\("match-world"\)/);
  assert.match(page, /setSelectedVillain\(villain\.id\)/);
  assert.match(page, /role="radio" aria-checked=\{selectedVillain === villain\.id\}/);
  assert.match(page, /<strong>Surprise me<\/strong>/);
  assert.match(page, /villain\.imageUrl/);
  assert.match(page, /villain\.custom \? <em>Custom<\/em>/);
  assert.match(page, /hook: STORY_VILLAINS\["patchwork-prowler"\]\.method/);
  assert.match(page, /function resolveVillainChoice\([\s\S]*?if \(!addBadGuy\) return null;[\s\S]*?villainChoice !== "match-world"/);
  assert.match(page, /const resolvedBadGuy = resumeJob[\s\S]*?resolveVillainChoice\([\s\S]*?addBadGuy,[\s\S]*?selectedVillain,[\s\S]*?resolvedScenario/);
  assert.match(page, /badGuy: resolvedBadGuy/);
  assert.doesNotMatch(page, /-reference\.webp/);
  assert.match(styles, /\.villain-card-art \{[^}]*?aspect-ratio: 3 \/ 2;/);
  assert.match(styles, /@media \(max-width: 640px\)[\s\S]*?\.villain-grid \{[\s\S]*?grid-template-columns: repeat\(auto-fit, minmax\(min\(100%, 8rem\), 1fr\)\);/);
});

test("maps every world to exactly one fitting canonical villain", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const mappingSource = page.match(
    /const villainForScenario: Record<string, VillainId> = \{([\s\S]*?)\n\};/,
  )?.[1];
  assert.ok(mappingSource);
  const mapping = Object.fromEntries(
    [...mappingSource.matchAll(/(?:"([^"]+)"|(\w+)): "([^"]+)"/g)]
      .map(([, quotedScenarioId, bareScenarioId, villainId]) => [quotedScenarioId ?? bareScenarioId, villainId]),
  );
  assert.deepEqual(mapping, {
    castle: "minecraft-ender-dragon", garden: "minecraft-creeper", fossil: "minecraft-zombie",    city: "patchwork-prowler",
    workshop: "torque-toad",
    cave: "echo-mole",
    sky: "cloud-crank",
    ocean: "gloom-gull",
    snow: "frostbell-giant",
    jungle: "minecraft-zombie",
    desert: "minecraft-creeper",
    lunar: "minecraft-ender-dragon",
  });
});

test("protects the public paid-generation routes with durable anonymous limits", async () => {
  const storyRoute = await readFile(new URL("../app/api/generate-story/route.ts", import.meta.url), "utf8");
  const pageRoute = await readFile(new URL("../app/api/generate-page-image/route.ts", import.meta.url), "utf8");
  const allowanceRoute = await readFile(new URL("../app/api/story-allowance/route.ts", import.meta.url), "utf8");
  const guard = await readFile(new URL("../app/api/abuse-guard.ts", import.meta.url), "utf8");
  const hosting = JSON.parse(await readFile(new URL("../.openai/hosting.json", import.meta.url), "utf8"));

  assert.equal(hosting.d1, "DB");
  assert.match(storyRoute, /claimStoryGeneration/);
  assert.match(pageRoute, /claimPageGeneration/);
  assert.match(allowanceRoute, /getStoryGenerationAllowance/);
  assert.match(allowanceRoute, /"Cache-Control": "no-store"/);
  assert.match(allowanceRoute, /availableNow: allowance\.availableNow/);
  assert.match(guard, /export const STORY_CLIENT_LIMIT = 8/);
  assert.match(guard, /export const STORY_GLOBAL_LIMIT = 24/);
  assert.match(guard, /const STORY_PAGE_COUNT = 9/);
  assert.match(guard, /export const PAGE_CLIENT_LIMIT = STORY_CLIENT_LIMIT \* STORY_PAGE_COUNT/);
  assert.match(guard, /export const PAGE_GLOBAL_LIMIT = STORY_GLOBAL_LIMIT \* STORY_PAGE_COUNT/);
  assert.match(guard, /export const ART_TOKEN_LIMIT = STORY_PAGE_COUNT \* 2/);
  assert.match(guard, /export const ART_PAGE_LIMIT = 3/);
  assert.match(guard, /STORY_GLOBAL_LIMIT/);
  assert.match(guard, /PAGE_GLOBAL_LIMIT/);
  assert.doesNotMatch(guard, /drawingDataUrl|drawingSummary|visualBible|imageDataUrl/);
});

test("shows the authoritative 24-hour story allowance beside the start action", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

  assert.match(page, /fetch\("\/api\/story-allowance"/);
  assert.match(page, /cache: "no-store"/);
  assert.match(page, /window\.addEventListener\("focus", refreshWhenVisible\)/);
  assert.match(page, /document\.addEventListener\("visibilitychange", refreshWhenVisible\)/);
  assert.match(page, /const startedStory = await[\s\S]*?fetchStoryPlanWithTimeout[\s\S]*?finally \{[\s\S]*?void refreshStoryAllowance\(\)/);
  assert.match(page, /id="story-allowance-status"/);
  assert.match(page, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(page, /aria-describedby="story-allowance-status"/);
  assert.match(page, /No story starts left in this 24-hour allowance/);
  assert.match(page, /left in the family’s 24-hour allowance/);
  assert.match(page, /disabled=\{!pendingStoryJob && \(\(selectedStoryMode === "creation" && !drawingUrl\) \|\| storyAllowanceBlocked \|\| isPreparingDrawing\)\}/);
  assert.match(styles, /\.story-allowance \{[^}]*?font-size: var\(--type-small\);/);
  assert.match(styles, /\.story-allowance\.blocked \{[\s\S]*?var\(--error-ink\)/);
});

test("persists resumable story planning without extending page-art requests", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const storage = await readFile(new URL("../app/story-storage.ts", import.meta.url), "utf8");
  const statusRoute = await readFile(new URL("../app/api/generate-story-status/route.ts", import.meta.url), "utf8");

  assert.match(page, /const STORY_PLAN_TIMEOUT_MS = 25 \* 60 \* 1000;/);
  // A story start uploads both photo copies over what may be a relayed
  // cellular path, so it must outlast the upload rather than discard a start
  // the server already completed.
  assert.match(page, /const STORY_PLAN_REQUEST_TIMEOUT_MS = 150_000;/);
  // The planning copy is the larger of the two uploads and dominates that wait.
  assert.match(page, /planningDataUrl: renderAt\(1024, 0\.84\)/);
  assert.match(page, /artReferenceDataUrl: renderAt\(768, 0\.86\)/);
  // WebP is used only when the browser really encodes it. A silent fall back to
  // PNG would make a photograph far larger than the JPEG it replaced.
  assert.match(page, /toDataURL\("image\/webp"\)\.startsWith\("data:image\/webp"\)/);
  assert.match(page, /supportsWebpEncoding\(\)\s*\?\s*canvas\.toDataURL\("image\/webp", quality\)\s*:\s*canvas\.toDataURL\("image\/jpeg", quality\)/);
  assert.match(page, /const STORY_PLAN_STATUS_REQUEST_TIMEOUT_MS = 75_000;/);
  assert.match(page, /const PAGE_ART_TIMEOUT_MS = 150_000;/);
  assert.match(
    page,
    /fetchStoryPlanWithTimeout\("\/api\/generate-story", \{[\s\S]*?\n\s*\}, STORY_PLAN_REQUEST_TIMEOUT_MS, controller\);/,
  );
  assert.match(
    page,
    /fetchStoryPlanWithTimeout\("\/api\/generate-story-status", \{[\s\S]*?\n\s*\}, STORY_PLAN_STATUS_REQUEST_TIMEOUT_MS, controller\);/,
  );
  assert.match(page, /isStoryPlanJobResponse\(planResult\)/);
  assert.match(page, /StoryGen lost the connection for a moment/);
  assert.match(page, /requestId: currentPendingJob\.requestId/);
  assert.match(page, /classifyStoryPlanUpdate\(planResult, storyUpdate\.response\.status, nextPlanResult\)/);
  assert.match(page, /await savePendingStoryJob\(currentPendingJob\)/);
  assert.match(page, /await savePendingStoryJob\(updatedPendingJob\)/);
  assert.match(page, /await savePendingStoryJob\(currentPendingJob\);[\s\S]*?requireActiveStoryPlanning\(\);/);
  assert.match(page, /await savePendingStoryJob\(updatedPendingJob\);[\s\S]*?requireActiveStoryPlanning\(\);/);
  assert.match(page, /await saveStoredStory\(initialRecord\);[\s\S]*?await clearPendingStoryJob\(startRequestId\);[\s\S]*?setView\("book"\)/);
  assert.match(storage, /export type PendingStoryJob = \{/);
  assert.match(storage, /export async function loadPendingStoryJob\(\)/);
  assert.match(storage, /export function savePendingStoryJob\(job: PendingStoryJob\)/);
  assert.match(storage, /export async function clearPendingStoryJob\(expectedRequestId\?: string\)/);
  assert.match(statusRoute, /export async function POST/);
  assert.match(statusRoute, /export async function DELETE/);
  assert.match(
    page,
    /fetchWithTimeout\("\/api\/generate-page-image", \{[\s\S]*?\n\s*\}, PAGE_ART_TIMEOUT_MS, controller\);/,
  );
});

test("recovers after phone sleep or reload without passively cancelling paid story work", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");

  assert.match(page, /const createStory = async \(resumeJob\?: PendingStoryJob(?:, [^)]*)?\) =>/);
  assert.match(page, /if \(currentPendingJob\.jobToken\) \{[\s\S]*?status: "in_progress",[\s\S]*?jobToken: currentPendingJob\.jobToken/);
  assert.match(page, /loadPendingStoryJob\(\)\.catch/);
  assert.match(page, /if \(pending\) \{[\s\S]*?resumePendingStoryRef\.current\(pending\)/);
  assert.match(page, /Your unfinished story is saved here; tap continue when the phone is awake and online/);
  assert.match(page, /window\.addEventListener\("pageshow", resumeWhenReady\)/);
  assert.match(page, /window\.addEventListener\("online", resumeWhenReady\)/);
  assert.match(page, /document\.addEventListener\("visibilitychange", resumeWhenReady\)/);
  assert.doesNotMatch(page, /addEventListener\("pagehide"/);

  const explicitCancel = page.match(/const cancelStoryPlanning = \(\) => \{([\s\S]*?)\n  \};/)?.[1];
  assert.ok(explicitCancel);
  assert.match(explicitCancel, /storyPlanningRun\.current \+= 1/);
  assert.match(explicitCancel, /if \(jobToken\) \{[\s\S]*?cancelBackgroundStoryJob\(jobToken\)/);
  assert.match(explicitCancel, /if \(pending\?\.requestId\) void clearPendingStoryJob\(pending\.requestId\)/);
  assert.match(explicitCancel, /\} else if \(pending\) \{[\s\S]*?setPendingStoryJob\(pending\)/);
  assert.match(
    page,
    /const pending = pendingStoryJobRef\.current;[\s\S]*?if \(pending && !pending\.jobToken\) \{[\s\S]*?Tap Continue to finish it[\s\S]*?return;[\s\S]*?const prepared = await prepareDrawing\(file\);/,
  );
  // Leaving the local progress view keeps its durable background work alive;
  // the public writer still explicitly labels the action that cancels its pass.
  assert.match(page, /localPreparation \? "Back to Tonight" : pendingStoryJob\?\.jobToken \? "Cancel story and go back" : "Back to studio"/);
  assert.match(page, /Your Mac keeps working and saves the finished book automatically/);

  const passiveCleanup = page.match(
    /useEffect\(\(\) => \(\) => \{([\s\S]*?)\n  \}, \[cancelArtRequests, stopReading\]\);/,
  )?.[1];
  assert.ok(passiveCleanup);
  assert.doesNotMatch(passiveCleanup, /cancelBackgroundStoryJob|clearPendingStoryJob/);
  assert.match(passiveCleanup, /storyPlanningRun\.current \+= 1/);
  assert.match(passiveCleanup, /cancelRequest\(storyPlanController\.current\)/);
});

test("matches completed work to its originating request and keeps stale art out of the current draft", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const storage = await readFile(new URL("../app/story-storage.ts", import.meta.url), "utf8");
  const selectDrawingSource = page.slice(
    page.indexOf("const selectDrawing = async"),
    page.indexOf("const handleDrawing ="),
  );

  assert.match(storage, /export type StoredStory = StoryDesignMetadata & \{[\s\S]*?sourceRequestId\?: string;/);
  assert.match(page, /const initialRecord: StoredStory = \{\s*\.\.\.storyDesignMetadata\(result\),[\s\S]*?sourceRequestId: startRequestId,/);
  assert.match(page, /storyDesignRef\.current = storyDesignMetadata\(story\)/);
  assert.match(page, /const record: StoredStory = \{\s*\.\.\.storyDesignRef\.current,/);
  assert.doesNotMatch(selectDrawingSource, /result\.retellTest/);
  assert.match(selectDrawingSource, /storyRetellTestRef\.current = undefined;/);
  assert.match(page, /storySourceRequestIdRef\.current = startRequestId;\s*storyRetellTestRef\.current = result\.retellTest;/);
  assert.match(page, /const record: StoredStory = \{[\s\S]*?retellTest: storyRetellTestRef\.current,/);
  assert.match(page, /storyRetellTestRef\.current = story\.retellTest;/);
  assert.match(page, /storySourceRequestIdRef\.current = story\.sourceRequestId \?\? "";/);
  assert.match(page, /story && pending && story\.sourceRequestId === pending\.requestId/);
  assert.doesNotMatch(page, /story\.updatedAt >= pending\.updatedAt/);

  assert.match(page, /const storyIdAtCompletion = activeStoryIdRef\.current;/);
  assert.match(page, /const storyLocationAtCompletion = activeStoryLocationRef\.current;/);
  assert.match(
    page,
    /await saveStoredStory\(record\);[\s\S]*?activeStoryLocationRef\.current === "current"[\s\S]*?activeStoryIdRef\.current === record\.id[\s\S]*?\) setSavedStory\(record\);/,
  );
  assert.match(
    page,
    /activeStoryLocationRef\.current = "archive";[\s\S]*?await archiveStoredStory\(record\);/,
  );
});

test("supports a resumable bedtime reader with anchored background art", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const storage = await readFile(new URL("../app/story-storage.ts", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  const layout = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");
  const storyStart = await readFile(new URL("../app/story-start.ts", import.meta.url), "utf8");

  assert.match(page, /\.\.\.storyInputFields\(currentPendingJob\)/);
  assert.match(storyStart, /artReferenceDataUrl: job\.artDrawingDataUrl/);
  assert.match(storyStart, /if \(job\.storyMode === "sam-adventure"\) return \{ storyMode: "sam-adventure" as const \}/);
  assert.match(page, /pageOneAnchorDataUrl, pageOneAnchorToken/);
  assert.match(
    page,
    /partialPages\[0\]\?\.image[\s\S]*?partialPageOneAnchorToken: pageOneAnchorTokenRef\.current/,
  );
  assert.match(
    page,
    /const discardPendingStory = async \(\) => \{[\s\S]*?pageOneAnchorTokenRef\.current = "";[\s\S]*?setPageOneAnchorToken\(""\);/,
  );
  // Seven slots finish the final pass in one wave: pages 1 and 2 are already
  // painted from the provisional pass while prose is still streaming.
  assert.match(page, /const PAGE_ART_CONCURRENCY = 7;/);
  assert.match(page, /artRequests\.current\.size >= PAGE_ART_CONCURRENCY/);
  assert.match(page, /PAGE_ART_CONCURRENCY - artRequests\.current\.size/);
  // A transient page-art failure repaints itself once; a spent allowance or a
  // rejected plan does not.
  assert.match(page, /class PageArtPermanentError extends Error/);
  assert.match(page, /artAutoRetried\.current\.add\(index\)/);
  assert.match(page, /artAutoRetried\.current\.clear\(\)/);
  assert.match(page, /if \(artControllers\.current\.get\(index\) === controller\) \{[\s\S]*?artRequests\.current\.delete\(index\)/);
  assert.match(page, /loadStoredStory\(\)/);
  assert.match(page, /saveStoredStory\(record\)/);
  assert.match(page, /storyPersistenceRun/);
  assert.match(page, /aria-live="polite" aria-atomic="true"/);
  assert.match(page, /Screen Wake Lock permission/);
  assert.match(page, /if \(view !== "book" && view !== "making"\) return;/);
  assert.match(page, /requestPending/);
  assert.match(page, /nextLock\.addEventListener\?\.\("release"/);
  assert.match(page, /onTouchStart=\{handleTouchStart\}/);
  assert.match(page, /Read from here/);
  assert.match(page, /A fresh adventure/);
  assert.match(page, /Sam’s adventure map/);
  assert.match(page, /interests: storyInterests/);
  assert.match(storage, /writeQueue = writeQueue[\s\S]*?store.delete/);
  assert.match(storage, /expectedStoryId && current.id !== expectedStoryId/);
  assert.match(layout, /nightModeBootstrap/);
  assert.match(layout, /suppressHydrationWarning/);
  assert.match(styles, /html.storygen-night/);
  assert.match(styles, /reader-controls .turn-button/);
  assert.doesNotMatch(page, /sam-character-reference\.webp/);
  assert.match(storage, /indexedDB\.open/);
  assert.match(storage, /transaction\.oncomplete = \(\) => resolve\(result\)/);
  assert.match(storage, /if \(story\.expiresAt > Date\.now\(\)\) return story;/);
  assert.match(storage, /const scrubbedStory = scrubExpiredArtPass\(story\)/);
  assert.match(storage, /drawingDataUrl: "",[\s\S]*?artToken: "",[\s\S]*?pageOneAnchorToken: ""/);
  assert.doesNotMatch(storage, /story\.version !== 1 \|\| story\.expiresAt <= Date\.now\(\)/);
  assert.match(page, /if \(!savedStory\.artToken && !savedStory\.drawingDataUrl\) return;/);
  assert.match(page, /void loadStoredStory\(\)[\s\S]*?setSavedStory\(remainingStory\)/);
  assert.doesNotMatch(page, /clearExpiredStory/);
  assert.match(page, /story\.pages\.some[\s\S]*?!storyPage\.image[\s\S]*?openStoredStoryRef\.current\(story, "current"\)/);
  assert.match(page, /if \(!documentVisible \|\| !storyUsesDrawing/);
  assert.match(styles, /\.night-mode/);
  assert.match(styles, /\.page-dots button,[\s\S]*?\.page-dots button\.active \{[\s\S]*?width: 44px;[\s\S]*?height: 44px;/);
  assert.match(storage, /readingLevel\?: "age-6" \| "age-7-9"/);
  assert.match(storage, /const ARCHIVE_KEY_PREFIX = "archive:"/);
  assert.match(storage, /const ARCHIVE_SUMMARY_KEY_PREFIX = "archive-summary:"/);
  assert.match(storage, /export const MAX_ARCHIVED_STORIES = 20/);
  assert.match(storage, /export async function archiveStoredStory/);
  assert.match(storage, /export async function saveArchivedStory/);
  assert.match(storage, /export async function removeArchivedStory/);
  assert.match(storage, /This picture wasn’t finished before its art pass ended/);
  assert.match(storage, /drawingDataUrl: shouldScrubArtPass \? ""/);
  assert.match(styles, /\.intensity-grid/);
  assert.match(styles, /min-height: 100dvh/);
  assert.match(styles, /\.recipe-row p \{[\s\S]*?min-width: 0/);
  assert.match(styles, /\.sample-link-row/);
  assert.match(styles, /\.story-shelf/);
  assert.match(styles, /\.shelf-save-button/);
});

test("keeps completed story illustrations free of decorative overlays", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

  assert.match(page, /<img className="fresh-page-art" src=\{current\.image\} alt=\{current\.alt\}/);
  assert.doesNotMatch(page, /Fresh illustration · page/);
  assert.doesNotMatch(page, /<b>Inspired by:<\/b>/);
  assert.doesNotMatch(page, /generated-scenario-icon|fresh-art-badge|drawing-summary/);
  assert.doesNotMatch(styles, /\.generated-scenario-icon|\.fresh-art-badge|\.drawing-summary/);
});

test("uses shared book-first studio tokens and automatic evening-and-overnight night mode", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  const layout = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");

  assert.match(layout, /var hour=new Date\(\)\.getHours\(\);var night=hour>=18\|\|hour<6/);
  assert.match(page, /const currentHour = new Date\(\)\.getHours\(\);[\s\S]*?currentHour >= 18 \|\| currentHour < 6/);
  assert.doesNotMatch(layout, /next\/font|Geist/);
  assert.doesNotMatch(styles, /--font-geist/);
  assert.match(styles, /--font-ui: "Avenir Next", Avenir, system-ui/);
  assert.doesNotMatch(layout, /Geist_Mono/);
  assert.doesNotMatch(styles, /\.drawing-sticker/);

  const typeTokens = [...styles.matchAll(/--type-(caption|small|body|lead|heading|display):/g)].map((match) => match[1]);
  assert.deepEqual([...new Set(typeTokens)].sort(), ["body", "caption", "display", "heading", "lead", "small"]);
  const radiusTokens = [...styles.matchAll(/--radius-([a-z-]+):/g)].map((match) => match[1]);
  assert.deepEqual([...new Set(radiusTokens)].sort(), ["paper", "pill", "standard"]);
  const shadowTokens = [...styles.matchAll(/--shadow-([a-z-]+):/g)].map((match) => match[1]);
  assert.deepEqual([...new Set(shadowTokens)].sort(), ["lifted", "resting"]);
  const rotationTokens = [...styles.matchAll(/--rotate-([a-z-]+):/g)].map((match) => match[1]);
  assert.deepEqual([...new Set(rotationTokens)].sort(), ["gentle", "playful"]);

  const radiusUses = [...styles.matchAll(/border-radius:\s*([^;]+);/g)].map((match) => match[1].trim());
  assert.ok(radiusUses.length > 0);
  assert.ok(radiusUses.every((value) => /^var\(--radius-(?:paper|standard|pill)\)$/.test(value)));
  const shadowUses = [...styles.matchAll(/box-shadow:\s*([^;]+);/g)].map((match) => match[1].trim());
  assert.ok(shadowUses.length > 0);
  assert.ok(shadowUses.every((value) => /^var\(--shadow-(?:resting|lifted)\)$/.test(value)));
  const rotationUses = [...styles.matchAll(/rotate\((var\([^)]+\)|[^)]+)\)/g)].map((match) => match[1]);
  assert.ok(rotationUses.length > 0);
  // Disclosure chevrons flip by 180 degrees; decorative rotations use shared tokens.
  assert.ok(rotationUses.every((value) => value === "180deg" || /--rotate-(?:gentle|playful)/.test(value)));

  assert.match(styles, /--font-display: Georgia/);
  assert.match(styles, /html\.storygen-night,[\s\S]*?--desk: #0c1727;[\s\S]*?--coral: #efbd72;[\s\S]*?--yellow: #e9d98c;[\s\S]*?--teal: #66b9b0;[\s\S]*?--blue: #93b7e7;[\s\S]*?--focus-ring: #e9d98c;/);
  assert.match(styles, /\.reader-controls \{[^}]*?position: fixed;[^}]*?bottom: 0;/);
  assert.match(page, /new ResizeObserver\(measureControls\)/);
  assert.match(styles, /padding:[^;]*?var\(--reader-dock-height/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?animation-duration: \.01ms !important;[\s\S]*?transition-duration: \.01ms !important;/);
});

test("shows real shelf covers and only appends a moral at mild intensity", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const storage = await readFile(new URL("../app/story-storage.ts", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

  assert.ok(page.indexOf('className="story-shelf"') < page.indexOf('className="sample-link-row"'));
  assert.match(page, /story\.coverImage \? <img src=\{story\.coverImage\} alt="" \/>/);
  assert.match(page, /<figcaption>\{story\.title\}<\/figcaption>/);
  assert.match(page, /libraryLoaded && !hasFamilyStories \? <section className="sample-band"/);
  assert.match(page, /<AppIcon icon=\{BookOpen\} \/>Read the sample/);
  assert.doesNotMatch(page, />STORYGEN</);
  assert.match(styles, /\.story-shelf-book > img,[^}]*?aspect-ratio: 3 \/ 2;[^}]*?object-fit: contain;/);
  assert.ok(page.indexOf('className="story-shelf"') < page.indexOf('className="adventure-map"'));
  assert.match(styles, /\.story-shelf-book figcaption \{[\s\S]*?var\(--font-display\)/);

  assert.match(page, /storyIsFinished \? <section className=\{`story-finish/);
  assert.match(page, /<h2>The End<\/h2>\{storyIntensity === "MILD" && storyMoral \? <p>\{storyMoral\}<\/p> : null\}/);
  assert.match(page, /safeEndingHook: storySafeEndingHook \|\| undefined/);
  assert.match(page, /entry\.safeEndingHook \? <p className="adventure-hook"/);
  assert.match(page, /story\.safeEndingHook \? <p className="shelf-story-hook"/);
  assert.match(page, /"Save to shelf"/);
  assert.match(page, />Read again<\/button>/);
  assert.match(page, />Good night<\/button>/);
  assert.doesNotMatch(page, /storyMoral \|\| SAMPLE_MORAL/);
  assert.match(page, /setStoryMoral\(story\.moral \?\? ""\)/);
  assert.match(page, /moral: result\.moral/);
  assert.match(page, /moral: storyMoral/);
  assert.match(page, /async function createCoverThumbnail/);
  assert.match(page, /480 \/ Math\.max\(image\.naturalWidth, image\.naturalHeight\)/);
  assert.match(page, /canvas\.toDataURL\("image\/jpeg", 0\.76\)/);
  assert.match(page, /coverImage: storyCoverImage \|\| activeStory\[0\]\?\.image/);

  assert.match(storage, /moral\?: string/);
  assert.match(storage, /coverImage\?: string/);
  assert.match(storage, /coverImage: story\.coverImage \|\| story\.pages\[0\]\?\.image/);
  assert.match(storage, /moral: incoming\.moral \|\| existing\.moral/);
  assert.match(storage, /coverImage: incoming\.coverImage \|\| incoming\.pages\[0\]\?\.image \|\| existing\.coverImage \|\| existing\.pages\[0\]\?\.image/);
});

test("explains when the private OpenAI connection is missing", async () => {
  const response = await createBackgroundStoryResponse(
    new Request("http://localhost/api/generate-story", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        imageDataUrl: "data:image/jpeg;base64,AAAA",
        scenario: "city",
        badGuy: null,
      }),
    }),
    { apiKey: "" },
  );

  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /OpenAI connection/i);
});

test("stops paid story generation when the spending guard denies a request", async () => {
  let providerCalled = false;
  const response = await createBackgroundStoryResponse(
    new Request("http://localhost/api/generate-story", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        imageDataUrl: "data:image/jpeg;base64,AAAA",
        scenario: "city",
        badGuy: null,
      }),
    }),
    {
      apiKey: "test-key",
      claimGeneration: async () => ({ ok: false, status: 429, error: "Credit guard test", retryAfterSeconds: 60 }),
      fetchImpl: async () => { providerCalled = true; },
    },
  );

  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "60");
  assert.equal(providerCalled, false);
});




test("keeps the selected villain out of page one and creates a clean two-character anchor", async () => {
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const story = makeGeneratedStory("The Blue Loop Machine", {
    scenarioTitle: "Lantern City",
    worldId: "city",
    badGuyName: "The Road Ripper",
  });
  const artToken = await createArtToken({
    story,
    drawingHint: "Blue Loop Machine",
    drawingDataUrl,
    scenario: "city",
    badGuy: "patchwork-prowler",
  }, "test-key");
  let loadedBadGuy = "not-called";
  let imageRequest;

  const response = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ artToken, pageNumber: 1, drawingDataUrl }),
    }),
    {
      apiKey: "test-key",
      loadCanonicalReferences: async (selection) => {
        loadedBadGuy = selection.badGuy;
        assert.equal(selection.worldId, "city");
        assert.equal(selection.pageNumber, 1);
        return makeCanonicalReferences();
      },
      fetchImpl: async (_input, init) => {
        imageRequest = init.body;
        return Response.json({ data: [{ b64_json: validWebpBase64 }] });
      },
    },
  );

  assert.equal(response.status, 200);
  assert.equal(loadedBadGuy, null);
  assert.equal(imageRequest.getAll("image[]").length, 4);
  assert.deepEqual(
    imageRequest.getAll("image[]").map((image) => image.name),
    [
      "storygen-style-anchor.webp",
      "sam-character-reference.webp",
      "sam-uploaded-creation.jpg",
      "world-city-page-1.webp",
    ],
  );
  const prompt = imageRequest.get("prompt");
  assert.match(prompt, /REQUIRED CAST — EXCLUSIVE/);
  assert.match(prompt, /complete allowed cast for this page is exactly: "Sam", "The Blue Loop Machine"/);
  assert.match(prompt, /PAGE-ONE ANCHOR CONTENT/);
  assert.match(prompt, /Child: Sam/);
  assert.match(prompt, /Creation: "The Blue Loop Machine"/);
  assert.match(prompt, /Setting: only the page-one setting described/);
  assert.match(prompt, /only two figures in this anchor image/);
  assert.match(prompt, /Do not add any other person, creature, face, silhouette, shadow figure/);
  assert.doesNotMatch(prompt, /The Road Ripper|canonical villain sheet/);
  assert.equal(prompt.includes(story.visualBible), false);
  assert.equal(typeof (await response.json()).pageOneAnchorToken, "string");
});

test("rejects a mislabeled provider image before returning or signing it", async () => {
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const story = makeGeneratedStory();
  const artToken = await createArtToken({
    story,
    drawingHint: "",
    drawingDataUrl,
    scenario: "city",
    badGuy: null,
  }, "test-key");
  const response = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ artToken, pageNumber: 1, drawingDataUrl }),
    }),
    {
      apiKey: "test-key",
      claimGeneration: async () => ({ ok: true }),
      loadCanonicalReferences: async () => makeCanonicalReferences(),
      fetchImpl: async () => Response.json({
        data: [{ b64_json: Buffer.from(`NOT-WEBP${"A".repeat(160)}`).toString("base64") }],
      }),
    },
  );

  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), {
    error: "This page’s artwork came back incomplete. Try painting it again.",
  });
});

test("keeps pages two and three anchored but free of villain references", async () => {
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const pageOneAnchorDataUrl = `data:image/webp;base64,${"D".repeat(160)}`;
  const story = makeGeneratedStory("The Blue Loop Machine", {
    scenarioTitle: "Lantern City",
    worldId: "city",
    badGuyName: "The Road Ripper",
  });
  const artToken = await createArtToken({
    story,
    drawingHint: "Blue Loop Machine",
    drawingDataUrl,
    scenario: "city",
    badGuy: "patchwork-prowler",
  }, "test-key");
  const pageOneAnchorToken = await createPageOneAnchorToken({
    artToken,
    imageDataUrl: pageOneAnchorDataUrl,
  }, "test-key");
  const loadedBadGuys = [];
  const requests = [];
  const options = {
    apiKey: "test-key",
    loadCanonicalReferences: async (selection) => {
      loadedBadGuys.push(selection.badGuy);
      return makeCanonicalReferences();
    },
    fetchImpl: async (_input, init) => {
      requests.push(init.body);
      return Response.json({ data: [{ b64_json: validWebpBase64 }] });
    },
  };

  for (const pageNumber of [2, 3]) {
    const response = await createPageImageResponse(
      new Request("http://localhost/api/generate-page-image", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          artToken,
          pageNumber,
          drawingDataUrl,
          pageOneAnchorDataUrl,
          pageOneAnchorToken,
        }),
      }),
      options,
    );
    assert.equal(response.status, 200);
  }

  assert.deepEqual(loadedBadGuys, [null, null]);
  for (const imageRequest of requests) {
    assert.deepEqual(
      imageRequest.getAll("image[]").map((image) => image.name),
      [
        "storygen-style-anchor.webp",
        "sam-character-reference.webp",
        "sam-uploaded-creation.jpg",
        `world-city-page-${requests.indexOf(imageRequest) + 2}.webp`,
        "page-one-consistency-reference.webp",
      ],
    );
    assert.doesNotMatch(imageRequest.get("prompt"), /The Road Ripper|canonical villain sheet/);
    assert.match(imageRequest.get("prompt"), /There is no villain on this page/);
    assert.match(imageRequest.get("prompt"), /signed page-one continuity anchor/);
  }
});

test("attaches the selected villain reference only when the signed page-six cast includes it", async () => {
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const pageOneAnchorDataUrl = `data:image/webp;base64,${"D".repeat(160)}`;
  const story = makeGeneratedStory("The Blue Loop Machine", {
    scenarioTitle: "Ribbon Sky",
    worldId: "sky",
    badGuyName: "The Storm Harrow",
  });
  const artToken = await createArtToken({
    story,
    drawingHint: "Blue Loop Machine",
    drawingDataUrl,
    scenario: "sky",
    badGuy: "cloud-crank",
  }, "test-key");
  const pageOneAnchorToken = await createPageOneAnchorToken({
    artToken,
    imageDataUrl: pageOneAnchorDataUrl,
  }, "test-key");
  let imageRequest;
  const fetchImpl = async (input, init) => {
    assert.equal(String(input), "https://api.openai.com/v1/images/edits");
    imageRequest = init.body;
    return Response.json({ data: [{ b64_json: validWebpBase64 }] });
  };
  const pageImageOptions = {
    apiKey: "test-key",
    fetchImpl,
    loadCanonicalReferences: async (selection) => {
      assert.equal(selection.badGuy, "cloud-crank");
      assert.equal(selection.worldId, "sky");
      return makeCanonicalReferences(true);
    },
  };

  const response = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        artToken,
        pageNumber: 6,
        drawingDataUrl,
        pageOneAnchorDataUrl,
        pageOneAnchorToken,
      }),
    }),
    pageImageOptions,
  );

  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.pageNumber, 6);
  assert.match(result.imageDataUrl, /^data:image\/webp;base64,/);
  assert.equal(imageRequest.get("model"), "gpt-image-2.6-sunburst");
  assert.equal(imageRequest.get("quality"), "high");
  assert.equal(imageRequest.getAll("image[]").length, 6);
  assert.match(imageRequest.get("prompt"), /completely fresh scene/i);
  assert.match(imageRequest.get("prompt"), /Sam must be clearly visible/i);
  assert.match(imageRequest.get("prompt"), /Blue Loop Machine/i);
  assert.match(imageRequest.get("prompt"), /Storm Harrow/i);
  assert.match(imageRequest.get("prompt"), /complete allowed cast for this page is exactly: "Sam", "The Blue Loop Machine", "The Storm Harrow"/i);
  assert.match(imageRequest.get("prompt"), /locked page outline includes them/i);
  assert.match(imageRequest.get("prompt"), /creation is not the villain/i);
  assert.match(imageRequest.get("prompt"), /Adventure page 6/i);
  assert.match(imageRequest.get("prompt"), /Ribbon Sky/i);
  assert.match(imageRequest.get("prompt"), /single fear peak/i);
  assert.match(imageRequest.get("prompt"), /most spooky and imposing/i);
  assert.match(imageRequest.get("prompt"), /visible safe space around Sam/i);
  assert.match(imageRequest.get("prompt"), /no physical contact, weapons, realistic horror, or threatening teeth/i);
  assert.match(imageRequest.get("prompt"), /signed page-one continuity anchor/i);
  assert.ok(imageRequest.get("prompt").includes(story.visualBible));
  for (const descriptor of story.creationDescriptors) assert.ok(imageRequest.get("prompt").includes(descriptor));
  assert.ok(imageRequest.get("prompt").includes(story.pages[5].mood));
  assert.match(imageRequest.get("prompt"), /Sam is a fictional six-year-old child with dark brown skin/);
  assert.doesNotMatch(JSON.stringify([...imageRequest.keys()]), /samReferenceDataUrl|villainReferenceDataUrl/);

  const resolutionResponse = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        artToken,
        pageNumber: 8,
        drawingDataUrl,
        pageOneAnchorDataUrl,
        pageOneAnchorToken,
      }),
    }),
    pageImageOptions,
  );
  assert.equal(resolutionResponse.status, 200);
  assert.match(imageRequest.get("prompt"), /Soften the villain’s posture, expression, lighting, and shadow/i);
  assert.doesNotMatch(imageRequest.get("prompt"), /single fear peak/i);
});

test("paints The Rift Burrower from its canonical sheet only on its page-four entrance", async () => {
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const pageOneAnchorDataUrl = `data:image/webp;base64,${"D".repeat(160)}`;
  const story = makeGeneratedStory("The Blue Loop Machine", {
    scenarioTitle: "Echo Caverns",
    worldId: "cave",
    badGuyName: "The Rift Burrower",
  });
  const artToken = await createArtToken({
    story,
    drawingHint: "Blue Loop Machine",
    drawingDataUrl,
    scenario: "cave",
    badGuy: "echo-mole",
  }, "test-key");
  const pageOneAnchorToken = await createPageOneAnchorToken({
    artToken,
    imageDataUrl: pageOneAnchorDataUrl,
  }, "test-key");
  let imageRequest;
  const response = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        artToken,
        pageNumber: 4,
        drawingDataUrl,
        pageOneAnchorDataUrl,
        pageOneAnchorToken,
      }),
    }),
    {
      apiKey: "test-key",
      loadCanonicalReferences: async (selection) => {
        assert.equal(selection.badGuy, "echo-mole");
        assert.equal(selection.worldId, "cave");
        return makeCanonicalReferences(true);
      },
      fetchImpl: async (_input, init) => {
        imageRequest = init.body;
        return Response.json({ data: [{ b64_json: validWebpBase64 }] });
      },
    },
  );

  assert.equal(response.status, 200);
  assert.equal(imageRequest.getAll("image[]").length, 6);
  assert.match(imageRequest.get("prompt"), /The Rift Burrower:/);
  assert.match(imageRequest.get("prompt"), /bus-sized subterranean drill beast/);
  assert.match(imageRequest.get("prompt"), /rotating ochre square-toothed crown/);
  assert.match(imageRequest.get("prompt"), /City-bus-long/);
});

test("makes page-nine villain art match the signed redeemed cast", async () => {
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const pageOneAnchorDataUrl = `data:image/webp;base64,${"D".repeat(160)}`;

  async function paintPageNine(villainPages) {
    const story = makeGeneratedStory("The Blue Loop Machine", {
      scenarioTitle: "Lantern City",
      worldId: "city",
      badGuyName: "The Road Ripper",
      villainPages,
    });
    const artToken = await createArtToken({
      story,
      drawingHint: "Blue Loop Machine",
      drawingDataUrl,
      scenario: "city",
      badGuy: "patchwork-prowler",
    }, "test-key");
    const pageOneAnchorToken = await createPageOneAnchorToken({
      artToken,
      imageDataUrl: pageOneAnchorDataUrl,
    }, "test-key");
    let loadedBadGuy = "not-called";
    let imageRequest;
    const response = await createPageImageResponse(
      new Request("http://localhost/api/generate-page-image", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          artToken,
          pageNumber: 9,
          drawingDataUrl,
          pageOneAnchorDataUrl,
          pageOneAnchorToken,
        }),
      }),
      {
        apiKey: "test-key",
        loadCanonicalReferences: async (selection) => {
          loadedBadGuy = selection.badGuy;
          return makeCanonicalReferences(selection.badGuy !== null);
        },
        fetchImpl: async (_input, init) => {
          imageRequest = init.body;
          return Response.json({ data: [{ b64_json: validWebpBase64 }] });
        },
      },
    );
    assert.equal(response.status, 200);
    return { loadedBadGuy, imageRequest, story };
  }

  const redeemed = await paintPageNine([4, 5, 6, 7, 8, 9]);
  assert.equal(redeemed.loadedBadGuy, "patchwork-prowler");
  assert.equal(redeemed.imageRequest.getAll("image[]").length, 6);
  assert.match(redeemed.imageRequest.get("prompt"), /The Road Ripper/);
  assert.match(redeemed.imageRequest.get("prompt"), /Soften the villain’s posture/);

  const absent = await paintPageNine([4, 5, 6, 7, 8]);
  assert.equal(absent.loadedBadGuy, null);
  assert.equal(absent.imageRequest.getAll("image[]").length, 5);
  assert.doesNotMatch(absent.imageRequest.get("prompt"), /The Road Ripper|canonical villain sheet/);
  assert.doesNotMatch(absent.imageRequest.get("prompt"), /Soften the villain’s posture/);
  assert.equal(absent.imageRequest.get("prompt").includes(absent.story.visualBible), false);
});

test("ignores request-body cast tampering and follows only the signed page cast", async () => {
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const pageOneAnchorDataUrl = `data:image/webp;base64,${"D".repeat(160)}`;
  const story = makeGeneratedStory("The Blue Loop Machine", {
    scenarioTitle: "Lantern City",
    worldId: "city",
    badGuyName: "The Road Ripper",
  });
  const artToken = await createArtToken({
    story,
    drawingHint: "Blue Loop Machine",
    drawingDataUrl,
    scenario: "city",
    badGuy: "patchwork-prowler",
  }, "test-key");
  const pageOneAnchorToken = await createPageOneAnchorToken({
    artToken,
    imageDataUrl: pageOneAnchorDataUrl,
  }, "test-key");
  const loadedBadGuys = [];
  const requests = [];
  const options = {
    apiKey: "test-key",
    loadCanonicalReferences: async (selection) => {
      loadedBadGuys.push(selection.badGuy);
      return makeCanonicalReferences(selection.badGuy !== null);
    },
    fetchImpl: async (_input, init) => {
      requests.push(init.body);
      return Response.json({ data: [{ b64_json: validWebpBase64 }] });
    },
  };

  const addVillainResponse = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        artToken,
        pageNumber: 2,
        drawingDataUrl,
        pageOneAnchorDataUrl,
        pageOneAnchorToken,
        charactersPresent: ["Sam", "The Blue Loop Machine", "The Road Ripper"],
      }),
    }),
    options,
  );
  assert.equal(addVillainResponse.status, 200);

  const removeVillainResponse = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        artToken,
        pageNumber: 6,
        drawingDataUrl,
        pageOneAnchorDataUrl,
        pageOneAnchorToken,
        charactersPresent: ["Sam", "The Blue Loop Machine"],
      }),
    }),
    options,
  );
  assert.equal(removeVillainResponse.status, 200);

  assert.deepEqual(loadedBadGuys, [null, "patchwork-prowler"]);
  assert.equal(requests[0].getAll("image[]").length, 5);
  assert.doesNotMatch(requests[0].get("prompt"), /The Road Ripper/);
  assert.equal(requests[1].getAll("image[]").length, 6);
  assert.match(requests[1].get("prompt"), /The Road Ripper/);
});


test("creates a signed page-one anchor and requires it for every later page", async () => {
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const story = makeGeneratedStory();
  const artToken = await createArtToken({
    story,
    drawingHint: "",
    drawingDataUrl,
    scenario: "city",
    badGuy: null,
  }, "test-key");
  let providerCalls = 0;
  const fetchImpl = async () => {
    providerCalls += 1;
    return Response.json({ data: [{ b64_json: validWebpBase64 }] });
  };
  const baseOptions = {
    apiKey: "test-key",
    fetchImpl,
    loadCanonicalReferences: async () => makeCanonicalReferences(),
  };

  const pageOneResponse = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ artToken, pageNumber: 1, drawingDataUrl }),
    }),
    baseOptions,
  );
  assert.equal(pageOneResponse.status, 200);
  const pageOne = await pageOneResponse.json();
  assert.equal(typeof pageOne.pageOneAnchorToken, "string");

  const missingAnchorResponse = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ artToken, pageNumber: 2, drawingDataUrl }),
    }),
    baseOptions,
  );
  assert.equal(missingAnchorResponse.status, 400);
  assert.match((await missingAnchorResponse.json()).error, /page one/i);

  const mismatchedAnchorResponse = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        artToken,
        pageNumber: 2,
        drawingDataUrl,
        pageOneAnchorDataUrl: "data:image/webp;base64,DIFFERENT",
        pageOneAnchorToken: pageOne.pageOneAnchorToken,
      }),
    }),
    baseOptions,
  );
  assert.equal(mismatchedAnchorResponse.status, 403);
  assert.equal(providerCalls, 1);
});

test("retries only transient provider failures and makes at most two attempts", async () => {
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const story = makeGeneratedStory();
  const artToken = await createArtToken({
    story,
    drawingHint: "",
    drawingDataUrl,
    scenario: "city",
    badGuy: null,
  }, "test-key");
  const requestForPageOne = () => new Request("http://localhost/api/generate-page-image", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ artToken, pageNumber: 1, drawingDataUrl }),
  });

  let transientCalls = 0;
  const transientResponse = await createPageImageResponse(requestForPageOne(), {
    apiKey: "test-key",
    loadCanonicalReferences: async () => makeCanonicalReferences(),
    randomImpl: () => 0,
    sleepImpl: async () => {},
    fetchImpl: async () => {
      transientCalls += 1;
      if (transientCalls === 1) {
        return Response.json(
          { error: { code: "server_error", type: "server_error" } },
          { status: 500, headers: { "x-request-id": "req_transient" } },
        );
      }
      return Response.json({ data: [{ b64_json: validWebpBase64 }] });
    },
  });
  assert.equal(transientResponse.status, 200);
  assert.equal(transientCalls, 2);

  let userErrorCalls = 0;
  const userErrorResponse = await createPageImageResponse(requestForPageOne(), {
    apiKey: "test-key",
    loadCanonicalReferences: async () => makeCanonicalReferences(),
    sleepImpl: async () => {},
    fetchImpl: async () => {
      userErrorCalls += 1;
      return Response.json(
        { error: { code: "image_generation_user_error", type: "image_generation_user_error" } },
        { status: 500, headers: { "x-request-id": "req_user_error" } },
      );
    },
  });
  assert.equal(userErrorResponse.status, 502);
  assert.equal(userErrorCalls, 1);
  assert.equal((await userErrorResponse.json()).retryableArtwork, undefined);

  let uncertainCalls = 0;
  const uncertainResponse = await createPageImageResponse(requestForPageOne(), {
    apiKey: "test-key",
    loadCanonicalReferences: async () => makeCanonicalReferences(),
    sleepImpl: async () => {},
    fetchImpl: async () => {
      uncertainCalls++;
      return Response.json({ error: { code: "image_transport_uncertain" } }, { status: 502 });
    },
  });
  assert.equal(uncertainResponse.status, 502);
  assert.equal(uncertainCalls, 1, "a local 502 must not buy a duplicate image");
  assert.equal((await uncertainResponse.json()).retryableArtwork, undefined);
  for (const code of ["image_job_pending", "image_start_retryable"]) {
    let calls = 0;
    const pendingResponse = await createPageImageResponse(requestForPageOne(), {
      apiKey: "test-key", loadCanonicalReferences: async () => makeCanonicalReferences(),
      fetchImpl: async () => { calls++; return Response.json({ error: { code } }, { status: 502 }); },
    });
    assert.equal((await pendingResponse.json()).retryableArtwork, true);
    assert.equal(calls, 1, "a fresh spending claim is required before the bounded retry");
  }

  let quotaCalls = 0;
  const quotaResponse = await createPageImageResponse(requestForPageOne(), {
    apiKey: "test-key",
    loadCanonicalReferences: async () => makeCanonicalReferences(),
    sleepImpl: async () => {},
    fetchImpl: async () => {
      quotaCalls += 1;
      return Response.json(
        { error: { code: "insufficient_quota", type: "insufficient_quota" } },
        { status: 429 },
      );
    },
  });
  assert.equal(quotaResponse.status, 429);
  assert.equal(quotaCalls, 1);

  let throttledCalls = 0;
  const throttledResponse = await createPageImageResponse(requestForPageOne(), {
    apiKey: "test-key",
    loadCanonicalReferences: async () => makeCanonicalReferences(),
    randomImpl: () => 0,
    sleepImpl: async () => {},
    fetchImpl: async () => {
      throttledCalls += 1;
      return Response.json(
        { error: { code: "rate_limit_exceeded", type: "rate_limit_error" } },
        { status: 429 },
      );
    },
  });
  assert.equal(throttledResponse.status, 429);
  assert.equal(throttledCalls, 2);
});

test("cancels a page-art provider call at the server deadline without retrying", async () => {
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const story = makeGeneratedStory();
  const artToken = await createArtToken({
    story,
    drawingHint: "",
    drawingDataUrl,
    scenario: "city",
    badGuy: null,
  }, "test-key");
  let providerCalls = 0;
  const response = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ artToken, pageNumber: 1, drawingDataUrl }),
    }),
    {
      apiKey: "test-key",
      providerTimeoutMs: 10,
      loadCanonicalReferences: async () => makeCanonicalReferences(),
      fetchImpl: async (_input, init) => {
        providerCalls += 1;
        await new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
        });
      },
    },
  );
  assert.equal(response.status, 504);
  assert.match((await response.json()).error, /too long/i);
  assert.equal(providerCalls, 1);
});

test("keeps the page-art deadline active while reading the provider response body", async () => {
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const story = makeGeneratedStory();
  const artToken = await createArtToken({
    story,
    drawingHint: "",
    drawingDataUrl,
    scenario: "city",
    badGuy: null,
  }, "test-key");
  let providerCalls = 0;
  const response = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ artToken, pageNumber: 1, drawingDataUrl }),
    }),
    {
      apiKey: "test-key",
      providerTimeoutMs: 10,
      loadCanonicalReferences: async () => makeCanonicalReferences(),
      fetchImpl: async (_input, init) => {
        providerCalls += 1;
        return new Response(new ReadableStream({
          start(controller) {
            init.signal.addEventListener("abort", () => controller.error(new DOMException("Aborted", "AbortError")), { once: true });
          },
        }), { headers: { "content-type": "text/event-stream" } });
      },
    },
  );
  assert.equal(response.status, 504);
  assert.match((await response.json()).error, /too long/i);
  assert.equal(providerCalls, 1);
});

test("rejects page-art requests that do not match their signed story", async () => {
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const story = makeGeneratedStory();
  const artToken = await createArtToken({
    story,
    drawingHint: "",
    drawingDataUrl,
    scenario: "city",
    badGuy: null,
  }, "test-key");
  let called = false;

  const response = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        artToken,
        pageNumber: 1,
        drawingDataUrl: "data:image/jpeg;base64,DIFFERENT",
        samReferenceDataUrl: "data:image/webp;base64,BBBB",
      }),
    }),
    { apiKey: "test-key", fetchImpl: async () => { called = true; } },
  );

  assert.equal(response.status, 403);
  assert.equal(called, false);
});

test("does not consume a page-art claim when bundled references fail locally", async () => {
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const story = makeGeneratedStory();
  const artToken = await createArtToken({
    story,
    drawingHint: "",
    drawingDataUrl,
    scenario: "city",
    badGuy: null,
  }, "test-key");
  let spendingClaimed = false;
  let providerCalled = false;

  const response = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ artToken, pageNumber: 1, drawingDataUrl }),
    }),
    {
      apiKey: "test-key",
      claimGeneration: async () => {
        spendingClaimed = true;
        return { ok: true };
      },
      loadCanonicalReferences: async () => {
        throw new Error("bundled reference unavailable");
      },
      fetchImpl: async () => {
        providerCalled = true;
        return Response.json({ data: [{ b64_json: validWebpBase64 }] });
      },
    },
  );

  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /references are unavailable/i);
  assert.equal(spendingClaimed, false);
  assert.equal(providerCalled, false);
});

test("stops paid page artwork when the spending guard denies a valid art pass", async () => {
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const story = makeGeneratedStory();
  const artToken = await createArtToken({
    story,
    drawingHint: "",
    drawingDataUrl,
    scenario: "city",
    badGuy: null,
  }, "test-key");
  let referencesLoaded = false;
  let providerCalled = false;
  const response = await createPageImageResponse(
    new Request("http://localhost/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ artToken, pageNumber: 1, drawingDataUrl }),
    }),
    {
      apiKey: "test-key",
      claimGeneration: async () => ({ ok: false, status: 429, error: "Credit guard test", retryAfterSeconds: 90, reason: "page-global" }),
      loadCanonicalReferences: async () => { referencesLoaded = true; return makeCanonicalReferences(); },
      fetchImpl: async () => { providerCalled = true; },
    },
  );

  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "90");
  assert.deepEqual(await response.json(), {
    error: "Credit guard test",
    limitReason: "page-global",
    retryAfterSeconds: 90,
  });
  assert.equal(referencesLoaded, true);
  assert.equal(providerCalled, false);
});

test("explains when the configured OpenAI account has no API quota", async () => {
  const fetchImpl = async () => Response.json(
    {
      error: {
        type: "insufficient_quota",
        code: "insufficient_quota",
        message: "You exceeded your current quota, please check your plan and billing details.",
      },
    },
    { status: 429 },
  );

  const response = await createBackgroundStoryResponse(
    new Request("http://localhost/api/generate-story", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        imageDataUrl: "data:image/jpeg;base64,AAAA",
        scenario: "city",
        badGuy: null,
      }),
    }),
    { apiKey: "test-key", fetchImpl },
  );

  assert.equal(response.status, 429);
  assert.match((await response.json()).error, /no API credits/i);
});
