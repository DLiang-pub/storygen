import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile, access } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PreparationManager, RETENTION_MS } from "../scripts/local/preparation-manager.mjs";
import { proxyLocalPreparation } from "../app/api/local-preparation/preparation-proxy.js";
import { createPreparationServer } from "../scripts/local/preparation-server.mjs";

const capability = "ab".repeat(32);
const imageDataUrl = `data:image/webp;base64,${Buffer.alloc(256, 3).toString("base64")}`;
const request = { action: "submit", requestId: "request-private-123456", capability,
  storyBody: { requestId: "request-private-123456", imageDataUrl, artReferenceDataUrl: imageDataUrl, scenario: "auto-world" } };
const token = (required = false) => `${Buffer.from(JSON.stringify({ scenePlanVersion: 1, vehicleStatesRequired: required, creationType: "VEHICLE", expiresAt: Date.now() + 7200000 })).toString("base64url")}.signed`;
function fixture(required = false) {
  return { title: "Test story", creationName: "Car", artToken: token(required), narrationToken: "narration",
    pages: Array.from({ length: 9 }, (_, index) => ({ title: `Page ${index + 1}`, text: "Story text", imageAlt: "Scene" })) };
}

test("all eight later pages paint together only after the checked continuity anchor is saved", async (t) => {
  let active = 0;
  let peak = 0;
  let release;
  const firstWave = new Promise(resolve => { release = resolve; });
  const { manager } = await setup(t, { gate: async (endpoint, body, signal) => {
    if (endpoint !== "/api/generate-page-image" || body.pageNumber === 1) return;
    assert.equal(body.pageOneAnchorToken, "anchor");
    assert.equal(typeof body.pageOneAnchorDataUrl, "string");
    active++;
    peak = Math.max(peak, active);
    if (active === 8) release();
    await Promise.race([firstWave, new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("test stopped")), { once: true }))]);
    await new Promise(resolve => setTimeout(resolve, 30));
    active--;
  } });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  assert.equal(peak, 8);
  assert.equal(manager.status(accepted.jobId, capability).progress.imagesReady, 9);
});

test("transient artwork failures recover automatically without rewriting or replacing finished pages", async (t) => {
  const attempts = new Map();
  const { manager, calls, root } = await setup(t, { artworkRetryMs: 0, reply: (endpoint, body) => {
    if (endpoint !== "/api/generate-page-image") return;
    const count = (attempts.get(body.pageNumber) ?? 0) + 1;
    attempts.set(body.pageNumber, count);
    if ((body.pageNumber === 1 && count <= 2) || (body.pageNumber === 4 && count === 1)) {
      return Response.json({ error: "Picture connection lost", retryableArtwork: true }, { status: 502 });
    }
  } });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  assert.equal(attempts.get(1), 3);
  assert.equal(attempts.get(4), 2);
  for (const p of [2, 3, 5, 6, 7, 8, 9]) assert.equal(attempts.get(p), 1);
  assert.equal(calls.filter(call => call.endpoint === "/api/generate-story").length, 1);
  assert.equal(calls.filter(call => call.endpoint === "/api/generate-page-narration").length, 9);
  const checkpoint = JSON.parse(await readFile(path.join(root, accepted.jobId, "job.json")));
  assert.equal(checkpoint.artworkReconnections, 3);
  assert.equal(checkpoint.artworkRecovery.length, 3);
  assert.equal(Object.keys(checkpoint.media).length, 18);
});

test("automatic artwork recovery stops at nine reconnections across the book", async (t) => {
  const attempts = new Map();
  const { manager, calls } = await setup(t, { artworkRetryMs: 0, reply: (endpoint, body) => {
    if (endpoint !== "/api/generate-page-image") return;
    const count = (attempts.get(body.pageNumber) ?? 0) + 1;
    attempts.set(body.pageNumber, count);
    if (count < 3) return Response.json({ error: "Picture connection lost", retryableArtwork: true }, { status: 502 });
  } });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "needs-attention" && manager.running.size === 0);
  assert.equal(manager.jobs.get(accepted.jobId).artworkReconnections, 9);
  assert.equal(calls.filter(call => call.endpoint === "/api/generate-page-image").length, 18);
  assert.ok([...attempts.values()].every(count => count <= 3));
  assert.equal(manager.status(accepted.jobId, capability).progress.narrationsReady, 9);
});

test("cancellation during artwork recovery prevents the reconnect request", async (t) => {
  const { manager, calls } = await setup(t, { artworkRetryMs: 100, reply: endpoint => endpoint === "/api/generate-page-image"
    ? Response.json({ error: "Picture connection lost", retryableArtwork: true }, { status: 502 }) : undefined });
  const accepted = await manager.submit(request);
  await until(() => manager.jobs.get(accepted.jobId).artworkReconnections === 1);
  await manager.cancel(accepted.jobId, capability);
  await until(() => manager.running.size === 0);
  assert.equal(calls.filter(call => call.endpoint === "/api/generate-page-image").length, 1);
  assert.equal(manager.status(accepted.jobId, capability).status, "cancelled");
});
const queuedArtwork = (continuationToken = "signed-image-continuation") => Response.json({
  error: "The accepted illustration is still painting.",
  retryableArtwork: true,
  artworkPending: true,
  ...(continuationToken ? { continuationToken } : {}),
}, { status: 502 });

test("acknowledged artwork can outwait nine free polls without spending reconnects or replacing finished media", async (t) => {
  const attempts = new Map();
  const { manager, calls, root } = await setup(t, { artworkRetryMs: 0, reply: (endpoint, body) => {
    if (endpoint !== "/api/generate-page-image") return;
    const count = (attempts.get(body.pageNumber) ?? 0) + 1;
    attempts.set(body.pageNumber, count);
    if (body.pageNumber === 1) return;
    if (count <= 2) return queuedArtwork(`signed-page-${body.pageNumber}-poll-${count}`);
  } });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  assert.equal(attempts.get(1), 1, "completed continuity artwork is not requested again");
  for (let page = 2; page <= 9; page++) {
    const requests = calls.filter(call => call.endpoint === "/api/generate-page-image" && call.body.pageNumber === page);
    assert.equal(requests.length, 3);
    const initial = requests[0].body;
    assert.equal(initial.continuationToken, undefined);
    assert.deepEqual(requests[1].body, { ...initial, continuationToken: `signed-page-${page}-poll-1` });
    assert.deepEqual(requests[2].body, { ...initial, continuationToken: `signed-page-${page}-poll-2` });
  }
  const checkpoint = JSON.parse(await readFile(path.join(root, accepted.jobId, "job.json")));
  assert.equal(checkpoint.artworkReconnections ?? 0, 0);
  assert.equal(checkpoint.artworkContinuations, 16);
  assert.equal(checkpoint.artworkRecovery?.length ?? 0, 0);
  assert.equal(Object.keys(checkpoint.media).length, 18);
  assert.equal(calls.filter(call => call.endpoint === "/api/generate-story").length, 1);
  assert.equal(calls.filter(call => call.endpoint === "/api/generate-page-narration").length, 9);
});

test("an unsigned pending artwork marker cannot bypass the paid reconnect limit", async (t) => {
  const { manager, calls } = await setup(t, { artworkRetryMs: 0,
    reply: endpoint => endpoint === "/api/generate-page-image" ? queuedArtwork("") : undefined });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "needs-attention" && manager.running.size === 0);
  assert.equal(calls.filter(call => call.endpoint === "/api/generate-page-image").length, 3);
  assert.equal(manager.jobs.get(accepted.jobId).artworkReconnections, 2);
});

