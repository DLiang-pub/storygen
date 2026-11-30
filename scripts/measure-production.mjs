#!/usr/bin/env node

import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const STORY_TIMEOUT_MS = 25 * 60 * 1000;
const STORY_START_REQUEST_TIMEOUT_MS = 25_000;
const STATUS_REQUEST_TIMEOUT_MS = 75_000;
const IMAGE_REQUEST_TIMEOUT_MS = 150_000;
const DEFAULT_IMAGE_CONCURRENCY = 4;
const supportedImageTypes = new Map([
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".png", "image/png"],
  [".webp", "image/webp"],
]);

export function parseArguments(argv) {
  const options = {
    baseUrl: process.env.STORYGEN_BASE_URL ?? "",
    imagePath: "",
    label: "",
    scenario: "block-world",
    badGuy: "echo-mole",
    intensity: "MILD",
    readingLevel: "age-6",
    interests: [],
    storyOnly: false,
    confirmPaid: false,
    help: false,
    imageConcurrency: DEFAULT_IMAGE_CONCURRENCY,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const value = () => {
      const next = argv[index + 1];
      if (!next || next.startsWith("--")) throw new Error(`${argument} needs a value.`);
      index += 1;
      return next;
    };
    if (argument === "--base-url") options.baseUrl = value();
    else if (argument === "--image") options.imagePath = value();
    else if (argument === "--label") options.label = value();
    else if (argument === "--scenario") options.scenario = value();
    else if (argument === "--villain") {
      const villain = value();
      options.badGuy = villain === "none" ? null : villain;
    } else if (argument === "--reading-level") {
      options.readingLevel = value();
      options.intensity = options.readingLevel === "age-7-9" ? "ADVENTURE" : "MILD";
    }
    else if (argument === "--intensity") {
      options.intensity = value().toUpperCase();
      options.readingLevel = options.intensity === "MILD" ? "age-6" : "age-7-9";
    }
    else if (argument === "--interest") options.interests.push(value());
    else if (argument === "--image-concurrency") options.imageConcurrency = Number(value());
    else if (argument === "--story-only") options.storyOnly = true;
    else if (argument === "--confirm-paid") options.confirmPaid = true;
    else if (argument === "--help" || argument === "-h") options.help = true;
    else throw new Error(`Unknown option: ${argument}`);
  }

  return options;
}

export function summarizeDurations(values) {
  const sorted = values
    .filter((value) => Number.isFinite(value) && value >= 0)
    .sort((left, right) => left - right);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
  return {
    minMs: Math.round(sorted[0]),
    medianMs: Math.round(median),
    maxMs: Math.round(sorted.at(-1)),
  };
}

export function summarizeBytes(values) {
  const summary = summarizeDurations(values);
  return summary
    ? {
        min: summary.minMs,
        median: summary.medianMs,
        max: summary.maxMs,
      }
    : null;
}

export function safeDiagnostics(value) {
  if (!value || typeof value !== "object") return null;
  const allowedNumbers = [
    "outlineAttempts",
    "proseAttempts",
    "outlineClassifierCalls",
    "earlyClassifierCalls",
    "classifierCalls",
    "outlineMs",
    "proseMs",
    "outlineClassifierMs",
    "earlyClassifierMs",
    "classifierMs",
    "totalMs",
  ];
  const diagnostics = {};
  for (const field of allowedNumbers) {
    if (Number.isFinite(value[field]) && value[field] >= 0) diagnostics[field] = Math.round(value[field]);
  }
  if (typeof value.outlinePassedFirstTry === "boolean") {
    diagnostics.outlinePassedFirstTry = value.outlinePassedFirstTry;
  }
  if (typeof value.prosePassedFirstTry === "boolean") {
    diagnostics.prosePassedFirstTry = value.prosePassedFirstTry;
  }
  return diagnostics;
}

