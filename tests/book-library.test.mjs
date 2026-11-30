import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile, rename, utimes } from "node:fs/promises";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { BookLibrary } from "../scripts/local/book-library.mjs";
import { normalizeBookManifest } from "../app/story-book-format.js";
import { proxyLocalBooks } from "../app/api/local-books/book-proxy.js";
import { createPreparationServer } from "../scripts/local/preparation-server.mjs";
import { manifestFixture, pictureBytes, audioBytes } from "./helpers/book-fixture.mjs";

const uploadId = "ab".repeat(16), otherUpload = "cd".repeat(16), thirdUpload = "ef".repeat(16);
async function setup(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "storygen-books-"));
  const library = new BookLibrary({ root }); await library.initialize();
  t.after(() => rm(root, { recursive: true, force: true }));
  return { library, root };
}
async function transfer(library, manifest = manifestFixture(), id = uploadId, skip) {
  await library.action({ action: "begin", uploadId: id, manifest });
  for (const item of manifest.media) {
    if (item.name === skip) continue;
    const bytes = item.name.startsWith("image") ? pictureBytes : audioBytes;
    await library.action({ action: "put-media", uploadId: id, name: item.name, data: bytes.toString("base64") });
  }
}

test("a complete private book survives restart and seven-day preparation retention without credentials", async (t) => {
  const { library, root } = await setup(t);
  const manifest = manifestFixture();
  manifest.story.samOutfitId = "deck-blue";
  await transfer(library, manifest);
  assert.deepEqual((await library.action({ action: "list" })).books, [], "staging is invisible");
  const commit = await library.action({ action: "commit", id: manifest.story.id, uploadId });
  assert.deepEqual(await library.action({ action: "commit", id: manifest.story.id, uploadId }), commit, "commit replay is idempotent");
  const restarted = new BookLibrary({ root, now: () => Date.now() + 30 * 86400_000 }); await restarted.initialize(); await restarted.cleanupUploads();
  const record = await restarted.action({ action: "read", id: manifest.story.id });
  assert.equal(record.manifest.story.pages.length, 9);
  assert.equal(record.manifest.story.samOutfitId, "deck-blue");
  assert.equal(record.manifest.story.artToken, ""); assert.equal(record.manifest.story.narrationToken, "");
  assert.doesNotMatch(JSON.stringify(record), /secret-|data:image|vehicleStateToken|pageOneAnchorToken":"secret/);
  assert.deepEqual(record.manifest.story.returnAdventure, manifest.story.returnAdventure);
  assert.equal(record.manifest.story.pages[1].narrationUnavailable, true);
  const media = await restarted.action({ action: "read-media", id: manifest.story.id, revision: record.revision, name: "audio-1" });
  assert.deepEqual(Buffer.from(media.data, "base64"), audioBytes);
  assert.equal((await restarted.action({ action: "list" })).books[0].narrationCount, 1);
});

test("interrupted upload, conflicting commit and missing audio never replace a complete Mac book", async (t) => {
  const { library } = await setup(t); const manifest = manifestFixture();
  await transfer(library, manifest); await library.action({ action: "commit", id: manifest.story.id, uploadId });
  await transfer(library, manifest, otherUpload, "image-9");
  await assert.rejects(library.action({ action: "commit", id: manifest.story.id, uploadId: otherUpload }), { status: 409 });
  assert.equal((await library.action({ action: "read", id: manifest.story.id })).revision, uploadId);
  await transfer(library, manifest, thirdUpload); await library.action({ action: "commit", id: manifest.story.id, uploadId: thirdUpload });
  await library.action({ action: "put-media", uploadId: otherUpload, name: "image-9", data: pictureBytes.toString("base64") });
  await assert.rejects(library.action({ action: "commit", id: manifest.story.id, uploadId: otherUpload }), /newer backup/);
  const fewerClips = { ...manifest, media: manifest.media.filter((item) => item.name !== "audio-1") };
  await transfer(library, fewerClips, "11".repeat(16));
  await assert.rejects(library.action({ action: "commit", id: manifest.story.id, uploadId: "11".repeat(16) }), /more narration/);
  const changed = structuredClone(manifest); changed.story.pages[0].text = "A different story.";
  await transfer(library, changed, "22".repeat(16));
  await assert.rejects(library.action({ action: "commit", id: manifest.story.id, uploadId: "22".repeat(16) }), /different story/);
  assert.equal((await library.action({ action: "read", id: manifest.story.id })).revision, thirdUpload);
});

test("commit can recover after directory rename and preference clears win over older transfers", async (t) => {
  const { library, root } = await setup(t); const manifest = manifestFixture();
  await transfer(library, manifest); await rename(path.join(root, "uploads", uploadId), path.join(root, "snapshots", uploadId));
  const restarted = new BookLibrary({ root }); await restarted.initialize();
  await restarted.action({ action: "commit", id: manifest.story.id, uploadId });
  await transfer(restarted, manifest, otherUpload);
  const updatedAt = manifest.favorite.updatedAt + 1000;
  await restarted.action({ action: "preferences", id: manifest.story.id, favorite: { value: false, updatedAt }, feedback: { choice: null, updatedAt } });
  await restarted.action({ action: "commit", id: manifest.story.id, uploadId: otherUpload });
  const record = await restarted.action({ action: "read", id: manifest.story.id });
  assert.deepEqual(record.manifest.favorite, { value: false, updatedAt }); assert.deepEqual(record.manifest.feedback, { choice: null, updatedAt });
});

