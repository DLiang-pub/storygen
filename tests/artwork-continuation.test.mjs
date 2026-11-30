import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";
import { createArtworkContinuationToken, readArtworkContinuationToken, ARTWORK_CONTINUATION_LIFETIME_MS } from "../app/api/artwork-continuation.js";
import { localImageFetch } from "../app/api/local-image-fetch.js";

const secret = "private-api-test-secret";
const now = 1_800_000_000_000;
const body = { artToken: "signed-art-pass", pageNumber: 3, drawingDataUrl: "data:image/webp;base64,YWJj",
  pageOneAnchorToken: "signed-anchor", pageOneAnchorDataUrl: "data:image/webp;base64,ZGVm", intensity: "THRILLING" };
const mint = (extra = {}) => createArtworkContinuationToken({ body, scope: "page-image", maxStartAttempts: 1, now, ...extra }, secret);
const read = (token, extra = {}, key = secret) => readArtworkContinuationToken(token, { body, scope: "page-image", now, ...extra }, key);

test("artwork continuations bind the canonical request and exact endpoint without copying private references into the token", async () => {
  const token = await mint();
  assert.deepEqual(await read(token), { maxStartAttempts: 1, issuedAt: now, expiresAt: now + ARTWORK_CONTINUATION_LIFETIME_MS });
  const reordered = Object.fromEntries(Object.entries(body).reverse());
  assert.ok(await read(token, { body: { ...reordered, continuationToken: token } }));
  const payload = JSON.parse(Buffer.from(token.split(".")[0], "base64url"));
  assert.doesNotMatch(JSON.stringify(payload), /signed-art-pass|signed-anchor|data:image/u);
  for (const change of [
    { pageNumber: 4 }, { artToken: "other-book" }, { drawingDataUrl: "other-creation" },
    { pageOneAnchorDataUrl: "changed-image" }, { pageOneAnchorToken: "other-anchor" }, { intensity: "MILD" }, { extra: true },
  ]) assert.equal(await read(token, { body: { ...body, ...change } }), null);
  assert.equal(await read(token, { scope: "vehicle-states" }), null);
  assert.equal(await read(token, { scope: "" }), null);
  assert.equal(await read(token, { scope: undefined }), null);
  assert.equal(await read(token, {}, "different-secret"), null);
});

test("continuation expiry and start ceilings cannot be extended or forged", async () => {
  const token = await mint();
  assert.equal(await read(token, { now: now - 1 }), null);
  assert.ok(await read(token, { now: now + ARTWORK_CONTINUATION_LIFETIME_MS - 1 }));
  assert.equal(await read(token, { now: now + ARTWORK_CONTINUATION_LIFETIME_MS }), null);
  const second = await mint({ maxStartAttempts: 2, expiresAt: now + 1000 });
  assert.equal((await read(second)).maxStartAttempts, 2);
  const [encoded, signature] = token.split(".");
  const payload = JSON.parse(Buffer.from(encoded, "base64url"));
  const altered = Buffer.from(JSON.stringify({ ...payload, maxStartAttempts: 2 })).toString("base64url");
  assert.equal(await read(`${altered}.${signature}`), null);
  for (const limits of [
    { maxStartAttempts: 0 }, { maxStartAttempts: 3 }, { maxStartAttempts: "1" }, { scope: "" },
    { scope: undefined }, { expiresAt: now }, { expiresAt: now + ARTWORK_CONTINUATION_LIFETIME_MS + 1 },
    { now: NaN },
  ]) await assert.rejects(mint(limits), /Invalid artwork continuation/u);
  for (const invalid of [null, "", `${token}.extra`, "A".repeat(2049), `${encoded}.invalid`, `!.${signature}`]) {
    assert.equal(await read(invalid), null);
  }
});

