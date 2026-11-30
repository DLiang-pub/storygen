import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";

import {
  customVillainId,
  importCustomVillains,
  validateConfig,
} from "../scripts/local/import-custom-villains.mjs";
import {
  loadLocalVillains,
  withResolvedLocalVillain,
} from "../app/api/local-villains/custom-villain-store.js";
import {
  createArtTokenFromDrawingDigest,
  createStoryJobToken,
  readArtToken,
  readStoryJobToken,
} from "../app/api/generation-token.js";

const repositoryRoot = path.resolve(new URL("..", import.meta.url).pathname);

function validConfig(overrides = {}) {
  return {
    version: 1,
    villains: [{
      name: "Family Knotter",
      referenceImage: "family-knotter.png",
      method: "Ties each road marker into one tightening wet knot.",
      tell: "A wet blue knot with one short tail.",
      weakness: "The car's roof hook can catch the short tail and pull its quick-release loop.",
      scaleAndTemperament: "Knee-high, quick sideways, and fussy about identical knots.",
      ...overrides,
    }],
  };
}

async function metadataBearingJpeg() {
  return sharp({
    create: {
      width: 320,
      height: 240,
      channels: 3,
      background: { r: 124, g: 72, b: 196 },
    },
  })
    .withExif({ IFD0: { Artist: "Private Family Metadata" } })
    .jpeg({ quality: 92 })
    .toBuffer();
}

test("custom villain config derives stable private ids and requires all mechanics", () => {
  const [villain] = validateConfig(validConfig());
  assert.equal(villain.id, "custom-family-knotter");
  assert.equal(customVillainId("  Family  Knotter!  "), "custom-family-knotter");
  assert.throws(
    () => validateConfig(validConfig({ weakness: "" })),
    /weakness must be 8-240 characters/u,
  );
  assert.throws(
    () => validateConfig(validConfig({ referenceImage: "../outside.png" })),
    /without a path/u,
  );
});

test("importer strips metadata into a bounded WebP outside project dist", async (t) => {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "storygen-custom-villains-"));
  t.after(() => rm(temporaryRoot, { recursive: true, force: true }));
  const projectRoot = path.join(temporaryRoot, "project");
  const localRoot = path.join(projectRoot, ".storygen-local");
  const artRoot = path.join(localRoot, "villain-art");
  const configPath = path.join(localRoot, "villains.json");
  const targetRoot = path.join(
    temporaryRoot,
    "private-runtime/dist/client/.storygen-local/custom-villains",
  );
  await mkdir(artRoot, { recursive: true });
  const jpeg = await metadataBearingJpeg();
  assert.ok((await sharp(jpeg).metadata()).exif);
  assert.equal(jpeg.includes(Buffer.from("Private Family Metadata")), true);
  await writeFile(path.join(artRoot, "family-knotter.jpg"), jpeg);
  await writeFile(configPath, JSON.stringify(validConfig({ referenceImage: "family-knotter.jpg" })));

  const result = await importCustomVillains({
    projectRoot,
    targetRoot,
    sourceConfig: configPath,
    sourceArtRoot: artRoot,
  });
  assert.equal(result.imported, 1);
  const manifest = JSON.parse(await readFile(path.join(targetRoot, "manifest.json"), "utf8"));
  assert.equal(manifest.villains[0].id, "custom-family-knotter");
  assert.equal(manifest.villains[0].custom, true);
  assert.equal(manifest.villains[0].mime, "image/webp");
  assert.match(manifest.villains[0].sha256, /^[a-f0-9]{64}$/u);
  assert.equal(manifest.villains[0].referencePath,
    "/.storygen-local/custom-villains/images/custom-family-knotter.webp");
  const normalizedPath = path.join(targetRoot, "images/custom-family-knotter.webp");
  const normalized = await readFile(normalizedPath);
  const normalizedMetadata = await sharp(normalized).metadata();
  assert.equal(normalized.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(normalized.subarray(8, 12).toString("ascii"), "WEBP");
  assert.equal(normalized.includes(Buffer.from("Private Family Metadata")), false);
  assert.equal(normalizedMetadata.exif, undefined);
  assert.equal(normalizedMetadata.icc, undefined);
  assert.equal(normalizedMetadata.xmp, undefined);
  assert.ok(normalizedMetadata.width <= 1_600);
  assert.ok(normalizedMetadata.height <= 1_600);
  assert.equal((await stat(normalizedPath)).size, manifest.villains[0].bytes);
  await assert.rejects(
    importCustomVillains({
      projectRoot,
      targetRoot: path.join(projectRoot, "dist/client/.storygen-local/custom-villains"),
      sourceConfig: configPath,
      sourceArtRoot: artRoot,
    }),
    /external private runtime release/u,
  );
  await assert.rejects(stat(path.join(projectRoot, "dist/client/.storygen-local")), { code: "ENOENT" });
});

