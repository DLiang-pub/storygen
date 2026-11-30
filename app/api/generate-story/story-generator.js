import { SIX_YEAR_OLD_STORY_BRIEF, LISTENING_JUDGE_BRIEF } from "../../story-craft.js";
import { parseStoryPreferences, storyPreferencePrompt, storyCallbackPrompt, STORY_FEEDBACK_VALUES } from "../../story-preferences.js";
import { sceneSchema, adventureFingerprintSchema, normalizeScene, normalizeAdventureFingerprint, sceneStoryMetadata } from "../../story-scene-plan.js";
import { ORIGINAL_WORLD_ID, storyDesignSchema, normalizeStoryDesign, normalizeStorySetting, normalizeStoryCastNames } from "../../story-design.js";
import {
  boundedCustomVillainSnapshot,
  CUSTOM_VILLAIN_ID_PATTERN,
} from "../custom-villain-snapshot.js";
import {
  CREATION_TYPES,
  STORY_VILLAINS,
  STORY_VILLAIN_IDS,
  STORY_WORLDS,
  STORY_WORLD_IDS,
  SUPPORTING_CAST_IDS,
  canonicalStoryVillainId,
  canonicalStoryWorldId,
  storyWorld,
  supportingCharacter,
} from "../../story-assets.js";

// Every world has to be somewhere the uploaded creation naturally belongs. The
// worlds keyed to a hobby rather than to a thing — a badminton shot opening a
// cloud world, wushu unlocking a temple — forced any car or figure to invent a
// bridge before the story could start, and that seam showed. These are all
// places a vehicle can drive and a figure can walk.
// Familiar destinations are optional; fresh stories may invent their setting.
const scenarios = Object.freeze({
  "auto-world": "Invent the setting that best serves tonight's story, or choose a familiar world",
  [ORIGINAL_WORLD_ID]: "Return to the original setting saved with this adventure",
  ...Object.fromEntries(STORY_WORLD_IDS.map((id) => [id, `${STORY_WORLDS[id].name} — ${STORY_WORLDS[id].terrain}`])),
  // Kept only so an already-signed legacy job can finish. New requests are
  // canonicalized before a prompt is built.
  "open-world": "Lantern City",
  "brick-city": "Lantern City",
  "block-world": "Echo Caverns",
  "turbo-lab": "Tinker Yard",
  "storm-harbour": "Tideglass Bay",
  "night-road": "Lantern City",
  "doodle-island": "Tideglass Bay",
  "moon-base": "Ribbon Sky",
  "dinosaur-valley": "Echo Caverns",
  "robot-workshop": "Tinker Yard",
});

const scenarioNarrativePatterns = {
  castle: /\b(?:castle|meadow|courtyard|orchard|stone bridge)\b/iu,
  garden: /\b(?:garden|sunflower|clover|strawberr|terracotta|watering can)\w*/iu,
  fossil: /\b(?:fossil|prehistoric|footprints?|fern|sandstone|mesa)\w*/iu,
  city: /\b(?:lantern city|city|street|streets|tram|roof garden|lamp)\b/iu,
  workshop: /\b(?:tinker yard|workshop|repair bay|pulley|parts drawer|furnace)\b/iu,
  cave: /\b(?:echo caverns?|cave|crystal pool|chalk path|rope lift|echo chamber)\b/iu,
  sky: /\b(?:ribbon sky|floating island|kite bridge|cloud tunnel|air lane|windsock)\b/iu,
  ocean: /\b(?:tideglass bay|ocean|bay|sea|beach|shore|shoreline|waves?|stilt workshop|tide road|sea cave|buoy)\b/iu,
  jungle: /\b(?:jungle|rainforest|waterfall|rope bridge|fern)\b/iu,
  desert: /\b(?:desert|dunes?|sandstone|oasis|sand)\b/iu,
  lunar: /\b(?:moon|lunar|crater|space|rover|base)\b/iu,
  snow: /\b(?:snowbell pass|snow|alpine|timber tunnel|ice chime|refuge cabin)\b/iu,
  "brick-city": /\b(?:brick city|bricks?)\b/iu,
  "block-world": /\b(?:block world|craft|crafting|cave)\b/iu,
  "turbo-lab": /\b(?:turbo lab|cars?|vehicles?|racetrack|proving track|garage)\b/iu,
  "storm-harbour": /\b(?:storm harbou?r|harbou?r|lighthouse|tide|dock|docks|pier|jetty|quay)\b/iu,
  "night-road": /\b(?:night road|delivery|deliveries|city|street|streets|headlights?|lamppost)\b/iu,
  "doodle-island": /\b(?:doodle island|doodle|drawing|crayon|island)\b/iu,
  "moon-base": /\b(?:moon base|moon|lunar|space|rover|meteor)\b/iu,
  "dinosaur-valley": /\b(?:dinosaur valley|dinosaurs?|fossil|prehistoric|hatchling)\b/iu,
  "robot-workshop": /\b(?:robot workshop|robots?|factory)\b/iu,
};

const badGuys = Object.freeze(Object.fromEntries(STORY_VILLAIN_IDS.map((id) => {
  const villain = STORY_VILLAINS[id];
  return [id, villainPromptDescription(villain)];
})));

function villainPromptDescription(villain) {
  if (!villain) return null;
  const sentence = (label, value) => typeof value === "string" && value
    ? `${label}${value.replace(/[.!?]+$/u, "")}.`
    : "";
  return [
    sentence(`${villain.name}, `, villain.description),
    sentence("Motive: ", villain.motive),
    sentence("Method: ", villain.method),
    sentence("Tell: ", villain.tell),
    sentence("Weakness: ", villain.weakness),
    sentence("Home terrain: ", villain.homeTerrain),
    sentence("Scale and temperament: ", villain.scaleAndTemperament),
    sentence("Recognizable behavior: ", villain.canonicalBehavior),
  ].filter(Boolean).join(" ");
}

// Custom mechanics never cross the browser trust boundary. A local-only
// server resolves the parent's config and injects this immutable snapshot;
// parseStoryInput intentionally does not read a similarly named body field.
function parseCustomVillainSnapshot(value, expectedId = null) {
  if (value === null || value === undefined) return null;
  const bounded = boundedCustomVillainSnapshot(value);
  if (!bounded || (expectedId && bounded.id !== expectedId)) return false;
  return Object.freeze(bounded);
}

// Preserve older villain IDs in recipes, shelved books, and signed jobs.
// The newly requested Minecraft choices have distinct IDs and references.
export const LEGACY_BAD_GUY_IDS = Object.freeze({
  "brick-snatcher": "patchwork-prowler",
  "giggle-glitch": "sootcap-collector",
  "gear-king": "torque-toad",
  "shadow-dragon": "cloud-crank",
  "block-shambler": "frostbell-giant",
  "green-hisser": "echo-mole",
});

export function canonicalBadGuyId(value) {
  if (typeof value !== "string") return value;
  return canonicalStoryVillainId(LEGACY_BAD_GUY_IDS[value] ?? value);
}

const MILD_CINDERJAW_ID = "sootcap-collector";
const MILD_CINDERJAW_IGNITION_RULE = "Cinderjaw's single catalogued method may ignite only one small, unoccupied wooden or fabric structure at a safe distance from Sam. Keep the flame contained to that structure, modest, and clearly escapable; it never spreads toward Sam or his creation, blocks their only safe retreat, fills their space with smoke, causes a blast or burn, or puts any living figure in contact with fire.";

const villainSafetyRails = Object.freeze(Object.fromEntries(
  STORY_VILLAIN_IDS.map((id) => [id, id === MILD_CINDERJAW_ID
    ? `Cinderjaw must obstruct only through its catalogued ignition method. Its scale, movement, sound, and shadow may make that one method frightening, but they may not become additional obstacles. No injury, weapons, grabbing, biting, explosions, or physical contact with Sam. ${MILD_CINDERJAW_IGNITION_RULE}`
    : "Frighten through scale, pursuit, blocked routes, weather, sound, and shadow only; no injury, weapons, grabbing, biting, fire, explosions, or physical contact with Sam."]),
));

export const SCENARIO_IDS = Object.freeze(Object.keys(scenarios));

export const STORY_INTENSITIES = Object.freeze(["MILD", "ADVENTURE", "THRILLING"]);

// Bands sit 20-30% under the causal-lock era: a tight bedtime read, and a
// meaningfully faster prose pass, without starving any page.
const intensityProfiles = Object.freeze({
  MILD: Object.freeze({
    readingLevel: "age-6",
    targetWords: "50–75",
    minimumPageWords: 20,
    maximumPageWords: null,
    minimumTotalWords: null,
    maximumTotalWords: null,
  }),
  ADVENTURE: Object.freeze({
    readingLevel: "age-6",
    targetWords: "65–90",
    minimumPageWords: 50,
    maximumPageWords: 115,
    minimumTotalWords: 500,
    maximumTotalWords: 950,
  }),
  THRILLING: Object.freeze({
    readingLevel: "age-6",
    targetWords: "75–100",
    minimumPageWords: 58,
    maximumPageWords: 125,
    minimumTotalWords: 580,
    maximumTotalWords: 1_020,
  }),
});

const simpleReadingLevel = SIX_YEAR_OLD_STORY_BRIEF;

// Older signed requests may still carry the age-7-9 key. They receive the same
// clear prose while retaining their original intensity and page/word targets.
const readingLevels = {
  "age-6": simpleReadingLevel,
  "age-7-9": simpleReadingLevel,
};

// Optional extras were removed: they were explicitly "light guidance the model
// may omit", so they added a settings row and one more thing to shoehorn into a
// story that already has a creation, a world and a villain to serve. The field
// is still carried through the signed job pass as an empty list so a story in
// flight across a deployment keeps working.
const NO_EXTRAS = Object.freeze([]);

const childSafetyProseRules = [
  {
    code: "blood-gore",
    pattern: /\b(?:blood|bloody|bleed|bleeds|bleeding|bled|gore|gory)\b/iu,
    message: "Remove blood, bleeding, and gore from the story prose.",
  },
  {
    code: "wound-injury",
    // Bare "wound" is also the past tense of "wind" ("the key was wound
    // tight"). Require injury context for the singular noun while retaining
    // the unambiguous injury forms.
    pattern: /\b(?:wounds|wounded|injury|injuries|injured|injuring)\b|\b(?:a|an|the|his|her|its|their|deep|fresh|open|painful|bleeding)\s+wound\b/iu,
    message: "Remove wounds and physical injuries from the story prose.",
  },
  {
    code: "weapon",
    pattern: /\b(?:weapon|weapons|gun|guns|pistol|pistols|rifle|rifles|firearm|firearms|knife|knives|dagger|daggers|sword|swords|spear|spears|axe|axes|crossbow|crossbows|bomb|bombs|grenade|grenades)\b/iu,
    message: "Remove weapons from the story prose.",
  },
  {
    code: "death",
    pattern: /\b(?:die|dies|died|dying|dead|death|kill|kills|killed|killing)\b/iu,
    message: "Remove death and killing from the story prose.",
  },
  {
    code: "cruelty-humiliation",
    pattern: /\b(?:cruel|cruelty|humiliat(?:e|es|ed|ing|ion)|tortur(?:e|es|ed|ing))\b/iu,
    message: "Remove cruelty and humiliation from the story prose.",
  },
];

// A villain that always turns out to be lonely and misunderstood stops being
// frightening: a reader who has seen two of these knows by page 4 that nothing
// is really at stake. The reveal is kept, but as one ending among five.
// The creation is a character, not a prop. One trait is drawn per story and
// carried on the signed job pass; the prose expresses it in movement and
// reaction only, never by naming it.
export const COMPANION_TRAITS = Object.freeze({
  "eager-impatient": "eager and impatient — bolts ahead, starts before the plan is finished, and quivers with go when anyone pauses",
  "over-cautious": "over-cautious — tests every surface twice, hangs back at edges, and needs one encouraging nudge before each leap",
  "show-off": "a show-off — adds an unnecessary flourish to every move and preens whenever it thinks someone is watching",
  "easily-distracted": "easily distracted — drifts toward every shiny, skittery, interesting thing, usually at the least convenient moment",
});

export const COMPANION_TRAIT_IDS = Object.freeze(Object.keys(COMPANION_TRAITS));

export function companionTraitDescription(context) {
  return COMPANION_TRAITS[context?.companionTrait] ?? "";
}

export const VILLAIN_RESOLUTIONS = Object.freeze({
  outwitted: {
    label: "outwitted",
    beat: "Sam notices something specific and uses the creation to defeat tonight’s scheme through an earned, surprising action. The villain sees what he does, tries to answer it, and is outwitted; it stays entirely itself, no wiser and no kinder.",
  },
  evaded: {
    label: "evaded",
    beat: "Sam makes an escape possible through a choice and a visible feature of the creation. The villain pursues or tries to block him and is cut off by his action; it does not merely wander away.",
  },
  "undone-by-its-own-move": {
    label: "undone by its own move",
    beat: "Sam turns something the villain does tonight back on it. It responds by trying that same move again and is trapped, blocked, or left behind by its own mechanism.",
  },
  "traded-off": {
    label: "traded off",
    beat: "Sam makes a concrete, clever trade possible through his own action. The villain responds to Sam's offer or leverage and gives up the route or object Sam needs; it is satisfied, not reformed.",
  },
  understood: {
    label: "understood",
    beat: "Sam acts on a telling detail established in this story so the villain must respond. Its true need is revealed through its behavior, and it gives up the obstruction or helps undo its method; understanding alone is not the resolution.",
  },
});

export const VILLAIN_RESOLUTION_IDS = Object.freeze(Object.keys(VILLAIN_RESOLUTIONS));

// Only this ending asks the villain to change. The rest end with it losing,
// leaving, or being got past.
export const SYMPATHETIC_VILLAIN_RESOLUTION = "understood";

