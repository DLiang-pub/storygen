import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import ts from "typescript";
import { manifestFixture, pictureBytes, audioBytes } from "./helpers/book-fixture.mjs";

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
async function loadClient() {
  const storageUrl = moduleUrl(`
    // ${randomUUID()}
    export const restored = [];
    export const loadArchivedStory = () => null;
    export const loadStoredPageNarration = () => null;
    export const loadBookPreferences = () => null;
    export const narrationCacheKey = async (page, guide) => page.text + guide;
    export const restoreBookToShelf = async (...args) => { restored.push(args); return { id: args[0].id }; };
  `);
  const source = (await readFile(new URL("../app/book-library.ts", import.meta.url), "utf8"))
    .replace('"./story-storage"', JSON.stringify(storageUrl))
    .replace('"./story-book-format.js"', JSON.stringify(new URL("../app/story-book-format.js", import.meta.url).href));
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  return { client: await import(moduleUrl(compiled)), storage: await import(storageUrl) };
}

async function until(check) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (check()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail("Expected transfer state was not reached");
}

function fullManifest() {
  const manifest = manifestFixture();
  manifest.media = [
    ...manifest.media.filter((item) => item.name.startsWith("image-")),
    ...Array.from({ length: 9 }, (_, index) => ({ name: `audio-${9 - index}`, contentType: "audio/mpeg", byteLength: audioBytes.length, createdAt: Date.now() })),
  ];
  return manifest;
}

function installTransfers(t, manifest) {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  const pending = new Map(), calls = [], aborted = [];
  let active = 0, peak = 0;
  const revision = "ab".repeat(16);
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/local-books");
    const body = JSON.parse(options.body);
    if (body.action === "read") return Response.json({ manifest, revision });
    assert.equal(body.action, "read-media");
    assert.equal(body.id, manifest.story.id);
    assert.equal(body.revision, revision);
    calls.push(body.name);
    active++; peak = Math.max(peak, active);
    return new Promise((resolve, reject) => {
      const abort = () => {
        pending.delete(body.name); active--; aborted.push(body.name);
        reject(options.signal.reason);
      };
      options.signal.addEventListener("abort", abort, { once: true });
      pending.set(body.name, (override) => {
        pending.delete(body.name); active--;
        options.signal.removeEventListener("abort", abort);
        const item = manifest.media.find((item) => item.name === body.name);
        const bytes = item.name.startsWith("image-") ? pictureBytes : audioBytes;
        resolve(override ?? Response.json({ name: item.name, contentType: item.contentType, data: bytes.toString("base64") }));
      });
    });
  };
  return { pending, calls, aborted, peak: () => peak };
}

test("Mac book restore overlaps three downloads, reports completed counts, and commits ordered validated media once", async (t) => {
  const { client, storage } = await loadClient();
  const manifest = fullManifest(), progress = [];
  const transfer = installTransfers(t, manifest);
  const restoring = client.restoreMacBook(manifest.story.id, (message) => progress.push(message));
  await until(() => transfer.pending.size === 3);
  assert.equal(transfer.calls.length, 3, "only three requests may wait at once");
  assert.equal(storage.restored.length, 0);
  transfer.pending.get("image-3")();
  await until(() => transfer.calls.length === 4);
  assert.equal(transfer.pending.has("image-1"), true, "a completed later page frees a slot without waiting for page one");
  while (storage.restored.length === 0) {
    for (const release of [...transfer.pending.values()].reverse()) release();
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.deepEqual(await restoring, { id: manifest.story.id });
  assert.equal(transfer.peak(), 3);
  assert.equal(new Set(transfer.calls).size, 18);
  assert.equal(storage.restored.length, 1);
  const [story, narrations] = storage.restored[0];
  assert.ok(story.pages.every((page) => page.image === `data:${manifest.media[0].contentType};base64,${pictureBytes.toString("base64")}`));
  assert.equal(story.coverImage, story.pages[0].image);
  assert.deepEqual(narrations.map((clip) => clip.pageNumber), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.ok(narrations.every((clip) => Buffer.from(clip.audioData).equals(audioBytes)));
  const counts = progress.filter((message) => message.startsWith("Downloaded "))
    .map((message) => [...message.matchAll(/(?:Downloaded | · )(\d+) of /gu)].map((match) => Number(match[1])));
  assert.equal(counts.length, 18);
  counts.forEach((count, index) => assert.equal(count[0] + count[1], index + 1));
  assert.deepEqual(counts.at(-1), [9, 9]);
  assert.equal(progress.at(-1), "Saving this book on your phone…");
});

test("a failed parallel restore cancels remaining reads and never enters the phone transaction", async (t) => {
  for (const [name, response, error] of [
    ["wrong page", Response.json({ name: "image-9", contentType: "image/png", data: pictureBytes.toString("base64") }), /does not match/],
    ["wrong type", Response.json({ name: "image-1", contentType: "image/webp", data: pictureBytes.toString("base64") }), /does not match/],
    ["truncated bytes", Response.json({ name: "image-1", contentType: "image/png", data: pictureBytes.subarray(0, -1).toString("base64") }), /incomplete/],
    ["expired revision", Response.json({ error: "This saved revision is unavailable" }, { status: 409 }), /revision is unavailable/],
  ]) {
    await t.test(name, async (t) => {
      const { client, storage } = await loadClient();
      const manifest = fullManifest(), progress = [];
      const transfer = installTransfers(t, manifest);
      const restoring = client.restoreMacBook(manifest.story.id, (message) => progress.push(message));
      const rejected = assert.rejects(restoring, error);
      await until(() => transfer.pending.size === 3);
      transfer.pending.get("image-1")(response);
      await rejected;
      assert.equal(storage.restored.length, 0, "existing shelf is untouched until all media validates");
      assert.equal(transfer.calls.length, 3, "a failed transfer cannot start more downloads");
      assert.deepEqual(transfer.aborted.sort(), ["image-2", "image-3"]);
      assert.equal(transfer.pending.size, 0);
      assert.deepEqual(progress, ["Downloading your book…"]);
    });
  }
});