test("importer rejects oversized and linked sources and linked targets", async (t) => {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "storygen-custom-hardening-"));
  t.after(() => rm(temporaryRoot, { recursive: true, force: true }));
  const projectRoot = path.join(temporaryRoot, "project");
  const localRoot = path.join(projectRoot, ".storygen-local");
  const artRoot = path.join(localRoot, "villain-art");
  const configPath = path.join(localRoot, "villains.json");
  const targetRoot = path.join(temporaryRoot, "runtime/.storygen-local/custom-villains");
  await mkdir(artRoot, { recursive: true });
  await writeFile(configPath, JSON.stringify(validConfig()));

  const oversized = await sharp({
    create: {
      width: 4_097,
      height: 2,
      channels: 3,
      background: { r: 10, g: 20, b: 30 },
    },
  }).png().toBuffer();
  await writeFile(path.join(artRoot, "family-knotter.png"), oversized);
  await assert.rejects(
    importCustomVillains({ projectRoot, targetRoot }),
    /no larger than 4096px or 12 megapixels/u,
  );

  await rm(path.join(artRoot, "family-knotter.png"));
  const outsideImage = path.join(temporaryRoot, "outside.png");
  await writeFile(outsideImage, await sharp({
    create: {
      width: 320,
      height: 240,
      channels: 3,
      background: { r: 30, g: 50, b: 90 },
    },
  }).png().toBuffer());
  await symlink(outsideImage, path.join(artRoot, "family-knotter.png"));
  await assert.rejects(
    importCustomVillains({ projectRoot, targetRoot }),
    /symbolic links/u,
  );

  await rm(path.join(artRoot, "family-knotter.png"));
  await writeFile(path.join(artRoot, "family-knotter.png"), await readFile(outsideImage));
  await mkdir(path.dirname(targetRoot), { recursive: true });
  const linkedTarget = path.join(temporaryRoot, "linked-target/.storygen-local/custom-villains");
  await mkdir(linkedTarget, { recursive: true });
  await symlink(linkedTarget, targetRoot);
  await assert.rejects(
    importCustomVillains({ projectRoot, targetRoot }),
    /target must not be a symbolic link/u,
  );

  await rm(targetRoot);
  const projectClient = path.join(projectRoot, "dist/client");
  const linkedRuntime = path.join(temporaryRoot, "linked-runtime");
  await mkdir(projectClient, { recursive: true });
  await symlink(projectClient, linkedRuntime);
  await assert.rejects(
    importCustomVillains({
      projectRoot,
      targetRoot: path.join(linkedRuntime, ".storygen-local/custom-villains"),
    }),
    /external private runtime release/u,
  );

  const outsideConfig = path.join(temporaryRoot, "outside-villains.json");
  await writeFile(outsideConfig, JSON.stringify(validConfig()));
  await rm(configPath);
  await symlink(outsideConfig, configPath);
  await assert.rejects(
    importCustomVillains({ projectRoot, targetRoot }),
    /symbolic links/u,
  );
});

test("missing local config removes any bounded custom roster from the staged release", async (t) => {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "storygen-custom-cleanup-"));
  t.after(() => rm(temporaryRoot, { recursive: true, force: true }));
  const projectRoot = path.join(temporaryRoot, "project");
  const targetRoot = path.join(temporaryRoot, "runtime/.storygen-local/custom-villains");
  await mkdir(projectRoot, { recursive: true });
  await mkdir(targetRoot, { recursive: true });
  await writeFile(path.join(targetRoot, "stale-private-art.webp"), Buffer.alloc(128, 0x41));

  const result = await importCustomVillains({ projectRoot, targetRoot });
  assert.equal(result.skipped, true);
  assert.equal(result.imported, 0);
  await assert.rejects(stat(targetRoot), { code: "ENOENT" });
});