function usage() {
  return `Measure StoryGen against a deployed production endpoint.

This performs real paid story and image generation. It never reads an OpenAI
key and never prints job tokens, story text, prompts, or image payloads.

Usage:
  npm run measure:production -- \\
    --base-url https://your-storygen.example \\
    --image /absolute/path/to/drawing.jpg \\
    --label "the child’s label for the creation" \\
    --scenario block-world \\
    --villain echo-mole \\
    --confirm-paid

Options:
  --interest cars              Repeat at most twice.
  --intensity mild             Or adventure or thrilling; this is the preferred
                               single control for reading level, stakes and art.
  --reading-level age-6        Legacy compatibility only; prefer --intensity.
  --story-only                 Skip all nine paid image calls.
  --image-concurrency 4        Concurrent requests after page 1 (1–4).
  --villain none               Generate without a villain.
  STORYGEN_BASE_URL            May replace --base-url.

The production URL must use HTTPS so the child’s drawing is encrypted in
transit. The request deadlines match the real StoryGen browser client.
`;
}

async function run() {
  const options = parseArguments(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return;
  }
  validateOptions(options);

  const baseUrl = new URL(options.baseUrl);
  const origin = baseUrl.origin;
  const imagePath = resolve(options.imagePath);
  const mimeType = supportedImageTypes.get(extname(imagePath).toLowerCase());
  if (!mimeType) throw new Error("Use a JPEG, PNG, or WebP drawing for this measurement.");
  const imageBytes = await readFile(imagePath);
  if (imageBytes.byteLength < 100 || imageBytes.byteLength > 3_400_000) {
    throw new Error("The measurement drawing must be between 100 bytes and 3.4 MB.");
  }
  const drawingDataUrl = `data:${mimeType};base64,${imageBytes.toString("base64")}`;
  const storyStartedAt = performance.now();
  const payloadSizes = {
    storyStartRequestBytes: 0,
    storyStartResponseBytes: 0,
    statusRequestBytes: [],
    statusResponseBytes: [],
    pageRequestBytes: [],
    pageResponseBytes: [],
  };
  const stageTransitions = [];
  const partialTransitions = [];
  const earlyArt = {
    firstPageTextReadableMs: null,
    pageOneReadyMs: null,
    pageTwoReadyMs: null,
    pageOnePromise: null,
    pageTwoPromise: null,
    measurements: [],
  };
  let lastProgressKey = "";
  let lastPartialRevision = 0;

  const startPayload = {
    imageDataUrl: drawingDataUrl,
    artReferenceDataUrl: drawingDataUrl,
    drawingHint: options.label,
    scenario: options.scenario,
    badGuy: options.badGuy,
    interests: options.interests,
    readingLevel: options.readingLevel,
    intensity: options.intensity,
    requestId: `start_${Date.now()}_${randomBytes(7).toString("base64url").slice(0, 9)}`,
  };
  const started = await postJson(
    new URL("/api/generate-story", origin),
    startPayload,
    origin,
    STORY_START_REQUEST_TIMEOUT_MS,
  );
  payloadSizes.storyStartRequestBytes = started.requestBytes;
  payloadSizes.storyStartResponseBytes = started.responseBytes;
  let storyResult = started.body;
  let storyHttpStatus = started.response.status;
  let jobToken = typeof storyResult?.jobToken === "string" ? storyResult.jobToken : "";
  captureProgress(storyResult?.generationProgress);
  capturePartial(storyResult);

  while (storyHttpStatus === 202
    || storyResult?.status === "queued"
    || storyResult?.status === "in_progress") {
    if (!jobToken) throw new Error("StoryGen returned a pending result without a recovery pass.");
    if (performance.now() - storyStartedAt > STORY_TIMEOUT_MS) {
      throw new Error("Story measurement exceeded the 25-minute pipeline window.");
    }
    const delay = clampDelay(storyResult?.retryAfterMs);
    await sleep(delay);
    const statusResult = await postJson(
      new URL("/api/generate-story-status", origin),
      { jobToken },
      origin,
      STATUS_REQUEST_TIMEOUT_MS,
    );
    payloadSizes.statusRequestBytes.push(statusResult.requestBytes);
    payloadSizes.statusResponseBytes.push(statusResult.responseBytes);
    storyResult = statusResult.body;
    storyHttpStatus = statusResult.response.status;
    if (typeof storyResult?.jobToken === "string") jobToken = storyResult.jobToken;
    captureProgress(storyResult?.generationProgress);
    capturePartial(storyResult);
    if (statusResult.response.status !== 202) break;
  }

  const fullStoryReadyMs = Math.round(performance.now() - storyStartedAt);
  if (!storyResult || !Array.isArray(storyResult.pages) || storyResult.pages.length !== 9
    || typeof storyResult.artToken !== "string") {
    throw new Error("StoryGen finished without a complete nine-page art plan.");
  }

  const report = {
    measuredAt: new Date().toISOString(),
    endpoint: "redacted production HTTPS origin",
    configuration: {
      scenario: options.scenario,
      villain: options.badGuy,
      readingLevel: options.readingLevel,
      intensity: options.intensity,
      interests: options.interests,
      imageConcurrency: options.imageConcurrency,
      storyOnly: options.storyOnly,
    },
    story: {
      firstPageTextReadableMs: earlyArt.firstPageTextReadableMs ?? fullStoryReadyMs,
      fullStoryReadyMs,
      stageTransitions,
      partialTransitions,
      diagnostics: safeDiagnostics(storyResult.generationDiagnostics),
    },
    images: options.storyOnly ? { skipped: true } : null,
    uncompressedJsonBodyBytes: {
      storyStart: {
        request: payloadSizes.storyStartRequestBytes,
        response: payloadSizes.storyStartResponseBytes,
      },
      status: {
        requests: summarizeBytes(payloadSizes.statusRequestBytes),
        responses: summarizeBytes(payloadSizes.statusResponseBytes),
      },
    },
  };

  if (!options.storyOnly) {
    const pageResults = [...earlyArt.measurements];
    const pageOne = earlyArt.pageOnePromise
      ? await earlyArt.pageOnePromise
      : await recordPaint(paintPage({
          pageNumber: 1,
          origin,
          drawingDataUrl,
          artToken: storyResult.artToken,
          phase: "final",
        }));
    if (!pageResults.some((measurement) => measurement.pageNumber === 1)) {
      pageResults.push(pageOne.measurement);
    }
    const pageOneReadyMs = earlyArt.pageOneReadyMs
      ?? Math.round(performance.now() - storyStartedAt);
    if (earlyArt.pageTwoPromise) {
      const pageTwo = await earlyArt.pageTwoPromise;
      if (!pageResults.some((measurement) => measurement.pageNumber === 2)) {
        pageResults.push(pageTwo.measurement);
      }
    }

    const paintedPages = new Set(pageResults.map((measurement) => measurement.pageNumber));
    const remainingPages = Array.from({ length: 8 }, (_, index) => index + 2)
      .filter((pageNumber) => !paintedPages.has(pageNumber));
    const laterPagesController = new AbortController();
    const laterResults = await mapWithConcurrencySettled(
      remainingPages,
      options.imageConcurrency,
      (pageNumber) => paintPage({
        pageNumber,
        origin,
        drawingDataUrl,
        artToken: storyResult.artToken,
        pageOneAnchorDataUrl: pageOne.imageDataUrl,
        pageOneAnchorToken: pageOne.pageOneAnchorToken,
        phase: "final",
        signal: laterPagesController.signal,
      }),
      laterPagesController,
    );
    const failedPages = [];
    const notStartedPages = [];
    for (let index = 0; index < laterResults.length; index += 1) {
      const settled = laterResults[index];
      if (!settled) {
        notStartedPages.push(remainingPages[index]);
        continue;
      }
      if (!settled?.ok) {
        if (settled?.pageNumber) failedPages.push(settled.pageNumber);
        continue;
      }
      const result = settled.value;
      pageResults.push(result.measurement);
      payloadSizes.pageRequestBytes.push(result.requestBytes);
      payloadSizes.pageResponseBytes.push(result.responseBytes);
    }
    pageResults.sort((left, right) => left.pageNumber - right.pageNumber);
    const imagesCompleted = failedPages.length === 0
      && notStartedPages.length === 0
      && pageResults.length === 9;
    const imageRunFinishedMs = Math.round(performance.now() - storyStartedAt);
    report.images = {
      pageOneReadyMs,
      pageTwoReadyMs: earlyArt.pageTwoReadyMs,
      allNineReadyMs: imagesCompleted ? imageRunFinishedMs : null,
      runFinishedMs: imageRunFinishedMs,
      latency: summarizeDurations(pageResults.map((result) => result.latencyMs)),
      pages: pageResults,
      failedPages,
      notStartedPages,
      completed: imagesCompleted,
    };
    report.uncompressedJsonBodyBytes.pageImages = {
      requests: summarizeBytes(payloadSizes.pageRequestBytes),
      responses: summarizeBytes(payloadSizes.pageResponseBytes),
    };
  }

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);

  function captureProgress(progress) {
    if (!progress || typeof progress !== "object") return;
    const key = [
      progress.stage,
      progress.outlineAttempts,
      progress.proseAttempts,
      progress.outlineClassifierCalls,
      progress.classifierCalls,
    ].join(":");
    if (key === lastProgressKey) return;
    lastProgressKey = key;
    stageTransitions.push({
      observedAtMs: Math.round(performance.now() - storyStartedAt),
      stage: progress.stage,
      serverTotalElapsedMs: safeNumber(progress.totalElapsedMs),
      serverStageElapsedMs: safeNumber(progress.stageElapsedMs),
      outlineAttempts: safeNumber(progress.outlineAttempts),
      proseAttempts: safeNumber(progress.proseAttempts),
      outlineClassifierCalls: safeNumber(progress.outlineClassifierCalls),
      earlyClassifierCalls: safeNumber(progress.earlyClassifierCalls),
      classifierCalls: safeNumber(progress.classifierCalls),
    });
  }

  function capturePartial(result) {
    const partialStory = result?.partialStory;
    const provisionalArtToken = result?.provisionalArtToken;
    if (!partialStory || !Array.isArray(partialStory.pages)
      || typeof provisionalArtToken !== "string") return;
    const revision = Math.min(2, partialStory.pages.length);
    if (revision > lastPartialRevision) {
      lastPartialRevision = revision;
      partialTransitions.push({
        observedAtMs: Math.round(performance.now() - storyStartedAt),
        revision,
        streamCursor: Number.isInteger(result.streamCursor) ? result.streamCursor : null,
      });
    }
    if (revision >= 1 && earlyArt.firstPageTextReadableMs === null) {
      earlyArt.firstPageTextReadableMs = Math.round(performance.now() - storyStartedAt);
    }
    if (options.storyOnly) return;
    if (revision >= 1 && !earlyArt.pageOnePromise) {
      earlyArt.pageOnePromise = recordPaint(paintPage({
        pageNumber: 1,
        origin,
        drawingDataUrl,
        artToken: provisionalArtToken,
        phase: "provisional",
      })).then((pageOne) => {
        earlyArt.pageOneReadyMs = Math.round(performance.now() - storyStartedAt);
        earlyArt.measurements.push(pageOne.measurement);
        return pageOne;
      });
      void earlyArt.pageOnePromise.catch(() => {});
    }
    if (revision >= 2 && !earlyArt.pageTwoPromise) {
      earlyArt.pageTwoPromise = earlyArt.pageOnePromise.then((pageOne) => (
        recordPaint(paintPage({
          pageNumber: 2,
          origin,
          drawingDataUrl,
          artToken: provisionalArtToken,
          pageOneAnchorDataUrl: pageOne.imageDataUrl,
          pageOneAnchorToken: pageOne.pageOneAnchorToken,
          phase: "provisional",
        }))
      )).then((pageTwo) => {
        earlyArt.pageTwoReadyMs = Math.round(performance.now() - storyStartedAt);
        earlyArt.measurements.push(pageTwo.measurement);
        return pageTwo;
      });
      void earlyArt.pageTwoPromise.catch(() => {});
    }
  }

  async function recordPaint(promise) {
    const result = await promise;
    payloadSizes.pageRequestBytes.push(result.requestBytes);
    payloadSizes.pageResponseBytes.push(result.responseBytes);
    return result;
  }
}

