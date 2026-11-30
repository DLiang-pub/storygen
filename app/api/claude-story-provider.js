// The Claude storyteller behind the story pipeline's provider seam.
//
// The status machine speaks one tiny provider surface: POST /v1/responses to
// launch or run a pass, GET /v1/responses/{id} to poll it, POST .../cancel to
// abandon it. This module implements that surface as a fetch-compatible
// function backed by the Claude API, so the pipeline — tokens, gates, page
// freezing, retries, ledger — runs unchanged while every word of the story is
// written by Claude. Images and narration stay on OpenAI, which keeps painting
// and reading aloud.
//
// Claude has no provider-side background responses, so the worker relays them:
// a launch claims a row in storygen_claude_streams (idempotent on the same
// Idempotency-Key the caller already sends), a waitUntil-driven pump streams
// the response into that row, and polls read the accumulated text back. The
// phone can sleep mid-story exactly as before; the generation lives on the
// mini, which is the app anyway.

const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
export const CLAUDE_STORY_MODEL = "claude-opus-5";
// Streamed rows outlive the 25-minute story pipeline, then expire.
export const CLAUDE_STREAM_TTL_MS = 40 * 60 * 1000;
// Adaptive thinking spends from the same max_tokens ceiling as the story
// itself, so every pass gets headroom on top of its content budget.
const THINKING_HEADROOM_TOKENS = 8_000;
const MAX_OUTPUT_TOKENS = 32_000;
// A pump that has produced nothing terminal after this long is dead; the row
// fails so the pipeline retries instead of polling forever.
const PUMP_DEADLINE_MS = 12 * 60 * 1000;
// Flush accumulated text to D1 at a bounded cadence, not per token.
const PUMP_FLUSH_INTERVAL_MS = 1_000;
const PUMP_FLUSH_MIN_CHARS = 1_500;

const RESPONSES_URL_PATTERN = /^https:\/\/api\.openai\.com\/v1\/responses(?:\/([A-Za-z0-9_-]+))?(?:\/(cancel))?(?:\?.*)?$/u;

/**
 * A drop-in fetchImpl for the story routes. Requests that are not for the
 * provider surface fall through to the real fetch untouched.
 */
export function createClaudeStoryFetch({
  database,
  waitUntil,
  apiKey,
  fetchImpl = fetch,
  now = Date.now,
}) {
  return async (url, init = {}) => {
    const match = RESPONSES_URL_PATTERN.exec(String(url));
    if (!match) return fetchImpl(url, init);
    const [, encodedId, cancel] = match;
    const responseId = encodedId ? decodeURIComponent(encodedId) : null;
    try {
      if (cancel) return await cancelStream({ database, id: responseId, now });
      if (responseId) return await retrieveStream({ database, id: responseId, now });
      const requestBody = JSON.parse(init.body);
      if (requestBody.background) {
        return await launchStream({
          database,
          waitUntil,
          apiKey,
          fetchImpl,
          requestBody,
          claimKey: new Headers(init.headers ?? {}).get("idempotency-key") || crypto.randomUUID(),
          now,
        });
      }
      return await runDirect({ apiKey, fetchImpl, requestBody, signal: init.signal });
    } catch (error) {
      console.error("Claude story provider failed", error instanceof Error ? error.message : error);
      return Response.json(
        { error: { message: "The story engine connection was interrupted.", code: "relay-error" } },
        { status: 503 },
      );
    }
  };
}

// ---------------------------------------------------------------------------
// Request adaptation: the pipeline builds OpenAI-responses-shaped requests;
// Claude receives the same prompts, images, schema, and effort.

export function claudeParamsFromProviderRequest(requestBody) {
  const messages = (requestBody.input ?? []).map((message) => ({
    role: "user",
    content: (message.content ?? []).map((part) => {
      if (part.type === "input_text") return { type: "text", text: part.text };
      if (part.type === "input_image") {
        const image = parseDataUrl(part.image_url);
        if (!image) return null;
        return { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } };
      }
      return null;
    }).filter(Boolean),
  }));
  const requested = Number.isFinite(requestBody.max_output_tokens)
    ? requestBody.max_output_tokens
    : 4_000;
  const effort = ["low", "medium", "high"].includes(requestBody.reasoning?.effort)
    ? requestBody.reasoning.effort
    : null;
  const schema = requestBody.text?.format?.schema;
  return {
    model: CLAUDE_STORY_MODEL,
    max_tokens: Math.min(requested + THINKING_HEADROOM_TOKENS, MAX_OUTPUT_TOKENS),
    messages,
    output_config: {
      ...(effort ? { effort } : {}),
      ...(schema ? { format: { type: "json_schema", schema: schemaForClaude(schema) } } : {}),
    },
  };
}

