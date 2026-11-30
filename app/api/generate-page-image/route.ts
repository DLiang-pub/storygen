import { env } from "cloudflare:workers";
import { claimPageGeneration, claimPageCharacterCheck, type D1Like } from "../abuse-guard";
import { createPageImageResponse } from "./page-image-generator.js";
import { localImageFetch } from "../local-image-fetch.js";
import {
  STYLE_ANCHOR_PATH,
  supportingCharacter,
  storyVillain,
  villainContextPlateForPage,
  worldPlateForPage,
} from "../../story-assets.js";
import { customVillainSnapshotMatchesId } from "../custom-villain-snapshot.js";
import { ORIGINAL_WORLD_ID, normalizeStorySetting } from "../../story-design.js";

const REFERENCE_PATHS = {
  sam: "/story/sam-character-reference.webp",
} as const;
const MAX_BUNDLED_REFERENCE_BYTES = 2_000_000;
const referenceCache = new Map<string, Promise<Blob>>();

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return Response.json({ error: "StoryGen only paints pages requested from this site." }, { status: 403 });
  }
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 18_000_000) {
    return Response.json({ error: "Those reference pictures are too large for the page painter." }, { status: 413 });
  }
  const runtimeEnv = env as typeof env & {
    OPENAI_API_KEY?: string;
    ASSETS?: Fetcher;
    DB?: D1Like;
    STORYGEN2_RUNTIME_KIND?: string;
    STORYGEN2_PREPARATION_SECRET?: string;
    STORYGEN2_PREPARATION_PORT?: string;
  };
  return createPageImageResponse(request, {
    apiKey: runtimeEnv.OPENAI_API_KEY,
    fetchImpl: localImageFetch(runtimeEnv),
    allowArtworkContinuation: runtimeEnv.STORYGEN2_RUNTIME_KIND === "private-local",
    // Judge every painted page against the character sheet and repaint one that
    // drifts. A single photoreal page ruins a book of nine.
    checkPageCharacter: true,
    // Bounded diagnostic rows only: page number, score, fault codes.
    ledgerDatabase: runtimeEnv.DB,
    loadCanonicalReferences: (selection: CanonicalReferenceSelection) => loadCanonicalReferences(
      runtimeEnv.ASSETS,
      request.url,
      selection,
      runtimeEnv.STORYGEN2_RUNTIME_KIND,
    ),
    claimGeneration: ({ artToken, pageNumber, tokenExpiresAt, kind }: { artToken: string; pageNumber: number; tokenExpiresAt: number; kind?: "paint" | "repaint" }) => claimPageGeneration({
      database: runtimeEnv.DB,
      request,
      secret: runtimeEnv.OPENAI_API_KEY,
      artToken,
      pageNumber,
      tokenExpiresAt,
      kind,
    }),
    claimCharacterCheck: ({ artToken, pageNumber, tokenExpiresAt }: { artToken: string; pageNumber: number; tokenExpiresAt: number }) => claimPageCharacterCheck({
      database: runtimeEnv.DB,
      secret: runtimeEnv.OPENAI_API_KEY,
      artToken,
      pageNumber,
      tokenExpiresAt,
    }),
  });
}

type CanonicalReferenceSelection = {
  badGuy: string | null;
  customVillainSnapshot?: unknown;
  worldId: string;
  storySetting?: unknown;
  pageNumber: number;
  intensity?: string;
  supportingCharacterId: string | null;
  scene?: {
    locationKind: "home" | "approach" | "landmark" | "hazard" | "interior";
    timeOfDay: "day" | "dawn" | "dusk" | "night";
    tension: "calm" | "curious" | "suspenseful" | "urgent" | "relieved";
  } | null;
};

