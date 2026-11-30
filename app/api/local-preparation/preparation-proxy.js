const MAX_REQUEST_BYTES = 10_101_000;

export async function proxyLocalPreparation(request, runtime, fetchImpl = fetch) {
  // Public builds have neither the private runtime marker nor bridge secret.
  // Private family bytes must never enter static assets or public storage.
  if (runtime?.STORYGEN2_RUNTIME_KIND !== "private-local"
    || !/^[a-f0-9]{64}$/u.test(runtime.STORYGEN2_PREPARATION_SECRET ?? "")) {
    return errorResponse("Not found.", 404);
  }
  const port = Number(runtime.STORYGEN2_PREPARATION_PORT ?? 3811);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return errorResponse("Private preparation is unavailable.", 503);
  const url = new URL(request.url);
  const headers = { Authorization: `Bearer ${runtime.STORYGEN2_PREPARATION_SECRET}` };
  let target;
  let body;
  if (request.method === "POST") {
    if (request.headers.get("origin") !== url.origin) return errorResponse("StoryGen accepts preparation requests only from this site.", 403);
    if (!/^application\/json\b/iu.test(request.headers.get("content-type") ?? "")) return errorResponse("Send a JSON preparation request.", 415);
    if (Number(request.headers.get("content-length") ?? 0) > MAX_REQUEST_BYTES) return errorResponse("That picture is too large.", 413);
    const reader = request.body?.getReader();
    const chunks = [];
    let length = 0;
    try {
      while (reader) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > MAX_REQUEST_BYTES) { await reader.cancel(); return errorResponse("That picture is too large.", 413); }
        chunks.push(value);
      }
    } finally { reader?.releaseLock(); }
    body = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
    headers["Content-Type"] = "application/json";
    target = "/jobs";
  } else if (request.method === "GET") {
    if (!url.search) target = "/health";
    else {
      const jobId = url.searchParams.get("jobId");
      const capability = url.searchParams.get("capability");
      const media = url.searchParams.get("media");
      if (!/^[a-f0-9]{32}$/u.test(jobId ?? "") || !/^[a-f0-9]{64}$/u.test(capability ?? "")
        || !/^(image|audio)-[1-9]$/u.test(media ?? "")) return errorResponse("Not found.", 404);
      target = `/media?${new URLSearchParams({ jobId, capability, media })}`;
    }
  } else return errorResponse("Not found.", 404);
  try {
    // A submit is a durable handoff: after the body is received, the phone's
    // disconnect must not cancel acceptance on the Mac. This fetch is awaited.
    const result = await fetchImpl(`http://127.0.0.1:${port}${target}`, {
      method: request.method, headers, ...(body ? { body } : {}), signal: AbortSignal.timeout(30_000),
    });
    const outputHeaders = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
    for (const name of ["content-type", "content-length"]) {
      const value = result.headers.get(name);
      if (value) outputHeaders.set(name, value);
    }
    return new Response(result.body, { status: result.status, headers: outputHeaders });
  } catch { return errorResponse("The Mac's preparation service is unavailable. Your submitted request remains saved for recovery.", 503); }
}

function errorResponse(error, status) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