test("backup protocol rejects traversal, malformed media, invalid dates and oversized metadata", async (t) => {
  const { library } = await setup(t); const manifest = manifestFixture();
  for (const id of ["../outside", ["book"], 123, ""]) await assert.rejects(library.action({ action: "read", id }));
  for (const change of [
    { story: { ...manifest.story, id: ["book"] } }, { media: manifest.media.map((item, index) => index === 0 ? { ...item, name: ["image-1"] } : item) },
    { media: manifest.media.map((item) => item.name === "audio-1" ? { ...item, createdAt: 0 } : item) },
    { story: { ...manifest.story, pages: manifest.story.pages.map((page) => ({ ...page, text: "龍".repeat(12000) })) } },
  ]) await assert.rejects(library.action({ action: "begin", uploadId, manifest: { ...manifest, ...change } }), { status: 400 });
  await library.action({ action: "begin", uploadId, manifest });
  await assert.rejects(library.action({ action: "put-media", uploadId, name: "../image-1", data: pictureBytes.toString("base64") }));
  await assert.rejects(library.action({ action: "put-media", uploadId, name: "image-1", data: Buffer.alloc(pictureBytes.length).toString("base64") }), /type/);
});

test("cleanup is queued and damaged index records do not hide healthy books", async (t) => {
  const { library, root } = await setup(t); const manifest = manifestFixture();
  await transfer(library, manifest); await library.action({ action: "commit", id: manifest.story.id, uploadId });
  await library.action({ action: "begin", uploadId: otherUpload, manifest });
  const ancient = new Date(Date.now() - 3 * 86400_000); await utimes(path.join(root, "uploads", otherUpload), ancient, ancient);
  await library.cleanupUploads();
  await assert.rejects(readFile(path.join(root, "uploads", otherUpload, "manifest.json")), { code: "ENOENT" });
  await writeFile(path.join(root, "index", `${createHash("sha256").update("bad").digest("hex")}.json`), "broken");
  const listed = await library.action({ action: "list" });
  assert.equal(listed.books.length, 1); assert.equal(listed.unavailableCount, 1);
  assert.equal(normalizeBookManifest(manifest).story.pages[0].image, undefined);
});

test("private proxy blocks public builds, foreign origins and rebinding hosts; streams only to the authenticated loopback bridge", async () => {
  const secret = "ab".repeat(32), runtime = { STORYGEN2_RUNTIME_KIND: "private-local", STORYGEN2_PREPARATION_SECRET: secret };
  const req = (origin = "http://100.64.0.2:3810", from = origin, headers = {}) => new Request(`${origin}/api/local-books`, { method: "POST", headers: { Origin: from, "Content-Type": "application/json", ...headers }, body: JSON.stringify({ action: "list" }) });
  let calls = 0;
  const fetchImpl = async (url, init) => { calls++; assert.equal(url, "http://127.0.0.1:3811/books"); assert.equal(init.headers.Authorization, `Bearer ${secret}`); assert.deepEqual(await new Response(init.body).json(), { action: "list" }); return Response.json({ books: [] }); };
  assert.equal((await proxyLocalBooks(req(), {}, fetchImpl)).status, 404);
  assert.equal((await proxyLocalBooks(req(undefined, "https://evil.test"), runtime, fetchImpl)).status, 403);
  assert.equal((await proxyLocalBooks(req("http://rebind.test:3810"), runtime, fetchImpl)).status, 404);
  assert.equal((await proxyLocalBooks(req(undefined, undefined, { "Content-Length": "14000000" }), runtime, fetchImpl)).status, 413);
  const response = await proxyLocalBooks(req(), runtime, fetchImpl);
  assert.equal(response.status, 200); assert.equal(calls, 1); assert.match(response.headers.get("cache-control"), /no-store/);
});

test("the Mac HTTP library requires the private bridge secret", async (t) => {
  const { library } = await setup(t); const secret = "ab".repeat(32);
  const server = createPreparationServer({ manager: {}, books: library, secret });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/books`;
  const options = { method: "POST", body: JSON.stringify({ action: "list" }), headers: { "Content-Type": "application/json" } };
  assert.equal((await fetch(url, options)).status, 404);
  const response = await fetch(url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${secret}` } });
  assert.equal(response.status, 200); assert.deepEqual((await response.json()).books, []);
  const invalid = await fetch(url, { ...options, body: JSON.stringify({ action: "begin", uploadId, manifest: {} }), headers: { ...options.headers, Authorization: `Bearer ${secret}` } });
  assert.equal(invalid.status, 400);
});
