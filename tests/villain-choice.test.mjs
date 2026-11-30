import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";
import { canonicalBadGuyId, parseStoryInput } from "../app/api/generate-story/story-generator.js";
import { canonicalStoryVillainId, canonicalStoryWorldId, STORY_WORLDS, STORY_VILLAINS, STORY_VILLAIN_IDS } from "../app/story-assets.js";

const source = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
const syntax = ts.createSourceFile("page.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const declarations = syntax.statements.filter((node) => (
  ts.isFunctionDeclaration(node) && ["resolveVillainChoice", "canonicalVillainId"].includes(node.name?.text)
) || (
  ts.isVariableStatement(node) && node.declarationList.declarations.some((decl) => decl.name.getText(syntax) === "LEGACY_VILLAIN_IDS")
));
assert.ok(declarations.some((node) => ts.isFunctionDeclaration(node) && node.name?.text === "resolveVillainChoice"));
const compiled = ts.transpileModule(
  `${declarations.map((node) => node.getText(syntax).replace(/^export\s+/u, "")).join("\n")}\nglobalThis.choose = resolveVillainChoice;`,
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } },
).outputText;
const roster = STORY_VILLAIN_IDS.map((id) => ({ id }));
const context = vm.createContext({ builtInVillains: roster, canonicalStoryVillainId });
vm.runInContext(compiled, context);
const choose = context.choose;
const noRandomChoice = () => { throw new Error("An explicit choice must not draw a replacement."); };
const history = (ids) => ids.map((villainId, index) => ({
  id: `favorite-history-${index}`, creationName: "Loop Car", creationType: "VEHICLE",
  worldId: "city", villainId, summary: "Sam and Loop Car had a warm adventure with this familiar villain.",
}));
const input = (badGuy, recent) => ({
  imageDataUrl: "data:image/jpeg;base64,AAAA", artReferenceDataUrl: "data:image/webp;base64,BBBB",
  scenario: "city", badGuy, drawingHint: "Loop Car", interests: [], recentAdventures: history(recent),
});

const custom = {
  id: "custom-family-favorite", name: "Family Favorite", custom: true,
  description: "A cheerful block creature that puts small gates across the path.",
  motive: "To keep its collection of little gates in a neat row.", homeTerrain: "the selected story world",
  scale: "Knee-high, quick sideways, with two square feet.",
  method: "Puts a small gate across the path and waits beside it.",
  tell: "A blue ribbon tied around each gate.", weakness: "The car's roof hook can lift the ribbon and open the little gate.",
  scaleAndTemperament: "Knee-high and quick sideways, with a fondness for tidy rows.",
  referencePath: "/.storygen-local/custom-villains/images/custom-family-favorite.webp",
  mime: "image/webp", bytes: 168, sha256: "b".repeat(64),
};

test("explicit catalogue favorites remain selected on the phone and server after recent use", () => {
  for (const id of STORY_VILLAIN_IDS) {
    const recent = [id, STORY_VILLAIN_IDS.find((candidate) => candidate !== id)];
    assert.equal(choose(true, id, "city", recent, noRandomChoice, roster), id);
    const parsed = parseStoryInput(input(id, recent));
    assert.equal(parsed.ok, true, id);
    assert.equal(parsed.context.badGuyId, canonicalBadGuyId(id));
    assert.equal(parsed.context.villainProfile.name, STORY_VILLAINS[canonicalBadGuyId(id)].name);
  }
});

test("an explicit recent custom favorite keeps its trusted server snapshot", () => {
  const recent = [custom.id, STORY_VILLAIN_IDS[0]];
  assert.equal(choose(true, custom.id, "city", recent, noRandomChoice, [...roster, { id: custom.id }]), custom.id);
  const parsed = parseStoryInput(input(custom.id, recent), { customVillainSnapshot: custom });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.context.badGuyId, custom.id);
  assert.equal(parsed.context.villainProfile.name, custom.name);
  assert.equal(parsed.context.customVillainSnapshot.sha256, custom.sha256);
  // Removing an editorial replacement must retain the private snapshot trust boundary.
  assert.equal(parseStoryInput({ ...input(custom.id, recent), customVillainSnapshot: custom }).ok, false);
});

