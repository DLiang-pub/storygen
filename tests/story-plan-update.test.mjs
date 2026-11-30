import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyStoryPlanUpdate,
  isMonotonicStoryPlanCheckpoint,
} from "../app/story-plan-update.js";

test("keeps the live story job while retrying transient status responses", () => {
  const liveJob = { status: "in_progress", jobToken: "signed-live-job" };
  const transientError = { error: "Please check again." };

  for (const status of [408, 425, 429, 500, 503, 504]) {
    const update = classifyStoryPlanUpdate(liveJob, status, transientError);
    assert.equal(update.kind, "retry");
    assert.equal(update.result, liveJob);
  }
});

test("accepts completed updates and surfaces terminal story errors", () => {
  const liveJob = { status: "queued", jobToken: "signed-live-job" };
  const completedStory = { title: "Sam's Adventure", pages: Array(9).fill({}) };
  const terminalError = { error: "The story came back incomplete." };

  assert.deepEqual(
    classifyStoryPlanUpdate(liveJob, 200, completedStory),
    { kind: "accepted", result: completedStory },
  );
  // 502 is transient here: a mid-stream provider failure's status code lies,
  // and the server's bounded relaunch plus the client's bounded retry are the
  // story's last chance. Genuinely terminal statuses (404, 410) stay terminal.
  assert.deepEqual(
    classifyStoryPlanUpdate(liveJob, 502, terminalError),
    { kind: "retry", result: liveJob },
  );
  assert.deepEqual(
    classifyStoryPlanUpdate(liveJob, 410, terminalError),
    { kind: "terminal", result: terminalError },
  );
  assert.deepEqual(
    classifyStoryPlanUpdate(liveJob, 409, { ...terminalError, retryable: true }),
    { kind: "retry", result: liveJob },
  );
});

test("partial-story checkpoints can advance but never roll back paid work", () => {
  assert.equal(isMonotonicStoryPlanCheckpoint(undefined, undefined, 0, 4), true);
  assert.equal(isMonotonicStoryPlanCheckpoint(0, 4, 1, 5), true);
  assert.equal(isMonotonicStoryPlanCheckpoint(1, 5, 1, 5), true);
  assert.equal(isMonotonicStoryPlanCheckpoint(1, 5, 1, 9), true);
  assert.equal(isMonotonicStoryPlanCheckpoint(1, 9, 1, 8), false);
  assert.equal(isMonotonicStoryPlanCheckpoint(2, 12, 1, 99), false);
});