function parseDataUrl(value) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([a-z0-9+/=\s]+)$/iu.exec(value ?? "");
  if (!match) return null;
  return { mediaType: match[1].toLowerCase(), data: match[2].replace(/\s+/gu, "") };
}

// Claude's structured outputs reject length and range keywords the OpenAI
// schemas carry, but the deterministic validators still enforce every one of
// them after parsing — so a silently dropped cap becomes a rejected story.
// Each stripped bound is therefore written into the field's description,
// where constrained generation reads it. The first live story proved this
// matters: twelve fields overshot their caps when the bounds simply vanished.
const UNSUPPORTED_SCHEMA_KEYWORDS = new Set([
  "minItems", "maxItems", "minLength", "maxLength",
  "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum",
  "multipleOf", "pattern",
]);

const RECURSIVE_SCHEMA_KEYWORDS = new Set(["items", "anyOf", "allOf", "oneOf", "$defs", "definitions"]);

export function schemaForClaude(schema) {
  if (Array.isArray(schema)) return schema.map((entry) => schemaForClaude(entry));
  if (!schema || typeof schema !== "object") return schema;
  const cleaned = {};
  const stripped = {};
  for (const [key, value] of Object.entries(schema)) {
    if (UNSUPPORTED_SCHEMA_KEYWORDS.has(key)) {
      stripped[key] = value;
      continue;
    }
    if (key === "properties" && value && typeof value === "object") {
      // Property names are data, not schema keywords: a field could be called
      // "pattern" or "minimum" and must survive untouched.
      cleaned.properties = Object.fromEntries(
        Object.entries(value).map(([name, propertySchema]) => [name, schemaForClaude(propertySchema)]),
      );
      continue;
    }
    cleaned[key] = RECURSIVE_SCHEMA_KEYWORDS.has(key) ? schemaForClaude(value) : value;
  }
  const bounds = describeStrippedBounds(stripped, cleaned.type);
  if (bounds) {
    cleaned.description = typeof cleaned.description === "string" && cleaned.description.length > 0
      ? `${cleaned.description} ${bounds}`
      : bounds;
  }
  return cleaned;
}

function describeStrippedBounds(stripped, type) {
  const unit = type === "array" ? "items" : type === "string" ? "characters" : null;
  const parts = [];
  if (unit) {
    const min = unit === "items" ? stripped.minItems : stripped.minLength;
    const max = unit === "items" ? stripped.maxItems : stripped.maxLength;
    if (Number.isFinite(min) && Number.isFinite(max)) {
      parts.push(min === max ? `Exactly ${min} ${unit}.` : `Between ${min} and ${max} ${unit}.`);
    } else if (Number.isFinite(min)) {
      parts.push(`At least ${min} ${unit}.`);
    } else if (Number.isFinite(max)) {
      parts.push(`At most ${max} ${unit}.`);
    }
  }
  if (Number.isFinite(stripped.minimum)) parts.push(`Minimum ${stripped.minimum}.`);
  if (Number.isFinite(stripped.maximum)) parts.push(`Maximum ${stripped.maximum}.`);
  return parts.join(" ") || null;
}

// ---------------------------------------------------------------------------
// Response adaptation: back into the provider-story shape the pipeline parses.

export function providerStoryFromClaude(id, message) {
  const text = (message.content ?? [])
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("");
  if (message.stop_reason === "refusal") {
    return {
      id,
      status: "completed",
      output: [{
        type: "message",
        content: [{
          type: "refusal",
          refusal: message.stop_details?.explanation || "The storyteller declined this request.",
        }],
      }],
    };
  }
  return {
    id,
    status: message.stop_reason === "max_tokens" ? "incomplete" : "completed",
    output: [{ type: "message", content: [{ type: "output_text", text }] }],
  };
}