test("only known image endpoints can supply a trusted artwork continuation", async (t) => {
  const { manager, calls } = await setup(t, { artworkRetryMs: 0, reply: () => queuedArtwork() });
  const job = { id: "request-only", status: "running", expiresAt: Date.now() + RETENTION_MS };
  await assert.rejects(manager.requestArtwork(job, 1, {}, "/api/generate-story-status"), error => {
    assert.notEqual(error.artworkPending, true);
    assert.equal(error.continuationToken, undefined);
    assert.notEqual(error.retryableArtwork, true);
    return true;
  });
  assert.equal(calls.length, 1);
  assert.equal(job.artworkReconnections, undefined);
});

test("a lost acknowledgement after a free poll drops its token and uses the normal reconnect budget", async (t) => {
  let pageOneAttempts = 0;
  const { manager, calls } = await setup(t, { artworkRetryMs: 0, reply: (endpoint, body) => {
    if (endpoint !== "/api/generate-page-image" || body.pageNumber !== 1) return;
    pageOneAttempts++;
    if (pageOneAttempts === 1) return queuedArtwork();
    if (pageOneAttempts === 2) return Response.json({ error: "The start acknowledgement was lost.", retryableArtwork: true }, { status: 502 });
  } });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  const requests = calls.filter(call => call.endpoint === "/api/generate-page-image" && call.body.pageNumber === 1);
  assert.equal(requests.length, 3);
  assert.deepEqual(requests[1].body, { ...requests[0].body, continuationToken: "signed-image-continuation" });
  assert.deepEqual(requests[2].body, requests[0].body);
  assert.equal(manager.jobs.get(accepted.jobId).artworkReconnections, 1);
});

test("cancellation during an acknowledged artwork wait prevents its next free poll", async (t) => {
  const { manager, calls } = await setup(t, { artworkRetryMs: 100,
    reply: endpoint => endpoint === "/api/generate-page-image" ? queuedArtwork() : undefined });
  const accepted = await manager.submit(request);
  await until(() => manager.jobs.get(accepted.jobId).artworkContinuations === 1);
  await manager.cancel(accepted.jobId, capability);
  await until(() => manager.running.size === 0);
  assert.equal(calls.filter(call => call.endpoint === "/api/generate-page-image").length, 1);
  assert.equal(manager.jobs.get(accepted.jobId).artworkReconnections ?? 0, 0);
  assert.equal(manager.status(accepted.jobId, capability).status, "cancelled");
});

test("a saved accepted-artwork continuation survives a runner restart without buying a new start", async (t) => {
  const { manager, root } = await setup(t, { durableImages: true, artworkRetryMs: 100,
    reply: endpoint => endpoint === "/api/generate-page-image" ? queuedArtwork() : undefined });
  const accepted = await manager.submit(request);
  await until(() => manager.jobs.get(accepted.jobId).artworkContinuations === 1);
  await manager.shutdown();
  const before = JSON.parse(await readFile(path.join(root, accepted.jobId, "job.json")));
  assert.equal(before.status, "queued");
  assert.equal(before.artworkWaits[1].continuationToken, "signed-image-continuation");
  const resumedCalls = [];
  const resumed = new PreparationManager({ root, origin: "http://127.0.0.1:3810", durableImages: true,
    pollMs: 1, artworkRetryMs: 0, fetchImpl: provider({ calls: resumedCalls }) });
  t.after(() => resumed.shutdown());
  await resumed.initialize();
  await until(() => resumed.status(accepted.jobId, capability).status === "complete");
  const firstPageRequests = resumedCalls.filter(call => call.endpoint === "/api/generate-page-image" && call.body.pageNumber === 1);
  assert.equal(firstPageRequests.length, 1);
  assert.equal(firstPageRequests[0].body.continuationToken, "signed-image-continuation");
  assert.equal(resumedCalls.filter(call => call.endpoint === "/api/generate-story").length, 0);
  assert.equal(resumed.jobs.get(accepted.jobId).artworkContinuations, 1);
  assert.equal(resumed.jobs.get(accepted.jobId).artworkReconnections ?? 0, 0);
  await resumed.shutdown();
});

test("restarting the runner does not reset an accepted illustration's ten-minute window", async (t) => {
  let now = Date.now();
  const { manager, root } = await setup(t, { durableImages: true, artworkRetryMs: 100, now: () => now,
    reply: endpoint => endpoint === "/api/generate-page-image" ? queuedArtwork() : undefined });
  const accepted = await manager.submit(request);
  await until(() => manager.jobs.get(accepted.jobId).artworkContinuations === 1);
  await manager.shutdown();
  now += 10 * 60_000 + 1;
  const resumedCalls = [];
  const resumed = new PreparationManager({ root, origin: "http://127.0.0.1:3810", durableImages: true,
    pollMs: 1, artworkRetryMs: 0, now: () => now, fetchImpl: provider({ calls: resumedCalls }) });
  t.after(() => resumed.shutdown());
  await resumed.initialize();
  await until(() => ["failed", "needs-attention"].includes(resumed.status(accepted.jobId, capability).status) && resumed.running.size === 0);
  assert.equal(resumedCalls.filter(call => call.endpoint === "/api/generate-page-image").length, 0);
  assert.equal(resumedCalls.filter(call => call.endpoint === "/api/generate-story").length, 0);
  assert.equal(resumed.jobs.get(accepted.jobId).artworkContinuations, 1);
  assert.equal(resumed.jobs.get(accepted.jobId).artworkReconnections ?? 0, 0);
  await resumed.shutdown();
});

test("an acknowledged illustration stops after eight free continuations", async (t) => {
  const { manager, calls } = await setup(t, { artworkRetryMs: 0,
    reply: endpoint => endpoint === "/api/generate-page-image" ? queuedArtwork() : undefined });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "needs-attention" && manager.running.size === 0);
  assert.equal(calls.filter(call => call.endpoint === "/api/generate-page-image").length, 9);
  assert.equal(manager.jobs.get(accepted.jobId).artworkReconnections ?? 0, 0);
});

test("acknowledged artwork cannot continue beyond its ten-minute page window", async (t) => {
  let now = Date.now();
  const { manager, calls } = await setup(t, { artworkRetryMs: 0, now: () => now, reply: endpoint => {
    if (endpoint !== "/api/generate-page-image") return;
    now += 10 * 60_000 + 1;
    return queuedArtwork();
  } });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "needs-attention" && manager.running.size === 0);
  assert.equal(calls.filter(call => call.endpoint === "/api/generate-page-image").length, 1);
  assert.equal(manager.jobs.get(accepted.jobId).artworkReconnections ?? 0, 0);
});

