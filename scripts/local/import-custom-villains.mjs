import {
  lstat,
  mkdtemp,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

export const CUSTOM_VILLAIN_MANIFEST_VERSION = 1;
export const CUSTOM_VILLAIN_MAX_COUNT = 12;
export const CUSTOM_VILLAIN_MAX_IMAGE_BYTES = 2_000_000;
export const CUSTOM_VILLAIN_MIN_IMAGE_BYTES = 100;
export const CUSTOM_VILLAIN_MAX_INPUT_EDGE = 4_096;
export const CUSTOM_VILLAIN_MAX_INPUT_PIXELS = 12_000_000;
export const CUSTOM_VILLAIN_CANONICAL_EDGE = 1_600;
export const PRIVATE_ASSET_PREFIX = "/.storygen-local/custom-villains";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const defaultProjectRoot = path.resolve(scriptDirectory, "../..");

export async function importCustomVillains({
  projectRoot = defaultProjectRoot,
  targetRoot,
  sourceConfig = path.join(projectRoot, ".storygen-local/villains.json"),
  sourceArtRoot = path.join(projectRoot, ".storygen-local/villain-art"),
} = {}) {
  const resolvedProjectRoot = path.resolve(projectRoot);
  requireExpectedLocalSourcePaths(resolvedProjectRoot, sourceConfig, sourceArtRoot);
  const resolvedTargetRoot = await resolveExternalPrivateTarget(targetRoot, resolvedProjectRoot);
  const config = await readConfigIfPresent(resolvedProjectRoot, sourceConfig);
  if (config === null) {
    await removeBoundedTargetIfPresent(resolvedTargetRoot);
    return { imported: 0, skipped: true, targetRoot: resolvedTargetRoot };
  }

  const entries = validateConfig(config);
  const validated = [];
  for (const entry of entries) {
    const sourceImage = await resolveAndValidateImage(sourceArtRoot, entry.referenceImage);
    validated.push({ ...entry, sourceImage });
  }

  const parentDirectory = path.dirname(resolvedTargetRoot);
  await mkdir(parentDirectory, { recursive: true, mode: 0o700 });
  const temporaryRoot = await mkdtemp(path.join(parentDirectory, ".custom-villains-"));
  await mkdir(path.join(temporaryRoot, "images"), { recursive: true, mode: 0o700 });

  try {
    const villains = [];
    for (const entry of validated) {
      const targetFilename = `${entry.id}.webp`;
      const targetImage = path.join(temporaryRoot, "images", targetFilename);
      await writeFile(targetImage, entry.sourceImage.data, { mode: 0o600 });
      const referencePath = `${PRIVATE_ASSET_PREFIX}/images/${targetFilename}`;
      villains.push({
        id: entry.id,
        name: entry.name,
        custom: true,
        description: entry.method,
        motive: "To keep using its one troublesome method until Sam stops it.",
        homeTerrain: "the selected story world",
        scale: entry.scaleAndTemperament,
        method: entry.method,
        tell: entry.tell,
        weakness: entry.weakness,
        scaleAndTemperament: entry.scaleAndTemperament,
        referencePath,
        mime: entry.sourceImage.mime,
        bytes: entry.sourceImage.bytes,
        sha256: entry.sourceImage.sha256,
      });
    }

    const manifest = {
      version: CUSTOM_VILLAIN_MANIFEST_VERSION,
      villains,
    };
    await writeFile(
      path.join(temporaryRoot, "manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      { mode: 0o600 },
    );
    await removeBoundedTargetIfPresent(resolvedTargetRoot);
    await rename(temporaryRoot, resolvedTargetRoot);
    return { imported: villains.length, skipped: false, targetRoot: resolvedTargetRoot };
  } catch (error) {
    await rm(temporaryRoot, { recursive: true, force: true });
    throw error;
  }
}

export function validateConfig(config) {
  if (!config || typeof config !== "object" || Array.isArray(config)
    || config.version !== CUSTOM_VILLAIN_MANIFEST_VERSION
    || !Array.isArray(config.villains)) {
    throw new Error("Custom villains need a version-1 object with a villains array.");
  }
  if (config.villains.length > CUSTOM_VILLAIN_MAX_COUNT) {
    throw new Error(`Custom villain rosters can contain at most ${CUSTOM_VILLAIN_MAX_COUNT} entries.`);
  }

  const ids = new Set();
  const names = new Set();
  return config.villains.map((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error(`Custom villain ${index + 1} must be an object.`);
    }
    const name = boundedLine(raw.name, `villain ${index + 1} name`, 2, 60);
    const id = customVillainId(name);
    const foldedName = name.toLocaleLowerCase("en");
    if (ids.has(id) || names.has(foldedName)) {
      throw new Error(`Custom villain names must be unique; ${name} is repeated.`);
    }
    ids.add(id);
    names.add(foldedName);

    const referenceImage = boundedFilename(raw.referenceImage, `villain ${index + 1} referenceImage`);
    return {
      id,
      name,
      referenceImage,
      method: boundedLine(raw.method, `${name} method`, 8, 180),
      tell: boundedLine(raw.tell, `${name} tell`, 4, 180),
      weakness: boundedLine(raw.weakness, `${name} weakness`, 8, 240),
      scaleAndTemperament: boundedLine(
        raw.scaleAndTemperament,
        `${name} scaleAndTemperament`,
        8,
        180,
      ),
    };
  });
}

export function customVillainId(name) {
  const slug = String(name)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 54)
    .replace(/-+$/gu, "");
  if (!slug) throw new Error("A custom villain name needs at least one Latin letter or number.");
  return `custom-${slug}`;
}

