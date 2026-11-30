import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const pageUrl = new URL("../app/page.tsx", import.meta.url);

test("the phone client accepts monotonic streamed pages and opens them immediately", async () => {
  const page = await readFile(pageUrl, "utf8");

  assert.match(page, /type StoryPlanJobResponse = \{[\s\S]*?streamCursor\?: number;[\s\S]*?partialRevision\?: 0 \| 1 \| 2;[\s\S]*?partialStory\?: PartialGeneratedStoryResponse;[\s\S]*?provisionalArtToken\?: string;/);
  assert.match(page, /function hasValidPartialStoryCheckpoint\(/);
  assert.match(page, /isMonotonicStoryPlanCheckpoint\(/);
  assert.match(page, /A delayed response must never roll the device back/);
  assert.match(page, /if \(updatedPendingJob\.partialStory\) openPendingPartialStory\(updatedPendingJob\)/);
  assert.match(page, /if \(pending\.partialStory\) openPendingPartialStoryRef\.current\(pending\)/);
});

test("early paintings are checkpointed separately and reused by the final book", async () => {
  const page = await readFile(pageUrl, "utf8");

  assert.match(page, /savePendingStoryPageArtwork\(\s*storySourceRequestIdRef\.current,\s*index \+ 1,\s*result\.imageDataUrl/);
  assert.match(page, /const nextStoryId = currentPendingJob\.localPreparation\?\.storyId \?\? latestPendingJob\.partialStoryId \?\? createStoryId\(\)/);
  assert.match(page, /const liveEarlyPages = activeStoryIdRef\.current === latestPendingJob\.partialStoryId/);
  assert.match(page, /const nextAnchorToken = result\.pageOneAnchorToken \|\| latestPendingJob\.partialPageOneAnchorToken[\s\S]*?\|\| pageOneAnchorTokenRef\.current/);
  assert.match(page, /scene: storyPage\.scene/);
  assert.match(page, /narrationDirection: storyPage\.narrationDirection/);
  assert.match(page, /artToken: artTokenRef\.current/);
  assert.match(page, /expiresAt: artExpiresAtRef\.current/);
});

test("an incomplete streamed book cannot masquerade as a finished or shelf-ready story", async () => {
  const page = await readFile(pageUrl, "utf8");

  assert.match(page, /const storyIsFinished = isLast && !storyStillWriting/);
  assert.match(page, /storyStillWriting && isLast \? <section className="story-writing-note"/);
  assert.match(page, /storyUsesDrawing && !storyStillWriting \? <button className=\{`shelf-save-button/);
  assert.match(page, /if \(storyStillWriting \|\| !storyUsesDrawing/);
  assert.match(page, /if \(storyStillWriting \|\| !storyUsesDrawing \|\| !activeStoryId \|\| activeStoryLocation === "sample"\) return/);
});

test("a readable stale checkpoint remains accessible with explicit restart and discard exits", async () => {
  const page = await readFile(pageUrl, "utf8");

  assert.match(page, /pendingNeedsRestart[\s\S]*?getPendingStoryResumeDisposition\(pendingStoryJob, true\) === "manual"/);
  assert.match(page, /pendingNeedsRestart \? "Start again" : pendingStoryJob\.localPreparation \? "Check tonight’s preparation" : "Continue making tonight’s story"/);
  assert.match(page, /localPreparationNeedsRestart\(pendingStoryJobRef\.current\)/);
  assert.match(page, /kind: "restart-pending"/);
  assert.match(page, /Start a new story using your saved choices\. This counts as a new story start/);
  assert.match(page, /pendingNeedsRestart \? "Start again" : "Check story"/);
  assert.match(page, /kind: "discard-pending"/);
  assert.match(page, />Discard unfinished story<\/button>/);
  assert.match(page, /saved opening is still readable, but its online writing pass has ended/);
  assert.match(page, /partialArtPassActive[\s\S]*?unfinished picture’s art pass has ended/);
});

test("continuing a saved story computes its readable state inside the guarded planning run", async () => {
  const page = await readFile(pageUrl, "utf8");
  const createStory = page.slice(
    page.indexOf("const createStory = async"),
    page.indexOf("const cancelStoryPlanning"),
  );

  assert.match(createStory, /const resumedReadablePages = Boolean\(\s*resumeJob\?\.partialStory && openPendingPartialStory\(resumeJob\),?\s*\)/);
  assert.match(createStory, /try \{\s*setGenerationError\(""\);[\s\S]*?if \(!resumedReadablePages\) setView\("making"\)/);
  assert.ok(
    createStory.indexOf("const resumedReadablePages") < createStory.indexOf("creatingStory.current = true"),
    "the resume checkpoint must be inspected before the in-progress lock is set",
  );
});
