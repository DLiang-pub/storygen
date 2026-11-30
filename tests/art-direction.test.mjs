import assert from "node:assert/strict";
import test from "node:test";

import { createArtToken, createPageOneAnchorToken } from "../app/api/generation-token.js";
import {
  buildImagePrompt,
  createPageImageResponse,
  vehicleStateForPage,
} from "../app/api/generate-page-image/page-image-generator.js";
import { buildVehicleStatePrompt } from "../app/api/generate-vehicle-states/vehicle-state-generator.js";
import {
  STORY_VILLAINS,
  STORY_VILLAIN_IDS,
  villainContextPlateForPage,
} from "../app/story-assets.js";

const RETIRED_NAMES = new Set([
  "The Patchwork Prowler",
  "Torque Toad",
  "The Gloom Gull",
  "The Frostbell Giant",
  "The Cloud Crank",
  "The Echo Mole",
  "The Tide Tinkerer",
  "The Ribbon Racer",
  "The Sootcap Collector",
]);

const MINECRAFT_VILLAIN_IDS = ["minecraft-zombie", "minecraft-ender-dragon", "minecraft-creeper"];
const ORIGINAL_VILLAIN_IDS = [
  "patchwork-prowler", "torque-toad", "gloom-gull", "frostbell-giant", "cloud-crank",
  "echo-mole", "tide-tinkerer", "ribbon-racer", "sootcap-collector",
];

function artPlan(intensity = "THRILLING") {
  return {
    title: "The Last Light Run",
    storyTitle: "The Last Light Run",
    creationName: "Red Wing Car",
    creationType: "VEHICLE",
    intensity,
    drawingSummary: "A red block-built car with four black wheels, two lamps, and one blue wing.",
    drawingHint: "red wing car",
    visualBible: "Painted paper, fixed red body, four black wheels, one blue wing.",
    moral: "Trying hard always pays off.",
    creationDescriptors: ["exactly four black wheels", "one blue wing", "two yellow headlamps"],
    physicalFeatures: ["exactly four black wheels", "one blue wing", "two yellow headlamps"],
    costOfFailure: "If Sam is late, the storm will crush the last bridge to Lantern City.",
    tickingResource: {
      name: "the cracked battery gauge",
      page4: "three bars remain while rain begins",
      page5: "one bar flickers after the collision",
      page6: "the final red segment is going dark as the bridge splits",
    },
    lastingConsequence: "The blue wing snaps at its tip and the missing piece remains in the ravine.",
    page8ChildAction: "Sam hooks the broken blue wing around the release bar and pulls it down before the Road Ripper can strike again.",
    safeEndingHook: "Far beyond the warm garage window, one unfamiliar red light blinks twice.",
    pages: Array.from({ length: 9 }, (_, index) => ({
      title: `Page ${index + 1}`,
      text: `Locked action for page ${index + 1}; the damage and resource state are shown exactly.`,
      beat: `Locked beat ${index + 1}.`,
      mood: index === 5 ? "frightened but calculating at the danger peak" : "determined",
      illustrationPrompt: index === 4
        ? "Show the page-5 collision snapping the blue wing tip as the battery gauge falls to one bar."
        : index === 7
          ? "Show Sam hooking the broken blue wing around the release bar and pulling it down."
          : `Show the exact page-${index + 1} action in one scene.`,
      charactersPresent: ["Sam", "Red Wing Car", "The Road Ripper"],
    })),
  };
}

function canonicalReference(seed) {
  return new Blob([new Uint8Array(180).fill(seed)], { type: "image/webp" });
}

function providerWebpBase64() {
  const bytes = Buffer.alloc(192, 9);
  bytes.write("RIFF", 0, "ascii");
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WEBP", 8, "ascii");
  return bytes.toString("base64");
}

