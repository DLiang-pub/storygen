import { storyWardrobe, samOutfit } from "../../sam-wardrobe.js";
import { createStoryReviewToken } from "../generation-token.js";
import {
  ART_TOKEN_LIFETIME_MS,
  createArtTokenFromDrawingDigest,
  createNarrationTokenFromDrawingDigest,
  createProsePassId,
  createProvisionalArtTokenFromDrawingDigest,
  createStoryContinuityId,
  createStoryJobToken,
  drawingMatchesToken,
  readStoryJobToken,
  refreshedStoryJobExpiry,
} from "../generation-token.js";
import {
  applyLockedOutlineToStory,
  buildPageRepairProviderRequest,
  buildProseProviderRequest,
  buildStoryContractClassifierRequest,
  getStoryValidationErrorResponse,
  inspectPageRepairOutput,
  inspectProseProviderOutput,
  inspectStoryContractProviderOutput,
  proseValidationIsStyleOnly,
  repairablePageNumbers,
  storyContextFromJob,
  storyContractHasBlockingFailure,
} from "../generate-story/story-generator.js";
import { recordGenerationOutcome } from "../generation-ledger.js";
import {
  isTrustedResponseId,
  pendingStoryResponse,
  providerHttpErrorResponse,
  providerTerminalResponse,
  providerTerminalErrorResponse,
  readProviderResponse,
  STORY_RESPONSES_URL,
  storyProviderFetchErrorResponse,
  withStoryProviderTimeout,
} from "../generate-story/background-story-generator.js";
import {
  buildEarlyPageContractClassifierRequest,
  buildPartialStory,
  consumeProseEventStream,
  extractPartialProse,
  frozenPageCorrection,
  frozenStoryIsPreserved,
  inspectDeterministicEarlyPage,
  inspectEarlyPageContractProviderOutput,
  PROSE_STREAM_SLICE_MS,
} from "./prose-stream.js";

