import test from "node:test";
import assert from "node:assert/strict";
import { once, EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createPreparationServer } from "../scripts/local/preparation-server.mjs";
import { BackgroundImageProvider, providerFetch } from "../scripts/local/image-provider.mjs";
import { localImageFetch } from "../app/api/local-image-fetch.js";
const secret = "ab".repeat(32);
const key = "Bearer test-provider-key";
const endpoint = "https://api.openai.com/v1/images/edits";
const finished = { id: "resp_picture", status: "completed", output: [{ type: "image_generation_call", status: "completed", result: "finished" }] };
const payload = { model: "gpt-image-2.6-sunburst", prompt: "The scene", n: 1, quality: "high", complexity: "medium", images: [{ image_url: "data:image/webp;base64,cmVmZXJlbmNl" }] };

async function provider(t, fetchImpl, options = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "storygen-image-jobs-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return new BackgroundImageProvider({ root, fetchImpl, pollMs: 0, ...options });
}
async function setup(t, imageFetch) {
  const imageProvider = await provider(t, imageFetch);
  const server = createPreparationServer({ manager: {}, secret, imageProvider });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  t.after(() => { server.closeAllConnections(); return new Promise(r => server.close(r)); });
  const port = server.address().port;
  return { port, transport: localImageFetch({ STORYGEN2_RUNTIME_KIND: "private-local", STORYGEN2_PREPARATION_SECRET: secret, STORYGEN2_PREPARATION_PORT: String(port) }) };
}
function input() {
  const body = new FormData();
  for (const [name, value] of Object.entries(payload)) if (name !== "images") body.append(name, String(value));
  body.append("stream", "true"); body.append("partial_images", "1");
  body.append("image[]", new Blob(["reference"], { type: "image/webp" }), "sam.webp");
  return { method: "POST", headers: { Authorization: key }, body };
}

test("private image bridge submits one background job for simultaneous identical requests", async (t) => {
  let posts = 0;
  const { transport } = await setup(t, async (url, init) => {
    assert.equal(init.headers.Authorization, key);
    assert.equal(init.redirect, "error");
    if (init.method === "POST") {
      posts++;
      assert.equal(url, "https://api.openai.com/v1/responses");
      const body = JSON.parse(init.body);
      assert.equal(body.background, true);
      assert.equal(body.store, false);
      assert.equal(body.tools[0].model, "gpt-image-2.6-sunburst");
      assert.equal(body.tools[0].quality, "high");
      assert.equal(body.tools[0].complexity, "medium");
      assert.deepEqual(body.tool_choice, { type: "image_generation" });
      assert.equal(body.input[0].content[1].image_url, payload.images[0].image_url);
      return Response.json({ id: "resp_picture", status: "queued" });
    }
    assert.equal(url, "https://api.openai.com/v1/responses/resp_picture");
    return Response.json(finished);
  });
  const outputs = await Promise.all(Array.from({ length: 3 }, async () => (await transport(endpoint, input())).json()));
  assert.equal(posts, 1);
  assert.ok(outputs.every(body => body.data[0].b64_json === "finished"));
});

test("dropped result reads retry the saved provider ID and cache the finished picture", async (t) => {
  let posts = 0, reads = 0;
  const service = await provider(t, async (_url, init) => {
    if (init.method === "POST") { posts++; return Response.json({ id: "resp_picture", status: "queued" }); }
    reads++;
    if (reads === 1) throw new TypeError("socket lost");
    if (reads === 2) return Response.json({ error: {} }, { status: 503 });
    return Response.json(finished);
  });
  assert.equal((await service.render(payload, key)).body.data[0].b64_json, "finished");
  const restarted = new BackgroundImageProvider({ root: service.root, fetchImpl: () => { throw new Error("No network request should be needed"); } });
  assert.equal((await restarted.render(payload, key)).body.data[0].b64_json, "finished");
  assert.equal(posts, 1); assert.equal(reads, 3);
  const checkpoint = await readFile(path.join(service.root, (await readdir(service.root))[0]), "utf8");
  assert.equal(checkpoint.includes(key), false);
  assert.equal(checkpoint.includes(payload.images[0].image_url), false);
  assert.equal(JSON.parse(checkpoint).readFailures, 2);
});

test("a polling deadline resumes the acknowledged job after restart without another paid start", async (t) => {
  let now = 0, posts = 0;
  const service = await provider(t, async (_url, init) => {
    if (init.method === "POST") posts++;
    return Response.json({ id: "resp_picture", status: "in_progress" });
  }, { now: () => now, sleep: async () => { now += 1_000; }, deadlineMs: 2_000 });
  const pending = await service.render(payload, key);
  assert.equal(pending.body.error.code, "image_job_pending");
  assert.equal(pending.body.error.continuationStartAttempts, 1);
  const restarted = new BackgroundImageProvider({ root: service.root, pollMs: 0, fetchImpl: async (_url, init) => {
    assert.equal(init.method, "GET"); return Response.json(finished);
  } });
  assert.equal((await restarted.render(payload, key, { maxStartAttempts: 1 })).body.data[0].b64_json, "finished");
  assert.equal(posts, 1);
});

