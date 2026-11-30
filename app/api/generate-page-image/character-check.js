import { samOutfit } from "../../sam-wardrobe.js";
// One page can ruin a book.
//
// Nine pages are painted independently, and a single one drifting off-style —
// the crayon child rendered as a photographic boy — breaks the read even when
// the other eight are perfect. Any story-level average hides exactly that page,
// so every page is judged on its own against the canonical character sheet and
// must pass by itself. That is the minimum rule: no page passes on its
// neighbours' behalf.
//
// The check reads two pictures and returns four small values. It sees no story
// text, no prompts and no credentials, and it is advisory infrastructure: when
// it cannot reach a verdict the page is delivered unchanged, because a missing
// opinion is not evidence of a bad page.

export const CHARACTER_CHECK_MODEL = "gpt-5.6-terra";
export const CHARACTER_CHECK_THRESHOLD = 70;
export const CHARACTER_CHECK_TIMEOUT_MS = 30_000;

const characterCheckSchema = {
  type: "object",
  additionalProperties: false,
  required: ["sameChild", "sameIllustrationStyle", "photographic", "score"],
  properties: {
    sameChild: { type: "boolean" },
    sameIllustrationStyle: { type: "boolean" },
    photographic: { type: "boolean" },
    score: { type: "integer", minimum: 0, maximum: 100 },
  },
};

export function buildCharacterCheckRequest({ referenceDataUrl, pageDataUrl, pageNumber, samOutfitId, expectedSam = true }) {
  const outfit = samOutfit(samOutfitId);
  return {
    model: CHARACTER_CHECK_MODEL,
    store: false,
    // 26 pages have been judged and none failed, including at least one that a
    // parent flagged on sight — a judge with no thinking budget waves pages
    // through. Reasoning tokens bill against max_output_tokens.
    reasoning: { effort: "low" },
    max_output_tokens: 900,
    input: [{
      role: "user",
      content: [
        {
          type: "input_text",
          text: expectedSam ? `The first picture is the character sheet for a child called Sam in a children's picture book. The second is page ${pageNumber} of that book. Judge only whether page ${pageNumber} draws the same child in the same illustrated style. Return only the requested JSON.\n\n- sameChild is true when the child on the page is recognisably the boy on the character sheet: same face, hair, skin tone and child proportions. ${outfit ? `The identity sheet's clothes are deliberately replaced for this book. Judge clothing against this approved outfit instead: ${outfit.description}. Do not penalize differences from the sheet's clothes. Practical helmets, life vests and mittens may be worn when the scene requires them.` : 'The clothing must also match the character sheet.'}\n- sameIllustrationStyle is true when the page uses the same illustration medium and finish as the sheet.\n- photographic is true when the page looks like a photograph or a photorealistic render of a real child rather than an illustration.\n- score is 0-100 for how well the page matches the sheet as the same character in the same style. A page a parent would notice as wrong belongs below 70.\n- Scenery, lighting, camera angle, pose and other characters are irrelevant. Judge the child only.\n- Be strict. If you are unsure whether the child is illustrated or photographic, set photographic to true. A photorealistic or 3D-rendered child belongs below 30 regardless of resemblance.`
            : `The first picture identifies Sam and the book's painted illustration style. The second is page ${pageNumber}, a deliberate cutaway where Sam must be absent. Other planned figures may appear. Return only the requested JSON.\n\n- For this cutaway, sameChild means the expected absence is honored: true when Sam is absent, false when the boy from the reference has been added. Do not reject the page merely because another planned character is present.\n- sameIllustrationStyle is true when the page uses the same painted medium and finish as the reference. Judge the whole scene's rendering style.\n- photographic is true when the scene or its figures look photographic or photorealistic rather than illustrated.\n- score is 0-100 for honoring Sam's absence and the illustrated style. An added Sam belongs below 70; a photographic or 3D-rendered scene belongs below 30.\n- Do not require Sam, his outfit or a matching replacement child to appear. Scenery, lighting, camera angle and the other figures' designs need not match the reference.`,
        },
        { type: "input_image", image_url: referenceDataUrl, detail: "low" },
        { type: "input_image", image_url: pageDataUrl, detail: "low" },
      ],
    }],
    text: {
      verbosity: "low",
      format: {
        type: "json_schema",
        name: "storygen_page_character_check",
        strict: true,
        schema: characterCheckSchema,
      },
    },
  };
}