function provider({ calls, required = false, gate, reply } = {}) {
  return async (url, options) => {
    const endpoint = new URL(url).pathname;
    const body = JSON.parse(options.body);
    calls.push({ endpoint, body });
    if (gate) await gate(endpoint, body, options.signal);
    const override = reply ? await reply(endpoint, body, options) : undefined;
    if (override !== undefined) return override;
    if (endpoint === "/api/generate-story") return Response.json({ status: "in_progress", jobToken: "job", retryAfterMs: 0 });
    if (endpoint === "/api/generate-story-status") return Response.json(options.method === "DELETE" ? { cancelled: true } : fixture(required));
    if (endpoint === "/api/generate-vehicle-states") return Response.json({ imageDataUrl, vehicleStateToken: "states-token" });
    if (endpoint === "/api/generate-page-image") return Response.json({ imageDataUrl, pageNumber: body.pageNumber, pageOneAnchorToken: "anchor" });
    if (endpoint === "/api/generate-page-narration") return new Response(Buffer.alloc(512, 2), { headers: { "Content-Type": "audio/mpeg" } });
    throw new Error("Unexpected endpoint");
  };
}
async function setup(t, options = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "storygen-preparation-test-"));
  const calls = [];
  const manager = new PreparationManager({ root, origin: "http://127.0.0.1:3810", pollMs: 1, pollRetryMs: 0, ...options,
    fetchImpl: provider({ calls, required: options.required, gate: options.gate, reply: options.reply }) });
  await manager.initialize();
  t.after(async () => { await manager.shutdown(); await rm(root, { recursive: true, force: true }); });
  return { root, calls, manager };
}
async function until(condition) {
  for (let i = 0; i < 500; i += 1) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail("Preparation did not reach the expected checkpoint");
}
const mediaCalls = (calls) => calls.filter(({ endpoint }) => /page-image|page-narration|vehicle-states/u.test(endpoint));

const reviewRequest = { ...request, storyBody: { ...request.storyBody, reviewBeforePictures: true, returnAdventure: { id: "old-jungle", title: "The Jungle Visit", worldId: "jungle", summary: "Sam saw the egg beneath the arch." }, tonightIdea: "Find a dinosaur egg", storyProvider: "astra", storyReasoningEffort: "low" } };
const reviewDraft = () => ({ ...fixture(), title: "The Lost Egg", want: "Return the egg to its nest", synopsis: "Sam finds an egg. He follows footprints. He returns it to its nest.", worldId: "jungle", artToken: "", narrationToken: undefined, reviewToken: "review-pass" });
function reviewReply(endpoint, _body, options) {
  if (endpoint === "/api/generate-story-status" && options.method !== "DELETE") return Response.json(reviewDraft());
  if (endpoint === "/api/approve-story") return Response.json({ artToken: token(), narrationToken: "approved-narration" });
}

test("review pauses all media across restart, releases the queue, and duplicate approval paints once", async (t) => {
  const { manager, calls, root } = await setup(t, { reply: reviewReply });
  const accepted = await manager.submit(reviewRequest);
  await until(() => manager.status(accepted.jobId, capability).status === "awaiting-review" && manager.running.size === 0);
  assert.equal(mediaCalls(calls).length, 0);
  assert.equal(manager.status(accepted.jobId, capability).story.pages.length, 9);
  await manager.shutdown();
  const resumedCalls = [];
  const resumed = new PreparationManager({ root, origin: "http://127.0.0.1:3810", bridgeSecret: capability, pollMs: 1,
    fetchImpl: provider({ calls: resumedCalls, reply: (endpoint, body, options) => {
      if (endpoint === "/api/approve-story") assert.equal(options.headers.Authorization, `Bearer ${capability}`);
      return reviewReply(endpoint, body, options);
    } }) });
  t.after(() => resumed.shutdown());
  await resumed.initialize();
  assert.equal(resumed.status(accepted.jobId, capability).status, "awaiting-review");
  assert.equal(resumedCalls.length, 0);
  await assert.rejects(resumed.reviewAction("approve", accepted.jobId, "cd".repeat(32), 0), { status: 404 });
  await assert.rejects(resumed.reviewAction("approve", accepted.jobId, capability, 1), { status: 409 });
  await Promise.all(Array.from({ length: 5 }, () => resumed.reviewAction("approve", accepted.jobId, capability, 0)));
  await until(() => resumed.status(accepted.jobId, capability).status === "complete");
  assert.equal(resumedCalls.filter(({ endpoint }) => endpoint === "/api/approve-story").length, 1);
  assert.equal(mediaCalls(resumedCalls).length, 18);
  assert.equal(resumedCalls.filter(({ endpoint }) => endpoint === "/api/generate-story").length, 0);
  await resumed.shutdown();
});

test("one simplification pins the reviewed plot, preserves choices and request replay, and gets a fresh writing clock", async (t) => {
  let now = Date.now();
  const { manager, calls, root } = await setup(t, { now: () => now, reply: reviewReply });
  const accepted = await manager.submit(reviewRequest);
  await until(() => manager.status(accepted.jobId, capability).status === "awaiting-review" && manager.running.size === 0);
  const originalInput = await readFile(path.join(root, accepted.jobId, "input.json"), "utf8");
  now += 3 * 60 * 60 * 1000;
  await Promise.all(Array.from({ length: 4 }, () => manager.reviewAction("simplify", accepted.jobId, capability, 0)));
  await until(() => manager.status(accepted.jobId, capability).status === "awaiting-review" && manager.running.size === 0);
  const starts = calls.filter(({ endpoint }) => endpoint === "/api/generate-story");
  assert.equal(starts.length, 2);
  assert.equal(starts[1].body.scenario, "jungle");
  assert.equal(starts[1].body.tonightIdea, reviewRequest.storyBody.tonightIdea);
  assert.deepEqual(starts[1].body.returnAdventure, reviewRequest.storyBody.returnAdventure);
  assert.equal(starts[1].body.storyReasoningEffort, "low");
  assert.equal(starts[1].body.requestId, `simplify-${accepted.jobId}-1`);
  assert.deepEqual(starts[1].body.simplifyFrom, { title: reviewDraft().title, want: reviewDraft().want, synopsis: reviewDraft().synopsis });
  assert.equal(await readFile(path.join(root, accepted.jobId, "input.json"), "utf8"), originalInput);
  assert.equal((await manager.submit(reviewRequest)).status, "awaiting-review");
  assert.equal(manager.status(accepted.jobId, capability).review.canSimplify, false);
  await assert.rejects(manager.reviewAction("simplify", accepted.jobId, capability, 1), { status: 409 });
  await assert.rejects(manager.reviewAction("approve", accepted.jobId, capability, 0), { status: 409 });
  assert.equal(mediaCalls(calls).length, 0);
});

test("a failed simpler version retains the original without buying another rewrite", async (t) => {
  const { manager, calls } = await setup(t, { reply: (endpoint, body, options) => {
    if (endpoint === "/api/generate-story" && body.simplifyFrom) return Response.json({ error: "Writer unavailable" }, { status: 503 });
    return reviewReply(endpoint, body, options);
  } });
  const accepted = await manager.submit(reviewRequest);
  await until(() => manager.status(accepted.jobId, capability).status === "awaiting-review" && manager.running.size === 0);
  await manager.reviewAction("simplify", accepted.jobId, capability, 0);
  await until(() => manager.status(accepted.jobId, capability).status === "awaiting-review" && manager.running.size === 0);
  const status = manager.status(accepted.jobId, capability);
  assert.equal(status.story.title, reviewDraft().title);
  assert.match(status.review.message, /original story/);
  assert.equal(status.review.canSimplify, false);
  assert.equal(mediaCalls(calls).length, 0);
  await manager.reviewAction("approve", accepted.jobId, capability, 1);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  assert.equal(calls.filter(({ endpoint }) => endpoint === "/api/generate-story").length, 2);
});

