import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("the Claude storyteller stays wired end to end", async () => {
  const provider = await readFile(
    new URL("../app/api/claude-story-provider.js", import.meta.url),
    "utf8",
  );
  assert.match(provider, /export function createClaudeStoryFetch/);

  for (const route of ["../app/api/generate-story/route.ts", "../app/api/generate-story-status/route.ts"]) {
    const source = await readFile(new URL(route, import.meta.url), "utf8");
    assert.match(source, /createClaudeStoryFetch/, `${route} must hand the Claude shim to the pipeline`);
    assert.match(source, /ANTHROPIC_API_KEY/, `${route} must read the Anthropic key`);
    assert.match(source, /waitUntil/, `${route} must import waitUntil for the relay pump`);
  }

  const runScript = await readFile(new URL("../scripts/local/start.mjs", import.meta.url), "utf8");
  assert.match(runScript, /parseEnv/, "the portable launcher must load local credentials");
  assert.match(runScript, /ANTHROPIC_API_KEY/, "the run script must inject the Anthropic key");
});
