import test from "node:test";
import assert from "node:assert/strict";
import { readImageResult } from "../app/api/image-result.js";

const event = (value, separator = "\n") => `event: ${value.type}${separator}data: ${JSON.stringify(value)}${separator}${separator}`;
function streamed(chunks, onCancel = () => {}) {
  return new Response(new ReadableStream({
    pull(controller) {
      if (!chunks.length) { controller.close(); return; }
      const next = chunks.shift();
      if (next instanceof Error) controller.error(next);
      else controller.enqueue(new TextEncoder().encode(next));
    }, cancel: onCancel,
  }), { headers: { "content-type": "text/event-stream" } });
}

test("streamed edits keep only the completed image across arbitrary chunks and CRLF", async () => {
  const source = ": keepalive\r\n\r\n" + event({ type: "image_edit.partial_image", b64_json: "preview" }, "\r\n")
    + event({ type: "image_edit.completed", b64_json: "finished", usage: { total_tokens: 3 } }, "\r\n");
  const chunks = source.match(/.{1,7}/gs);
  assert.deepEqual(await readImageResult(streamed(chunks)), { data: [{ b64_json: "finished" }], usage: { total_tokens: 3 } });
});

test("a finished image survives a later connection failure", async () => {
  const result = await readImageResult(streamed([
    event({ type: "image_edit.completed", b64_json: "finished" }), new Error("Network connection lost"),
  ]));
  assert.equal(result.data[0].b64_json, "finished");
});

test("partials, truncated final events and explicit errors cannot become saved art", async () => {
  for (const source of [
    event({ type: "image_edit.partial_image", b64_json: "preview" }),
    event({ type: "image_edit.completed", b64_json: "finished" }).trimEnd(),
    event({ type: "error", code: "connection_lost" }),
  ]) await assert.rejects(readImageResult(streamed([source])));
  await assert.rejects(readImageResult(streamed([new Error("connection lost")])));
});

test("JSON success and provider failures still work without resubmitting", async () => {
  assert.deepEqual(await readImageResult(Response.json({ data: [{ b64_json: "image" }] })), { data: [{ b64_json: "image" }] });
  assert.deepEqual(await readImageResult(Response.json({ error: { code: "rate_limit" } }, { status: 429 })), { error: { code: "rate_limit" } });
});