test("the adventure roster has nine original industrial adversaries and three art plates each", () => {
  const activePaths = [];
  for (const id of ORIGINAL_VILLAIN_IDS) {
    const villain = STORY_VILLAINS[id];
    assert.equal(villain.id, id);
    assert.equal(RETIRED_NAMES.has(villain.name), false, `${id} still uses its retired whimsical name`);
    assert.match(villain.description, /block|blocks|blockwork|cuboid|geometric|armour|armoured|steel|stone|furnace/iu, `${id} silhouette`);
    assert.match(villain.description, /glowing[^.]{0,40}(?:eyes|sensor lights)|sensor lights glowing/iu, `${id} glowing face`);
    assert.match(villain.method, /tear|dismantl|hunt|fracture|shredd|drag|flood|ram|ignit/iu, `${id} method`);
    assert.match(villain.weakness, /feature|build|prop|wheel|wing|fin|flag|spoke|hook|lamp|panel|mirror|tool|noisemaker|beacon|shield/iu, `${id} reachable weakness`);
    assert.match(villain.scaleAndTemperament, /;|,/u, `${id} scale and temperament detail`);
    for (const [kind, path] of [["reference", villain.reference], ["lair", villain.lair], ["menace", villain.menace]]) {
      assert.match(path, new RegExp(`^/story/assets/villains/.+-${kind}\\.webp$`, "u"), `${id} ${kind}`);
      activePaths.push(path);
    }
  }
  assert.deepEqual([...STORY_VILLAIN_IDS].sort(), [...ORIGINAL_VILLAIN_IDS, ...MINECRAFT_VILLAIN_IDS].sort());
  assert.equal(new Set(activePaths).size, 27);
});

test("Minecraft villains preserve their own anatomy and familiar behavior with neutral references", () => {
  const zombie = STORY_VILLAINS["minecraft-zombie"];
  const dragon = STORY_VILLAINS["minecraft-ender-dragon"];
  const creeper = STORY_VILLAINS["minecraft-creeper"];
  assert.match(zombie.description, /square green block head/iu);
  assert.match(zombie.description, /teal shirt, purple trousers/iu);
  assert.match(zombie.description, /exactly two.+arms.+exactly two.+legs/iu);
  assert.match(zombie.canonicalBehavior, /shambling pursuit/iu);
  assert.match(zombie.canonicalBehavior, /lamp or torch is not sunlight/iu);
  assert.match(dragon.description, /black angular.+purple.+four.+legs.+two.+wings/iu);
  assert.match(dragon.canonicalBehavior, /flies, circles, swoops and perches/iu);
  assert.match(dragon.canonicalBehavior, /purple lingering cloud/iu);
  assert.match(creeper.description, /mottled green cuboid/iu);
  assert.match(creeper.description, /exactly four.+feet.+no arms/iu);
  assert.match(creeper.canonicalBehavior, /distance interrupts its proximity fuse/iu);
  assert.match(creeper.canonicalBehavior, /At MILD.+never detonate it/iu);
  for (const id of MINECRAFT_VILLAIN_IDS) {
    const villain = STORY_VILLAINS[id];
    assert.equal(villain.reference, `/story/assets/villains/${id}-reference.webp`);
    assert.equal(villain.menace, undefined);
    assert.equal(villain.lair, undefined);
    assert.ok(villain.canonicalBehavior.length >= 100, `${id} canonical behavior`);
    assert.doesNotMatch(villain.method, /magnetic jaw|crusher|piston|furnace|siphon|turbine/iu);
  }
});

test("neutral-only villains never request absent context or duplicate the identity reference", () => {
  for (const id of MINECRAFT_VILLAIN_IDS) {
    for (const intensity of ["MILD", "ADVENTURE", "THRILLING"]) {
      for (const pageNumber of [1, 4, 6, 7, 8, 9]) {
        assert.equal(villainContextPlateForPage(id, pageNumber, intensity), null);
        for (const tension of ["calm", "suspenseful", "urgent", "relieved"]) {
          assert.equal(villainContextPlateForPage(id, pageNumber, intensity, { tension }), null);
        }
      }
    }
  }
  const original = STORY_VILLAINS["patchwork-prowler"];
  assert.deepEqual(villainContextPlateForPage(original.id, 2, "THRILLING", { tension: "urgent" }), {
    kind: "menace", path: original.menace,
  });
  assert.equal(villainContextPlateForPage(original.id, 7, "THRILLING", { tension: "calm" }), null);
});