test("restart restores an original stranded between rewrite failure checkpoints", async (t) => {
  const { manager, root } = await setup(t, { reply: reviewReply });
  const accepted = await manager.submit(reviewRequest);
  await until(() => manager.status(accepted.jobId, capability).status === "awaiting-review" && manager.running.size === 0);
  await manager.shutdown();
  const filename = path.join(root, accepted.jobId, "job.json");
  const job = JSON.parse(await readFile(filename, "utf8"));
  job.review = { ...job.review, originalPlan: job.plan, revision: 1, simplifyUsed: true, rewriteFromRevision: 0 };
  job.status = "needs-attention"; job.plan = { jobToken: "failed-rewrite" };
  await writeFile(filename, JSON.stringify(job));
  const calls = [];
  const resumed = new PreparationManager({ root, origin: "http://127.0.0.1:3810", fetchImpl: provider({ calls }) });
  t.after(() => resumed.shutdown());
  await resumed.initialize();
  assert.equal(resumed.status(job.id, capability).status, "awaiting-review");
  assert.equal(resumed.status(job.id, capability).story.title, reviewDraft().title);
  assert.equal(calls.length, 0);
  await resumed.shutdown();
});

test("approval authorization can retry without resetting its timestamp or repeating paid work", async (t) => {
  let approvals = 0;
  const { manager, calls } = await setup(t, { reply: (endpoint, body, options) => {
    if (endpoint === "/api/approve-story" && ++approvals === 1) return Response.json({ error: "Temporarily unavailable" }, { status: 503 });
    return reviewReply(endpoint, body, options);
  } });
  const accepted = await manager.submit(reviewRequest);
  await until(() => manager.status(accepted.jobId, capability).status === "awaiting-review" && manager.running.size === 0);
  await manager.reviewAction("approve", accepted.jobId, capability, 0);
  await until(() => manager.status(accepted.jobId, capability).status === "needs-attention" && manager.running.size === 0);
  assert.equal(manager.status(accepted.jobId, capability).canResume, true);
  assert.equal(mediaCalls(calls).length, 0);
  await manager.reviewAction("approve", accepted.jobId, capability, 0);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  const authorizations = calls.filter(({ endpoint }) => endpoint === "/api/approve-story");
  assert.equal(authorizations.length, 2);
  assert.deepEqual(authorizations[0].body, authorizations[1].body);
  assert.equal(mediaCalls(calls).length, 18);
});

test("cancellation during failed rewrite cleanup cannot restore or approve the draft", async (t) => {
  let secondPass = false, cleaning = false, release;
  const cleanup = new Promise((resolve) => { release = resolve; });
  const { manager, calls } = await setup(t, { reply: async (endpoint, body, options) => {
    if (endpoint === "/api/generate-story" && body.simplifyFrom) secondPass = true;
    if (endpoint === "/api/generate-story-status" && options.method === "DELETE" && !cleaning) { cleaning = true; await cleanup; }
    if (endpoint === "/api/generate-story-status" && options.method !== "DELETE" && secondPass) return Response.json({ error: "Rewrite failed" }, { status: 503 });
    return reviewReply(endpoint, body, options);
  } });
  t.after(() => release());
  const accepted = await manager.submit(reviewRequest);
  await until(() => manager.status(accepted.jobId, capability).status === "awaiting-review" && manager.running.size === 0);
  await manager.reviewAction("simplify", accepted.jobId, capability, 0);
  await until(() => cleaning);
  await manager.cancel(accepted.jobId, capability);
  release();
  await until(() => manager.running.size === 0);
  assert.equal(manager.status(accepted.jobId, capability).status, "cancelled");
  await assert.rejects(manager.reviewAction("approve", accepted.jobId, capability, 1), { status: 409 });
  assert.equal(mediaCalls(calls).length, 0);
});

test("one phone submission finishes all pictures and narration without status polls", async (t) => {
  const { manager, calls } = await setup(t);
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  const result = manager.status(accepted.jobId, capability);
  assert.deepEqual(result.progress, { imagesReady: 9, narrationsReady: 9, totalPages: 9 });
  assert.equal(result.story.pages.length, 9);
  assert.equal(result.story.pageOneAnchorToken, "anchor");
  assert.equal(result.timings.referenceReadyMs, null);
  assert.ok(result.timings.textReadyMs <= result.timings.firstImageReadyMs);
  assert.ok(result.timings.firstImageReadyMs <= result.timings.allImagesReadyMs);
  assert.ok(result.timings.completeMs >= result.timings.allImagesReadyMs);
  assert.ok(result.timings.completeMs >= result.timings.allAudioReadyMs);
  assert.ok(result.story.pages.every((page) => page.imageUrl && page.narrationUrl && !page.imageDataUrl));
  assert.equal(calls.filter(({ endpoint }) => endpoint.includes("vehicle-states")).length, 0, "new signed plans can skip unused states even for cars");
  const art = calls.filter(({ endpoint }) => endpoint.endsWith("page-image"));
  assert.equal(art.length, 9);
  assert.equal(art[0].body.pageNumber, 1);
  assert.ok(art.slice(1).every(({ body }) => body.pageOneAnchorToken === "anchor" && body.pageOneAnchorDataUrl === imageDataUrl));
  assert.equal((await manager.media(accepted.jobId, capability, "audio-1")).contentType, "audio/mpeg");
});

test("concurrent replay has one saved job and one story start; mismatched capability or recipe is rejected", async (t) => {
  const { manager, calls } = await setup(t);
  const results = await Promise.all(Array.from({ length: 8 }, () => manager.submit(request)));
  assert.equal(new Set(results.map((result) => result.jobId)).size, 1);
  await until(() => manager.status(results[0].jobId, capability).status === "complete");
  assert.equal(calls.filter(({ endpoint }) => endpoint === "/api/generate-story").length, 1);
  assert.equal((await manager.submit({ ...request, storyBody: Object.fromEntries(Object.entries(request.storyBody).reverse()) })).status, "complete");
  await assert.rejects(manager.submit({ ...request, capability: "cd".repeat(32) }), (error) => error.status === 404);
  await assert.rejects(manager.submit({ ...request, storyBody: { ...request.storyBody, drawingHint: "changed" } }), (error) => error.status === 409);
});

test("signed required states are generated once and shared across all nine pictures", async (t) => {
  const { manager, calls } = await setup(t, { required: true });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  assert.equal(calls.filter(({ endpoint }) => endpoint.endsWith("vehicle-states")).length, 1);
  assert.ok(calls.filter(({ endpoint }) => endpoint.endsWith("page-image")).every(({ body }) => body.vehicleStateToken === "states-token"));
});

test("a restart resumes remaining checkpoints without repeating completed paid work", async (t) => {
  const { manager, root } = await setup(t);
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  await manager.shutdown();
  const filename = path.join(root, accepted.jobId, "job.json");
  const checkpoint = JSON.parse(await readFile(filename, "utf8"));
  checkpoint.status = "queued";
  // A durable snapshot taken between completed pages and the next scheduled batch.
  for (const key of ["image-8", "image-9", "audio-9"]) {
    delete checkpoint.steps[key]; delete checkpoint.media[key];
  }
  await writeFile(filename, JSON.stringify(checkpoint));
  const calls = [];
  const resumed = new PreparationManager({ root, origin: "http://127.0.0.1:3810", pollMs: 1, fetchImpl: provider({ calls }) });
  t.after(() => resumed.shutdown());
  await resumed.initialize();
  await until(() => resumed.status(accepted.jobId, capability).status === "complete");
  assert.deepEqual(calls.map(({ endpoint, body }) => `${endpoint}:${body.pageNumber}`).sort(), [
    "/api/generate-page-image:8", "/api/generate-page-image:9", "/api/generate-page-narration:9",
  ]);
  await resumed.shutdown();
});