test("even signed continuations reject unsupported payloads and non-JSON request bodies", async () => {
  const token = await mint();
  const payload = JSON.parse(Buffer.from(token.split(".")[0], "base64url"));
  const signed = (value) => {
    const encoded = Buffer.from(JSON.stringify(value)).toString("base64url");
    return `${encoded}.${createHmac("sha256", secret).update(`storygen-artwork-continuation-v1:${encoded}`).digest("base64url")}`;
  };
  for (const change of [
    { extra: true }, { version: 2 }, { maxStartAttempts: 3 }, { bodyDigest: "" },
    { issuedAt: now + 1 }, { expiresAt: now + ARTWORK_CONTINUATION_LIFETIME_MS + 1 },
  ]) assert.equal(await read(signed({ ...payload, ...change })), null);
  for (const invalidBody of [null, [], { ...body, number: NaN }, { ...body, nested: undefined }, { ...body, date: new Date() }]) {
    await assert.rejects(mint({ body: invalidBody }));
    assert.equal(await read(token, { body: invalidBody }), null);
  }
  const nested = { ...body, nested: { continuationToken: "original" } };
  const nestedToken = await mint({ body: nested });
  assert.equal(await read(nestedToken, { body: { ...nested, nested: { continuationToken: "changed" } } }), null,
    "only the top-level transport continuation is excluded");
  const circular = {}; circular.circular = circular;
  await assert.rejects(mint({ body: circular }), /nested/u);
});

const imageUrl = "https://api.openai.com/v1/images/edits";
const bridgeSecret = "ab".repeat(32);
const runtime = { STORYGEN2_RUNTIME_KIND: "private-local", STORYGEN2_PREPARATION_SECRET: bridgeSecret };

test("only the authenticated private image bridge receives the bounded start ceiling", async () => {
  for (const ceiling of [undefined, "1", "2"]) {
    let calls = 0;
    const transport = localImageFetch(runtime, async (url, init) => {
      calls++;
      assert.equal(url, "http://127.0.0.1:3811/image-provider");
      const headers = new Headers(init.headers);
      assert.equal(headers.get("authorization"), `Bearer ${bridgeSecret}`);
      assert.equal(headers.get("x-storygen-provider-authorization"), "Bearer provider-key");
      assert.equal(headers.get("x-storygen-max-start-attempts"), ceiling ?? null,
        "ordinary spending-checked starts omit the resume-only control");
      assert.equal(await new Response(init.body).text(), "reference-bytes");
      return Response.json({ ok: true });
    });
    await transport(imageUrl, { method: "POST", headers: { Authorization: "Bearer provider-key",
      ...(ceiling ? { "X-Storygen-Max-Start-Attempts": ceiling } : {}) }, body: "reference-bytes" });
    assert.equal(calls, 1);
  }
  for (const invalid of ["0", "3", "1.5", "1, 2", "", "unlimited"]) {
    let calls = 0;
    const transport = localImageFetch(runtime, async () => { calls++; });
    await assert.rejects(transport(imageUrl, { method: "POST", headers: { "x-storygen-max-start-attempts": invalid }, body: "bytes" }), /start limit/u);
    assert.equal(calls, 0);
  }
});

test("internal start controls never escape on public or unrelated provider requests", async () => {
  for (const [config, url] of [[{}, imageUrl], [runtime, "https://api.openai.com/v1/responses"], [{}, "https://example.test/unrelated"]]) {
    let calls = 0;
    const headers = { Authorization: "Bearer provider-key", "X-Storygen-Max-Start-Attempts": "1", "Content-Type": "application/json" };
    const transport = localImageFetch(config, async (target, init) => {
      calls++;
      assert.equal(target instanceof Request ? target.url : target, url);
      assert.equal(new Headers(init.headers).has("x-storygen-max-start-attempts"), false);
      assert.equal(new Headers(init.headers).get("authorization"), "Bearer provider-key");
      return Response.json({ ok: true });
    });
    await transport(url, { method: "POST", headers, body: "{}" });
    await transport(new Request(url, { method: "POST", headers, body: "{}" }));
    assert.equal(calls, 2);
    assert.equal(headers["X-Storygen-Max-Start-Attempts"], "1", "caller headers are not mutated");
  }
});