test("an unacknowledged start permits at most one spending-checked replacement, including across restart", async (t) => {
  let posts = 0;
  const service = await provider(t, async () => { posts++; throw new TypeError("socket lost before acknowledgement"); });
  assert.equal((await service.render(payload, key)).body.error.code, "image_start_retryable");
  const restarted = new BackgroundImageProvider({ root: service.root, fetchImpl: async () => { posts++; throw new Error("Must not repeat"); } });
  assert.equal((await restarted.render(payload, key)).body.error.code, "image_start_uncertain");
  assert.equal((await restarted.render(payload, key)).body.error.code, "image_start_uncertain");
  assert.equal(posts, 2);
});

test("a replacement after a lost acknowledgement completes and then reuses the saved result", async (t) => {
  let calls = 0;
  const service = await provider(t, async () => {
    if (++calls === 1) throw new Error("lost acknowledgement");
    return Response.json(finished);
  });
  assert.equal((await service.render(payload, key)).body.error.code, "image_start_retryable");
  assert.equal((await service.render(payload, key)).body.data[0].b64_json, "finished");
  assert.equal((await service.render(payload, key)).body.data[0].b64_json, "finished");
  assert.equal(calls, 2);
});

test("a free continuation cannot replace an uncertain start or create a missing request", async (t) => {
  let posts = 0;
  const service = await provider(t, async () => {
    if (++posts === 1) throw new TypeError("Missing acknowledgement");
    return Response.json(finished);
  });
  const missing = await service.render(payload, key, { maxStartAttempts: 1 });
  assert.equal(missing.body.error.providerCode, "image_resume_missing");
  assert.equal(posts, 0);
  assert.equal((await service.render(payload, key)).body.error.code, "image_start_retryable");
  assert.equal((await service.render(payload, key, { maxStartAttempts: 1 })).body.error.code, "image_start_retryable");
  assert.equal(posts, 1);
  assert.equal((await service.render(payload, key)).status, 200);
  assert.equal((await service.render(payload, key, { maxStartAttempts: 1 })).status, 200);
  assert.equal(posts, 2);
  assert.equal((await service.render({ ...payload, prompt: "A changed prompt" }, key, { maxStartAttempts: 2 })).body.error.providerCode, "image_resume_missing");
  assert.equal(posts, 2);
  await assert.rejects(service.render(payload, key, { maxStartAttempts: 3 }), { status: 400 });
});

test("image acknowledgements get sixty seconds while reads stay bounded to twenty-five", async (t) => {
  const controller = new AbortController(), windows = [];
  t.mock.method(AbortSignal, "timeout", ms => { windows.push(ms); return controller.signal; });
  const service = await provider(t, async () => Response.json(finished));
  await service.receive("https://api.openai.com/v1/responses", key, {}, 120_000);
  await service.receive("https://api.openai.com/v1/responses/resp_picture", key, null, 120_000);
  await service.receive("https://api.openai.com/v1/responses", key, {}, 1_200);
  assert.deepEqual(windows, [60_000, 25_000, 1_200]);
});

test("image starts are serialized while accepted jobs render concurrently", async (t) => {
  let active = 0, peak = 0, calls = 0;
  const service = await provider(t, async (url, init) => {
    if (init.method === "POST") {
      active++; peak = Math.max(peak, active);
      const id = `resp_picture_${++calls}`;
      await new Promise(resolve => setTimeout(resolve, 10));
      active--;
      return Response.json({ id, status: "queued" });
    }
    await new Promise(resolve => setTimeout(resolve, 20));
    return Response.json({ ...finished, id: url.split("/").at(-1) });
  });
  const results = await Promise.all([1, 2, 3, 4].map(n => service.render({ ...payload, prompt: `Scene ${n}` }, key)));
  assert.equal(peak, 1); assert.equal(calls, 4);
  assert.ok(results.every(result => result.status === 200));
});

