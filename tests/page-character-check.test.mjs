// One page rendering the crayon child as a photographic boy ruins a book whose
// other eight pages are perfect. Every page is judged alone against the
// character sheet, so no page can pass on its neighbours' behalf.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  buildCharacterCheckRequest,
  characterCheckCorrection,
  characterCheckFailureCode,
  characterCheckPasses,
  checkPageCharacter,
  CHARACTER_CHECK_THRESHOLD,
  CHARACTER_CHECK_TIMEOUT_MS,
  inspectCharacterCheckOutput,
} from "../app/api/generate-page-image/character-check.js";

const goodVerdict = {
  sameChild: true,
  sameIllustrationStyle: true,
  photographic: false,
  score: 88,
};

function providerBody(verdict) {
  return { output: [{ content: [{ text: JSON.stringify(verdict) }] }] };
}

test("the check reads the sheet and the page, and nothing else", () => {
  const request = buildCharacterCheckRequest({
    referenceDataUrl: "data:image/webp;base64,REF",
    pageDataUrl: "data:image/webp;base64,PAGE",
    pageNumber: 5,
  });
  const content = request.input[0].content;
  const images = content.filter((part) => part.type === "input_image");
  assert.equal(images.length, 2);
  assert.equal(images[0].image_url, "data:image/webp;base64,REF");
  assert.equal(images[1].image_url, "data:image/webp;base64,PAGE");
  // Low detail keeps a nine-page story's worth of checks affordable.
  assert.ok(images.every((image) => image.detail === "low"));
  assert.equal(request.store, false);
  assert.equal(request.text.format.strict, true);

  // It judges the child, not the story.
  const prompt = content[0].text;
  assert.match(prompt, /Judge the child only/);
  assert.ok(!/moral|villain|want/iu.test(prompt), prompt);
});

test("a page fails on any single defect, whatever its score", () => {
  assert.equal(characterCheckPasses(goodVerdict), true);
  assert.equal(characterCheckPasses({ ...goodVerdict, photographic: true }), false);
  assert.equal(characterCheckPasses({ ...goodVerdict, sameChild: false }), false);
  assert.equal(characterCheckPasses({ ...goodVerdict, sameIllustrationStyle: false }), false);
  assert.equal(
    characterCheckPasses({ ...goodVerdict, score: CHARACTER_CHECK_THRESHOLD - 1 }),
    false,
  );
  assert.equal(
    characterCheckPasses({ ...goodVerdict, score: CHARACTER_CHECK_THRESHOLD }),
    true,
  );
});

test("a malformed or missing verdict is unavailable, never a failure", () => {
  assert.equal(inspectCharacterCheckOutput(providerBody(goodVerdict)).kind, "verdict");
  for (const body of [
    {},
    { output: [] },
    { output: [{ content: [{ text: "not json" }] }] },
    providerBody({ ...goodVerdict, score: 140 }),
    providerBody({ ...goodVerdict, score: "high" }),
    providerBody({ sameChild: true }),
  ]) {
    assert.equal(inspectCharacterCheckOutput(body).kind, "unavailable", JSON.stringify(body));
  }
});

test("the correction names the defect the painter has to fix", () => {
  const photoreal = characterCheckCorrection({
    ...goodVerdict,
    photographic: true,
    sameIllustrationStyle: false,
    score: 20,
  });
  assert.match(photoreal, /photorealistic/i);
  assert.match(photoreal, /illustration medium/i);

  const wrongBoy = characterCheckCorrection({ ...goodVerdict, sameChild: false, score: 40 });
  assert.match(wrongBoy, /same boy/i);
});

test("the unchanged character judge receives a thirty-second response window", async (t) => {
  const controller = new AbortController();
  const timeouts = [];
  t.mock.method(AbortSignal, "timeout", (ms) => { timeouts.push(ms); return controller.signal; });
  const result = await checkPageCharacter({
    apiKey: "test-key", referenceDataUrl: "data:image/webp;base64,REF",
    pageDataUrl: "data:image/webp;base64,PAGE", pageNumber: 4,
    fetchImpl: async (_url, init) => {
      assert.equal(init.signal, controller.signal);
      const body = JSON.parse(init.body);
      assert.equal(body.model, "gpt-5.6-terra");
      assert.deepEqual(body.reasoning, { effort: "low" });
      return Response.json(providerBody(goodVerdict));
    },
  });
  assert.equal(CHARACTER_CHECK_TIMEOUT_MS, 30_000);
  assert.deepEqual(timeouts, [30_000]);
  assert.deepEqual(result, { kind: "verdict", verdict: goodVerdict });
});

