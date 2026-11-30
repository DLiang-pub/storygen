import { authorizeReviewedStory } from "../generation-token.js";

export async function createReviewAuthorizationResponse(request, runtime) {
  if (runtime?.STORYGEN2_RUNTIME_KIND !== "private-local") return Response.json({ error: "Not found." }, { status: 404 });
  if (request.headers.get("origin") !== new URL(request.url).origin) return Response.json({ error: "Open this story from StoryGen." }, { status: 403 });
  const supplied = request.headers.get("authorization")?.replace(/^Bearer /u, "") ?? "";
  const expected = runtime.STORYGEN2_PREPARATION_SECRET ?? "";
  if (!sameSecret(supplied, expected)) return Response.json({ error: "Not found." }, { status: 404 });
  if (!runtime.OPENAI_API_KEY) return Response.json({ error: "Story approval is unavailable." }, { status: 503 });
  // The caller holds a signed, expiring review pass. Never accept replacement
  // page text or a browser-supplied plan when issuing media authorization.
  const reader = request.body?.getReader();
  let size = 0;
  const chunks = [];
  try {
    while (reader) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 210_000) { await reader.cancel(); return Response.json({ error: "That review is too large." }, { status: 413 }); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    const body = JSON.parse(new TextDecoder().decode(bytes));
    if (!Number.isFinite(body.approvedAt) || body.approvedAt > Date.now() + 60_000 || Date.now() - body.approvedAt >= 2 * 60 * 60 * 1000) return Response.json({ error: "This approval has expired." }, { status: 410 });
    const tokens = await authorizeReviewedStory(body.reviewToken, runtime.OPENAI_API_KEY, body.approvedAt);
    return tokens ? Response.json(tokens, { headers: { "Cache-Control": "no-store" } })
      : Response.json({ error: "This story review has expired. Start a new story with the same choices." }, { status: 410 });
  } catch { return Response.json({ error: "That story review could not be opened." }, { status: 400 }); }
  finally { reader?.releaseLock(); }
}


function sameSecret(left, right) {
  if (!/^[a-f0-9]{64}$/u.test(left) || !/^[a-f0-9]{64}$/u.test(right)) return false;
  let difference = 0;
  for (let index = 0; index < 64; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}
