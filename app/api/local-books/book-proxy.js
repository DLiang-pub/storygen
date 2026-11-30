import { BOOK_MEDIA_REQUEST_LIMIT } from "../../story-book-format.js";

const error = (message, status) => Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
export async function proxyLocalBooks(request, runtime, fetchImpl = fetch) {
  if (runtime?.STORYGEN2_RUNTIME_KIND !== "private-local" || !/^[a-f0-9]{64}$/u.test(runtime.STORYGEN2_PREPARATION_SECRET ?? "")) return error("Not found.", 404);
  const url = new URL(request.url);
  const address = url.hostname.split(".").map(Number);
  const tailscale = /^\d{1,3}(?:\.\d{1,3}){3}$/u.test(url.hostname)
    && address.every((part) => part >= 0 && part <= 255) && address[0] === 100 && address[1] >= 64 && address[1] <= 127;
  if (request.method !== "POST" || !(tailscale || url.hostname === "127.0.0.1" || url.hostname === "[::1]")) return error("Not found.", 404);
  if (request.headers.get("origin") !== url.origin) return error("Open backups from this private StoryGen page.", 403);
  if (!/^application\/json\b/iu.test(request.headers.get("content-type") ?? "")) return error("Send a book request.", 415);
  if (Number(request.headers.get("content-length") ?? 0) > BOOK_MEDIA_REQUEST_LIMIT) return error("That backup item is too large.", 413);
  const port = Number(runtime.STORYGEN2_PREPARATION_PORT ?? 3811);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return error("The Mac library is unavailable.", 503);
  // Transfer one image/clip at a time, streaming through the Worker rather
  // than duplicating a whole book inside its limited memory.
  let length = 0;
  const bounded = request.body?.pipeThrough(new TransformStream({ transform(chunk, controller) {
    length += chunk.byteLength;
    if (length > BOOK_MEDIA_REQUEST_LIMIT) { controller.error(new Error("Backup item too large")); return; }
    controller.enqueue(chunk);
  } }));
  try {
    const result = await fetchImpl(`http://127.0.0.1:${port}/books`, { method: "POST",
      headers: { Authorization: `Bearer ${runtime.STORYGEN2_PREPARATION_SECRET}`, "Content-Type": "application/json" },
      body: bounded, duplex: "half", signal: AbortSignal.timeout(60_000) });
    return new Response(result.body, { status: result.status, headers: { "Content-Type": "application/json",
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" } });
  } catch { return error(length > BOOK_MEDIA_REQUEST_LIMIT ? "That backup item is too large." : "The Mac backup could not be reached. Your phone book is unchanged; try again when connected.", length > BOOK_MEDIA_REQUEST_LIMIT ? 413 : 503); }
}