test("higher intensities select menace and lair context plates without changing MILD", () => {
  const villain = STORY_VILLAINS["patchwork-prowler"];
  assert.equal(villainContextPlateForPage(villain.id, 6, "MILD"), null);
  assert.equal(villainContextPlateForPage(villain.id, 6, "unknown"), null);
  assert.deepEqual(villainContextPlateForPage(villain.id, 4, "ADVENTURE"), {
    kind: "menace",
    path: villain.menace,
  });
  assert.deepEqual(villainContextPlateForPage(villain.id, 6, "THRILLING"), {
    kind: "menace",
    path: villain.menace,
  });
  assert.deepEqual(villainContextPlateForPage(villain.id, 7, "THRILLING"), {
    kind: "lair",
    path: villain.lair,
  });
  assert.deepEqual(villainContextPlateForPage(villain.id, 8, "ADVENTURE"), {
    kind: "lair",
    path: villain.lair,
  });
  assert.equal(villainContextPlateForPage(villain.id, 9, "THRILLING"), null);
});

test("THRILLING page six uses the signed stakes and a turbulent painted-adventure composition", () => {
  const plan = artPlan("THRILLING");
  const prompt = buildImagePrompt(
    plan,
    "Lantern City — storm-dark tram arches.",
    `${STORY_VILLAINS["patchwork-prowler"].name}: ${STORY_VILLAINS["patchwork-prowler"].description}`,
    6,
    plan.pages[5].charactersPresent,
    "- Canonical reference rules.",
  );

  assert.match(prompt, /painted adventure-book illustration for readers aged 7–10/iu);
  assert.match(prompt, /Intensity: THRILLING/iu);
  assert.match(prompt, /storm will crush the last bridge/iu);
  assert.match(prompt, /final red segment is going dark as the bridge splits/iu);
  assert.match(prompt, /blue wing snaps at its tip/iu);
  assert.match(prompt, /darkest, most turbulent/iu);
  assert.match(prompt, /extreme low or high camera angle/iu);
  assert.match(prompt, /aggressive foreshortening/iu);
  assert.match(prompt, /loom beyond the frame/iu);
  assert.match(prompt, /motion blur or painted speed lines/iu);
  assert.match(prompt, /strong rim light, deep cast shadow, sparks, smoke/iu);
  assert.match(prompt, /firelight, or storm light/iu);
  assert.match(prompt, /no death, blood, gore, graphic injury/iu);
  assert.match(prompt, /changes camera, lighting, scale, and energy—not the established painted style/iu);
  assert.doesNotMatch(prompt, /Trying hard always pays off/iu);
});