test("an ambiguous paid request after restart stays saved without another charge", async (t) => {
  const { manager, root } = await setup(t);
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  await manager.shutdown();
  const filename = path.join(root, accepted.jobId, "job.json");
  const checkpoint = JSON.parse(await readFile(filename, "utf8"));
  checkpoint.status = "running";
  checkpoint.steps["image-9"] = { state: "inflight" };
  delete checkpoint.media["image-9"];
  await writeFile(filename, JSON.stringify(checkpoint));
  const calls = [];
  const resumed = new PreparationManager({ root, origin: "http://127.0.0.1:3810", fetchImpl: provider({ calls }) });
  t.after(() => resumed.shutdown());
  await resumed.initialize();
  const result = resumed.status(accepted.jobId, capability);
  assert.equal(result.status, "needs-attention");
  assert.equal(result.progress.imagesReady, 8);
  assert.match(result.error, /not be charged again automatically/u);
  assert.equal(calls.length, 0);
  assert.equal(result.canResume, false);
  assert.equal(result.canRetryArtwork, true);
  await resumed.shutdown();
});

test("confirmed artwork recovery keeps saved pages and paints only missing pictures with no prose or audio calls", async (t) => {
  let disconnected = false;
  const { manager, calls } = await setup(t, { imageConcurrency: 1, reply(endpoint, body) {
    if (endpoint === "/api/generate-page-image" && body.pageNumber === 4 && !disconnected) {
      disconnected = true; throw new Error("Network connection lost.");
    }
  } });
  const accepted = await manager.submit(request);
  await until(() => disconnected && manager.running.size === 0);
  const stopped = manager.status(accepted.jobId, capability);
  assert.equal(stopped.canRetryArtwork, true);
  assert.equal(stopped.canResume, false);
  assert.equal(stopped.missingPictures, 1);
  assert.equal(stopped.progress.narrationsReady, 9);
  assert.equal(calls.filter(({ endpoint, body }) => endpoint === "/api/generate-page-image" && body.pageNumber === 4).length, 1, "the failed paid request was not retried");
  const original = await manager.media(accepted.jobId, capability, "image-1");
  const count = calls.length;
  await assert.rejects(manager.resume(accepted.jobId, capability), { status: 409 });
  await assert.rejects(manager.resume(accepted.jobId, "cd".repeat(32), { retryMissingImages: true, retryRevision: 0 }), { status: 404 });
  await assert.rejects(manager.resume(accepted.jobId, capability, { retryMissingImages: true }), { status: 400 });
  await Promise.all(Array.from({ length: 4 }, () => manager.resume(accepted.jobId, capability, { retryMissingImages: true, retryRevision: 0 })));
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  assert.deepEqual(calls.slice(count).map(({ endpoint, body }) => [endpoint, body.pageNumber]), [4].map((page) => ["/api/generate-page-image", page]));
  for (const { body } of calls.slice(count)) {
    assert.equal(body.artToken, stopped.story.artToken);
    assert.equal(body.pageOneAnchorToken, stopped.story.pageOneAnchorToken);
  }
  assert.deepEqual((await manager.media(accepted.jobId, capability, "image-1")).bytes, original.bytes);
  const finished = manager.status(accepted.jobId, capability);
  assert.equal(finished.progress.imagesReady, 9);
  assert.equal(finished.story.title, stopped.story.title);
  assert.ok(finished.story.pages.every((page) => page.narrationUrl || page.narrationUnavailable));
});

test("a delayed or restored retry confirmation cannot buy another attempt after its retry fails", async (t) => {
  const { manager, root, calls } = await setup(t, { imageConcurrency: 1, reply(endpoint, body) {
    if (endpoint === "/api/generate-page-image" && body.pageNumber === 2) throw new Error("Network connection lost.");
  } });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "needs-attention" && manager.running.size === 0);
  const consent = { retryMissingImages: true, retryRevision: 0 };
  await manager.resume(accepted.jobId, capability, consent);
  await until(() => manager.status(accepted.jobId, capability).status === "needs-attention" && manager.running.size === 0);
  const count = calls.length;
  await manager.resume(accepted.jobId, capability, consent);
  assert.equal(calls.length, count);
  assert.equal(manager.status(accepted.jobId, capability).artworkRetryRevision, 1);
  await manager.shutdown();
  const restoredCalls = [];
  const restored = new PreparationManager({ root, origin: "http://127.0.0.1:3810", fetchImpl: provider({ calls: restoredCalls }) });
  t.after(() => restored.shutdown());
  await restored.initialize();
  await restored.resume(accepted.jobId, capability, consent);
  assert.equal(restoredCalls.length, 0, "restart and delayed replay remain read-only");
  await restored.resume(accepted.jobId, capability, { retryMissingImages: true, retryRevision: 1 });
  await until(() => restored.status(accepted.jobId, capability).status === "complete");
  assert.deepEqual(restoredCalls.map(({ endpoint, body }) => [endpoint, body.pageNumber]), [2].map((page) => ["/api/generate-page-image", page]));
  await restored.resume(accepted.jobId, capability, consent);
  assert.equal(restoredCalls.length, 1, "older confirmations remain consumed after newer retries");
  await restored.shutdown();
});

test("artwork recovery waits for parallel images to settle and retains their successful results", async (t) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  t.after(() => release());
  const { manager } = await setup(t, { imageConcurrency: 2, reply: async (endpoint, body) => {
    if (endpoint !== "/api/generate-page-image") return;
    if (body.pageNumber === 2) await gate;
    if (body.pageNumber === 3) throw new Error("Network connection lost.");
  } });
  const accepted = await manager.submit(request);
  await until(() => manager.jobs.get(accepted.jobId).steps["image-3"]?.failedAt
    && manager.status(accepted.jobId, capability).progress.imagesReady === 7);
  assert.equal(manager.status(accepted.jobId, capability).status, "running");
  assert.equal(manager.status(accepted.jobId, capability).canRetryArtwork, false);
  assert.equal((await manager.resume(accepted.jobId, capability, { retryMissingImages: true, retryRevision: 0 })).status, "running");
  release();
  await until(() => manager.running.size === 0);
  const stopped = manager.status(accepted.jobId, capability);
  assert.equal(stopped.settling, false);
  assert.equal(stopped.canRetryArtwork, true);
  assert.equal(stopped.progress.imagesReady, 8);
  assert.equal(stopped.progress.narrationsReady, 9);
  assert.equal(stopped.missingPictures, 1);
});

test("artwork eligibility rejects cancelled, expired, ambiguous or inconsistent continuity checkpoints", async (t) => {
  const { manager } = await setup(t);
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "complete" && manager.running.size === 0);
  const base = structuredClone(manager.jobs.get(accepted.jobId));
  base.status = "needs-attention";
  delete base.media["image-9"];
  base.steps["image-9"] = { state: "inflight" };
  assert.equal(manager.canRetryArtwork(base), true);
  const changes = [
    (job) => { job.status = "cancelled"; },
    (job) => { job.expiresAt = 1; },
    (job) => { job.plan.artToken = "broken"; },
    (job) => { job.plan.artToken = `${Buffer.from(JSON.stringify({ expiresAt: 1 })).toString("base64url")}.signed`; },
    (job) => { job.plan.pages.pop(); },
    (job) => { job.steps["story-poll-3"] = { state: "inflight" }; },
    (job) => { job.steps["vehicle-states"] = { state: "inflight" }; },
    (job) => { job.plan.artToken = token(true); },
    (job) => { job.steps["image-1"].result = {}; },
    (job) => { delete job.media["image-1"]; delete job.steps["image-1"]; },
    (job) => { job.steps["image-9"] = { state: "done" }; },
    (job) => { delete job.steps["image-2"]; },
  ];
  for (const change of changes) {
    const job = structuredClone(base); change(job);
    assert.equal(manager.canRetryArtwork(job), false, change.toString());
  }
  const firstPageMissing = structuredClone(base);
  firstPageMissing.media = {}; firstPageMissing.steps = { "image-1": { state: "inflight" } };
  assert.equal(manager.canRetryArtwork(firstPageMissing), true, "first image can be retried before any later page exists");
});