test("private manifest loader revalidates entries and the browser sends only an id", async () => {
  const manifestVillain = {
    id: "custom-family-knotter",
    name: "Family Knotter",
    custom: true,
    description: "Ties each road marker into one tightening wet knot.",
    motive: "To keep using its one troublesome method until Sam stops it.",
    homeTerrain: "the selected story world",
    scale: "Knee-high, quick sideways, and fussy about identical knots.",
    method: "Ties each road marker into one tightening wet knot.",
    tell: "A wet blue knot with one short tail.",
    weakness: "The car's roof hook can catch the short tail and pull its quick-release loop.",
    scaleAndTemperament: "Knee-high, quick sideways, and fussy about identical knots.",
    referencePath: "/.storygen-local/custom-villains/images/custom-family-knotter.webp",
    mime: "image/webp",
    bytes: 168,
    sha256: "a".repeat(64),
    ignoredUntrustedField: "never signed",
  };
  const assets = {
    fetch: async (request) => new Response(JSON.stringify({ version: 1, villains: [manifestVillain] }), {
      status: new URL(request.url).pathname.endsWith("manifest.json") ? 200 : 404,
      headers: { "Content-Type": "application/json" },
    }),
  };
  const [loaded] = await loadLocalVillains(assets, "http://storygen.test/", "private-local");
  assert.equal(loaded.id, manifestVillain.id);
  assert.equal("ignoredUntrustedField" in loaded, false);

  const resolved = await withResolvedLocalVillain(
    { badGuy: manifestVillain.id, customVillainSnapshot: { name: "forged" } },
    assets,
    "http://storygen.test/",
    "private-local",
  );
  assert.equal(resolved.ok, true);
  assert.deepEqual(resolved.body.customVillainSnapshot, loaded);

  const missing = await withResolvedLocalVillain(
    { badGuy: "custom-not-installed" },
    assets,
    "http://storygen.test/",
    "private-local",
  );
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 400);
  assert.deepEqual(await loadLocalVillains(assets, "http://storygen.test/", undefined), []);

  const legacyBytesAssets = {
    fetch: async () => new Response(JSON.stringify({
      version: 1,
      villains: [{
        ...manifestVillain,
        referencePath: "/.storygen-local/custom-villains/images/custom-family-knotter.png",
        mime: "image/png",
      }],
    })),
  };
  await assert.rejects(
    loadLocalVillains(legacyBytesAssets, "http://storygen.test/", "private-local"),
    /invalid or repeated entry/u,
  );
});