test("pages four through six treat the exact resource state as a hard visual ceiling", () => {
  const plan = artPlan("THRILLING");
  for (const pageNumber of [4, 5, 6]) {
    const prompt = buildImagePrompt(
      plan,
      "Lantern City — storm-dark tram arches.",
      null,
      pageNumber,
      ["Sam", "Red Wing Car"],
      "refs",
    );
    assert.match(prompt, /RESOURCE DEPLETION — VISUALLY BINDING/iu);
    assert.match(prompt, new RegExp(plan.tickingResource[`page${pageNumber}`].replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "u"));
    assert.match(prompt, /hard visual ceiling/iu);
    assert.match(prompt, /Never show more remaining light, fuel, power, time, structural integrity, air, or clear route/iu);
    assert.match(prompt, /depletion must dominate exposure and visibility/iu);
    assert.match(prompt, /never by restoring the dwindling resource/iu);
  }

  const page6 = buildImagePrompt(plan, "Lantern City.", null, 6, ["Sam", "Red Wing Car"], "refs");
  assert.match(page6, /PAGE 6 DEPLETION PEAK/iu);
  assert.match(page6, /darkest exposure, least usable visibility/iu);
  assert.match(page6, /route described as nearly invisible must remain mostly swallowed/iu);
  assert.match(page6, /show a visibly severed edge immediately behind Sam/iu);

  const lightPlan = {
    ...plan,
    tickingResource: {
      name: "Lantern City's wayfinding lamps",
      page4: "four of six lamps still glow",
      page5: "only two lamps remain",
      page6: "the last lamp is a pencil-thin amber thread",
    },
  };
  const darkPage6 = buildImagePrompt(lightPlan, "Lantern City.", null, 6, ["Sam", "Red Wing Car"], "refs");
  assert.match(darkPage6, /LIGHT CEILING/iu);
  assert.match(darkPage6, /Windows, villain eyes, sparks, fire, and decorative lamps may be dim pinpricks only/iu);
  assert.match(darkPage6, /no broad spill, bright amber panels, second readable route/iu);
  assert.match(darkPage6, /tiny weak ember with no halo, bloom, beam, or pool of light/iu);

  const darkPage7 = buildImagePrompt(lightPlan, "Lantern City.", null, 7, ["Sam", "Red Wing Car"], "refs");
  assert.match(darkPage7, /UNRESOLVED RESOURCE — PRESERVE PAGE 6/iu);
  assert.match(darkPage7, /the last lamp is a pencil-thin amber thread/iu);
  assert.match(darkPage7, /Do not return to daylight, relight background lamps or windows/iu);
  assert.match(darkPage7, /A discovery on page 7 changes what Sam understands, never the physical resource/iu);

  const page3 = buildImagePrompt(plan, "Lantern City.", null, 3, ["Sam", "Red Wing Car"], "refs");
  assert.doesNotMatch(page3, /RESOURCE DEPLETION — VISUALLY BINDING/iu);
  const mildPage6 = buildImagePrompt(artPlan("MILD"), "Lantern City.", null, 6, ["Sam", "Red Wing Car"], "refs");
  assert.doesNotMatch(mildPage6, /RESOURCE DEPLETION — VISUALLY BINDING/iu);
});

test("villain weakness stays visually dormant through page six, is discovered on seven, and activates on eight", () => {
  const weakness = STORY_VILLAINS["patchwork-prowler"].weakness;
  const insight = "Sam realises the two amber safety reflectors can reverse the crusher only when both receive his headlamps together.";
  const action = "Sam swings Red Wing Car across the trench and aims both yellow headlamps at the two amber safety reflectors.";
  const plan = {
    ...artPlan("ADVENTURE"),
    villainWeakness: weakness,
    page7Insight: insight,
    page8ChildAction: action,
  };

  for (const pageNumber of [1, 2, 3, 4, 5, 6]) {
    const earlyPrompt = buildImagePrompt(plan, "Lantern City.", null, pageNumber, ["Sam", "Red Wing Car"], "refs");
    assert.equal(earlyPrompt.includes(weakness), false, `page ${pageNumber} leaked the signed weakness`);
    assert.equal(earlyPrompt.includes(insight), false, `page ${pageNumber} leaked the future insight`);
    if (pageNumber <= 3) {
      assert.doesNotMatch(earlyPrompt, /FUTURE VILLAIN SOLUTION/iu);
    } else {
      assert.match(earlyPrompt, /FUTURE VILLAIN SOLUTION — DETAILS WITHHELD/iu);
    }
  }

  const page6 = buildImagePrompt(plan, "Lantern City.", null, 6, ["Sam", "Red Wing Car"], "refs");
  assert.match(page6, /FUTURE VILLAIN SOLUTION — DETAILS WITHHELD/iu);
  assert.doesNotMatch(page6, /both exposed amber safety reflectors/iu);
  assert.doesNotMatch(page6, new RegExp(insight, "u"));
  assert.match(page6, /future vulnerability and Sam’s later insight are intentionally withheld/iu);
  assert.match(page6, /Do not add, spotlight, isolate, pair, activate, expose/iu);
  assert.match(page6, /Do not use Sam’s gaze, pointing hand, pose, a compositional sight line/iu);
  assert.match(page6, /reference plate is identity context only/iu);
  assert.match(page6, /Override only the one physical state that this page’s verbatim Story action or Illustrator’s scene plan explicitly activates/iu);

  const page7 = buildImagePrompt(plan, "Lantern City.", null, 7, ["Sam", "Red Wing Car"], "refs");
  assert.match(page7, /PAGE 7 DISCOVERY ONLY — DO NOT RESOLVE/iu);
  assert.match(page7, new RegExp(insight, "u"));
  assert.match(page7, /exact count, shape, colour, and position established by the canonical references/iu);
  assert.match(page7, /clear visual comparison from Sam’s gaze to the villain feature/iu);
  assert.match(page7, /Keep the exploitable mechanism itself dormant/iu);
  assert.match(page7, /Reserve this activation and decisive action exclusively for page 8/iu);

  const page8 = buildImagePrompt(plan, "Lantern City.", null, 8, ["Sam", "Red Wing Car"], "refs");
  assert.match(page8, /PAGE 8 ACTIVATION — CHILD ACTION IS THE CAUSE/iu);
  assert.match(page8, new RegExp(action, "u"));
  assert.match(page8, /exact bodily action and the creation’s required orientation are the primary foreground event/iu);
  assert.match(page8, /Do not substitute pointing, explaining, watching, celebrating/iu);
  assert.match(page8, /same villain features from page 7 with the same count, shape, and position/iu);
  assert.match(page8, /activating only as the immediate physical consequence of Sam’s depicted action/iu);
  assert.match(page8, /must not already be glowing, open, reversed, aligned, exposed, or effective before he acts/iu);
});

