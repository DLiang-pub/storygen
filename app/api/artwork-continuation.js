// A continuation only retrieves the same image operation. It cannot authorize
// a different page, reference, endpoint, or another unclaimed paid start.
export const ARTWORK_CONTINUATION_LIFETIME_MS = 10 * 60 * 1000;
const MAX_TOKEN_LENGTH = 2048;
const MAX_BODY_BYTES = 20_000_000;
const DOMAIN = "storygen-artwork-continuation-v1:";
const SCOPES = new Set(["page-image", "vehicle-states"]);
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export async function createArtworkContinuationToken({ body, scope, maxStartAttempts, now = Date.now(), expiresAt = now + ARTWORK_CONTINUATION_LIFETIME_MS }, secret) {
  if (!SCOPES.has(scope) || ![1, 2].includes(maxStartAttempts)
    || !validTime(now) || !validTime(expiresAt) || expiresAt <= now
    || expiresAt - now > ARTWORK_CONTINUATION_LIFETIME_MS) {
    throw new Error("Invalid artwork continuation limits.");
  }
  const payload = {
    version: 1, scope, bodyDigest: await requestDigest(body),
    maxStartAttempts, issuedAt: now, expiresAt,
  };
  const encoded = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await signingKey(secret);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(DOMAIN + encoded));
  return `${encoded}.${toBase64Url(new Uint8Array(signature))}`;
}

export async function readArtworkContinuationToken(token, { body, scope, now = Date.now() }, secret) {
  try {
    if (!SCOPES.has(scope) || !validTime(now) || typeof token !== "string"
      || token.length > MAX_TOKEN_LENGTH || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/u.test(token)) return null;
    const [encoded, signed] = token.split(".");
    const signature = fromBase64Url(signed);
    // Reject alternate encodings of the same signature, too.
    if (toBase64Url(signature) !== signed || !await crypto.subtle.verify(
      "HMAC", await signingKey(secret), signature, encoder.encode(DOMAIN + encoded),
    )) return null;
    const payload = JSON.parse(decoder.decode(fromBase64Url(encoded)));
    if (!payload || typeof payload !== "object" || Array.isArray(payload)
      || Object.keys(payload).sort().join(",") !== "bodyDigest,expiresAt,issuedAt,maxStartAttempts,scope,version"
      || payload.version !== 1 || payload.scope !== scope || ![1, 2].includes(payload.maxStartAttempts)
      || !/^[A-Za-z0-9_-]{43}$/u.test(payload.bodyDigest)
      || !validTime(payload.issuedAt) || !validTime(payload.expiresAt)
      || payload.issuedAt > now || payload.expiresAt <= now
      || payload.expiresAt <= payload.issuedAt
      || payload.expiresAt - payload.issuedAt > ARTWORK_CONTINUATION_LIFETIME_MS
      || payload.bodyDigest !== await requestDigest(body)) return null;
    return { maxStartAttempts: payload.maxStartAttempts, issuedAt: payload.issuedAt, expiresAt: payload.expiresAt };
  } catch { return null; }
}

function validTime(value) { return Number.isSafeInteger(value) && value >= 0; }
async function signingKey(secret) {
  if (typeof secret !== "string" || !secret || secret.length > 4096) throw new Error("Artwork continuation signing is unavailable.");
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function requestDigest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid artwork request.");
  const canonical = canonicalJson(body, 0);
  if (canonical.length > MAX_BODY_BYTES) throw new Error("Artwork request is too large.");
  const bytes = encoder.encode(canonical);
  if (bytes.length > MAX_BODY_BYTES) throw new Error("Artwork request is too large.");
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}
function canonicalJson(value, depth) {
  if (depth > 20) throw new Error("Artwork request is too deeply nested.");
  if (value === null || typeof value === "string" || typeof value === "boolean"
    || (typeof value === "number" && Number.isFinite(value))) return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${Array.from(value, (item) => canonicalJson(item, depth + 1)).join(",")}]`;
  }
  if (!value || typeof value !== "object" || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new Error("Artwork requests must contain JSON values.");
  }
  return `{${Object.keys(value).filter((key) => depth !== 0 || key !== "continuationToken").sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key], depth + 1)}`).join(",")}}`;
}
function toBase64Url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}
function fromBase64Url(value) {
  return Uint8Array.from(atob(value.replace(/-/gu, "+").replace(/_/gu, "/")), (character) => character.charCodeAt(0));
}