export function inspectCharacterCheckOutput(responseBody) {
  const outputText = findOutputText(responseBody);
  if (!outputText) return { kind: "unavailable", reason: "invalid-response" };
  let verdict;
  try {
    verdict = JSON.parse(outputText);
  } catch {
    return { kind: "unavailable", reason: "invalid-response" };
  }
  if (!verdict
    || typeof verdict !== "object"
    || Array.isArray(verdict)
    || typeof verdict.sameChild !== "boolean"
    || typeof verdict.sameIllustrationStyle !== "boolean"
    || typeof verdict.photographic !== "boolean"
    || !Number.isInteger(verdict.score)
    || verdict.score < 0
    || verdict.score > 100) {
    return { kind: "unavailable", reason: "invalid-response" };
  }
  return { kind: "verdict", verdict };
}

export function characterCheckPasses(verdict, threshold = CHARACTER_CHECK_THRESHOLD) {
  return verdict.sameChild
    && verdict.sameIllustrationStyle
    && !verdict.photographic
    && verdict.score >= threshold;
}

/**
 * Why the page was rejected, in the words the painter needs to hear. Kept short
 * and concrete so it strengthens the next prompt rather than confusing it.
 */
export function characterCheckCorrection(verdict, samOutfitId, expectedSam = true) {
  const outfit = samOutfit(samOutfitId);
  const faults = [];
  if (verdict.photographic) {
    faults.push("Do not render a photograph or a photorealistic child. This is an illustrated picture book.");
  }
  if (!verdict.sameIllustrationStyle) {
    faults.push("Match the illustration medium and finish of the character sheet exactly.");
  }
  if (!verdict.sameChild) {
    faults.push(expectedSam ? "Draw the same boy as the character sheet: same face, hair, skin tone and child proportions." : "Remove Sam from this cutaway. Show only the figures listed for this page; do not replace him with another child.");
  }
  if (faults.length === 0) {
    faults.push(expectedSam ? "Follow the character sheet more closely for the child's face, hair and illustrated proportions." : "Follow the reference's painted illustration medium and finish, with Sam remaining off-page.");
  }
  if (expectedSam) faults.push(outfit ? `Keep the approved book outfit: ${outfit.description}. Do not restore the identity sheet’s clothes.` : "Keep the character sheet’s clothing.");
  return `CORRECTION — the previous attempt at this page did not match the character sheet. ${faults.join(" ")}`;
}

/**
 * Runs the check. Never throws: a page is only reported as failing when a
 * verdict actually says so.
 */
export async function checkPageCharacter({
  fetchImpl,
  apiKey,
  referenceDataUrl,
  pageDataUrl,
  pageNumber,
  samOutfitId,
  expectedSam = true,
  timeoutMs,
  signal,
}) {
  let requestSignal;
  try {
    requestSignal = signal ?? AbortSignal.timeout(timeoutMs ?? CHARACTER_CHECK_TIMEOUT_MS);
    const response = await fetchImpl("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      signal: requestSignal,
      body: JSON.stringify(buildCharacterCheckRequest({
        referenceDataUrl,
        pageDataUrl,
        pageNumber,
        samOutfitId,
        expectedSam,
      })),
    });
    if (!response.ok) return { kind: "unavailable", reason: "http-error", status: response.status };
    return inspectCharacterCheckOutput(await response.json());
  } catch (error) {
    // Keep diagnostics bounded: never persist provider messages, references,
    // or request details when a character verdict is unavailable.
    const reason = error?.name === "TimeoutError" || requestSignal?.reason?.name === "TimeoutError"
      ? "timeout" : requestSignal?.aborted ? "aborted"
        : error instanceof SyntaxError ? "invalid-response" : "transport";
    return { kind: "unavailable", reason };
  }
}

export function characterCheckFailureCode(result) {
  if (result?.reason === "http-error" && Number.isInteger(result.status) && result.status >= 400 && result.status <= 599) return `http-${result.status}`;
  return ["timeout", "aborted", "invalid-response", "transport"].includes(result?.reason) ? result.reason : "unknown";
}

function findOutputText(responseBody) {
  const output = Array.isArray(responseBody?.output) ? responseBody.output : [];
  for (const item of output) {
    const content = Array.isArray(item?.content) ? item.content : [];
    for (const part of content) {
      if (typeof part?.text === "string" && part.text.length > 0) return part.text;
    }
  }
  return typeof responseBody?.output_text === "string" && responseBody.output_text.length > 0
    ? responseBody.output_text
    : "";
}
