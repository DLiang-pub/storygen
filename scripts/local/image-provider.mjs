import { createHash } from "node:crypto";
import { mkdir, readFile, open, readdir, stat, rm } from "node:fs/promises";
import path from "node:path";
import { request as httpsRequest } from "node:https";
import { Readable } from "node:stream";
import { PreparationError, RETENTION_MS, writeAtomic } from "./preparation-manager.mjs";

const ENDPOINT = "https://api.openai.com/v1/responses";
const MAX_UPLOAD_BYTES = 20_000_000;
const MAX_RESPONSE_BYTES = 32_000_000;
const RESPONSE_ID = /^resp_[a-z0-9_-]+$/iu;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// One instance per private sidecar. A provider-acknowledged image survives a
// dropped connection or service restart: identical requests poll the saved ID.
// Accepted jobs never submit again. A missing start acknowledgement permits
// only one replacement, on a new spending-checked request from the Worker.
export class BackgroundImageProvider {
  constructor({ root, fetchImpl = providerFetch, pollMs = 1500, deadlineMs = 120_000, now = Date.now, sleep = pause }) {
    if (!path.isAbsolute(root ?? "")) throw new Error("Private image checkpoint directory is required.");
    Object.assign(this, { root, fetchImpl, pollMs, deadlineMs, now, sleep });
    this.active = new Map();
    this.submissions = Promise.resolve();
  }

  async render(payload, authorization, { maxStartAttempts } = {}) {
    if (maxStartAttempts !== undefined && ![1, 2].includes(maxStartAttempts)) throw new PreparationError("Invalid image continuation.", 400);
    const request = {
      model: "gpt-6-astra", reasoning: { effort: "low" }, max_output_tokens: 4096, max_tool_calls: 1,
      background: true, stream: false, store: false,
      instructions: "Create exactly one illustration with the image tool. Follow the supplied scene instructions and reference order faithfully. Do not add explanatory text.",
      input: [{ role: "user", content: [
        { type: "input_text", text: payload.prompt },
        ...payload.images.map(image => ({ type: "input_image", image_url: image.image_url })),
      ] }],
      tools: [{ type: "image_generation", model: payload.model, action: "edit", quality: payload.quality,
        complexity: payload.complexity, size: payload.size, output_format: payload.output_format,
        output_compression: payload.output_compression, background: payload.background, moderation: payload.moderation }],
      tool_choice: { type: "image_generation" }, parallel_tool_calls: false,
    };
    const key = createHash("sha256").update(authorization).update(JSON.stringify(request)).digest("hex");
    if (this.active.has(key)) return this.active.get(key);
    const operation = this.run(key, request, authorization, maxStartAttempts).finally(() => this.active.delete(key));
    this.active.set(key, operation);
    return operation;
  }

  async cleanup() {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    for (const entry of await readdir(this.root)) {
      if (!/^[a-f0-9]{64}\.json$/u.test(entry) || this.active.has(entry.slice(0, -5))) continue;
      const filename = path.join(this.root, entry);
      if (this.now() - (await stat(filename)).mtimeMs > RETENTION_MS) await rm(filename, { force: true });
    }
  }