export async function assertNoCustomVillainReleaseInside(projectRoot, targetRoot) {
  await resolveExternalPrivateTarget(targetRoot, path.resolve(projectRoot));
  return true;
}

async function resolveExternalPrivateTarget(targetRoot, projectRoot) {
  if (typeof targetRoot !== "string" || targetRoot.trim() === "") {
    throw new Error("Custom villain import needs an explicit private release target.");
  }
  const lexicalTarget = path.resolve(targetRoot);
  assertPrivateTargetSuffix(lexicalTarget);

  let existingAncestor = lexicalTarget;
  const missingSegments = [];
  for (;;) {
    try {
      const info = await lstat(existingAncestor);
      if (existingAncestor === lexicalTarget && info.isSymbolicLink()) {
        throw new Error("Custom villain target must not be a symbolic link.");
      }
      break;
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      const parent = path.dirname(existingAncestor);
      if (parent === existingAncestor) throw error;
      missingSegments.unshift(path.basename(existingAncestor));
      existingAncestor = parent;
    }
  }

  const resolved = path.resolve(await realpath(existingAncestor), ...missingSegments);
  assertPrivateTargetSuffix(resolved);
  const realProjectRoot = await realpath(projectRoot);
  const relative = path.relative(realProjectRoot, resolved);
  if (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))) {
    throw new Error("Custom villains may only be imported into an external private runtime release.");
  }
  return resolved;
}

function assertPrivateTargetSuffix(targetRoot) {
  const normalized = targetRoot.split(path.sep).join("/");
  if (!normalized.endsWith("/.storygen-local/custom-villains")) {
    throw new Error("Custom villain target must end in .storygen-local/custom-villains.");
  }
}

function requireExpectedLocalSourcePaths(projectRoot, sourceConfig, sourceArtRoot) {
  const expectedConfig = path.join(projectRoot, ".storygen-local/villains.json");
  const expectedArtRoot = path.join(projectRoot, ".storygen-local/villain-art");
  if (path.resolve(sourceConfig) !== expectedConfig || path.resolve(sourceArtRoot) !== expectedArtRoot) {
    throw new Error("Custom villain sources must stay in the project's ignored .storygen-local folder.");
  }
}

