import { MAX_ART_TOKEN_LENGTH } from "../generation-token.js";
import { env } from "cloudflare:workers";
import { claimNarrationGeneration, type D1Like } from "../abuse-guard";
import { createPageNarrationResponse } from "./page-narration-generator.js";

const MAX_NARRATION_REQUEST_BYTES = MAX_ART_TOKEN_LENGTH + 1_000;

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return Response.json(
      { error: "StoryGen only narrates pages requested from this site." },
      { status: 403 },
    );
  }
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_NARRATION_REQUEST_BYTES) {
    return Response.json(
      { error: "That narration request is too large." },
      { status: 413 },
    );
  }

  const runtimeEnv = env as typeof env & { OPENAI_API_KEY?: string; DB?: D1Like };
  return createPageNarrationResponse(request, {
    apiKey: runtimeEnv.OPENAI_API_KEY,
    claimGeneration: ({
      artToken,
      pageNumber,
      tokenExpiresAt,
    }: {
      artToken: string;
      pageNumber: number;
      tokenExpiresAt: number;
    }) => claimNarrationGeneration({
      database: runtimeEnv.DB,
      request,
      secret: runtimeEnv.OPENAI_API_KEY,
      artToken,
      pageNumber,
      tokenExpiresAt,
    }),
  });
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