test("cancellation stops scheduling more paid calls and replay cannot restart it", async (t) => {
  let entered = false;
  const { manager, calls } = await setup(t, { gate: async (endpoint, _body, signal) => {
    if (!endpoint.endsWith("page-image") && !endpoint.endsWith("page-narration")) return;
    entered = true;
    await new Promise((resolve, reject) => { signal.addEventListener("abort", () => reject(new Error("cancelled")), { once: true }); });
  } });
  const accepted = await manager.submit(request);
  await until(() => entered);
  const before = mediaCalls(calls).length;
  await manager.cancel(accepted.jobId, capability);
  await until(() => manager.running.size === 0);
  assert.equal((await manager.submit(request)).status, "cancelled");
  assert.equal(mediaCalls(calls).length, before);
});

test("Mac photo, story, and all media expire together after seven days", async (t) => {
  let now = 100000;
  const { manager, root } = await setup(t, { now: () => now });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  now += RETENTION_MS + 1;
  assert.throws(() => manager.status(accepted.jobId, capability), (error) => error.status === 410);
  await until(() => manager.running.size === 0);
  await manager.cleanup();
  await assert.rejects(access(path.join(root, accepted.jobId)));
  assert.equal(manager.jobs.size, 0);
});

test("private bridge is absent publicly, checks actual request size and origin, and forwards capability media", async () => {
  let called = 0;
  const fakeFetch = async (url, options) => { called += 1; assert.equal(options.headers.Authorization, `Bearer ${capability}`); return Response.json({ url }); };
  assert.equal((await proxyLocalPreparation(new Request("https://site/api/local-preparation"), {}, fakeFetch)).status, 404);
  const runtime = { STORYGEN2_RUNTIME_KIND: "private-local", STORYGEN2_PREPARATION_SECRET: capability };
  assert.equal((await proxyLocalPreparation(new Request("https://site/api/local-preparation", { method: "POST", headers: { Origin: "https://elsewhere" }, body: "{}" }), runtime, fakeFetch)).status, 403);
  const response = await proxyLocalPreparation(new Request(`https://site/api/local-preparation?jobId=${"ab".repeat(16)}&capability=${capability}&media=audio-1`), runtime, fakeFetch);
  assert.equal(response.status, 200);
  assert.equal(called, 1);
  assert.match((await response.json()).url, /^http:\/\/127\.0\.0\.1:3811\/media\?/u);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
});

test("bridge rejects Unicode authorization safely before timing-safe comparison", async () => {
  const server = createPreparationServer({ manager: {}, secret: capability });
  const handler = server.listeners("request")[0];
  for (const credential of ["é".repeat(64), "a".repeat(63), "A".repeat(64), "cd".repeat(32)]) {
    const response = { writeHead(status) { this.status = status; }, end() {} };
    await handler({ headers: { authorization: `Bearer ${credential}` } }, response);
    assert.equal(response.status, 404);
  }
  const response = { writeHead(status) { this.status = status; }, end(body) { this.body = body; } };
  await handler({ headers: { authorization: `Bearer ${capability}` }, method: "GET", url: "/health" }, response);
  assert.equal(response.status, 200);
  assert.equal(JSON.parse(response.body).available, true);
});

test("trusted runner may target a numeric Tailscale worker while arbitrary hosts remain rejected", async (t) => {
  for (const origin of ["http://100.64.0.1:3810", "http://100.64.0.2:3810", "http://100.127.255.254:3810", "http://127.0.0.1:3810"]) {
    assert.doesNotThrow(() => new PreparationManager({ root: "/tmp/unused", origin }));
  }
  for (const origin of ["http://100.63.255.255:3810", "http://100.128.0.1:3810", "http://example.com:3810", "https://100.64.0.2", "http://100.64.0.2/path", "http://user@100.64.0.2", "http://0.0.0.0:3810"]) {
    assert.throws(() => new PreparationManager({ root: "/tmp/unused", origin }));
  }
  const { manager } = await setup(t, { origin: "http://100.64.0.2:3810" });
  // setup's mock sees a request, not a real Tailscale/network operation.
  const originalFetch = manager.fetchImpl;
  manager.fetchImpl = (url, options) => {
    assert.equal(new URL(url).origin, "http://100.64.0.2:3810");
    assert.equal(options.headers.Origin, "http://100.64.0.2:3810");
    return originalFetch(url, options);
  };
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
});

test("a crash during acceptance leaves no charged work and replay can finish", async (t) => {
  const { manager, root, calls } = await setup(t);
  await manager.shutdown();
  const accepting = path.join(root, `accepting-${"ab".repeat(16)}-${randomUUID()}`);
  await mkdir(accepting);
  await writeFile(path.join(accepting, "input.json"), JSON.stringify(request.storyBody));
  const resumed = new PreparationManager({ root, origin: "http://127.0.0.1:3810", pollMs: 1, fetchImpl: provider({ calls }) });
  await resumed.initialize();
  await assert.rejects(access(accepting));
  const accepted = await resumed.submit(request);
  await until(() => resumed.status(accepted.jobId, capability).status === "complete");
  assert.equal(calls.filter(({ endpoint }) => endpoint === "/api/generate-story").length, 1);
  await resumed.shutdown();
});

test("abrupt story-start recovery preserves the original request identity", async (t) => {
  const { manager, root, calls } = await setup(t);
  manager.stopping = true;
  const accepted = await manager.submit(request);
  const filename = path.join(root, accepted.jobId, "job.json");
  const checkpoint = JSON.parse(await readFile(filename, "utf8"));
  checkpoint.status = "running";
  checkpoint.steps["story-start"] = { state: "inflight" };
  await writeFile(filename, JSON.stringify(checkpoint));
  const chargedIdentities = new Set([request.requestId]);
  const mock = provider({ calls });
  const resumed = new PreparationManager({ root, origin: "http://127.0.0.1:3810", pollMs: 1,
    fetchImpl: async (url, options) => {
      if (new URL(url).pathname === "/api/generate-story") chargedIdentities.add(JSON.parse(options.body).requestId);
      return mock(url, options);
    } });
  await resumed.initialize();
  await until(() => resumed.status(accepted.jobId, capability).status === "complete");
  assert.deepEqual([...chargedIdentities], [request.requestId]);
  assert.equal(calls.find(({ endpoint }) => endpoint === "/api/generate-story").body.requestId, request.requestId);
  await resumed.shutdown();
});

test("abrupt status-poll recovery keeps the signed pass and does not start a new story", async (t) => {
  const { manager, root, calls } = await setup(t);
  manager.stopping = true;
  const accepted = await manager.submit(request);
  const filename = path.join(root, accepted.jobId, "job.json");
  const checkpoint = JSON.parse(await readFile(filename, "utf8"));
  checkpoint.status = "running";
  checkpoint.plan = { jobToken: "original-signed-pass", status: "in_progress" };
  checkpoint.pollNumber = 2;
  checkpoint.steps["story-poll-2"] = { state: "inflight" };
  await writeFile(filename, JSON.stringify(checkpoint));
  const resumed = new PreparationManager({ root, origin: "http://127.0.0.1:3810", pollMs: 1, fetchImpl: provider({ calls }) });
  await resumed.initialize();
  await until(() => resumed.status(accepted.jobId, capability).status === "complete");
  assert.equal(calls[0].endpoint, "/api/generate-story-status");
  assert.equal(calls[0].body.jobToken, "original-signed-pass");
  assert.equal(calls.filter(({ endpoint }) => endpoint === "/api/generate-story").length, 0);
  await resumed.shutdown();
});

