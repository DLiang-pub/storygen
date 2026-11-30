const encoder = new TextEncoder();

export const STORY_CLIENT_LIMIT = 8;
export const STORY_GLOBAL_LIMIT = 24;
const STORY_PAGE_COUNT = 9;
export const PAGE_CLIENT_LIMIT = STORY_CLIENT_LIMIT * STORY_PAGE_COUNT;
export const PAGE_GLOBAL_LIMIT = STORY_GLOBAL_LIMIT * STORY_PAGE_COUNT;
// Nine first paints plus one parent-requested replacement pass after network
// interruptions. This is a ceiling, not an automatic retry: the preparation
// manager still requires an explicit missing-artwork recovery for uncertain
// paid calls, and per-page, hourly, daily and repaint limits remain separate.
export const ART_TOKEN_LIMIT = STORY_PAGE_COUNT * 2;
// Repaints spend from their own pool so a story whose art drifts on many pages
// can never burn the budget its remaining first paints still need. One night's
// story lost its final page exactly this way: seven repaints plus eight first
// paints hit the shared 14 and page nine's only paint was refused.
export const ART_REPAINT_LIMIT = 5;
export const ART_PAGE_LIMIT = 3;
// A cached image can be retrieved freely, but delivering it runs a paid
// character check. Bound those delivery cycles independently of image starts.
export const ART_CHARACTER_CHECK_PAGE_LIMIT = 3;
export const NARRATION_CLIENT_LIMIT = STORY_CLIENT_LIMIT * STORY_PAGE_COUNT;
export const NARRATION_GLOBAL_LIMIT = STORY_GLOBAL_LIMIT * STORY_PAGE_COUNT;
export const NARRATION_TOKEN_LIMIT = 14;
export const NARRATION_PAGE_LIMIT = 2;
const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;
const STORY_GLOBAL_KEY = "story-global";

type D1StatementLike = {
  bind: (...values: unknown[]) => D1StatementLike;
  first: <T>() => Promise<T | null>;
  run: () => Promise<unknown>;
};

export type D1Like = {
  prepare: (query: string) => D1StatementLike;
};

export type GuardResult = {
  ok: boolean;
  status?: 429 | 503;
  error?: string;
  retryAfterSeconds?: number;
  reason?: "story-client"
    | "story-global"
    | "page-client"
    | "page-global"
    | "art-token"
    | "art-repaint"
    | "art-page"
    | "art-character-check"
    | "narration-client"
    | "narration-global"
    | "narration-token"
    | "narration-page";
};

type BucketClaim = {
  ok: true;
  retryAfterSeconds: 0;
  expiresAt: number;
} | {
  ok: false;
  retryAfterSeconds: number;
  count: number;
  expiresAt: number;
};

type ClaimedBucket = { key: string; expiresAt: number };

type AllowanceBucket = {
  limit: number;
  remaining: number;
  resetsAt: number | null;
};

export type StoryGenerationAllowanceResult = {
  ok: true;
  availableNow: boolean;
  daily: AllowanceBucket;
  hourly: AllowanceBucket;
} | {
  ok: false;
  status: 503;
  error: string;
};

export async function claimStoryGeneration({
  database,
  request,
  secret,
  requestId,
  now = Date.now(),
}: {
  database?: D1Like;
  request: Request;
  secret?: string;
  requestId?: string;
  now?: number;
}): Promise<GuardResult> {
  if (!database || !secret) return guardUnavailable();
  const claimedBuckets: ClaimedBucket[] = [];
  try {
    const [client, requestDigest] = await Promise.all([
      clientFingerprint(request, secret),
      requestId ? sha256(requestId) : Promise.resolve(""),
    ]);
    const requestKey = requestDigest ? `story-request:${client}:${requestDigest}` : "";
    if (requestKey && await hasActiveClaim(database, requestKey, now)) {
      return { ok: true };
    }

    const clientClaim = await claimBucket(database, `story-client:${client}`, STORY_CLIENT_LIMIT, now + ONE_HOUR_MS, now);
    if (!clientClaim.ok) return rateLimited(clientClaim.retryAfterSeconds, undefined, "story-client");
    claimedBuckets.push({ key: `story-client:${client}`, expiresAt: clientClaim.expiresAt });

    const globalClaim = await claimBucket(database, STORY_GLOBAL_KEY, STORY_GLOBAL_LIMIT, now + ONE_DAY_MS, now);
    if (!globalClaim.ok) {
      await releaseClaimedBuckets(database, claimedBuckets);
      return rateLimited(globalClaim.retryAfterSeconds, undefined, "story-global");
    }
    claimedBuckets.push({ key: STORY_GLOBAL_KEY, expiresAt: globalClaim.expiresAt });

    if (requestKey) {
      const requestClaim = await claimBucket(database, requestKey, 1, now + ONE_DAY_MS, now);
      if (!requestClaim.ok) {
        // A simultaneous copy of the same story start won the request claim.
        // Its budget claims are authoritative, so release this copy's claims.
        await releaseClaimedBuckets(database, claimedBuckets);
        return { ok: true };
      }
      claimedBuckets.push({ key: requestKey, expiresAt: requestClaim.expiresAt });
    }
    await deleteExpiredBuckets(database, now);
    return { ok: true };
  } catch (error) {
    await releaseClaimedBuckets(database, claimedBuckets);
    console.error("StoryGen spending guard failed", error instanceof Error ? error.message : error);
    return guardUnavailable();
  }
}

