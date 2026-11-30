import { artGenerationClaimKey, readArtToken } from "../generation-token.js";

export const NARRATION_MODEL = "gpt-4o-mini-tts";
export const NARRATION_VOICE = "cedar";
export const NARRATION_FORMAT = "mp3";
export const NARRATION_SPEED = 0.92;
export const NARRATION_PAGE_NINE_SPEED = 0.88;
export const NARRATION_PROVIDER_TIMEOUT_MS = 60_000;
export const MAX_NARRATION_AUDIO_BYTES = 4_000_000;
const MAX_NARRATION_INPUT_CHARACTERS = 4_096;

const BEDTIME_INSTRUCTIONS = [
  "Speak as a warm, calm, unhurried bedtime-story narrator for children ages six to nine.",
  "Use gentle expression, clear pronunciation, natural pauses, and subtle character voices without caricature.",
  "Make spooky moments suspenseful but reassuring, never harsh or shouted.",
  "Read only the supplied title and story text; do not add an introduction, commentary, or sound effects.",
].join(" ");

// Every page names its place in the nine-page arc, so the reader can shape
// each one instead of delivering the worst moment and the cozy ending in the
// same register. Directions stay inside the bedtime envelope above: tension is
// carried by pace and hush, never by volume.
const MOOD_DELIVERY = {
  wondrous: "Let quiet amazement open the voice; linger briefly on the surprising detail.",
  uneasy: "Carry a thread of uncertainty with small pauses and gentle curiosity.",
  tense: "Build suspense through restrained pace and precise pauses, never louder volume.",
  hushed: "Speak softly and closely, with clear consonants and a thoughtful pause before the reveal.",
  triumphant: "Let an earned smile and quiet delight lift the voice without shouting.",
  playful: "Use a light smile and a small pause for comic timing, keeping the words clear.",
  curious: "Give discoveries a questioning lift and time for the listener to wonder.",
  calm: "Read in a settled, comfortable voice with room to breathe.",
  purposeful: "Bright-eyed and settled, with quiet anticipation and clear purpose.",
  "wonder-filled": "Let the voice open up with soft amazement, lingering a beat on the first sight of it.",
  "wondrous-uneasy": "Delight with one thread of unease: keep the warmth, but let a hint of curiosity-tinged caution slip in where the clue appears.",
  menacing: "The obstacle arrives: lower and slow the voice a touch for the threat, keeping it storybook-spooky and reassuring, never harsh.",
  worsening: "The obvious plan fails: let a little worry and effort colour the reading, quickening slightly as things slip.",
  frightening: "The worst moment: hushed, close, and slow — suspense through quiet and small pauses, with safety always underneath.",
  determined: "Steady the voice and let quiet courage build from the realisation to the brave second try.",
  relieved: "The turn: ease the tension away mid-page and let relief and a smile arrive in the voice.",
  cozy: "Soften toward a sleepy, contented close in this safe scene.",
};

const PAGE_NINE_INSTRUCTIONS = [
  "For this final page, soften the voice, slow the cadence slightly, let the ending feel safe and settled, and leave a gentle pause after the final sentence.",
].join(" ");

export function narrationInstructions(pageNumber, mood, guide = "", direction = "") {
  const normalizedMood = typeof mood === "string" ? mood.toLowerCase().trim().replace(/[ _]+/gu, "-") : "";
  const moodDirection = MOOD_DELIVERY[normalizedMood]
    ?? normalizedMood.split("-").map((part) => MOOD_DELIVERY[part]).filter(Boolean).join(" ");
  return [
    BEDTIME_INSTRUCTIONS,
    moodDirection,
    typeof guide === "string" && guide.trim() ? `Consistent story performance: ${guide.trim().slice(0, 600)}` : "",
    typeof direction === "string" && direction.trim() ? `This scene's delivery: ${direction.trim().slice(0, 220)}` : "",
    pageNumber === 9 ? PAGE_NINE_INSTRUCTIONS : "",
  ].filter(Boolean).join(" ");
}

class NarrationProviderTimeoutError extends Error {
  constructor() {
    super("The narration provider timed out.");
    this.name = "NarrationProviderTimeoutError";
  }
}

