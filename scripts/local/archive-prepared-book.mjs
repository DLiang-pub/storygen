import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { normalizeBookManifest, bookSummary } from "../../app/story-book-format.js";

// Runs only inside the private preparation service. Finished media never has to
// make a round trip through a sleeping phone to become a permanent Mac book.
export async function archivePreparedBook(books, job, preparationRoot) {
  if (job.status !== "complete" || !/^[a-f0-9]{32}$/u.test(job.id)) throw new Error("The book is not complete.");
  const folder = path.join(preparationRoot, job.id);
  const input = JSON.parse(await readFile(path.join(folder, "input.json"), "utf8"));
  const plan = job.plan;
  const createdAt = job.completedAt ?? job.createdAt;
  const manifest = normalizeBookManifest({ version: 1, story: {
    ...plan, id: job.storyId ?? `prepared-${job.id}`,
    scenario: plan.worldId ?? input.scenario, badGuy: input.badGuy ?? null,
    creationId: plan.storyMode === "sam-adventure" ? "" : input.creationId ?? "",
    updatedAt: createdAt, archivedAt: createdAt, lastPage: 0,
    pages: plan.pages.map((page) => ({ ...page, alt: page.imageAlt ?? "" })),
  }, media: Object.entries(job.media).filter(([name]) => /^(image|audio)-[1-9]$/u.test(name)).map(([name, item]) => ({
    name, contentType: item.contentType, byteLength: item.bytes,
    ...(name.startsWith("audio-") ? { createdAt } : {}),
  })) });
  let current;
  try { current = await books.action({ action: "read", id: manifest.story.id }); }
  catch (error) { if (error.status !== 404) throw error; }
  if (current) {
    const identity = (story) => JSON.stringify([story.title, story.narrationGuide,
      story.pages.map((page) => [page.title, page.text, page.mood, page.narrationDirection])]);
    if (identity(current.manifest.story) !== identity(manifest.story)) throw new Error("A different book already uses this ID.");
    if (manifest.media.every((item) => current.manifest.media.some((saved) => saved.name === item.name))) {
      return bookSummary(current.manifest, current.backedUpAt, current.revision);
    }
  }
  const uploadId = createHash("sha256").update(`prepared-book-v1:${job.id}:${current?.revision ?? "first"}`).digest("hex").slice(0, 32);
  const started = await books.action({ action: "begin", uploadId, manifest });
  if (started.committed) return started.summary;
  for (const item of manifest.media) {
    const bytes = await readFile(path.join(folder, `${item.name}.bin`));
    if (bytes.length !== item.byteLength) throw new Error("A prepared page could not be backed up.");
    await books.action({ action: "put-media", uploadId, name: item.name, data: bytes.toString("base64") });
  }
  return (await books.action({ action: "commit", uploadId, id: manifest.story.id })).summary;
}
