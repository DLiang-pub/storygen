import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { PreparationManager, RETENTION_MS } from "../scripts/local/preparation-manager.mjs";
import { BookLibrary } from "../scripts/local/book-library.mjs";
import { archivePreparedBook } from "../scripts/local/archive-prepared-book.mjs";
import { bookFixture, pictureBytes, audioBytes } from "./helpers/book-fixture.mjs";

const capability = "ab".repeat(32);
async function until(check) { for (let i = 0; i < 500; i++) { if (await check()) return; await new Promise((r) => setTimeout(r, 5)); } assert.fail("Preparation did not settle"); }
async function setup(t, failArchive = false) {
  const folder = await mkdtemp(path.join(os.tmpdir(), "storygen-auto-library-"));
  const root = path.join(folder, "preparation");
  const books = new BookLibrary({ root: path.join(folder, "books") }); await books.initialize();
  let now = Date.now(), fail = failArchive, calls = 0;
  const plan = { ...bookFixture("automatic-book", now), want: "Sam wants to play with his friends.", synopsis: "Sam finds the ball. He rolls it around the puddle. His friend rolls it back.",
    artToken: `${Buffer.from(JSON.stringify({ scenePlanVersion: 1, vehicleStatesRequired: false, expiresAt: now + 7200000 })).toString("base64url")}.signed`,
  };
  const image = Buffer.concat([pictureBytes, Buffer.alloc(128)]);
  const manager = new PreparationManager({ root, origin: "http://127.0.0.1:3810", now: () => now, pollMs: 1,
    archiveBook: (job) => { if (fail) throw new Error("Disk temporarily unavailable"); return archivePreparedBook(books, job, root); },
    fetchImpl: async (url, init) => {
      calls++; const body = JSON.parse(init.body);
      if (url.endsWith("generate-story")) return Response.json(plan);
      if (url.endsWith("generate-page-image")) return Response.json({ imageDataUrl: `data:image/png;base64,${image.toString("base64")}`, pageOneAnchorToken: "secret-anchor" });
      if (body.pageNumber === 5) return Response.json({ error: "Audio unavailable" }, { status: 504 });
      return new Response(audioBytes, { headers: { "Content-Type": "audio/mpeg" } });
    } });
  await manager.initialize();
  t.after(async () => { await manager.shutdown(); await rm(folder, { recursive: true, force: true }); });
  const accepted = await manager.submit({ requestId: "automatic-library-request", capability, storyId: "automatic-book", storyBody: {
    requestId: "automatic-library-request", scenario: "ocean", storyMode: "sam-adventure", imageDataUrl: "private-source-photo", artReferenceDataUrl: "private-source-photo", creationId: "",
  } });
  await until(() => manager.status(accepted.jobId, capability).status === "complete" && !manager.running.size);
  return { manager, books, root, accepted, image, calls: () => calls, recover: () => { fail = false; }, expire: () => { now += RETENTION_MS + 1; } };
}

test("completed stories enter the permanent Mac library without a phone upload", async (t) => {
  const { manager, books, root, accepted, image, calls, expire } = await setup(t);
  assert.equal(manager.status(accepted.jobId, capability).libraryStatus, "saved");
  const book = await books.action({ action: "read", id: "automatic-book" });
  assert.equal(book.manifest.story.want, "Sam wants to play with his friends.");
  assert.match(book.manifest.story.synopsis, /rolls it back/);
  assert.equal(book.manifest.media.length, 17);
  assert.equal(book.manifest.story.pages[4].narrationUnavailable, true);
  assert.doesNotMatch(JSON.stringify(book), /secret-|private-source-photo|signed/);
  const saved = await books.action({ action: "read-media", id: "automatic-book", revision: book.revision, name: "image-9" });
  assert.deepEqual(Buffer.from(saved.data, "base64"), image);
  const count = calls();
  const favorite = { value: true, updatedAt: Date.now() + 1000 };
  await books.action({ action: "preferences", id: "automatic-book", favorite });
  // A restart can replay archival after publishing the book but before saving
  // its job marker. Keep the same snapshot and the family's newer preferences.
  const job = manager.jobs.get(accepted.jobId);
  delete job.libraryStatus;
  await manager.cleanup();
  const replayed = await books.action({ action: "read", id: "automatic-book" });
  assert.equal(replayed.revision, book.revision);
  assert.deepEqual(replayed.manifest.favorite, favorite);
  await manager.cleanup(); expire(); await manager.cleanup();
  assert.equal(calls(), count, "retention and archive replay cannot start paid work");
  await assert.rejects(readFile(path.join(root, accepted.jobId, "job.json")), { code: "ENOENT" });
  assert.equal((await books.action({ action: "list" })).books.length, 1);
});

test("backup failure keeps the book readable and retries locally without keeping expired source photos", async (t) => {
  const { manager, books, root, accepted, calls, expire, recover } = await setup(t, true);
  assert.equal(manager.status(accepted.jobId, capability).libraryStatus, "pending");
  const count = calls(); expire(); await manager.cleanup();
  assert.doesNotMatch(await readFile(path.join(root, accepted.jobId, "input.json"), "utf8"), /private-source-photo/);
  assert.ok(await readFile(path.join(root, accepted.jobId, "image-9.bin")));
  recover(); await manager.cleanup();
  assert.equal((await books.action({ action: "list" })).books.length, 1);
  assert.equal(calls(), count);
  await assert.rejects(readFile(path.join(root, accepted.jobId, "job.json")), { code: "ENOENT" });
});