export async function getStoryGenerationAllowance({
  database,
  request,
  secret,
  now = Date.now(),
}: {
  database?: D1Like;
  request: Request;
  secret?: string;
  now?: number;
}): Promise<StoryGenerationAllowanceResult> {
  if (!database || !secret) return allowanceUnavailable();
  try {
    const client = await clientFingerprint(request, secret);
    const [daily, hourly] = await Promise.all([
      readBucket(database, STORY_GLOBAL_KEY, STORY_GLOBAL_LIMIT, now),
      readBucket(database, `story-client:${client}`, STORY_CLIENT_LIMIT, now),
    ]);
    return {
      ok: true,
      availableNow: daily.remaining > 0 && hourly.remaining > 0,
      daily,
      hourly,
    };
  } catch (error) {
    console.error("StoryGen allowance check failed", error instanceof Error ? error.message : error);
    return allowanceUnavailable();
  }
}

export async function claimPageGeneration({
  database,
  request,
  secret,
  artToken,
  pageNumber,
  tokenExpiresAt,
  kind = "paint",
  now = Date.now(),
}: {
  database?: D1Like;
  request: Request;
  secret?: string;
  artToken: string;
  pageNumber: number;
  tokenExpiresAt: number;
  kind?: "paint" | "repaint";
  now?: number;
}): Promise<GuardResult> {
  if (!database || !secret) return guardUnavailable();
  const claimedBuckets: ClaimedBucket[] = [];
  try {
    const [client, tokenDigest] = await Promise.all([
      clientFingerprint(request, secret),
      sha256(artToken),
    ]);
    const tokenExpiry = Math.max(now + 1, Math.min(tokenExpiresAt, now + (2 * ONE_HOUR_MS)));
    // A repaint draws on its own story pool instead of art-token, so quality
    // repaints can never starve a page that has not painted at all yet.
    const storyBucket = kind === "repaint"
      ? { key: `art-repaint:${tokenDigest}`, limit: ART_REPAINT_LIMIT, nextExpiry: tokenExpiry, reason: "art-repaint" as const }
      : { key: `art-token:${tokenDigest}`, limit: ART_TOKEN_LIMIT, nextExpiry: tokenExpiry, reason: "art-token" as const };
    const buckets = [
      { key: "page-global", limit: PAGE_GLOBAL_LIMIT, nextExpiry: now + ONE_DAY_MS, reason: "page-global" as const },
      { key: `page-client:${client}`, limit: PAGE_CLIENT_LIMIT, nextExpiry: now + ONE_HOUR_MS, reason: "page-client" as const },
      storyBucket,
      { key: `art-page:${tokenDigest}:${pageNumber}`, limit: ART_PAGE_LIMIT, nextExpiry: tokenExpiry, reason: "art-page" as const },
    ];
    for (const bucket of buckets) {
      const claim = await claimBucket(database, bucket.key, bucket.limit, bucket.nextExpiry, now);
      if (!claim.ok) {
        await releaseClaimedBuckets(database, claimedBuckets);
        const error = bucket.reason === "art-page"
          ? "That page has already used its painting retries. Make a new story to paint it again."
          : bucket.reason === "art-token"
            ? "This story has used its available painting retries. Make a new story to continue."
            : undefined;
        return rateLimited(claim.retryAfterSeconds, error, bucket.reason);
      }
      claimedBuckets.push({ key: bucket.key, expiresAt: claim.expiresAt });
    }
    await deleteExpiredBuckets(database, now);
    return { ok: true };
  } catch (error) {
    await releaseClaimedBuckets(database, claimedBuckets);
    console.error("StoryGen spending guard failed", error instanceof Error ? error.message : error);
    return guardUnavailable();
  }
}