  async receive(url, authorization, body, remainingMs) {
    const response = await this.fetchImpl(url, {
      method: body ? "POST" : "GET", headers: { Authorization: authorization, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}), redirect: "error",
      signal: AbortSignal.timeout(Math.max(1, Math.min(body ? 60_000 : 25_000, remainingMs))),
    });
    const chunks = []; let length = 0;
    for await (const chunk of response.body ?? []) {
      length += chunk.length;
      if (length > MAX_RESPONSE_BYTES) throw new Error("The image result is too large.");
      chunks.push(chunk);
    }
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!response.ok) throw Object.assign(new Error("Image provider request failed."), { status: response.status, providerError: value.error });
    return value;
  }

  async run(key, request, authorization, maxStartAttempts) {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const filename = path.join(this.root, `${key}.json`);
    let state;
    try { state = JSON.parse(await readFile(filename, "utf8")); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    // A signed continuation can only revisit the exact previously claimed
    // request. A changed prompt or expired checkpoint cannot buy another job.
    if (!state && maxStartAttempts !== undefined) return providerFailure({ code: "image_resume_missing" });
    const persist = () => writeAtomic(filename, JSON.stringify(state));
    if (state?.result) return { status: 200, body: state.result };
    if (state?.failure) return state.failure;
    const deadline = this.now() + this.deadlineMs;
    if (!state) {
      state = { version: 1, phase: "queued", startAttempts: 0, startedAt: this.now() };
      // The sidecar's process lock and per-key promise prevent concurrent
      // duplicate submissions; the durable intent survives process restarts.
      const handle = await open(filename, "wx", 0o600);
      try { await handle.writeFile(JSON.stringify(state)); await handle.sync(); }
      finally { await handle.close(); }
      const directory = await open(this.root, "r");
      try { await directory.sync(); } finally { await directory.close(); }
    }
    if (!RESPONSE_ID.test(state.responseId ?? "")) {
      // Old checkpoints without a counter already made one uncertain start.
      state.startAttempts ??= state.phase === "queued" ? 0 : 1;
      if (state.startAttempts >= Math.min(2, maxStartAttempts ?? 2)) return uncertainStart(state.startAttempts < 2);
      // Serialize just the short uploads/acknowledgements, not the rendering or
      // result polling. A fresh HTTPS socket avoids stale keep-alive POSTs.
      const start = this.submissions.catch(() => undefined).then(async () => {
        // Queueing consumes this caller's deadline too. Leave an unstarted
        // picture queued for its next poll instead of buying an upload with
        // too little time to receive its acknowledgement.
        if (deadline - this.now() < 1_000) return pendingImage(state);
        state.startAttempts++;
        state.phase = "submitting";
        await persist();
        let accepted;
        try { accepted = await this.receive(ENDPOINT, authorization, request, deadline - this.now()); }
        catch (error) {
          if (error.status) state.failure = providerFailure(error.providerError);
          state.startError = { name: error?.name, code: error?.cause?.code ?? error?.code ?? "unknown" };
          await persist();
          return state.failure ?? uncertainStart(state.startAttempts < 2);
        }
        if (!RESPONSE_ID.test(accepted.id ?? "")) return uncertainStart(state.startAttempts < 2);
        state.responseId = accepted.id;
        state.phase = "accepted";
        await persist();
        return this.finish(accepted, state, persist);
      });
      this.submissions = start;
      const terminal = await start;
      if (terminal) return terminal;
    }
    while (this.now() < deadline) {
      await this.sleep(Math.min(this.pollMs, Math.max(0, deadline - this.now())));
      if (this.now() >= deadline) break;
      let result;
      try {
        result = await this.receive(`${ENDPOINT}/${encodeURIComponent(state.responseId)}`, authorization, null, deadline - this.now());
      } catch (error) {
        // Reads are free to retry. Never turn a dropped read into a new image.
        if (error.status && error.status !== 408 && error.status !== 429 && error.status < 500) return providerFailure(error.providerError);
        state.readFailures = (state.readFailures ?? 0) + 1;
        await persist();
        continue;
      }
      if (result.id !== state.responseId) return pendingImage(state);
      const terminal = await this.finish(result, state, persist);
      if (terminal) return terminal;
    }
    return pendingImage(state);
  }

  async finish(result, state, persist) {
    if (["queued", "in_progress"].includes(result.status)) return null;
    const images = result.output?.filter(item => item.type === "image_generation_call") ?? [];
    if (result.status !== "completed" || images.length !== 1 || images[0].status !== "completed" || typeof images[0].result !== "string" || !images[0].result) {
      state.failure = providerFailure(result.error);
      state.phase = "failed";
      await persist();
      return state.failure;
    }
    state.result = { data: [{ b64_json: images[0].result }], ...(result.usage ? { usage: result.usage } : {}) };
    state.phase = "complete";
    state.finishedAt = this.now();
    await persist(); // Commit the result before replying to a potentially lost caller.
    return { status: 200, body: state.result };
  }
}