export async function createPageNarrationResponse(request, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const body = await request.json();
    const pageNumber = Number(body?.pageNumber);
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 9) {
      return jsonError("Please choose a valid story page.", 400);
    }
    if (typeof body?.artToken !== "string" || body.artToken.length === 0) {
      return jsonError("This story’s narration pass is missing.", 400);
    }
    if (!options.apiKey) {
      return jsonError("Live narration still needs its private OpenAI connection.", 503);
    }

    const plan = await readArtToken(body.artToken, options.apiKey);
    if (!plan) {
      return jsonError(
        "This story’s narration pass has expired. Browser read-aloud is still available.",
        403,
      );
    }

    const page = plan.pages[pageNumber - 1];
    const title = narrationText(page?.title);
    const text = narrationText(page?.text);
    const input = `${title}.\n\n${text}`;
    if (!title || !text || input.length > MAX_NARRATION_INPUT_CHARACTERS) {
      return jsonError("This page could not be prepared for narration.", 400);
    }

    if (typeof options.claimGeneration === "function") {
      let claim;
      try {
        claim = await options.claimGeneration({
          artToken: artGenerationClaimKey(plan, body.artToken),
          pageNumber,
          tokenExpiresAt: plan.expiresAt,
        });
      } catch (error) {
        console.error(
          "Page-narration spending guard failed",
          error instanceof Error ? error.message : error,
        );
      }
      if (!claim?.ok) return spendingGuardResponse(claim);
    }

    const providerResponse = await fetchNarrationWithTimeout({
      fetchImpl,
      apiKey: options.apiKey,
      input,
      pageNumber,
      mood: page?.mood,
      guide: plan.narrationGuide,
      direction: page?.narrationDirection,
      requestSignal: request.signal,
      timeoutMs: options.providerTimeoutMs ?? NARRATION_PROVIDER_TIMEOUT_MS,
    });

    if (!providerResponse.ok) {
      const providerError = await readProviderError(providerResponse);
      console.error("OpenAI page narration request failed", {
        status: providerResponse.status,
        code: providerError?.code,
        type: providerError?.type,
        requestId: providerResponse.headers.get("x-request-id") ?? undefined,
      });
      return providerFailureResponse(providerResponse, providerError);
    }

    const declaredLength = Number(providerResponse.headers.get("content-length") ?? 0);
    if (declaredLength > MAX_NARRATION_AUDIO_BYTES) {
      return jsonError("This page’s narration came back too large. Try it again.", 502);
    }
    const audio = await providerResponse.arrayBuffer();
    if (audio.byteLength < 100 || audio.byteLength > MAX_NARRATION_AUDIO_BYTES) {
      return jsonError("This page’s narration came back incomplete. Try it again.", 502);
    }

    return new Response(audio, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "Content-Length": String(audio.byteLength),
        "Content-Type": "audio/mpeg",
        "X-Content-Type-Options": "nosniff",
        "X-StoryGen-Page": String(pageNumber),
      },
    });
  } catch (error) {
    if (error instanceof NarrationProviderTimeoutError) {
      return jsonError(
        "This page took too long to narrate. Browser read-aloud is still available.",
        504,
        { "Retry-After": "2" },
      );
    }
    if (request.signal.aborted) {
      return jsonError("Narration was stopped.", 408);
    }
    console.error("Page narration failed", error instanceof Error ? error.message : error);
    return jsonError(
      "Something interrupted this page’s narration. Browser read-aloud is still available.",
      500,
    );
  }
}

export function buildNarrationProviderBody({ input, pageNumber, mood, guide, direction }) {
  return {
    model: NARRATION_MODEL,
    voice: NARRATION_VOICE,
    input,
    instructions: narrationInstructions(pageNumber, mood, guide, direction),
    response_format: NARRATION_FORMAT,
    speed: pageNumber === 9 ? NARRATION_PAGE_NINE_SPEED : NARRATION_SPEED,
  };
}

