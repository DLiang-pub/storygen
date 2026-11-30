import { createHash } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { PreparationError, writeAtomic } from "./preparation-manager.mjs";
import { BookFormatError, BOOK_ID_PATTERN, BOOK_UPLOAD_PATTERN, BOOK_MEDIA_PATTERN, normalizeBookManifest, normalizeBookPreferences, bookSummary } from "../../app/story-book-format.js";
import { STORY_VILLAIN_IDS, SUPPORTING_CAST_IDS, canonicalStoryVillainId, canonicalStoryWorldId, storyWorld } from "../../app/story-assets.js";
import { ORIGINAL_WORLD_ID, normalizeStoryCastNames } from "../../app/story-design.js";

const key = (id) => createHash("sha256").update(id).digest("hex");
const invalid = (message, status = 400) => new PreparationError(message, status);
// The writer accepts a remembered custom identity without its private art or
// mechanics. Keep this compact historical-ID boundary identical to its parser.
const CUSTOM_HISTORY_VILLAIN_ID = /^custom-[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/u;
const mergePreferences = (old, next) => Object.fromEntries(["feedback", "favorite"].map((field) => [field,
  old?.[field]?.updatedAt >= next[field].updatedAt ? old[field] : next[field]]));

export class BookLibrary {
  constructor({ root, now = Date.now }) { this.root = root; this.now = now; this.queue = Promise.resolve(); }
  async initialize() {
    for (const directory of [this.root, this.directory("uploads"), this.directory("snapshots"), this.directory("index")]) await mkdir(directory, { recursive: true, mode: 0o700 });
  }
  directory(...parts) { return path.join(this.root, ...parts); }
  async json(filename, max = 250_000) {
    if ((await stat(filename)).size > max) throw invalid("The book record is too large.");
    return JSON.parse(await readFile(filename, "utf8"));
  }
  async pointer(id) {
    if (typeof id !== "string" || !BOOK_ID_PATTERN.test(id)) throw invalid("Book not found.", 404);
    try {
      const value = await this.json(this.directory("index", `${key(id)}.json`));
      if (value.manifest?.story?.id !== id || !BOOK_UPLOAD_PATTERN.test(value.revision ?? "")) throw invalid("The saved book is incomplete.");
      return { ...value, manifest: normalizeBookManifest(value.manifest) };
    } catch (error) { if (error.code === "ENOENT") return null; throw error; }
  }
  async stage(uploadId) {
    if (typeof uploadId !== "string" || !BOOK_UPLOAD_PATTERN.test(uploadId)) throw invalid("The backup transfer is invalid.");
    try { return await this.json(this.directory("uploads", uploadId, "manifest.json")); }
    catch (error) { if (error.code === "ENOENT") throw invalid("Start this backup again.", 409); throw error; }
  }
  // Use the permanent Mac library for freshness even when a phone has no
  // downloaded books. Only compact plot memory leaves this store, never media,
  // original photos, generation credentials, or whole narrated pages.
  async recentAdventures() {
    const entries = [];
    for (const filename of await readdir(this.directory("index"))) {
      if (!/^[a-f0-9]{64}\.json$/u.test(filename)) continue;
      try {
        const value = await this.json(this.directory("index", filename));
        const manifest = normalizeBookManifest(value.manifest);
        const story = manifest.story;
        // Reading a backup deliberately tolerates retired catalogue IDs. Plot
        // memory has a narrower contract: one unsupported old entry must not
        // make the writer reject an otherwise valid new bedtime request.
        const worldId = canonicalStoryWorldId(story.worldId);
        const world = storyWorld(worldId);
        const villainId = story.badGuy == null || story.badGuy === "" ? null : canonicalStoryVillainId(story.badGuy);
        const supportingCharacterId = story.supportingCharacterId ?? "none";
        const summary = [story.ledgerSummary, story.synopsis, story.title]
          .find(value => typeof value === "string" && value.trim())?.replace(/\s+/gu, " ").trim().slice(0, 220);
        const castNames = normalizeStoryCastNames(story.storyDesign?.cast.map(({ name }) => name));
        if ((!world && worldId !== ORIGINAL_WORLD_ID)
          || (villainId !== null && !STORY_VILLAIN_IDS.includes(villainId) && !CUSTOM_HISTORY_VILLAIN_ID.test(villainId))
          || (supportingCharacterId !== "none" && !SUPPORTING_CAST_IDS.includes(supportingCharacterId))
          || !summary) continue;
        entries.push({
          id: story.id, completedAt: story.archivedAt,
          ...(story.storyMode ? { storyMode: story.storyMode } : {}),
          creationName: story.creationName.slice(0, 90), creationType: story.creationType ?? "OTHER",
          physicalFeatures: story.physicalFeatures.map(feature => feature.slice(0, 100)),
          worldId, worldName: world?.name ?? story.worldName,
          villainId, supportingCharacterId,
          summary,
          ...(story.adventureFingerprint ? { adventureFingerprint: story.adventureFingerprint } : {}),
          ...(story.storyDesign?.setting ? { setting: story.storyDesign.setting } : {}),
          ...(castNames ? { castNames } : {}),
          ...(manifest.feedback.choice ? { feedback: manifest.feedback.choice } : {}),
        });
      } catch { /* A damaged book must not hide the rest of the adventure map. */ }
    }
    return entries.sort((a, b) => b.completedAt - a.completedAt).slice(0, 20);
  }
  async action(body) {
    // Serialization prevents late media writes or two commits from changing a
    // published snapshot. Other preparation/API work continues independently.
    const operation = this.queue.catch(() => undefined).then(() => this.perform(body)).catch((error) => {
      if (error instanceof BookFormatError) throw invalid(error.message);
      throw error;
    });
    this.queue = operation.catch(() => undefined);
    return operation;
  }
  async perform(body) {
    if (body?.action === "list") {
      const books = [];
      let unavailableCount = 0;
      for (const entry of await readdir(this.directory("index"))) {
        if (!/^[a-f0-9]{64}\.json$/u.test(entry)) continue;
        try {
          const value = await this.json(this.directory("index", entry));
          const manifest = normalizeBookManifest(value.manifest);
          books.push(bookSummary(manifest, value.backedUpAt, value.revision));
        } catch { unavailableCount++; }
      }
      return { books: books.sort((a, b) => b.backedUpAt - a.backedUpAt), unavailableCount };
    }
    if (body?.action === "begin") {
      if (typeof body.uploadId !== "string" || !BOOK_UPLOAD_PATTERN.test(body.uploadId)) throw invalid("The backup transfer is invalid.");
      const manifest = normalizeBookManifest(body.manifest);
      const current = await this.pointer(manifest.story.id);
      if (current?.revision === body.uploadId) return { committed: true, summary: bookSummary(current.manifest, current.backedUpAt, current.revision) };
      const folder = this.directory("uploads", body.uploadId);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      try {
        const prior = await this.json(path.join(folder, "manifest.json"));
        if (JSON.stringify(prior.manifest) !== JSON.stringify(manifest)) throw invalid("This backup transfer belongs to a different book version.", 409);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        await writeAtomic(path.join(folder, "manifest.json"), JSON.stringify({ manifest, startedAt: this.now(), baseRevision: current?.revision ?? null }));
      }
      return { uploadId: body.uploadId };
    }
    if (body?.action === "put-media") {
      const stage = await this.stage(body.uploadId);
      const item = stage.manifest.media.find((item) => item.name === body.name);
      if (!item || !BOOK_MEDIA_PATTERN.test(body.name ?? "") || typeof body.data !== "string"
        || body.data.length > Math.ceil(item.byteLength / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(body.data)) throw invalid("The backup media is invalid.");
      const bytes = Buffer.from(body.data, "base64");
      if (bytes.length !== item.byteLength || bytes.toString("base64") !== body.data) throw invalid("The backup media is incomplete.");
      const matchesType = item.contentType === "image/webp" ? bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP"
        : item.contentType === "image/png" ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : item.contentType === "image/jpeg" ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
        : bytes.toString("ascii", 0, 3) === "ID3" || (bytes[0] === 255 && (bytes[1] & 224) === 224);
      if (!matchesType) throw invalid("The saved media type does not match its contents.");
      await writeAtomic(this.directory("uploads", body.uploadId, `${body.name}.bin`), bytes);
      return { saved: true };
    }
    if (body?.action === "commit") {
      const current = await this.pointer(body.id);
      if (current?.revision === body.uploadId) return { summary: bookSummary(current.manifest, current.backedUpAt, current.revision) };
      let stage;
      try { stage = await this.stage(body.uploadId); }
      catch (error) {
        // A crash after rename but before publishing can safely finish the
        // same upload; no generation or media transfer needs to be repeated.
        if (typeof body.uploadId !== "string" || !BOOK_UPLOAD_PATTERN.test(body.uploadId)) throw error;
        stage = await this.json(this.directory("snapshots", body.uploadId, "manifest.json"));
      }
      if (stage.manifest.story.id !== body.id) throw invalid("This backup belongs to another book.", 409);
      if ((current?.revision ?? null) !== stage.baseRevision) throw invalid("A newer backup is already saved. Refresh the Mac library.", 409);
      if (current) {
        const identity = (story) => JSON.stringify([story.title, story.narrationGuide, story.scenePlanVersion,
          story.pages.map((page) => [page.title, page.text, page.mood, page.narrationDirection])]);
        if (identity(current.manifest.story) !== identity(stage.manifest.story)) throw invalid("This book ID already belongs to a different story. The Mac copy is unchanged.", 409);
        if (current.manifest.media.some((old) => !stage.manifest.media.some((item) => item.name === old.name))) throw invalid("The Mac already has more narration for this book. Restore that copy first; its backup is unchanged.", 409);
      }
      let source = this.directory("uploads", body.uploadId);
      try { await stat(source); } catch (error) { if (error.code !== "ENOENT") throw error; source = this.directory("snapshots", body.uploadId); }
      for (const item of stage.manifest.media) {
        let size = 0;
        try { size = (await stat(path.join(source, `${item.name}.bin`))).size; } catch { /* Incomplete transfer is never published. */ }
        if (size !== item.byteLength) throw invalid("Some pictures or narration have not reached the Mac. Retry the backup.", 409);
      }
      const destination = this.directory("snapshots", body.uploadId);
      if (source !== destination) await rename(source, destination);
      // Also sync on recovery: the prior process may have stopped between
      // rename and its durability barrier.
      for (const name of ["snapshots", "uploads"]) {
        const parent = await open(this.directory(name), "r");
        try { await parent.sync(); } finally { await parent.close(); }
      }
      const manifest = { ...stage.manifest, ...mergePreferences(current?.manifest, stage.manifest) };
      const value = { manifest, revision: body.uploadId, backedUpAt: this.now(), startedAt: stage.startedAt };
      await writeAtomic(this.directory("index", `${key(body.id)}.json`), JSON.stringify(value));
      // Only obsolete internal snapshots are removed, after durable commit.
      // Removing a phone book never calls this library or deletes its backup.
      if (current && current.revision !== body.uploadId) await rm(this.directory("snapshots", current.revision), { recursive: true, force: true }).catch(() => undefined);
      return { summary: bookSummary(manifest, value.backedUpAt, value.revision) };
    }
    const current = await this.pointer(body?.id);
    if (!current) throw invalid("This book is not backed up on the Mac yet.", 404);
    if (body.action === "read") return current;
    if (body.action === "preferences") {
      const preferences = normalizeBookPreferences(body);
      current.manifest = { ...current.manifest, ...mergePreferences(current.manifest, preferences) };
      await writeAtomic(this.directory("index", `${key(body.id)}.json`), JSON.stringify(current));
      return { summary: bookSummary(current.manifest, current.backedUpAt, current.revision) };
    }
    if (body.action === "read-media") {
      if (body.revision !== current.revision) throw invalid("This backup was updated. Restore it again.", 409);
      const item = current.manifest.media.find((item) => item.name === body.name);
      if (!item || !BOOK_MEDIA_PATTERN.test(body.name ?? "")) throw invalid("Media not found.", 404);
      const bytes = await readFile(this.directory("snapshots", current.revision, `${item.name}.bin`));
      if (bytes.length !== item.byteLength) throw invalid("This backed-up media is incomplete.", 409);
      return { name: item.name, contentType: item.contentType, data: bytes.toString("base64") };
    }
    throw invalid("Unknown book action.");
  }
  cleanupUploads() {
    const operation = this.queue.catch(() => undefined).then(() => this.pruneUploads());
    this.queue = operation.catch(() => undefined);
    return operation;
  }
  async pruneUploads() {
    for (const entry of await readdir(this.directory("uploads"))) {
      if (!BOOK_UPLOAD_PATTERN.test(entry)) continue;
      const folder = this.directory("uploads", entry);
      if (this.now() - (await stat(folder)).mtimeMs > 2 * 86400_000) await rm(folder, { recursive: true, force: true });
    }
  }
}
