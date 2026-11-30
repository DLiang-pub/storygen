import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const endpoint = "https://api.openai.com/v1/responses";
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Evaluation uses the same short background acknowledgement as the app.
// A dropped read can be repeated. An uncertain paid POST cannot be repeated.
export async function runBackgroundEvaluation(request, {
  apiKey, checkpointPath, fetchImpl = fetch, sleep = pause, now = Date.now,
  timeoutMs = 45_000, maxPollMs = 15 * 60_000, onProgress = () => {},
}) {
  const body = { ...request, background: true, stream: false };
  const requestHash = createHash("sha256").update(JSON.stringify(body)).digest("hex");
  await mkdir(dirname(checkpointPath), { recursive: true, mode: 0o700 });
  let state;
  try { state = JSON.parse(await readFile(checkpointPath, "utf8")); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  const persist = async () => {
    const temporary = `${checkpointPath}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(state), { mode: 0o600 });
    await rename(temporary, checkpointPath);
  };
  const receive = async (url, method, requestBody) => {
    const response = await fetchImpl(url, { method,
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      ...(requestBody ? { body: JSON.stringify(requestBody) } : {}), signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) {
      await response.body?.cancel();
      throw Object.assign(new Error(`Evaluation API returned HTTP ${response.status}.`), { status: response.status });
    }
    return response.json();
  };
  if (state) {
    if (state.requestHash !== requestHash) throw new Error("This checkpoint belongs to a different request. Keep it and choose a new evaluation output path.");
    if (!/^resp_[a-z0-9_-]+$/iu.test(state.response?.id ?? "")) {
      throw new Error("The paid start has an uncertain outcome. It will not be automatically submitted again.");
    }
  } else {
    state = { version: 1, requestHash, submittedAt: now(), phase: "submitting" };
    // Exclusive creation prevents concurrent evaluators buying the same stage.
    await writeFile(checkpointPath, JSON.stringify(state), { flag: "wx", mode: 0o600 });
    try {
      state.response = await receive(endpoint, "POST", body);
      if (!/^resp_[a-z0-9_-]+$/iu.test(state.response?.id ?? "")) throw new Error("The background start did not return a usable response ID.");
      state.phase = "accepted";
      await persist();
    } catch (error) {
      // The durable submitting marker remains even when no acknowledgement arrives.
      throw new Error(`Background start interrupted (${error.cause?.code ?? error.code ?? error.name}). No paid request was resubmitted.`, { cause: error });
    }
  }
  const deadline = now() + maxPollMs;
  let failures = 0;
  while (["queued", "in_progress"].includes(state.response.status)) {
    if (now() >= deadline) throw new Error("Evaluation is still pending. Its saved response ID can be resumed with the same output path.");
    onProgress(state.response.status);
    await sleep(2_000);
    try {
      const response = await receive(`${endpoint}/${encodeURIComponent(state.response.id)}`, "GET");
      if (response.id !== state.response.id) throw Object.assign(new Error("The provider returned a different response ID."), { status: 409 });
      state.response = response;
      await persist();
      failures = 0;
    } catch (error) {
      const retryable = error.status === undefined || error.status === 408 || error.status === 429 || error.status >= 500;
      if (!retryable || ++failures >= 3) throw new Error("Evaluation checking stopped. The saved response can be resumed without buying another draft.", { cause: error });
      await sleep(failures * 2_000);
    }
  }
  if (state.response.status !== "completed") throw new Error(`Evaluation ended with status ${state.response.status}; no automatic regeneration.`);
  return state.response;
}