function validateOptions(options) {
  if (!options.confirmPaid) {
    throw new Error("Add --confirm-paid to acknowledge that this makes real paid API calls.");
  }
  if (!options.baseUrl) throw new Error("Provide --base-url or STORYGEN_BASE_URL.");
  let parsedBaseUrl;
  try {
    parsedBaseUrl = new URL(options.baseUrl);
  } catch {
    throw new Error("--base-url must be a valid http or https URL.");
  }
  if (parsedBaseUrl.protocol !== "https:") {
    throw new Error("--base-url must use HTTPS so the child’s drawing is encrypted in transit.");
  }
  if (!options.imagePath) throw new Error("Provide --image with a local drawing or build photo.");
  if (options.label.length > 90) throw new Error("--label must be 90 characters or fewer.");
  if (options.interests.length > 2) throw new Error("Use --interest at most twice.");
  if (!["MILD", "ADVENTURE", "THRILLING"].includes(options.intensity)) {
    throw new Error("--intensity must be mild, adventure, or thrilling.");
  }
  if (!["age-6", "age-7-9"].includes(options.readingLevel)) {
    throw new Error("--reading-level must be age-6 or age-7-9.");
  }
  if (!Number.isInteger(options.imageConcurrency)
    || options.imageConcurrency < 1 || options.imageConcurrency > 4) {
    throw new Error("--image-concurrency must be an integer from 1 through 4.");
  }
}

