import { env, waitUntil } from "cloudflare:workers";
import type { D1Like } from "../abuse-guard";
import { readStoryJobToken } from "../generation-token.js";
import { createOpenAIStoryFetch, resolveStoryJobProvider, resolveStoryJobReasoningEffort } from "../story-provider.js";
import { createClaudeStoryFetch } from "../claude-story-provider.js";
import {
  cancelStoryStatusResponse,
  createStoryStatusResponse,
} from "./story-status.js";

// A status poll answering needsDrawingReference carries the 768px art
// reference alongside the job pass, and a photo-derived reference is routinely
// 100–300KB as a data URL. The old 120KB cap fit the pass alone, so the
// stateless correction flow died with "too large" on exactly the polls that
// re-supplied the drawing — for photos but not for the small fixture drawings
// the flow was verified with. Same-origin plus the signed pass still gate this.
const MAX_JOB_REQUEST_BYTES = 1_500_000;

// Resolve the owner of the signed response, independently of today’s default.
async function storyFetchImpl(request: Request) {
  const runtimeEnv = env as typeof env & { OPENAI_API_KEY?: string; ANTHROPIC_API_KEY?: string; DB?: D1Like };
  const body = await request.clone().json().catch(() => null);
  const job = runtimeEnv.OPENAI_API_KEY ? await readStoryJobToken(body?.jobToken, runtimeEnv.OPENAI_API_KEY) : null;
  const provider = resolveStoryJobProvider(job);
  if (provider === "claude" && (!runtimeEnv.ANTHROPIC_API_KEY || !runtimeEnv.DB)) {
    return () => Promise.resolve(Response.json({ error: { message: "The original storyteller is unavailable." } }, { status: 503 }));
  }
  return provider === "claude" && runtimeEnv.ANTHROPIC_API_KEY && runtimeEnv.DB
    ? createClaudeStoryFetch({
        database: runtimeEnv.DB,
        waitUntil,
        apiKey: runtimeEnv.ANTHROPIC_API_KEY,
      })
    : createOpenAIStoryFetch(provider, fetch, resolveStoryJobReasoningEffort(job));
}

export async function POST(request: Request) {
  const rejected = rejectUntrustedRequest(request);
  if (rejected) return rejected;
  const runtimeEnv = env as typeof env & { OPENAI_API_KEY?: string; DB?: D1Like };
  return createStoryStatusResponse(request, {
    apiKey: runtimeEnv.OPENAI_API_KEY,
    fetchImpl: await storyFetchImpl(request),
    // Diagnostic only. Generation continues normally without this binding.
    ledgerDatabase: runtimeEnv.DB,
  });
}

export async function DELETE(request: Request) {
  const rejected = rejectUntrustedRequest(request);
  if (rejected) return rejected;
  const runtimeEnv = env as typeof env & { OPENAI_API_KEY?: string };
  return cancelStoryStatusResponse(request, {
    apiKey: runtimeEnv.OPENAI_API_KEY,
    fetchImpl: await storyFetchImpl(request),
  });
}

function rejectUntrustedRequest(request: Request) {
  if (!isSameOrigin(request)) {
    return Response.json(
      { error: "StoryGen only accepts story checks from this site." },
      { status: 403 },
    );
  }
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_JOB_REQUEST_BYTES) {
    return Response.json(
      { error: "That story pass is too large. Please start a new story." },
      { status: 413 },
    );
  }
  return null;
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
