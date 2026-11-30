// One bounded description is shared by the writer, painter and narrator.
// Old books without a scene keep their original signed rendering contract.
const text = (maxLength, minLength = 0) => ({ type: "string", minLength, maxLength });
const choice = (...values) => ({ type: "string", enum: values });

export const sceneSchema = {
  type: "object",
  additionalProperties: false,
  required: ["locationKind", "location", "timeOfDay", "lighting", "framing", "action", "vehicleState", "vehicleChange", "tension"],
  properties: {
    locationKind: choice("home", "approach", "landmark", "hazard", "interior"),
    location: text(180, 3),
    timeOfDay: choice("day", "dawn", "dusk", "night"),
    lighting: text(120, 3),
    framing: choice("wide", "medium", "close", "overhead", "low-angle"),
    action: { ...text(260, 8), description: "One visible action or pose for the illustration, consistent with the spoken story. Keep camera direction in framing, not in the narration." },
    vehicleState: choice("unchanged", "damaged", "adapted"),
    vehicleChange: text(180),
    tension: choice("calm", "curious", "suspenseful", "urgent", "relieved"),
  },
};

export const adventureFingerprintSchema = {
  type: "object",
  additionalProperties: false,
  required: ["storyType", "centralProblem", "setPiece", "resolution", "emotionalArc", "featurePayoff", "villainRole"],
  properties: Object.fromEntries(["storyType", "centralProblem", "setPiece", "resolution", "emotionalArc", "featurePayoff", "villainRole"].map((field) => [field, text(160)])),
};

function normalizeObject(value, schema) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const result = {};
  for (const [key, rule] of Object.entries(schema.properties)) {
    if (typeof value[key] !== "string") return null;
    const entry = value[key].replace(/\s+/gu, " ").trim();
    if (rule.enum ? !rule.enum.includes(entry) : entry.length < rule.minLength || entry.length > rule.maxLength) return null;
    result[key] = entry;
  }
  return result;
}

export function normalizeScene(value) {
  const scene = normalizeObject(value, sceneSchema);
  if (!scene || (scene.vehicleState === "unchanged" && scene.vehicleChange)
    || (scene.vehicleState !== "unchanged" && !scene.vehicleChange)) return null;
  return scene;
}

export function normalizeAdventureFingerprint(value) {
  return normalizeObject(value, adventureFingerprintSchema);
}

export function sceneStoryMetadata(story) {
  if (!Array.isArray(story?.pages) || !story.pages.length || !story.pages.every((page) => normalizeScene(page?.scene))) return {};
  return {
    scenePlanVersion: 1,
    vehicleStatesRequired: story.creationType === "VEHICLE"
      && story.pages.some((page) => normalizeScene(page.scene).vehicleState !== "unchanged"),
  };
}
