import assert from "node:assert/strict";
import { readdir, readFile, stat } from "node:fs/promises";
import test from "node:test";

const classifications = [
  {
    file: "red-wing-car.png",
    creationType: "VEHICLE",
    physicalFeatures: [
      "exactly two large black wheels with yellow hubs",
      "bright blue rounded body",
      "two red diagonal rear fins",
      "pale blue windshield roof",
      "small yellow flag on top",
    ],
  },
  {
    file: "purple-helper-robot.png",
    creationType: "CHARACTER",
    physicalFeatures: [
      "blocky purple body",
      "pale blue rectangular face screen",
      "single yellow-tipped antenna",
      "round yellow left hand",
      "teal checkmark on a yellow chest panel",
    ],
  },
  {
    file: "teal-lookout-fort.png",
    creationType: "STRUCTURE",
    physicalFeatures: [
      "tall teal lookout tower",
      "mustard-yellow main hall",
      "red triangular roof",
      "purple flag on a dark pole",
      "double cream front doors",
    ],
  },
];

const vehicleOutline = {
  creationType: "VEHICLE",
  physicalFeatures: classifications[0].physicalFeatures,
  callbackSourceId: "ledger-purple-helper-robot",
  callbackUsed: "The ice-chime marker still carries the purple helper's teal checkmark from last time.",
  pages: [
    "Sam promises to drive a warm chime parcel from the Workroom Garage to Snowbell refuge.",
    "The ice-chime marker still carries the purple helper's teal checkmark from last time; Sam recognizes the route to the distant refuge.",
    "Sam is strapped in and driving the Red Wing Car past the ice chimes.",
    "The road freezes while Sam stays aboard at the controls.",
    "Sam tries to power straight through; the wheels dig down and power runs low.",
    "Wind pushes the trapped car toward the edge while Sam remains at the controls.",
    "Sam angles the two red diagonal rear fins and the gust slides the car onto packed snow.",
    "Sam drives to the refuge and delivers the warm chime parcel.",
    "The night-lit Red Wing Car arrives back at Sam’s Workroom Garage.",
  ],
};

const characterOutline = {
  creationType: "CHARACTER",
  physicalFeatures: classifications[1].physicalFeatures,
  callbackSourceId: "ledger-red-wing-car",
  callbackUsed: "The route marker the red car lit last time still shines.",
  pages: [
    "Sam wants to deliver a chalk-path map; Purple Helper wants to follow its missing little tune first.",
    "The route marker the red car lit last time still shines beside the main path.",
    "Purple Helper chooses a side echo while Sam chooses the marked path.",
    "A lowered rope gate separates the two friends.",
    "Sam tries to lift the gate alone, refuses help, slips, and wedges it tighter.",
    "The side tunnel closes while the friends remain apart.",
    "Sam holds the rope while Purple Helper catches the guide loop with its single yellow-tipped antenna.",
    "Together they deliver the map and recover the missing tune.",
    "Sam and Purple Helper arrive at the Workroom Garage and agree to choose together.",
  ],
};

test("three sample uploads carry the new classifier contract", async () => {
  for (const classification of classifications) {
    const fixture = new URL(`./fixtures/live/${classification.file}`, import.meta.url);
    assert.ok((await stat(fixture)).size > 1_000);
    assert.match(classification.creationType, /^(?:VEHICLE|CHARACTER|STRUCTURE|OTHER)$/);
    assert.ok(classification.physicalFeatures.length >= 3 && classification.physicalFeatures.length <= 5);
    assert.equal(new Set(classification.physicalFeatures).size, classification.physicalFeatures.length);
  }
});

test("vehicle fixture locks the destination, driver, power-through failure, feature solution, and arrival", () => {
  assert.equal(vehicleOutline.pages.length, 9);
  assert.match(vehicleOutline.pages[0], /drive|parcel|refuge/i);
  for (const page of vehicleOutline.pages.slice(2, 7)) assert.match(page, /Sam|car|controls|driv/i);
  assert.match(vehicleOutline.pages[4], /power straight through/i);
  assert.ok(vehicleOutline.pages[6].includes(vehicleOutline.physicalFeatures[2]));
  assert.match(vehicleOutline.pages[8], /arrives/i);
  assert.equal(vehicleOutline.pages.filter((page) => /remembers|last time/i.test(page)).length, 1);
});

test("character fixture locks conflicting wants, solo failure, physical separation, and feature cooperation", () => {
  assert.equal(characterOutline.pages.length, 9);
  assert.match(characterOutline.pages[0], /Sam wants.+Purple Helper wants/i);
  assert.match(characterOutline.pages[3], /separates/i);
  assert.match(characterOutline.pages[4], /alone/i);
  assert.ok(characterOutline.pages[6].includes(characterOutline.physicalFeatures[2]));
  assert.match(characterOutline.pages[6], /while Purple Helper/i);
  assert.equal(characterOutline.pages.filter((page) => /last time|remembers/i.test(page)).length, 1);
});

test("the committed reference library is complete and documented", async () => {
  const assetRoot = new URL("../public/story/assets/", import.meta.url);
  const directories = ["style", "home-base", "villains", "supporting-cast", "worlds"];
  const webps = [];
  for (const directory of directories) {
    for (const name of await readdir(new URL(`${directory}/`, assetRoot))) {
      if (name.endsWith(".webp")) webps.push(`${directory}/${name}`);
    }
  }
  assert.equal(webps.length, 77);
  assert.equal(webps.filter((path) => path.startsWith("villains/")).length, 39);
  assert.equal(webps.filter((path) => /(?:-lair|-menace|-reference)\.webp$/u.test(path)
    && !/(?:patchwork-prowler|torque-toad|gloom-gull|frostbell-giant|cloud-crank|echo-mole|tide-tinkerer|ribbon-racer|sootcap-collector)-reference\.webp$/u.test(path)
    && path.startsWith("villains/")).length, 30);
  const inventory = await readFile(new URL("../public/story/assets/README.md", import.meta.url), "utf8");
  for (const path of webps) assert.ok(inventory.includes(path.split("/").at(-1)), `inventory missing ${path}`);
});
