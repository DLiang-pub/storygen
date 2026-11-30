export const CUSTOM_VILLAIN_SNAPSHOT_MAX_BYTES = 2_400;
export const CUSTOM_VILLAIN_ID_PATTERN = /^custom-[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/u;
const PRIVATE_REFERENCE_PATTERN = /^\/\.storygen-local\/custom-villains\/images\/custom-[a-z0-9-]+\.(?:png|jpg|webp)$/u;

/**
 * Reduces an entry loaded from the private manifest to the only villain data a
 * signed story job or art pass is allowed to carry. It intentionally rejects
 * unknown keys by constructing a fresh object rather than spreading input.
 */
export function boundedCustomVillainSnapshot(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || value.custom !== true || !CUSTOM_VILLAIN_ID_PATTERN.test(value.id ?? "")) {
    return null;
  }
  const snapshot = {
    id: value.id,
    name: boundedLine(value.name, 2, 60),
    custom: true,
    description: boundedLine(value.description, 8, 180),
    motive: boundedLine(value.motive, 8, 180),
    homeTerrain: boundedLine(value.homeTerrain, 3, 120),
    scale: boundedLine(value.scale, 8, 180),
    method: boundedLine(value.method, 8, 180),
    tell: boundedLine(value.tell, 4, 180),
    weakness: boundedLine(value.weakness, 8, 240),
    scaleAndTemperament: boundedLine(value.scaleAndTemperament, 8, 180),
    referencePath: typeof value.referencePath === "string"
      && PRIVATE_REFERENCE_PATTERN.test(value.referencePath)
      && value.referencePath === `/.storygen-local/custom-villains/images/${value.id}.webp`
      ? value.referencePath
      : null,
    mime: value.mime === "image/webp" ? value.mime : null,
    bytes: Number.isInteger(value.bytes) && value.bytes >= 100 && value.bytes <= 2_000_000
      ? value.bytes
      : null,
    sha256: typeof value.sha256 === "string" && /^[a-f0-9]{64}$/u.test(value.sha256)
      ? value.sha256
      : null,
  };
  if (Object.values(snapshot).some((item) => item === null)
    || JSON.stringify(snapshot).length > CUSTOM_VILLAIN_SNAPSHOT_MAX_BYTES) {
    return null;
  }
  return snapshot;
}

export function customVillainSnapshotMatchesId(snapshot, id) {
  const bounded = boundedCustomVillainSnapshot(snapshot);
  return bounded && bounded.id === id ? bounded : null;
}

function boundedLine(value, minimum, maximum) {
  if (typeof value !== "string") return null;
  const clean = value.replace(/[\u0000-\u001f\u007f]+/gu, " ").replace(/\s+/gu, " ").trim();
  return clean.length >= minimum && clean.length <= maximum ? clean : null;
}