export async function claimPageCharacterCheck({
  database,
  secret,
  artToken,
  pageNumber,
  tokenExpiresAt,
  now = Date.now(),
}: {
  database?: D1Like;
  secret?: string;
  artToken: string;
  pageNumber: number;
  tokenExpiresAt: number;
  now?: number;
}): Promise<GuardResult> {
  if (!database || !secret || typeof artToken !== "string" || !artToken
    || !Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > STORY_PAGE_COUNT
    || !Number.isFinite(now) || !Number.isFinite(tokenExpiresAt) || tokenExpiresAt <= now) return guardUnavailable();
  try {
    // The caller supplies artGenerationClaimKey from its verified art pass.
    // Renewed continuation tokens therefore cannot create new judge budgets.
    const key = `art-character-check:${await sha256(artToken)}:${pageNumber}`;
    const tokenExpiry = Math.min(tokenExpiresAt, now + (2 * ONE_HOUR_MS));
    const claim = await claimBucket(database, key, ART_CHARACTER_CHECK_PAGE_LIMIT, tokenExpiry, now);
    if (!claim.ok) return rateLimited(claim.retryAfterSeconds,
      "That page has used its artwork-check retries. Please try again later.",
      "art-character-check");
    return { ok: true };
  } catch (error) {
    console.error("StoryGen artwork-check spending guard failed", error instanceof Error ? error.message : error);
    return guardUnavailable();
  }
}

export async function claimNarrationGeneration({
  database,
  request,
  secret,
  artToken,
  pageNumber,
  tokenExpiresAt,
  now = Date.now(),
}: {
  database?: D1Like;
  request: Request;
  secret?: string;
  artToken: string;
  pageNumber: number;
  tokenExpiresAt: number;
  now?: number;
}): Promise<GuardResult> {
  if (!database || !secret) return guardUnavailable();
  const claimedBuckets: ClaimedBucket[] = [];
  try {
    const [client, tokenDigest] = await Promise.all([
      clientFingerprint(request, secret),
      sha256(artToken),
    ]);
    const tokenExpiry = Math.max(now + 1, Math.min(tokenExpiresAt, now + (2 * ONE_HOUR_MS)));
    const buckets = [
      {
        key: "narration-global",
        limit: NARRATION_GLOBAL_LIMIT,
        nextExpiry: now + ONE_DAY_MS,
        reason: "narration-global" as const,
      },
      {
        key: `narration-client:${client}`,
        limit: NARRATION_CLIENT_LIMIT,
        nextExpiry: now + ONE_HOUR_MS,
        reason: "narration-client" as const,
      },
      {
        key: `narration-token:${tokenDigest}`,
        limit: NARRATION_TOKEN_LIMIT,
        nextExpiry: tokenExpiry,
        reason: "narration-token" as const,
      },
      {
        key: `narration-page:${tokenDigest}:${pageNumber}`,
        limit: NARRATION_PAGE_LIMIT,
        nextExpiry: tokenExpiry,
        reason: "narration-page" as const,
      },
    ];
    for (const bucket of buckets) {
      const claim = await claimBucket(database, bucket.key, bucket.limit, bucket.nextExpiry, now);
      if (!claim.ok) {
        await releaseClaimedBuckets(database, claimedBuckets);
        const error = bucket.reason === "narration-page"
          ? "That page has already used its narration retry. Browser read-aloud is still available."
          : bucket.reason === "narration-token"
            ? "This story has used its available narration retries. Browser read-aloud is still available."
            : undefined;
        return rateLimited(claim.retryAfterSeconds, error, bucket.reason);
      }
      claimedBuckets.push({ key: bucket.key, expiresAt: claim.expiresAt });
    }
    await deleteExpiredBuckets(database, now);
    return { ok: true };
  } catch (error) {
    await releaseClaimedBuckets(database, claimedBuckets);
    console.error("StoryGen narration spending guard failed", error instanceof Error ? error.message : error);
    return guardUnavailable();
  }
}