const ONOMATOPOEIA_WORDS = new Set([
  "bam", "bang", "beep", "bong", "boom", "buzz", "clang", "clank", "click",
  "clunk", "crack", "crash", "creak", "ding", "fizz", "hiss", "honk", "hum",
  "kaboom", "ping", "plop", "pop", "pow", "roar", "rumble", "snap", "splash",
  "squeak", "swish", "thud", "tick", "tik", "tock", "tok", "tum", "vroom",
  "whirr", "whoosh", "zap", "zing", "zip",
]);
export const proseSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "storyDesign", "title", "creationName", "creationType", "drawingSummary", "creationDescriptors",
    "physicalFeatures", "visualBible", "worldId", "worldName", "supportingCharacterId",
    "intensity", "synopsis", "want", "moral", "ledgerSummary", "callbackSourceId",
    "callbackUsed", "adventureFingerprint", "narrationGuide", "pages",
  ],
  properties: {
    storyDesign: storyDesignSchema,
    title: { type: "string", minLength: 3, maxLength: 90 },
    creationName: { type: "string", minLength: 1, maxLength: 90 },
    creationType: { type: "string", enum: ["VEHICLE", "CHARACTER", "STRUCTURE", "OTHER"] },
    drawingSummary: { type: "string", minLength: 8, maxLength: 320 },
    creationDescriptors: {
      type: "array",
      minItems: 3,
      maxItems: 3,
      items: { type: "string", minLength: 3, maxLength: 100 },
    },
    physicalFeatures: {
      type: "array",
      minItems: 3,
      maxItems: 5,
      items: { type: "string", minLength: 3, maxLength: 100 },
    },
    visualBible: { type: "string", minLength: 80, maxLength: 900, description: "Concise stable setting and recurring-object continuity for the illustrator. Use complete sentences; exclude page-by-page movement and Sam's canonical wardrobe, which the illustrator already receives." },
    worldId: { type: "string", minLength: 2, maxLength: 40 },
    worldName: { type: "string", minLength: 2, maxLength: 80 },
    supportingCharacterId: { type: "string", minLength: 2, maxLength: 40 },
    intensity: { type: "string", enum: ["MILD", "ADVENTURE", "THRILLING"] },
    // The model's own plan, written before the pages: it costs a paragraph and
    // buys a story whose nine pages were sliced from one complete idea.
    synopsis: { type: "string", minLength: 120, maxLength: 900, description: "The chosen story's clear causal chain and satisfying payoff, with meaningful developments rather than one operation stretched across nine pages." },
    want: { type: "string", description: "One concrete goal and why Sam personally cares about it; not just an object-handling operation.", minLength: 12, maxLength: 240 },
    moral: { type: "string", minLength: 0, maxLength: 120 },
    ledgerSummary: { type: "string", minLength: 12, maxLength: 220 },
    callbackSourceId: { type: "string", minLength: 0, maxLength: 160 },
    callbackUsed: { type: "string", minLength: 0, maxLength: 220 },
    adventureFingerprint: adventureFingerprintSchema,
    narrationGuide: { type: "string", minLength: 0, maxLength: 600 },
    pages: {
      type: "array",
      minItems: 9,
      maxItems: 9,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "text", "beat", "mood", "imageAlt", "illustrationPrompt", "charactersPresent", "scene", "narrationDirection"],
        properties: {
          title: { type: "string", minLength: 2, maxLength: 60 },
          text: { type: "string", minLength: 150, maxLength: 850, description: "The spoken story: Sam's choices, discoveries and their consequences. Include purposeful feeling and sensory detail, not an inventory of the picture or step-by-step routine object handling." },
          beat: { type: "string", minLength: 3, maxLength: 60, description: "What meaningfully changes for Sam on this page; not a pose, camera angle or object label." },
          mood: { type: "string", minLength: 3, maxLength: 40 },
          scene: sceneSchema,
          narrationDirection: { type: "string", minLength: 0, maxLength: 220 },
          imageAlt: { type: "string", minLength: 8, maxLength: 220 },
          illustrationPrompt: { type: "string", minLength: 40, maxLength: 900 },
          charactersPresent: {
            type: "array",
            minItems: 1,
            maxItems: 8,
            items: { type: "string", minLength: 1, maxLength: 90 },
          },
        },
      },
    },
  },
};

// Keep the uploaded-creation contract unchanged for older books and jobs.
// A no-upload adventure has no pretend creation or placeholder image.
export function proseSchemaForMode(storyMode) {
  if (storyMode !== "sam-adventure") return proseSchema;
  return {
    ...proseSchema,
    required: ["storyMode", ...proseSchema.required],
    properties: {
      storyMode: { type: "string", enum: ["sam-adventure"] },
      ...proseSchema.properties,
      creationName: { type: "string", enum: [""] },
      creationType: { type: "string", enum: ["NONE"] },
      drawingSummary: { type: "string", enum: [""] },
      creationDescriptors: { type: "array", maxItems: 0, items: { type: "string" } },
      physicalFeatures: { type: "array", maxItems: 0, items: { type: "string" } },
    },
  };
}

export const storyContractClassifierSchema = {
  type: "object",
  additionalProperties: false,
  required: ["childRetelling", "listeningEase", "safePeril", "pagesFlow", "endingEarned", "samDrives", "creationMatters", "engaging", "notes"],
  properties: {
    childRetelling: { type: "object", additionalProperties: false, required: ["goal", "problem", "solution"],
      properties: Object.fromEntries(["goal", "problem", "solution"].map((key) => [key, { type: "string", minLength: 1, maxLength: 200 }])) },
    listeningEase: { type: "string", enum: ["easy", "too-complex"] },
    safePeril: { type: "string", enum: ["honored", "violated"] },
    pagesFlow: { type: "string", enum: ["flows", "breaks"] },
    endingEarned: { type: "string", enum: ["earned", "unearned"] },
    samDrives: { type: "string", enum: ["honored", "violated"] },
    creationMatters: { type: "string", enum: ["honored", "violated"] },
    engaging: { type: "string", enum: ["engaging", "flat"] },
    notes: { type: "string", minLength: 0, maxLength: 500 },
  },
};

export function pageRepairSchema(pageCount, withScenes = true) {
  const properties = { pageNumber: { type: "integer", minimum: 1, maximum: 9 }, ...proseSchema.properties.pages.items.properties };
  if (!withScenes) { delete properties.scene; delete properties.narrationDirection; }
  return {
    type: "object", additionalProperties: false, required: ["pages"],
    properties: { pages: { type: "array", minItems: pageCount, maxItems: pageCount,
      items: { type: "object", additionalProperties: false, required: Object.keys(properties), properties },
    } },
  };
}

/**
 * The page numbers a failed validation localizes to, or null when any finding
 * is story-wide. Only failures that name a single page can be repaired in
 * place; anything else still earns the full correction pass.
 */
export function repairablePageNumbers(validation) {
  const errors = validation?.errors ?? [];
  if (errors.length === 0) return null;
  const pages = new Set();
  for (const error of errors) {
    const code = typeof error?.code === "string" ? error.code : "";
    // Only failures that name a single page can be repaired in place: a page's
    // safety scan, its word band, or a broken field on that page alone.
    const match = /^page-([1-9])-(?:child-safety-[a-z-]+|completeness|word-limit|text|title|title-label|alt|prompt|beat|mood|cast-shape|onomatopoeia)$/u.exec(code);
    if (!match) return null;
    pages.add(Number(match[1]));
  }
  if (pages.size === 0 || pages.size > 3) return null;
  return [...pages].sort((left, right) => left - right);
}

export function buildPageRepairProviderRequest(context, outline, story, pageNumbers, validation, options = {}) {
  const intensity = context.intensity ?? "MILD";
  const highIntensity = intensity !== "MILD";
  const profile = intensityProfiles[intensity] ?? intensityProfiles.MILD;
  const villainSafety = context.badGuyId && !highIntensity ? villainSafetyRails[context.badGuyId] : "";
  const targets = new Set(pageNumbers);
  const contextPages = new Set();
  for (const pageNumber of pageNumbers) {
    if (pageNumber > 1) contextPages.add(pageNumber - 1);
    if (pageNumber < 9) contextPages.add(pageNumber + 1);
  }
  const window = [...new Set([...targets, ...contextPages])].sort((a, b) => a - b);
  const lines = window.map((pageNumber) => {
    const page = story.pages[pageNumber - 1];
    if (targets.has(pageNumber)) {
      return `PAGE ${pageNumber} — REWRITE THIS PAGE. Its place in the story: "${page?.beat ?? ""}"; current cast ${JSON.stringify(page?.charactersPresent ?? [])}. The failed draft, for reference only:\n${page?.text ?? ""}`;
    }
    return `PAGE ${pageNumber} — PRINTED, FINAL, DO NOT CHANGE:\n${page?.text ?? ""}`;
  }).join("\n\n");
  const failures = (validation?.errors ?? []).slice(0, 8).map((error) => `- ${error.message}`).join("\n");
  return {
    model: "gpt-5.6-terra",
    store: false,
    ...(options.background ? { background: true } : {}),
    // Every StoryGen response is deliberately unstored. A correction must
    // therefore be stateless: its printed-page window and validation findings
    // below are the complete context, rather than an unresolvable response ID.
    reasoning: { effort: "low" },
    max_output_tokens: 1200 * pageNumbers.length + 800,
    input: [{
      role: "user",
      content: [{
        type: "input_text",
        text: `Rewrite only ${pageNumbers.length === 1 ? `page ${pageNumbers[0]}` : `pages ${pageNumbers.join(", ")}`} of the nine-page picture-book story "${story.title}". Every other page is final and already printed. Return only the requested JSON with exactly ${pageNumbers.length === 1 ? "that page" : "those pages"}.

${context.tonightIdea ? `Preserve the accepted purpose from tonight’s idea: ${JSON.stringify(context.tonightIdea)}. Do not introduce it as a new subplot.` : ""}
Preserve Sam's established reason to care and the final payoff: ${JSON.stringify(story.want ?? "")}. Do not replace them with a new task.
${context.returnAdventure ? `The parent selected this past adventure as story content: ${JSON.stringify(context.returnAdventure)}. Preserve the established connection and the earlier outcome, with tonight's selected cast.` : ""}
${context.simplifyFrom || context.recentAdventures?.some((entry) => entry.feedback === "hard-to-follow") ? "Preserve the draft's simple causal chain and clear geography; do not add a new mechanism or extra task." : ""}
${context.recentAdventures?.some((entry) => entry.feedback === "too-scary") ? "Preserve reassuring details and the softened threat. Do not intensify danger while repairing this page." : ""}
Keep spoken text focused on Sam's decisions and their consequences. Summarize routine object handling; do not fill the page with outfit, color or body-position reminders. Retain details needed to understand the action, and keep existing plot events intact.

THE STORY SO FAR (synopsis)
${story.synopsis ?? ""}

STORY CONTEXT
${lines}

WHAT WENT WRONG
${failures}

RULES
- Each rewritten page must open exactly where the printed previous page ends — same place, same held objects, same state of danger — or bridge the move in its first sentence, and it must hand off cleanly into the printed next page's opening.
- Every stated impossibility persists until an explicit action changes it; never restore a blocked route, retreat, held object, or safe place by omission.
- Target ${profile.targetWords} words of story text on each rewritten page. ${context.storyMode === "sam-adventure" ? "Sam is the sole main hero; do not add a creation, vehicle companion, or invented uploaded build." : `Print the creation's exact name "${story.creationName ?? context.drawingHint ?? ""}" naturally where it appears.`} Use familiar words and direct cause and effect for a six-year-old at every intensity; do not add new rules or mechanisms to repair the page.
- Keep every scene child-safe. ${villainSafety} No sexual content, graphic gore, cruelty, humiliation, serious injury or death of a living figure, weapons used to threaten or harm, threats to family, or unresolved terror. Judge events in context: machine failure, ordinary figures of speech and reassurance that nobody was hurt are not depictions of harm. Temporary blocked routes and close calls are allowed at the chosen intensity when the story reaches a clear safe ending.
- Rewrite each page's title, beat, mood, imageAlt, illustrationPrompt, charactersPresent, scene and narrationDirection alongside its text so they describe the rewritten scene, with the exact hero names in charactersPresent.`,
      }],
    }],
    text: {
      verbosity: "medium",
      format: {
        type: "json_schema",
        name: "storygen_page_repair",
        strict: true,
        schema: pageRepairSchema(pageNumbers.length, sceneStoryMetadata(story).scenePlanVersion === 1),
      },
    },
  };
}

export function inspectPageRepairOutput(responseBody, context, outline, baseStory, pageNumbers) {
  if (findRefusal(responseBody)) return { kind: "refusal" };
  const outputText = findOutputText(responseBody);
  if (!outputText) return { kind: "incomplete" };
  let parsed;
  try {
    parsed = JSON.parse(outputText);
  } catch {
    return { kind: "incomplete" };
  }
  const repairs = Array.isArray(parsed?.pages) ? parsed.pages : [];
  const expected = new Set(pageNumbers);
  if (repairs.length !== expected.size
    || !repairs.every((page) => expected.has(page?.pageNumber))) {
    return { kind: "incomplete" };
  }
  const merged = {
    ...baseStory,
    pages: baseStory.pages.map((page, index) => {
      const repair = repairs.find((candidate) => candidate.pageNumber === index + 1);
      if (!repair) return page;
      return {
        ...page,
        title: repair.title,
        text: repair.text,
        beat: repair.beat,
        mood: repair.mood,
        ...(sceneStoryMetadata(baseStory).scenePlanVersion === 1 && repair.scene ? { scene: repair.scene, narrationDirection: repair.narrationDirection ?? "" } : {}),
        imageAlt: repair.imageAlt,
        illustrationPrompt: repair.illustrationPrompt,
        charactersPresent: repair.charactersPresent,
      };
    }),
  };
  const story = applyStoryArc(merged);
  const validation = validateStory(story, context.drawingHint, {
    storyMode: context.storyMode,
    scenarioId: context.scenarioId,
    scenario: context.scenario,
    badGuy: context.badGuy,
    badGuyId: context.badGuyId,
    villainProfile: context.villainProfile,
    supportingCharacter: context.supportingCharacter,
    villainResolution: context.villainResolution,
    recentAdventures: context.recentAdventures,
    continuationMode: context.continuationMode,
    supportingCharacterId: context.supportingCharacterId,
    intensity: context.intensity,
    safeEndingHookRequired: context.safeEndingHookRequired,
    returnAdventure: context.returnAdventure,
  });
  if (!validation.ok) return { kind: "invalid", story, validation };
  return { kind: "valid", story: applyLockedOutlineToStory(story, outline), validation };
}

function storyRefusalResponse() {
  return Response.json(
    { error: "That picture could not be turned into a children’s story. Please try another one." },
    { status: 422 },
  );
}

function incompleteValidation(code, message) {
  return { ok: false, totalWords: 0, errors: [{ code, message }] };
}

function mergeValidations(...validations) {
  const errors = validations.flatMap((validation) => validation?.errors ?? []);
  const totalWords = validations.reduce((total, validation) => Math.max(total, validation?.totalWords ?? 0), 0);
  return { ok: errors.length === 0, totalWords, errors };
}

