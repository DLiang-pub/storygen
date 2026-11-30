import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const pageUrl = new URL("../app/page.tsx", import.meta.url);
const stylesUrl = new URL("../app/globals.css", import.meta.url);

test("generated narration is lazy, signed, cached per page, and bounded by a timeout", async () => {
  const page = await readFile(pageUrl, "utf8");
  const loader = page.match(
    /const loadOrCreatePageNarration = useCallback\(async \(([\s\S]*?)\n  \}, \[\]\);/,
  )?.[0];

  assert.ok(loader, "page narration loader should exist");
  assert.ok(
    loader.indexOf("loadStoredPageNarration(storyId, pageNumber, cacheKey")
      < loader.indexOf('fetch("/api/generate-page-narration"'),
    "the local cache must be checked before a paid request",
  );
  assert.match(loader, /JSON\.stringify\(\{ artToken: storyArtToken, pageNumber \}\)/);
  assert.match(loader, /saveStoredPageNarration\(\{ storyId, pageNumber, audioData, cacheKey \}\)/);
  assert.match(loader, /window\.setTimeout\(\(\) => controller\.abort\(\), NARRATION_REQUEST_TIMEOUT_MS\)/);
  assert.equal(
    page.match(/fetch\("\/api\/generate-page-narration"/g)?.length,
    1,
    "narration should only be requested through the on-demand loader",
  );
});

test("continuous play advances pages and only generated playback prefetches the next two", async () => {
  const page = await readFile(pageUrl, "utf8");
  const reader = page.match(/const readAloud = \(\) => \{([\s\S]*?)\n  \};\n\n  const upsertArchivedSummary/)?.[1];

  assert.ok(reader, "read-aloud controller should exist");
  assert.match(
    reader,
    /for \(const nextIndex of \[index \+ 1, index \+ 2\]\)/,
  );
  assert.match(
    reader,
    /audioEl\.play\(\)\.then\(\(\) => \{[\s\S]{0,200}?prefetchFollowingPages\(index\);/,
    "generated narration should prefetch only after audio starts",
  );
  assert.match(reader, /window\.speechSynthesis\.speak\(speech\)/);
  assert.equal(
    reader.match(/prefetchFollowingPages\(index\)/g)?.length,
    1,
    "browser fallback must not amplify a provider outage or spend on audio it cannot play",
  );
  assert.match(reader, /for \(let index = firstIndex; index < activeStoryRef\.current\.length; index \+= 1\)/);
  assert.match(reader, /pageRef\.current = index;\s*setPage\(index\);/);
  assert.match(reader, /void narrateFrom\(page\);/);
});

test("narration plays through a media element the silent switch cannot mute", async () => {
  const page = await readFile(pageUrl, "utf8");
  const stop = page.match(/const stopReading = useCallback\(\(\) => \{([\s\S]*?)\n  \}, \[\]\);/)?.[1];

  assert.ok(stop, "stop-reading handler should exist");
  assert.match(stop, /speechRun\.current \+= 1/);
  assert.match(stop, /narrationPlaybackFinish\.current = null;\s*finishPlayback\?\.\(false\)/);
  assert.match(stop, /audioEl\.pause\(\)/);
  assert.match(stop, /window\.speechSynthesis\?\.cancel\(\)/);
  // The iPhone hardware silent switch mutes Web Audio but not <audio>; the
  // reader must never route narration through an AudioContext again.
  assert.ok(!page.includes("AudioContext"), "narration must not use Web Audio");
  assert.match(page, /const SILENT_UNLOCK_WAV = "data:audio\/wav;base64,/);
  assert.match(page, /audioEl\.src = SILENT_UNLOCK_WAV;\s*void audioEl\.play\(\)\.catch/);
  assert.match(page, /const settle = \(completed: boolean\) => \{/);
  assert.match(page, /if \(narrationPlaybackFinish\.current === settle\) narrationPlaybackFinish\.current = null/);
  assert.match(page, /if \(!visible\) \{\s*if \(narrationPlaybackFinish.current\) pauseReading\(\)/);
  assert.match(page, /URL\.revokeObjectURL\(clipUrl\)/);
});

test("the reader visibly discloses AI narration and its browser fallback", async () => {
  const [page, styles] = await Promise.all([
    readFile(pageUrl, "utf8"),
    readFile(stylesUrl, "utf8"),
  ]);

  assert.match(page, /Read-aloud uses an AI-generated voice\./);
  assert.match(page, /A browser voice takes over if live narration is unavailable\./);
  assert.match(page, /className="narration-disclosure" role="status" aria-live="polite"/);
  assert.match(styles, /\.narration-disclosure \{[\s\S]*?font-size: var\(--type-caption\)/);
  assert.match(styles, /\.narration-disclosure strong \{[\s\S]*?color: var\(--blue\)/);
});
