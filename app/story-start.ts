import type { PendingStoryJob, StoryMode } from "./story-storage";

/** Old saved requests must replay with the same body and provider ownership. */
export function storyInputFields(job: Pick<PendingStoryJob, "storyMode" | "planningDrawingDataUrl" | "artDrawingDataUrl" | "drawingHint">) {
  if (job.storyMode === "sam-adventure") return { storyMode: "sam-adventure" as const };
  return {
    ...(job.storyMode ? { storyMode: job.storyMode } : {}),
    imageDataUrl: job.planningDrawingDataUrl,
    artReferenceDataUrl: job.artDrawingDataUrl,
    drawingHint: job.drawingHint,
  };
}

export function localPreparationNeedsRestart(job: Pick<PendingStoryJob, "localPreparation"> | null, now = Date.now()) {
  const preparation = job?.localPreparation;
  return Boolean(preparation && (
    preparation.status === "cancelled"
    || (["failed", "needs-attention"].includes(preparation.status ?? "") && preparation.canResume !== true && preparation.canRetryArtwork !== true)
    || (preparation.expiresAt && preparation.expiresAt <= now)
  ));
}

/** Each explicit recovery action may send one resume POST. A lost response is
 * followed by status reads; consent is never saved or inferred from eligibility. */
export function preparationStatusRequests(intent: { resumeMedia?: boolean; retryRevision?: number } = {}) {
  let unusedIntent = intent;
  return (preparation: NonNullable<PendingStoryJob["localPreparation"]>) => {
    const consent = unusedIntent;
    unusedIntent = {};
    const identity = { jobId: preparation.jobId, capability: preparation.capability };
    if (Number.isSafeInteger(consent.retryRevision) && consent.retryRevision! >= 0) {
      return { ...identity, action: "resume", retryMissingImages: true, retryRevision: consent.retryRevision };
    }
    return { ...identity, action: consent.resumeMedia && preparation.canResume ? "resume" : "status" };
  };
}

export function hasValidStoryCreation(story: {
  storyMode?: StoryMode; creationType?: string; creationName?: string;
  drawingSummary?: string; physicalFeatures?: string[];
}) {
  if (story.storyMode === "sam-adventure") {
    return story.creationType === "NONE" && story.creationName === ""
      && story.drawingSummary === "" && Array.isArray(story.physicalFeatures)
      && story.physicalFeatures.length === 0;
  }
  return (story.storyMode === undefined || story.storyMode === "creation")
    && ["VEHICLE", "CHARACTER", "STRUCTURE", "OTHER"].includes(story.creationType ?? "")
    && Array.isArray(story.physicalFeatures)
    && story.physicalFeatures.length >= 3 && story.physicalFeatures.length <= 5
    && story.physicalFeatures.every((feature) => typeof feature === "string" && feature.trim().length >= 3);
}

/** Restart from the saved choices, never from another book opened meanwhile. */
export function freshStoryRequest(job: PendingStoryJob, requestId: string, now = Date.now()): PendingStoryJob {
  return {
    version: 1, storyProvider: "astra", storyReasoningEffort: "low", storyMode: job.storyMode ?? "creation",
    ...(job.returnAdventure ? { returnAdventure: job.returnAdventure } : {}),
    ...(job.tonightIdea !== undefined ? { tonightIdea: job.tonightIdea } : {}),
    ...(job.reviewBeforePictures !== undefined ? { reviewBeforePictures: job.reviewBeforePictures } : {}),
    requestId, requestFingerprint: job.requestFingerprint, startedAt: now, updatedAt: now,
    planningDrawingDataUrl: job.planningDrawingDataUrl, artDrawingDataUrl: job.artDrawingDataUrl,
    drawingHint: job.drawingHint, scenario: job.scenario, badGuy: job.badGuy,
    villainResolution: job.villainResolution, companionTrait: job.companionTrait,
    interests: [...job.interests], readingLevel: job.readingLevel, intensity: job.intensity,
    recentAdventures: job.recentAdventures, continuationMode: job.continuationMode,
    supportingCharacter: job.supportingCharacter, creationId: job.creationId,
  };
}


/** Omit absent fields when replaying a request created before these choices. */
export function storyDirectionFields(job: Pick<PendingStoryJob, "tonightIdea" | "reviewBeforePictures" | "returnAdventure">) {
  return {
    ...(job.returnAdventure ? { returnAdventure: job.returnAdventure } : {}),
    ...(job.tonightIdea !== undefined ? { tonightIdea: job.tonightIdea } : {}),
    ...(job.reviewBeforePictures !== undefined ? { reviewBeforePictures: job.reviewBeforePictures } : {}),
  };
}