test("unavailable checks report bounded failure reasons without provider details", async () => {
  const options = { apiKey: "test-key", referenceDataUrl: "reference", pageDataUrl: "page", pageNumber: 2 };
  for (const [fetchImpl, expected] of [
    [async () => { throw new DOMException("Private provider detail", "TimeoutError"); }, "timeout"],
    [async () => { throw new TypeError("Private transport detail"); }, "transport"],
    [async () => Response.json({ error: "Private provider detail" }, { status: 429 }), "http-429"],
    [async () => Response.json({ error: "Private provider detail" }, { status: 503 }), "http-503"],
    [async () => new Response("Private malformed response"), "invalid-response"],
    [async () => Response.json({ output: [] }), "invalid-response"],
  ]) {
    const result = await checkPageCharacter({ ...options, fetchImpl });
    assert.equal(result.kind, "unavailable");
    assert.equal(characterCheckFailureCode(result), expected);
    assert.doesNotMatch(JSON.stringify(result), /Private/);
  }
  assert.equal(characterCheckFailureCode({ reason: "Private provider detail" }), "unknown");
  assert.equal(characterCheckFailureCode({ reason: "http-error", status: "503 private" }), "unknown");
});

test("the page painter judges each page alone and repaints a failure once", async () => {
  const source = await readFile(
    new URL("../app/api/generate-page-image/page-image-generator.js", import.meta.url),
    "utf8",
  );
  // Per-page pass/fail is the minimum rule: there is no story-level average.
  assert.ok(!/average|mean\(/iu.test(source));
  assert.match(source, /characterCheckPasses\(checked\.verdict, threshold\)/);
  // A repaint costs a second paid image, so it claims budget.
  assert.match(source, /A repaint is a second paid image[\s\S]{0,200}claimGeneration/);
  // A worse repaint must not replace a merely imperfect page.
  assert.match(source, /rechecked\.verdict\.score >= checked\.verdict\.score/);
  // Without a verdict the painted page is delivered rather than withheld.
  assert.match(source, /if \(checked\.kind !== "verdict"\) \{\s*await recordArtRow\("accepted-with-advisories", null, \["check-unavailable", `check-\$\{characterCheckFailureCode\(checked\)\}`\]\);\s*return imageDataUrl;/);
  // Every judged page leaves a bounded score row for threshold tuning.
  assert.match(source, /stage: "art",/);
  assert.match(source, /`score-\$\{verdict\.score\}`/);

  const route = await readFile(
    new URL("../app/api/generate-page-image/route.ts", import.meta.url),
    "utf8",
  );
  assert.match(route, /checkPageCharacter: true/);
});

test('an explicit cutaway checks Sam is absent while retaining the same style and photographic checks', async () => {
  const args = { referenceDataUrl: 'reference', pageDataUrl: 'page', pageNumber: 4, samOutfitId: 'snow-blue' };
  const defaultPrompt = buildCharacterCheckRequest(args).input[0].content[0].text;
  const explicitPrompt = buildCharacterCheckRequest({ ...args, expectedSam: true }).input[0].content[0].text;
  assert.equal(defaultPrompt, explicitPrompt);
  const cutaway = buildCharacterCheckRequest({ ...args, expectedSam: false });
  const prompt = cutaway.input[0].content[0].text;
  assert.match(prompt, /sameChild means the expected absence is honored/);
  assert.match(prompt, /sameIllustrationStyle/); assert.match(prompt, /photographic/);
  assert.doesNotMatch(prompt, /cobalt padded coat|clothing must also match|same face, hair/);
  assert.equal(cutaway.model, buildCharacterCheckRequest(args).model);
  assert.equal(cutaway.max_output_tokens, 900);
  let calls = 0;
  const checked = await checkPageCharacter({ ...args, expectedSam: false, apiKey: 'test-key', fetchImpl: async (_url, init) => {
    calls++; assert.match(JSON.parse(init.body).input[0].content[0].text, /Sam must be absent/);
    return Response.json(providerBody(goodVerdict));
  } });
  assert.equal(calls, 1); assert.equal(checked.kind, 'verdict'); assert.equal(characterCheckPasses(checked.verdict), true);
  const correction = characterCheckCorrection({ ...goodVerdict, sameChild: false, score: 40 }, 'snow-blue', false);
  assert.match(correction, /Remove Sam from this cutaway/);
  assert.doesNotMatch(correction, /Draw the same boy|Keep the approved book outfit|cobalt padded coat/);
});