async function claimBucket(database: D1Like, key: string, limit: number, nextExpiry: number, now: number): Promise<BucketClaim> {
  const row = await database.prepare(`
    INSERT INTO storygen_request_limits (key, count, expires_at)
    VALUES (?1, 1, ?2)
    ON CONFLICT(key) DO UPDATE SET
      count = CASE WHEN storygen_request_limits.expires_at <= ?3 THEN 1 ELSE storygen_request_limits.count + 1 END,
      expires_at = CASE WHEN storygen_request_limits.expires_at <= ?3 THEN excluded.expires_at ELSE storygen_request_limits.expires_at END
    WHERE storygen_request_limits.expires_at <= ?3 OR storygen_request_limits.count < ?4
    RETURNING count, expires_at
  `).bind(key, nextExpiry, now, limit).first<{ count: number; expires_at: number }>();
  if (row) return { ok: true, retryAfterSeconds: 0, expiresAt: row.expires_at };

  const existing = await database.prepare(
    "SELECT count, expires_at FROM storygen_request_limits WHERE key = ?1",
  ).bind(key).first<{ count: number; expires_at: number }>();
  return {
    ok: false,
    count: existing?.count ?? limit,
    expiresAt: existing?.expires_at ?? nextExpiry,
    retryAfterSeconds: Math.max(1, Math.ceil(((existing?.expires_at ?? nextExpiry) - now) / 1000)),
  };
}

async function hasActiveClaim(database: D1Like, key: string, now: number) {
  const existing = await database.prepare(
    "SELECT count, expires_at FROM storygen_request_limits WHERE key = ?1",
  ).bind(key).first<{ count: number; expires_at: number }>();
  return Boolean(
    existing
    && Number.isFinite(existing.count)
    && existing.count > 0
    && Number.isFinite(existing.expires_at)
    && existing.expires_at > now,
  );
}

async function releaseClaimedBuckets(database: D1Like, claimedBuckets: ClaimedBucket[]) {
  for (const bucket of [...claimedBuckets].reverse()) {
    try {
      await database.prepare(
        "UPDATE storygen_request_limits SET count = count - 1 WHERE key = ?1 AND expires_at = ?2 AND count > 0",
      ).bind(bucket.key, bucket.expiresAt).run();
    } catch (error) {
      console.error("StoryGen spending-guard rollback failed", error instanceof Error ? error.message : error);
    }
  }
  claimedBuckets.length = 0;
}

async function readBucket(database: D1Like, key: string, limit: number, now: number): Promise<AllowanceBucket> {
  const row = await database.prepare(
    "SELECT count, expires_at FROM storygen_request_limits WHERE key = ?1",
  ).bind(key).first<{ count: number; expires_at: number }>();
  if (!row || !Number.isFinite(row.expires_at) || row.expires_at <= now) {
    return { limit, remaining: limit, resetsAt: null };
  }
  const count = Number.isFinite(row.count) ? Math.max(0, row.count) : limit;
  return {
    limit,
    remaining: Math.max(0, Math.min(limit, limit - count)),
    resetsAt: row.expires_at,
  };
}

async function deleteExpiredBuckets(database: D1Like, now: number) {
  // Opportunistic cleanup keeps one short-lived row per active anonymous
  // fingerprint or art pass and removes it after the limit window ends.
  await database.prepare(
    "DELETE FROM storygen_request_limits WHERE expires_at <= ?1",
  ).bind(now).run();
}

async function clientFingerprint(request: Request, secret: string) {
  const forwarded = request.headers.get("cf-connecting-ip")
    ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? "unknown-client";
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`storygen-spending-guard:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(forwarded));
  return toBase64Url(new Uint8Array(signature));
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return toBase64Url(new Uint8Array(digest));
}

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function guardUnavailable(): GuardResult {
  return {
    ok: false,
    status: 503,
    error: "StoryGen paused generation because its API-credit safety guard is unavailable. Please try again shortly.",
  };
}

function allowanceUnavailable(): StoryGenerationAllowanceResult {
  return {
    ok: false,
    status: 503,
    error: "StoryGen could not check the family’s story allowance just now.",
  };
}

function rateLimited(
  retryAfterSeconds: number,
  error = "StoryGen is taking a short rest to protect the family’s API credits. Please try again later.",
  reason?: GuardResult["reason"],
): GuardResult {
  return { ok: false, status: 429, error, retryAfterSeconds, ...(reason ? { reason } : {}) };
}
