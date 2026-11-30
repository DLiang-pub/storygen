import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";

export const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_REQUEST_BYTES = 10_100_000;
const MAX_RESPONSE_BYTES = 16_000_000;
const STORY_RECOVERY_MS = 25 * 60 * 1000;
const MAX_SAFE_POLL_RETRIES = 4;
const TERMINAL = new Set(["complete", "failed", "needs-attention", "cancelled"]);
const ID = /^[a-f0-9]{32}$/u;
const CAPABILITY = /^[a-f0-9]{64}$/u;
const MEDIA = /^(image|audio)-([1-9])$/u;
const hash = (value) => createHash("sha256").update(value).digest("hex");

export class PreparationError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

// Write the checkpoint durably before the next paid operation. A crash after
// provider acceptance but before this commit is deliberately NOT auto-retried.
export async function writeAtomic(filename, value) {
  const temporary = `${filename}.${randomUUID()}.tmp`;
  const handle = await open(temporary, "wx", 0o600);
  try { await handle.writeFile(value); await handle.sync(); }
  finally { await handle.close(); }
  await rename(temporary, filename);
  const directory = await open(path.dirname(filename), "r");
  try { await directory.sync(); } finally { await directory.close(); }
}

export class PreparationManager {
  constructor({ root, origin, bridgeSecret = "", fetchImpl = fetch, now = Date.now, pollMs = 1500, pollRetryMs = 2000, imageConcurrency = 8, artworkRetryMs = 1500, durableImages = false, archiveBook = null, loadRecentAdventures = null }) {
    const parsed = new URL(origin);
    const address = parsed.hostname.split(".").map(Number);
    const numericAddress = /^\d{1,3}(?:\.\d{1,3}){3}$/u.test(parsed.hostname) && address.every((part) => part >= 0 && part <= 255);
    const allowedHost = parsed.hostname === "127.0.0.1"
      || (numericAddress && address[0] === 100 && address[1] >= 64 && address[1] <= 127);
    if (parsed.protocol !== "http:" || !allowedHost || parsed.username || parsed.password
      || parsed.pathname !== "/" || parsed.search || parsed.hash) {
      throw new Error("Preparation may call only the configured loopback or numeric Tailscale StoryGen worker.");
    }
    this.root = root;
    this.archiveBook = archiveBook;
    this.loadRecentAdventures = loadRecentAdventures;
    this.archiving = new Map();
    this.origin = parsed.origin;
    this.bridgeSecret = bridgeSecret;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.pollMs = pollMs;
    this.pollRetryMs = Math.min(10_000, Math.max(0, pollRetryMs));
    // Page one establishes continuity. The remaining eight share that same
    // checked anchor, so none needs to wait for another page to finish. Only
    // one book runs at a time; the image bridge still serializes short starts.
    this.imageConcurrency = Number.isFinite(imageConcurrency)
      ? Math.min(8, Math.max(1, Math.floor(imageConcurrency))) : 8;
    this.artworkRetryMs = Math.min(10_000, Math.max(0, artworkRetryMs));
    this.durableImages = durableImages;
    this.jobs = new Map();
    this.running = new Map();
    this.writeQueues = new Map();
    this.submissions = Promise.resolve();
    this.stopping = false;
  }

  async initialize() {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    for (const entry of await readdir(this.root, { withFileTypes: true })) {
      // Acceptance directories have never been scheduled. A phone can safely
      // replay its saved request after a crash before the final atomic rename.
      if (entry.isDirectory() && /^accepting-[a-f0-9]{32}-[a-f0-9-]{36}$/u.test(entry.name)) {
        await rm(path.join(this.root, entry.name), { recursive: true, force: true });
        continue;
      }
      if (!entry.isDirectory() || !ID.test(entry.name)) continue;
      try {
        const location = path.join(this.root, entry.name, "job.json");
        if ((await stat(location)).size > 6_000_000) continue;
        const job = JSON.parse(await readFile(location, "utf8"));
        if (job.version !== 1 || job.id !== entry.name || !CAPABILITY.test(job.capabilityHash)
          || !Number.isFinite(job.expiresAt) || !job.steps || typeof job.steps !== "object") continue;
        this.jobs.set(job.id, job);
        if (job.review?.originalPlan && ["failed", "needs-attention"].includes(job.status)) {
          this.restoreOriginalDraft(job);
          await this.save(job);
        }
        if (!TERMINAL.has(job.status) && job.status !== "awaiting-review") {
          const uncertain = Object.entries(job.steps).find(([key, step]) => step.state === "inflight" && !key.startsWith("story-") && !key.startsWith("audio-")
            && !(this.durableImages && step.resumable === true));
          for (const [key, step] of Object.entries(job.steps)) {
            if (key.startsWith("audio-") && step.state === "inflight") job.steps[key] = { state: "unavailable", finishedAt: this.now() };
          }
          if (uncertain) {
            job.status = "needs-attention";
            job.error = "Preparation was interrupted during a picture or narration request. Finished pages are saved; that request will not be charged again automatically.";
            job.stage = uncertain[0];
          } else {
            // Story starts and continuation polls carry the existing API's
            // deterministic provider idempotency keys. Media APIs do not.
            for (const [key, step] of Object.entries(job.steps)) {
              if (step.state === "inflight" && (key.startsWith("story-") || (this.durableImages && step.resumable === true))) delete job.steps[key];
            }
            job.status = "queued";
          }
          await this.save(job);
        }
      } catch { /* One damaged private job must not prevent other books opening. */ }
    }
    await this.cleanup();
    this.pump();
  }