test("the signed intensity reaches page art and accepts the additional menace reference", async () => {
  const apiKey = "art-direction-test-key";
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const pageOneAnchorDataUrl = `data:image/webp;base64,${"D".repeat(160)}`;
  const plan = {
    ...artPlan("THRILLING"),
    creationType: "OTHER",
    villainWeakness: STORY_VILLAINS["patchwork-prowler"].weakness,
    page7Insight: "Sam sees that both amber safety reflectors must catch his headlamps together.",
    page8ChildAction: "Sam aims both headlamps into the amber safety reflectors and reverses the crusher.",
  };
  const artToken = await createArtToken({
    story: plan,
    drawingHint: "red wing car",
    drawingDataUrl,
    scenario: "city",
    badGuy: "patchwork-prowler",
  }, apiKey);
  const pageOneAnchorToken = await createPageOneAnchorToken({
    artToken,
    imageDataUrl: pageOneAnchorDataUrl,
  }, apiKey);
  let selection;
  let imageForm;

  const response = await createPageImageResponse(
    new Request("https://storygen.test/api/generate-page-image", {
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
    {
      apiKey,
      loadCanonicalReferences: async (input) => {
        selection = input;
        return {
          style: canonicalReference(1),
          sam: canonicalReference(2),
          world: canonicalReference(3),
          villain: canonicalReference(4),
          villainContext: canonicalReference(5),
          villainContextKind: "menace",
        };
      },
      fetchImpl: async (_url, init) => {
        imageForm = init.body;
        assert.equal(imageForm.get("stream"), "true");
        assert.equal(imageForm.get("partial_images"), "1");
        return new Response(`event: image_edit.completed\ndata: ${JSON.stringify({ type: "image_edit.completed", b64_json: providerWebpBase64() })}\n\n`, {
          headers: { "content-type": "text/event-stream" },
        });
      },
    },
  );

  assert.equal(response.status, 200);
  assert.equal(selection.intensity, "THRILLING");
  assert.deepEqual(imageForm.getAll("image[]").map((image) => image.name), [
    "storygen-style-anchor.webp",
    "sam-character-reference.webp",
    "sam-uploaded-creation.jpg",
    "world-city-page-6.webp",
    "patchwork-prowler-reference.webp",
    "patchwork-prowler-menace.webp",
    "page-one-consistency-reference.webp",
  ]);
  assert.match(imageForm.get("prompt"), /canonical peak-menace plate/iu);
  assert.match(imageForm.get("prompt"), /Intensity: THRILLING/iu);
  assert.match(imageForm.get("prompt"), /FUTURE VILLAIN SOLUTION — DETAILS WITHHELD/iu);
  assert.doesNotMatch(imageForm.get("prompt"), /both exposed amber safety reflectors/iu);
  assert.doesNotMatch(imageForm.get("prompt"), /Weakness:/iu);
  assert.match(imageForm.get("prompt"), /future vulnerability and Sam’s later insight are intentionally withheld/iu);
  const villain = STORY_VILLAINS["patchwork-prowler"];
  assert.equal(imageForm.get("prompt").includes(villain.method), true);
  assert.equal(imageForm.get("prompt").includes(villain.tell), true);
  assert.equal(imageForm.get("prompt").includes(villain.scaleAndTemperament), true);
  assert.equal(imageForm.get("prompt").includes(villain.weakness), false);
  assert.equal(imageForm.get("prompt").includes(villain.motive), false);
});

test("a legacy signed page-seven cast receives the selected villain reference for the discovery", async () => {
  const apiKey = "page-seven-compatibility-key";
  const drawingDataUrl = "data:image/jpeg;base64,AAAA";
  const pageOneAnchorDataUrl = `data:image/webp;base64,${"D".repeat(160)}`;
  const plan = {
    ...artPlan("THRILLING"),
    creationType: "OTHER",
    villainWeakness: STORY_VILLAINS["patchwork-prowler"].weakness,
    page7Insight: "Sam notices the two ordinary amber safety reflectors and sees how his paired headlamps could reach them together.",
    page8ChildAction: "Sam aims both headlamps into the amber safety reflectors and reverses the crusher.",
  };
  plan.pages[6] = {
    ...plan.pages[6],
    charactersPresent: ["Sam", "Red Wing Car"],
  };
  const artToken = await createArtToken({
    story: plan,
    drawingHint: "red wing car",
    drawingDataUrl,
    scenario: "city",
    badGuy: "patchwork-prowler",
  }, apiKey);
  const pageOneAnchorToken = await createPageOneAnchorToken({
    artToken,
    imageDataUrl: pageOneAnchorDataUrl,
  }, apiKey);
  let selection;
  let imageForm;

  const response = await createPageImageResponse(
    new Request("https://storygen.test/api/generate-page-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        artToken,
        pageNumber: 7,
        drawingDataUrl,
        pageOneAnchorDataUrl,
        pageOneAnchorToken,
      }),
    }),
    {
      apiKey,
      loadCanonicalReferences: async (input) => {
        selection = input;
        return {
          style: canonicalReference(1),
          sam: canonicalReference(2),
          world: canonicalReference(3),
          villain: canonicalReference(4),
          villainContext: canonicalReference(5),
          villainContextKind: "lair",
        };
      },
      fetchImpl: async (_url, init) => {
        imageForm = init.body;
        return Response.json({ data: [{ b64_json: providerWebpBase64() }] });
      },
    },
  );

  assert.equal(response.status, 200);
  assert.equal(selection.badGuy, "patchwork-prowler");
  assert.deepEqual(imageForm.getAll("image[]").map((entry) => entry.name).slice(4, 6), [
    "patchwork-prowler-reference.webp",
    "patchwork-prowler-lair.webp",
  ]);
  const prompt = imageForm.get("prompt");
  assert.match(prompt, /PAGE 7 DISCOVERY ONLY — DO NOT RESOLVE/iu);
  assert.equal(prompt.includes(plan.page7Insight), true);
  assert.match(prompt, /The Road Ripper/iu);
  assert.match(prompt, /Keep the exploitable mechanism itself dormant/iu);
  assert.match(prompt, /Reserve this activation and decisive action exclusively for page 8/iu);
});

