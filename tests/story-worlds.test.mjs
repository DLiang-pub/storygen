// The world a story happens in has to be somewhere the uploaded creation
// naturally belongs. Worlds keyed to a hobby rather than to a thing — a
// badminton shot opening a cloud world, wushu unlocking a temple — forced a
// block-built car to invent a bridge before the story could start, and that seam
// showed in the finished prose.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  SCENARIO_IDS,
  SYMPATHETIC_VILLAIN_RESOLUTION,
  VILLAIN_RESOLUTION_IDS,
  VILLAIN_RESOLUTIONS,
} from "../app/api/generate-story/story-generator.js";
import {
  canonicalStoryVillainId,
  canonicalStoryWorldId,
  HOME_BASE,
  STORY_VILLAINS,
  STORY_VILLAIN_IDS,
  STORY_WORLD_IDS,
  STORY_WORLDS,
  storyWorld,
  worldPlateForPage,
} from "../app/story-assets.js";

const pageSource = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");

function clientScenarioIds() {
  const block = pageSource.match(/const scenarios: Scenario\[\] = \[([\s\S]*?)\n\];/)?.[1] ?? "";
  return [...block.matchAll(/\{ id: "([^"]+)"/g)].map(([, id]) => id);
}

function villainMapping() {
  const block = pageSource.match(
    /const villainForScenario: Record<string, VillainId> = \{([\s\S]*?)\n\};/,
  )?.[1] ?? "";
  return Object.fromEntries(
    [...block.matchAll(/(?:"([^"]+)"|(\w+)): "([^"]+)"/g)]
      .map(([, quotedWorld, bareWorld, villain]) => [quotedWorld ?? bareWorld, villain]),
  );
}

test("the studio exposes the full committed persistent world catalogue", async () => {
  const artSource = await readFile(
    new URL("../app/api/generate-page-image/page-image-generator.js", import.meta.url),
    "utf8",
  );
  const generatorSource = await readFile(
    new URL("../app/api/generate-story/story-generator.js", import.meta.url),
    "utf8",
  );
  assert.deepEqual([...clientScenarioIds()].sort(), [...STORY_WORLD_IDS].sort());
  assert.deepEqual(Object.keys(STORY_WORLDS), STORY_WORLD_IDS);
  for (const worldId of STORY_WORLD_IDS) {
    assert.ok(SCENARIO_IDS.includes(worldId), worldId);
    assert.match(generatorSource, new RegExp(`\\b${worldId}\\b`));
    for (const pageNumber of [2, 4, 7, 9]) {
      assert.match(worldPlateForPage(worldId, pageNumber), /^\/story\/assets\/(?:worlds|home-base)\//u);
    }
  }
  assert.match(artSource, /storyWorld\(plan\.worldId \?\? plan\.scenario\)/);
  assert.match(artSource, /canonical location plate/);
});

test("the planner and page painter share the committed world IDs and plates", async () => {
  const artSource = await readFile(
    new URL("../app/api/generate-page-image/page-image-generator.js", import.meta.url),
    "utf8",
  );
  assert.ok(SCENARIO_IDS.includes("auto-world"));
  assert.deepEqual([...clientScenarioIds()].sort(), [...STORY_WORLD_IDS].sort());
  assert.match(artSource, /storyWorld/);
  assert.match(artSource, /selectedWorld\.id/);
  assert.match(artSource, /selectedWorld\.name/);
  assert.match(artSource, /selectedWorld\.palette/);
});

test("each committed world keeps a fitting catalogue villain and surprise mode avoids recent villains", () => {
  const mapping = villainMapping();
  assert.deepEqual(
    Object.keys(mapping).sort(),
    [...STORY_WORLD_IDS].sort(),
  );
  for (const [world, villain] of Object.entries(mapping)) {
    assert.ok(STORY_VILLAIN_IDS.includes(villain), `${world}: ${villain}`);
  }
  assert.match(pageSource, /const excluded = new Set\(recentVillainIds/);
  assert.match(pageSource, /const eligible = roster\.filter\(\(villain\) => !excluded\.has\(villain\.id\)\)/);
  assert.match(pageSource, /pool\[Math\.floor\(random\(\) \* pool\.length\)\]\.id/);
});

test("every villain has a visible behavior Sam can overcome with his creation", () => {
  for (const id of STORY_VILLAIN_IDS) {
    const villain = STORY_VILLAINS[id];
    assert.equal(villain.id, id);
    assert.ok(villain.method.length >= 24, `${id} method`);
    assert.ok(villain.tell.length >= 20, `${id} tell`);
    assert.ok(villain.weakness.length >= 40, `${id} weakness`);
    assert.ok(villain.scaleAndTemperament.length >= 30, `${id} scale and temperament`);
    assert.match(villain.weakness, /feature|build|prop|wheel|wing|fin|flag|spoke|hook|lamp|panel|reflector|tool|mirror|sheet/iu, `${id} reachable weakness`);
  }
});

test("the villain picker shows reference art and the method, with surprise as its default", () => {
  assert.match(pageSource, /<strong>Surprise me<\/strong>/u);
  assert.match(pageSource, /villain\.imageUrl/u);
  assert.match(pageSource, /hook: STORY_VILLAINS\["patchwork-prowler"\]\.method/u);
  assert.match(pageSource, /villain\.custom \? <em>Custom<\/em>/u);
  assert.match(pageSource, /villainChoice: "match-world"/u);
  assert.match(pageSource, /\/api\/local-villains/u);
});

test("automatic world selection permits original places while retaining familiar inspirations", async () => {
  assert.ok(!pageSource.includes("SCENARIOS_BY_CREATION"));
  assert.match(pageSource, /const OPEN_WORLD_SCENARIO = "auto-world";/);
  assert.match(pageSource, /surpriseWorld[\s\S]*?OPEN_WORLD_SCENARIO/);

  const generatorSource = await readFile(
    new URL("../app/api/generate-story/story-generator.js", import.meta.url),
    "utf8",
  );
  assert.match(generatorSource, /\["auto-world", ORIGINAL_WORLD_ID\]\.includes\(context\.scenarioId\)/);
  assert.match(generatorSource, /Let the chosen idea determine the setting/);
  assert.doesNotMatch(generatorSource, /Never invent a world outside this list/);
  assert.match(generatorSource, /Use exactly the world the family selected/);
  assert.doesNotMatch(generatorSource, /Never invent a seventh world/);
  assert.doesNotMatch(pageSource, /chooses from the six familiar worlds/);
  assert.match(generatorSource, /STORY_WORLD_IDS[\s\S]*?recentWorldIds/);
});

test("the studio no longer offers optional extras", () => {
  assert.ok(!/extras-title/u.test(pageSource));
  assert.ok(!/toggleInterest/u.test(pageSource));
  assert.ok(!/setSelectedInterests/u.test(pageSource));
  // The field remains on saved recipes and job passes so nothing in flight breaks.
  assert.match(pageSource, /const NO_EXTRAS: string\[\] = \[\];/);
});

test("a villain ending is drawn away from the previous two nights", () => {
  // A villain always revealed as lonely and misunderstood stops being
  // frightening; the sympathetic reveal is one ending in five, and the last two
  // used are excluded so the same one cannot land three nights running.
  const table = pageSource.match(/const VILLAIN_ENDINGS = \[([\s\S]*?)\] as const;/u)?.[1] ?? "";
  const endings = [...table.matchAll(/"([^"]+)"/g)].map(([, id]) => id);
  assert.deepEqual(endings.sort(), [
    "evaded",
    "outwitted",
    "traded-off",
    "understood",
    "undone-by-its-own-move",
  ]);
  assert.deepEqual([...VILLAIN_RESOLUTION_IDS].sort(), endings.sort());

  // The exclusion and the fallback are both explicit in the chooser.
  assert.match(pageSource, /const excluded = new Set\(recent\.slice\(-2\)\)/);
  assert.match(pageSource, /eligible\.length > 0 \? eligible : \[\.\.\.VILLAIN_ENDINGS\]/);
  // Remembered only after a start is accepted, so a failed attempt does not
  // consume an ending.
  assert.match(pageSource, /startedStory\.response\.ok && !resumeJob[\s\S]{0,80}rememberVillainEnding/);
  assert.match(pageSource, /\.slice\(-2\)/);
});

test("only the sympathetic ending asks the villain to change", () => {
  assert.equal(SYMPATHETIC_VILLAIN_RESOLUTION, "understood");
  for (const id of VILLAIN_RESOLUTION_IDS) {
    const beat = VILLAIN_RESOLUTIONS[id].beat;
    assert.ok(beat.length > 20, id);
    if (id === SYMPATHETIC_VILLAIN_RESOLUTION) continue;
    // Every other ending must not describe the villain reforming.
    assert.ok(
      !/befriend|forgiv|apolog/iu.test(beat),
      `${id} should not ask the villain to reform: ${beat}`,
    );
  }
});

test("new worlds have distinct identities and a shared vocabulary plate for every scene kind", () => {
  const added = { castle: "Castle Meadow", garden: "Giant Garden", fossil: "Fossil Valley", jungle: "Jungle Falls", desert: "Desert Dunes", lunar: "Moon Base" };
  assert.deepEqual([...STORY_WORLD_IDS].sort(), ["city", "workshop", "cave", "sky", "ocean", "snow", ...Object.keys(added)].sort());
  assert.equal(new Set(Object.keys(added).map((id) => storyWorld(id).terrain)).size, Object.keys(added).length);
  assert.equal(new Set(Object.keys(added).map((id) => storyWorld(id).palette)).size, Object.keys(added).length);
  for (const [id, name] of Object.entries(added)) {
    const world = storyWorld(id);
    const reference = `/story/assets/worlds/${id}-reference.webp`;
    assert.equal(canonicalStoryWorldId(id), id);
    assert.equal(world.name, name);
    assert.ok(SCENARIO_IDS.includes(id));
    assert.deepEqual(Object.keys(world.plates).sort(), ["approach", "hazard", "interior", "landmark"]);
    for (const locationKind of Object.keys(world.plates)) {
      for (const pageNumber of [1, 4, 9]) {
        assert.equal(worldPlateForPage(id, pageNumber, { locationKind, timeOfDay: "night" }), reference);
      }
    }
    for (const pageNumber of [2, 3, 4, 5, 6, 7, 8]) assert.equal(worldPlateForPage(id, pageNumber), reference);
    assert.equal(worldPlateForPage(id, 1, { locationKind: "home", timeOfDay: "day" }), HOME_BASE.plates.day);
    assert.equal(worldPlateForPage(id, 4, { locationKind: "home", timeOfDay: "night" }), HOME_BASE.plates.night);
  }
});

test("new catalogue entries preserve signed legacy world and villain aliases", () => {
  assert.equal(canonicalStoryWorldId("moon-base"), "sky");
  assert.equal(storyWorld("moon-base").name, "Ribbon Sky");
  assert.equal(canonicalStoryWorldId("dinosaur-valley"), "cave");
  assert.equal(storyWorld("lunar").name, "Moon Base");
  for (const [alias, id] of Object.entries({
    "shadow-dragon": "cloud-crank",
    "block-shambler": "frostbell-giant",
    "green-hisser": "echo-mole",
  })) assert.equal(canonicalStoryVillainId(alias), id);
  for (const id of ["minecraft-zombie", "minecraft-ender-dragon", "minecraft-creeper"]) {
    assert.equal(canonicalStoryVillainId(id), id);
  }
});