async function paintPage({
  pageNumber,
  origin,
  drawingDataUrl,
  artToken,
  pageOneAnchorDataUrl,
  pageOneAnchorToken,
  phase = "final",
  signal,
}) {
  const result = await postJson(
    new URL("/api/generate-page-image", origin),
    {
      pageNumber,
      drawingDataUrl,
      artToken,
      ...(pageNumber > 1 ? { pageOneAnchorDataUrl, pageOneAnchorToken } : {}),
    },
    origin,
    IMAGE_REQUEST_TIMEOUT_MS,
    signal,
  );
  if (typeof result.body?.imageDataUrl !== "string" || result.body.imageDataUrl.length < 100) {
    throw new Error(`Page ${pageNumber} finished without a usable image.`);
  }
  if (pageNumber === 1 && typeof result.body.pageOneAnchorToken !== "string") {
    throw new Error("Page 1 finished without its continuity pass.");
  }
  return {
    imageDataUrl: result.body.imageDataUrl,
    pageOneAnchorToken: result.body.pageOneAnchorToken,
    requestBytes: result.requestBytes,
    responseBytes: result.responseBytes,
    measurement: {
      pageNumber,
      latencyMs: result.latencyMs,
      responseBytes: result.responseBytes,
      phase,
    },
  };
}