test("page eight shows cause and response, and page nine returns to warmth without restoration", () => {
  const plan = artPlan("ADVENTURE");
  const villain = `${STORY_VILLAINS["patchwork-prowler"].name}: ${STORY_VILLAINS["patchwork-prowler"].description}`;
  const page8 = buildImagePrompt(plan, "Lantern City.", villain, 8, plan.pages[7].charactersPresent, "refs");
  const page9 = buildImagePrompt(plan, "Lantern City.", null, 9, ["Sam", "Red Wing Car"], "refs");

  assert.match(page8, /clear action-and-reaction image/iu);
  assert.match(page8, /Sam actively uses the page-7 discovery/iu);
  assert.match(page8, /villain visibly reacts by being outwitted, blocked, beaten to the goal, trapped by its own method, or forced to surrender/iu);
  assert.match(page8, /success must not look accidental/iu);
  assert.match(page9, /Page 9 is physically safe/iu);
  assert.match(page9, /warm amber or golden light/iu);
  assert.match(page9, /warmth is not magical restoration/iu);
  assert.match(page9, /small background clue after physical safety is unmistakable/iu);
});

test("MILD keeps the existing fear-peak art direction", () => {
  const plan = artPlan("MILD");
  const prompt = buildImagePrompt(
    plan,
    "Lantern City.",
    `${STORY_VILLAINS["patchwork-prowler"].name}: ${STORY_VILLAINS["patchwork-prowler"].description}`,
    6,
    plan.pages[5].charactersPresent,
    "refs",
  );
  assert.match(prompt, /children’s picture-book illustration/iu);
  assert.match(prompt, /single fear peak/iu);
  assert.match(prompt, /most spooky and imposing/iu);
  assert.doesNotMatch(prompt, /aggressive foreshortening/iu);
});