async function loadCanonicalReferences(
  assets: Fetcher | undefined,
  requestUrl: string,
  selection: CanonicalReferenceSelection,
  runtimeKind?: string,
) {
  if (!assets) throw new Error("Static asset binding is unavailable");
  const customVillain = selection.badGuy === null
    ? null
    : customVillainSnapshotMatchesId(selection.customVillainSnapshot, selection.badGuy);
  if (customVillain && runtimeKind !== "private-local") {
    throw new Error("Custom villain art is available only in the private local runtime");
  }
  const builtInVillain = selection.badGuy === null || customVillain
    ? null
    : storyVillain(selection.badGuy);
  const villainPath = selection.badGuy === null
    ? null
    : customVillain?.referencePath ?? builtInVillain?.reference;
  const villainContext = builtInVillain
    ? villainContextPlateForPage(
        builtInVillain.id,
        selection.pageNumber,
        selection.intensity,
        selection.scene,
      )
    : null;
  const supportPath = selection.supportingCharacterId === null
    ? null
    : supportingCharacter(selection.supportingCharacterId)?.reference;
  const originalWorld = selection.worldId === ORIGINAL_WORLD_ID;
  const storySetting = originalWorld ? normalizeStorySetting(selection.storySetting) : null;
  if (originalWorld && storySetting?.kind !== "original") throw new Error("Unknown original story setting");
  const worldPath = originalWorld ? null : worldPlateForPage(selection.worldId, selection.pageNumber, selection.scene);
  if (selection.badGuy !== null && !villainPath) {
    throw new Error("Unknown canonical villain reference");
  }
  if (selection.supportingCharacterId !== null && !supportPath) {
    throw new Error("Unknown canonical supporting-character reference");
  }
  if (!originalWorld && !worldPath) throw new Error("Unknown canonical world reference");

  const [style, sam, world, villain, villainContextReference, supporting] = await Promise.all([
    loadBundledReference(assets, requestUrl, STYLE_ANCHOR_PATH),
    loadBundledReference(assets, requestUrl, REFERENCE_PATHS.sam),
    worldPath ? loadBundledReference(assets, requestUrl, worldPath) : Promise.resolve(undefined),
    villainPath
      ? loadBundledReference(
          assets,
          requestUrl,
          villainPath,
          customVillain
            ? { bytes: customVillain.bytes, sha256: customVillain.sha256 }
            : undefined,
        )
      : Promise.resolve(undefined),
    villainContext
      ? loadBundledReference(assets, requestUrl, villainContext.path)
      : Promise.resolve(undefined),
    supportPath ? loadBundledReference(assets, requestUrl, supportPath) : Promise.resolve(undefined),
  ]);
  return {
    style,
    sam,
    world,
    villain,
    villainContext: villainContextReference,
    villainContextKind: villainContext?.kind ?? null,
    supporting,
  };
}

async function loadBundledReference(
  assets: Fetcher,
  requestUrl: string,
  path: string,
  expected?: { bytes: number; sha256: string },
) {
  const cacheKey = expected ? `${path}:${expected.sha256}` : path;
  const existing = referenceCache.get(cacheKey);
  if (existing) return existing;

  const pending = (async () => {
    const response = await assets.fetch(new Request(new URL(path, requestUrl)));
    if (!response.ok) throw new Error(`Bundled reference ${path} returned ${response.status}`);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength < 100 || bytes.byteLength > MAX_BUNDLED_REFERENCE_BYTES) {
      throw new Error(`Bundled reference ${path} has an invalid size`);
    }
    if (expected && (bytes.byteLength !== expected.bytes
      || !constantTimeEqual(await sha256Hex(bytes), expected.sha256))) {
      throw new Error(`Bundled reference ${path} does not match its private manifest`);
    }
    const contentType = response.headers.get("content-type") ?? "image/webp";
    if (!["image/png", "image/jpeg", "image/webp"].includes(contentType)) {
      throw new Error(`Bundled reference ${path} returned an unsupported image type`);
    }
    return new Blob([bytes], { type: contentType });
  })();
  referenceCache.set(cacheKey, pending);
  try {
    return await pending;
  } catch (error) {
    if (referenceCache.get(cacheKey) === pending) referenceCache.delete(cacheKey);
    throw error;
  }
}

async function sha256Hex(bytes: ArrayBuffer) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}
