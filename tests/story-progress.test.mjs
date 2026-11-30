import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  createBackgroundStoryResponse,
  pendingStoryResponse,
} from "../app/api/generate-story/background-story-generator.js";

const apiKey = "test-api-key";

test("pending status exposes only safe, bounded generation timing fields", async () => {
  const response = pendingStoryResponse("queued", "signed-job-pass", {
    stage: "prose",
    totalElapsedMs: 1200.4,
    stageElapsedMs: 450.7,
    outlineMs: 500,
    proseMs: -1,
    outlineClassifierMs: 200,
    classifierMs: Number.NaN,
    outlineAttempts: 1,
    proseAttempts: 1,
    outlineClassifierCalls: 1,
    classifierCalls: 99,
    responseId: "resp_private",
    prompt: "private prompt",
    storyText: "private story",
  });
  const body = await response.json();

  assert.equal(response.status, 202);
  assert.equal(body.status, "queued");
  assert.equal(body.jobToken, "signed-job-pass");
  assert.deepEqual(body.generationProgress, {
    stage: "prose",
    totalElapsedMs: 1200,
    stageElapsedMs: 451,
    outlineMs: 500,
    proseMs: 0,
    outlineClassifierMs: 200,
    earlyClassifierMs: 0,
    classifierMs: 0,
    retellMs: 0,
    outlineAttempts: 1,
    proseAttempts: 1,
    outlineClassifierCalls: 1,
    earlyClassifierCalls: 0,
    classifierCalls: 8,
    retellCalls: 0,
  });
  assert.equal(JSON.stringify(body).includes("resp_private"), false);
  assert.equal(JSON.stringify(body).includes("private story"), false);
});

test("a new background story immediately reports its outline progress", async () => {
  const request = new Request("https://storygen.test/api/generate-story", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      imageDataUrl: "data:image/jpeg;base64,AAAA",
      artReferenceDataUrl: "data:image/webp;base64,BBBB",
      drawingHint: "Loop Car",
      scenario: "doodle-island",
      badGuy: null,
      interests: [],
      readingLevel: "age-6",
      requestId: "start_1234567890_abcdefghi",
    }),
  });
  const response = await createBackgroundStoryResponse(request, {
    apiKey,
    claimGeneration: async () => ({ ok: true }),
    fetchImpl: async () => Response.json({
      id: "resp_progress_outline",
      status: "queued",
    }),
  });
  const body = await response.json();

  assert.equal(response.status, 202);
  // Single-pass era: the launch IS the story stage.
  assert.equal(body.generationProgress.stage, "prose");
  assert.equal(body.generationProgress.outlineAttempts, 0);
  assert.equal(body.generationProgress.proseAttempts, 1);
  assert.equal(Number.isFinite(body.generationProgress.totalElapsedMs), true);
});

test("all durable status paths attach the safe progress snapshot", async () => {
  const source = await readFile(
    new URL("../app/api/generate-story-status/story-status.js", import.meta.url),
    "utf8",
  );

  assert.match(
    source,
    /case "in_progress":[\s\S]*?pendingStoryResponse\([\s\S]*?providerStory\.status,[\s\S]*?jobToken,[\s\S]*?generationProgress\(job\),/,
  );
  // A prose pass keeps its opaque identity on the durable JSON path, so a
  // device can still tell one pass from another after a stream falls back.
  assert.match(
    source,
    /case "in_progress":[\s\S]*?job\.stage === "prose"[\s\S]*?createProsePassId/,
  );
  const incrementalStart = source.indexOf("async function pendingIncrementalProseResponse");
  const nextFunction = source.indexOf("\nasync function ", incrementalStart + 10);
  const incrementalSource = source.slice(
    incrementalStart,
    nextFunction < 0 ? source.length : nextFunction,
  );
  assert.match(incrementalSource, /pendingStoryResponse\(/);
  assert.match(incrementalSource, /generationProgress\(job\)/);
});