test("discard before a late upload creates a durable cancellation without starting a story", async (t) => {
  const { manager, root, calls } = await setup(t);
  const [cancelled, replay] = await Promise.all([manager.cancelRequest(request.requestId, capability), manager.submit(request)]);
  assert.equal(cancelled.status, "cancelled");
  assert.equal(replay.status, "cancelled");
  await assert.rejects(access(path.join(root, cancelled.jobId, "input.json")));
  await manager.shutdown();
  const resumed = new PreparationManager({ root, origin: "http://127.0.0.1:3810", fetchImpl: provider({ calls }) });
  await resumed.initialize();
  assert.equal((await resumed.submit(request)).status, "cancelled");
  assert.equal(calls.length, 0);
  await resumed.shutdown();
});

test("cancelling an initial request also cancels its late-returning background token", async (t) => {
  let release;
  let started = false;
  const { manager, calls } = await setup(t, { gate: async (endpoint) => {
    if (endpoint !== "/api/generate-story") return;
    started = true;
    await new Promise((resolve) => { release = resolve; });
  } });
  const accepted = await manager.submit(request);
  await until(() => started);
  await manager.cancelRequest(request.requestId, capability);
  release();
  await until(() => manager.running.size === 0);
  assert.equal(manager.status(accepted.jobId, capability).status, "cancelled");
  assert.equal(calls.filter(({ endpoint }) => endpoint === "/api/generate-story-status").length, 1);
  assert.equal(calls.find(({ endpoint }) => endpoint === "/api/generate-story-status").body.jobToken, "job");
  assert.equal(mediaCalls(calls).length, 0);
});

test("graceful runtime restart queues a story-only request for idempotent recovery", async (t) => {
  let started = false;
  const { manager, root, calls } = await setup(t, { gate: async (endpoint, _body, signal) => {
    if (endpoint !== "/api/generate-story") return;
    started = true;
    await new Promise((resolve, reject) => { signal.addEventListener("abort", () => reject(new Error("runtime stop")), { once: true }); });
  } });
  const accepted = await manager.submit(request);
  await until(() => started);
  await manager.shutdown();
  assert.equal(manager.status(accepted.jobId, capability).status, "queued");
  const resumed = new PreparationManager({ root, origin: "http://127.0.0.1:3810", pollMs: 1, fetchImpl: provider({ calls }) });
  await resumed.initialize();
  await until(() => resumed.status(accepted.jobId, capability).status === "complete");
  assert.equal(new Set(calls.filter(({ endpoint }) => endpoint === "/api/generate-story").map(({ body }) => body.requestId)).size, 1);
  await resumed.shutdown();
});

test("graceful runtime restart never automatically repeats an uncertain media request", async (t) => {
  let started = false;
  const { manager, root } = await setup(t, { gate: async (endpoint, _body, signal) => {
    if (!endpoint.endsWith("page-image") && !endpoint.endsWith("page-narration")) return;
    started = true;
    await new Promise((resolve, reject) => { signal.addEventListener("abort", () => reject(new Error("runtime stop")), { once: true }); });
  } });
  const accepted = await manager.submit(request);
  await until(() => started);
  await manager.shutdown();
  assert.equal(manager.status(accepted.jobId, capability).status, "needs-attention");
  const calls = [];
  const resumed = new PreparationManager({ root, origin: "http://127.0.0.1:3810", fetchImpl: provider({ calls }) });
  await resumed.initialize();
  assert.equal(resumed.status(accepted.jobId, capability).status, "needs-attention");
  assert.equal(calls.length, 0);
  await resumed.shutdown();
});

test("background-backed artwork resumes automatically after a Mac restart with the identical scene", async (t) => {
  let started = false;
  let originalScene;
  const { manager, root } = await setup(t, { durableImages: true, gate: async (endpoint, body, signal) => {
    if (!endpoint.endsWith("page-image")) return;
    started = true;
    originalScene = body;
    await new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("runtime stop")), { once: true }));
  } });
  const accepted = await manager.submit(request);
  await until(() => started);
  await manager.shutdown();
  assert.equal(manager.status(accepted.jobId, capability).status, "queued");
  const calls = [];
  const resumed = new PreparationManager({ root, origin: "http://127.0.0.1:3810", durableImages: true, fetchImpl: provider({ calls }) });
  t.after(() => resumed.shutdown());
  await resumed.initialize();
  await until(() => resumed.status(accepted.jobId, capability).status === "complete");
  assert.equal(calls.filter(call => call.endpoint === "/api/generate-story").length, 0);
  assert.deepEqual(calls.find(call => call.endpoint === "/api/generate-page-image").body, originalScene);
});


test("private preparation replays the saved explicit storyteller after a runtime restart", async (t) => {
  for (const storyProvider of ["sol6", "sol", "astra", "claude", "openai"]) {
    await t.test(storyProvider, async (t) => {
      let started = false;
      const { manager, root, calls } = await setup(t, { gate: async (endpoint, _body, signal) => {
        if (endpoint !== "/api/generate-story") return;
        started = true;
        await new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("runtime stop")), { once: true }));
      } });
      const explicit = { ...request, storyBody: { ...request.storyBody, storyProvider } };
      const accepted = await manager.submit(explicit);
      await until(() => started);
      await manager.shutdown();
      const resumed = new PreparationManager({ root, origin: "http://127.0.0.1:3810", pollMs: 1, fetchImpl: provider({ calls }) });
      t.after(() => resumed.shutdown());
      await resumed.initialize();
      await until(() => resumed.status(accepted.jobId, capability).status === "complete");
      const starts = calls.filter(({ endpoint }) => endpoint === "/api/generate-story");
      assert.equal(starts.length, 2);
      assert.ok(starts.every(({ body }) => body.storyProvider === storyProvider && body.requestId === explicit.requestId));
      assert.equal(calls.find(({ endpoint }) => endpoint === "/api/generate-story-status").body.jobToken, "job");
      await resumed.shutdown();
    });
  }
});


test("a confirmed read-only status timeout resumes the same pass and completes every page once", async (t) => {
  let polls = 0;
  const { manager, calls } = await setup(t, { reply: (endpoint) => {
    if (endpoint !== "/api/generate-story-status") return;
    polls += 1;
    if (polls <= 2) return Response.json({ error: "Temporary status timeout", retryable: true, safeToRetry: true }, { status: 504 });
  } });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  assert.equal(polls, 3);
  assert.equal(calls.filter(({ endpoint }) => endpoint === "/api/generate-story").length, 1);
  assert.ok(calls.filter(({ endpoint }) => endpoint === "/api/generate-story-status").every(({ body }) => body.jobToken === "job"));
  assert.equal(calls.filter(({ endpoint }) => endpoint === "/api/generate-page-image").length, 9);
  assert.equal(calls.filter(({ endpoint }) => endpoint === "/api/generate-page-narration").length, 9);
});

test("repeated read-only status failures have a bounded retry budget", async (t) => {
  const { manager, calls } = await setup(t, { reply: (endpoint) => endpoint === "/api/generate-story-status"
    ? Response.json({ error: "Temporary status timeout", retryable: true, safeToRetry: true }, { status: 504 }) : undefined });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "needs-attention");
  assert.equal(calls.filter(({ endpoint }) => endpoint === "/api/generate-story-status").length, 5);
  assert.equal(calls.filter(({ endpoint }) => endpoint === "/api/generate-story").length, 1);
  assert.equal(mediaCalls(calls).length, 0);
});