test("a late queued image waits for a fresh deadline without spending a start attempt", async (t) => {
  let now = 0, posts = 0, releaseFirst, firstStarted;
  const firstGate = new Promise(resolve => { releaseFirst = resolve; });
  const started = new Promise(resolve => { firstStarted = resolve; });
  t.after(() => releaseFirst());
  const service = await provider(t, async (_url, init) => {
    assert.equal(init.method, "POST");
    if (++posts === 1) { firstStarted(); await firstGate; }
    return Response.json(finished);
  }, { now: () => now, deadlineMs: 10_000 });
  const first = service.render(payload, key);
  await started;
  const secondPayload = { ...payload, prompt: "The next scene" };
  const second = service.render(secondPayload, key);
  // Wait for the second request's durable queue entry before using up its
  // acknowledgement budget behind the still-blocked first upload.
  for (let attempt = 0; (await readdir(service.root)).length < 2 && attempt < 100; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.equal((await readdir(service.root)).length, 2);
  now = 9_500;
  releaseFirst();
  assert.equal((await first).status, 200);
  const queuedResult = await second;
  assert.equal(queuedResult.body.error.code, "image_job_pending");
  assert.equal(queuedResult.body.error.continuationStartAttempts, 1);
  assert.equal(posts, 1);
  const checkpoints = await Promise.all((await readdir(service.root)).map(async name => JSON.parse(await readFile(path.join(service.root, name), "utf8"))));
  const queued = checkpoints.find(state => state.phase === "queued");
  assert.ok(queued);
  assert.equal(queued.startAttempts, 0);
  assert.equal(queued.startError, undefined);
  assert.equal((await service.render(secondPayload, key, { maxStartAttempts: 1 })).status, 200);
  assert.equal((await service.render(secondPayload, key)).status, 200);
  assert.equal(posts, 2);
});

test("paid starts use fresh HTTPS sockets and correct UTF-8 content lengths", async () => {
  const body = JSON.stringify({ input: "Sam’s picture" });
  const response = await providerFetch("https://api.openai.com/v1/responses", { method: "POST", headers: { Authorization: key }, body }, (url, options, reply) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(options.agent, false);
    assert.equal(options.headers["Content-Length"], Buffer.byteLength(body));
    const request = new EventEmitter();
    request.end = value => {
      assert.equal(value, body);
      const upstream = Readable.from([Buffer.from(JSON.stringify({ status: "queued" }))]);
      upstream.statusCode = 200; upstream.headers = { "content-type": "application/json" };
      reply(upstream);
    };
    return request;
  });
  assert.equal((await response.json()).status, "queued");
});

test("terminal provider refusal and incomplete output cannot become completed art or a new paid job", async (t) => {
  for (const result of [{ id: "resp_picture", status: "failed", error: { code: "moderation_blocked" } }, { id: "resp_picture", status: "completed", output: [] }]) {
    let calls = 0;
    const service = await provider(t, async () => { calls++; return Response.json(result); });
    assert.equal((await service.render(payload, key)).body.error.code, "image_generation_user_error");
    assert.equal((await service.render(payload, key)).status, 502);
    assert.equal(calls, 1);
  }
});

test("the image bridge is private and cannot become a generic proxy", async (t) => {
  let calls = 0;
  const { port } = await setup(t, async () => { calls++; return Response.json({}); });
  const base = `http://127.0.0.1:${port}`;
  assert.equal((await fetch(`${base}/image-provider`, { method: "POST", body: "hello" })).status, 404);
  assert.equal((await fetch(`${base}/image-provider`, { method: "POST", headers: { Authorization: `Bearer ${secret}` }, body: "hello" })).status, 400);
  assert.equal((await fetch(`${base}/other-provider`, { method: "POST", headers: { Authorization: `Bearer ${secret}` }, body: "hello" })).status, 404);
  assert.equal(calls, 0);
  const ordinary = async () => Response.json({ direct: true });
  assert.deepEqual(await (await localImageFetch({}, ordinary)(endpoint, input())).json(), { direct: true });
  assert.deepEqual(await (await localImageFetch({ STORYGEN2_RUNTIME_KIND: "private-local" }, ordinary)("https://api.openai.com/v1/responses", {})).json(), { direct: true });
  await assert.rejects(localImageFetch({ STORYGEN2_RUNTIME_KIND: "private-local" }, ordinary)(endpoint, input()), /unavailable/u);
});

test("image conversion preserves reference order and rejects invalid fields before uploading", async (t) => {
  let calls = 0;
  const { transport } = await setup(t, async (_url, init) => {
    calls++;
    const body = JSON.parse(init.body);
    assert.deepEqual(body.input[0].content.slice(1).map(image => image.image_url), ["data:image/webp;base64,cmVmZXJlbmNl", "data:image/png;base64,c2Vjb25k"]);
    assert.equal(body.tools[0].output_compression, 82);
    return Response.json(finished);
  });
  const request = input();
  request.body.append("image[]", new Blob(["second"], { type: "image/png" }), "second.png");
  request.body.append("output_compression", "82");
  assert.equal((await transport(endpoint, request)).status, 200);
  for (const [name, value] of [["endpoint", "https://example.com"], ["output_compression", "NaN"], ["stream", "true"]]) {
    const invalid = input(); invalid.body.append(name, value);
    assert.equal((await transport(endpoint, invalid)).status, 400);
  }
  assert.equal(calls, 1);
});
