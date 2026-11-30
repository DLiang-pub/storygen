// The Claude storyteller behind the OpenAI-shaped seam: requests convert with
// their images and schemas intact, background passes relay through D1 with one
// pump per claim, and polls read back exactly the provider-story shape the
// pipeline already parses.
import assert from "node:assert/strict";
import test from "node:test";
import {
  claudeParamsFromProviderRequest,
  CLAUDE_STORY_MODEL,
  consumeClaudeEventStream,
  createClaudeStoryFetch,
  providerStoryFromClaude,
  schemaForClaude,
} from "../app/api/claude-story-provider.js";

const RESPONSES_URL = "https://api.openai.com/v1/responses";

class RelayD1 {
  constructor() {
    this.rows = new Map();
  }

  prepare(query) {
    const bindable = (...args) => ({
      run: async () => this.execute(query, args),
      first: async () => this.execute(query, args).row ?? null,
    });
    return { bind: bindable };
  }

  execute(query, args) {
    if (query.startsWith("INSERT INTO storygen_claude_streams")) {
      const [id, claimKey, createdAt, updatedAt, expiresAt] = args;
      if (![...this.rows.values()].some((row) => row.claimKey === claimKey)) {
        this.rows.set(id, { id, claimKey, status: "queued", text: "", error: null, createdAt, updatedAt, expiresAt });
      }
      return { changes: 1 };
    }
    if (query.includes("WHERE claim_key = ?")) {
      const row = [...this.rows.values()].find((entry) => entry.claimKey === args[0]);
      return { row: row ? { id: row.id, status: row.status } : null };
    }
    if (query.startsWith("SELECT id, status, text, error")) {
      const row = this.rows.get(args[0]);
      return { row: row ? { id: row.id, status: row.status, text: row.text, error: row.error, expiresAt: row.expiresAt } : null };
    }
    if (query.startsWith("UPDATE storygen_claude_streams") && query.includes("SET status = 'in_progress'")) {
      const [text, updatedAt, id] = args;
      const row = this.rows.get(id);
      if (!row || !["queued", "in_progress"].includes(row.status)) return { meta: { changes: 0 } };
      Object.assign(row, { status: "in_progress", text, updatedAt });
      return { meta: { changes: 1 } };
    }
    if (query.includes("SET status = 'cancelled'")) {
      const [updatedAt, id] = args;
      const row = this.rows.get(id);
      if (row && ["queued", "in_progress"].includes(row.status)) Object.assign(row, { status: "cancelled", updatedAt });
      return { changes: 1 };
    }
    if (query.startsWith("UPDATE storygen_claude_streams")) {
      const withText = query.includes(", text = ?");
      const [status, error, updatedAt, maybeText, maybeId] = args;
      const id = withText ? maybeId : maybeText;
      const row = this.rows.get(id);
      if (row && ["queued", "in_progress"].includes(row.status)) {
        Object.assign(row, { status, error, updatedAt, ...(withText ? { text: maybeText } : {}) });
      }
      return { changes: 1 };
    }
    if (query.startsWith("DELETE FROM storygen_claude_streams")) {
      for (const [id, row] of [...this.rows]) if (row.expiresAt <= args[0]) this.rows.delete(id);
      return { changes: 1 };
    }
    throw new Error(`Unexpected query: ${query}`);
  }
}

