// One prose pass per outline.
//
// A story job pass is the only state the server keeps, so a device that keeps
// replaying an outline-stage pass makes the server redo outline completion —
// including launching a fresh background prose response — on every poll. Each
// abandoned launch is a full paid generation. This claim bounds that: the first
// launch for an outline wins, and every later attempt reuses the same prose
// response instead of starting another one.
//
// It stores two provider response identifiers and an expiry. No story text,
// prompts, pictures, credentials, or client identifiers are written here.

// Comfortably longer than the 25-minute story pipeline, so a claim outlives any
// device that is still polling the same outline.
export const PROSE_LAUNCH_CLAIM_TTL_MS = 40 * 60 * 1000;
const PROVIDER_ID_PATTERN = /^resp_[A-Za-z0-9_-]{1,120}$/u;

function isProviderResponseId(value) {
  return typeof value === "string" && PROVIDER_ID_PATTERN.test(value);
}

/**
 * Returns the prose response already launched for this outline, or "" when the
 * outline is unclaimed. A missing or failing database yields "" so generation
 * continues normally without the backstop.
 */
export async function readProseLaunchClaim({ database, outlineResponseId, now = Date.now() }) {
  if (!database || !isProviderResponseId(outlineResponseId)) return "";
  try {
    const row = await database
      .prepare(
        "SELECT prose_response_id AS proseResponseId FROM storygen_prose_launches WHERE outline_response_id = ? AND expires_at > ?",
      )
      .bind(outlineResponseId, now)
      .first();
    const claimed = row?.proseResponseId;
    return isProviderResponseId(claimed) ? claimed : "";
  } catch (error) {
    console.warn(
      "StoryGen prose launch claim lookup failed",
      error instanceof Error ? error.message : error,
    );
    return "";
  }
}

/**
 * Records this outline's prose response and reports which one actually won.
 *
 * Two concurrent polls can both launch before either records. The insert is
 * conditional, so the return value is authoritative: when it differs from
 * `proseResponseId`, this caller lost the race and must cancel the response it
 * just started.
 */
export async function claimProseLaunch({
  database,
  outlineResponseId,
  proseResponseId,
  now = Date.now(),
}) {
  if (!database
    || !isProviderResponseId(outlineResponseId)
    || !isProviderResponseId(proseResponseId)) {
    return { ok: true, proseResponseId, recorded: false };
  }
  try {
    // Replace only an expired claim, so a live one always wins the race.
    await database
      .prepare(
        `INSERT INTO storygen_prose_launches (outline_response_id, prose_response_id, expires_at)
         VALUES (?, ?, ?)
         ON CONFLICT(outline_response_id) DO UPDATE SET
           prose_response_id = excluded.prose_response_id,
           expires_at = excluded.expires_at
         WHERE storygen_prose_launches.expires_at <= ?`,
      )
      .bind(outlineResponseId, proseResponseId, now + PROSE_LAUNCH_CLAIM_TTL_MS, now)
      .run();

    const winner = await readProseLaunchClaim({ database, outlineResponseId, now });
    if (!winner) return { ok: true, proseResponseId, recorded: false };
    return {
      ok: winner === proseResponseId,
      proseResponseId: winner,
      recorded: true,
    };
  } catch (error) {
    console.warn(
      "StoryGen prose launch claim failed",
      error instanceof Error ? error.message : error,
    );
    return { ok: true, proseResponseId, recorded: false };
  }
}

/**
 * Releases a claim whose prose response was cancelled, so a corrected outline
 * can launch a fresh pass.
 */
export async function releaseProseLaunchClaim({ database, outlineResponseId }) {
  if (!database || !isProviderResponseId(outlineResponseId)) return false;
  try {
    await database
      .prepare("DELETE FROM storygen_prose_launches WHERE outline_response_id = ?")
      .bind(outlineResponseId)
      .run();
    return true;
  } catch (error) {
    console.warn(
      "StoryGen prose launch claim release failed",
      error instanceof Error ? error.message : error,
    );
    return false;
  }
}