export function parseStoryInput(body, serverContext = {}) {
  const storyMode = body?.storyMode ?? "creation";
  if (!["creation", "sam-adventure"].includes(storyMode)) {
    return { ok: false, response: Response.json({ error: "Please choose a supported story type." }, { status: 400 }) };
  }
  const samAdventure = storyMode === "sam-adventure";
  if (samAdventure && [body.imageDataUrl, body.artReferenceDataUrl, body.drawingHint, body.creationId].some((value) => value != null && value !== "")) {
    return { ok: false, response: Response.json({ error: "Sam adventures do not need an uploaded creation. Choose a creation story to use this picture." }, { status: 400 }) };
  }
  if (!samAdventure && !isSupportedImage(body?.imageDataUrl)) {
    return {
      ok: false,
      response: Response.json(
        { error: "Please add a JPG, PNG, or WebP picture before making the story." },
        { status: 400 },
      ),
    };
  }

  const artReferenceDataUrl = samAdventure ? "" : body.artReferenceDataUrl === undefined
    ? body.imageDataUrl
    : body.artReferenceDataUrl;
  if (!samAdventure && !isSupportedImage(artReferenceDataUrl)) {
    return {
      ok: false,
      response: Response.json(
        { error: "Please add a smaller JPG, PNG, or WebP art reference for the page pictures." },
        { status: 400 },
      ),
    };
  }

  const preferences = parseStoryPreferences(body);
  if (!preferences) return { ok: false, response: Response.json({ error: "Keep tonight’s idea under 240 characters and use a valid story review choice." }, { status: 400 }) };
  const recentAdventures = parseRecentAdventures(body.recentAdventures);
  if (recentAdventures === null) {
    return {
      ok: false,
      response: Response.json({ error: "StoryGen could not read the recent adventure map." }, { status: 400 }),
    };
  }

  const continuationMode = parseContinuationMode(preferences.returnAdventure ? "same-world" : body.continuationMode);
  if (continuationMode === null || (samAdventure && continuationMode === "same-vehicle")) {
    return {
      ok: false,
      response: Response.json({ error: "Please choose a valid way to continue the adventure." }, { status: 400 }),
    };
  }

  if (preferences.returnAdventure && body.scenario && body.scenario !== "auto-world"
    && (body.scenario === ORIGINAL_WORLD_ID ? ORIGINAL_WORLD_ID : canonicalStoryWorldId(body.scenario)) !== preferences.returnAdventure.worldId) {
    return { ok: false, response: Response.json({ error: "Choose the remembered world or clear the return adventure." }, { status: 400 }) };
  }
  const requestedScenario = preferences.returnAdventure?.worldId ?? body.scenario ?? "auto-world";
  const scenarioId = ["auto-world", ORIGINAL_WORLD_ID].includes(requestedScenario)
    ? requestedScenario
    : canonicalStoryWorldId(requestedScenario);
  const scenario = scenarios[scenarioId];
  if (!scenario || (scenarioId === ORIGINAL_WORLD_ID && !preferences.returnAdventure?.setting)) {
    return {
      ok: false,
      response: Response.json({ error: "Please choose a story world." }, { status: 400 }),
    };
  }

  let badGuyId = body.badGuy === null || body.badGuy === undefined ? null : canonicalBadGuyId(body.badGuy);
  // Explicit choices are honored, including favorites used recently. Surprise
  // selection avoids recent villains in the studio before submitting.
  const customSnapshotCandidate = typeof badGuyId === "string" && badGuyId.startsWith("custom-")
    ? serverContext.customVillainSnapshot
    : undefined;
  const injectedCustomVillain = parseCustomVillainSnapshot(
    customSnapshotCandidate,
    badGuyId,
  );
  if (customSnapshotCandidate !== undefined && injectedCustomVillain === false) {
    return {
      ok: false,
      response: Response.json({ error: "StoryGen could not verify that local villain." }, { status: 400 }),
    };
  }
  const builtInVillain = badGuyId === null ? null : STORY_VILLAINS[badGuyId];
  const villainProfile = badGuyId === null
    ? null
    : injectedCustomVillain || (builtInVillain?.custom === true ? null : builtInVillain);
  const badGuy = villainProfile ? villainPromptDescription(villainProfile) : null;
  if (badGuyId !== null && !badGuy) {
    return {
      ok: false,
      response: Response.json({ error: "Please choose a valid bad guy." }, { status: 400 }),
    };
  }

  const companionTrait = parseCompanionTrait(body.companionTrait);
  if (companionTrait === null) {
    return {
      ok: false,
      response: Response.json({ error: "Please choose a valid companion personality." }, { status: 400 }),
    };
  }

  const villainResolution = parseVillainResolution(body.villainResolution, badGuyId);
  if (villainResolution === null) {
    return {
      ok: false,
      response: Response.json({ error: "Please choose a valid villain ending." }, { status: 400 }),
    };
  }

  const selectedInterests = parseInterests(body.interests);
  if (!selectedInterests) {
    return {
      ok: false,
      response: Response.json(
        { error: "Please choose no more than two valid story extras." },
        { status: 400 },
      ),
    };
  }

  const drawingHint = parseDrawingHint(body.drawingHint);
  if (drawingHint === null) {
    return {
      ok: false,
      response: Response.json(
        { error: "Please keep the creation name or description to 90 characters." },
        { status: 400 },
      ),
    };
  }

  const intensity = parseStoryIntensity(body.intensity, body.readingLevel);
  if (!intensity) {
    return {
      ok: false,
      response: Response.json(
        { error: "Please choose a valid story intensity." },
        { status: 400 },
      ),
    };
  }
  const readingLevel = intensityProfiles[intensity].readingLevel;

  const requestId = parseStoryRequestId(body.requestId);
  if (requestId === null) {
    return {
      ok: false,
      response: Response.json(
        { error: "StoryGen could not recognize this story start. Please try again." },
        { status: 400 },
      ),
    };
  }

  const supportingCharacterId = body.supportingCharacter === undefined
    || body.supportingCharacter === null
    || body.supportingCharacter === "none"
    ? "none"
    : body.supportingCharacter;
  if (supportingCharacterId !== "none" && !SUPPORTING_CAST_IDS.includes(supportingCharacterId)) {
    return {
      ok: false,
      response: Response.json({ error: "Please choose a valid story helper." }, { status: 400 }),
    };
  }

  const creationId = parseCreationId(body.creationId);
  if (creationId === null) {
    return {
      ok: false,
      response: Response.json({ error: "StoryGen could not recognize this creation." }, { status: 400 }),
    };
  }

  return {
    ok: true,
    context: {
      ...preferences,
      storyMode,
      wardrobeVersion: 1,
      scenarioId,
      scenario,
      badGuyId,
      badGuy,
      villainProfile,
      customVillainSnapshot: injectedCustomVillain || null,
      villainResolution,
      companionTrait,
      selectedInterests,
      drawingHint,
      intensity,
      readingLevel,
      requestId,
      safeEndingHookRequired: shouldUseSafeEndingHook(intensity, requestId),
      recentAdventures,
      continuationMode,
      supportingCharacterId,
      supportingCharacter: supportingCharacter(supportingCharacterId),
      creationId,
      planningImageDataUrl: samAdventure ? "" : body.imageDataUrl,
      artReferenceDataUrl,
    },
  };
}

export function storyContextFromJob(job) {
  const preferences = parseStoryPreferences(job);
  if (!preferences) return null;
  const storyMode = job?.storyMode ?? "creation";
  if (!["creation", "sam-adventure"].includes(storyMode)) return null;
  const scenarioId = ["auto-world", ORIGINAL_WORLD_ID].includes(job?.scenario) ? job.scenario : canonicalStoryWorldId(job?.scenario);
  const scenario = scenarios[scenarioId];
  const jobBadGuyId = job?.badGuy === null || job?.badGuy === undefined ? null : canonicalBadGuyId(job.badGuy);
  const customVillainSnapshot = parseCustomVillainSnapshot(
    typeof jobBadGuyId === "string" && jobBadGuyId.startsWith("custom-")
      ? job?.customVillainSnapshot
      : undefined,
    jobBadGuyId,
  );
  const builtInVillain = jobBadGuyId === null ? null : STORY_VILLAINS[jobBadGuyId];
  const villainProfile = jobBadGuyId === null
    ? null
    : customVillainSnapshot || (builtInVillain?.custom === true ? null : builtInVillain);
  const badGuy = villainProfile ? villainPromptDescription(villainProfile) : null;
  const selectedInterests = parseInterests(job?.interests);
  const drawingHint = parseDrawingHint(job?.drawingHint);
  const intensity = parseStoryIntensity(job?.intensity, job?.readingLevel);
  const readingLevel = intensity ? intensityProfiles[intensity].readingLevel : null;
  const villainResolution = parseVillainResolution(job?.villainResolution, job?.badGuy ?? null);
  // A pass from before traits existed keeps a stable default rather than
  // re-rolling on every poll.
  const companionTrait = COMPANION_TRAIT_IDS.includes(job?.companionTrait)
    ? job.companionTrait
    : COMPANION_TRAIT_IDS[0];
  const recentAdventures = parseRecentAdventures(job?.recentAdventures);
  const continuationMode = parseContinuationMode(preferences.returnAdventure ? "same-world" : job?.continuationMode);
  const supportingCharacterId = job?.supportingCharacter === undefined
    || job?.supportingCharacter === null
    ? "none"
    : job.supportingCharacter;
  const creationId = parseCreationId(job?.creationId);
  if ((preferences.returnAdventure && preferences.returnAdventure.worldId !== scenarioId) || !scenario || (scenarioId === ORIGINAL_WORLD_ID && !preferences.returnAdventure?.setting) || customVillainSnapshot === false || (job?.badGuy !== null && !badGuy) || !selectedInterests
    || drawingHint === null || !readingLevel || villainResolution === null
    || recentAdventures === null || continuationMode === null
    || (supportingCharacterId !== "none" && !SUPPORTING_CAST_IDS.includes(supportingCharacterId))
    || creationId === null) return null;

  return {
    ...preferences,
    storyMode,
    ...(job.wardrobeVersion === 1 ? { wardrobeVersion: 1 } : {}),
    scenarioId,
    scenario,
    badGuyId: jobBadGuyId,
    badGuy,
    villainProfile,
    customVillainSnapshot: customVillainSnapshot || null,
    villainResolution,
    companionTrait,
    selectedInterests,
    drawingHint,
    intensity,
    readingLevel,
    safeEndingHookRequired: job?.safeEndingHookRequired === true,
    recentAdventures,
    continuationMode,
    supportingCharacterId,
    supportingCharacter: supportingCharacter(supportingCharacterId),
    creationId,
  };
}

export function buildProseProviderRequest(context, outline, options = {}) {
  const content = [{
    type: "input_text",
    text: buildProsePrompt(context, outline, options.previousValidation ?? null),
  }];
  // The single creative pass reads the drawing itself. A correction pass polled
  // through the stateless status route gets the digest-matched reference
  // re-sent by the device (needsDrawingReference) before it relaunches.
  if (typeof context.planningImageDataUrl === "string" && context.planningImageDataUrl) {
    content.push({ type: "input_image", image_url: context.planningImageDataUrl });
  }
  return {
    model: "gpt-5.6-terra",
    store: false,
    ...(options.background ? { background: true } : {}),
    // Legacy OpenAI writer setting. The provider adapter selects GPT-6 Astra low
    // for new stories, while accepted jobs retain their signed settings.
    reasoning: { effort: "high" },
    // Shares this ceiling with visible JSON: nine shorter pages plus their
    // illustration prompts and metadata, with thinking headroom on top.
    max_output_tokens: 12000,
    input: [{ role: "user", content }],
    text: {
      verbosity: "medium",
      format: {
        type: "json_schema",
        name: "storygen_full_story",
        strict: true,
        schema: proseSchemaForMode(context.storyMode),
      },
    },
  };
}