  save(job) {
    const previous = this.writeQueues.get(job.id) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(() => writeAtomic(
      path.join(this.root, job.id, "job.json"), JSON.stringify(job),
    ));
    this.writeQueues.set(job.id, next);
    return next;
  }

  async accept(job, input = null) {
    const accepting = path.join(this.root, `accepting-${job.id}-${randomUUID()}`);
    await mkdir(accepting, { mode: 0o700 });
    if (input !== null) await writeAtomic(path.join(accepting, "input.json"), input);
    await writeAtomic(path.join(accepting, "job.json"), JSON.stringify(job));
    await rename(accepting, path.join(this.root, job.id));
    const parent = await open(this.root, "r");
    try { await parent.sync(); } finally { await parent.close(); }
    this.jobs.set(job.id, job);
  }

  async submit({ requestId, capability, storyBody, storyId }) {
    // Serialize acceptance, including duplicate submissions arriving before
    // the first filesystem write has completed.
    const operation = this.submissions.catch(() => undefined).then(async () => {
      if (typeof requestId !== "string" || !/^[a-z0-9_-]{16,160}$/iu.test(requestId)
        || !CAPABILITY.test(capability ?? "") || !storyBody || typeof storyBody !== "object"
        || Array.isArray(storyBody) || storyBody.requestId !== requestId) {
        throw new PreparationError("The private preparation request is incomplete.");
      }
      if (storyBody.reviewBeforePictures !== undefined && typeof storyBody.reviewBeforePictures !== "boolean") throw new PreparationError("Choose whether to review the story first.");
      if (storyId !== undefined && (typeof storyId !== "string" || !/^[a-z0-9_-]{1,160}$/iu.test(storyId))) throw new PreparationError("The book identity is invalid.");
      let input = JSON.stringify(storyBody);
      if (Buffer.byteLength(input) > MAX_REQUEST_BYTES) throw new PreparationError("That picture is too large.", 413);
      const id = hash(requestId).slice(0, 32);
      const fingerprint = hash(canonicalJson(storyBody));
      const existing = this.jobs.get(id);
      if (existing) {
        this.authorize(existing, capability);
        if (existing.inputHash && existing.inputHash !== fingerprint) throw new PreparationError("This request already belongs to another recipe.", 409);
        return this.status(id, capability);
      }
      if (this.loadRecentAdventures && (storyBody.recentAdventures === undefined
        || (Array.isArray(storyBody.recentAdventures) && storyBody.recentAdventures.length <= 20
          && storyBody.recentAdventures.every(entry => entry && typeof entry === "object" && typeof entry.id === "string")))) {
        // Freeze the enriched recipe once, while the replay fingerprint keeps
        // describing the phone's original request. New books/feedback arriving
        // later must not change a paid request that is already in flight.
        try {
          const remembered = await this.loadRecentAdventures();
          const phone = Array.isArray(storyBody.recentAdventures) ? storyBody.recentAdventures : [];
          const history = new Map(phone.map(entry => [entry?.id, entry]));
          for (const entry of remembered) {
            const local = history.get(entry.id);
            history.set(entry.id, { ...entry, ...(local?.feedback ? { feedback: local.feedback } : {}) });
          }
          const recentAdventures = [...history.values()].filter(entry => entry && typeof entry.id === "string")
            .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)).slice(0, 20);
          input = JSON.stringify({ ...storyBody, recentAdventures });
          if (Buffer.byteLength(input) > MAX_REQUEST_BYTES) throw new PreparationError("That picture is too large.", 413);
        } catch (error) {
          if (error instanceof PreparationError) throw error;
          // An unavailable history read must not prevent a new bedtime book.
          input = JSON.stringify(storyBody);
        }
      }
      await this.cleanup();
      if (this.jobs.size >= 32 || [...this.jobs.values()].filter((job) => !TERMINAL.has(job.status)).length >= 4) {
        throw new PreparationError("The Mac is already preparing its saved stories. Let one finish first.", 429);
      }
      const job = { version: 1, id, storyId: storyId ?? `prepared-${id}`, capabilityHash: hash(capability), inputHash: fingerprint,
        createdAt: this.now(), expiresAt: this.now() + RETENTION_MS, status: "queued", stage: "story",
        review: { required: storyBody.reviewBeforePictures === true, revision: 0, simplifyUsed: false, approvedRevision: null },
        steps: {}, media: {}, plan: null, pollNumber: 0 };
      await this.accept(job, input);
      this.pump();
      return this.status(id, capability);
    });
    this.submissions = operation;
    return operation;
  }

  authorize(job, capability) {
    if (!job || !CAPABILITY.test(capability ?? "")
      || !timingSafeEqual(Buffer.from(hash(capability)), Buffer.from(job.capabilityHash))) {
      throw new PreparationError("That private preparation could not be opened.", 404);
    }
    if (job.expiresAt <= this.now()) throw new PreparationError("This Mac preparation copy has expired. Your phone's saved book is unchanged.", 410);
  }

  status(id, capability) {
    const job = this.jobs.get(id);
    this.authorize(job, capability);
    const result = { jobId: job.id, storyId: job.storyId, libraryStatus: job.libraryStatus, capability, status: job.status, stage: job.stage,
      expiresAt: job.expiresAt, error: job.error, canResume: this.canResumeNarrationFailure(job) || this.canResumeApproval(job),
      canRetryArtwork: this.canRetryArtwork(job),
      artworkRetryRevision: job.artworkRetryRevision ?? 0,
      settling: ["failed", "needs-attention"].includes(job.status) && this.running.has(job.id),
      missingPictures: Array.from({ length: 9 }, (_, index) => `image-${index + 1}`).filter((key) => !job.media[key]).length,
      writing: job.plan?.jobToken ? {
        phase: job.plan.generationProgress?.proseAttempts > 1 ? "revising" : "writing",
        attempt: Math.max(1, Math.min(3, Number(job.plan.generationProgress?.proseAttempts) || 1)),
      } : null,
      timings: milestoneTimings(job, this.now()),
      ...(job.review?.required ? { review: { revision: job.review.revision, canSimplify: !job.review.simplifyUsed, message: job.review.message ?? "" } } : {}),
      progress: { imagesReady: Object.keys(job.media).filter((key) => key.startsWith("image-")).length,
        narrationsReady: Object.keys(job.media).filter((key) => key.startsWith("audio-")).length, totalPages: 9 } };
    if (Array.isArray(job.plan?.pages) && job.plan.pages.length === 9 && (job.plan.artToken || job.plan.reviewToken)) {
      const mediaUrl = (media) => `/api/local-preparation?${new URLSearchParams({ jobId: id, capability, media })}`;
      result.story = { ...job.plan,
        ...(job.steps["image-1"]?.result?.pageOneAnchorToken
          ? { pageOneAnchorToken: job.steps["image-1"].result.pageOneAnchorToken } : {}),
        pages: job.plan.pages.map((page, index) => ({ ...page,
        ...(job.media[`image-${index + 1}`] ? { imageUrl: mediaUrl(`image-${index + 1}`) } : {}),
        ...(job.media[`audio-${index + 1}`] ? { narrationUrl: mediaUrl(`audio-${index + 1}`) }
          : job.steps[`audio-${index + 1}`]?.state === "unavailable" ? { narrationUnavailable: true } : {}),
      })) };
    }
    return result;
  }

  canResumeNarrationFailure(job) {
    if (!["needs-attention", "failed"].includes(job.status)
      || this.running.has(job.id) || !Array.isArray(job.plan?.pages) || job.plan.pages.length !== 9
      || !job.plan.artToken || !/^This page took too long to narrate\./u.test(job.error ?? "")) return false;
    let plan;
    try { plan = tokenPayload(job.plan.artToken); } catch { return false; }
    if (!plan || !Number.isFinite(plan.expiresAt) || plan.expiresAt <= this.now()) return false;
    const unfinished = Object.entries(job.steps).filter(([, step]) => step.state === "inflight");
    return unfinished.length > 0 && unfinished.every(([key]) => /^audio-[1-9]$/u.test(key));
  }

  canRetryArtwork(job) {
    if (!["needs-attention", "failed"].includes(job.status) || this.stopping || this.running.has(job.id)
      || job.expiresAt <= this.now() || !Array.isArray(job.plan?.pages) || job.plan.pages.length !== 9) return false;
    let plan;
    try { plan = tokenPayload(job.plan.artToken); } catch { return false; }
    if (!plan || !Number.isFinite(plan.expiresAt) || plan.expiresAt <= this.now()) return false;
    const requiresStates = plan.scenePlanVersion === 1 ? plan.vehicleStatesRequired === true : plan.creationType === "VEHICLE";
    if (requiresStates && !job.steps["vehicle-states"]?.result?.vehicleStateToken) return false;
    if (requiresStates && job.steps["vehicle-states"]?.state !== "done") return false;
    if (Object.entries(job.steps).some(([key, step]) => step.state === "inflight" && !/^(?:image|audio)-[1-9]$/u.test(key))) return false;
    let missing = 0;
    for (let page = 1; page <= 9; page++) {
      const key = `image-${page}`;
      if (job.media[key]) {
        if (job.steps[key]?.state !== "done" || (page === 1 && !job.steps[key]?.result?.pageOneAnchorToken)) return false;
      } else {
        if (job.steps[key] && job.steps[key].state !== "inflight") return false;
        missing++;
      }
    }
    // Later pages must keep their original first-page continuity reference.
    if (!job.media["image-1"] && missing < 9) return false;
    return missing > 0;
  }

  async resume(id, capability, options = {}) {
    const job = this.jobs.get(id);
    this.authorize(job, capability);
    const artworkRetry = options.retryMissingImages === true;
    if (artworkRetry && (!Number.isSafeInteger(options.retryRevision) || options.retryRevision < 0)) {
      throw new PreparationError("Confirm the missing-picture retry again.");
    }
    // Replaying a confirmation after a lost response cannot buy another retry,
    // even if the previous retry has already failed.
    if (artworkRetry && options.retryRevision < (job.artworkRetryRevision ?? 0)) return this.status(id, capability);
    if (artworkRetry && options.retryRevision !== (job.artworkRetryRevision ?? 0)) {
      throw new PreparationError("This retry confirmation is no longer current. Check the saved story again.", 409);
    }
    // A repeated phone request only collects the already resumed job.
    if (["queued", "running", "complete"].includes(job.status)) return this.status(id, capability);
    const approvalRetry = this.canResumeApproval(job);
    if (artworkRetry ? !this.canRetryArtwork(job) : !approvalRetry && !this.canResumeNarrationFailure(job)) {
      throw new PreparationError("This preparation cannot safely resume automatically.", 409);
    }
    if (artworkRetry) {
      job.artworkRetryRevision = (job.artworkRetryRevision ?? 0) + 1;
      for (let page = 1; page <= 9; page++) {
        if (!job.media[`image-${page}`]) {
          delete job.steps[`image-${page}`];
          if (job.artworkWaits) delete job.artworkWaits[page];
        }
        // This confirmation buys only missing pictures, never more narration.
        if (job.steps[`audio-${page}`]?.state !== "done") job.steps[`audio-${page}`] = { state: "unavailable", finishedAt: this.now() };
      }
    }
    if (approvalRetry) delete job.steps["story-authorize"];
    for (const [key, step] of Object.entries(job.steps)) {
      if (key.startsWith("audio-") && step.state === "inflight") job.steps[key] = { state: "unavailable", finishedAt: this.now() };
    }
    job.status = "queued";
    delete job.error;
    await this.save(job);
    this.pump();
    return this.status(id, capability);
  }

  canResumeApproval(job) {
    return ["needs-attention", "failed"].includes(job.status) && !this.running.has(job.id)
      && job.stage === "story-authorize" && job.review?.approvedRevision === job.review?.revision
      && Number.isFinite(job.review?.approvedAt) && this.now() - job.review.approvedAt < 2 * 60 * 60 * 1000
      && Boolean(job.plan?.reviewToken) && !job.plan.artToken
      && Object.keys(job.media).length === 0 && Object.keys(job.steps).every((key) => key.startsWith("story-"));
  }

  async media(id, capability, name) {
    const job = this.jobs.get(id);
    this.authorize(job, capability);
    if (!MEDIA.test(name ?? "") || !job.media[name]) throw new PreparationError("That page is not ready yet.", 404);
    const bytes = await readFile(path.join(this.root, id, `${name}.bin`));
    return { bytes, contentType: job.media[name].contentType };
  }

  async reviewAction(action, id, capability, revision) {
    const operation = this.submissions.catch(() => undefined).then(async () => {
      const job = this.jobs.get(id);
      this.authorize(job, capability);
      if (!job.review?.required || !Number.isInteger(revision) || ![0, 1].includes(revision)) throw new PreparationError("This story has no matching review.", 409);
      if (job.status === "cancelled") throw new PreparationError("This preparation was stopped.", 409);
      if (action === "approve" && job.review.approvedRevision === revision) {
        if (this.canResumeApproval(job)) return this.resume(id, capability);
        return this.status(id, capability);
      }
      if (action === "simplify" && job.review.simplifyUsed && job.review.rewriteFromRevision === revision) return this.status(id, capability);
      if (job.status === "awaiting-review" && this.running.has(id)) await this.running.get(id).promise;
      if (job.status !== "awaiting-review" || job.review.revision !== revision) throw new PreparationError("The draft has changed. Open its latest review first.", 409);
      if (action === "approve") {
        job.review.approvedRevision = revision;
        job.review.approvedAt = this.now();
      } else if (action === "simplify" && !job.review.simplifyUsed) {
        const input = JSON.parse(await readFile(path.join(this.root, id, "input.json"), "utf8"));
        // Cancellation may arrive while the immutable recipe is being read.
        if (job.status !== "awaiting-review") throw new PreparationError("This review has changed.", 409);
        const original = job.plan;
        if (![original?.title, original?.want, original?.synopsis].every((value) => typeof value === "string" && value.trim())) throw new PreparationError("This draft has no complete plot to simplify.", 409);
        job.review.simplifyInput = { requestId: `simplify-${job.id}-1`,
          // Pin the chosen world too when the original recipe said surprise.
          scenario: original.worldId ?? input.scenario,
          simplifyFrom: { title: original.title, want: original.want, synopsis: original.synopsis } };
        job.review.originalPlan = original;
        job.review.simplifyUsed = true;
        job.review.rewriteFromRevision = revision;
        job.review.revision += 1;
        job.plan = null;
        job.pollNumber = 0;
        job.steps = {};
        job.proseCycleStartedAt = this.now();
        delete job.textReadyAt;
      } else throw new PreparationError("This draft has already used its simpler version.", 409);
      job.status = "queued";
      job.stage = action === "approve" ? "approved" : "simplifying";
      delete job.error;
      await this.save(job);
      this.pump();
      return this.status(id, capability);
    });
    this.submissions = operation;
    return operation;
  }

  async cancel(id, capability) {
    const job = this.jobs.get(id);
    this.authorize(job, capability);
    if (job.status === "complete" || job.status === "cancelled") return this.status(id, capability);
    job.status = "cancelled";
    job.error = "Preparation stopped. Finished pages remain available until this Mac copy expires.";
    await this.save(job);
    for (const controller of this.running.get(id)?.controllers ?? []) controller.abort();
    // Stop an existing background story through its signed cancellation API.
    if (job.plan?.jobToken) await this.cancelStoryPass(job.plan.jobToken);
    return this.status(id, capability);
  }

  async cancelRequest(requestId, capability) {
    const operation = this.submissions.catch(() => undefined).then(async () => {
      if (typeof requestId !== "string" || !/^[a-z0-9_-]{16,160}$/iu.test(requestId) || !CAPABILITY.test(capability ?? "")) {
        throw new PreparationError("The cancellation request is incomplete.");
      }
      const id = hash(requestId).slice(0, 32);
      if (this.jobs.has(id)) return this.cancel(id, capability);
      await this.cleanup();
      if (this.jobs.size >= 32) throw new PreparationError("The Mac's private preparation storage is full.", 429);
      // Discard may arrive before a delayed upload. Remember the cancellation
      // without starting a story so that upload cannot later spend credits.
      const job = { version: 1, id, capabilityHash: hash(capability), inputHash: null,
        createdAt: this.now(), expiresAt: this.now() + RETENTION_MS, status: "cancelled", stage: "cancelled",
        error: "Preparation stopped before the story began.", steps: {}, media: {}, plan: null, pollNumber: 0 };
      await this.accept(job);
      return this.status(id, capability);
    });
    this.submissions = operation;
    return operation;
  }

  async cancelStoryPass(jobToken) {
    await this.fetchImpl(`${this.origin}/api/generate-story-status`, { method: "DELETE",
      headers: { "Content-Type": "application/json", Origin: this.origin },
      body: JSON.stringify({ jobToken }), signal: AbortSignal.timeout(5000) }).catch(() => undefined);
  }

  pump() {
    if (this.stopping || this.running.size) return;
    const job = [...this.jobs.values()].find((candidate) => candidate.status === "queued");
    if (!job) return;
    const active = { controllers: new Set(), promise: null };
    this.running.set(job.id, active);
    active.promise = this.run(job).catch(async () => {
      if (job.status !== "cancelled") {
        job.status = "needs-attention";
        job.error = "The Mac could not save preparation progress. Finished pages are kept; no request will be repeated automatically.";
        await this.save(job).catch(() => undefined);
      }
    }).finally(() => { this.running.delete(job.id); this.pump(); });
  }

  checkActive(job) {
    if (this.stopping || TERMINAL.has(job.status)) throw new PreparationError("Preparation stopped.", 409);
    if (job.expiresAt <= this.now()) throw new PreparationError("This preparation has expired.", 410);
  }

  canResumeAfterStop(job) {
    return this.stopping && job.status !== "cancelled"
      && !Object.entries(job.steps).some(([key, step]) => step.state === "inflight" && !key.startsWith("story-") && !key.startsWith("audio-") && !(this.durableImages && step.resumable === true));
  }

  async step(job, key, action, { finishOtherPictures = false, resumable = false } = {}) {
    if (job.steps[key]?.state === "done") return job.steps[key].result;
    if (key.startsWith("audio-") && job.steps[key]?.state === "unavailable") return null;
    this.checkActive(job);
    if (job.steps[key]?.state === "inflight") throw new PreparationError("This request has an uncertain previous result.", 409);
    job.stage = key;
    job.steps[key] = { state: "inflight", startedAt: this.now(), ...(resumable ? { resumable: true } : {}) };
    await this.save(job);
    this.checkActive(job);
    try {
      const result = await action();
      job.steps[key] = { state: "done", result, startedAt: job.steps[key].startedAt, finishedAt: this.now() };
      await this.save(job);
      // Cancellation can win while the story-start response is on its way
      // back. Cancel the newly learned signed pass instead of orphaning it.
      if (job.status === "cancelled" && key.startsWith("story-") && result?.jobToken) {
        await this.cancelStoryPass(result.jobToken);
      }
      return result;
    } catch (error) {
      if (key.startsWith("audio-")) {
        // Audio is optional: keep the book moving, and never repeat an uncertain
        // paid narration. The phone uses its device voice for just this page.
        job.steps[key] = { state: "unavailable", startedAt: job.steps[key].startedAt, finishedAt: this.now() };
        await this.save(job);
        if (this.stopping || job.status === "cancelled") throw error;
        return null;
      }
      if (finishOtherPictures && !this.stopping && job.status === "running") {
        // A failed page must not cancel unrelated pictures or narration that
        // have already been requested. Retain the uncertain checkpoint; never
        // retry this paid request automatically. Continue only unstarted pages.
        job.steps[key].error = error instanceof PreparationError ? error.message : "This picture's connection was interrupted.";
        job.steps[key].failedAt = this.now();
        await this.save(job);
        throw error;
      }
      if (this.canResumeAfterStop(job)) {
        job.status = "queued";
        delete job.error;
      } else if (job.status !== "cancelled") {
        job.status = error instanceof PreparationError && error.status < 500 ? "failed" : "needs-attention";
        job.error = error instanceof PreparationError ? error.message
          : "A preparation request was interrupted. Finished pages are saved; it will not be repeated automatically.";
      }
      await this.save(job);
      throw error;
    }
  }

  async request(job, endpoint, body, audio = false) {
    this.checkActive(job);
    const controller = new AbortController();
    this.running.get(job.id)?.controllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), audio ? 80_000 : 180_000);
    try {
      const response = await this.fetchImpl(`${this.origin}${endpoint}`, {
        method: "POST", headers: { "Content-Type": "application/json", Origin: this.origin,
          ...(endpoint === "/api/approve-story" ? { Authorization: `Bearer ${this.bridgeSecret}` } : {}) },
        body: JSON.stringify(body), signal: controller.signal,
      });
      const bytes = await readBounded(response.body, audio ? 4_000_000 : MAX_RESPONSE_BYTES);
      let value;
      if (!audio || !response.ok) {
        try { value = JSON.parse(bytes.toString("utf8")); } catch { throw new Error("Unreadable provider result."); }
      }
      if (!response.ok) {
        const error = new PreparationError(typeof value?.error === "string" ? value.error.slice(0, 500)
          : "One page could not be prepared. Finished pages are saved.", response.status);
        // A status request can also launch a paid correction. Only an explicit
        // read-only failure marker from the trusted API permits a retry here.
        error.safeToRetry = endpoint === "/api/generate-story-status"
          && value?.retryable === true && value?.safeToRetry === true
          && (response.status === 408 || response.status === 429 || response.status >= 500);
        error.retryableArtwork = ["/api/generate-page-image", "/api/generate-vehicle-states"].includes(endpoint)
          && value?.retryableArtwork === true && [502, 504].includes(response.status);
        error.artworkPending = error.retryableArtwork && value?.artworkPending === true
          && typeof value.continuationToken === "string" && value.continuationToken.length > 0 && value.continuationToken.length <= 3000;
        if (error.artworkPending) error.continuationToken = value.continuationToken;
        throw error;
      }
      if (!audio) return value;
      if (!/^audio\/mpeg\b/iu.test(response.headers.get("content-type") ?? "") || bytes.length < 100) {
        throw new Error("Incomplete narration result.");
      }
      return bytes;
    } finally {
      clearTimeout(timeout);
      this.running.get(job.id)?.controllers.delete(controller);
    }
  }

  async pollStory(job, body) {
    for (let attempt = 0; ; attempt += 1) {
      this.checkActive(job);
      if (this.now() - (job.proseCycleStartedAt ?? job.createdAt) > STORY_RECOVERY_MS) {
        throw new PreparationError("The story engine's recovery pass has expired. Finished pages are saved.", 410);
      }
      try {
        return await this.request(job, "/api/generate-story-status", body);
      } catch (error) {
        if (error?.safeToRetry !== true || attempt >= MAX_SAFE_POLL_RETRIES) throw error;
        this.checkActive(job);
        // Keep the same signed pass and checkpoint. No story start, correction,
        // image, or narration is resubmitted by this retry loop.
        await new Promise((resolve) => setTimeout(resolve, Math.min(10_000, this.pollRetryMs * 2 ** attempt)));
      }
    }
  }

  async storeMedia(job, name, bytes, contentType) {
    await writeAtomic(path.join(this.root, job.id, `${name}.bin`), bytes);
    job.media[name] = { contentType, bytes: bytes.length };
    return job.media[name];
  }

  async requestArtwork(job, pageNumber, body, endpoint = "/api/generate-page-image") {
    // The trusted background bridge marks a pending, acknowledged job. Repeating
    // this exact scene resumes that ID (or reads its completed cache). One lost
    // start acknowledgement may buy one replacement, bounded in the bridge and
    // charged through the normal guards. Refusal/quota/validation never retry.
    job.artworkWaits ??= {};
    const bodyHash = hash(`${endpoint}:${canonicalJson(body)}`);
    if (job.artworkWaits[pageNumber]?.bodyHash !== bodyHash) {
      job.artworkWaits[pageNumber] = { bodyHash, startedAt: this.now(), count: 0 };
    }
    const waiting = job.artworkWaits[pageNumber];
    let attempt = 1;
    for (;;) {
      if (waiting.continuationToken && this.now() - waiting.startedAt >= 10 * 60_000) {
        throw new PreparationError("This picture is still taking too long. Its saved preparation has been kept.", 504);
      }
      try { return await this.request(job, endpoint, { ...body, ...(waiting.continuationToken ? { continuationToken: waiting.continuationToken } : {}) }); }
      catch (error) {
        if (error.artworkPending === true) {
          // A signed receipt resumes a reserved/accepted image job. It cannot
          // authorize another paid start, and must not consume that budget.
          if (waiting.count >= 8 || this.now() - waiting.startedAt >= 10 * 60_000) throw error;
          this.checkActive(job);
          waiting.count++;
          waiting.continuationToken = error.continuationToken;
          job.artworkContinuations = (job.artworkContinuations ?? 0) + 1;
          await this.save(job);
          await new Promise(resolve => setTimeout(resolve, this.artworkRetryMs));
          this.checkActive(job);
          continue;
        }
        delete waiting.continuationToken;
        if (error.retryableArtwork !== true || attempt >= 3 || (job.artworkReconnections ?? 0) >= 9) throw error;
        this.checkActive(job);
        job.artworkReconnections = (job.artworkReconnections ?? 0) + 1;
        job.artworkRecovery = [...(job.artworkRecovery ?? []), { pageNumber, attempt, status: error.status, at: this.now() }];
        await this.save(job);
        await new Promise(resolve => setTimeout(resolve, this.artworkRetryMs * attempt));
        this.checkActive(job);
        attempt++;
      }
    }
  }

  async run(job) {
    job.status = "running";
    await this.save(job);
    const input = { ...JSON.parse(await readFile(path.join(this.root, job.id, "input.json"), "utf8")), ...job.review?.simplifyInput };
    try {
      if (!job.plan) {
        job.plan = await this.step(job, "story-start", () => this.request(job, "/api/generate-story", input));
        await this.save(job);
      }
      while (job.plan?.jobToken && !job.plan?.artToken) {
        this.checkActive(job);
        if (this.now() - (job.proseCycleStartedAt ?? job.createdAt) > STORY_RECOVERY_MS) throw new PreparationError("The story engine's recovery pass has expired. Finished pages are saved.", 410);
        const delay = Math.min(5000, Math.max(this.pollMs, Number(job.plan.retryAfterMs) || 0));
        await new Promise((resolve) => setTimeout(resolve, delay));
        const next = await this.step(job, `story-poll-${job.pollNumber}`, () => this.pollStory(job, {
          jobToken: job.plan.jobToken,
          ...(job.plan.needsDrawingReference ? { drawingDataUrl: input.artReferenceDataUrl ?? input.imageDataUrl } : {}),
        }));
        job.plan = next;
        job.pollNumber += 1;
        // The current signed pass is sufficient; do not retain every old token.
        for (const key of Object.keys(job.steps)) if (key.startsWith("story-") && job.steps[key].state === "done") delete job.steps[key];
        await this.save(job);
      }
      if (!Array.isArray(job.plan?.pages) || job.plan.pages.length !== 9 || !(job.plan.artToken || job.plan.reviewToken)) throw new Error("Incomplete final story.");
      if (!job.textReadyAt) { job.textReadyAt = this.now(); await this.save(job); }
      if (job.review?.required && job.review.approvedRevision !== job.review.revision) {
        this.checkActive(job);
        delete job.review.originalPlan;
        job.status = "awaiting-review";
        job.stage = "review";
        await this.save(job);
        return;
      }
      if (job.plan.reviewToken && !job.plan.artToken) {
        const mediaPasses = await this.step(job, "story-authorize", () => this.request(job, "/api/approve-story", { reviewToken: job.plan.reviewToken, approvedAt: job.review.approvedAt }));
        if (!mediaPasses.artToken || !mediaPasses.narrationToken) throw new Error("Missing approved media passes.");
        job.plan = { ...job.plan, ...mediaPasses };
        await this.save(job);
      }
      const drawingDataUrl = input.artReferenceDataUrl ?? input.imageDataUrl;
      const artToken = job.plan.artToken;
      // Decode only this trusted API's signed payload for scheduling. The
      // downstream media APIs verify the signature and enforce the decision.
      const signedPlan = tokenPayload(artToken);
      const requiresStates = signedPlan.scenePlanVersion === 1
        ? signedPlan.vehicleStatesRequired === true : signedPlan.creationType === "VEHICLE";
      const images = async () => {
        const states = requiresStates ? await this.step(job, "vehicle-states", async () => {
          const result = await this.requestArtwork(job, 0, { artToken, drawingDataUrl, intensity: job.plan.intensity }, "/api/generate-vehicle-states");
          if (typeof result.vehicleStateToken !== "string") throw new Error("Missing state pass.");
          const image = decodeImage(result.imageDataUrl);
          await writeAtomic(path.join(this.root, job.id, "vehicle-states.bin"), image.bytes);
          return { vehicleStateToken: result.vehicleStateToken, contentType: image.contentType };
        }, { resumable: this.durableImages }) : null;
        const stateImage = states ? dataUrl(await readFile(path.join(this.root, job.id, "vehicle-states.bin")), states.contentType) : null;
        const paint = (pageNumber) => this.step(job, `image-${pageNumber}`, async () => {
          const anchor = pageNumber > 1 ? job.steps["image-1"]?.result : null;
          const result = await this.requestArtwork(job, pageNumber, { artToken, pageNumber, intensity: job.plan.intensity,
            ...(drawingDataUrl ? { drawingDataUrl } : {}),
            ...(states ? { vehicleStateDataUrl: stateImage, vehicleStateToken: states.vehicleStateToken } : {}),
            ...(anchor ? { pageOneAnchorToken: anchor.pageOneAnchorToken,
              pageOneAnchorDataUrl: dataUrl(await readFile(path.join(this.root, job.id, "image-1.bin")), job.media["image-1"].contentType) } : {}),
          });
          if (pageNumber === 1 && typeof result.pageOneAnchorToken !== "string") throw new Error("Missing first-page continuity pass.");
          const image = decodeImage(result.imageDataUrl);
          await this.storeMedia(job, `image-${pageNumber}`, image.bytes, image.contentType);
          return { pageOneAnchorToken: result.pageOneAnchorToken ?? null };
        }, { finishOtherPictures: pageNumber > 1, resumable: this.durableImages });
        await paint(1);
        await pool([2, 3, 4, 5, 6, 7, 8, 9], this.imageConcurrency, paint, true);
      };
      const audio = () => pool([1, 2, 3, 4, 5, 6, 7, 8, 9], 2, (pageNumber) => this.step(job, `audio-${pageNumber}`, async () => {
        const bytes = await this.request(job, "/api/generate-page-narration", { artToken: job.plan.narrationToken || artToken, pageNumber }, true);
        return this.storeMedia(job, `audio-${pageNumber}`, bytes, "audio/mpeg");
      }));
      const outcomes = await Promise.allSettled([images(), audio()]);
      const failure = outcomes.find((outcome) => outcome.status === "rejected");
      if (failure) throw failure.reason;
      this.checkActive(job);
      job.status = "complete";
      job.stage = "ready";
      job.completedAt = this.now();
      await this.save(job);
      await this.archive(job);
    } catch (error) {
      if (job.review?.originalPlan && !this.stopping && job.status !== "cancelled") {
        if (job.plan?.jobToken) await this.cancelStoryPass(job.plan.jobToken);
        // The one rewrite failed: keep the reviewed original and never buy
        // another rewrite automatically, including after an uncertain result.
        if (job.status !== "cancelled" && !this.stopping) this.restoreOriginalDraft(job);
      } else if (this.canResumeAfterStop(job)) {
        job.status = "queued";
        delete job.error;
      } else if (!TERMINAL.has(job.status)) {
        job.status = Object.values(job.steps).some((step) => step.failedAt) ? "needs-attention" : "failed";
        job.error = error instanceof PreparationError ? error.message : "The Mac could not finish this story. Finished pages are saved.";
      }
      await this.save(job);
    }
  }

  restoreOriginalDraft(job) {
    job.plan = job.review.originalPlan;
    delete job.review.originalPlan;
    job.review.message = "The simpler version could not be finished. Your original story is still here to review.";
    job.status = "awaiting-review";
    job.stage = "review";
    delete job.error;
  }

  async archive(job) {
    if (!this.archiveBook || job.status !== "complete" || job.libraryStatus === "saved") return;
    if (this.archiving.has(job.id)) return this.archiving.get(job.id);
    const operation = (async () => {
      try {
        const book = await this.archiveBook(job);
        job.storyId = book.id;
        job.libraryStatus = "saved";
      } catch {
        // A disk/backup problem must not turn a readable book into a failed
        // generation. Keep its source media until a later local retry succeeds.
        job.libraryStatus = "pending";
      }
      await this.save(job);
    })();
    this.archiving.set(job.id, operation);
    try { await operation; } finally { this.archiving.delete(job.id); }
  }

  async cleanup() {
    for (const job of this.jobs.values()) {
      if (job.status === "complete" && !this.running.has(job.id)) await this.archive(job);
      if (this.archiveBook && job.status === "complete" && job.libraryStatus !== "saved") {
        if (job.expiresAt <= this.now()) {
          // Retain completed reading material on a backup failure, but still
          // remove the uploaded source photo after the promised seven days.
          const filename = path.join(this.root, job.id, "input.json");
          const input = JSON.parse(await readFile(filename, "utf8"));
          await writeAtomic(filename, JSON.stringify({ scenario: input.scenario, badGuy: input.badGuy, creationId: input.creationId }));
          if (job.review) delete job.review.simplifyInput;
          await this.save(job);
        }
        continue;
      }
      if (job.expiresAt > this.now() || this.running.has(job.id)) continue;
      await rm(path.join(this.root, job.id), { recursive: true, force: true });
      this.jobs.delete(job.id);
      this.writeQueues.delete(job.id);
    }
    // A crash during acceptance can leave a photo with no readable job.json.
    // Such orphaned directories have the same bounded retention as books.
    for (const entry of await readdir(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !ID.test(entry.name) || this.jobs.has(entry.name)) continue;
      const location = path.join(this.root, entry.name);
      if ((await stat(location)).mtimeMs + RETENTION_MS <= this.now()) {
        await rm(location, { recursive: true, force: true });
      }
    }
  }

  async shutdown() {
    this.stopping = true;
    for (const active of this.running.values()) for (const controller of active.controllers) controller.abort();
    await Promise.allSettled([...this.running.values()].map((active) => active.promise));
    await Promise.allSettled(this.archiving.values());
  }
}