test("higher-intensity vehicle states carry damage through the workaround and safe ending", () => {
  const thrilling = buildVehicleStatePrompt(artPlan("THRILLING"));
  assert.match(thrilling, /Intensity: THRILLING/iu);
  assert.match(thrilling, /blue wing snaps at its tip/iu);
  assert.match(thrilling, /first visible damage is locked to page 5/iu);
  assert.match(thrilling, /page-5 collision snapping the blue wing tip/iu);
  assert.match(thrilling, /field workaround first becomes visible on page 8/iu);
  assert.match(thrilling, /hooks the broken blue wing around the release bar/iu);
  assert.match(thrilling, /serious-looking but survivable adventure impact/iu);
  assert.match(thrilling, /Page 8 still carries every earlier dent, bent piece, crack, missing part/iu);
  assert.match(thrilling, /Warm lighting must not turn it into a different or magically restored vehicle/iu);

  const mild = buildVehicleStatePrompt(artPlan("MILD"));
  assert.match(mild, /mild, repairable adventure problem/iu);
  assert.match(mild, /same vehicle fully repaired/iu);
  assert.doesNotMatch(mild, /serious-looking but survivable/iu);
});

test("vehicle references follow the signed causal transitions rather than broad page ranges", () => {
  const plan = artPlan("ADVENTURE");
  assert.equal(vehicleStateForPage(plan, 4), "BUILT");
  assert.equal(vehicleStateForPage(plan, 5), "DAMAGED");
  assert.equal(vehicleStateForPage(plan, 7), "DAMAGED");
  assert.equal(vehicleStateForPage(plan, 8), "UPGRADED");
  assert.equal(vehicleStateForPage(plan, 9), "NIGHT-LIT");

  const page4 = buildImagePrompt(plan, "Lantern City.", null, 4, ["Sam", "Red Wing Car"], "refs");
  const page7 = buildImagePrompt(plan, "Lantern City.", null, 7, ["Sam", "Red Wing Car"], "refs");
  const page8 = buildImagePrompt(plan, "Lantern City.", null, 8, ["Sam", "Red Wing Car"], "refs");
  const page9 = buildImagePrompt(plan, "Lantern City.", null, 9, ["Sam", "Red Wing Car"], "refs");
  assert.match(page4, /This page must show BUILT/iu);
  assert.match(page4, /keep the vehicle intact on page 4/iu);
  assert.match(page7, /This page must show DAMAGED/iu);
  assert.match(page7, /do not show the successful workaround before page 8/iu);
  assert.match(page8, /This page must show UPGRADED/iu);
  assert.match(page8, /hooks the broken blue wing around the release bar/iu);
  assert.match(page9, /This page must show NIGHT-LIT/iu);
  assert.match(page9, /Preserve every prior scar, missing part, and signed lasting consequence/iu);
});
