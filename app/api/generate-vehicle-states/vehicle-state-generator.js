import { createArtworkContinuationToken, readArtworkContinuationToken } from "../artwork-continuation.js";
import { normalizeStoryDesign } from "../../story-design.js";
import { STORY_IMAGE_MODEL, STORY_IMAGE_COMPLEXITY, STORY_IMAGE_QUALITY } from "../image-rendering.js";
import { readImageResult } from "../image-result.js";
import {
  artGenerationClaimKey,
  createVehicleStateToken,
  drawingMatchesToken,
  readArtToken,
  vehicleStateTimelineFromStory,
} from "../generation-token.js";

export const VEHICLE_STATE_MODEL = STORY_IMAGE_MODEL;
export const VEHICLE_STATE_ORDER = Object.freeze([
  "built",
  "damaged",
  "upgraded",
  "night-lit",
]);

const PROVIDER_DEADLINE_MS = 130_000;
const PROVIDER_ATTEMPTS = 2;
const MAX_REFERENCE_BYTES = 2_000_000;
const MAX_IMAGE_DATA_URL_LENGTH = 6_500_000;

export async function createVehicleStatesResponse(request, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const body = await request.json();
    if (!isSupportedImage(body?.drawingDataUrl)) {
      return Response.json(
        { error: "The vehicle painter needs the uploaded creation." },
        { status: 400 },
      );
    }

    if (!options.apiKey) {
      return Response.json(
        { error: "Live vehicle artwork still needs its private OpenAI connection." },
        { status: 503 },
      );
    }

    const continuation = body.continuationToken && options.allowArtworkContinuation === true
      ? await readArtworkContinuationToken(body.continuationToken, { body, scope: "vehicle-states" }, options.apiKey) : null;
    if (body.continuationToken !== undefined && !continuation) {
      return Response.json({ error: "This picture continuation could not be verified." }, { status: 403 });
    }

    const plan = await readArtToken(body.artToken, options.apiKey);
    if (!plan || !(await drawingMatchesToken(body.drawingDataUrl, plan.drawingDigest))) {
      return Response.json(
        { error: "This story’s private art pass expired. Make the story again." },
        { status: 403 },
      );
    }
    if (plan.version === 3 && plan.kind === "narration") {
      return Response.json(
        { error: "This pass reads stories aloud; it cannot paint vehicle states." },
        { status: 403 },
      );
    }
    if (plan.creationType !== "VEHICLE") {
      return Response.json(
        { error: "Vehicle state plates are only available for creations classified as vehicles." },
        { status: 403 },
      );
    }
    if (plan.scenePlanVersion === 1 && plan.vehicleStatesRequired === false) {
      return Response.json(
        { error: "This story keeps the vehicle unchanged and does not need a state sheet." },
        { status: 409 },
      );
    }

    if (typeof options.loadStyleAnchor !== "function") {
      return Response.json(
        { error: "The vehicle painter’s style reference is unavailable." },
        { status: 503 },
      );
    }
    let styleAnchor;
    try {
      styleAnchor = await options.loadStyleAnchor();
    } catch (error) {
      console.error("Vehicle-state style reference failed to load", error instanceof Error ? error.message : error);
      return Response.json(
        { error: "The vehicle painter’s style reference is unavailable." },
        { status: 503 },
      );
    }
    if (!isCanonicalReference(styleAnchor)) {
      return Response.json(
        { error: "The vehicle painter’s style reference is unavailable." },
        { status: 503 },
      );
    }

    if (!continuation && typeof options.claimGeneration === "function") {
      let claim;
      try {
        claim = await options.claimGeneration({
          artToken: artGenerationClaimKey(plan, body.artToken),
          tokenExpiresAt: plan.expiresAt,
        });
      } catch (error) {
        console.error("Vehicle-state spending guard failed", error instanceof Error ? error.message : error);
      }
      if (!claim?.ok) return spendingGuardResponse(claim);
    }

    const form = new FormData();
    form.append("model", VEHICLE_STATE_MODEL);
    form.append("complexity", STORY_IMAGE_COMPLEXITY);
    form.append("image[]", styleAnchor, "storygen-style-anchor.webp");
    form.append("image[]", dataUrlToBlob(body.drawingDataUrl), "uploaded-vehicle-reference.jpg");
    form.append("prompt", buildVehicleStatePrompt(plan));
    form.append("size", "1536x1024");
    form.append("quality", STORY_IMAGE_QUALITY);
    form.append("output_format", "webp");
    form.append("output_compression", "82");
    form.append("background", "opaque");
    form.append("moderation", "auto");
    form.append("n", "1");
    form.append("stream", "true");
    form.append("partial_images", "1");

    const { response: openAIResponse, body: responseBody } = await fetchOpenAIImageWithRetry({
      fetchImpl,
      form,
      apiKey: options.apiKey,
      maxStartAttempts: continuation?.maxStartAttempts,
      requestSignal: request.signal,
      timeoutMs: options.providerTimeoutMs ?? PROVIDER_DEADLINE_MS,
      randomImpl: options.randomImpl ?? Math.random,
      sleepImpl: options.sleepImpl,
    });

    if (!openAIResponse.ok) {
      console.error("OpenAI vehicle-state image request failed", {
        status: openAIResponse.status,
        code: responseBody.error?.code,
        type: responseBody.error?.type,
        requestId: getProviderRequestId(openAIResponse),
      });
      const pending = options.allowArtworkContinuation === true && responseBody.error?.code === "image_job_pending"
        && [1, 2].includes(responseBody.error?.continuationStartAttempts);
      const continuationToken = pending ? await createArtworkContinuationToken({ body, scope: "vehicle-states",
        maxStartAttempts: responseBody.error.continuationStartAttempts,
        expiresAt: Math.min(plan.expiresAt, Date.now() + 600_000) }, options.apiKey) : null;
      return Response.json(
        { error: getOpenAIUserMessage(openAIResponse.status, responseBody.error),
          ...(continuationToken ? { artworkPending: true, continuationToken } : {}),
          ...(["image_job_pending", "image_start_retryable"].includes(responseBody.error?.code) ? { retryableArtwork: true } : {}) },
        { status: openAIResponse.status === 429 ? 429 : 502 },
      );
    }

    const imageBase64 = responseBody.data?.[0]?.b64_json;
    if (!isWebpBase64(imageBase64)) {
      return Response.json(
        { error: "The vehicle state sheet came back incomplete. Try painting it again." },
        { status: 502 },
      );
    }

    const imageDataUrl = `data:image/webp;base64,${imageBase64}`;
    const vehicleStateToken = await createVehicleStateToken({
      artToken: body.artToken,
      imageDataUrl,
    }, options.apiKey);
    return Response.json(
      { imageDataUrl, vehicleStateToken },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof ProviderTimeoutError) {
      return Response.json(
        { error: "The vehicle states took too long to paint. Please try again.", retryableArtwork: true },
        { status: 504 },
      );
    }
    console.error("Vehicle-state generation failed", error instanceof Error ? error.message : error);
    return Response.json(
      { error: "Something interrupted the vehicle artwork. Please try again." },
      { status: 500 },
    );
  }
}