function tokenPayload(token) {
  try { return JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8")); }
  catch { throw new Error("Unreadable signed scene plan."); }
}
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}
function milestoneTimings(job, now) {
  const elapsed = (at) => Number.isFinite(at) ? Math.max(0, at - job.createdAt) : null;
  const finished = (key) => job.steps[key]?.state === "done" ? job.steps[key].finishedAt : null;
  const allFinished = (prefix) => {
    const times = Array.from({ length: 9 }, (_, index) => finished(`${prefix}-${index + 1}`));
    return times.every(Number.isFinite) ? Math.max(...times) : null;
  };
  return { elapsedMs: elapsed(now), textReadyMs: elapsed(job.textReadyAt),
    referenceReadyMs: elapsed(finished("vehicle-states")), firstImageReadyMs: elapsed(finished("image-1")),
    allImagesReadyMs: elapsed(allFinished("image")), allAudioReadyMs: elapsed(allFinished("audio")),
    completeMs: elapsed(job.completedAt) };
}
function decodeImage(value) {
  const match = /^data:(image\/(?:png|webp|jpeg));base64,([A-Za-z0-9+/=]+)$/u.exec(value ?? "");
  if (!match) throw new Error("Incomplete image result.");
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length < 100 || bytes.length > 10_000_000) throw new Error("Invalid image size.");
  return { bytes, contentType: match[1] };
}
const dataUrl = (bytes, contentType) => `data:${contentType};base64,${bytes.toString("base64")}`;
async function pool(items, concurrency, action, finishOthers = false) {
  let next = 0;
  const errors = [];
  const results = await Promise.allSettled(Array.from({ length: Math.min(items.length, concurrency) }, async () => {
    while (next < items.length) {
      try { await action(items[next++]); }
      catch (error) {
        if (!finishOthers) throw error;
        errors.push(error);
      }
    }
  }));
  const failure = results.find((result) => result.status === "rejected");
  if (failure) throw failure.reason;
  if (errors.length) throw errors[0];
}
export async function readBounded(stream, limit) {
  if (!stream) return Buffer.alloc(0);
  const chunks = [];
  let length = 0;
  const reader = stream.getReader();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) { await reader.cancel(); throw new PreparationError("The preparation response is too large.", 413); }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, length);
}
