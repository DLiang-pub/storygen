// Story-specific ideas and visual continuity. Catalogue worlds remain optional
// familiar places; this metadata does not contain instructions or asset URLs.
export const ORIGINAL_WORLD_ID = "original-world";
const text = (maxLength, minLength = 1) => ({ type: "string", minLength, maxLength });
const object = (properties) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const settingSchema = object({
  kind: { type: "string", enum: ["original", "familiar"] },
  name: text(80), description: text(700, 12), palette: text(180, 3),
  locations: { type: "array", minItems: 1, maxItems: 3, items: object({ name: text(70), description: text(240, 5) }) },
});
export const storyDesignSchema = object({
  version: { type: "integer", enum: [1] },
  ideas: { type: "array", minItems: 3, maxItems: 3, items: object({ premise: text(320, 12), storyType: text(60, 3), payoff: text(180, 8) }) },
  chosenIdea: { type: "integer", minimum: 0, maximum: 2 },
  developments: { type: "array", minItems: 3, maxItems: 5, items: text(240, 8) },
  setting: settingSchema,
  cast: { type: "array", maxItems: 2, items: object({
    name: text(70), role: { type: "string", enum: ["friend", "rival", "opponent", "bystander"] },
    appearance: text(320, 8), personality: text(220, 8),
  }) },
});

function normalize(value, schema) {
  if (schema.type === "string") {
    if (typeof value !== "string") return null;
    const result = value.replace(/\s+/gu, " ").trim();
    return result.length >= (schema.minLength ?? 0) && result.length <= (schema.maxLength ?? Infinity)
      && (!schema.enum || schema.enum.includes(result)) ? result : null;
  }
  if (schema.type === "integer") return Number.isSafeInteger(value)
    && (!schema.enum || schema.enum.includes(value))
    && value >= (schema.minimum ?? -Infinity) && value <= (schema.maximum ?? Infinity) ? value : null;
  if (schema.type === "array") {
    if (!Array.isArray(value) || value.length < (schema.minItems ?? 0) || value.length > schema.maxItems) return null;
    const result = value.map((item) => normalize(item, schema.items));
    return result.some((item) => item === null) ? null : result;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (Object.keys(value).some((key) => !Object.hasOwn(schema.properties, key))) return null;
  const result = {};
  for (const [key, rule] of Object.entries(schema.properties)) {
    const item = normalize(value[key], rule);
    if (item === null) return null;
    result[key] = item;
  }
  return result;
}
const distinct = (values) => new Set(values.map((value) => value.toLocaleLowerCase())).size === values.length;

// Compact identity memory for one-story characters. Optional on older books
// and ledger entries; appearances and full character descriptions stay out.
export function normalizeStoryCastNames(value) {
  if (!Array.isArray(value) || value.length > 2
    || value.some((name) => typeof name !== "string" || name.length > 70)) return null;
  const names = value.map((name) => name.replace(/\s+/gu, " ").trim());
  return names.every(Boolean) && distinct(names) ? names : null;
}

export function normalizeStorySetting(value) {
  const setting = normalize(value, settingSchema);
  return setting && distinct(setting.locations.map(({ name }) => name)) ? setting : null;
}

export function normalizeStoryDesign(value) {
  const design = normalize(value, storyDesignSchema);
  if (!design || !normalizeStorySetting(design.setting)
    || !distinct(design.ideas.map(({ premise }) => premise))
    || !distinct(design.developments)
    || !distinct(design.cast.map(({ name }) => name))) return null;
  return design;
}