test("retryable status errors without the read-only marker never repeat a possibly paid correction", async (t) => {
  const { manager, calls } = await setup(t, { reply: (endpoint) => endpoint === "/api/generate-story-status"
    ? Response.json({ error: "Correction connection interrupted", retryable: true }, { status: 503 }) : undefined });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "needs-attention");
  assert.equal(calls.filter(({ endpoint }) => endpoint === "/api/generate-story-status").length, 1);
  assert.equal(mediaCalls(calls).length, 0);
});

test("an ambiguous connection loss while polling is not assumed to be read-only", async (t) => {
  const { manager, calls } = await setup(t, { reply: (endpoint) => {
    if (endpoint === "/api/generate-story-status") throw new Error("Connection reset before the status response arrived");
  } });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "needs-attention");
  assert.equal(calls.filter(({ endpoint }) => endpoint === "/api/generate-story-status").length, 1);
  assert.equal(mediaCalls(calls).length, 0);
});

test("the read-only retry marker never retries story creation or media calls", async (t) => {
  for (const failedEndpoint of ["/api/generate-story", "/api/generate-page-image", "/api/generate-page-narration"]) {
    await t.test(failedEndpoint, async (t) => {
      const { manager, calls } = await setup(t, { reply: (endpoint) => endpoint === failedEndpoint
        ? Response.json({ error: "Uncertain operation", retryable: true, safeToRetry: true }, { status: 503 }) : undefined });
      const accepted = await manager.submit(request);
      await until(() => manager.status(accepted.jobId, capability).status === (failedEndpoint.endsWith("page-narration") ? "complete" : "needs-attention"));
      await until(() => manager.running.size === 0);
      const failedCalls = calls.filter(({ endpoint }) => endpoint === failedEndpoint);
      assert.equal(failedCalls.length, failedEndpoint.endsWith("page-narration") ? 9 : 1);
      assert.equal(new Set(failedCalls.map(({ body }) => body.pageNumber)).size, failedCalls.length, "each failed page is attempted at most once");
    });
  }
});

test("a general Sam adventure keeps its no-upload recipe and prepares all media without a creation reference", async (t) => {
  const story = { ...fixture(), storyMode: "sam-adventure", creationType: "NONE",
    artToken: `${Buffer.from(JSON.stringify({ scenePlanVersion: 1, vehicleStatesRequired: false, storyMode: "sam-adventure", creationType: "NONE" })).toString("base64url")}.signed` };
  const adventure = { ...request, storyBody: { requestId: request.requestId,
    storyMode: "sam-adventure", storyProvider: "sol", scenario: "jungle" } };
  const { manager, calls, root } = await setup(t, { reply: (endpoint) => endpoint === "/api/generate-story-status" ? Response.json(story) : undefined });
  const accepted = await manager.submit(adventure);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  assert.deepEqual(JSON.parse(await readFile(path.join(root, accepted.jobId, "input.json"), "utf8")), adventure.storyBody);
  assert.deepEqual(calls.find(({ endpoint }) => endpoint === "/api/generate-story").body, adventure.storyBody);
  assert.equal(calls.filter(({ endpoint }) => endpoint === "/api/generate-vehicle-states").length, 0);
  const pictures = calls.filter(({ endpoint }) => endpoint === "/api/generate-page-image");
  assert.equal(pictures.length, 9);
  assert.ok(pictures.every(({ body }) => !Object.hasOwn(body, "drawingDataUrl")));
  assert.ok(pictures.slice(1).every(({ body }) => body.pageOneAnchorToken === "anchor"));
  assert.equal(calls.filter(({ endpoint }) => endpoint === "/api/generate-page-narration").length, 9);
});


test("one narration timeout preserves all nine pictures and eight clips without retrying audio", async (t) => {
  const { manager, calls } = await setup(t, { reply: (endpoint, body) => endpoint.endsWith("page-narration") && body.pageNumber === 6
    ? Response.json({ error: "This page took too long to narrate. Browser read-aloud is still available." }, { status: 504 }) : undefined });
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  const result = manager.status(accepted.jobId, capability);
  assert.deepEqual(result.progress, { imagesReady: 9, narrationsReady: 8, totalPages: 9 });
  assert.equal(result.story.pages[5].narrationUnavailable, true);
  assert.equal(result.story.pages[5].narrationUrl, undefined);
  assert.ok(result.story.pages.every((page) => page.imageUrl));
  assert.ok(result.story.pages.filter((_, index) => index !== 5).every((page) => page.narrationUrl && !page.narrationUnavailable));
  assert.equal(manager.jobs.get(accepted.jobId).steps["audio-6"].state, "unavailable");
  const before = calls.length;
  assert.equal((await manager.submit(request)).status, "complete");
  assert.equal(calls.length, before);
});

test("a legacy narration-stopped book resumes only its unstarted pictures on an authenticated explicit request", async (t) => {
  const { manager, root } = await setup(t);
  const accepted = await manager.submit(request);
  await until(() => manager.status(accepted.jobId, capability).status === "complete");
  await manager.shutdown();
  const file = path.join(root, accepted.jobId, "job.json");
  const checkpoint = JSON.parse(await readFile(file, "utf8"));
  checkpoint.status = "needs-attention";
  checkpoint.error = "This page took too long to narrate. Browser read-aloud is still available.";
  checkpoint.steps["audio-6"] = { state: "inflight" };
  delete checkpoint.media["audio-6"];
  for (const key of ["image-7", "image-8", "image-9"]) { delete checkpoint.steps[key]; delete checkpoint.media[key]; }
  await writeFile(file, JSON.stringify(checkpoint));
  const calls = [];
  const resumed = new PreparationManager({ root, origin: "http://127.0.0.1:3810", fetchImpl: provider({ calls }) });
  t.after(() => resumed.shutdown());
  await resumed.initialize();
  assert.equal(calls.length, 0, "boot only discovers recovery; it does not resume paid work");
  assert.equal(resumed.status(accepted.jobId, capability).canResume, true);
  assert.equal(resumed.canResumeNarrationFailure({ ...checkpoint, status: "cancelled" }), false);
  assert.equal(resumed.canResumeNarrationFailure({ ...checkpoint, steps: { ...checkpoint.steps, "image-7": { state: "inflight" } } }), false);
  assert.equal(resumed.canResumeNarrationFailure({ ...checkpoint, error: "Unknown failure" }), false);
  assert.equal(resumed.canResumeNarrationFailure({ ...checkpoint, plan: { ...checkpoint.plan, artToken: `${Buffer.from(JSON.stringify({ expiresAt: 1 })).toString("base64url")}.sig` } }), false);
  await assert.rejects(resumed.resume(accepted.jobId, "cd".repeat(32)), (error) => error.status === 404);
  await Promise.all([resumed.resume(accepted.jobId, capability), resumed.resume(accepted.jobId, capability)]);
  await until(() => resumed.status(accepted.jobId, capability).status === "complete");
  assert.deepEqual(calls.map(({ endpoint, body }) => `${endpoint}:${body.pageNumber}`).sort(), [
    "/api/generate-page-image:7", "/api/generate-page-image:8", "/api/generate-page-image:9",
  ]);
  assert.equal(resumed.status(accepted.jobId, capability).story.pages[5].narrationUnavailable, true);
  assert.deepEqual(resumed.status(accepted.jobId, capability).progress, { imagesReady: 9, narrationsReady: 8, totalPages: 9 });
});
