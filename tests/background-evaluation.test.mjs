import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { runBackgroundEvaluation } from "../scripts/background-evaluation.mjs";

async function options(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "storygen-evaluation-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return { apiKey: "private-test-key", checkpointPath: path.join(root, "writer.json"), sleep: async () => {} };
}
const request = { model: "gpt-6-astra", input: "A nine-page story", reasoning: { effort: "low" } };
const complete = { id: "resp_saved", status: "completed", output: [] };

test("an interrupted evaluation resumes its paid background draft without resubmitting", async (t) => {
  const config = await options(t);
  const methods = [];
  let disconnected = true;
  const fetchImpl = async (url, init) => {
    methods.push(init.method);
    if (init.method === "POST") {
      assert.equal(JSON.parse(init.body).background, true);
      assert.equal(JSON.parse(init.body).stream, false);
      return Response.json({ id: "resp_saved", status: "in_progress" });
    }
    assert.equal(url, "https://api.openai.com/v1/responses/resp_saved");
    if (disconnected) throw new TypeError("Connection lost");
    return Response.json(complete);
  };
  await assert.rejects(runBackgroundEvaluation(request, { ...config, fetchImpl }), /saved response can be resumed/);
  assert.deepEqual(methods, ["POST", "GET", "GET", "GET"]);
  assert.doesNotMatch(await readFile(config.checkpointPath, "utf8"), /private-test-key/);
  disconnected = false;
  assert.deepEqual(await runBackgroundEvaluation(request, { ...config, fetchImpl }), complete);
  assert.equal(methods.filter((method) => method === "POST").length, 1);
  const count = methods.length;
  await runBackgroundEvaluation(request, { ...config, fetchImpl });
  assert.equal(methods.length, count, "completed checkpoints need no network calls");
  await assert.rejects(runBackgroundEvaluation({ ...request, input: "Different story" }, { ...config, fetchImpl }), /different request/);
  assert.equal(methods.length, count);
});

test("an unacknowledged start is never automatically bought again", async (t) => {
  const config = await options(t); let calls = 0;
  const fetchImpl = async () => { calls++; throw new TypeError("Connection lost before acknowledgement"); };
  await assert.rejects(runBackgroundEvaluation(request, { ...config, fetchImpl }), /No paid request was resubmitted/);
  await assert.rejects(runBackgroundEvaluation(request, { ...config, fetchImpl }), /uncertain outcome/);
  assert.equal(calls, 1);
});