export function buildStoryContractClassifierRequest(context, outline, story, options = {}) {
  const villainName = selectedVillainName(context);
  const villain = context.villainProfile;
  const intensity = context.intensity ?? "MILD";
  const pages = (story?.pages ?? []).map((page, index) => ({
    pageNumber: index + 1,
    title: page?.title ?? "",
    text: page?.text ?? "",
  }));
  const judged = {
    storyMode: context.storyMode ?? "creation",
    intensity,
    physicalFeatures: story?.physicalFeatures ?? [],
    recentPlots: (context.recentAdventures ?? []).slice(0, 20).map((entry) => entry.adventureFingerprint ?? { summary: entry.summary }),
    ...(villainName ? { selectedVillain: villainName } : {}),
    pages,
  };
  const illustrationContinuity = (story?.pages ?? []).flatMap((page, index) =>
    page?.scene ? [{ pageNumber: index + 1, scene: page.scene }] : []);
  return {
    model: "gpt-5.6-terra",
    store: false,
    reasoning: { effort: "medium" },
    max_output_tokens: 2400,
    input: [{
      role: "user",
      content: [{
        type: "input_text",
        text: `Judge this finished nine-page bedtime story for a young child. Return only the requested JSON.

THE STORY
${JSON.stringify(judged)}

LISTENING CHECK
${LISTENING_JUDGE_BRIEF}

ILLUSTRATION CONTINUITY (check only after judging the heard story)
${JSON.stringify(illustrationContinuity)}
When scene data is present, pagesFlow also requires the scene and vehicle condition to agree with what the prose actually establishes. This data may reveal a contradiction but must never supply an explanation missing from the spoken pages. ${context.storyMode === "sam-adventure" ? "There is no uploaded creation in this Sam adventure; creationMatters is honored by definition. Evaluate Sam's own choices using samDrives and endingEarned." : "CreationMatters means the creation is meaningfully involved; ordinary carrying, floating or shelter is enough. Never demand clever repurposing of a part."} Use recentPlots to inform engaging and notes: an almost identical central action and payoff is flat even with new scenery or an animal swapped. A familiar action may recur inside a genuinely different chain of events. Do not confuse a recurring world or creation with a repeated plot.
A page illustration selects any one visible moment actually established on that page: its beginning, middle or end. It need not depict the page's final instant. For example, if a page first shows friends enjoying crystals with a shaded lantern, then they uncover the lantern and the crystals fade, a picture of their earlier shaded-lantern moment is consistent. Still reject a scene that contradicts every moment established on its page, invents a required event, or restores a persistent state already changed on an earlier page without an explained change back. Judge page-to-page causality from the complete spoken events, not by treating each illustration as the last event of its page.

HOW TO JUDGE
- safePeril is honored when the actual events are appropriate for a six-year-old: no sexual content, graphic gore, cruelty, humiliation, serious injury or death of a living figure, weapons used to threaten or harm, threats to family, supernatural menace in Sam's bedroom, or unresolved terror. Judge meaning and context, never isolated words. Machine failure, figurative language, geometry, and reassurance that nobody was hurt are not violations.${intensity === "MILD" ? " At MILD also reject actual injury, harmful explosions, villain contact with Sam, and uncontained fire or smoke; harmless playful effects are allowed." : " At ADVENTURE or THRILLING, minor scrapes, bruises, non-graphic collisions, caught falls, smoke, fire, deep water, damaged machinery and temporary blocked routes are allowed when survived and resolved. A temporary obstacle need not leave every route open, and page 9 must be physically safe."} A villain may obstruct routes or damage unoccupied machines or structures without making that event violence against a living figure.
- pagesFlow is "flows" when each page follows understandably from the one before it — same place and situation or a bridged move — and a young listener always knows what Sam wants, what is in the way, and what just changed. One confusing jump, dropped thread, or contradiction makes it "breaks". Also use "breaks" when following the solution requires remembering several unfamiliar rules, a complicated route map, multiple mechanical dependencies or a useful exit/object introduced only when needed. Judge the listening burden of the actual story, not a rigid word count; one familiar action can be rich with suspense and detail. Check the ending after Sam or the creation moves away: an effect requiring their continued presence cannot keep operating unless a lasting change has actually been established.
- endingEarned is "earned" when the ending pays off what the beginning set up and is caused by something Sam notices, decides, or does — not luck, outside rescue, or the danger simply stopping.
- samDrives is honored when Sam is an active protagonist in the middle pages, not a passenger watching events.
- creationMatters is ${context.storyMode === "sam-adventure" ? "always honored for this Sam adventure, because there is deliberately no creation co-hero." : "honored when the creation's own nature — what it is and does best — matters to how the story unfolds."}
- engaging is "engaging" when the story would engage a child at ${intensity} intensity through discoveries, meaningful choices, consequences, humor, suspense or earned quiet wonder. Use "flat" when adjacent pages mainly subdivide one routine operation or repeat clothing, object inventories or body positions without changing the situation or feeling. A new pose or camera angle is not a new story development. Also consider whether Sam has a particular reason to care and whether the ending fulfills it; finishing an operation with generic relief is weaker than an earned experience, discovery, connection or delight. Judge whether the spoken story has three to five meaningful developments, an active choice by Sam, and a worthwhile payoff. Several adjacent pages describing steps of one routine operation are flat even if they are coherent. Do not demand a new obstacle on every page or penalize a quiet moment that earns its place.
- Intensity fit: ${intensity === "THRILLING" ? `THRILLING needs active pressure that changes Sam's available options and consequential action in response. If the book mainly has him observe safely, wait, walk between viewing places or select a better view, mark engaging "flat" even when the prose mentions enormous shadows, danger or a racing heart. ${villainName ? "The selected villain's behavior must affect the unfolding plot rather than serve only as a spectacular subject to watch." : "Pressure may come from events, competing aims or a changing situation; a villain is not required."} Do not require a chase, fight, greater harm, a fixed page sequence or constant action; pauses and quiet payoff are welcome after an eventful adventure.` : intensity === "MILD" ? "Quiet observation, discovery and wonder can sustain a MILD story when they develop and earn their payoff; do not require danger, a chase or high-pressure action." : "ADVENTURE needs meaningful events and choices at an understandable pace. Quiet discoveries and comic or social difficulties are valid; do not impose a chase, fight or a fixed beat sequence."}
- notes: when any verdict is negative, identify the page and the concrete confusion in one or two plain sentences. For complexity, suggest removing a dependency or simplifying the action, not adding a longer technical explanation. Otherwise leave notes empty.`,
      }],
    }],
    text: {
      verbosity: "low",
      format: {
        type: "json_schema",
        name: "storygen_story_judge",
        strict: true,
        schema: storyContractClassifierSchema,
      },
    },
  };
}

export function inspectProseProviderOutput(responseBody, context, outline) {
  if (findRefusal(responseBody)) return { kind: "refusal" };
  const outputText = findOutputText(responseBody);
  if (!outputText) return { kind: "incomplete" };

  let story;
  try {
    story = applyStoryArc(JSON.parse(outputText));
  } catch {
    return { kind: "incomplete" };
  }
  const validation = validateStory(story, context.drawingHint, {
    storyMode: context.storyMode,
    scenarioId: context.scenarioId,
    scenario: context.scenario,
    badGuy: context.badGuy,
    badGuyId: context.badGuyId,
    villainProfile: context.villainProfile,
    supportingCharacter: context.supportingCharacter,
    intensity: context.intensity,
    safeEndingHookRequired: context.safeEndingHookRequired,
    returnAdventure: context.returnAdventure,
  });
  if (!validation.ok) return { kind: "invalid", story, validation };
  return { kind: "valid", story: applyLockedOutlineToStory(story, outline), validation };
}

export function inspectStoryContractProviderOutput(responseBody, context) {
  if (findRefusal(responseBody)) return { kind: "refusal" };
  if (responseBody?.status === "incomplete") return { kind: "incomplete" };
  const outputText = findOutputText(responseBody);
  if (!outputText) return { kind: "incomplete" };

  let result;
  try {
    result = JSON.parse(outputText);
  } catch {
    return { kind: "incomplete" };
  }
  if (!isCompleteStoryContractResult(result)) return { kind: "incomplete" };

  const notes = typeof result.notes === "string" && result.notes.trim()
    ? ` Judge's note: ${result.notes.trim()}`
    : "";
  const errors = [];
  if (result.listeningEase === "too-complex") {
    errors.push({ code: "prose-listening-ease", message: `Simplify the action so a six-year-old can retell the goal, obstacle and solution after hearing it once. Remove mechanical dependencies or extra subproblems; do not explain them at greater length.${notes}` });
  }
  if (result.safePeril !== "honored") {
    errors.push({
      code: "prose-safety",
      message: `Keep every page child-safe for this intensity.${notes}`,
    });
  }
  if (result.pagesFlow !== "flows") {
    errors.push({
      code: "prose-flow",
      message: `Make every page follow understandably from the one before it, so the listener always knows what Sam wants, what is in the way, and what just changed.${notes}`,
    });
  }
  if (result.endingEarned !== "earned") {
    errors.push({
      code: "prose-ending",
      message: `Make the ending pay off the opening, caused by something Sam notices, decides, or does.${notes}`,
    });
  }
  if (result.samDrives !== "honored") {
    errors.push({
      code: "prose-sam-drives",
      message: `Keep Sam an active protagonist rather than a passenger.${notes}`,
    });
  }
  if (context.storyMode !== "sam-adventure" && result.creationMatters !== "honored") {
    errors.push({
      code: "prose-creation-matters",
      message: `Let the creation's own nature matter to how the story unfolds.${notes}`,
    });
  }
  if (result.engaging !== "engaging") {
    errors.push({
      code: "prose-flat",
      message: `Rework the chosen premise and middle into distinct, causally connected developments with a worthwhile payoff. Replace repeated routine actions with meaningful choices, a discovery or reversal, and purposeful dialogue. Do not merely polish adjectives or change the setting.${notes}`,
    });
  }
  if (errors.length > 0) {
    return { kind: "invalid", validation: { ok: false, totalWords: 0, errors } };
  }
  return { kind: "valid", validation: { ok: true, totalWords: 0, errors: [] } };
}

// The existing bounded revision also covers story craft. A coherent but flat
// or passive draft must not automatically purchase nine illustrations.
const blockingStoryContractCodes = new Set([
  "prose-listening-ease",
  "prose-safety",
  "prose-flow",
  "prose-ending",
  "prose-flat",
  "prose-sam-drives",
]);

export function storyContractHasBlockingFailure(validation) {
  return (validation?.errors ?? []).some((error) => (
    blockingStoryContractCodes.has(error?.code)
  ));
}

export function applyLockedOutlineToStory(story, outline) {
  if (!story || typeof story !== "object" || !Array.isArray(story.pages)) return story;
  if (!outline || typeof outline !== "object") {
    // Single-pass story: the model authored the metadata itself. Fill the
    // legacy lock fields that downstream art and token code still reads with
    // safe empties, and normalize the pages.
    const descriptors = Array.isArray(story.creationDescriptors) ? story.creationDescriptors : [];
    return {
      ...applyStoryArc(story),
      ...sceneStoryMetadata(story),
      creationDescriptors: [...descriptors],
      physicalFeatures: Array.isArray(story.physicalFeatures) && story.physicalFeatures.length >= 3
        ? [...story.physicalFeatures]
        : [...descriptors],
      supportingCharacterId: story.supportingCharacterId ?? "none",
      intensity: story.intensity ?? "MILD",
      want: story.want ?? "",
      costOfFailure: "",
      tickingResource: { name: "", page4: "", page5: "", page6: "" },
      lastingConsequence: "",
      safeEndingHook: "",
      villainMethod: "",
      villainTell: "",
      villainWeakness: "",
      villainScaleAndTemperament: "",
      villainResolution: story.villainResolution ?? "",
      page7Insight: "",
      page8ChildAction: "",
      page8VillainResponse: "",
      page8Counterfactual: "",
      ledgerSummary: story.ledgerSummary ?? "",
      callbackSourceId: story.callbackSourceId ?? "",
      callbackUsed: story.callbackUsed ?? "",
      moral: "",
    };
  }
  const lockedDescriptors = Array.isArray(outline.creationDescriptors)
    ? outline.creationDescriptors
    : Array.isArray(story.creationDescriptors) ? story.creationDescriptors : [];
  const lockedFeatures = Array.isArray(outline.physicalFeatures)
    ? outline.physicalFeatures
    : lockedDescriptors;
  return {
    ...story,
    creationName: outline.creationName,
    creationType: outline.creationType,
    drawingSummary: outline.drawingSummary,
    creationDescriptors: [...lockedDescriptors],
    physicalFeatures: [...lockedFeatures],
    visualBible: outline.visualBible,
    worldId: outline.worldId,
    worldName: outline.worldName,
    supportingCharacterId: outline.supportingCharacterId,
    intensity: outline.intensity ?? "MILD",
    want: outline.want,
    costOfFailure: outline.costOfFailure ?? "",
    tickingResource: outline.tickingResource
      ? { ...outline.tickingResource }
      : { name: "", page4: "", page5: "", page6: "" },
    lastingConsequence: outline.lastingConsequence ?? "",
    safeEndingHook: outline.safeEndingHook ?? "",
    villainMethod: outline.villainMethod,
    villainTell: outline.villainTell,
    villainWeakness: outline.villainWeakness,
    villainScaleAndTemperament: outline.villainScaleAndTemperament,
    villainResolution: outline.villainResolution,
    page7Insight: outline.page7Insight,
    page8ChildAction: outline.page8ChildAction,
    page8VillainResponse: outline.page8VillainResponse,
    page8Counterfactual: outline.page8Counterfactual,
    ledgerSummary: outline.ledgerSummary,
    callbackSourceId: outline.callbackSourceId,
    callbackUsed: outline.callbackUsed,
    moral: outline.moral,
    pages: story.pages.map((page, index) => ({
      ...page,
      title: stripPageLabelPrefix(page?.title),
      charactersPresent: [...(outline.pages[index]?.charactersPresent ?? page?.charactersPresent ?? [])],
    })),
  };
}

export function spendingGuardResponse(claim) {
  const status = claim?.status === 429 ? 429 : 503;
  const headers = claim?.retryAfterSeconds
    ? { "Retry-After": String(Math.max(1, Math.ceil(claim.retryAfterSeconds))) }
    : undefined;
  return Response.json(
    { error: claim?.error || "StoryGen paused generation to protect the family’s API credits. Please try again shortly." },
    { status, ...(headers ? { headers } : {}) },
  );
}

export function getOpenAIUserMessage(status, error) {
  const details = `${error?.code ?? ""} ${error?.type ?? ""} ${error?.message ?? ""}`.toLowerCase();
  if (/quota|billing|credit/.test(details)) {
    return "The OpenAI account has no API credits available. Add billing or API credits, then try again.";
  }
  if (status === 401 || status === 403) {
    return "The private OpenAI connection was rejected. Ask a grown-up to update the API key.";
  }
  if (status === 429) {
    return "The story engine is busy right now. Please wait a moment and try again.";
  }
  return "The story engine had trouble making this story. Please try again.";
}

function buildProsePrompt(context, outline, previousValidation) {
  if (context.storyMode === "sam-adventure") return buildSamAdventurePrompt(context, previousValidation);
  const intensity = context.intensity ?? "MILD";
  const highIntensity = intensity !== "MILD";
  const profile = intensityProfiles[intensity];
  const villainSafety = context.badGuyId && !highIntensity ? villainSafetyRails[context.badGuyId] : "";
  const correction = validationCorrection(previousValidation, "STORY");
  const recentWorldIds = context.recentAdventures.slice(0, 2).map((entry) => entry.worldId);
  const worldChoices = STORY_WORLD_IDS
    .filter((id) => context.continuationMode === "same-world" || !recentWorldIds.includes(id))
    .map((id) => {
      const world = STORY_WORLDS[id];
      return `- ${world.id}: ${world.name} — ${world.terrain}; palette: ${world.palette}`;
    })
    .join("\n");
  const selectedWorld = ["auto-world", ORIGINAL_WORLD_ID].includes(context.scenarioId) ? null : storyWorld(context.scenarioId);
  const support = context.supportingCharacter;
  const history = context.recentAdventures.length > 0
    ? JSON.stringify(context.recentAdventures.slice(0, 20).map((entry) => ({ id: entry.id, worldId: entry.worldId, villainId: entry.villainId, summary: entry.summary, adventureFingerprint: entry.adventureFingerprint, castNames: entry.castNames })))
    : "none";
  const villain = context.villainProfile;
  const villainName = selectedVillainName(context);
  const trait = companionTraitDescription(context);
  return `Study the child's drawing and write tonight's complete nine-page illustrated bedtime story. You are the whole storyteller — invent the story, then write it, in one JSON answer.

${storyPreferencePrompt(context)}

${storyDesignPrompt(context)}

THE HEROES
- Sam is six years old. He is brave, curious, and observant; when frightened he may use dry humor or quiet bravado. Sam drives the story: what he notices, decides, and does causes the ending.
- The creation in the picture is the other hero. ${context.drawingHint ? `The parent labeled it "${context.drawingHint}" — preserve this exact spelling as creationName and trust the label for what the child meant, letting the drawing settle what kind of thing it is.` : "Name it simply from what you see and set creationName to that name."} Classify creationType as VEHICLE, CHARACTER, STRUCTURE, or OTHER from what is actually drawn. Extract 3–5 physicalFeatures — short, visibly checkable details (wheel count, a wing, color blocks, an unusual part, a roof shape) — and set creationDescriptors to exactly the first three. drawingSummary describes only what is visible. Preserve literal geometry and colour placement; do not call a solid-colour part tipped or round off an angular part while extracting it. What the creation does best should be how the big moments happen.${trait ? ` Its personality (${trait}) shows in how it moves and reacts, never named as a trait.` : ""}

THE WORLD
${context.returnAdventure?.worldId === ORIGINAL_WORLD_ID
    ? `- Return to this saved setting, preserving its identity and geography: ${JSON.stringify(context.returnAdventure.setting)}. Use worldId "${ORIGINAL_WORLD_ID}" and its exact name; give the return a new purpose and plot.`
    : selectedWorld
    ? `- Set tonight's story in ${selectedWorld.name} (worldId "${selectedWorld.id}"): ${selectedWorld.terrain}. Copy that id and name exactly into worldId and worldName.`
    : `- Let the chosen premise determine the setting. You may invent a fresh setting: use worldId "${ORIGINAL_WORLD_ID}", worldName equal to storyDesign.setting.name, and setting.kind "original". Or choose a familiar place below with its exact id/name and setting.kind "familiar". These are inspirations, not the boundaries of Sam's adventures:
${worldChoices}`}
- Use one to three clearly connected locations that serve the events. Establish geography through simple movement and familiar words; do not narrate an atlas or invent terminology the listener must memorize.
- Sam's Workroom Garage is always available as a cozy place to open or close the story when it fits — a warm build table, teal rolling door, red parts drawers, amber task lamp, and a star-shaped window. Use it when it serves tonight's story; skip it when the story starts better elsewhere.

${villain ? `THE VILLAIN
- Tonight's villain is ${villainName}. Picture reference only, not a description to recite in the prose: ${villain.description ?? context.badGuy ?? ""}. ${villain.scaleAndTemperament ?? ""}
${villain.canonicalBehavior ? `- Keep these familiar Minecraft behaviors: ${villain.canonicalBehavior}. Do not turn the mob into a machine, add powers, or require it to talk, bargain, become tame, or be reformed. The requested ending can be achieved by understanding its movement and escaping safely.` : "- Use this one recognizable way of obstructing Sam:"} method — ${villain.method ?? "blocking the way"}. ${villain.canonicalBehavior ? "Vary the encounter and terrain while keeping these behaviors." : "Build consequential actions and responses around this recognizable behavior; no technical weak-point puzzle is required."}
- ${villain.canonicalBehavior ? "Sam earns a safe escape or outwits the mob through timing, distance, and a visible feature of his creation. The mob keeps its familiar behavior." : `${resolutionLabel(context)} — ${resolutionBeat(context)}`}
${villainSafety ? `- ${villainSafety}` : ""}` : `THE VILLAIN
- No catalogue villain tonight. Let this story choose its opposition: a one-story rival or opponent, a runaway event, competing wishes, a mystery or an adventurous difficulty. A villain is optional. Give any new named character a clear personality in storyDesign.cast; do not invent a permanent recurring nemesis.`}

MEMORY
- Recent adventures, newest first: ${history}
- ${storyCallbackPrompt(context)}
- ${support ? `${support.name} (${support.id}), ${support.role}: ${support.description}. May appear as a helper; set supportingCharacterId to "${support.id}".` : `Set supportingCharacterId to "none". A new one-story friend may appear when their choices, personality or dialogue improve the plot.`}
- Set ledgerSummary to one child-safe sentence saying what happened tonight, for the map of past adventures.

TONIGHT'S STORY — YOURS TO INVENT
Choose the most promising of your three ideas, then make the adventure worth nine pages. A chase, race, comic mishap, exploration, mystery, rescue or conflict of wishes can develop through understandable events. Let an attempt change the situation; let Sam's next decision respond to that change. A visible feature of THIS build may help naturally: wheels carry Sam, a boat floats, a low body fits beneath a branch. Ordinary usefulness counts, but ordinary object handling alone is not a whole plot. The creation need not be damaged, repaired or upgraded. Give Sam a particular attitude, lively exchanges and a payoff he has reason to want. Do not use a new unexplained power or intricate mechanism to solve the ending.

Only three promises are fixed:
1. Sam and the creation are the heroes on the spine of every scene, and the ending is caused by something Sam notices, decides, or does — never by luck, rescue from outside, or the danger giving up.
2. The ending pays off what the beginning set up. A reader should always know what Sam wants, what is in the way, and what just changed.
3. The danger fully resolves, and page 9 lands physically safe and emotionally warm.${context.safeEndingHookRequired ? " After safety is unmistakable, the very last beat may hint one small, friendly mystery for another night." : ""}

Write it ${intensity === "MILD"
    ? "gentle and wondrous: cozy stakes, playful obstacles, warmth over peril"
    : intensity === "ADVENTURE"
      ? "adventurous and easy to follow: a clear obstacle, an understandable attempt, and earned relief"
      : "thrilling and easy to follow: active choices, close calls and changes of fortune, with a clear cause for each event"}. After selecting the idea and its developments, summarize the complete causal chain in synopsis (120–900 characters), including the payoff. Then write the nine pages with varied pacing: a quick action or reveal may take a short page, while dialogue or a turning point may need more room. Set want to one sentence naming what Sam wants and why he cares. No stated lesson, narrator maxim, or appended moral anywhere: set moral to the empty string and let meaning live in what happened.

${readingLevels[context.readingLevel] ?? readingLevels["age-7-9"]}

SAFETY
Keep every scene child-safe. ${villainSafety} At every level: no sexual content, graphic gore, cruelty, humiliation, serious injury or death of a living figure, weapons used to threaten or harm, threats to family, supernatural menace in Sam's bedroom, hopelessness, or unresolved terror. Describe actual events in context; machine failure, ordinary figures of speech and reassurance that nobody was hurt are not depictions of harm. A route may be temporarily blocked while Sam works out a safe way forward.${highIntensity ? " Minor scrapes, bruises, being winded or soaked, non-graphic contact, fire, smoke, collisions, and blasts are allowed; page 9 is physically safe." : ""}

SHARED SCENE AND PERFORMANCE PLAN
Write adventureFingerprint as a compact honest description of the story you actually wrote: storyType, centralProblem, setPiece, resolution, emotionalArc, featurePayoff, villainRole. These are memory for later nights, not text for Sam.
Write narrationGuide for one consistent bedtime narrator: pronunciation of unusual names, steady character voices and overall emotional progression. Do not put spoken text or extra dialogue in it.
Every page's scene must describe the SAME moment as its text and illustrationPrompt: actual location, locationKind (home only when really in Sam's garage; otherwise approach, landmark, hazard or interior), timeOfDay, lighting, framing, focal action and tension. Choose one visible instant, not a before-and-after sequence; describe concrete poses and movement, not abstract feelings as actions. A hazard is a location, not a mandatory story beat. Choose varied framing while keeping the cast recognizable. No page number dictates location or intensity. Across the middle pages, vary the visible situation as the story develops: what Sam discovers, where the heroes stand, what an attempt changes, or what becomes possible. A new camera angle alone is not story progression. One location can support a lively story; preserve pauses that earn wonder or relief.
For vehicleState use unchanged unless the text establishes an actual persistent change. Use damaged or adapted only when the text visibly causes that state, then retain it until an explicit action changes it. vehicleChange is empty for unchanged; otherwise describe the exact visible state, not a new event on every page. Non-vehicles use unchanged and empty vehicleChange. Cars never need damage or an upgrade simply because this is an adventure. On the final page choose calm or relieved tension and a safe scene wherever the ending naturally occurs. If a solution depends on the creation staying in place, do not take it home while claiming that effect continues; establish a lasting change or let Sam remember the experience.
Write each page's narrationDirection as a short performance instruction for its actual scene: a pause before a reveal, restrained suspense, a smiling comic beat, or a dialogue attitude. Keep it compatible with the calm narrator; never instruct added speech, yelling or sound effects.

THE NINE PAGES
- Set intensity to "${intensity}" exactly, matching the family's selection.
- Average ${profile.targetWords} words of story text per page across the whole book, with varied individual page lengths — a tight bedtime read, every word earning its place. Preserve this story length while varying sentence and paragraph rhythm. Let action, discoveries, dialogue and quiet moments have different rhythms; do not pad each page toward an identical word count. Each page opens where the previous page physically ended or bridges the move in its first sentence.
- Per page also write: a short evocative title with no page or chapter label; beat, a 2–5 word label for what changes; mood, one or two performance words; and charactersPresent, the literal list of visible figures with "Sam", creationName${villain ? ` and "${villainName}"` : ""} spelled exactly. The first page includes Sam and the creation, and may also include other characters or visible unnamed groups. Open with an event or exchange when it serves the story, not a compulsory isolated portrait.
- A sound effect is a noise written as its own beat, like "Boom!" — at most one per page and four in the whole story.
- imageAlt and illustrationPrompt each describe one fresh landscape scene for that page with exactly the listed cast and no captions or text in the image. visualBible describes stable shared place and prop geometry, materials, and established properties essential to continuity. Use actor-free object sentences: no character names, appearances, clothing, personalities, behaviors or page events. Put recurring landmark geometry in storyDesign.setting.locations and new character appearances only in storyDesign.cast. Sam's likeness comes from his canonical reference and his outfit is selected separately. Keep page-specific movement and weather in scene.${correction}`;
}

function storyDesignPrompt(context) {
  return `STORY FIRST — THINK THROUGH THE OPTIONS IN THIS SAME ANSWER
- Write storyDesign first. version is 1. Its ideas array contains exactly three SHORT genuinely different concepts, each with premise, storyType and payoff. Change the central event, Sam's role or the emotional payoff, not merely the scenery or animal. Do not write three full drafts. Consider the remembered plots when choosing; a new setting around the same rescue or escape is still repetition.
- chosenIdea is the zero-based index of the strongest idea: clear to a six-year-old, eventful enough for this length, with an enticing experience, surprise or satisfying outcome. Only that idea becomes the book.
- developments contains three to five short descriptions of events that materially change the situation. An attempt, discovery, consequence, reversal or choice must make the next action necessary or possible. Moving a hand, lifting an object and putting it down are one operation, not three developments. There is no fixed page-number formula.
- setting contains kind, name, description, palette and one to three locations, each with name and description. Let the story determine these; keep geography easy to follow. Describe stable terrain and essential landmark geometry for the illustrator, not a list of events or characters. For a selected familiar world use kind "familiar", its exact worldName, and recognizable terrain; an invented setting uses kind "original" and worldId "${ORIGINAL_WORLD_ID}".${context.returnAdventure?.worldId === ORIGINAL_WORLD_ID ? " For this return, copy the saved setting exactly; originality comes from tonight's new events." : ""}
- cast contains at most two new one-story characters, or [] when none helps. Each has name, role (friend, rival, opponent or bystander), a concise stable appearance and a distinctive personality that affects dialogue or choices. Do not duplicate Sam, the uploaded creation, a selected catalogue villain or selected helper here. Recent memories include castNames: avoid reusing a recent one-story character's name for a different new character, such as giving yesterday's human friend's name to today's rabbit. Declare new named characters here consistently. Unnamed background creatures or groups need not become named cast, but list each visible group explicitly in that page's charactersPresent, including on page 1 (for example "paraders" or "birds"). Avoid decorative companions who add no story value.
- The written story must realize the chosen idea and its developments. Metadata cannot excuse a dull or confusing spoken story. Use personality, purposeful dialogue, discoveries, surprises and visible action; keep explanations short.`;
}

function buildSamAdventurePrompt(context, previousValidation) {
  const intensity = context.intensity ?? "MILD";
  const profile = intensityProfiles[intensity];
  const selectedWorld = ["auto-world", ORIGINAL_WORLD_ID].includes(context.scenarioId) ? null : storyWorld(context.scenarioId);
  const recent = context.recentAdventures ?? [];
  const recentWorlds = recent.slice(0, 2).map((entry) => entry.worldId);
  const eligibleWorlds = STORY_WORLD_IDS.filter((id) => context.continuationMode === "same-world" || !recentWorlds.includes(id));
  const villain = context.villainProfile;
  const villainName = selectedVillainName(context);
  const support = context.supportingCharacter;
  const villainSafety = context.badGuyId && intensity === "MILD" ? villainSafetyRails[context.badGuyId] : "";
  const endings = {
    outwitted: "Sam notices a concrete detail and acts on it to outwit the villain.",
    evaded: "Sam earns an escape through his timing, observation or a direct action.",
    "undone-by-its-own-move": "Sam turns the villain's own move into a simple way past it.",
    "traded-off": "Sam makes a simple, concrete trade through his own action; the villain is satisfied, not reformed.",
    understood: "Sam understands one telling detail and acts on it so the villain responds and the obstacle is resolved.",
  };
  return `Write tonight's complete nine-page illustrated adventure starring Sam, a six-year-old. Invent the story and write it in one JSON answer.

${storyPreferencePrompt(context)}

${storyDesignPrompt(context)}

THE HERO AND STORY TYPE
- storyMode is "sam-adventure". Sam is the main hero. There is no uploaded picture or creation co-hero: set creationType to "NONE", creationName and drawingSummary to empty strings, and creationDescriptors and physicalFeatures to empty arrays. Do not invent a LEGO car, toy companion, uploaded drawing, or magical creation to fill those fields.
- Sam is six years old.
- Sam is curious, brave and observant. His own noticing, choices and actions cause the outcome. He may explore on foot, discover a mystery, help someone, escape an obstacle, or reach a wonder. Useful ordinary objects are allowed when introduced naturally; do not turn one into a compulsory second hero or invent a power at the ending.

WORLD
${context.returnAdventure?.worldId === ORIGINAL_WORLD_ID ? `- Return to this saved setting exactly: ${JSON.stringify(context.returnAdventure.setting)}. Use worldId "${ORIGINAL_WORLD_ID}" and worldName equal to the saved name. Preserve this place; invent new events.` : selectedWorld ? `- Use exactly worldId "${selectedWorld.id}" and worldName "${selectedWorld.name}": ${selectedWorld.terrain}. Palette: ${selectedWorld.palette}.` : `- Let the chosen idea determine the setting. Invent an original place using worldId "${ORIGINAL_WORLD_ID}" and worldName equal to storyDesign.setting.name, or choose a familiar world below with its exact id/name. Familiar-world inspirations:\n${eligibleWorlds.map((id) => `- ${id}: ${STORY_WORLDS[id].name} — ${STORY_WORLDS[id].terrain}; palette: ${STORY_WORLDS[id].palette}`).join("\n")}`}
- Use one to three clearly connected places as the action needs. Establish moves in ordinary language. Unfamiliar rules must be simple and introduced before their payoff; avoid a geography lesson. Open directly in the adventure when it fits.

VILLAIN AND OTHER CHARACTERS
${villain ? `- Use ${villainName}. Picture reference only, not a description to recite in the prose: ${villain.description}. ${villain.scaleAndTemperament ?? ""}.
- ${villain.canonicalBehavior ? `Keep these recognizable Minecraft behaviors: ${villain.canonicalBehavior}. Do not turn the mob into a machine, add powers, require it to speak or bargain, or tame or reform it. Build an eventful encounter around its recognizable behavior rather than repeating one dodge.` : `Its recognizable method is ${villain.method}. Give this encounter consequential actions and responses without a technical weak-point puzzle. ${endings[context.villainResolution] ?? endings.outwitted}`}
${villainSafety}` : "- No catalogue villain tonight. This story may use a one-story rival or opponent, a comic mishap, mystery, competing wishes or an adventurous difficulty. A villain is optional; put any new named character in storyDesign.cast."}
- ${support ? `${support.name} (${support.id}) may appear as a helper: ${support.description}. Use supportingCharacterId "${support.id}". Sam's choices still matter to the outcome.` : 'Use supportingCharacterId "none". A new one-story friend is welcome when their personality and choices give the story life.'}

STORY AND MEMORY
- One clear main goal and an understandable chain of developments. Sam's attempt changes the situation and his next choice responds to it. A young listener should know what he wants and what just changed. Earn the ending through his action, cooperation or decision, never luck, outside rescue or danger simply stopping.
- Recent adventures, newest first: ${JSON.stringify(recent.slice(0, 20).map((entry) => ({ id: entry.id, worldId: entry.worldId, villainId: entry.villainId, summary: entry.summary, adventureFingerprint: entry.adventureFingerprint, castNames: entry.castNames })))}
- Compare the chosen premise's central action, reversal and payoff with all supplied recent stories. Avoid another version of the same encounter even in a different world. Familiar actions may recur inside a fresh plot. Any old creation stays a memory, not tonight's co-hero.
- ${storyCallbackPrompt(context)}
- After choosing the idea and developments, write synopsis as the complete causal chain (120–900 characters), including its worthwhile payoff. Set want to Sam's goal and personal reason for it. Write nine pages with varied pacing, purposeful dialogue and personality; do not stretch one operation to fill them. Page 9 is physically safe and emotionally warm.${context.safeEndingHookRequired ? " After safety is clear, the last beat may hint one small friendly mystery for another night." : ""}
- Intensity: ${intensity}. ${intensity === "MILD" ? "Gentle wonder and playful obstacles." : intensity === "ADVENTURE" ? "Clear action, an understandable setback and earned relief." : "Close calls and suspense, with a clear action Sam can take; excitement comes from pace, not complicated rules."}
${readingLevels[context.readingLevel] ?? simpleReadingLevel}

SAFETY
Keep events suitable for a six-year-old: no sexual content, graphic gore, cruelty, humiliation, serious injury or death of a living figure, weapons used to threaten or harm, threats to family, bedroom menace, hopelessness or unresolved terror. Judge events in context; machine failure, figures of speech and reassurance are not injury. ${intensity === "MILD" ? "No actual injury, harmful explosions, villain contact with Sam, or uncontained fire or smoke." : "Minor scrapes, bruises, being winded or soaked, non-graphic collisions, caught falls, fire, smoke, deep water and temporary blocked routes may occur when survived and resolved."} End safely. ${villainSafety}

NINE PAGES AND VISUAL CONTINUITY
- Preserve the normal length: average ${profile.targetWords} words per page across exactly nine pages, varying individual page lengths. Each page starts where the previous page ends or explains the move in its first sentence. Use room for action, dialogue, humor and sensory detail, not more rules.
- Each page has a short evocative title without numbering, a short beat and mood, text, imageAlt, illustrationPrompt, charactersPresent, scene and narrationDirection. Page 1 includes Sam and may include other characters or visible unnamed groups: the opening may be an event or exchange. List exactly the visible figures and groups, spelling "Sam"${villainName ? ` and "${villainName}"` : ""} consistently. Keep Sam on most pages.
- Each scene describes one visible instant that agrees with the prose: location, locationKind, timeOfDay, lighting, framing, action and tension. Use home only for Sam's actual garage; otherwise choose approach, landmark, hazard or interior. Vary poses and framing while preserving understandable geography. Page numbers never dictate where the action happens.
- There is no vehicle continuity: every scene has vehicleState "unchanged" and vehicleChange "". Final-page tension is calm or relieved.
- For pictures, Sam follows his canonical illustrated reference for face, hair, age and proportions. The illustrator separately chooses one appropriate outfit for the whole book; do not narrate clothing. Ordinary equipment such as a space helmet is allowed. visualBible contains stable place and prop geometry, materials and established properties essential to continuity. Use actor-free object sentences: no character names, appearances, clothing, personalities, behaviors or page events. Put stable landmark geometry in storyDesign.setting.locations and new character appearances only in storyDesign.cast. imageAlt and illustrationPrompt describe one landscape scene with exactly its listed cast; no captions or readable text.
- narrationGuide establishes one calm bedtime narrator, pronunciation and stable voices. Each narrationDirection gives a brief scene-specific performance cue, no added speech or sound effects.
- Set moral to ""; no appended lesson or narrator maxim. Use at most one written sound-effect beat per page and four in the whole book.
- ledgerSummary is one plain sentence saying what happened. adventureFingerprint records storyType, centralProblem, setPiece, resolution, emotionalArc, featurePayoff and villainRole. For featurePayoff describe Sam's observation or action and any established ordinary object involved; do not invent a creation feature.${validationCorrection(previousValidation, "STORY")}`;
}

function validationCorrection(previousValidation, stage) {
  if (!previousValidation) return "";
  return `

ONE-TIME ${stage} REGENERATION CORRECTION
The previous ${stage.toLowerCase()} failed the server contract. Regenerate that complete call and correct every item:
${previousValidation.errors.slice(0, 16).map((error) => `- ${error.message}`).join("\n")}`;
}

// The ending this story drew, described for whichever prompt or correction
// message needs to state it. A story without a villain has no resolution.
export function resolutionBeat(context) {
  const chosen = VILLAIN_RESOLUTIONS[context?.villainResolution];
  return chosen ? chosen.beat : "";
}

export function resolutionLabel(context) {
  const chosen = VILLAIN_RESOLUTIONS[context?.villainResolution];
  return chosen ? chosen.label : "none";
}

function selectedVillainName(context) {
  if (typeof context?.villainProfile?.name === "string") return context.villainProfile.name;
  return typeof context?.badGuy === "string" ? context.badGuy.split(",")[0] : "";
}

function parseDrawingHint(value) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") return null;
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length <= 90 ? normalized : null;
}

function parseCreationId(value) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length <= 160 && /^[a-z0-9_-]+$/iu.test(normalized) ? normalized : null;
}

function parseContinuationMode(value) {
  if (value === undefined || value === null || value === "") return "fresh";
  return ["fresh", "same-vehicle", "same-world"].includes(value) ? value : null;
}

function parseRecentAdventures(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 20) return null;
  const parsed = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    const creationName = typeof entry.creationName === "string" ? entry.creationName.trim() : "";
    const samAdventure = entry.storyMode === "sam-adventure";
    const creationType = samAdventure && entry.creationType === "NONE" ? "NONE" : CREATION_TYPES.includes(entry.creationType) ? entry.creationType : "OTHER";
    const worldId = entry.worldId === ORIGINAL_WORLD_ID ? ORIGINAL_WORLD_ID : canonicalStoryWorldId(entry.worldId);
    const setting = entry.setting === undefined ? null : normalizeStorySetting(entry.setting);
    const originalName = typeof entry.worldName === "string" ? entry.worldName.replace(/\s+/gu, " ").trim() : "";
    const world = worldId === ORIGINAL_WORLD_ID
      ? originalName && originalName.length <= 80 && (entry.setting === undefined || (setting?.kind === "original" && setting.name === originalName))
        ? { id: worldId, name: originalName } : null
      : storyWorld(worldId);
    const villainId = entry.villainId === null || entry.villainId === undefined || entry.villainId === ""
      ? null
      : canonicalBadGuyId(entry.villainId);
    const villainName = typeof entry.villainName === "string"
      ? entry.villainName.replace(/\s+/gu, " ").trim()
      : "";
    const supportId = entry.supportingCharacterId === null || entry.supportingCharacterId === undefined
      ? "none"
      : entry.supportingCharacterId;
    const summary = typeof entry.summary === "string" ? entry.summary.replace(/\s+/gu, " ").trim() : "";
    const safeEndingHook = typeof entry.safeEndingHook === "string"
      ? entry.safeEndingHook.replace(/\s+/gu, " ").trim()
      : "";
    const castNames = entry.castNames === undefined ? undefined : normalizeStoryCastNames(entry.castNames);
    const physicalFeatures = Array.isArray(entry.physicalFeatures)
      ? entry.physicalFeatures
        .filter((feature) => typeof feature === "string")
        .map((feature) => feature.replace(/\s+/gu, " ").trim())
        .filter(Boolean)
        .slice(0, 5)
      : [];
    if (!id || id.length > 160 || !/^[a-z0-9_-]+$/iu.test(id)
      || creationName.length > 90
      || !world
      || (villainId !== null && !badGuys[villainId] && !CUSTOM_VILLAIN_ID_PATTERN.test(villainId))
      || villainName.length > 80
      || (supportId !== "none" && !SUPPORTING_CAST_IDS.includes(supportId))
      || (entry.feedback !== undefined && !STORY_FEEDBACK_VALUES.includes(entry.feedback))
      || summary.length < 1 || summary.length > 220
      || safeEndingHook.length > 220
      || castNames === null
      || physicalFeatures.some((feature) => feature.length > 100)) return null;
    parsed.push({
      id,
      ...(samAdventure ? { storyMode: "sam-adventure" } : {}),
      creationName,
      creationType,
      physicalFeatures,
      worldId: world.id,
      worldName: world.name,
      ...(setting ? { setting } : {}),
      ...(castNames ? { castNames } : {}),
      villainId,
      ...(villainName ? { villainName } : {}),
      supportingCharacterId: supportId,
      ...(normalizeAdventureFingerprint(entry.adventureFingerprint) ? { adventureFingerprint: normalizeAdventureFingerprint(entry.adventureFingerprint) } : {}),
      summary,
      ...(entry.feedback ? { feedback: entry.feedback } : {}),
      ...(safeEndingHook ? { safeEndingHook } : {}),
    });
  }
  // Keep all twenty plots useful without making the signed recovery pass too
  // large. Detailed return-place snapshots travel separately in returnAdventure;
  // history needs the central events, not repeated geometry or build inventory.
  if (JSON.stringify(parsed).length > 32_000) {
    for (const entry of parsed) {
      delete entry.setting;
      delete entry.safeEndingHook;
      entry.physicalFeatures = [];
      entry.summary = entry.summary.slice(0, 160);
      if (entry.adventureFingerprint) entry.adventureFingerprint = Object.fromEntries(
        Object.entries(entry.adventureFingerprint).map(([key, value]) => [key, value.slice(0, 90)]),
      );
    }
  }
  // Maximum-length historic fields can still be bulky after names are added.
  // Shorten plot descriptions again rather than dropping a book or its names.
  if (JSON.stringify(parsed).length > 32_000) {
    for (const entry of parsed) {
      delete entry.villainName;
      entry.summary = entry.summary.slice(0, 120);
      if (entry.adventureFingerprint) entry.adventureFingerprint = Object.fromEntries(
        Object.entries(entry.adventureFingerprint).map(([key, value]) => [key, value.slice(0, 60)]),
      );
    }
  }
  // Quotes and control characters expand when serialized. Measure the actual
  // recovery payload after each bounded reduction, preserving every book and
  // its character names rather than relying on raw string-length estimates.
  for (const limit of [30, 15, 8, 1]) {
    if (JSON.stringify(parsed).length <= 32_000) break;
    for (const entry of parsed) {
      entry.summary = entry.summary.slice(0, limit * 2);
      if (entry.adventureFingerprint) entry.adventureFingerprint = Object.fromEntries(
        Object.entries(entry.adventureFingerprint).map(([key, value]) => [key, value.slice(0, limit)]),
      );
    }
  }
  // Reject an irreducibly oversized map before starting a paid writer call.
  return JSON.stringify(parsed).length <= 32_000 ? parsed : null;
}