export async function createStoryStatusResponse(request, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const parsedJob = await parseStoryJobRequest(request, options.apiKey);
    if (!parsedJob.ok) return parsedJob.response;
    const { job, jobToken, context } = parsedJob;

    if (job.stage === "prose" && job.streamEnabled) {
      return resumeStreamedProseJob(
        job,
        context,
        options.apiKey,
        fetchImpl,
        options.providerTimeoutMs,
        options,
      );
    }

    let providerResponse;
    let responseBody;
    try {
      ({ providerResponse, responseBody } = await withStoryProviderTimeout(async (signal) => {
        const response = await fetchImpl(`${STORY_RESPONSES_URL}/${encodeURIComponent(job.responseId)}`, {
          method: "GET",
          headers: { Authorization: `Bearer ${options.apiKey}` },
          signal,
        });
        return {
          providerResponse: response,
          responseBody: await readProviderResponse(response, signal),
        };
      }, options.providerTimeoutMs));
    } catch (error) {
      console.error("OpenAI story status request failed", error instanceof Error ? error.message : error);
      return readOnlyStatusErrorResponse(storyProviderFetchErrorResponse(error));
    }

    if (!responseBody.ok) return readOnlyStatusErrorResponse(responseBody.response);
    if (!providerResponse.ok) {
      if (providerResponse.status === 404) return expiredStoryResponse();
      return readOnlyStatusErrorResponse(providerHttpErrorResponse(providerResponse, responseBody.value?.error));
    }

    const providerStory = responseBody.value;
    if (providerStory?.id !== job.responseId) {
      return Response.json(
        { error: "The story engine returned the wrong story pass. Please start a new story." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }

    switch (providerStory.status) {
      case "queued":
      case "in_progress":
        return pendingStoryResponse(
          providerStory.status,
          jobToken,
          generationProgress(job),
          // A prose pass keeps its identity on the durable JSON path too, so a
          // device can still tell one pass from another after a stream falls
          // back to plain polling.
          job.stage === "prose"
            ? { passId: await createProsePassId({ responseId: job.responseId }, options.apiKey) }
            : undefined,
        );
      case "completed":
      case "incomplete":
        return finishCompletedProse(
          providerStory,
          job,
          context,
          options.apiKey,
          fetchImpl,
          options.providerTimeoutMs,
          options,
        );
      case "failed":
        return await relaunchFailedProsePassOrFail(providerStory, job, context, options.apiKey, fetchImpl, options.providerTimeoutMs, options);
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
  } catch (error) {
    console.error("Story status check failed", error instanceof Error ? error.message : error);
    return unexpectedStatusErrorResponse(
      "Something interrupted the story check. StoryGen can safely try again.",
    );
  }
}

// The private runner must distinguish a failed retrieval from a failed
// correction/classifier POST. Only this read boundary may opt into automatic
// retries; failures later in the status handler can have an uncertain cost.
async function readOnlyStatusErrorResponse(response) {
  const body = await response.json();
  return Response.json(
    { ...body, ...(body.retryable === true ? { safeToRetry: true } : {}) },
    { status: response.status, headers: response.headers },
  );
}

async function resumeStreamedProseJob(
  job,
  context,
  apiKey,
  fetchImpl,
  providerTimeoutMs,
  options = {},
) {
  const resumed = await resumeBackgroundProseStream({
    fetchImpl,
    apiKey,
    providerTimeoutMs,
    responseId: job.responseId,
    cursor: job.streamCursor,
    streamText: job.streamText,
    streamItemId: job.streamItemId,
    streamOutputIndex: job.streamOutputIndex,
    streamContentIndex: job.streamContentIndex,
    truncated: job.partialsDisabled,
    stopAfterPageCount: job.partialsDisabled || job.frozenPages.length >= 2
      ? null
      : job.frozenPages.length + 1,
  });
  if (resumed.kind === "error") {
    // The response may have completed while its resumable event connection
    // was unavailable. Fall back to the durable JSON retrieval before
    // surfacing a transient stream error.
    return retrieveProseJsonFallback(
      job,
      context,
      apiKey,
      fetchImpl,
      providerTimeoutMs,
      resumed.response,
      options,
    );
  }
  if (resumed.state.responseId && resumed.state.responseId !== job.responseId) {
    return Response.json(
      { error: "The story engine returned the wrong story pass. Please start a new story." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }

  const updatedJob = await acceptEarlyStreamPages(
    {
      ...job,
      streamCursor: resumed.state.cursor,
      streamText: resumed.state.truncated ? "" : resumed.state.text,
      streamItemId: resumed.state.itemId,
      streamOutputIndex: resumed.state.outputIndex,
      streamContentIndex: resumed.state.contentIndex,
      partialsDisabled: job.partialsDisabled || resumed.state.truncated,
    },
    context,
    apiKey,
    fetchImpl,
    providerTimeoutMs,
  );
  const terminal = resumed.state.terminalResponse;
  if (terminal) {
    if (terminal.id && terminal.id !== job.responseId) {
      return Response.json(
        { error: "The story engine returned the wrong story pass. Please start a new story." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
    switch (terminal.status) {
      case "completed":
      case "incomplete":
        return finishCompletedProse(
          terminal,
          updatedJob,
          context,
          apiKey,
          fetchImpl,
          providerTimeoutMs,
          options,
        );
      case "failed":
        return relaunchFailedProsePassOrFail(terminal, updatedJob, context, apiKey, fetchImpl, providerTimeoutMs, options);
      case "cancelled":
        return Response.json(
          { error: "Story making was cancelled. Please start it again when you’re ready." },
          { status: 409, headers: { "Cache-Control": "no-store" } },
        );
      default:
        break;
    }
  }
  return pendingIncrementalProseResponse(
    updatedJob,
    resumed.state.status,
    context,
    apiKey,
  );
}

async function retrieveProseJsonFallback(
  job,
  context,
  apiKey,
  fetchImpl,
  providerTimeoutMs,
  streamErrorResponse,
  options = {},
) {
  let providerResponse;
  let responseBody;
  try {
    ({ providerResponse, responseBody } = await withStoryProviderTimeout(async (signal) => {
      const response = await fetchImpl(`${STORY_RESPONSES_URL}/${encodeURIComponent(job.responseId)}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${apiKey}` },
        signal,
      });
      return {
        providerResponse: response,
        responseBody: await readProviderResponse(response, signal),
      };
    }, providerTimeoutMs));
  } catch {
    // Both the event slice and the durable retrieval can briefly lose their
    // connection at the same time. Preserve the signed job and let the caller
    // poll again instead of converting a recoverable provider stall into a
    // terminal story failure.
    return pendingIncrementalProseResponse(job, "in_progress", context, apiKey);
  }
  // This fallback follows only an unsuccessful retrieval. Neither GET has
  // reached page classification or started a paid correction, so transient
  // read failures can safely poll this same signed pass again.
  if (!responseBody.ok) return readOnlyStatusErrorResponse(responseBody.response);
  if (!providerResponse.ok) {
    if (providerResponse.status === 404) return expiredStoryResponse();
    return readOnlyStatusErrorResponse(providerHttpErrorResponse(providerResponse, responseBody.value?.error));
  }
  const providerStory = responseBody.value;
  if (providerStory?.id !== job.responseId) {
    return Response.json(
      { error: "The story engine returned the wrong story pass. Please start a new story." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
  switch (providerStory.status) {
    case "queued":
    case "in_progress":
      // Some provider deployments allow a background stream to start but do
      // not support reconnecting to that stream. Once durable JSON retrieval
      // succeeds, stop retrying the rejected event-stream URL and continue
      // polling the same response through its supported JSON endpoint.
      return pendingIncrementalProseResponse(
        { ...job, streamEnabled: false },
        providerStory.status,
        context,
        apiKey,
      );
    case "completed":
    case "incomplete":
      return finishCompletedProse(
        providerStory,
        job,
        context,
        apiKey,
        fetchImpl,
        providerTimeoutMs,
        options,
      );
    case "failed":
      return await relaunchFailedProsePassOrFail(providerStory, job, context, apiKey, fetchImpl, providerTimeoutMs, options);
    case "cancelled":
      return Response.json(
        { error: "Story making was cancelled. Please start it again when you’re ready." },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    default:
      return streamErrorResponse;
  }
}

async function acceptEarlyStreamPages(job, context, apiKey, fetchImpl, providerTimeoutMs) {
  if (job.partialsDisabled || job.frozenPages.length >= 2) {
    return {
      ...job,
      streamText: "",
    };
  }
  const extracted = extractPartialProse(job.streamText);
  if (extracted.kind === "waiting") return job;
  if (extracted.kind === "invalid") {
    return { ...job, streamText: "", partialsDisabled: true };
  }

  let nextJob = { ...job, frozenPages: [...job.frozenPages] };
  if (nextJob.storyTitle && extracted.header?.title !== nextJob.storyTitle) {
    return { ...nextJob, streamText: "", partialsDisabled: true };
  }
  // The accepted header is the partial story's metadata; keep it in the job
  // so it survives the streamText being dropped once both pages freeze.
  nextJob.storyHeader = extracted.header ?? nextJob.storyHeader ?? null;
  if (nextJob.frozenPages.length > 0) {
    const lockedPrefix = applyLockedOutlineToStory({
      ...extracted.header,
      pages: extracted.pages,
    }, nextJob.outline);
    if (!frozenStoryIsPreserved(
      lockedPrefix,
      nextJob.storyTitle,
      nextJob.frozenPages,
    )) {
      return { ...nextJob, streamText: "", partialsDisabled: true };
    }
  }
  for (
    let pageNumber = nextJob.frozenPages.length + 1;
    pageNumber <= Math.min(2, extracted.pages.length);
    pageNumber += 1
  ) {
    const deterministic = inspectDeterministicEarlyPage({
      header: extracted.header,
      pages: extracted.pages,
      pageNumber,
      outline: nextJob.outline,
      context,
    });
    if (deterministic.kind !== "valid") {
      return { ...nextJob, streamText: "", partialsDisabled: true };
    }
    const classifier = await classifyContractWithRetry({
      fetchImpl,
      apiKey,
      providerTimeoutMs,
      responseId: `${nextJob.responseId}-page-${pageNumber}`,
      idempotencyPrefix: "storygen-early-page-contract",
      requestBody: buildEarlyPageContractClassifierRequest(
        context,
        nextJob.outline,
        deterministic.page,
        pageNumber,
      ),
      inspectOutput: (responseBody) => (
        inspectEarlyPageContractProviderOutput(responseBody, pageNumber)
      ),
    });
    nextJob = {
      ...nextJob,
      earlyClassifierLatencyMs: metric(nextJob.earlyClassifierLatencyMs) + classifier.elapsedMs,
      earlyClassifierCalls: metric(nextJob.earlyClassifierCalls) + classifier.calls,
    };
    if (classifier.kind !== "contract" || classifier.contract.kind !== "valid") {
      return { ...nextJob, streamText: "", partialsDisabled: true };
    }
    nextJob.storyTitle ||= deterministic.header.title;
    if (!nextJob.samOutfitId) Object.assign(nextJob, storyWardrobe({
      worldId: nextJob.outline?.worldId ?? deterministic.header.worldId, title: nextJob.storyTitle,
      storyDesign: nextJob.storyHeader?.storyDesign ?? deterministic.header.storyDesign,
    }, nextJob.wardrobeVersion));
    nextJob.frozenPages.push(deterministic.page);
  }
  if (nextJob.frozenPages.length >= 2) nextJob.streamText = "";
  return nextJob;
}

async function pendingIncrementalProseResponse(job, providerStatus, context, apiKey) {
  const jobToken = await createStoryJobToken({
    ...job,
    expiresAt: refreshedStoryJobExpiry(job.pipelineStartedAt),
  }, apiKey);
  const partialStory = buildPartialStory(job);
  const provisionalArtToken = partialStory
    ? await createProvisionalArtTokenFromDrawingDigest({
        story: partialStory,
        drawingHint: context.drawingHint,
        drawingDigest: job.drawingDigest,
        scenario: context.scenarioId,
        badGuy: context.badGuyId,
        villainResolution: context.villainResolution,
        companionTrait: context.companionTrait,
        continuityId: job.continuityId,
        expiresAt: job.pipelineStartedAt + ART_TOKEN_LIFETIME_MS,
        customVillainSnapshot: context.customVillainSnapshot,
      }, apiKey)
    : "";
  return pendingStoryResponse(
    providerStatus,
    jobToken,
    generationProgress(job),
    {
      // A cursor and a revision only mean anything within one prose pass. The
      // opaque pass identity lets a device tell a stale duplicate reply, whose
      // checkpoint it must ignore, from a new pass that legitimately restarts
      // its cursor. It carries no provider identifier.
      passId: await createProsePassId({ responseId: job.responseId }, apiKey),
      // A correction pass has no stream to resume, but it still carries the
      // frozen pages forward. Reporting a cursor of zero rather than nothing
      // keeps the checkpoint and the partial story it describes present
      // together, so a device never stores half of a pass. The cursor a resume
      // actually uses lives in the signed job pass, not here.
      streamCursor: Number.isInteger(job.streamCursor) ? job.streamCursor : 0,
      partialRevision: job.frozenPages.length,
      ...(partialStory && provisionalArtToken
        ? { partialStory, provisionalArtToken }
        : {}),
    },
  );
}




async function finishCompletedProse(providerStory, job, context, apiKey, fetchImpl, providerTimeoutMs, options = {}) {
  const proseLatencyMs = metric(job.proseLatencyMs) + stageElapsedMs(job);
  const isRepairPass = Array.isArray(job.repairPageNumbers) && job.repairBaseStory;
  let inspection = providerStory.status === "incomplete"
    ? { kind: "incomplete" }
    : isRepairPass
      ? inspectPageRepairOutput(providerStory, context, job.outline, job.repairBaseStory, job.repairPageNumbers)
      : inspectProseProviderOutput(providerStory, context, job.outline);
  if (inspection.kind === "refusal") return storyRefusalResponse();

  // Style findings — repetition, an over-long page-1 line, an appended maxim,
  // sound-word budgets — ship as advisories on every attempt. The measured cost
  // of retrying them was a guaranteed second prose pass (~90s) on essentially
  // every story, which also disabled early page delivery; the prompt now
  // carries the style rules, and the validators remain as ledger telemetry.
  // Child safety, locks, casts and beats are never in the style tier, so this
  // can never deliver an unsafe or off-outline story.
  const lexicalAdvisoryCodes = (inspection.validation?.advisories ?? []).map((note) => note?.code).filter(Boolean);
  let styleAdvisoryCodes = [];
  if (inspection.kind === "invalid"
    && proseValidationIsStyleOnly(inspection.validation)) {
    styleAdvisoryCodes = inspection.validation.errors
      .map((error) => error?.code)
      .filter(Boolean);
    console.warn("Delivering story with style-only findings after the correction pass", {
      codes: styleAdvisoryCodes,
    });
    inspection = {
      kind: "valid",
      story: applyLockedOutlineToStory(inspection.story, job.outline),
      validation: { ok: true, totalWords: inspection.validation.totalWords, errors: [] },
    };
  }

  let validation = inspection.validation ?? incompleteValidation(
    "prose-incomplete",
    "Return all nine complete prose pages from the locked outline.",
  );
  let classifierLatencyMs = metric(job.classifierLatencyMs);
  let classifierCalls = metric(job.classifierCalls);
  let retellLatencyMs = metric(job.retellLatencyMs);
  let retellCalls = metric(job.retellCalls);

  const frozenPagesPreserved = inspection.kind === "valid"
    && frozenStoryIsPreserved(
      applyLockedOutlineToStory(inspection.story, job.outline),
      job.storyTitle,
      job.frozenPages,
    );
  if (inspection.kind === "valid" && job.frozenPages.length > 0 && !frozenPagesPreserved) {
    validation = mergeValidations(
      validation,
      incompleteValidation(
        "prose-frozen-pages-changed",
        "Keep the already painted title and early pages exactly unchanged.",
      ),
    );
  } else if (inspection.kind === "valid") {
    // One combined judge covers safety, page-to-page coherence, an earned
    // ending, and the advisory quality reads. The retell pass it replaces was
    // a second serial provider call whose questions this judge now asks.
    const classifier = await classifyContractWithRetry({
      fetchImpl,
      apiKey,
      providerTimeoutMs,
      responseId: job.responseId,
      idempotencyPrefix: "storygen-contract",
      requestBody: buildStoryContractClassifierRequest(
        context,
        job.outline,
        inspection.story,
      ),
      inspectOutput: (responseBody) => inspectStoryContractProviderOutput(responseBody, context),
    });
    classifierLatencyMs += classifier.elapsedMs;
    classifierCalls += classifier.calls;
    if (classifier.kind === "error") return classifier.response;

    if (classifier.kind === "unverified") {
      return contractCheckerUnavailableResponse();
    }
    const { contract } = classifier;
    // Flat or passive plots receive the same single bounded revision as
    // coherence failures. A second weak draft stops before artwork is bought.
    // Minor creation-use/style advisories can still proceed.
    const advisoryContractCanProceed = contract.kind === "invalid"
      && !storyContractHasBlockingFailure(contract.validation);
    if (contract.kind === "valid" || advisoryContractCanProceed) {
      const advisoryCodes = [...new Set([
        ...lexicalAdvisoryCodes,
        ...styleAdvisoryCodes,
        ...(advisoryContractCanProceed
          ? (contract.validation?.errors ?? []).map((error) => error?.code).filter(Boolean)
          : []),
      ])];
      if (advisoryContractCanProceed) {
        console.warn("Delivering story after advisory semantic findings", { codes: advisoryCodes });
      }
      await recordStageOutcome(options, job, context, {
        stage: "prose",
        outcome: advisoryCodes.length > 0 ? "accepted-with-advisories" : "accepted",
        attempt: job.attempt + 1,
        codes: advisoryCodes,
        stageMs: proseLatencyMs,
      });
      return finishStory(
        inspection.story,
        job,
        context,
        apiKey,
        {
          proseLatencyMs,
          classifierLatencyMs,
          classifierCalls,
          retellLatencyMs,
          retellCalls,
          advisoryCodes,
        },
        undefined,
      );
    }
    validation = mergeValidations(
      validation,
      contract.validation ?? incompleteValidation(
        "contract-incomplete",
        "Keep the story safe, coherent, and earned.",
      ),
    );
  }

  // When every finding names a single page, rewrite just those pages with the
  // printed neighbours frozen: seconds instead of a fresh nine-page lottery,
  // and the eight good pages stay exactly as validated.
  const frozenCount = Array.isArray(job.frozenPages) ? job.frozenPages.length : 0;
  const repairPages = job.attempt === 0 ? repairablePageNumbers(validation) : null;
  const canRepair = Boolean(repairPages
    && inspection.story
    && repairPages.every((pageNumber) => pageNumber > frozenCount));
  console.warn(`Background story prose validation failed on attempt ${job.attempt + 1}`, {
    codes: validation.errors.map((error) => error.code),
    totalWords: validation.totalWords,
    targetedRepair: canRepair,
  });
  await recordStageOutcome(options, job, context, {
    stage: "prose",
    outcome: job.attempt === 0 ? "retried" : "rejected",
    attempt: job.attempt + 1,
    codes: [
      ...(canRepair ? ["targeted-repair"] : []),
      ...validation.errors.map((error) => error?.code),
    ],
    totalWords: validation.totalWords,
    stageMs: proseLatencyMs,
  });
  if (job.attempt === 0) {
    if (canRepair) {
      return startPageRepairPass(
        job,
        context,
        inspection.story,
        repairPages,
        validation,
        {
          proseLatencyMs,
          classifierLatencyMs,
          classifierCalls,
          retellLatencyMs,
          retellCalls,
        },
        apiKey,
        fetchImpl,
        providerTimeoutMs,
      );
    }
    return startProseRetry(
      job,
      context,
      frozenPageCorrection(validation, job.storyTitle, job.frozenPages),
      {
        proseLatencyMs,
        classifierLatencyMs,
        classifierCalls,
        retellLatencyMs,
        retellCalls,
      },
      apiKey,
      fetchImpl,
      providerTimeoutMs,
    );
  }
  return getStoryValidationErrorResponse(
    validation,
    context.drawingHint,
    { attempt: job.attempt + 1 },
  );
}


// A pass that FAILED in transport — a pump abort, a provider blip — is not a
// story judgment, and one client cancel or crash used to end the whole paid
// run here. A prose pass with attempt budget left is relaunched exactly once:
// the fresh idempotency key derives from the dead pass's own id, and the
// attempt ceiling in the job token bounds the chain.
async function relaunchFailedProsePassOrFail(providerStory, job, context, apiKey, fetchImpl, providerTimeoutMs, options) {
  if (job.stage === "prose" && job.attempt <= 1) {
    await recordStageOutcome(options, job, context, {
      stage: "prose",
      outcome: "retried",
      attempt: job.attempt + 1,
      codes: ["provider-pass-failed"],
      stageMs: stageElapsedMs(job),
    });
    return startProseRetry(
      job,
      context,
      null,
      {
        proseLatencyMs: metric(job.proseLatencyMs) + stageElapsedMs(job),
        classifierLatencyMs: metric(job.classifierLatencyMs),
        classifierCalls: metric(job.classifierCalls),
        retellLatencyMs: metric(job.retellLatencyMs),
        retellCalls: metric(job.retellCalls),
      },
      apiKey,
      fetchImpl,
      providerTimeoutMs,
    );
  }
  return providerTerminalErrorResponse(providerStory.error);
}

async function startProseRetry(
  job,
  context,
  validation,
  metrics,
  apiKey,
  fetchImpl,
  providerTimeoutMs,
) {
  const stageStartedAt = Date.now();
  // A full retry re-reads the drawing itself (the single creative pass owns
  // drawing analysis), and provider responses are unstored — so the device
  // must re-send its digest-matched reference before the retry can launch.
  // The unchanged job token makes the next poll land right back here.
  if (context.storyMode !== "sam-adventure" && !context.planningImageDataUrl) {
    const unchangedToken = await createStoryJobToken({
      ...job,
      expiresAt: refreshedStoryJobExpiry(job.pipelineStartedAt),
    }, apiKey);
    return pendingStoryResponse(
      "in_progress",
      unchangedToken,
      generationProgress(job),
      { needsDrawingReference: true },
    );
  }
  const continuityId = job.continuityId ?? await createStoryContinuityId({
    responseId: job.responseId,
    drawingDigest: job.drawingDigest,
  }, apiKey);
  // A repair pass never publishes new partial pages: the reader keeps the
  // already accepted prefix until validation succeeds. Use the simpler,
  // durable background-response protocol here instead of opening a second
  // resumable stream that provides no user-visible benefit.
  const launched = await launchBackgroundPass({
    fetchImpl,
    apiKey,
    providerTimeoutMs,
    idempotencyKey: `storygen-prose-retry-${job.responseId}`,
    previousResponseId: job.responseId,
    failureLabel: "prose correction",
    requestBody: buildProseProviderRequest(context, job.outline, {
      background: true,
      previousValidation: validation,
    }),
  });
  if (launched.kind === "error") return launched.response;

  const retryJob = {
    responseId: launched.providerStory.id,
    storyProvider: job.storyProvider ?? null,
    storyReasoningEffort: job.storyReasoningEffort ?? null,
    storyMode: context.storyMode,
    wardrobeVersion: job.wardrobeVersion,
    samOutfitId: job.samOutfitId,
    tonightIdea: context.tonightIdea, reviewBeforePictures: context.reviewBeforePictures, simplifyFrom: context.simplifyFrom, returnAdventure: context.returnAdventure,
    attempt: Math.min(2, metric(job.attempt) + 1),
    stage: "prose",
    outline: job.outline,
    pipelineStartedAt: job.pipelineStartedAt,
    stageStartedAt,
    outlineLatencyMs: metric(job.outlineLatencyMs),
    proseLatencyMs: metrics.proseLatencyMs,
    outlineClassifierLatencyMs: metric(job.outlineClassifierLatencyMs),
    outlineClassifierCalls: metric(job.outlineClassifierCalls),
    classifierLatencyMs: metrics.classifierLatencyMs,
    retellLatencyMs: metric(metrics.retellLatencyMs ?? job.retellLatencyMs),
    outlineAttempts: Math.max(1, metric(job.outlineAttempts)),
    proseAttempts: Math.min(2, Math.max(1, metric(job.proseAttempts)) + 1),
    classifierCalls: metrics.classifierCalls,
    retellCalls: metric(job.retellCalls),
    retellOutlineRetryUsed: job.retellOutlineRetryUsed === true,
    continuityId,
    streamEnabled: false,
    streamCursor: null,
    streamText: "",
    streamItemId: "",
    streamOutputIndex: null,
    streamContentIndex: null,
    storyTitle: job.storyTitle,
    frozenPages: [...job.frozenPages],
    storyHeader: job.storyHeader ?? null,
    partialsDisabled: true,
    earlyClassifierLatencyMs: metric(job.earlyClassifierLatencyMs),
    earlyClassifierCalls: metric(job.earlyClassifierCalls),
    drawingDigest: job.drawingDigest,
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
    expiresAt: refreshedStoryJobExpiry(job.pipelineStartedAt),
  };
  return pendingIncrementalProseResponse(
    retryJob,
    launched.providerStory.status,
    context,
    apiKey,
  );
}

async function startPageRepairPass(
  job,
  context,
  baseStory,
  repairPageNumbers,
  metricsValidation,
  metrics,
  apiKey,
  fetchImpl,
  providerTimeoutMs,
) {
  const stageStartedAt = Date.now();
  // partialsDisabled makes this a v3 pass, and a v3 pass requires the story's
  // continuity identity — computed here exactly as the full retry does.
  const continuityId = job.continuityId ?? await createStoryContinuityId({
    responseId: job.responseId,
    drawingDigest: job.drawingDigest,
  }, apiKey);
  const launched = await launchBackgroundPass({
    fetchImpl,
    apiKey,
    providerTimeoutMs,
    idempotencyKey: `storygen-page-repair-${job.responseId}`,
    previousResponseId: job.responseId,
    failureLabel: "page repair",
    requestBody: buildPageRepairProviderRequest(
      context,
      job.outline,
      baseStory,
      repairPageNumbers,
      metricsValidation,
      { background: true },
    ),
  });
  if (launched.kind === "error") return launched.response;

  const repairJob = {
    responseId: launched.providerStory.id,
    storyProvider: job.storyProvider ?? null,
    storyReasoningEffort: job.storyReasoningEffort ?? null,
    storyMode: context.storyMode,
    wardrobeVersion: job.wardrobeVersion,
    samOutfitId: job.samOutfitId,
    tonightIdea: context.tonightIdea, reviewBeforePictures: context.reviewBeforePictures, simplifyFrom: context.simplifyFrom, returnAdventure: context.returnAdventure,
    attempt: 1,
    stage: "prose",
    outline: job.outline,
    repairPageNumbers,
    repairBaseStory: baseStory,
    pipelineStartedAt: job.pipelineStartedAt,
    stageStartedAt,
    outlineLatencyMs: metric(job.outlineLatencyMs),
    proseLatencyMs: metrics.proseLatencyMs,
    outlineClassifierLatencyMs: metric(job.outlineClassifierLatencyMs),
    outlineClassifierCalls: metric(job.outlineClassifierCalls),
    classifierLatencyMs: metrics.classifierLatencyMs,
    retellLatencyMs: metrics.retellLatencyMs,
    outlineAttempts: Math.max(1, metric(job.outlineAttempts)),
    proseAttempts: Math.min(2, Math.max(1, metric(job.proseAttempts)) + 1),
    classifierCalls: metrics.classifierCalls,
    retellCalls: metrics.retellCalls,
    retellOutlineRetryUsed: job.retellOutlineRetryUsed === true,
    continuityId,
    streamEnabled: false,
    streamCursor: null,
    streamText: "",
    streamItemId: "",
    streamOutputIndex: null,
    streamContentIndex: null,
    storyTitle: job.storyTitle,
    frozenPages: [...job.frozenPages],
    storyHeader: job.storyHeader ?? null,
    partialsDisabled: true,
    earlyClassifierLatencyMs: metric(job.earlyClassifierLatencyMs),
    earlyClassifierCalls: metric(job.earlyClassifierCalls),
    drawingDigest: job.drawingDigest,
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
    expiresAt: refreshedStoryJobExpiry(job.pipelineStartedAt),
  };
  return pendingIncrementalProseResponse(
    repairJob,
    launched.providerStory.status,
    context,
    apiKey,
  );
}

async function finishStory(storyDraft, job, context, apiKey, metrics, retellTest) {
  const story = { ...applyLockedOutlineToStory(storyDraft, job.outline), ...(context.returnAdventure ? { returnAdventure: context.returnAdventure } : {}) };
  // Wardrobe is server-owned, including when an old provider returns extra fields.
  delete story.samOutfitId;
  Object.assign(story, samOutfit(job.samOutfitId)
    ? { samOutfitId: job.samOutfitId }
    : storyWardrobe(story, job.wardrobeVersion));
  const artToken = await createArtTokenFromDrawingDigest({
    story,
    drawingHint: context.drawingHint,
    drawingDigest: job.drawingDigest,
    scenario: context.scenarioId,
    badGuy: context.badGuyId,
    villainResolution: context.villainResolution,
    companionTrait: context.companionTrait,
    continuityId: job.continuityId,
    expiresAt: job.pipelineStartedAt + ART_TOKEN_LIFETIME_MS,
    customVillainSnapshot: context.customVillainSnapshot,
  }, apiKey);
  // Reading aloud stays available long after the art pass has protected its
  // budget and gone.
  const narrationToken = await createNarrationTokenFromDrawingDigest({
    story,
    drawingHint: context.drawingHint,
    drawingDigest: job.drawingDigest,
    scenario: context.scenarioId,
    badGuy: context.badGuyId,
    continuityId: job.continuityId,
    customVillainSnapshot: context.customVillainSnapshot,
  }, apiKey);
  const outlineAttempts = Math.max(1, metric(job.outlineAttempts));
  const proseAttempts = Math.max(1, metric(job.proseAttempts));
  return Response.json(
    {
      ...story,
      storyProvider: job.storyProvider ?? "legacy",
      outline: job.outline,
      // Absent when the retell judge produced no usable verdict. The field is
      // omitted rather than faked, so a report can tell "not judged" from
      // "judged coherent".
      ...(retellTest ? { retellTest } : {}),
      readingLevel: context.readingLevel,
      artToken: context.reviewBeforePictures ? "" : artToken,
      ...(context.reviewBeforePictures ? { reviewToken: await createStoryReviewToken(artToken, apiKey) } : { narrationToken }),
      generationDiagnostics: {
        outlineAttempts,
        proseAttempts,
        outlineClassifierCalls: metric(job.outlineClassifierCalls),
        earlyClassifierCalls: metric(job.earlyClassifierCalls),
        classifierCalls: metrics.classifierCalls,
        retellCalls: metrics.retellCalls,
        outlineMs: metric(job.outlineLatencyMs),
        proseMs: metrics.proseLatencyMs,
        outlineClassifierMs: metric(job.outlineClassifierLatencyMs),
        earlyClassifierMs: metric(job.earlyClassifierLatencyMs),
        classifierMs: metrics.classifierLatencyMs,
        retellMs: metrics.retellLatencyMs,
        retellOutlineRegenerated: job.retellOutlineRetryUsed === true,
        outlinePassedFirstTry: outlineAttempts === 1,
        prosePassedFirstTry: proseAttempts === 1,
        // Non-blocking semantic findings this story was delivered despite.
        // Empty on a clean pass. Safe validation codes only.
        advisoryCodes: Array.isArray(metrics.advisoryCodes) ? metrics.advisoryCodes : [],
        // Pages rewritten in place by the targeted repair, if any.
        repairedPages: Array.isArray(job.repairPageNumbers) ? job.repairPageNumbers : [],
        totalMs: Math.max(0, Date.now() - job.pipelineStartedAt),
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * Presents an already-launched prose response in the shape a fresh launch
 * returns. Its stream is not resumed here, so the pass continues through the
 * durable JSON path rather than opening a second event stream for it.
 */

function streamHasCompletePageCount(targetPageCount) {
  if (!Number.isInteger(targetPageCount) || targetPageCount < 1 || targetPageCount > 2) {
    return null;
  }
  return (state) => {
    const partial = extractPartialProse(state?.text);
    return partial.kind === "parsed" && partial.pages.length >= targetPageCount;
  };
}


async function resumeBackgroundProseStream({
  fetchImpl,
  apiKey,
  providerTimeoutMs,
  responseId,
  cursor,
  streamText,
  streamItemId,
  streamOutputIndex,
  streamContentIndex,
  truncated,
}) {
  // The relay accumulates the streamed prose server-side, so each poll simply
  // retrieves the pass and reads its text so far. In-flight retrievals carry
  // the accumulated output, letting early pages freeze exactly as they did
  // from provider event slices.
  try {
    return await withStoryProviderTimeout(async (signal) => {
      const providerResponse = await fetchImpl(`${STORY_RESPONSES_URL}/${encodeURIComponent(responseId)}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${apiKey}` },
        signal,
      });
      if (!providerResponse.ok) {
        const responseBody = await readProviderResponse(providerResponse, signal);
        if (!responseBody.ok) return { kind: "error", response: responseBody.response };
        return {
          kind: "error",
          response: providerResponse.status === 404
            ? expiredStoryResponse()
            : providerHttpErrorResponse(providerResponse, responseBody.value?.error),
        };
      }
      const responseBody = await readProviderResponse(providerResponse, signal);
      if (!responseBody.ok) return { kind: "error", response: responseBody.response };
      const providerStory = responseBody.value;
      const terminal = ["completed", "incomplete", "failed", "cancelled"]
        .includes(providerStory?.status);
      const partialText = extractProviderOutputText(providerStory);
      const text = partialText !== null && partialText.length >= (streamText?.length ?? 0)
        ? partialText
        : streamText;
      return {
        kind: "streamed",
        state: {
          responseId,
          // The cursor is the count of characters read so far. A poll that
          // carried no output leaves it untouched so the job token is stable.
          cursor: partialText === null ? cursor : (text?.length ?? cursor),
          text,
          itemId: streamItemId,
          outputIndex: streamOutputIndex,
          contentIndex: streamContentIndex,
          status: providerStory?.status ?? "in_progress",
          terminalResponse: terminal ? providerStory : null,
          truncated,
        },
      };
    }, providerTimeoutMs);
  } catch (error) {
    console.error("Story prose resume failed", error instanceof Error ? error.message : error);
    return { kind: "error", response: storyProviderFetchErrorResponse(error) };
  }
}

function extractProviderOutputText(providerStory) {
  for (const output of providerStory?.output ?? []) {
    if (output?.type !== "message") continue;
    for (const item of output.content ?? []) {
      if (item?.type === "output_text" && typeof item.text === "string") return item.text;
    }
  }
  return null;
}


async function launchBackgroundPass({
  fetchImpl,
  apiKey,
  providerTimeoutMs,
  idempotencyKey,
  previousResponseId,
  failureLabel,
  requestBody,
}) {
  let providerResponse;
  let responseBody;
  try {
    ({ providerResponse, responseBody } = await withStoryProviderTimeout(async (signal) => {
      const response = await fetchImpl(STORY_RESPONSES_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        signal,
        body: JSON.stringify(requestBody),
      });
      return {
        providerResponse: response,
        responseBody: await readProviderResponse(response, signal),
      };
    }, providerTimeoutMs));
  } catch (error) {
    console.error(`OpenAI story ${failureLabel} failed`, error instanceof Error ? error.message : error);
    return { kind: "error", response: storyProviderFetchErrorResponse(error) };
  }

  if (!responseBody.ok) return { kind: "error", response: responseBody.response };
  if (!providerResponse.ok) {
    return {
      kind: "error",
      response: providerHttpErrorResponse(providerResponse, responseBody.value?.error),
    };
  }

  const providerStory = responseBody.value;
  if (!isTrustedResponseId(providerStory?.id) || providerStory.id === previousResponseId) {
    return {
      kind: "error",
      response: Response.json(
        { error: `The story engine could not start its ${failureLabel}. Please try again.` },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      ),
    };
  }
  const terminalResponse = providerTerminalResponse(providerStory);
  if (terminalResponse) return { kind: "error", response: terminalResponse };
  return { kind: "started", providerStory };
}

async function classifyContractWithRetry({
  fetchImpl,
  apiKey,
  providerTimeoutMs,
  responseId,
  idempotencyPrefix,
  requestBody,
  inspectOutput,
}) {
  let elapsedMs = 0;
  let calls = 0;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const classifier = await runContractClassifier({
      fetchImpl,
      apiKey,
      providerTimeoutMs,
      idempotencyKey: `${idempotencyPrefix}-${responseId}-attempt-${attempt}`,
      requestBody,
    });
    elapsedMs += classifier.elapsedMs;
    calls += 1;

    if (classifier.kind === "error") {
      if (attempt === 1 && classifier.retryable) continue;
      return { kind: "error", response: classifier.response, elapsedMs, calls };
    }

    const contract = inspectOutput(classifier.responseBody);
    if (contract.kind === "valid" || contract.kind === "invalid") {
      return { kind: "contract", contract, elapsedMs, calls };
    }
    if (attempt === 2) return { kind: "unverified", elapsedMs, calls };
  }

  return { kind: "unverified", elapsedMs, calls };
}

async function runContractClassifier({
  fetchImpl,
  apiKey,
  providerTimeoutMs,
  idempotencyKey,
  requestBody,
}) {
  const startedAt = Date.now();
  let providerResponse;
  let responseBody;
  try {
    ({ providerResponse, responseBody } = await withStoryProviderTimeout(async (signal) => {
      const response = await fetchImpl(STORY_RESPONSES_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        signal,
        body: JSON.stringify(requestBody),
      });
      return {
        providerResponse: response,
        responseBody: await readProviderResponse(response, signal),
      };
    }, providerTimeoutMs));
  } catch (error) {
    console.error("OpenAI story contract check failed", error instanceof Error ? error.message : error);
    return {
      kind: "error",
      response: storyProviderFetchErrorResponse(error),
      elapsedMs: Date.now() - startedAt,
      retryable: true,
    };
  }

  if (!responseBody.ok) {
    return {
      kind: "error",
      response: responseBody.response,
      elapsedMs: Date.now() - startedAt,
      retryable: true,
    };
  }
  if (!providerResponse.ok) {
    return {
      kind: "error",
      response: providerHttpErrorResponse(providerResponse, responseBody.value?.error),
      elapsedMs: Date.now() - startedAt,
      retryable: providerResponse.status === 408
        || providerResponse.status === 429
        || providerResponse.status >= 500,
    };
  }
  return {
    kind: "output",
    responseBody: responseBody.value,
    elapsedMs: Date.now() - startedAt,
  };
}

function storyRefusalResponse() {
  return Response.json(
    { error: "That picture could not be turned into a children’s story. Please try another one." },
    { status: 422, headers: { "Cache-Control": "no-store" } },
  );
}

function contractCheckerUnavailableResponse() {
  return Response.json(
    { error: "The story checker could not verify this adventure. Please try again.", retryable: true },
    { status: 502, headers: { "Cache-Control": "no-store", "Retry-After": "2" } },
  );
}

function incompleteValidation(code, message) {
  return { ok: false, totalWords: 0, errors: [{ code, message }] };
}

function mergeValidations(...validations) {
  const errors = validations.flatMap((validation) => validation?.errors ?? []);
  const totalWords = validations.reduce(
    (total, validation) => Math.max(total, validation?.totalWords ?? 0),
    0,
  );
  return { ok: errors.length === 0, totalWords, errors };
}

function metric(value) {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

/**
 * Writes one bounded diagnostic row describing how a stage ended. The ledger is
 * optional: without a database binding this is a no-op, and a ledger failure
 * never affects the story a child is waiting for.
 */
async function recordStageOutcome(options, job, context, entry) {
  if (!options?.ledgerDatabase) return;
  await recordGenerationOutcome({
    database: options.ledgerDatabase,
    entry: {
      ...entry,
      scenario: context?.scenarioId,
      // An empty villain id records "no villain was selected".
      badGuy: context?.badGuyId ?? "",
      totalMs: Number.isFinite(job?.pipelineStartedAt)
        ? Math.max(0, Date.now() - job.pipelineStartedAt)
        : 0,
    },
  });
}

function stageElapsedMs(job) {
  return Number.isFinite(job.stageStartedAt)
    ? Math.max(0, Date.now() - job.stageStartedAt)
    : 0;
}

function generationProgress(job) {
  return {
    stage: job.stage,
    totalElapsedMs: Number.isFinite(job.pipelineStartedAt)
      ? Math.max(0, Date.now() - job.pipelineStartedAt)
      : 0,
    stageElapsedMs: stageElapsedMs(job),
    outlineMs: metric(job.outlineLatencyMs),
    proseMs: metric(job.proseLatencyMs),
    outlineClassifierMs: metric(job.outlineClassifierLatencyMs),
    earlyClassifierMs: metric(job.earlyClassifierLatencyMs),
    classifierMs: metric(job.classifierLatencyMs),
    retellMs: metric(job.retellLatencyMs),
    outlineAttempts: metric(job.outlineAttempts),
    proseAttempts: metric(job.proseAttempts),
    outlineClassifierCalls: metric(job.outlineClassifierCalls),
    earlyClassifierCalls: metric(job.earlyClassifierCalls),
    classifierCalls: metric(job.classifierCalls),
    retellCalls: metric(job.retellCalls),
  };
}

export async function cancelStoryStatusResponse(request, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const parsedJob = await parseStoryJobRequest(request, options.apiKey);
    if (!parsedJob.ok) return parsedJob.response;
    const { job } = parsedJob;

    let providerResponse;
    let responseBody = {};
    try {
      ({ providerResponse, responseBody } = await withStoryProviderTimeout(async (signal) => {
        const response = await fetchImpl(
          `${STORY_RESPONSES_URL}/${encodeURIComponent(job.responseId)}/cancel`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${options.apiKey}` },
            signal,
          },
        );
        let value = {};
        try {
          value = await response.json();
        } catch (error) {
          if (signal.aborted) throw error;
        }
        return { providerResponse: response, responseBody: value };
      }, options.providerTimeoutMs));
    } catch (error) {
      console.error("OpenAI story cancellation failed", error instanceof Error ? error.message : error);
      return storyProviderFetchErrorResponse(error);
    }

    if (providerResponse.status === 404 || providerResponse.status === 409) {
      return Response.json(
        { status: "finished" },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (!providerResponse.ok) {
      return providerHttpErrorResponse(providerResponse, responseBody?.error);
    }

    return Response.json(
      { status: typeof responseBody?.status === "string" ? responseBody.status : "cancelled" },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Story cancellation failed", error instanceof Error ? error.message : error);
    return unexpectedStatusErrorResponse(
      "Something interrupted story cancellation. StoryGen can safely try again.",
    );
  }
}

function unexpectedStatusErrorResponse(error) {
  return Response.json(
    { error, retryable: true },
    {
      status: 503,
      headers: { "Cache-Control": "no-store", "Retry-After": "2" },
    },
  );
}

async function parseStoryJobRequest(request, apiKey) {
  if (!apiKey) {
    return {
      ok: false,
      response: Response.json(
        { error: "Live story generation still needs its private OpenAI connection." },
        { status: 503 },
      ),
    };
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return {
      ok: false,
      response: Response.json({ error: "Please send a valid story job pass." }, { status: 400 }),
    };
  }

  const jobToken = body?.jobToken;
  const job = await readStoryJobToken(jobToken, apiKey);
  if (!job) {
    return { ok: false, response: expiredStoryResponse() };
  }
  let drawingReference = null;
  if (body?.drawingDataUrl !== undefined && !(job.storyMode === "sam-adventure" && body.drawingDataUrl === "")) {
    if (!isSupportedDrawingReference(body.drawingDataUrl)
      || !(await drawingMatchesToken(body.drawingDataUrl, job.drawingDigest))) {
      return {
        ok: false,
        response: Response.json(
          { error: "This saved story no longer matches its drawing. Please reopen the saved request." },
          { status: 400, headers: { "Cache-Control": "no-store" } },
        ),
      };
    }
    drawingReference = body.drawingDataUrl;
  }
  const baseContext = storyContextFromJob(job);
  const context = baseContext && drawingReference
    ? { ...baseContext, planningImageDataUrl: drawingReference }
    : baseContext;
  if (!context) {
    return {
      ok: false,
      response: Response.json(
        { error: "This story pass no longer matches StoryGen. Please start a new story." },
        { status: 410, headers: { "Cache-Control": "no-store" } },
      ),
    };
  }
  return { ok: true, job, jobToken, context };
}

function isSupportedDrawingReference(value) {
  return typeof value === "string"
    && value.length <= 6_500_000
    && /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=\s]+$/iu.test(value);
}

function expiredStoryResponse() {
  return Response.json(
    { error: "This story-making pass expired. Please start a new story." },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}
