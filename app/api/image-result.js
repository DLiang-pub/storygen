// Receive image edits as a stream so a long render can return headers and
// progress before the final picture. Never mistake a partial for finished art
// or repeat a paid request after a truncated/uncertain response.
const MAX_RESULT_BYTES = 32_000_000;
const MAX_EVENT_CHARACTERS = 16_000_000;

export async function readImageResult(response) {
  const streaming = /^text\/event-stream\b/iu.test(response.headers.get("content-type") ?? "");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("The image service returned an empty response.");
  const decoder = new TextDecoder();
  let buffer = "";
  let length = 0;
  const readEvent = (event) => {
    const data = event.split(/\r?\n/u).filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart()).join("\n");
    if (!data || data === "[DONE]") return null;
    const value = JSON.parse(data);
    if (value.type === "error" || value.error) throw new Error("The image service interrupted its stream.");
    if (value.type !== "image_edit.completed" && value.type !== "image_generation.completed") return null;
    if (typeof value.b64_json !== "string" || !value.b64_json) throw new Error("The image stream completed without a picture.");
    return { data: [{ b64_json: value.b64_json }], ...(value.usage ? { usage: value.usage } : {}) };
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (value) {
        length += value.byteLength;
        if (length > MAX_RESULT_BYTES) throw new Error("The image response exceeded its size limit.");
        buffer += decoder.decode(value, { stream: true });
      }
      if (done) buffer += decoder.decode();
      if (streaming) {
        let boundary;
        while ((boundary = /\r?\n\r?\n/u.exec(buffer))) {
          const result = readEvent(buffer.slice(0, boundary.index));
          buffer = buffer.slice(boundary.index + boundary[0].length);
          if (result) return result;
        }
        if (buffer.length > MAX_EVENT_CHARACTERS) throw new Error("The image event exceeded its size limit.");
      }
      if (done) break;
    }
    if (!streaming) {
      const result = JSON.parse(buffer);
      return result && typeof result === "object" && !Array.isArray(result) ? result : {};
    }
    // An event is committed only by its blank-line delimiter. A partial, a
    // truncated completed event, or an EOF with no completed event is not art.
    throw new Error("The image connection ended before the finished picture arrived.");
  } finally {
    // Once the completed event arrives, a later disconnect must not discard it.
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