function sse(events) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const event of events) {
        controller.enqueue(encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`));
      }
      controller.close();
    },
  });
}

const outlineLikeRequest = {
  model: "gpt-5.6-terra",
  store: false,
  background: true,
  previous_response_id: "resp_prior",
  reasoning: { effort: "high" },
  max_output_tokens: 9600,
  input: [{
    role: "user",
    content: [
      { type: "input_text", text: "Plan the story." },
      { type: "input_image", image_url: "data:image/jpeg;base64,QUJD", detail: "high" },
    ],
  }],
  text: {
    verbosity: "medium",
    format: {
      type: "json_schema",
      name: "storygen_beat_outline",
      strict: true,
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["pages"],
        properties: {
          pages: { type: "array", minItems: 9, maxItems: 9, items: { type: "string", minLength: 3 } },
        },
      },
    },
  },
};

test("provider requests convert with prompt, drawing, effort, and schema intact", () => {
  const params = claudeParamsFromProviderRequest(outlineLikeRequest);
  assert.equal(params.model, CLAUDE_STORY_MODEL);
  assert.equal(params.messages[0].content[0].text, "Plan the story.");
  assert.deepEqual(params.messages[0].content[1], {
    type: "image",
    source: { type: "base64", media_type: "image/jpeg", data: "QUJD" },
  });
  assert.equal(params.output_config.effort, "high");
  // Thinking spends from max_tokens, so the ceiling gains headroom.
  assert.ok(params.max_tokens > 9600);
  const schema = params.output_config.format.schema;
  assert.equal(schema.properties.pages.minItems, undefined);
  assert.equal(schema.properties.pages.items.minLength, undefined);
  assert.equal(schema.additionalProperties, false);
  // Nothing OpenAI-specific leaks through.
  assert.equal(params.previous_response_id, undefined);
  assert.equal(params.background, undefined);
  assert.equal(params.store, undefined);
});

test("stripped bounds move into descriptions the model still reads", () => {
  // The first live story overshot twelve field caps when the bounds simply
  // vanished; every stripped constraint must survive as words.
  const cleaned = schemaForClaude({
    type: "object",
    additionalProperties: false,
    properties: {
      title: { type: "string", minLength: 1, maxLength: 90, description: "The story title." },
      turn: { type: "string", maxLength: 160 },
      pages: { type: "array", minItems: 9, maxItems: 9, items: { type: "integer", minimum: 1 } },
    },
  });
  assert.deepEqual(cleaned.properties.title, {
    type: "string",
    description: "The story title. Between 1 and 90 characters.",
  });
  assert.deepEqual(cleaned.properties.turn, {
    type: "string",
    description: "At most 160 characters.",
  });
  assert.equal(cleaned.properties.pages.description, "Exactly 9 items.");
  assert.equal(cleaned.properties.pages.minItems, undefined);
  assert.deepEqual(cleaned.properties.pages.items, { type: "integer", description: "Minimum 1." });
});

test("property names that collide with schema keywords survive sanitisation", () => {
  const cleaned = schemaForClaude({
    type: "object",
    properties: {
      pattern: { type: "string" },
      minimum: { type: "integer" },
    },
  });
  assert.deepEqual(Object.keys(cleaned.properties).sort(), ["minimum", "pattern"]);
});

test("a Claude message maps to the provider-story shape the pipeline parses", () => {
  const completed = providerStoryFromClaude("resp_claude_a", {
    stop_reason: "end_turn",
    content: [
      { type: "thinking", thinking: "" },
      { type: "text", text: '{"title":"T"}' },
    ],
  });
  assert.equal(completed.status, "completed");
  assert.equal(completed.output[0].content[0].type, "output_text");
  assert.equal(completed.output[0].content[0].text, '{"title":"T"}');

  assert.equal(providerStoryFromClaude("resp_claude_b", { stop_reason: "max_tokens", content: [] }).status, "incomplete");

  const refused = providerStoryFromClaude("resp_claude_c", {
    stop_reason: "refusal",
    stop_details: { explanation: "Declined." },
    content: [],
  });
  assert.equal(refused.status, "completed");
  assert.equal(refused.output[0].content[0].type, "refusal");
});

test("a direct pass calls Claude once and returns a completed provider story", async () => {
  const anthropicCalls = [];
  const shim = createClaudeStoryFetch({
    database: new RelayD1(),
    waitUntil: () => {},
    apiKey: "sk-ant-test",
    fetchImpl: async (url, init) => {
      anthropicCalls.push({ url, init });
      return Response.json({
        stop_reason: "end_turn",
        content: [{ type: "text", text: '{"ok":true}' }],
      });
    },
  });
  const response = await shim(RESPONSES_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...outlineLikeRequest, background: undefined }),
  });
  const body = await response.json();
  assert.equal(anthropicCalls.length, 1);
  assert.equal(anthropicCalls[0].url, "https://api.anthropic.com/v1/messages");
  assert.equal(anthropicCalls[0].init.headers["x-api-key"], "sk-ant-test");
  assert.equal(body.status, "completed");
  assert.match(body.id, /^resp_claude_[0-9a-f]+$/u);
  assert.equal(body.output[0].content[0].text, '{"ok":true}');
});

test("a background launch claims once, pumps to completion, and polls read it back", async () => {
  const database = new RelayD1();
  const background = [];
  const waitUntil = (promise) => background.push(promise.catch(() => undefined));
  const shim = createClaudeStoryFetch({
    database,
    waitUntil,
    apiKey: "sk-ant-test",
    fetchImpl: async () => new Response(sse([
      { type: "content_block_delta", delta: { type: "text_delta", text: '{"title":' } },
      { type: "content_block_delta", delta: { type: "text_delta", text: '"The Far Light"}' } },
      { type: "message_delta", delta: { stop_reason: "end_turn" } },
      { type: "message_stop" },
    ]), { headers: { "content-type": "text/event-stream" } }),
  });
  const launchInit = {
    method: "POST",
    headers: { "Idempotency-Key": "storygen-prose-start-resp_outline" },
    body: JSON.stringify(outlineLikeRequest),
  };
  const launched = await (await shim(RESPONSES_URL, launchInit)).json();
  assert.match(launched.id, /^resp_claude_[0-9a-f]+$/u);
  assert.equal(launched.status, "queued");

  // The same idempotency key never starts a second paid pass.
  const replayed = await (await shim(RESPONSES_URL, launchInit)).json();
  assert.equal(replayed.id, launched.id);
  await Promise.all(background);
  assert.equal(background.length >= 1, true);

  const retrieved = await (await shim(`${RESPONSES_URL}/${launched.id}`, { method: "GET" })).json();
  assert.equal(retrieved.status, "completed");
  assert.equal(retrieved.output[0].content[0].text, '{"title":"The Far Light"}');
});

test("a cancelled pass stops paying and reports cancelled to the poller", async () => {
  const database = new RelayD1();
  const background = [];
  let aborted = false;
  const shim = createClaudeStoryFetch({
    database,
    waitUntil: (promise) => background.push(promise.catch(() => undefined)),
    apiKey: "sk-ant-test",
    fetchImpl: async (url, init) => {
      init.signal?.addEventListener("abort", () => { aborted = true; });
      // A stream long enough that the pump flushes before it ends.
      const events = [];
      for (let index = 0; index < 40; index += 1) {
        events.push({ type: "content_block_delta", delta: { type: "text_delta", text: "x".repeat(100) } });
      }
      events.push({ type: "message_stop" });
      return new Response(sse(events), { headers: { "content-type": "text/event-stream" } });
    },
  });
  const launched = await (await shim(RESPONSES_URL, {
    method: "POST",
    headers: { "Idempotency-Key": "storygen-prose-start-resp_cancelled" },
    body: JSON.stringify(outlineLikeRequest),
  })).json();
  const cancelled = await (await shim(`${RESPONSES_URL}/${launched.id}/cancel`, { method: "POST" })).json();
  assert.equal(cancelled.status, "cancelled");
  await Promise.all(background);
  assert.equal(aborted, true);
  const row = database.rows.get(launched.id);
  assert.equal(row.status, "cancelled");
});

test("stream failures and refusals surface as terminal provider stories", async () => {
  const database = new RelayD1();
  const background = [];
  const shim = createClaudeStoryFetch({
    database,
    waitUntil: (promise) => background.push(promise.catch(() => undefined)),
    apiKey: "sk-ant-test",
    fetchImpl: async () => new Response(sse([
      { type: "content_block_delta", delta: { type: "text_delta", text: "partial" } },
      { type: "message_delta", delta: { stop_reason: "refusal", stop_details: { explanation: "No." } } },
      { type: "message_stop" },
    ]), { headers: { "content-type": "text/event-stream" } }),
  });
  const launched = await (await shim(RESPONSES_URL, {
    method: "POST",
    headers: { "Idempotency-Key": "storygen-outline-start-refused" },
    body: JSON.stringify(outlineLikeRequest),
  })).json();
  await Promise.all(background);
  const retrieved = await (await shim(`${RESPONSES_URL}/${launched.id}`, { method: "GET" })).json();
  assert.equal(retrieved.status, "completed");
  assert.equal(retrieved.output[0].content[0].type, "refusal");

  // An unknown pass reads as expired, never as someone else's story.
  const missing = await shim(`${RESPONSES_URL}/resp_claude_ffffffff`, { method: "GET" });
  assert.equal(missing.status, 404);
});

test("the event stream consumer flushes accumulated text and honours cancellation", async () => {
  const flushes = [];
  const outcome = await consumeClaudeEventStream(sse([
    { type: "content_block_delta", delta: { type: "text_delta", text: "a".repeat(2_000) } },
    { type: "content_block_delta", delta: { type: "text_delta", text: "b".repeat(2_000) } },
    { type: "message_delta", delta: { stop_reason: "end_turn" } },
    { type: "message_stop" },
  ]), {
    onFlush: async (text) => { flushes.push(text.length); return true; },
    flushMinChars: 1_000,
  });
  assert.equal(outcome.kind, "done");
  assert.equal(outcome.stopReason, "end_turn");
  assert.equal(outcome.text.length, 4_000);
  assert.ok(flushes.length >= 1);

  const stopped = await consumeClaudeEventStream(sse([
    { type: "content_block_delta", delta: { type: "text_delta", text: "c".repeat(2_000) } },
    { type: "content_block_delta", delta: { type: "text_delta", text: "d".repeat(2_000) } },
    { type: "message_stop" },
  ]), {
    onFlush: async () => false,
    flushMinChars: 100,
  });
  assert.equal(stopped.kind, "cancelled");
});