function providerErrorResponse(status, message, code) {
  return Response.json(
    { error: { message, code } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

// ---------------------------------------------------------------------------
// Direct passes: classifiers and the retell run inline within a status poll.

async function runDirect({ apiKey, fetchImpl, requestBody, signal }) {
  const params = claudeParamsFromProviderRequest(requestBody);
  const response = await fetchImpl(ANTHROPIC_MESSAGES_URL, {
    method: "POST",
    headers: anthropicHeaders(apiKey),
    body: JSON.stringify(params),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    return providerErrorResponse(
      response.status,
      body?.error?.message ?? "The storyteller returned an error.",
      body?.error?.type ?? "provider-error",
    );
  }
  const message = await response.json();
  return Response.json(providerStoryFromClaude(freshResponseId(), message));
}

function anthropicHeaders(apiKey) {
  return {
    "x-api-key": apiKey,
    "anthropic-version": ANTHROPIC_VERSION,
    "content-type": "application/json",
  };
}

function freshResponseId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  // The pipeline trusts ids matching ^resp_[a-z0-9_-]+; the claude marker keeps
  // relay rows recognisable in diagnostics without widening that contract.
  return `resp_claude_${hex}`;
}

// ---------------------------------------------------------------------------
// Background passes: launch claims a row, the pump streams into it.

async function launchStream({ database, waitUntil, apiKey, fetchImpl, requestBody, claimKey, now }) {
  if (!database || typeof waitUntil !== "function") {
    return providerErrorResponse(503, "The story relay is unavailable.", "relay-unavailable");
  }
  const id = freshResponseId();
  const at = now();
  // A cancelled or failed row must not pin its claim key forever: with plain
  // DO NOTHING, one client cancel or one transient pump failure made every
  // later launch for the same pass return the dead row, and the story went
  // silently unrecoverable. A terminal row is superseded in place; a live one
  // still wins the race exactly as before.
  await database
    .prepare(
      `INSERT INTO storygen_claude_streams (id, claim_key, status, text, error, created_at, updated_at, expires_at)
       VALUES (?, ?, 'queued', '', NULL, ?, ?, ?)
       ON CONFLICT(claim_key) DO UPDATE SET
         id = excluded.id,
         status = 'queued',
         text = '',
         error = NULL,
         created_at = excluded.created_at,
         updated_at = excluded.updated_at,
         expires_at = excluded.expires_at
       WHERE storygen_claude_streams.status IN ('cancelled', 'failed')`,
    )
    .bind(id, claimKey, at, at, at + CLAUDE_STREAM_TTL_MS)
    .run();
  const winner = await database
    .prepare("SELECT id, status FROM storygen_claude_streams WHERE claim_key = ?")
    .bind(claimKey)
    .first();
  if (!winner?.id) {
    return providerErrorResponse(503, "The story relay could not record this pass.", "relay-claim");
  }
  if (winner.id === id) {
    waitUntil(pumpStream({ database, apiKey, fetchImpl, id, requestBody, now }));
    // Expired relay rows ride out with the launch that replaces them.
    waitUntil(
      database
        .prepare("DELETE FROM storygen_claude_streams WHERE expires_at <= ?")
        .bind(at)
        .run()
        .catch(() => undefined),
    );
  }
  // "refusal" is a relay row status, not a response status; retrieveStream
  // reports such a row as completed-with-refusal, and the dedupe path must
  // agree or the caller sees an unfamiliar status and dead-ends the story.
  const dedupedStatus = winner.status === "refusal" ? "completed" : winner.status;
  return Response.json({ id: winner.id, status: winner.id === id ? "queued" : dedupedStatus });
}

async function pumpStream({ database, apiKey, fetchImpl, id, requestBody, now }) {
  const finish = async (status, error = null, text = null) => {
    try {
      await database
        .prepare(
          `UPDATE storygen_claude_streams
           SET status = ?, error = ?, updated_at = ?${text === null ? "" : ", text = ?"}
           WHERE id = ? AND status IN ('queued', 'in_progress')`,
        )
        .bind(...(text === null ? [status, error, now(), id] : [status, error, now(), text, id]))
        .run();
    } catch (updateError) {
      console.error("Claude relay finish failed", updateError instanceof Error ? updateError.message : updateError);
    }
  };
  try {
    const params = claudeParamsFromProviderRequest(requestBody);
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), PUMP_DEADLINE_MS);
    try {
      const response = await fetchImpl(ANTHROPIC_MESSAGES_URL, {
        method: "POST",
        headers: { ...anthropicHeaders(apiKey), Accept: "text/event-stream" },
        body: JSON.stringify({ ...params, stream: true }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        const retryable = response.status === 429 || response.status >= 500;
        console.error("Claude story stream rejected", response.status, body?.error?.type ?? "provider-error");
        await finish("failed", body?.error?.message ?? `The storyteller rejected this pass (${response.status}).${retryable ? " Please try again." : ""}`);
        return;
      }
      const outcome = await consumeClaudeEventStream(response.body, {
        onFlush: async (text) => {
          const updated = await database
            .prepare(
              `UPDATE storygen_claude_streams
               SET status = 'in_progress', text = ?, updated_at = ?
               WHERE id = ? AND status IN ('queued', 'in_progress')`,
            )
            .bind(text, now(), id)
            .run();
          // A cancelled row stops matching; the pump stops paying for it.
          if ((updated?.meta?.changes ?? updated?.changes ?? 1) === 0) {
            controller.abort();
            return false;
          }
          return true;
        },
        flushIntervalMs: PUMP_FLUSH_INTERVAL_MS,
        flushMinChars: PUMP_FLUSH_MIN_CHARS,
        now,
      });
      if (outcome.kind === "cancelled") return;
      if (outcome.kind === "error") {
        await finish("failed", outcome.message, outcome.text);
        return;
      }
      if (outcome.stopReason === "refusal") {
        await finish("refusal", outcome.refusal || "The storyteller declined this request.", outcome.text);
        return;
      }
      await finish(outcome.stopReason === "max_tokens" ? "incomplete" : "completed", null, outcome.text);
    } finally {
      clearTimeout(deadline);
    }
  } catch (error) {
    const aborted = error?.name === "AbortError";
    console.error("Claude story stream pump failed", aborted ? "deadline or cancel" : error instanceof Error ? error.message : error);
    await finish("failed", aborted
      ? "The storyteller took too long on this pass. Please try again."
      : "The storyteller connection was interrupted. Please try again.");
  }
}

/**
 * Reads an Anthropic messages SSE stream, accumulating text deltas and
 * flushing them through onFlush. Returns the terminal outcome.
 */
export async function consumeClaudeEventStream(stream, {
  onFlush,
  flushIntervalMs = PUMP_FLUSH_INTERVAL_MS,
  flushMinChars = PUMP_FLUSH_MIN_CHARS,
  now = Date.now,
}) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  let text = "";
  let flushedLength = 0;
  let lastFlushAt = now();
  let stopReason = null;
  let refusal = null;
  let errorMessage = null;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (value) buffered += decoder.decode(value, { stream: true });
      const events = buffered.split("\n\n");
      buffered = done ? "" : events.pop() ?? "";
      for (const rawEvent of events) {
        const dataLines = rawEvent
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim());
        if (dataLines.length === 0) continue;
        let event;
        try {
          event = JSON.parse(dataLines.join(""));
        } catch {
          continue;
        }
        if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
          text += event.delta.text ?? "";
        } else if (event.type === "message_delta") {
          stopReason = event.delta?.stop_reason ?? stopReason;
          refusal = event.delta?.stop_details?.explanation ?? refusal;
        } else if (event.type === "error") {
          errorMessage = event.error?.message ?? "The storyteller reported a stream error.";
        }
      }
      const flushDue = text.length - flushedLength >= flushMinChars
        || (text.length > flushedLength && now() - lastFlushAt >= flushIntervalMs);
      if (!done && flushDue && typeof onFlush === "function") {
        const keepGoing = await onFlush(text);
        flushedLength = text.length;
        lastFlushAt = now();
        if (keepGoing === false) return { kind: "cancelled", text };
      }
      if (done) break;
    }
  } finally {
    try { reader.releaseLock(); } catch { /* Already released. */ }
  }
  if (errorMessage) return { kind: "error", message: errorMessage, text };
  return { kind: "done", stopReason, refusal, text };
}