async function fetchNarrationWithTimeout({
  fetchImpl,
  apiKey,
  input,
  pageNumber,
  mood,
  guide,
  direction,
  requestSignal,
  timeoutMs,
}) {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = () => controller.abort(requestSignal?.reason);
  requestSignal?.addEventListener("abort", forwardAbort, { once: true });
  if (requestSignal?.aborted) forwardAbort();

  let rejectAbort;
  const aborted = new Promise((_, reject) => { rejectAbort = reject; });
  const onAbort = () => rejectAbort(new Error("Narration aborted"));
  controller.signal.addEventListener("abort", onAbort, { once: true });
  if (controller.signal.aborted) onAbort();
  try {
    return await Promise.race([aborted, (async () => {
      const response = await fetchImpl("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(buildNarrationProviderBody({ input, pageNumber, mood, guide, direction })),
        signal: controller.signal,
      });
      if (Number(response.headers.get("content-length")) > MAX_NARRATION_AUDIO_BYTES) {
        await response.body?.cancel();
        return new Response(null, { status: response.status, headers: response.headers });
      }
      const reader = response.body?.getReader();
      const chunks = [];
      let length = 0;
      const cancel = () => { void reader?.cancel().catch(() => undefined); };
      controller.signal.addEventListener("abort", cancel, { once: true });
      try {
        while (reader) {
          if (controller.signal.aborted) throw new Error("Narration aborted");
          const { done, value } = await reader.read();
          if (done) break;
          length += value.byteLength;
          if (length > MAX_NARRATION_AUDIO_BYTES) {
            await reader.cancel();
            return new Response(null, { status: 200, headers: { "content-length": String(length) } });
          }
          chunks.push(value);
        }
      } finally {
        controller.signal.removeEventListener("abort", cancel);
        reader?.releaseLock();
      }
      const bytes = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      return new Response(bytes, { status: response.status, headers: response.headers });
    })()]);
  } catch (error) {
    if (timedOut) throw new NarrationProviderTimeoutError();
    throw error;
  } finally {
    clearTimeout(timeout);
    requestSignal?.removeEventListener("abort", forwardAbort);
    controller.signal.removeEventListener("abort", onAbort);
  }
}

function narrationText(value) {
  return typeof value === "string" ? value.trim() : "";
}

async function readProviderError(response) {
  try {
    const body = await response.json();
    return body?.error && typeof body.error === "object" ? body.error : null;
  } catch {
    return null;
  }
}

function providerFailureResponse(response, error) {
  const retryAfter = response.headers.get("retry-after");
  const retryHeaders = retryAfter ? { "Retry-After": retryAfter } : undefined;
  if (response.status === 429) {
    return jsonError(
      "Live narration is resting to protect the family’s API credits. Browser read-aloud is still available.",
      429,
      retryHeaders,
    );
  }
  if (response.status === 408 || response.status === 504) {
    return jsonError(
      "This page took too long to narrate. Browser read-aloud is still available.",
      504,
      retryHeaders,
    );
  }
  if (response.status >= 500) {
    return jsonError(
      "Live narration is busy just now. Browser read-aloud is still available.",
      503,
      retryHeaders,
    );
  }
  const connectionError = error?.code === "invalid_api_key" || response.status === 401;
  return jsonError(
    connectionError
      ? "Live narration needs its private OpenAI connection checked."
      : "This page could not be narrated live. Browser read-aloud is still available.",
    connectionError ? 503 : 502,
  );
}

function spendingGuardResponse(claim) {
  const status = claim?.status === 429 ? 429 : 503;
  const headers = claim?.retryAfterSeconds
    ? { "Retry-After": String(Math.max(1, Math.ceil(claim.retryAfterSeconds))) }
    : undefined;
  return Response.json(
    {
      error: claim?.error
        || "StoryGen paused live narration to protect the family’s API credits. Browser read-aloud is still available.",
      ...(claim?.reason ? { limitReason: claim.reason } : {}),
      ...(claim?.retryAfterSeconds ? { retryAfterSeconds: claim.retryAfterSeconds } : {}),
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...(headers ?? {}),
      },
    },
  );
}

function jsonError(error, status, extraHeaders) {
  return Response.json(
    { error },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...(extraHeaders ?? {}),
      },
    },
  );
}