export function buildVehicleStatePrompt(plan) {
  if (plan.scenePlanVersion === 1 && plan.pages?.every((page) => page.scene)) {
    return buildSceneVehicleStatePrompt(plan);
  }
  const intensity = normalizeIntensity(plan.intensity);
  const creationName = cleanText(plan.creationName, 90) || "Sam’s vehicle";
  const drawingHint = cleanText(plan.drawingHint, 120);
  const drawingSummary = cleanText(plan.drawingSummary, 360);
  const visualBible = normalizeStoryDesign(plan.storyDesign) ? "" : cleanText(plan.visualBible, 1_200);
  const costOfFailure = cleanText(plan.costOfFailure, 320);
  const lastingConsequence = cleanText(plan.lastingConsequence, 420);
  const timeline = vehicleStateTimelineFromStory(plan);
  const physicalFeatures = uniqueFeatures(plan.physicalFeatures, plan.creationDescriptors);
  const featureLines = physicalFeatures.length > 0
    ? physicalFeatures.map((feature) => `- ${feature}`).join("\n")
    : "- Preserve every recognizable shape, color block, wheel, window, and distinctive part from reference image 2.";

  return `Create one production vehicle-state sheet for the original child-built vehicle “${creationName}”.

REFERENCE PRIORITY
- Reference image 1 is StoryGen’s definitive picture-book style anchor. Match only its watercolor-and-colored-pencil rendering language, cream-paper texture, rounded geometry, linework, palette handling, and warm child-safe finish. Do not copy its depicted objects or composition.
- Reference image 2 is the authoritative uploaded vehicle. Preserve its identity exactly: silhouette, proportions, wheel or support count, color blocks, windows, attachments, distinctive handmade asymmetry, and the physical features listed below.
${drawingHint ? `- The parent’s authoritative label is “${drawingHint}”.` : "- No parent label was supplied; use the signed creation identity."}

SIGNED VEHICLE IDENTITY
- Creation summary: ${drawingSummary || creationName}.
${featureLines}
${visualBible ? `- Binding visual bible: ${visualBible}` : ""}

STORY PRESSURE AND DAMAGE CONTINUITY
- Intensity: ${intensity}.
${costOfFailure ? `- Named cost of failure: ${costOfFailure}` : "- No separate cost-of-failure field is present on this legacy art pass."}
${lastingConsequence ? `- Signed lasting consequence: ${lastingConsequence}` : "- No separate lasting-consequence field is present on this legacy art pass."}
- The first visible damage is locked to page ${timeline.damageFirstVisiblePage}. Its exact drawable action is: ${timeline.damageAction || "the page-5 failed attempt causes the vehicle damage"}.
- The successful field workaround first becomes visible on page ${timeline.upgradeFirstVisiblePage}. Sam's exact locked action is: ${timeline.upgradeAction || "the page-8 decisive action makes the workaround work"}.
- Never show damage in BUILT or a completed workaround in DAMAGED. Once a part is bent, cracked, lost, or left behind, preserve that exact condition through UPGRADED beginning on page ${timeline.upgradeFirstVisiblePage}; NIGHT-LIT may show a repair only when the signed ending explicitly permits it, and must never magically restore the signed lasting consequence.

EXACT SHEET LAYOUT
- Landscape 1536×1024 canvas, split into a precise borderless 2×2 grid of four equal scenes.
- The vertical seam is exactly at the horizontal midpoint and the horizontal seam exactly at the vertical midpoint.
- No outer border, gutter, divider line, caption, label, number, or panel frame.
- Keep every vehicle fully inside its own quadrant. Nothing may cross a midpoint seam.
- Fixed semantic order: TOP-LEFT BUILT; TOP-RIGHT DAMAGED; BOTTOM-LEFT UPGRADED; BOTTOM-RIGHT NIGHT-LIT.
- Use the same clean three-quarter side view, apparent scale, camera height, and neutral workshop-floor setting in every quadrant so exact midpoint crops compare clearly.

FOUR LOCKED STATES
${vehicleStateRules(intensity, lastingConsequence, timeline)}

CONSISTENCY AND EXCLUSIONS
- This is one vehicle shown four times, never four variants. Wheel count, body proportions, main colors, cabin, distinctive parts, handmade quirks, and rendering style remain identical except for the named state change.
- Vehicle only. No Sam, people, drivers, passengers, characters, faces, animals, creatures, villains, supporting cast, crowds, silhouettes, or reflected figures.
- No readable text, letters, numbers, logos, brands, trademarks, license plates, watermarks, UI, photorealism, product photography, character-sheet annotations, or copyrighted designs.
- Original non-branded picture-book design. Child-safe wear only.`;
}