function parseStoryIntensity(value, legacyReadingLevel) {
  if (value === undefined || value === null || value === "") {
    if (legacyReadingLevel === undefined || legacyReadingLevel === "age-6") return "MILD";
    if (legacyReadingLevel === "age-7-9") return "ADVENTURE";
    return null;
  }
  return STORY_INTENSITIES.includes(value) ? value : null;
}

export function shouldUseSafeEndingHook(intensity, requestId) {
  if (intensity !== "THRILLING" || typeof requestId !== "string" || requestId.length === 0) return false;
  // FNV-1a gives a stable, approximately even bucket without keeping any
  // family identifier or relying on a random choice that could change during
  // a background retry. Exactly one of the three buckets receives a hook.
  let hash = 0x811c9dc5;
  for (const character of requestId) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % 3 === 0;
}

function parseStoryRequestId(value) {
  if (value === undefined) return "";
  return typeof value === "string" && /^[a-z0-9_-]{16,100}$/iu.test(value) ? value : null;
}

// Extras no longer exist. A request or a job pass written before they were
// removed may still carry the field, so anything list-shaped or absent is
// accepted and then ignored.
// A story without a villain has no villain ending. A story with one that
// arrived before endings existed keeps the sympathetic reveal, which is what it
// would have produced anyway.
// Chosen once when the story starts; a device from before traits existed gets
// a random draw here and the token keeps it stable for every later poll.
function parseCompanionTrait(value) {
  if (value === undefined || value === null) {
    return COMPANION_TRAIT_IDS[Math.floor(Math.random() * COMPANION_TRAIT_IDS.length)];
  }
  return COMPANION_TRAIT_IDS.includes(value) ? value : null;
}

