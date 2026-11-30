import { lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDirectory, "../..");
const builtConfigPath = path.join(projectRoot, "dist/server/wrangler.json");
const builtServerPath = path.join(projectRoot, "dist/server/index.js");
const builtClientPath = path.join(projectRoot, "dist/client");
const migrationsPath = path.join(projectRoot, "drizzle");
const runtimeDirectory = path.join(projectRoot, ".wrangler/local");
const runtimeConfigPath = path.join(runtimeDirectory, "wrangler.json");
const customVillainRoot = path.join(builtClientPath, ".storygen-local/custom-villains");
const customVillainManifestPath = path.join(customVillainRoot, "manifest.json");

const builtConfig = JSON.parse(await readFile(builtConfigPath, "utf8"));
if (!builtConfig.main || !Array.isArray(builtConfig.d1_databases)) {
  throw new Error("The StoryGen2 build did not produce the expected Worker configuration.");
}

const relativeFromRuntime = (target) =>
  path.relative(runtimeDirectory, target).split(path.sep).join("/");

const customVillainCount = await validatePrivateCustomVillainRelease();
const runWorkerFirst = new Set(builtConfig.assets?.run_worker_first ?? []);
runWorkerFirst.add("/.storygen-local/*");

const runtimeConfig = {
  ...builtConfig,
  name: "storygen2-local",
  vars: {
    ...(builtConfig.vars ?? {}),
    STORYGEN2_RUNTIME_KIND: "private-local",
  },
  main: relativeFromRuntime(builtServerPath),
  observability: { enabled: false },
  assets: builtConfig.assets
    ? {
        ...builtConfig.assets,
        directory: relativeFromRuntime(builtClientPath),
        run_worker_first: [...runWorkerFirst],
      }
    : undefined,
  d1_databases: builtConfig.d1_databases.map((database) => ({
    ...database,
    database_name: "storygen2-local",
    migrations_dir: relativeFromRuntime(migrationsPath),
  })),
};

await mkdir(runtimeDirectory, { recursive: true });
await writeFile(runtimeConfigPath, `${JSON.stringify(runtimeConfig, null, 2)}\n`, {
  mode: 0o600,
});

console.log(`Prepared ${path.relative(projectRoot, runtimeConfigPath)} with ${customVillainCount} private custom villain${customVillainCount === 1 ? "" : "s"}.`);

async function validatePrivateCustomVillainRelease() {
  let manifestStat;
  try {
    manifestStat = await lstat(customVillainManifestPath);
  } catch (error) {
    if (error?.code === "ENOENT") return 0;
    throw error;
  }
  await assertReleasePathHasNoLinks(customVillainManifestPath);
  if (!manifestStat.isFile() || manifestStat.isSymbolicLink() || manifestStat.size > 48_000) {
    throw new Error("The private custom villain manifest must be a bounded regular file, not a link.");
  }
  const realCustomVillainRoot = await realpath(customVillainRoot);
  const realManifestPath = await realpath(customVillainManifestPath);
  if (path.dirname(realManifestPath) !== realCustomVillainRoot) {
    throw new Error("The private custom villain manifest escaped its release directory.");
  }
  const text = await readFile(realManifestPath, "utf8");
  if (text.length > 48_000) throw new Error("The private custom villain manifest is too large.");
  const manifest = JSON.parse(text);
  if (manifest?.version !== 1 || !Array.isArray(manifest.villains) || manifest.villains.length > 12) {
    throw new Error("The private custom villain manifest has an unsupported shape.");
  }
  const seen = new Set();
  for (const villain of manifest.villains) {
    if (!villain || typeof villain !== "object"
      || villain.custom !== true
      || typeof villain.id !== "string"
      || !/^custom-[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/u.test(villain.id)
      || seen.has(villain.id)
      || typeof villain.referencePath !== "string"
      || villain.referencePath !== `/.storygen-local/custom-villains/images/${villain.id}.webp`
      || villain.mime !== "image/webp"
      || !Number.isInteger(villain.bytes)
      || villain.bytes < 100
      || villain.bytes > 2_000_000
      || typeof villain.sha256 !== "string"
      || !/^[a-f0-9]{64}$/u.test(villain.sha256)) {
      throw new Error("The private custom villain manifest contains an invalid entry.");
    }
    seen.add(villain.id);
    const relativeReference = villain.referencePath.slice(1);
    const referenceFile = path.resolve(builtClientPath, relativeReference);
    if (path.dirname(referenceFile) !== path.join(customVillainRoot, "images")) {
      throw new Error("A private custom villain reference escaped its release directory.");
    }
    await assertReleasePathHasNoLinks(referenceFile);
    const referenceStat = await lstat(referenceFile);
    if (referenceStat.isSymbolicLink()
      || !referenceStat.isFile()
      || referenceStat.size < 100
      || referenceStat.size > 2_000_000) {
      throw new Error("A private custom villain reference has an invalid size.");
    }
    const realReferenceFile = await realpath(referenceFile);
    if (path.dirname(realReferenceFile) !== path.join(realCustomVillainRoot, "images")) {
      throw new Error("A private custom villain reference escaped its release directory.");
    }
    const referenceBytes = await readFile(realReferenceFile);
    if (referenceBytes.subarray(0, 4).toString("ascii") !== "RIFF"
      || referenceBytes.subarray(8, 12).toString("ascii") !== "WEBP") {
      throw new Error("A private custom villain reference is not a canonical WebP.");
    }
    const digest = createHash("sha256").update(referenceBytes).digest("hex");
    if (digest !== villain.sha256 || referenceStat.size !== villain.bytes) {
      throw new Error("A private custom villain reference does not match its manifest digest.");
    }
  }
  return manifest.villains.length;
}

async function assertReleasePathHasNoLinks(candidate) {
  const rootInfo = await lstat(builtClientPath);
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    throw new Error("The built client release must be a regular directory, not a link.");
  }
  const relative = path.relative(builtClientPath, candidate);
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Private custom villain data escaped the built client release.");
  }
  let current = builtClientPath;
  for (const component of relative.split(path.sep)) {
    current = path.join(current, component);
    const info = await lstat(current);
    if (info.isSymbolicLink()) {
      throw new Error("Private custom villain release paths must not contain symbolic links.");
    }
  }
}
