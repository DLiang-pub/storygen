export const ASTRA_STORY_MODEL = "gpt-6-astra";
export const SOL_STORY_MODEL = "gpt-5.6-sol";
export const SOL6_STORY_MODEL = "gpt-6-sol";

export function resolveStoryProvider(requested) {
  if (requested == null || requested === "") return "astra";
  return ["sol6", "sol", "claude", "astra", "openai"].includes(requested) ? requested : null;
}

// A rollout's new default must never change the owner of an accepted job.
// Claude's relay has always used its own response prefix, even before passes
// included the explicit provider field.
export function resolveStoryJobProvider(job) {
  if (!job || typeof job.responseId !== "string" || !/^resp_[a-z0-9_-]+$/iu.test(job.responseId)) return null;
  if (job.storyProvider != null) return ["sol6", "sol", "claude", "astra", "openai"].includes(job.storyProvider) ? job.storyProvider : null;
  return job.responseId.startsWith("resp_claude_") ? "claude" : "openai";
}

export function defaultStoryReasoningEffort(provider) {
  return provider === "astra" || provider === "sol6" ? "low" : provider === "sol" ? "medium" : null;
}

export function resolveStoryRequestReasoningEffort(body) {
  const provider = resolveStoryProvider(body.storyProvider);
  const requested = body.storyReasoningEffort;
  if (requested != null) {
    return ["astra", "sol", "sol6"].includes(provider) && ["low", "medium"].includes(requested) ? requested : null;
  }
  // A saved start request may have lost its acknowledgement. Preserve its
  // original effort when replaying the same idempotency key. Prompt changes
  // across releases remain a separate start-replay limitation.
  if (body.storyProvider === "astra" || body.storyProvider === "sol") return "medium";
  return defaultStoryReasoningEffort(provider);
}

// Older Astra and Sol jobs were accepted at medium effort. Pin the setting
// through full corrections and page repairs, independently of new defaults.
export function resolveStoryJobReasoningEffort(job) {
  const provider = resolveStoryJobProvider(job);
  if (provider === "sol6") return job.storyReasoningEffort ?? "low";
  if (provider !== "astra" && provider !== "sol") return null;
  return job.storyReasoningEffort ?? "medium";
}

// The pipeline polls JSON acknowledgements. A streamed background POST would
// instead return SSE; streaming output is not needed for provider-side polling.
export function createOpenAIStoryFetch(provider, fetchImpl = fetch, reasoningEffort = defaultStoryReasoningEffort(provider)) {
  return (url, init = {}) => {
    if (String(url) !== "https://api.openai.com/v1/responses" || init.method !== "POST") return fetchImpl(url, init);
    const body = JSON.parse(init.body);
    const format = body.text?.format?.name;
    if (["sol", "astra", "sol6"].includes(provider) && ["storygen_full_story", "storygen_page_repair"].includes(format)) {
      body.model = provider === "sol6" ? SOL6_STORY_MODEL : provider === "sol" ? SOL_STORY_MODEL : ASTRA_STORY_MODEL;
      body.reasoning = { ...body.reasoning, effort: reasoningEffort };
    }
    if (body.background) body.stream = false;
    return fetchImpl(url, { ...init, body: JSON.stringify(body) });
  };
}