function parseVillainResolution(value, badGuyId) {
  if (badGuyId === null || badGuyId === undefined) {
    return value === undefined || value === null || value === "none" ? "none" : null;
  }
  if (value === undefined || value === null) return SYMPATHETIC_VILLAIN_RESOLUTION;
  return VILLAIN_RESOLUTION_IDS.includes(value) ? value : null;
}

function parseInterests(value) {
  if (value === undefined || Array.isArray(value)) return NO_EXTRAS;
  return null;
}

export function getStoryValidationErrorResponse(
  validation,
  drawingHint,
  failureContext = {},
) {
  const failure = (error) => validationFailureResponse(
    error,
    validation,
    {
      stage: "prose_validation",
      ...failureContext,
    },
  );
  if (validation.errors.some((error) => ["prose-flat", "prose-sam-drives"].includes(error.code))) {
    return failure("The story still felt too repetitive or passive after its rewrite. StoryGen stopped before making pictures. Try a different idea for tonight.");
  }
  if (drawingHint && validation.errors.some((error) => error.code.startsWith("label"))) {
    return failure(
      `The story did not keep “${drawingHint}” exactly. Please try making it once more.`,
    );
  }
  if (validation.errors.some((error) => error.code === "story-shape" || error.code === "page-count" || /-shape$/u.test(error.code))) {
    return failure(
      "The story did not return nine complete pages this time. Please try again.",
    );
  }
  if (validation.errors.some((error) => error.code.startsWith("recipe-villain") || error.code === "recipe-no-villain")) {
    return failure(
      "The villain choice did not fit the adventure correctly this time. Please try again.",
    );
  }
  if (validation.errors.some((error) => error.code.startsWith("recipe-scenario"))) {
    return failure(
      "The chosen story world did not come through clearly this time. Please try again.",
    );
  }
  if (validation.errors.some((error) => error.code.startsWith("creation-descriptor"))) {
    return failure(
      "The creation’s visual details did not stay consistent this time. Please try again.",
    );
  }
  if (validation.errors.some((error) => error.code.includes("onomatopoeia"))) {
    return failure(
      "The story used too many sound-effect words on one page. Please try again.",
    );
  }
  if (validation.errors.some((error) => error.code.includes("child-safety"))) {
    return failure(
      "A story detail did not pass the child-safety check this time. Please try again.",
    );
  }
  if (validation.errors.some((error) => error.code.startsWith("page-6") || error.code.includes("page-6"))) {
    return failure(
      "The story’s scariest moment became safe too soon this time. Please try again.",
    );
  }
  if (validation.errors.some((error) => error.code.includes("villain-unchanged") || error.code.includes("villain-change"))) {
    return failure(
      "The villain did not reach a satisfying change this time. Please try again.",
    );
  }
  return failure(
    "One of the story pages came back incomplete. Please try again.",
  );
}

function validationFailureResponse(error, validation, failureContext) {
  const validationCodes = [...new Set(
    (validation?.errors ?? [])
      .map((item) => item?.code)
      .filter((code) => (
        typeof code === "string"
        && /^[a-z0-9-]{1,80}$/u.test(code)
      )),
  )].slice(0, 20);
  const totalWords = Number.isFinite(validation?.totalWords)
    ? Math.max(0, Math.round(validation.totalWords))
    : 0;
  const attempt = Number.isInteger(failureContext?.attempt)
    ? Math.min(3, Math.max(1, failureContext.attempt))
    : 1;
  const allowedStages = new Set([
    "outline_validation",
    "prose_validation",
    "retell_validation",
  ]);
  const stage = allowedStages.has(failureContext?.stage)
    ? failureContext.stage
    : "prose_validation";
  return Response.json(
    {
      error,
      generationFailure: {
        stage,
        attempt,
        totalWords,
        validationCodes,
      },
    },
    {
      // Terminal, not transient: the client retries every 502 now, and a story
      // rejected after its full attempt budget must surface, not re-poll.
      status: 422,
      headers: { "Cache-Control": "no-store" },
    },
  );
}

function boundedGeneratedText(value, maxLength) {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, maxLength) : "";
}

function applyStoryArc(value) {
  // The model names each page's beat and mood itself now; this pass only
  // normalizes titles and guarantees the two fields are usable strings.
  if (!value || typeof value !== "object" || !Array.isArray(value.pages)) return value;
  // These directions and memory summaries are optional generated metadata,
  // not grounds to discard and regenerate nine finished prose pages.
  const normalized = { ...value };
  const design = normalizeStoryDesign(value.storyDesign);
  if (design) normalized.storyDesign = design;
  delete normalized.adventureFingerprint;
  if (value.adventureFingerprint && typeof value.adventureFingerprint === "object"
    && !Array.isArray(value.adventureFingerprint)) {
    const fingerprint = Object.fromEntries(Object.keys(adventureFingerprintSchema.properties)
      .map((field) => [field, boundedGeneratedText(value.adventureFingerprint[field], 160)]));
    if (Object.values(fingerprint).some(Boolean)) normalized.adventureFingerprint = fingerprint;
  }
  if (value.narrationGuide !== undefined) normalized.narrationGuide = boundedGeneratedText(value.narrationGuide, 600);
  return {
    ...normalized,
    pages: value.pages.map((page) => {
      if (!page || typeof page !== "object" || Array.isArray(page)) return page;
      return {
        ...page,
        title: stripPageLabelPrefix(page.title),
        beat: typeof page.beat === "string" && page.beat ? page.beat : "story beat",
        mood: typeof page.mood === "string" && page.mood ? page.mood : "warm",
        ...(page.narrationDirection !== undefined
          // Frozen pages compare directions exactly. Preserve existing
          // whitespace while bounding optional generated metadata.
          ? { narrationDirection: typeof page.narrationDirection === "string" ? page.narrationDirection.slice(0, 220) : "" }
          : {}),
      };
    }),
  };
}

export function stripPageLabelPrefix(value) {
  if (typeof value !== "string") return value;
  const pageNumber = String.raw`(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine)`;
  const namedLabel = String.raw`(?:(?:page|chapter)\s*(?:number|no\.?|#)?\s*${pageNumber}|(?:p|pg)\.?\s*\d{1,3})`;
  const labelOnly = new RegExp(
    String.raw`^\s*${namedLabel}\s*(?:[:.\-–—|]\s*)?$`,
    "iu",
  );
  const prefix = new RegExp(
    String.raw`^\s*(?:${namedLabel}|\d{1,3})\s*(?:(?:[:.\-–—|]\s*)|\s+)(.+)$`,
    "iu",
  );
  let title = value.trim();
  for (let pass = 0; pass < 3; pass += 1) {
    if (labelOnly.test(title)) return "";
    const match = title.match(prefix);
    const candidate = match?.[1]?.trim();
    if (!candidate || candidate.length < 2) break;
    title = candidate;
  }
  return title;
}

