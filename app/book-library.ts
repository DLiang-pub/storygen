import { normalizeBookManifest, bookSummary } from "./story-book-format.js";
import { loadArchivedStory, loadStoredPageNarration, loadBookPreferences, narrationCacheKey, restoreBookToShelf,
  type BookPreferences, type StoredPageNarration, type StoredStory } from "./story-storage";

export type MacBookSummary = BookPreferences & {
  id: string; title: string; worldName: string; intensity?: string;
  pictureCount: number; narrationCount: number; backedUpAt: number; revision: string;
  preferencesPending?: boolean;
};
type BackupManifest = BookPreferences & { version: number; story: StoredStory;
  media: Array<{ name: string; contentType: string; byteLength: number; createdAt?: number }> };
async function bookRequest(body: unknown, signal?: AbortSignal) {
  const response = await fetch("/api/local-books", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(65_000)]) : AbortSignal.timeout(65_000) });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error ?? "The Mac backup is unavailable. Your phone book is unchanged."), { status: response.status });
  return result;
}
const transferId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
function base64(bytes: ArrayBuffer) {
  const array = new Uint8Array(bytes);
  let text = "";
  for (let start = 0; start < array.length; start += 16_384) text += String.fromCharCode(...array.subarray(start, start + 16_384));
  return btoa(text);
}
function decode(data: string, expectedLength: number) {
  if (typeof data !== "string" || data.length !== Math.ceil(expectedLength / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(data)) throw new Error("The backed-up media is incomplete.");
  const text = atob(data);
  if (text.length !== expectedLength) throw new Error("The backed-up media is incomplete.");
  return Uint8Array.from(text, (char) => char.charCodeAt(0)).buffer;
}
function picture(dataUrl: string | undefined) {
  const match = /^data:(image\/(?:webp|png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/u.exec(dataUrl ?? "");
  if (!match || match[2].length > 13_333_336) throw new Error("Wait for all nine pictures to finish saving before backing up this book.");
  const byteLength = match[2].length / 4 * 3 - (match[2].endsWith("==") ? 2 : match[2].endsWith("=") ? 1 : 0);
  return { contentType: match[1], data: match[2], byteLength };
}

export async function listMacBooks(): Promise<{ books: MacBookSummary[]; unavailableCount: number }> { return bookRequest({ action: "list" }); }

export async function backUpBook(storyId: string, progress: (message: string) => void = () => undefined): Promise<MacBookSummary> {
  // Freeze persisted data, not the reader's current React state. Switching
  // books during this transfer cannot mix pictures, narration or preferences.
  const story = await loadArchivedStory(storyId);
  if (!story) throw new Error("Save this story to the phone shelf first.");
  const pictures = story.pages.map((page) => picture(page.image));
  const narrations: StoredPageNarration[] = [];
  for (let pageNumber = 1; pageNumber <= 9; pageNumber++) {
    const cacheKey = await narrationCacheKey(story.pages[pageNumber - 1], story.narrationGuide);
    const clip = await loadStoredPageNarration(storyId, pageNumber, cacheKey, story.scenePlanVersion !== 1);
    if (clip) narrations.push(clip);
  }
  const preferences = await loadBookPreferences(storyId);
  const manifest = normalizeBookManifest({ version: 1, story, ...preferences, media: [
    ...pictures.map(({ contentType, byteLength }, index) => ({ name: `image-${index + 1}`, contentType, byteLength })),
    ...narrations.map((clip) => ({ name: `audio-${clip.pageNumber}`, contentType: clip.contentType, byteLength: clip.byteLength, createdAt: clip.createdAt })),
  ] }) as BackupManifest;
  // The Mac normally saved this book before the phone collected it. Reuse that
  // copy instead of uploading every picture and audio clip back across Tailscale.
  try {
    const existing = await bookRequest({ action: "read", id: storyId });
    const saved = normalizeBookManifest(existing.manifest) as BackupManifest;
    if (saved.story.title === manifest.story.title
      && saved.story.narrationGuide === manifest.story.narrationGuide
      && saved.story.pages.every((page, index) => page.title === manifest.story.pages[index].title && page.text === manifest.story.pages[index].text)
      && manifest.media.every((item) => saved.media.some((old) => old.name === item.name && old.byteLength === item.byteLength))) {
      try { return (await bookRequest({ action: "preferences", id: storyId, ...preferences })).summary; }
      catch { return { ...bookSummary(saved, existing.backedUpAt, existing.revision), preferencesPending: true }; }
    }
  } catch (error) {
    // Only absence warrants a new upload. A disconnected Mac should leave its
    // existing copy alone and offer a retry, not start a second full transfer.
    if (!(error instanceof Error && "status" in error && error.status === 404)) throw error;
  }
  const uploadId = transferId();
  const started = await bookRequest({ action: "begin", uploadId, manifest });
  if (started.committed) return started.summary;
  for (let index = 0; index < pictures.length; index++) {
    progress(`Saving picture ${index + 1} of 9 to the Mac…`);
    await bookRequest({ action: "put-media", uploadId, name: `image-${index + 1}`, data: pictures[index].data });
  }
  for (const clip of narrations) {
    progress(`Saving narration ${clip.pageNumber} to the Mac…`);
    await bookRequest({ action: "put-media", uploadId, name: `audio-${clip.pageNumber}`, data: base64(clip.audioData) });
  }
  const result = await bookRequest({ action: "commit", uploadId, id: storyId });
  // A favorite/rating may have changed while media was uploading.
  try { return (await bookRequest({ action: "preferences", id: storyId, ...await loadBookPreferences(storyId) })).summary; }
  catch { return { ...result.summary, preferencesPending: true }; }
}

export async function syncMacBookPreferences(storyId: string): Promise<MacBookSummary> {
  return (await bookRequest({ action: "preferences", id: storyId, ...await loadBookPreferences(storyId) })).summary;
}

export async function restoreMacBook(storyId: string, progress: (message: string) => void = () => undefined) {
  const record = await bookRequest({ action: "read", id: storyId });
  const manifest = normalizeBookManifest(record.manifest) as BackupManifest;
  if (manifest.story.id !== storyId) throw new Error("The Mac returned a different book.");
  const story = manifest.story as StoredStory;
  const narrations: StoredPageNarration[] = [];
  const controller = new AbortController();
  const narrationCount = manifest.media.filter((item) => item.name.startsWith("audio-")).length;
  let next = 0, picturesReady = 0, failed = false;
  let failure: unknown;
  progress("Downloading your book…");
  // Three small transfers overlap Tailscale round trips without flooding a
  // phone connection. Every read stays pinned to the same saved revision.
  await Promise.all(Array.from({ length: Math.min(3, manifest.media.length) }, async () => {
    try {
      while (!failed && next < manifest.media.length) {
        const item = manifest.media[next++];
        const media = await bookRequest({ action: "read-media", id: storyId, revision: record.revision, name: item.name }, controller.signal);
        if (failed) return;
        if (media.name !== item.name || media.contentType !== item.contentType) throw new Error("The Mac backup media does not match this book.");
        const bytes = decode(media.data, item.byteLength);
        const pageNumber = Number(item.name.split("-")[1]);
        if (item.name.startsWith("image-")) {
          story.pages[pageNumber - 1].image = `data:${item.contentType};base64,${media.data}`;
          picturesReady++;
        } else {
          const cacheKey = await narrationCacheKey(story.pages[pageNumber - 1], story.narrationGuide);
          if (failed) return;
          narrations.push({ version: 1, storyId, pageNumber, audioData: bytes, byteLength: bytes.byteLength,
            contentType: "audio/mpeg", createdAt: item.createdAt!, cacheKey });
        }
        progress(`Downloaded ${picturesReady} of 9 pictures${narrationCount ? ` · ${narrations.length} of ${narrationCount} narration clips` : ""}`);
      }
    } catch (error) {
      if (!failed) {
        failed = true;
        failure = error;
        controller.abort();
      }
    }
  }));
  if (failed) throw failure;
  narrations.sort((left, right) => left.pageNumber - right.pageNumber);
  story.coverImage = story.pages[0].image;
  // Only the complete, validated set reaches the existing atomic transaction.
  progress("Saving this book on your phone…");
  return restoreBookToShelf(story, narrations, manifest as BookPreferences);
}

export function filterShelf<T extends { id: string; title: string }>(stories: T[], search: string, favoritesOnly: boolean, favoriteIds: ReadonlySet<string>) {
  const query = search.trim().normalize("NFKC").toLocaleLowerCase();
  return stories.filter((story) => (!favoritesOnly || favoriteIds.has(story.id)) && story.title.normalize("NFKC").toLocaleLowerCase().includes(query));
}