async function readConfigIfPresent(projectRoot, filename) {
  await assertNoSymlinkComponents(projectRoot, filename);
  let fileInfo;
  try {
    fileInfo = await lstat(filename);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  if (fileInfo.isSymbolicLink() || !fileInfo.isFile()) {
    throw new Error(".storygen-local/villains.json must be a regular file, not a link.");
  }
  if (fileInfo.size > 48_000) {
    throw new Error(".storygen-local/villains.json must be no larger than 48 KB.");
  }
  const realProjectRoot = await realpath(projectRoot);
  const realFilename = await realpath(filename);
  assertPathInside(realProjectRoot, realFilename, "Custom villain config escaped the project.");

  let contents;
  try {
    contents = await readFile(realFilename, "utf8");
  } catch (error) {
    throw error;
  }
  try {
    return JSON.parse(contents);
  } catch {
    throw new Error(".storygen-local/villains.json is not valid JSON.");
  }
}

async function resolveAndValidateImage(sourceArtRoot, filename) {
  const root = path.resolve(sourceArtRoot);
  const candidate = path.resolve(root, filename);
  if (path.dirname(candidate) !== root) {
    throw new Error(`Custom villain image ${filename} must be directly inside villain-art.`);
  }
  await assertNoSymlinkComponents(path.dirname(root), candidate);
  const rootInfo = await lstat(root);
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    throw new Error("Custom villain art folder must be a directory, not a link.");
  }
  const realRoot = await realpath(root);
  const linkInfo = await lstat(candidate);
  if (linkInfo.isSymbolicLink() || !linkInfo.isFile()) {
    throw new Error(`Custom villain image ${filename} must be a regular file, not a link.`);
  }
  const realCandidate = await realpath(candidate);
  if (path.dirname(realCandidate) !== realRoot) {
    throw new Error(`Custom villain image ${filename} escaped villain-art.`);
  }
  const fileInfo = linkInfo;
  if (fileInfo.size < CUSTOM_VILLAIN_MIN_IMAGE_BYTES
    || fileInfo.size > CUSTOM_VILLAIN_MAX_IMAGE_BYTES) {
    throw new Error(`Custom villain image ${filename} must be between 100 bytes and 2 MB.`);
  }
  const fileBytes = await readFile(realCandidate);
  if (fileBytes.length !== fileInfo.size
    || fileBytes.length < CUSTOM_VILLAIN_MIN_IMAGE_BYTES
    || fileBytes.length > CUSTOM_VILLAIN_MAX_IMAGE_BYTES) {
    throw new Error(`Custom villain image ${filename} changed while it was being imported.`);
  }
  const header = new Uint8Array(fileBytes.subarray(0, 16));
  const mime = sniffImageMime(header);
  if (!mime) throw new Error(`Custom villain image ${filename} is not a PNG, JPEG, or WebP file.`);
  const extension = path.extname(filename).toLowerCase();
  const expectedExtensions = mime === "image/png"
    ? new Set([".png"])
    : mime === "image/webp"
      ? new Set([".webp"])
      : new Set([".jpg", ".jpeg"]);
  if (!expectedExtensions.has(extension)) {
    throw new Error(`Custom villain image ${filename} has an extension that does not match its bytes.`);
  }

  let metadata;
  try {
    metadata = await sharp(fileBytes, {
      failOn: "error",
      limitInputPixels: CUSTOM_VILLAIN_MAX_INPUT_PIXELS,
      sequentialRead: true,
    }).metadata();
  } catch {
    throw new Error(`Custom villain image ${filename} could not be decoded safely.`);
  }
  const expectedFormat = mime === "image/png" ? "png" : mime === "image/jpeg" ? "jpeg" : "webp";
  const width = metadata.width;
  const height = metadata.height;
  if (metadata.format !== expectedFormat
    || !Number.isInteger(width) || !Number.isInteger(height)
    || width < 1 || height < 1
    || width > CUSTOM_VILLAIN_MAX_INPUT_EDGE
    || height > CUSTOM_VILLAIN_MAX_INPUT_EDGE
    || width * height > CUSTOM_VILLAIN_MAX_INPUT_PIXELS
    || (metadata.pages ?? 1) !== 1) {
    throw new Error(
      `Custom villain image ${filename} must be one decodable image no larger than 4096px or 12 megapixels.`,
    );
  }

  let normalized;
  try {
    normalized = await sharp(fileBytes, {
      failOn: "error",
      limitInputPixels: CUSTOM_VILLAIN_MAX_INPUT_PIXELS,
      sequentialRead: true,
    })
      .rotate()
      .resize({
        width: CUSTOM_VILLAIN_CANONICAL_EDGE,
        height: CUSTOM_VILLAIN_CANONICAL_EDGE,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 90, alphaQuality: 90, effort: 4 })
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new Error(`Custom villain image ${filename} could not be normalized safely.`);
  }
  const normalizedMetadata = await sharp(normalized.data).metadata();
  const forbiddenChunks = new Set(["ANIM", "ANMF", "EXIF", "ICCP", "XMP "]);
  if (normalized.info.format !== "webp"
    || normalized.info.width > CUSTOM_VILLAIN_CANONICAL_EDGE
    || normalized.info.height > CUSTOM_VILLAIN_CANONICAL_EDGE
    || normalized.data.length < CUSTOM_VILLAIN_MIN_IMAGE_BYTES
    || normalized.data.length > CUSTOM_VILLAIN_MAX_IMAGE_BYTES
    || normalizedMetadata.exif || normalizedMetadata.icc || normalizedMetadata.xmp
    || webpChunkNames(normalized.data).some((chunk) => forbiddenChunks.has(chunk))) {
    throw new Error(`Custom villain image ${filename} did not produce a safe canonical WebP.`);
  }
  return {
    data: normalized.data,
    mime: "image/webp",
    bytes: normalized.data.length,
    sha256: createHash("sha256").update(normalized.data).digest("hex"),
  };
}

