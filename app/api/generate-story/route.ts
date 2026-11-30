import { env, waitUntil } from "cloudflare:workers";
import { claimStoryGeneration, type D1Like } from "../abuse-guard";
import { createOpenAIStoryFetch, resolveStoryRequestReasoningEffort, resolveStoryProvider } from "../story-provider.js";
import { createClaudeStoryFetch } from "../claude-story-provider.js";
import { withResolvedLocalVillain } from "../local-villains/custom-villain-store.js";
import { createBackgroundStoryResponse } from "./background-story-generator.js";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return Response.json({ error: "StoryGen only accepts stories started from this site." }, { status: 403 });
  }
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 10_000_000) {
    return Response.json(
      { error: "Those picture copies are too large for StoryGen. Please choose a smaller photo." },
      { status: 413 },
    );
  }
  const runtimeEnv = env as typeof env & {
    OPENAI_API_KEY?: string;
    ANTHROPIC_API_KEY?: string;
    ASSETS?: Fetcher;
    DB?: D1Like;
    STORYGEN2_RUNTIME_KIND?: string;
  };
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Please send StoryGen a valid story request." }, { status: 400 });
  }
  let resolved;
  try {
    resolved = await withResolvedLocalVillain(
      body,
      runtimeEnv.ASSETS,
      request.url,
      runtimeEnv.STORYGEN2_RUNTIME_KIND,
    );
  } catch (error) {
    console.error("Private custom villain lookup failed", error instanceof Error ? error.message : error);
    return Response.json(
      { error: "The private villain roster could not be opened." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!resolved.ok) {
    return Response.json({ error: resolved.error }, { status: resolved.status });
  }
  const { customVillainSnapshot, ...storyBody } = resolved.body;
  const hasClaude = Boolean(runtimeEnv.ANTHROPIC_API_KEY && runtimeEnv.DB);
  const storyProvider = resolveStoryProvider(storyBody.storyProvider);
  if (!storyProvider) return Response.json({ error: "Please choose a supported storyteller." }, { status: 400 });
  const storyReasoningEffort = resolveStoryRequestReasoningEffort(storyBody);
  if (storyBody.storyReasoningEffort != null && storyReasoningEffort === null) {
    return Response.json({ error: "Please choose a supported storyteller effort." }, { status: 400 });
  }
  if (storyProvider === "claude" && !hasClaude) return Response.json({ error: "The private Claude connection is unavailable." }, { status: 503 });
  const internalRequest = new Request(request.url, {
    method: "POST",
    headers: request.headers,
    body: JSON.stringify(storyBody),
    signal: request.signal,
  });
  return createBackgroundStoryResponse(internalRequest, {
    // The OpenAI key signs job passes. Fresh stories use GPT-6 Astra low; explicit
    // Claude requests retain their existing provider adapter.
    apiKey: runtimeEnv.OPENAI_API_KEY,
    storyProvider,
    storyReasoningEffort,
    fetchImpl: storyProvider === "claude" && runtimeEnv.ANTHROPIC_API_KEY && runtimeEnv.DB
      ? createClaudeStoryFetch({
          database: runtimeEnv.DB,
          waitUntil,
          apiKey: runtimeEnv.ANTHROPIC_API_KEY,
        })
      : createOpenAIStoryFetch(storyProvider, fetch, storyReasoningEffort),
    customVillainSnapshot,
    claimGeneration: (requestId?: string) => claimStoryGeneration({
      database: runtimeEnv.DB,
      request,
      secret: runtimeEnv.OPENAI_API_KEY,
      requestId,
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