// ---------------------------------------------------------------------------
// Polling and cancelling relayed passes.

async function retrieveStream({ database, id, now }) {
  if (!database) return providerErrorResponse(503, "The story relay is unavailable.", "relay-unavailable");
  const row = await database
    .prepare("SELECT id, status, text, error, expires_at AS expiresAt FROM storygen_claude_streams WHERE id = ?")
    .bind(id)
    .first();
  if (!row?.id || row.expiresAt <= now()) {
    return providerErrorResponse(404, "This story pass has expired.", "relay-expired");
  }
  if (row.status === "failed") {
    return Response.json({ id: row.id, status: "failed", error: { message: row.error ?? "The storyteller failed this pass.", code: "provider-error" } });
  }
  if (row.status === "refusal") {
    return Response.json({
      id: row.id,
      status: "completed",
      output: [{ type: "message", content: [{ type: "refusal", refusal: row.error ?? "The storyteller declined this request." }] }],
    });
  }
  return Response.json({
    id: row.id,
    status: row.status,
    // In-flight rows expose their accumulated text so the streamed-prose path
    // can freeze early pages exactly as it did from provider event slices.
    output: [{ type: "message", content: [{ type: "output_text", text: row.text ?? "" }] }],
  });
}

async function cancelStream({ database, id, now }) {
  if (!database) return providerErrorResponse(503, "The story relay is unavailable.", "relay-unavailable");
  await database
    .prepare(
      "UPDATE storygen_claude_streams SET status = 'cancelled', updated_at = ? WHERE id = ? AND status IN ('queued', 'in_progress')",
    )
    .bind(now(), id)
    .run();
  return Response.json({ id, status: "cancelled" });
}
