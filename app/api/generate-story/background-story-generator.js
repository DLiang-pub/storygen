import {
  createDrawingDigest,
  createStoryContinuityId,
  createStoryJobToken,
  STORY_PIPELINE_LIFETIME_MS,
} from "../generation-token.js";
import {
  buildProseProviderRequest,
  getOpenAIUserMessage,
  parseStoryInput,
  spendingGuardResponse,
} from "./story-generator.js";

export const STORY_RESPONSES_URL = "https://api.openai.com/v1/responses";
export const STORY_POLL_DELAY_MS = 1_200;
// A careful low-effort judgment can take more than the old 20s. The phone's
// own poll budget is 75s, so keep enough room for the OpenAI response pass.
export const STORY_PROVIDER_REQUEST_TIMEOUT_MS = 60_000;

export async function createBackgroundStoryResponse(request, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    let body;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "Please send StoryGen a valid story request." }, { status: 400 });
    }

    const parsedInput = parseStoryInput(body, {
      customVillainSnapshot: options.customVillainSnapshot,
    });
    if (!parsedInput.ok) return parsedInput.response;
    const context = parsedInput.context;

    if (!options.apiKey) {
      return Response.json(
        { error: "Live story generation still needs its private OpenAI connection." },
        { status: 503 },
      );
    }

    if (typeof options.claimGeneration === "function") {
      let claim;
      try {
        claim = await options.claimGeneration(context.requestId);
      } catch (error) {
        console.error("Story generation spending guard failed", error instanceof Error ? error.message : error);
      }
      if (!claim?.ok) return spendingGuardResponse(claim);
    }

    const pipelineStartedAt = Date.now();
    const stageStartedAt = pipelineStartedAt;
    let providerResponse;
    let responseBody;
    try {
      ({ providerResponse, responseBody } = await withStoryProviderTimeout(async (signal) => {
        const response = await fetchImpl(STORY_RESPONSES_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${options.apiKey}`,
            "Content-Type": "application/json",
            ...(context.requestId
              ? { "Idempotency-Key": `storygen-story-start-${context.requestId}` }
              : {}),
          },
          signal,
          // The single creative pass writes the whole story. stream: true lets
          // the status route resume its event stream for early partial pages;
          // the launch itself reads the plain JSON acknowledgement.
          body: JSON.stringify({
            ...buildProseProviderRequest(context, null, { background: true }),
            stream: true,
          }),
        });
        return {
          providerResponse: response,
          responseBody: await readProviderResponse(response, signal),
        };
      }, options.providerTimeoutMs));
    } catch (error) {
      console.error("OpenAI background story start failed", error instanceof Error ? error.message : error);
      return storyProviderFetchErrorResponse(error);
    }

    if (!responseBody.ok) return responseBody.response;
    if (!providerResponse.ok) {
      return providerHttpErrorResponse(providerResponse, responseBody.value?.error);
    }

    const providerStory = responseBody.value;
    if (!isTrustedResponseId(providerStory?.id)) {
      return Response.json(
        { error: "The story engine did not return a usable story pass. Please try again." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
    const terminalResponse = providerTerminalResponse(providerStory);
    if (terminalResponse) return terminalResponse;

    const drawingDigest = await createDrawingDigest(context.artReferenceDataUrl);
    const continuityId = await createStoryContinuityId({
      responseId: providerStory.id,
      drawingDigest,
    }, options.apiKey);
    const jobToken = await createStoryJobToken({
      responseId: providerStory.id,
      storyProvider: options.storyProvider ?? null,
      storyReasoningEffort: options.storyReasoningEffort ?? null,
      storyMode: context.storyMode,
      wardrobeVersion: context.wardrobeVersion,
      tonightIdea: context.tonightIdea, reviewBeforePictures: context.reviewBeforePictures, simplifyFrom: context.simplifyFrom, returnAdventure: context.returnAdventure,
      attempt: 0,
      stage: "prose",
      outline: null,
      pipelineStartedAt,
      stageStartedAt,
      outlineLatencyMs: 0,
      proseLatencyMs: 0,
      classifierLatencyMs: 0,
      retellLatencyMs: 0,
      outlineAttempts: 0,
      proseAttempts: 1,
      outlineClassifierLatencyMs: 0,
      outlineClassifierCalls: 0,
      classifierCalls: 0,
      retellCalls: 0,
      retellOutlineRetryUsed: false,
      continuityId,
      streamEnabled: true,
      streamCursor: null,
      streamText: "",
      storyTitle: "",
      frozenPages: [],
      partialsDisabled: context.reviewBeforePictures === true,
      earlyClassifierLatencyMs: 0,
      earlyClassifierCalls: 0,
      drawingDigest,
      drawingHint: context.drawingHint,
      scenario: context.scenarioId,
      badGuy: context.badGuyId,
      villainResolution: context.villainResolution,
      companionTrait: context.companionTrait,
      interests: context.selectedInterests,
      intensity: context.intensity,
      readingLevel: context.readingLevel,
      safeEndingHookRequired: context.safeEndingHookRequired,
      recentAdventures: context.recentAdventures,
      continuationMode: context.continuationMode,
      supportingCharacter: context.supportingCharacterId,
      creationId: context.creationId,
      customVillainSnapshot: context.customVillainSnapshot,
    }, options.apiKey);
    return pendingStoryResponse(providerStory.status, jobToken, {
      stage: "prose",
      totalElapsedMs: Date.now() - pipelineStartedAt,
      stageElapsedMs: Date.now() - stageStartedAt,
      outlineMs: 0,
      proseMs: 0,
      outlineClassifierMs: 0,
      classifierMs: 0,
      retellMs: 0,
      outlineAttempts: 0,
      proseAttempts: 1,
      outlineClassifierCalls: 0,
      classifierCalls: 0,
      retellCalls: 0,
    });
  } catch (error) {
    console.error("Background story generation failed", error instanceof Error ? error.message : error);
    return Response.json(
      { error: "Something interrupted the story. Please try again." },
      { status: 500 },
    );
  }
}

export function pendingStoryResponse(providerStatus, jobToken, progress, extras = null) {
  const status = providerStatus === "queued" ? "queued" : "in_progress";
  const generationProgress = sanitizeGenerationProgress(progress);
  const partialStory = extras?.partialStory && typeof extras.partialStory === "object"
    ? extras.partialStory
    : null;
  const provisionalArtToken = typeof extras?.provisionalArtToken === "string"
    ? extras.provisionalArtToken
    : "";
  const streamCursor = Number.isInteger(extras?.streamCursor) && extras.streamCursor >= 0
    ? extras.streamCursor
    : null;
  const partialRevision = Number.isInteger(extras?.partialRevision)
    && extras.partialRevision >= 0
    && extras.partialRevision <= 2
    ? extras.partialRevision
    : null;
  // An opaque, bounded keyed digest identifying which prose pass produced the
  // checkpoint below. It carries no provider response identifier.
  const passId = typeof extras?.passId === "string"
    && /^[A-Za-z0-9_-]{32,120}$/u.test(extras.passId)
    ? extras.passId
    : "";
  // The signed job contains only a digest of the private drawing. When a
  // completed outline may need a stateless correction, ask the device for the
  // exact local reference once instead of storing image bytes in the job.
  const needsDrawingReference = extras?.needsDrawingReference === true;
  return Response.json(
    {
      status,
      jobToken,
      retryAfterMs: STORY_POLL_DELAY_MS,
      ...(needsDrawingReference ? { needsDrawingReference: true } : {}),
      ...(generationProgress ? { generationProgress } : {}),
      ...(passId ? { passId } : {}),
      ...(streamCursor !== null && partialRevision !== null
        ? { streamCursor, partialRevision }
        : {}),
      ...(partialStory && provisionalArtToken
        ? { partialStory, provisionalArtToken }
        : {}),
    },
    {
      status: 202,
      headers: {
        "Cache-Control": "no-store",
        "Retry-After": "1",
      },
    },
  );
}

function sanitizeGenerationProgress(progress) {
  if (!progress || typeof progress !== "object") return null;
  const stage = progress.stage === "outline" || progress.stage === "prose"
    ? progress.stage
    : null;
  if (!stage) return null;
  const duration = (value) => Number.isFinite(value) && value >= 0
    ? Math.min(STORY_PIPELINE_LIFETIME_MS, Math.round(value))
    : 0;
  const count = (value) => Number.isInteger(value) && value >= 0
    ? Math.min(8, value)
    : 0;
  return {
    stage,
    totalElapsedMs: duration(progress.totalElapsedMs),
    stageElapsedMs: duration(progress.stageElapsedMs),
    outlineMs: duration(progress.outlineMs),
    proseMs: duration(progress.proseMs),
    outlineClassifierMs: duration(progress.outlineClassifierMs),
    classifierMs: duration(progress.classifierMs),
    retellMs: duration(progress.retellMs),
    outlineAttempts: count(progress.outlineAttempts),
    proseAttempts: count(progress.proseAttempts),
    outlineClassifierCalls: count(progress.outlineClassifierCalls),
    classifierCalls: count(progress.classifierCalls),
    retellCalls: count(progress.retellCalls),
    earlyClassifierMs: duration(progress.earlyClassifierMs),
    earlyClassifierCalls: count(progress.earlyClassifierCalls),
  };
}

export function providerTerminalResponse(responseBody) {
  switch (responseBody?.status) {
    case "queued":
    case "in_progress":
    case "completed":
    case "incomplete":
      return null;
    case "failed":
      return providerTerminalErrorResponse(responseBody.error);
    case "cancelled":
      return Response.json(
        { error: "Story making was cancelled. Please start it again when you’re ready." },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    default:
      return Response.json(
        { error: "The story engine returned an unfamiliar story status. Please try again." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
  }
}

export function providerTerminalErrorResponse(error) {
  console.error("OpenAI story request failed", 502, error?.code ?? error?.type ?? "provider-error");
  // A failed pass at this point has already spent its server-side relaunch;
  // the client's bounded retry is the last chance to ride out a transient
  // provider failure, so the response self-identifies as retryable.
  return Response.json(
    { error: getOpenAIUserMessage(502, error), retryable: true },
    {
      status: 502,
      headers: { "Cache-Control": "no-store", "Retry-After": "2" },
    },
  );
}

export function providerHttpErrorResponse(providerResponse, error) {
  const providerStatus = providerResponse.status;
  console.error("OpenAI story request failed", providerStatus, error?.code ?? error?.type ?? "provider-error");
  let status = 502;
  if (providerStatus === 429) status = 429;
  else if (providerStatus === 408 || providerStatus === 504) status = 504;
  else if (providerStatus >= 500) status = 503;
  const retryable = status === 429 || status === 503 || status === 504;

  const retryAfter = providerResponse.headers.get("retry-after");
  const headers = { "Cache-Control": "no-store" };
  if (retryable) headers["Retry-After"] = retryAfter || "2";
  return Response.json(
    {
      error: getOpenAIUserMessage(providerStatus, error),
      ...(retryable ? { retryable: true } : {}),
    },
    { status, headers },
  );
}

export function storyProviderFetchErrorResponse(error) {
  const timedOut = error?.name === "StoryProviderTimeoutError";
  return Response.json(
    {
      error: timedOut
        ? "The story engine took too long to answer this check. StoryGen can safely try again."
        : "The story engine connection was interrupted. StoryGen can safely try again.",
      retryable: true,
    },
    {
      status: timedOut ? 504 : 503,
      headers: { "Cache-Control": "no-store", "Retry-After": "2" },
    },
  );
}

export async function readProviderResponse(providerResponse, signal) {
  try {
    return { ok: true, value: await providerResponse.json() };
  } catch (error) {
    if (signal?.aborted) throw error;
    if (!providerResponse.ok) return { ok: true, value: {} };
    return {
      ok: false,
      response: Response.json(
        {
          error: "The story engine sent back an incomplete answer. Please try again.",
          retryable: true,
        },
        {
          status: 503,
          headers: { "Cache-Control": "no-store", "Retry-After": "2" },
        },
      ),
    };
  }
}

export function isTrustedResponseId(value) {
  return typeof value === "string" && /^resp_[a-z0-9_-]+$/iu.test(value);
}

export async function withStoryProviderTimeout(operation, requestedTimeoutMs) {
  const timeoutMs = Number.isFinite(requestedTimeoutMs)
    ? Math.min(STORY_PROVIDER_REQUEST_TIMEOUT_MS, Math.max(1, requestedTimeoutMs))
    : STORY_PROVIDER_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await operation(controller.signal);
  } catch (error) {
    if (timedOut) {
      const timeoutError = new Error("The OpenAI story request timed out.");
      timeoutError.name = "StoryProviderTimeoutError";
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    // Every operation here reads whatever body it needs before returning, so
    // once it is done the request is finished with. Aborting releases a
    // still-open event stream immediately instead of leaving it to the timeout,
    // which matters now that read slices no longer wait for the socket to close.
    controller.abort();
  }
}