function buildSceneVehicleStatePrompt(plan) {
  const creationName = cleanText(plan.creationName, 90) || "Sam’s vehicle";
  const features = uniqueFeatures(plan.physicalFeatures, plan.creationDescriptors);
  const states = plan.pages.map((page, index) => ({ pageNumber: index + 1, ...page.scene }));
  const damaged = states.find((scene) => scene.vehicleState === "damaged");
  const adapted = states.find((scene) => scene.vehicleState === "adapted");
  const final = states.at(-1);
  const describe = (scene) => !scene || scene.vehicleState === "unchanged"
    ? "Identical to the uploaded build, with no damage, repairs, additions or upgrades."
    : `Page ${scene.pageNumber}, ${scene.vehicleState}: ${cleanText(scene.vehicleChange, 420)}. Preserve all prior declared changes unless this scene explicitly repairs or removes them.`;
  return `Create one vehicle continuity sheet for the original child-built vehicle “${creationName}”.

REFERENCE PRIORITY
- Reference image 1 is StoryGen’s definitive picture-book style anchor. Match its watercolor-and-colored-pencil rendering, warm paper and handmade finish; copy no depicted objects or composition.
- Reference image 2 is the authoritative uploaded vehicle. Preserve its silhouette, proportions, wheel or support count, color blocks, windows, attachments and handmade asymmetry.
${plan.drawingHint ? `- The parent's authoritative label is “${cleanText(plan.drawingHint, 120)}”.` : ""}
- Creation summary: ${cleanText(plan.drawingSummary, 360) || creationName}.
${features.map((feature) => `- ${feature}`).join("\n")}
${!normalizeStoryDesign(plan.storyDesign) && plan.visualBible ? `- Base visual continuity: ${cleanText(plan.visualBible, 1_200)}` : ""}

ACTUAL VEHICLE CONTINUITY
- The signed scenes below are the entire state history. A state change happens only when declared; page numbers do not imply damage, an upgrade or night lighting.
${states.map((scene) => `- Page ${scene.pageNumber}: ${scene.vehicleState}. ${scene.vehicleState === "unchanged" ? "Original uploaded build, unchanged." : cleanText(scene.vehicleChange, 420)} Cause/action: ${cleanText(scene.action, 500)}`).join("\n")}
- Never invent a dent, bent part, missing piece, repair, added device or illumination merely to make these views different. If a state does not occur, its quadrant repeats the original build.

EXACT SHEET LAYOUT
- Landscape 1536×1024 canvas split into a borderless 2×2 grid of four equal scenes, with seams exactly at each midpoint.
- Fixed order: TOP-LEFT BUILT; TOP-RIGHT FIRST DAMAGED OR BUILT; BOTTOM-LEFT FIRST ADAPTED OR BUILT; BOTTOM-RIGHT FINAL.
- No border, gutter, divider, caption, label, number or panel frame. Keep each complete vehicle inside its own quadrant.
- Use the same clean three-quarter side view, scale, camera height and neutral floor in every quadrant. The first three views use neutral lighting so the design is clear.

FOUR REFERENCE VIEWS
1. TOP-LEFT BUILT: the original uploaded vehicle, unchanged.
2. TOP-RIGHT: ${describe(damaged)}
3. BOTTOM-LEFT: ${describe(adapted)}
4. BOTTOM-RIGHT FINAL: ${describe(final)} Time of day: ${final?.timeOfDay ?? "day"}. Lighting: ${cleanText(final?.lighting, 240)}. Do not add night lights unless the signed final scene calls for them.

CONSISTENCY AND EXCLUSIONS
- These are the same vehicle. Every change must be explained by the signed scene history, with no replacement design or magical restoration.
- Vehicle only. No Sam, people, drivers, passengers, characters, faces, animals, creatures, villains, crowds, silhouettes or reflected figures.
- No readable text, letters, numbers, logos, brands, trademarks, license plates, watermarks, UI, photorealism, product photography or copyrighted designs.
- Original non-branded picture-book art; child-safe wear only.`;
}

function vehicleStateRules(intensity, lastingConsequence, timeline) {
  const damagedThroughPage = timeline.upgradeFirstVisiblePage - 1;
  const upgradedPageRange = timeline.upgradeFirstVisiblePage === 8
    ? "Page 8"
    : `Pages ${timeline.upgradeFirstVisiblePage}–8`;
  if (intensity === "MILD") {
    return `1. TOP-LEFT — BUILT (pages 1–${timeline.damageFirstVisiblePage - 1}): the vehicle freshly completed, clean, fully functional, and closest to the uploaded build. No upgrades and no damage.
2. TOP-RIGHT — DAMAGED (pages ${timeline.damageFirstVisiblePage}–${damagedThroughPage}): exactly the same vehicle after the locked damage-causing action above, a mild, repairable adventure problem. Show one loose or bent distinctive part, a scuff, and a tired light or low-power cue. Preserve all core pieces. No crash, fire, shattered glass, dangerous debris, or implied injury.
3. BOTTOM-LEFT — UPGRADED (page ${timeline.upgradeFirstVisiblePage}): the same vehicle fully repaired where the story permits after Sam's locked successful action, then given one useful, believable enhancement that grows from one signed physical feature rather than replacing the design. Keep the original feature recognizable and make the upgrade easy to compare with the built state.
4. BOTTOM-RIGHT — NIGHT-LIT: exactly the upgraded vehicle after dark, with the same enhancement and silhouette, its own lamps or safe edge lights glowing warmly. Keep body colors legible in indigo night light; do not turn it into a different vehicle.`;
  }
  const damageLevel = intensity === "THRILLING" ? "serious-looking but survivable" : "clear and consequential";
  return `1. TOP-LEFT — BUILT (pages 1–${timeline.damageFirstVisiblePage - 1}): the vehicle freshly completed, clean, fully functional, and closest to the uploaded build. No upgrades and no damage.
2. TOP-RIGHT — DAMAGED (pages ${timeline.damageFirstVisiblePage}–${damagedThroughPage}): exactly the same vehicle after the locked ${damageLevel} adventure impact described above. Show its exact story-relevant failure—a bent attachment, buckled panel, cracked non-glass body piece, missing nonessential part, deep scuff, smoke stain, or near-empty power light—without changing its identity. No active crash, flame, dangerous flying debris, person, blood, or implied severe injury.
3. BOTTOM-LEFT — UPGRADED (page ${timeline.upgradeFirstVisiblePage}): the same damaged vehicle made operational by Sam's locked decisive action through a believable field workaround plus one useful enhancement grown from a signed physical feature. ${upgradedPageRange} still carries every earlier dent, bent piece, crack, missing part, repair strap, and low-resource constraint; build around the damage instead of resetting to pristine condition.
4. BOTTOM-RIGHT — NIGHT-LIT: the same field-upgraded vehicle after physical safety returns, with warm lamps or edge lights and the same recognisable silhouette. ${lastingConsequence ? "Keep the signed lasting consequence and its visible repair scar, absence, or workaround exactly true." : "Keep established repair scars unless the signed final scene explicitly completes an honest repair."} Warm lighting must not turn it into a different or magically restored vehicle.`;
}

function normalizeIntensity(value) {
  return value === "ADVENTURE" || value === "THRILLING" ? value : "MILD";
}

function uniqueFeatures(primary, fallback) {
  const values = Array.isArray(primary) && primary.length > 0 ? primary : fallback;
  if (!Array.isArray(values)) return [];
  return [...new Set(values
    .filter((value) => typeof value === "string")
    .map((value) => cleanText(value, 180))
    .filter(Boolean))].slice(0, 5);
}

function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function isSupportedImage(value) {
  return typeof value === "string"
    && value.length <= MAX_IMAGE_DATA_URL_LENGTH
    && /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=\s]+$/i.test(value);
}

function isCanonicalReference(value) {
  return value instanceof Blob
    && value.size >= 100
    && value.size <= MAX_REFERENCE_BYTES
    && /^(?:image\/(?:jpeg|png|webp))$/i.test(value.type);
}

function dataUrlToBlob(value) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([a-z0-9+/=\s]+)$/i.exec(value);
  if (!match) throw new Error("Unsupported vehicle reference image");
  const binary = atob(match[2].replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: match[1] });
}

function isWebpBase64(value) {
  if (typeof value !== "string" || value.length < 100 || value.length > MAX_IMAGE_DATA_URL_LENGTH) return false;
  try {
    const header = atob(value.slice(0, 32));
    return header.length >= 12
      && header.slice(0, 4) === "RIFF"
      && header.slice(8, 12) === "WEBP";
  } catch {
    return false;
  }
}

function spendingGuardResponse(claim) {
  const status = claim?.status === 429 ? 429 : 503;
  const headers = claim?.retryAfterSeconds
    ? { "Retry-After": String(Math.max(1, Math.ceil(claim.retryAfterSeconds))) }
    : undefined;
  return Response.json(
    {
      error: claim?.error || "StoryGen paused painting to protect the family’s API credits. Please try again shortly.",
      ...(claim?.reason ? { limitReason: claim.reason } : {}),
      ...(claim?.retryAfterSeconds ? { retryAfterSeconds: claim.retryAfterSeconds } : {}),
    },
    { status, ...(headers ? { headers } : {}) },
  );
}

class ProviderTimeoutError extends Error {
  constructor() {
    super("OpenAI vehicle-state request exceeded its server deadline");
    this.name = "ProviderTimeoutError";
  }
}

async function fetchOpenAIImageWithRetry({
  fetchImpl,
  form,
  apiKey,
  maxStartAttempts,
  requestSignal,
  timeoutMs,
  randomImpl,
  sleepImpl,
}) {
  const budgetMs = Math.max(1, Math.min(PROVIDER_DEADLINE_MS, Number(timeoutMs) || PROVIDER_DEADLINE_MS));
  const deadline = Date.now() + budgetMs;

  for (let attempt = 1; attempt <= PROVIDER_ATTEMPTS; attempt += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) throw new ProviderTimeoutError();

    const { response, body } = await fetchJsonWithDeadline(
      fetchImpl,
      "https://api.openai.com/v1/images/edits",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, ...(maxStartAttempts ? { "x-storygen-max-start-attempts": String(maxStartAttempts) } : {}) },
        body: form,
      },
      remainingMs,
      requestSignal,
    );
    if (attempt === PROVIDER_ATTEMPTS || !isRetryableProviderFailure(response.status, body.error)) {
      return { response, body };
    }

    console.warn("Retrying transient OpenAI vehicle-state image failure", {
      attempt,
      status: response.status,
      code: body.error?.code,
      type: body.error?.type,
      requestId: getProviderRequestId(response),
    });
    const remainingAfterResponse = deadline - Date.now();
    if (remainingAfterResponse <= 0) throw new ProviderTimeoutError();
    const jitterMs = 300 + Math.floor(Math.max(0, Math.min(1, randomImpl())) * 500);
    const delayMs = Math.min(jitterMs, Math.max(0, remainingAfterResponse - 1));
    if (delayMs > 0) {
      if (sleepImpl) await sleepImpl(delayMs);
      else await sleepWithSignal(delayMs, requestSignal);
    }
  }

  throw new Error("OpenAI vehicle-state retry loop ended unexpectedly");
}

async function fetchJsonWithDeadline(fetchImpl, url, init, timeoutMs, requestSignal) {
  const controller = new AbortController();
  let timedOut = false;
  const onRequestAbort = () => controller.abort(requestSignal?.reason);
  if (requestSignal?.aborted) onRequestAbort();
  else requestSignal?.addEventListener("abort", onRequestAbort, { once: true });
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal });
    const body = await readImageResult(response);
    return { response, body };
  } catch (error) {
    if (timedOut) throw new ProviderTimeoutError();
    throw error;
  } finally {
    clearTimeout(timeout);
    requestSignal?.removeEventListener("abort", onRequestAbort);
  }
}

function isRetryableProviderFailure(status, error) {
  const classification = `${error?.code ?? ""} ${error?.type ?? ""}`.toLowerCase();
  if (/image_transport_uncertain|image_job_pending|image_start_uncertain|image_start_retryable/u.test(classification)) return false;
  if (/image_generation_user_error|moderation|content_policy|safety|blocked|insufficient_quota|billing|hard_limit/.test(classification)) return false;
  return status === 429 || status >= 500;
}

function getProviderRequestId(response) {
  return response.headers.get("x-request-id") ?? response.headers.get("openai-request-id") ?? undefined;
}

function sleepWithSignal(delayMs, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("Request was cancelled"));
      return;
    }
    const timeout = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      clearTimeout(timeout);
      reject(signal.reason ?? new Error("Request was cancelled"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function getOpenAIUserMessage(status, error) {
  const details = `${error?.code ?? ""} ${error?.type ?? ""} ${error?.message ?? ""}`.toLowerCase();
  if (status === 429 && /quota|billing|credit/.test(details)) {
    return "The OpenAI account has no API credits available. Add billing or API credits, then try again.";
  }
  if (status === 401 || status === 403) {
    return "OpenAI did not allow vehicle artwork. Check the API key and image-model organization access.";
  }
  if (/moderation|safety|blocked/.test(details)) {
    return "StoryGen could not paint these vehicle states safely. Try a different picture or description.";
  }
  if (status === 429) return "The vehicle painter is busy. Please wait a moment and try again.";
  return "The vehicle painter had trouble with this sheet. Please try painting it again.";
}