async function postJson(url, payload, origin, timeoutMs, externalSignal) {
  const body = JSON.stringify(payload);
  const requestBytes = Buffer.byteLength(body);
  const startedAt = performance.now();
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Origin: origin,
      },
      body,
      signal: externalSignal
        ? AbortSignal.any([AbortSignal.timeout(timeoutMs), externalSignal])
        : AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const message = error instanceof Error && error.name === "TimeoutError"
      ? `Request to ${url.pathname} exceeded ${Math.round(timeoutMs / 1000)} seconds.`
      : externalSignal?.aborted
        ? `Request to ${url.pathname} was stopped after another page failed.`
        : `Request to ${url.pathname} lost its connection.`;
    throw new Error(message);
  }
  const responseText = await response.text();
  const responseBytes = Buffer.byteLength(responseText);
  let responseBody;
  try {
    responseBody = JSON.parse(responseText);
  } catch {
    throw new Error(`${url.pathname} returned a non-JSON response with status ${response.status}.`);
  }
  if (!response.ok && response.status !== 202) {
    throw new Error(`${url.pathname} returned status ${response.status}; remote error text was withheld.`);
  }
  return {
    response,
    body: responseBody,
    requestBytes,
    responseBytes,
    latencyMs: Math.round(performance.now() - startedAt),
  };
}

export async function mapWithConcurrencySettled(items, concurrency, task, controller) {
  const results = new Array(items.length);
  let cursor = 0;
  let stopped = false;
  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (!stopped && cursor < items.length) {
        const index = cursor;
        cursor += 1;
        const pageNumber = items[index];
        try {
          results[index] = { ok: true, pageNumber, value: await task(pageNumber) };
        } catch {
          results[index] = { ok: false, pageNumber };
          stopped = true;
          controller?.abort();
        }
      }
    },
  );
  await Promise.all(workers);
  return results;
}

function clampDelay(value) {
  return Number.isFinite(value) ? Math.min(5_000, Math.max(750, value)) : 1_200;
}

function safeNumber(value) {
  return Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
}

function sleep(milliseconds) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));
}

const isDirectRun = process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isDirectRun) {
  run().catch((error) => {
    process.stderr.write(`Measurement stopped: ${error instanceof Error ? error.message : "unknown error"}\n`);
    process.exitCode = 1;
  });
}
