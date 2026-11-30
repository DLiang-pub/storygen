// Only the installed Mac runtime uses its authenticated loopback transport.
// Public builds and non-image requests keep the ordinary provider connection.
const START_LIMIT_HEADER = "x-storygen-max-start-attempts";
export function localImageFetch(runtime, fetchImpl = fetch) {
  const privateLocal = runtime?.STORYGEN2_RUNTIME_KIND === "private-local";
  const secret = runtime?.STORYGEN2_PREPARATION_SECRET;
  const port = Number(runtime?.STORYGEN2_PREPARATION_PORT ?? 3811);
  return async (url, init = {}) => {
    if (!privateLocal || url !== "https://api.openai.com/v1/images/edits") {
      // Internal continuation controls are meaningful only to the authenticated
      // private bridge. They must never leak into a provider/public request.
      const headers = new Headers(init.headers ?? (url instanceof Request ? url.headers : undefined));
      if (!headers.has(START_LIMIT_HEADER)) return fetchImpl(url, init);
      headers.delete(START_LIMIT_HEADER);
      return fetchImpl(url, { ...init, headers });
    }
    if (!/^[a-f0-9]{64}$/u.test(secret ?? "") || !Number.isInteger(port) || port < 1024 || port > 65535) {
      throw new Error("The Mac's private image connection is unavailable.");
    }
    const upload = new Request(url, init);
    // This header is set by the artwork endpoint after verifying its signed
    // continuation, never copied from the phone's incoming HTTP headers.
    const maxStartAttempts = upload.headers.get(START_LIMIT_HEADER);
    if (maxStartAttempts !== null && !["1", "2"].includes(maxStartAttempts)) throw new Error("Invalid private image start limit.");
    return fetchImpl(`http://127.0.0.1:${port}/image-provider`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "X-Storygen-Provider-Authorization": upload.headers.get("authorization"),
        ...(maxStartAttempts !== null ? { "X-Storygen-Max-Start-Attempts": maxStartAttempts } : {}),
        "Content-Type": upload.headers.get("content-type"),
      },
      body: upload.body,
      duplex: "half",
      signal: init.signal,
    });
  };
}