test("public build and private HTTP boundary are explicit in source", async () => {
  const [gitignore, vite, worker, sites, prepare, rosterRoute, artRoute, page, packageJson] = await Promise.all([
    readFile(path.join(repositoryRoot, ".gitignore"), "utf8"),
    readFile(path.join(repositoryRoot, "vite.config.ts"), "utf8"),
    readFile(path.join(repositoryRoot, "worker/index.ts"), "utf8"),
    readFile(path.join(repositoryRoot, "build/sites-vite-plugin.ts"), "utf8"),
    readFile(path.join(repositoryRoot, "scripts/local/prepare-runtime.mjs"), "utf8"),
    readFile(path.join(repositoryRoot, "app/api/local-villains/route.ts"), "utf8"),
    readFile(path.join(repositoryRoot, "app/api/villain-reference/route.ts"), "utf8"),
    readFile(path.join(repositoryRoot, "app/page.tsx"), "utf8"),
    readFile(path.join(repositoryRoot, "package.json"), "utf8"),
  ]);
  assert.match(gitignore, /^\/\.storygen-local\/$/mu);
  assert.match(vite, /"\/\.storygen-local\/\*"/u);
  assert.match(worker, /pathname\.startsWith\("\/\.storygen-local\/"\)/u);
  assert.match(sites, /assertNoPrivateLocalAssets/u);
  assert.match(sites, /entry\.isSymbolicLink\(\)/u);
  assert.match(prepare, /realpath\(customVillainRoot\)/u);
  assert.match(prepare, /isSymbolicLink\(\)/u);
  assert.match(rosterRoute, /imageUrl:\s*`\/api\/villain-reference\?id=/u);
  assert.match(artRoute, /storyVillain\(id\)/u);
  assert.match(artRoute, /resolveLocalVillain/u);
  assert.match(page, /family-supplied villain/u);
  assert.match(page, /up to 20 compact adventure-map entries/u);
  assert.match(page, /three most recent adventures can supply a small callback/u);
  assert.equal(JSON.parse(packageJson).dependencies.sharp, "0.35.0");
  await assert.rejects(stat(path.join(repositoryRoot, "public/.storygen-local")), { code: "ENOENT" });
  await assert.rejects(stat(path.join(repositoryRoot, "dist/client/.storygen-local")), { code: "ENOENT" });
});

test("custom villain mechanics and private art identity stay inside signed passes", async () => {
  const snapshot = {
    id: "custom-family-knotter",
    name: "Family Knotter",
    custom: true,
    description: "Ties each road marker into one tightening wet knot.",
    motive: "To keep using its one troublesome method until Sam stops it.",
    homeTerrain: "the selected story world",
    scale: "Knee-high, quick sideways, and fussy about identical knots.",
    method: "Ties each road marker into one tightening wet knot.",
    tell: "A wet blue knot with one short tail.",
    weakness: "The car's roof hook can catch the short tail and pull its quick-release loop.",
    scaleAndTemperament: "Knee-high, quick sideways, and fussy about identical knots.",
    referencePath: "/.storygen-local/custom-villains/images/custom-family-knotter.webp",
    mime: "image/webp",
    bytes: 168,
    sha256: "b".repeat(64),
  };
  const key = "private-test-key";
  const now = Date.now();
  const jobToken = await createStoryJobToken({
    responseId: "resp_custom_villain",
    attempt: 0,
    drawingDigest: "drawing-digest-that-is-long-enough",
    drawingHint: "Hook Car",
    scenario: "city",
    badGuy: snapshot.id,
    interests: [],
    readingLevel: "age-6",
    creationId: "hook-car",
    customVillainSnapshot: snapshot,
    pipelineStartedAt: now,
    stageStartedAt: now,
  }, key);
  assert.deepEqual((await readStoryJobToken(jobToken, key)).customVillainSnapshot, snapshot);
  await assert.rejects(
    createStoryJobToken({
      responseId: "resp_custom_missing",
      attempt: 0,
      drawingDigest: "drawing-digest-that-is-long-enough",
      drawingHint: "Hook Car",
      scenario: "city",
      badGuy: snapshot.id,
      interests: [],
      readingLevel: "age-6",
      pipelineStartedAt: now,
      stageStartedAt: now,
    }, key),
    /server-resolved snapshot/u,
  );

  const story = {
    title: "The Hook Car",
    creationName: "Hook Car",
    creationType: "VEHICLE",
    drawingSummary: "A red car with one roof hook.",
    visualBible: "Red panels, four wheels, silver roof hook.",
    moral: "Use what you built.",
    creationDescriptors: ["four wheels", "silver roof hook", "red panels"],
    physicalFeatures: ["four wheels", "silver roof hook", "red panels"],
    worldId: "city",
    worldName: "City",
    supportingCharacterId: "none",
    pages: Array.from({ length: 9 }, (_, index) => ({
      title: `Page ${index + 1}`,
      text: "Sam drives the Hook Car and uses its silver roof hook to stop the tightening knot.",
      beat: `Beat ${index + 1}`,
      mood: "brave",
      illustrationPrompt: "Warm picture-book scene with Sam and his red Hook Car in the city.",
      charactersPresent: ["Sam", "Hook Car", ...(index >= 3 && index <= 7 ? [snapshot.name] : [])],
    })),
  };
  const artToken = await createArtTokenFromDrawingDigest({
    story,
    drawingHint: "Hook Car",
    drawingDigest: "drawing-digest-that-is-long-enough",
    scenario: "city",
    badGuy: snapshot.id,
    customVillainSnapshot: snapshot,
  }, key);
  assert.deepEqual((await readArtToken(artToken, key)).customVillainSnapshot, snapshot);
});

test("story start resolves custom ids server-side and every retry preserves the signed snapshot", async () => {
  const [route, background, generator, status] = await Promise.all([
    readFile(path.join(repositoryRoot, "app/api/generate-story/route.ts"), "utf8"),
    readFile(path.join(repositoryRoot, "app/api/generate-story/background-story-generator.js"), "utf8"),
    readFile(path.join(repositoryRoot, "app/api/generate-story/story-generator.js"), "utf8"),
    readFile(path.join(repositoryRoot, "app/api/generate-story-status/story-status.js"), "utf8"),
  ]);
  assert.match(route, /withResolvedLocalVillain\(/u);
  assert.match(route, /const \{ customVillainSnapshot, \.\.\.storyBody \} = resolved\.body/u);
  assert.match(route, /customVillainSnapshot,\s*claimGeneration:/u);
  assert.match(background, /parseStoryInput\(body, \{\s*customVillainSnapshot: options\.customVillainSnapshot/u);
  assert.match(background, /customVillainSnapshot: context\.customVillainSnapshot/u);
  assert.match(generator, /parseStoryInput\(body, serverContext = \{\}\)/u);
  assert.match(generator, /serverContext\.customVillainSnapshot/u);
  assert.equal(
    (status.match(/creationId: context\.creationId,\s*customVillainSnapshot: context\.customVillainSnapshot,/gu) ?? []).length,
    2,
  );
  assert.equal(
    (status.match(/customVillainSnapshot: context\.customVillainSnapshot,/gu) ?? []).length,
    5,
  );
});
