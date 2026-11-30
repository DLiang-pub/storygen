const retryableStoryStatuses = new Set([408, 425, 429, 500, 502, 503, 504]);

export function classifyStoryPlanUpdate(previousResult, status, nextResult) {
  if (status >= 200 && status < 300) return { kind: "accepted", result: nextResult };
  if (retryableStoryStatuses.has(status)) return { kind: "retry", result: previousResult };
  if (nextResult?.retryable === true) return { kind: "retry", result: previousResult };
  return { kind: "terminal", result: nextResult };
}

export function isMonotonicStoryPlanCheckpoint(
  previousRevision,
  previousCursor,
  nextRevision,
  nextCursor,
) {
  const normalizedPreviousRevision = Number.isInteger(previousRevision) ? previousRevision : 0;
  const normalizedPreviousCursor = Number.isInteger(previousCursor) ? previousCursor : -1;
  const normalizedNextRevision = Number.isInteger(nextRevision) ? nextRevision : 0;
  const normalizedNextCursor = Number.isInteger(nextCursor) ? nextCursor : -1;
  return normalizedNextRevision > normalizedPreviousRevision
    || (normalizedNextRevision === normalizedPreviousRevision
      && normalizedNextCursor >= normalizedPreviousCursor);
}
