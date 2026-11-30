import assert from "node:assert/strict";
import test from "node:test";
import { createOpenAIStoryFetch, resolveStoryProvider, resolveStoryJobProvider, resolveStoryRequestReasoningEffort, resolveStoryJobReasoningEffort } from "../app/api/story-provider.js";

const RESPONSES = "https://api.openai.com/v1/responses";

test("new stories default to GPT-6 Astra regardless of whether Claude is configured", () => {
  for (const hasClaude of [true, false]) {
    for (const requested of [undefined, null, ""]) assert.equal(resolveStoryProvider(requested, hasClaude), "astra");
    for (const requested of ["sol6", "sol", "astra", "claude", "openai"]) assert.equal(resolveStoryProvider(requested, hasClaude), requested);
    assert.equal(resolveStoryProvider("untrusted-model", hasClaude), null);
  }
});

test("accepted jobs keep their explicit provider and legacy passes retain their original owner", () => {
  for (const storyProvider of ["sol6", "sol", "astra", "claude", "openai"]) {
    for (const responseId of ["resp_claude_example", "resp_openai_example"]) {
      assert.equal(resolveStoryJobProvider({ storyProvider, responseId }), storyProvider);
    }
  }
  assert.equal(resolveStoryJobProvider({ responseId: "resp_claude_abc123" }), "claude");
  assert.equal(resolveStoryJobProvider({ responseId: "resp_abc123", storyProvider: null }), "openai");
  assert.equal(resolveStoryJobProvider({ responseId: "resp_abc123", storyProvider: "unknown" }), null);
  assert.equal(resolveStoryJobProvider(null), null);
});

for (const [writer, writerModel] of [["sol6", "gpt-6-sol"], ["sol", "gpt-5.6-sol"], ["astra", "gpt-6-astra"]]) test(`${writer} writes and repairs at its default effort while safety judges keep their model and effort`, async () => {
  const requests = [];
  const provider = createOpenAIStoryFetch(writer, async (url, init) => { requests.push({ url, init }); return Response.json({ id: "resp_test" }); });
  const passes = [
    ["storygen_full_story", "gpt-5.6-terra", "high"],
    ["storygen_page_repair", "gpt-5.6-terra", "low"],
    ["storygen_story_judge", "gpt-5.6-terra", "medium"],
    ["storygen_early_page_contract", "gpt-5.6-luna", "low"],
  ];
  for (const [name, model, effort] of passes) {
    const headers = { "Idempotency-Key": `stable-${name}` };
    await provider(RESPONSES, { method: "POST", headers, body: JSON.stringify({ model, reasoning: { effort }, max_output_tokens: 12000, background: true, stream: true, store: false, text: { format: { name, strict: true, schema: { type: "object" } } } }) });
  }
  for (let index = 0; index < requests.length; index += 1) {
    const body = JSON.parse(requests[index].init.body);
    assert.equal(body.model, index < 2 ? writerModel : passes[index][1]);
    assert.equal(body.reasoning.effort, index < 2 ? (writer === "sol" ? "medium" : "low") : passes[index][2]);
    assert.equal(body.stream, false);
    assert.equal(body.store, false);
    assert.equal(body.max_output_tokens, 12000);
    assert.equal(body.text.format.strict, true);
    assert.equal(requests[index].init.headers["Idempotency-Key"], `stable-${passes[index][0]}`);
  }
  for (const [url, init] of [[`${RESPONSES}/resp_test`, { method: "GET" }], [`${RESPONSES}/resp_test/cancel`, { method: "POST" }]]) {
    await provider(url, init);
    assert.equal(requests.at(-1).url, url);
    assert.equal(requests.at(-1).init, init, "polling/cancellation remains on the accepted response");
  }
});

test("explicit legacy OpenAI keeps its writer effort", async () => {
  const bodies = [];
  const provider = createOpenAIStoryFetch("openai", async (_url, init) => { bodies.push(JSON.parse(init.body)); return Response.json({ id: "resp_test" }); });
  for (const [name, effort] of [["storygen_full_story", "high"], ["storygen_page_repair", "low"]]) {
    await provider(RESPONSES, { method: "POST", body: JSON.stringify({ model: "gpt-5.6-terra", reasoning: { effort }, text: { format: { name } } }) });
    assert.equal(bodies.at(-1).model, "gpt-5.6-terra");
    assert.equal(bodies.at(-1).reasoning.effort, effort);
  }
});


test("new requests pin light effort and old unacknowledged starts preserve medium", () => {
  assert.equal(resolveStoryRequestReasoningEffort({}), "low");
  assert.equal(resolveStoryRequestReasoningEffort({ storyProvider: "sol6" }), "low");
  assert.equal(resolveStoryJobReasoningEffort({ storyProvider: "sol6", responseId: "resp_sol6" }), "low");
  for (const effort of ["low", "medium"]) {
    assert.equal(resolveStoryRequestReasoningEffort({ storyProvider: "sol6", storyReasoningEffort: effort }), effort);
    assert.equal(resolveStoryJobReasoningEffort({ storyProvider: "sol6", storyReasoningEffort: effort, responseId: "resp_sol6" }), effort);
  }
  assert.equal(resolveStoryRequestReasoningEffort({ storyProvider: "sol6", storyReasoningEffort: "light" }), null);
  for (const storyProvider of ["sol", "astra"]) {
    assert.equal(resolveStoryRequestReasoningEffort({ storyProvider }), "medium");
    assert.equal(resolveStoryRequestReasoningEffort({ storyProvider, storyReasoningEffort: "low" }), "low");
    assert.equal(resolveStoryRequestReasoningEffort({ storyProvider, storyReasoningEffort: "medium" }), "medium");
    assert.equal(resolveStoryRequestReasoningEffort({ storyProvider, storyReasoningEffort: "light" }), null);
    assert.equal(resolveStoryJobReasoningEffort({ storyProvider, responseId: "resp_old" }), "medium");
    assert.equal(resolveStoryJobReasoningEffort({ storyProvider, storyReasoningEffort: "low", responseId: "resp_new" }), "low");
  }
  for (const storyProvider of ["claude", "openai"]) {
    assert.equal(resolveStoryRequestReasoningEffort({ storyProvider }), null);
    assert.equal(resolveStoryRequestReasoningEffort({ storyProvider, storyReasoningEffort: "low" }), null);
    assert.equal(resolveStoryJobReasoningEffort({ storyProvider, responseId: "resp_old" }), null);
  }
});