async function assertNoSymlinkComponents(ancestor, candidate) {
  const resolvedAncestor = path.resolve(ancestor);
  const resolvedCandidate = path.resolve(candidate);
  assertPathInside(resolvedAncestor, resolvedCandidate, "Custom villain source escaped its local folder.", true);
  const relative = path.relative(resolvedAncestor, resolvedCandidate);
  let current = resolvedAncestor;
  for (const component of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, component);
    try {
      const info = await lstat(current);
      if (info.isSymbolicLink()) {
        throw new Error(`Custom villain source path must not contain symbolic links: ${current}`);
      }
    } catch (error) {
      if (error?.code === "ENOENT") return;
      throw error;
    }
  }
}

function assertPathInside(ancestor, candidate, message, allowEqual = false) {
  const relative = path.relative(ancestor, candidate);
  const inside = (allowEqual && relative === "")
    || (relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative));
  if (!inside) throw new Error(message);
}

async function removeBoundedTargetIfPresent(targetRoot) {
  try {
    const info = await lstat(targetRoot);
    if (info.isSymbolicLink()) {
      throw new Error("Custom villain target must not be a symbolic link.");
    }
  } catch (error) {
    if (error?.code === "ENOENT") return;
    throw error;
  }
  await rm(targetRoot, { recursive: true, force: true });
}

function webpChunkNames(bytes) {
  if (sniffImageMime(bytes.subarray(0, 16)) !== "image/webp") return [];
  const names = [];
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    names.push(bytes.subarray(offset, offset + 4).toString("ascii"));
    const chunkLength = bytes.readUInt32LE(offset + 4);
    offset += 8 + chunkLength + (chunkLength % 2);
  }
  return names;
}

function sniffImageMime(bytes) {
  if (bytes.length >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 12
    && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF"
    && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") {
    return "image/webp";
  }
  return null;
}

function boundedLine(value, label, minimum, maximum) {
  if (typeof value !== "string") throw new Error(`Custom ${label} must be text.`);
  const clean = value.replace(/[\u0000-\u001f\u007f]+/gu, " ").replace(/\s+/gu, " ").trim();
  if (clean.length < minimum || clean.length > maximum) {
    throw new Error(`Custom ${label} must be ${minimum}-${maximum} characters.`);
  }
  return clean;
}

function boundedFilename(value, label) {
  const clean = boundedLine(value, label, 5, 120);
  if (path.basename(clean) !== clean || clean === "." || clean === ".."
    || !/^[a-zA-Z0-9][a-zA-Z0-9._ -]*\.(?:png|jpe?g|webp)$/iu.test(clean)) {
    throw new Error(`Custom ${label} must be one PNG, JPEG, or WebP filename without a path.`);
  }
  return clean;
}

async function runCli() {
  const args = process.argv.slice(2);
  const targetIndex = args.indexOf("--target");
  if (targetIndex < 0 || !args[targetIndex + 1] || args.length !== 2) {
    throw new Error("Usage: node scripts/local/import-custom-villains.mjs --target <external-release-path>");
  }
  const result = await importCustomVillains({ targetRoot: args[targetIndex + 1] });
  if (result.skipped) {
    console.log("No private custom villain roster configured.");
  } else {
    console.log(`Imported ${result.imported} custom villain${result.imported === 1 ? "" : "s"} into the private runtime release.`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