const pendingImage = state => ({ status: 502, body: { error: { code: "image_job_pending", message: "This picture is still being prepared. Its saved job can be checked again.", continuationStartAttempts: Math.max(1, Math.min(2, state.startAttempts ?? 0)) } } });
const uncertainStart = retryable => ({ status: 502, body: { error: { code: retryable ? "image_start_retryable" : "image_start_uncertain", message: "The picture start was not acknowledged." } } });
const providerFailure = error => ({ status: 502, body: { error: { code: "image_generation_user_error", message: "The picture provider could not finish this scene.", ...(error?.code ? { providerCode: String(error.code).slice(0, 100) } : {}) } } });

export function providerFetch(url, init, requestImpl = httpsRequest) {
  if (init.method !== "POST") return fetch(url, init);
  if (url !== ENDPOINT) throw new Error("Unsupported image provider destination.");
  return new Promise((resolve, reject) => {
    const request = requestImpl(url, { method: "POST", agent: false, signal: init.signal,
      headers: { ...init.headers, "Content-Length": Buffer.byteLength(init.body), "Accept-Encoding": "identity" } }, response => {
      const headers = new Headers();
      for (const [name, value] of Object.entries(response.headers)) if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
      resolve(new Response(Readable.toWeb(response), { status: response.statusCode, headers }));
    });
    request.once("error", reject);
    request.end(init.body);
  });
}

export async function relayImageProvider(request, response, { provider }) {
  const authorization = request.headers["x-storygen-provider-authorization"];
  const contentType = request.headers["content-type"];
  const maxStartAttemptsHeader = request.headers["x-storygen-max-start-attempts"];
  if (typeof authorization !== "string" || !/^Bearer [^\r\n]{10,1024}$/u.test(authorization)
    || typeof contentType !== "string" || !/^multipart\/form-data;\s*boundary=/iu.test(contentType)) {
    throw new PreparationError("Invalid private image upload.", 400);
  }
  if (maxStartAttemptsHeader !== undefined && !["1", "2"].includes(maxStartAttemptsHeader)) throw new PreparationError("Invalid image continuation.", 400);
  const chunks = []; let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > MAX_UPLOAD_BYTES) throw new PreparationError("The image upload is too large.", 413);
    chunks.push(chunk);
  }
  const payload = await jsonImageEdit(Buffer.concat(chunks, length), contentType);
  const result = await provider.render(payload, authorization, maxStartAttemptsHeader === undefined ? {} : { maxStartAttempts: Number(maxStartAttemptsHeader) });
  if (!response.destroyed) {
    response.writeHead(result.status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end(JSON.stringify(result.body));
  }
}

async function jsonImageEdit(bytes, contentType) {
  const form = await new Request("http://127.0.0.1", { method: "POST", headers: { "Content-Type": contentType }, body: bytes }).formData();
  const payload = { images: [] };
  const strings = new Set(["model", "prompt", "size", "quality", "complexity", "output_format", "background", "moderation"]);
  const numbers = new Set(["n", "output_compression", "partial_images"]);
  for (const [name, value] of form) {
    if (name === "image[]") {
      if (typeof value === "string" || !/^image\/(png|jpeg|webp)$/u.test(value.type) || !value.size || payload.images.length >= 16) throw new PreparationError("Invalid picture reference.", 400);
      payload.images.push({ image_url: `data:${value.type};base64,${Buffer.from(await value.arrayBuffer()).toString("base64")}` });
    } else {
      if (Object.hasOwn(payload, name) || typeof value !== "string") throw new PreparationError("Invalid image setting.", 400);
      if (strings.has(name)) payload[name] = value;
      else if (numbers.has(name) && /^\d+$/u.test(value)) payload[name] = Number(value);
      else if (name === "stream" && ["true", "false"].includes(value)) payload[name] = value === "true";
      else throw new PreparationError("Unsupported image setting.", 400);
    }
  }
  if (!payload.images.length || !payload.prompt || payload.n !== 1) throw new PreparationError("One picture and its scene instructions are required.", 400);
  return payload;
}
