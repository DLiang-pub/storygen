import { env } from "cloudflare:workers";
import { STYLE_ANCHOR_PATH } from "../../story-assets.js";
import { claimPageGeneration, type D1Like } from "../abuse-guard";
import { createVehicleStatesResponse } from "./vehicle-state-generator.js";
import { localImageFetch } from "../local-image-fetch.js";

const MAX_BUNDLED_REFERENCE_BYTES = 2_000_000;
const VEHICLE_STATE_GENERATION_SLOT = 10;
let styleAnchorCache: Promise<Blob> | null = null;

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return Response.json(
      { error: "StoryGen only paints vehicle states requested from this site." },
      { status: 403 },
    );
  }
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 8_000_000) {
    return Response.json(
      { error: "That vehicle picture is too large for the state painter." },
      { status: 413 },
    );
  }

  const runtimeEnv = env as typeof env & { OPENAI_API_KEY?: string; ASSETS?: Fetcher; DB?: D1Like;
    STORYGEN2_RUNTIME_KIND?: string; STORYGEN2_PREPARATION_SECRET?: string; STORYGEN2_PREPARATION_PORT?: string };
  return createVehicleStatesResponse(request, {
    apiKey: runtimeEnv.OPENAI_API_KEY,
    fetchImpl: localImageFetch(runtimeEnv),
    allowArtworkContinuation: runtimeEnv.STORYGEN2_RUNTIME_KIND === "private-local",
    loadStyleAnchor: () => loadStyleAnchor(runtimeEnv.ASSETS, request.url),
    claimGeneration: ({ artToken, tokenExpiresAt }: { artToken: string; tokenExpiresAt: number }) => (
      claimPageGeneration({
        database: runtimeEnv.DB,
        request,
        secret: runtimeEnv.OPENAI_API_KEY,
        artToken,
        pageNumber: VEHICLE_STATE_GENERATION_SLOT,
        tokenExpiresAt,
      })
    ),
  });
}

async function loadStyleAnchor(assets: Fetcher | undefined, requestUrl: string) {
  if (!assets) throw new Error("Static asset binding is unavailable");
  if (styleAnchorCache) return styleAnchorCache;

  const pending = (async () => {
    const response = await assets.fetch(new Request(new URL(STYLE_ANCHOR_PATH, requestUrl)));
    if (!response.ok) throw new Error(`Bundled style anchor returned ${response.status}`);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength < 100 || bytes.byteLength > MAX_BUNDLED_REFERENCE_BYTES) {
      throw new Error("Bundled style anchor has an invalid size");
    }
    return new Blob([bytes], { type: "image/webp" });
  })();
  styleAnchorCache = pending;
  try {
    return await pending;
  } catch (error) {
    if (styleAnchorCache === pending) styleAnchorCache = null;
    throw error;
  }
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