test("Surprise still avoids recent villains and has a usable fallback", () => {
  const recent = roster.slice(0, 2).map(({ id }) => id);
  const eligible = roster.filter(({ id }) => !recent.includes(id));
  assert.equal(choose(true, "match-world", "city", recent, () => 0, roster), eligible[0].id);
  assert.equal(choose(true, "match-world", "city", recent, () => 0.9999, roster), eligible.at(-1).id);
  const only = [{ id: custom.id }];
  assert.equal(choose(true, "match-world", "city", [custom.id], () => 0, only), custom.id);
  assert.equal(choose(false, roster[0].id, "city", recent, noRandomChoice, roster), null);
  assert.equal(parseStoryInput(input(null, recent)).context.badGuyId, null);
});

test("the villain picker lets the parent select a recently used favorite", () => {
  let buttons = 0;
  function visit(node) {
    if (ts.isJsxOpeningElement(node) && node.tagName.getText(syntax) === "button") {
      const click = node.attributes.properties.find((prop) => ts.isJsxAttribute(prop) && prop.name.getText(syntax) === "onClick");
      if (click?.getText(syntax).includes("setSelectedVillain(villain.id)")) {
        buttons += 1;
        assert.ok(!node.attributes.properties.some((prop) => ts.isJsxAttribute(prop) && ["disabled", "aria-disabled"].includes(prop.name.getText(syntax))), "Recent favorites remain selectable.");
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(syntax);
  assert.ok(buttons > 0, "Found the actual villain-card button.");
  assert.doesNotMatch(source, /Resting after a recent adventure\./u);
});


test("new story defaults do not force a catalogue villain, while explicit favorites and saved recipes migrate deliberately", () => {
  const functionNames = new Set(["normalizeRecipePreferences", "canonicalVillainId", "isStoryIntensity", "intensityFromLegacy"]);
  const variableNames = new Set(["DEFAULT_RECIPE", "NO_EXTRAS", "LEGACY_VILLAIN_IDS", "CUSTOM_VILLAIN_ID_PATTERN"]);
  const recipeDeclarations = syntax.statements.filter((node) => (
    ts.isFunctionDeclaration(node) && functionNames.has(node.name?.text)
  ) || (
    ts.isVariableStatement(node) && node.declarationList.declarations.some((decl) => variableNames.has(decl.name.getText(syntax)))
  ));
  const script = ts.transpileModule(`${recipeDeclarations.map(node => node.getText(syntax)).join("\n")}\nglobalThis.normalizeRecipe = normalizeRecipePreferences;`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const recipeContext = vm.createContext({ scenarios: Object.keys(STORY_WORLDS).map(id => ({ id })),
    villainIds: new Set(STORY_VILLAIN_IDS), canonicalStoryVillainId, canonicalStoryWorldId, ORIGINAL_WORLD_ID: "original-world" });
  vm.runInContext(script, recipeContext);
  const normalize = value => JSON.parse(JSON.stringify(recipeContext.normalizeRecipe(value)));
  assert.equal(normalize(null).storyMode, "sam-adventure");
  assert.equal(normalize(null).worldMode, "surprise");
  assert.equal(normalize(null).addBadGuy, false);
  assert.equal(normalize({ version: 5, addBadGuy: true, villainChoice: "match-world" }).addBadGuy, false);
  const explicit = normalize({ version: 5, addBadGuy: true, villainChoice: "minecraft-creeper", storyMode: "creation", worldMode: "chosen", scenario: "lunar", intensity: "THRILLING" });
  assert.equal(explicit.addBadGuy, true);
  assert.equal(explicit.villainChoice, "minecraft-creeper");
  assert.equal(explicit.scenario, "lunar");
  assert.equal(explicit.intensity, "THRILLING");
  assert.equal(explicit.storyMode, "creation");
  assert.equal(normalize({ version: 6, addBadGuy: true, villainChoice: "match-world" }).addBadGuy, true, "a new deliberate surprise-villain preference stays chosen");
  assert.equal(normalize({ version: 6, worldMode: "chosen", scenario: "original-world" }).worldMode, "surprise", "an original place needs its return snapshot and cannot become a bare catalogue selection");
});