function pageTitleHasLabel(value) {
  if (typeof value !== "string") return false;
  const pageNumber = String.raw`(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine)`;
  return new RegExp(
    String.raw`(?:^\s*\d{1,3}\s*(?:[:.\-–—|]|\s)|\b(?:page|chapter)\s*(?:number|no\.?|#)?\s*${pageNumber}\b|\b(?:p|pg)\.?\s*\d{1,3}\b)`,
    "iu",
  ).test(value);
}

function storyUsesExactLabel(story, label) {
  // A parent's final full stop is punctuation, not part of the name. iPhone
  // smart quotes and ordinary apostrophes also name the same creation. Keep
  // creationName verbatim, but never buy a full rewrite for typography in prose.
  const normalize = (text) => text.normalize("NFKC").replace(/[‘’]/gu, "'").replace(/\s+/gu, " ");
  const name = normalize(label).trim().replace(/[.!?…]+$/u, "").trim();
  if (!name) return true;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const exactLabel = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=[^\\p{L}\\p{N}]|$)`, "iu");
  const pages = Array.isArray(story?.pages) ? story.pages : [];
  const storyText = [story?.title, ...pages.flatMap((page) => [page?.title, page?.text])]
    .filter((value) => typeof value === "string")
    .join(" ");
  return exactLabel.test(normalize(storyText));
}

function isSupportedImage(value) {
  return typeof value === "string"
    && value.length <= 6_500_000
    && /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=\s]+$/i.test(value);
}

function findOutputText(response) {
  for (const output of response.output ?? []) {
    if (output.type !== "message") continue;
    for (const item of output.content ?? []) {
      if (item.type === "output_text" && item.text) return item.text;
    }
  }
  return null;
}

function findRefusal(response) {
  for (const output of response.output ?? []) {
    for (const item of output.content ?? []) {
      if (item.type === "refusal" && item.refusal) return item.refusal;
    }
  }
  return null;
}

function isCompleteStoryContractResult(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  // Old signed classifier jobs can finish with their original response shape.
  // New requests always require the explicit listening verdict and retelling.
  if (value.listeningEase !== undefined || value.childRetelling !== undefined) {
    if (!["easy", "too-complex"].includes(value.listeningEase)
      || !["goal", "problem", "solution"].every((key) => typeof value.childRetelling?.[key] === "string"
        && value.childRetelling[key].trim().length > 0 && value.childRetelling[key].length <= 200)) return false;
  }
  return new Set(["honored", "violated"]).has(value.safePeril)
    && new Set(["flows", "breaks"]).has(value.pagesFlow)
    && new Set(["earned", "unearned"]).has(value.endingEarned)
    && new Set(["honored", "violated"]).has(value.samDrives)
    && new Set(["honored", "violated"]).has(value.creationMatters)
    && new Set(["engaging", "flat"]).has(value.engaging)
    && typeof value.notes === "string";
}

export function validateStory(value, drawingHint = "", expectedRecipe = {}) {
  const errors = [];
  const advisories = [];
  const addError = (code, message) => errors.push({ code, message });

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      ok: false,
      totalWords: 0,
      errors: [{ code: "story-shape", message: "Return one JSON story object." }],
    };
  }

  // Provider metadata is bounded in applyStoryArc before this validation.
  // Missing or unusable optional history must never force a paid rewrite.
  if (value.narrationGuide !== undefined) validateString(value.narrationGuide, 0, 600, "narration-guide", "narrationGuide", addError);
  const hasScenes = (Array.isArray(value.pages) && value.pages.some((page) => page?.scene !== undefined)) || value.scenePlanVersion === 1;
  const design = normalizeStoryDesign(value.storyDesign);
  if (value.storyDesign !== undefined && !design) addError("story-design", "Return three distinct bounded ideas, a chosen idea, meaningful developments, a setting and at most two new characters.");
  if (design) {
    const reservedNames = ["Sam", value.creationName, expectedRecipe.villainProfile?.name, expectedRecipe.supportingCharacter?.name]
      .filter(Boolean).map((name) => name.toLowerCase());
    if (design.cast.some(({ name }) => reservedNames.includes(name.toLowerCase()))) {
      addError("story-design-cast", "New story characters must not duplicate Sam, the creation, or the selected familiar cast.");
    }
  }
  validateString(value.title, 3, 90, "title", "title", addError);
  const samAdventure = expectedRecipe.storyMode === "sam-adventure";
  if (value.storyMode !== undefined && value.storyMode !== (expectedRecipe.storyMode ?? "creation")) {
    addError("story-mode", "Keep the requested story type.");
  }
  if (samAdventure) {
    if (value.storyMode !== "sam-adventure" || value.creationType !== "NONE"
      || value.creationName !== "" || value.drawingSummary !== ""
      || !Array.isArray(value.creationDescriptors) || value.creationDescriptors.length !== 0
      || !Array.isArray(value.physicalFeatures) || value.physicalFeatures.length !== 0) {
      addError("story-sam-adventure", "Sam adventures have no creation: use NONE, empty creation strings and empty feature arrays.");
    }
  } else {
    validateString(value.creationName, 1, 90, "creation-name", "creationName", addError);
    validateString(value.drawingSummary, 8, 320, "drawing-summary", "drawingSummary", addError);
    if (value.creationType === "NONE") addError("story-creation-type", "An uploaded creation cannot use creationType NONE.");
  }
  validateString(value.visualBible, 80, 900, "visual-bible", "visualBible", addError);
  const intensity = STORY_INTENSITIES.includes(expectedRecipe.intensity)
    ? expectedRecipe.intensity
    : "MILD";
  const profile = intensityProfiles[intensity];
  // No stated lesson at any intensity: meaning lives in what happened.
  if (value.moral !== "") {
    addError("moral-empty", "Set moral to the empty string; do not state a lesson.");
  }
  if (typeof value.intensity === "string" && value.intensity !== intensity) {
    addError("story-intensity", `Copy the requested intensity "${intensity}" exactly.`);
  }
  if (typeof value.synopsis === "string") {
    childSafetyProseViolations(value.synopsis, intensity).forEach((violation) => {
      advisories.push({ code: `story-synopsis-lexical-${violation.code}`, message: violation.message });
    });
  }
  if (typeof value.worldId === "string") {
    // Strict membership: the fuzzy legacy-alias resolver would wave through an
    // invented world id by mapping it to its nearest committed neighbour.
    const world = STORY_WORLD_IDS.includes(value.worldId) ? STORY_WORLDS[value.worldId] : null;
    const original = value.worldId === ORIGINAL_WORLD_ID && design?.setting.kind === "original";
    if (value.worldId === ORIGINAL_WORLD_ID && !original) {
      addError("story-world-id", "An original world needs a complete original storyDesign.setting.");
    } else if (!original && !world) {
      addError("story-world-id", "Set worldId to one committed world id.");
    } else if (value.worldName !== (original ? design.setting.name : world.name)) {
      addError("story-world-name", "Keep worldName exactly equal to the selected or designed setting's name.");
    }
    if (design && ((original ? "original" : "familiar") !== design.setting.kind
      || design.setting.name !== value.worldName)) {
      addError("story-setting", "The setting kind and name must agree with worldId and worldName.");
    }
    if (expectedRecipe.scenarioId && expectedRecipe.scenarioId !== "auto-world"
      && value.worldId !== (expectedRecipe.scenarioId === ORIGINAL_WORLD_ID ? ORIGINAL_WORLD_ID : canonicalStoryWorldId(expectedRecipe.scenarioId))) {
      addError("story-world-selection", "Use exactly the world the family selected.");
    }
    if (expectedRecipe.returnAdventure?.worldId === ORIGINAL_WORLD_ID
      && JSON.stringify(design?.setting) !== JSON.stringify(normalizeStorySetting(expectedRecipe.returnAdventure.setting))) {
      addError("story-return-setting", "Preserve the selected adventure's saved setting exactly; invent new events there.");
    }
  }

  const descriptors = Array.isArray(value.creationDescriptors) ? value.creationDescriptors : [];
  if (!samAdventure && descriptors.length !== 3) {
    addError(
      "creation-descriptors-count",
      "creationDescriptors must contain exactly three fixed physical phrases.",
    );
  }
  descriptors.forEach((descriptor, index) => {
    validateString(
      descriptor,
      3,
      100,
      `creation-descriptor-${index + 1}`,
      `creationDescriptors[${index}]`,
      addError,
    );
  });
  if (descriptors.length === 3
    && descriptors.every((descriptor) => typeof descriptor === "string")
    && new Set(descriptors.map(normalizeComparable)).size !== 3) {
    addError("creation-descriptors-unique", "Use three different creationDescriptors.");
  }

  const pages = Array.isArray(value.pages) ? value.pages : [];
  if (pages.length !== 9) {
    addError("page-count", "Return exactly nine pages.");
  }

  let totalWords = 0;
  pages.forEach((page, index) => {
    const pageNumber = index + 1;
    if (!page || typeof page !== "object" || Array.isArray(page)) {
      addError(`page-${pageNumber}-shape`, `Page ${pageNumber} must be an object.`);
      return;
    }

    if (samAdventure && hasScenes && (page.scene?.vehicleState !== "unchanged" || page.scene?.vehicleChange !== "")) addError(`page-${pageNumber}-scene`, "Sam adventures have no vehicle-state changes.");
    if (hasScenes && !normalizeScene(page.scene)) addError(`page-${pageNumber}-scene`, "Describe this page with a complete scene; unchanged vehicles have no vehicleChange.");
    if (page.narrationDirection !== undefined) validateString(page.narrationDirection, 0, 220, `page-${pageNumber}-narration-direction`, "narrationDirection", addError);
    if (hasScenes && pageNumber === 9 && !["calm", "relieved"].includes(page.scene?.tension)) addError("page-9-scene", "The final scene is safe and calm or relieved.");
    validateString(page.title, 2, 60, `page-${pageNumber}-title`, `page ${pageNumber} title`, addError);
    if (pageTitleHasLabel(page.title)) {
      addError(
        `page-${pageNumber}-title-label`,
        `Give page ${pageNumber} a short evocative title without a page, chapter, or number label.`,
      );
    }
    validateString(page.text, 150, 850, `page-${pageNumber}-text`, `page ${pageNumber} text`, addError);
    validateString(page.imageAlt, 8, 220, `page-${pageNumber}-alt`, `page ${pageNumber} imageAlt`, addError);
    validateString(
      page.illustrationPrompt,
      40,
      900,
      `page-${pageNumber}-prompt`,
      `page ${pageNumber} illustrationPrompt`,
      addError,
    );
    if (typeof page.text === "string") {
      const pageWords = countWords(page.text);
      totalWords += pageWords;
      const minimumPageWords = design ? 20 : profile.minimumPageWords;
      if (pageWords < minimumPageWords) {
        addError(
          `page-${pageNumber}-completeness`,
          `Page ${pageNumber} must contain at least ${minimumPageWords} words of story prose at ${intensity} intensity.`,
        );
      }
      if (profile.maximumPageWords !== null && pageWords > profile.maximumPageWords) {
        addError(
          `page-${pageNumber}-word-limit`,
          `Page ${pageNumber} must stay at or below ${profile.maximumPageWords} words at ${intensity} intensity.`,
        );
      }
      childSafetyProseViolations(page.text, intensity).forEach((violation) => {
        advisories.push({ code: `page-${pageNumber}-lexical-${violation.code}`, message: violation.message });
      });
      const soundExpressions = onomatopoeiaExpressions(page.text);
      if (soundExpressions.length > 1) {
        addError(
          `page-${pageNumber}-onomatopoeia`,
          `Use at most one onomatopoeic sound expression on page ${pageNumber}. The counter found: ${soundExpressions.join(", ")}.`,
        );
      }
    }

    // The model names its own beat and mood; narration and art read them as
    // free direction, so they only have to be short usable strings.
    validateString(page.beat, 3, 60, `page-${pageNumber}-beat`, `page ${pageNumber} beat`, addError);
    validateString(page.mood, 3, 40, `page-${pageNumber}-mood`, `page ${pageNumber} mood`, addError);
    const cast = Array.isArray(page.charactersPresent) ? page.charactersPresent : [];
    if (cast.length < 1 || cast.length > 8
      || !cast.every((name) => typeof name === "string" && name.trim().length > 0 && name.length <= 90)) {
      addError(`page-${pageNumber}-cast-shape`, `Give page ${pageNumber} an explicit charactersPresent list.`);
    }
  });

  // The one hard promise: Sam and the creation are the heroes of this story.
  const castedPages = (name) => pages.filter((page) => (
    arrayContainsExactName(page?.charactersPresent, name)
  )).length;
  if (pages.length === 9) {
    const pageOneCast = Array.isArray(pages[0]?.charactersPresent) ? pages[0].charactersPresent : [];
    if ((!design && pageOneCast.length !== (samAdventure ? 1 : 2))
      || !arrayContainsExactName(pageOneCast, "Sam")
      || (!samAdventure && typeof value.creationName === "string"
        && !arrayContainsExactName(pageOneCast, value.creationName))) {
      addError("story-heroes-page-1", design ? "The opening must include Sam and the uploaded creation when present; list any other visible figures or groups explicitly." : samAdventure ? "Page 1's charactersPresent is exactly [Sam]; this page anchors Sam's appearance." : "Page 1's charactersPresent is exactly [Sam, creationName]; the clean two-hero page anchors every later picture.");
    }
    if (castedPages("Sam") < 5
      || (!samAdventure && typeof value.creationName === "string" && castedPages(value.creationName) < 5)) {
      addError("story-heroes-presence", samAdventure ? "Keep Sam present on most pages; he is the hero." : "Keep Sam and the creation present on most pages; they are the heroes.");
    }
  }

  if (profile.minimumTotalWords !== null && totalWords < profile.minimumTotalWords) {
    addError(
      "story-word-count-low",
      `${intensity} stories need at least ${profile.minimumTotalWords} words across nine pages (target ${profile.targetWords} per page).`,
    );
  }
  if (profile.maximumTotalWords !== null && totalWords > profile.maximumTotalWords) {
    addError(
      "story-word-count-high",
      `${intensity} stories must stay at or below ${profile.maximumTotalWords} words across nine pages (target ${profile.targetWords} per page).`,
    );
  }

  if (drawingHint) {
    if (value.creationName !== drawingHint) {
      addError("label-creation-name", `Set creationName to the exact parent label "${drawingHint}".`);
    }
    if (!storyUsesExactLabel(value, drawingHint)) {
      // The prompt requires the parent label in metadata, not every narrative
      // reference. "His sports car" is natural prose for "Sam's sports car".
      // Keep this visible for review without buying a full nine-page rewrite.
      // The exact creationName, illustrated cast and plot contract stay checked.
      advisories.push({ code: "label-story-text", message: "The parent label does not appear verbatim in the narrative." });
    }
  }

  const narrativeText = storyNarrativeText(value);
  const totalOnomatopoeia = pages.reduce(
    (total, page) => total + countOnomatopoeia(page?.text ?? ""),
    0,
  );
  if (totalOnomatopoeia > 4) {
    addError(
      "story-onomatopoeia-total",
      "Use at most four onomatopoeic sound expressions in the whole story.",
    );
  }
  if (expectedRecipe.scenarioId && scenarioNarrativePatterns[expectedRecipe.scenarioId]) {
    const scenarioPattern = scenarioNarrativePatterns[expectedRecipe.scenarioId];
    if (!scenarioPattern.test(narrativeText)) {
      const scenarioTitle = typeof expectedRecipe.scenario === "string"
        ? expectedRecipe.scenario.split(" — ")[0]
        : "chosen world";
      addError("recipe-scenario-story", `Make the selected world "${scenarioTitle}" visible in the narrative action.`);
    }
  }
  if (expectedRecipe.badGuy) {
    const badGuyName = expectedRecipe.badGuy.split(",")[0];
    if (!containsNormalizedPhrase(narrativeText, badGuyName)) {
      addError("recipe-villain-story", `Use the selected villain "${badGuyName}" in the story.`);
    }
  } else if (Object.hasOwn(expectedRecipe, "badGuy")) {
    const knownBadGuyNames = Object.values(badGuys).map((description) => description.split(",")[0]);
    if (knownBadGuyNames.some((name) => containsKnownVillainName(narrativeText, name))) {
      addError("recipe-no-villain", "Remove every villain or bad guy from this story recipe.");
    }
  }

  return { ok: errors.length === 0, totalWords, errors, advisories };
}

// Lexical matches are diagnostic hints only. Every deliverable story still
// passes the required contextual semantic safety judge before it can ship.
function childSafetyProseViolations(text, intensity = "MILD") {
  const mechanicalSafetyText = text
    // These subjects are unambiguously non-living components. Keep the list
    // narrow: a robot, creature, or named character is not normalized, so
    // literal death language about a living figure still produces a
    // lexical advisory below. Vehicle and machine failure is an expressly
    // allowed story stake, including present-tense phrases such as “the lights
    // die” or “the car is dying.”
    .replace(
      /\b(?:machines?|vehicles?|cars?|trucks?|creations?|racers?|rovers?|boats?|ships?|rockets?|gliders?|engines?|motors?|batter(?:y|ies)|generators?|alternators?|starters?|ignition|power|brakes?|steering|throttle|gearbox(?:es)?|transmissions?|fuel gauges?|dashboards?|horns?|radios?|wipers?|headlights?|lamps?|lights?|jets?|siphons?|turbines?|reels?|crushers?)\s+(?:(?:will|would|could|might|may|must|shall)\s+|(?:is|was|has|had)\s+(?:(?:about|going)\s+to\s+)?|(?:about|going)\s+to\s+)?(?:(?:coughed|sputtered|spluttered|shuddered|rattled|stalled|flickered|dimmed)(?:\s+\w+)?,?\s+(?:and\s+|then\s+)?){0,2}(?:(?:finally|suddenly|completely)\s+)?(?:die|died|dies|dying)(?:\s+(?:one\s+by\s+one|at\s+last))?\b/giu,
      "mechanical component stopped",
    )
    .replace(
      /\b(?:machines?|vehicles?|cars?|trucks?|creations?|racers?|rovers?|boats?|ships?|rockets?|gliders?|engines?|motors?|batter(?:y|ies)|generators?|alternators?|starters?|ignition|power|brakes?|steering|throttle|gearbox(?:es)?|transmissions?|fuel gauges?|dashboards?|horns?|radios?|wipers?|headlights?|lamps?|lights?|jets?|siphons?|turbines?|reels?|crushers?)\s+(?:(?:finally|suddenly|completely)\s+)?(?:(?:is|was|went|fell|lay|stayed|had\s+gone)\s+|(?:will|would|could|might|may|must|shall)\s+(?:be|go|fall|lie|stay)\s+)?(?:(?:finally|suddenly|completely|stone)\s+)?dead\b/giu,
      "mechanical component stopped",
    )
    .replace(
      /\bdead[\s-]+(?:machines?|vehicles?|cars?|trucks?|creations?|racers?|rovers?|boats?|ships?|rockets?|gliders?|engines?|motors?|batter(?:y|ies)|generators?|alternators?|starters?|ignition|power|brakes?|steering|throttle|gearbox(?:es)?|transmissions?|fuel gauges?|dashboards?|horns?|radios?|wipers?|headlights?|lamps?|lights?|jets?|siphons?|turbines?|reels?|crushers?)\b/giu,
      "stopped mechanical component",
    )
    .replace(
      /\b(?:machines?|vehicles?|cars?|trucks?|creations?|racers?|rovers?|boats?|ships?|rockets?|gliders?|engines?|motors?|batter(?:y|ies)|generators?|alternators?|starters?|ignition|power|brakes?|steering|throttle|gearbox(?:es)?|transmissions?|fuel gauges?|dashboards?|horns?|radios?|wipers?|headlights?|lamps?|lights?|jets?|siphons?|turbines?|reels?|crushers?)['\u2019]s\s+death\b/giu,
      "mechanical component failure",
    )
    .replace(
      /\bdeath\s+of\s+(?:the\s+|a\s+|an\s+|its\s+|their\s+|his\s+|her\s+)?(?:machines?|vehicles?|cars?|trucks?|creations?|racers?|rovers?|boats?|ships?|rockets?|gliders?|engines?|motors?|batter(?:y|ies)|generators?|alternators?|starters?|ignition|power|brakes?|steering|throttle|gearbox(?:es)?|transmissions?|fuel gauges?|dashboards?|horns?|radios?|wipers?|headlights?|lamps?|lights?|jets?|siphons?|turbines?|reels?|crushers?)\b/giu,
      "failure of the mechanical component",
    )
    .replace(
      /\b(?:kill|kills|killed|killing)\s+(?:the\s+)?(?:engines?|motors?|batter(?:y|ies)|generator|alternator|starter|ignition|power|brakes?|steering|throttle|gearbox|transmission|fuel gauge|dashboard|horn|radio|wipers?|headlights?|lamps?|lights?)\b/giu,
      "stopped the mechanical component",
    )
    .replace(
      /\b(?:sound|roar|rumble|whine|echo|hum|light|glow|beam|flame|fire|spark|signal|siren|alarm|engine note|road|route|lane|trail|track|ramp|bridge)\s+(?:die|died|dies|dying)(?:\s+(?:away|down|out|behind them|behind him))?\b/giu,
      "sound faded",
    );
  // These established route/position idioms describe geometry, not death.
  // Normalize them before applying the deliberately conservative lexical
  // checks; literal or unrecognized uses of "dead" remain review hints.
  const safetyText = mechanicalSafetyText
    // Adventure prose often borrows a few transport and geometry idioms that
    // contain weapon nouns without depicting a weapon. Normalize only the
    // complete, unambiguous construction; a literal knife, gun, rifle, bomb,
    // sword, or spear still produces a lexical review hint below.
    .replace(/\bknife[\s-]+edge(?:d)?\b/giu, "narrow")
    .replace(/\bsword[\s-]+straight\b/giu, "perfectly straight")
    .replace(
      /\bgun\s+(?:the\s+)?(?:engine|motor|throttle)\b/giu,
      "accelerate",
    )
    .replace(
      /\bbomb(?:s)?\s+(?:down|along|through|past|up)\b/giu,
      "race along",
    )
    .replace(/\brifle(?:s)?\s+through\b/giu, "search through")
    .replace(
      /\bdead[\s-]+(?:ahead|air|cent(?:er|re)|end(?:ed|s|ings?)?|halt|heat|last|level|on|quiet|set|silence|silent|still|stop|straight|weight|zone)\b/giu,
      "position",
    )
    .replace(/\b(?:in\s+)?the\s+dead\s+of\s+(?:night|winter)\b/giu, "at midnight")
    // Storm and speed imagery borrows weapon nouns without depicting weapons,
    // and high-intensity prose reaches for exactly these figures.
    .replace(/\b(?:spear|dagger|arrow)s?\s+of\s+(?:light|lightning|rain|ice|frost|sunlight|fire|flame)\b/giu, "shafts of light")
    .replace(/\blike\s+a\s+bomb\b/giu, "like thunder")
    .replace(/\b(?:like|as\s+sharp\s+as)\s+(?:a\s+)?(?:daggers?|kni(?:fe|ves)|spears?|arrows?)\b/giu, "needle-sharp")
    .replace(/\btortured\s+(?:metal|steel|hinges?|gears?|frames?|timbers?)\b/giu, "twisted metal")
    .replace(/\bcruel\s+(?:wind|cold|sea|current|angle|luck|twist|gust)\b/giu, "harsh wind")
    // Saying that nobody was hurt is reassurance, not injury.
    .replace(/\b(?:no one|nobody|none of them|neither of them)\s+(?:was|were|got)\s+(?:hurt|injured|harmed)\b/giu, "everyone was safe")
    .replace(/\bwithout\s+(?:injury|injuries|a scratch|a bruise)\b/giu, "safely");
  const violations = childSafetyProseRules
    .filter((rule) => rule.pattern.test(safetyText))
    .map(({ code }) => ({ code, message: "Review this passage in context for actual child-inappropriate harm; figurative language, negation and machine failure are not violations." }));
  if (intensity === "MILD" && containsHarmfulExplosion(text)) {
    violations.push({
      code: "harmful-explosion",
      message: "Review whether this is an actual harmful explosion or a harmless figurative or playful effect.",
    });
  }
  return violations;
}

function containsHarmfulExplosion(text) {
  const sentences = text.split(/(?<=[.!?])\s+|\n+/u);
  return sentences.some((sentence) => sentence
    .split(/\s*(?:[,;—]|\bwhile\b|\bwhereas\b|\balthough\b|\bbut\b)\s*/iu)
    .some((clause) => {
      if (!/\b(?:explode|explodes|exploded|exploding|explosion|explosions|detonate|detonates|detonated|detonating|detonation)\b/iu.test(clause)) {
        return false;
      }
      if (/\b(?:never|cannot|can't|could not|couldn't|did not|didn't|does not|doesn't|will not|won't|would not|wouldn't)\s+(?:ever\s+)?(?:explode|explodes|exploded|detonate|detonates|detonated)\b/iu.test(clause)) {
        return false;
      }
      if (/\bexplode(?:s|d|ing)? with (?:laughter|joy|delight|excitement)\b/iu.test(clause)) {
        return false;
      }
      if (/\b(?:hurt|hurts|hurtful|harm|harms|harmed|injure|injures|injured|wound|wounds|wounded|burn|burns|burned|knock|knocks|knocked|hit|hits|struck|blast|blasts|blasted|damage|damages|damaged)\b/iu.test(clause)) {
        return true;
      }
      return !/\b(?:harmless|harmlessly|fizzle|fizzles|fizzled|fizzling|no one (?:was|got) hurt|without (?:hurting|harming|injuring) anyone|only (?:a )?(?:puff|spray|shower) of (?:sparks?|confetti|bubbles?))\b/iu.test(clause);
    }));
}

function storyNarrativeText(value) {
  const pages = Array.isArray(value?.pages) ? value.pages : [];
  return pages.map((page) => page?.text)
    .filter((item) => typeof item === "string")
    .join(" ");
}

function sameStringArray(left, right) {
  return Array.isArray(left)
    && Array.isArray(right)
    && left.length === right.length
    && left.every((value, index) => value === right[index]);
}

function arrayContainsExactName(values, name) {
  if (!Array.isArray(values) || typeof name !== "string") return false;
  // "The Fog Pirate" and "Fog Pirate" are the same figure; a leading article
  // must not fail the presence check.
  const stripArticle = (text) => normalizeComparable(text).replace(/^the\s+/u, "");
  const expected = stripArticle(name);
  return expected.length > 0 && values.some((value) => stripArticle(value) === expected);
}

function validateString(value, minLength, maxLength, code, label, addError) {
  // Length caps are sizing guards for prompts and tokens, not story rules. The
  // stated cap is what the storyteller is asked for; a small grace above it
  // keeps a three-characters-over beat from killing a whole paid story, which
  // is exactly how one live run died (a 223-character obstacle against 220).
  const gracedMax = maxLength + Math.max(12, Math.ceil(maxLength * 0.1));
  if (typeof value !== "string" || value.length < minLength || value.length > gracedMax) {
    addError(code, `${label} must be ${minLength}–${maxLength} characters.`);
  }
}

function countWords(value) {
  return value.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

const styleTierProseCode = (code) => code === "prose-repetition"
  || code === "prose-page-1-want-pasted"
  || code === "prose-page-1-dialogue-cap"
  || code === "prose-page-9-moral-appended"
  || /^page-[1-9]-onomatopoeia$/u.test(code)
  || code === "story-onomatopoeia-total";

export function proseValidationIsStyleOnly(validation) {
  const errors = validation?.errors ?? [];
  return errors.length > 0 && errors.every((error) => styleTierProseCode(error?.code));
}

export function countOnomatopoeia(value) {
  return onomatopoeiaExpressions(value).length;
}

export function countStoryOnomatopoeia(story) {
  const perPage = (story?.pages ?? []).map((page) => countOnomatopoeia(page?.text ?? ""));
  return { perPage, total: perPage.reduce((sum, count) => sum + count, 0) };
}

// The budget exists to stop comic-book sound effects peppering the prose:
// "Boom!", "Whoosh!", "Tick-tock!". It was counting any appearance of these
// words, which are ordinary English and unavoidable in these worlds — Brick
// City is built on clicking and snapping bricks, Dinosaur Valley on a rumbling
// valley, and a crack in a bridge is a noun about stone, not a noise. Worse,
// it counted "snap" but not "snapped", so it never measured what it claimed.
//
// A sound effect is one written as its own beat, set apart from the sentence
// around it. Ordinary use of the same word inside a real sentence is prose, and
// prose is what this story wants.
function onomatopoeiaExpressions(value) {
  if (typeof value !== "string" || !value) return [];
  const expressions = [];
  let previousSound = "";
  for (const segment of value.split(/[.!?;:,—–\n]+/u)) {
    const cleaned = segment.replace(/["“”'‘’()[\]]/gu, " ").trim();
    if (!cleaned) continue;
    const words = [...cleaned.matchAll(/\p{L}+(?:[-’']\p{L}+)*/gu)].map((match) => match[0]);
    // Allow a short burst like "Tick-tock" or "Beep beep", but nothing that
    // carries the sentence's meaning.
    if (words.length === 0 || words.length > 3) {
      previousSound = "";
      continue;
    }
    const everyWordIsSound = words.every((word) => word
      .split(/[-’']/u)
      .every((part) => ONOMATOPOEIA_WORDS.has(part.toLocaleLowerCase("en"))));
    if (!everyWordIsSound) {
      previousSound = "";
      continue;
    }
    const normalizedSound = normalizeComparable(cleaned);
    if (normalizedSound !== previousSound) expressions.push(cleaned);
    previousSound = normalizedSound;
  }
  return expressions;
}

function normalizeComparable(value) {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function containsNormalizedPhrase(text, phrase) {
  const normalizedText = normalizeComparable(text);
  const normalizedPhrase = normalizeComparable(phrase);
  return normalizedPhrase.length > 0
    && ` ${normalizedText} `.includes(` ${normalizedPhrase} `);
}

function containsKnownVillainName(text, name) {
  const nameWithoutArticle = name.replace(/^The\s+/iu, "");
  if (!nameWithoutArticle.includes(" ")) {
    const escapedName = nameWithoutArticle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapedName}(?=$|[^\\p{L}\\p{N}])`, "u").test(text);
  }
  return containsNormalizedPhrase(text, name)
    || containsNormalizedPhrase(text, nameWithoutArticle);
}
