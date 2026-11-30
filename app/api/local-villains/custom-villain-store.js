import {
  boundedCustomVillainSnapshot,
  CUSTOM_VILLAIN_ID_PATTERN,
} from "../custom-villain-snapshot.js";

export const CUSTOM_VILLAIN_MANIFEST_PATH = "/.storygen-local/custom-villains/manifest.json";
const CUSTOM_VILLAIN_MANIFEST_VERSION = 1;
const CUSTOM_VILLAIN_MAX_COUNT = 12;
const CUSTOM_VILLAIN_MAX_MANIFEST_BYTES = 48_000;

export async function loadLocalVillains(assets, requestUrl, runtimeKind) {
  if (runtimeKind !== "private-local" || !assets || typeof assets.fetch !== "function") return [];
  const response = await assets.fetch(new Request(new URL(CUSTOM_VILLAIN_MANIFEST_PATH, requestUrl)));
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`Private custom villain manifest returned ${response.status}.`);
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > CUSTOM_VILLAIN_MAX_MANIFEST_BYTES) {
    throw new Error("Private custom villain manifest is too large.");
  }
  const text = await response.text();
  if (text.length > CUSTOM_VILLAIN_MAX_MANIFEST_BYTES) {
    throw new Error("Private custom villain manifest is too large.");
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Private custom villain manifest is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)
    || parsed.version !== CUSTOM_VILLAIN_MANIFEST_VERSION
    || !Array.isArray(parsed.villains)
    || parsed.villains.length > CUSTOM_VILLAIN_MAX_COUNT) {
    throw new Error("Private custom villain manifest has an unsupported shape.");
  }

  const seen = new Set();
  return parsed.villains.map((value) => {
    const snapshot = boundedCustomVillainSnapshot(value);
    if (!snapshot || seen.has(snapshot.id)) {
      throw new Error("Private custom villain manifest contains an invalid or repeated entry.");
    }
    seen.add(snapshot.id);
    return snapshot;
  });
}

export async function resolveLocalVillain(assets, requestUrl, id, runtimeKind) {
  if (typeof id !== "string" || !CUSTOM_VILLAIN_ID_PATTERN.test(id)) return null;
  return (await loadLocalVillains(assets, requestUrl, runtimeKind)).find((villain) => villain.id === id) ?? null;
}

/**
 * The story-start route uses this before the pure story parser. The browser is
 * allowed to send only an ID; all mechanical fields and the private art path
 * are reloaded server-side and injected as a bounded snapshot.
 */
export async function withResolvedLocalVillain(body, assets, requestUrl, runtimeKind) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, status: 400, error: "Please send StoryGen a valid story request." };
  }
  const badGuy = body.badGuy;
  if (typeof badGuy !== "string" || !badGuy.startsWith("custom-")) {
    return { ok: true, body: { ...body, customVillainSnapshot: null } };
  }
  const snapshot = await resolveLocalVillain(assets, requestUrl, badGuy, runtimeKind);
  if (!snapshot) {
    return { ok: false, status: 400, error: "That private custom villain is not available on this StoryGen." };
  }
  return { ok: true, body: { ...body, customVillainSnapshot: snapshot } };
}
