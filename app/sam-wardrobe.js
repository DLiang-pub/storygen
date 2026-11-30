// Illustration-only wardrobe. Never ask the storyteller to narrate these details.
// IDs are immutable because accepted art passes and saved books retain them.
export const SAM_IDENTITY = "Sam is a fictional six-year-old child with dark brown skin, springy black curls and round teal glasses. Preserve his canonical face, skin tone, age and child proportions.";

export const SAM_OUTFITS = Object.freeze({
  "trail-ochre": { name: "Trail explorer", description: "an ochre short-sleeved overshirt over a cream T-shirt, olive shorts and brown walking shoes" },
  "trail-teal": { name: "Woodland explorer", description: "a teal lightweight jacket over a cream T-shirt, tan trousers and dark brown walking shoes" },
  "deck-blue": { name: "Bay explorer", description: "a navy-and-cream striped T-shirt, blue shorts, mustard deck shoes and an orange life vest" },
  "rain-yellow": { name: "Rainy-day explorer", description: "a yellow rain jacket, navy trousers and teal rubber boots, with an orange life vest when aboard a boat" },
  "snow-blue": { name: "Snow explorer", description: "a cobalt padded coat, mustard scarf, navy snow trousers, mittens and charcoal snow boots" },
  "snow-plum": { name: "Alpine explorer", description: "a plum padded coat, cream scarf, teal snow trousers, mittens and charcoal snow boots" },
  "space-white": { name: "Moon explorer", description: "a pearl-white child-sized spacesuit with cobalt panels, matching boots and gloves; a clear round helmet outdoors on the moon, with Sam's face clearly visible" },
  "space-orange": { name: "Star explorer", description: "a warm orange child-sized spacesuit with cream panels, matching boots and gloves; a clear round helmet outdoors on the moon, with Sam's face clearly visible" },
  "maker-blue": { name: "Workshop maker", description: "blue dungarees over a golden-yellow T-shirt and brown closed-toe shoes" },
  "maker-rust": { name: "Garden maker", description: "rust-colored dungarees over a cream T-shirt and moss-green boots" },
  "castle-green": { name: "Meadow adventurer", description: "a forest-green simple tunic over a cream shirt, tan trousers and brown ankle boots; no armor, sword or crown" },
  "castle-blue": { name: "Castle adventurer", description: "a sapphire-blue simple tunic over a cream shirt, charcoal trousers and brown ankle boots; no armor, sword or crown" },
});

const WORLD_OUTFITS = Object.freeze({
  city: ["trail-teal", "maker-blue"], workshop: ["maker-blue", "maker-rust"],
  cave: ["trail-ochre", "trail-teal"], sky: ["trail-teal", "trail-ochre"],
  ocean: ["deck-blue", "rain-yellow"], snow: ["snow-blue", "snow-plum"],
  jungle: ["trail-ochre", "trail-teal"], desert: ["trail-ochre", "trail-teal"],
  lunar: ["space-white", "space-orange"], castle: ["castle-green", "castle-blue"],
  garden: ["maker-rust", "maker-blue"], fossil: ["trail-ochre", "trail-teal"],
});

export function samOutfit(id) {
  return typeof id === "string" && Object.hasOwn(SAM_OUTFITS, id) ? SAM_OUTFITS[id] : null;
}

export function outfitForStory(worldId, title, setting) {
  // Original settings select practical clothing from the same illustrated
  // wardrobe. Existing worlds retain their exact historical title mapping.
  const wardrobeWorld = worldId === "original-world" ? wardrobeForSetting(setting) : worldId;
  const choices = WORLD_OUTFITS[wardrobeWorld];
  if (!choices || typeof title !== "string" || !title.trim()) return null;
  // Stable across polls, partial pages, repairs and final art passes.
  let hash = 2166136261;
  for (const char of title.normalize("NFC")) hash = Math.imul(hash ^ char.codePointAt(0), 16777619) >>> 0;
  return choices[hash % choices.length];
}

export function storyWardrobe(story, wardrobeVersion) {
  const id = wardrobeVersion === 1 ? outfitForStory(story.worldId, story.title, story.storyDesign?.setting) : null;
  return id ? { samOutfitId: id } : {};
}

function wardrobeForSetting(setting) {
  const description = `${setting?.name ?? ""} ${setting?.description ?? ""}`.toLowerCase();
  // A moon in the sky or a lunar festival does not put the story in space.
  if (/\b(?:on (?:the )?moon|moon(?:['’]s)? (?:base|outpost|surface|landscape|craters?|plains|colony)|lunar (?:base|outpost|surface|landscape|craters?|plains|colony|terrain)|outer[ -]?space|space station|orbital (?:station|habitat)|asteroid (?:base|outpost|surface)|on (?:an? |the )?asteroid|alien planet|planetary surface)\b/u.test(description)) return "lunar";
  if (/\b(?:snow|snowy|snowfield|arctic|antarctic|frozen|glacier|winter)\b/u.test(description)) return "snow";
  if (/\b(?:ocean|sea|seaside|beach|bay|harbou?r|sailing|boat|island)\b/u.test(description)) return "ocean";
  if (/\b(?:workshop|factory|maker|repair yard)\b/u.test(description)) return "workshop";
  if (/\b(?:castle|palace|knight)\b/u.test(description)) return "castle";
  return "cave"; // Neutral trail clothes; never fall back to the identity-sheet outfit.
}

export function samAppearance(plan) {
  const outfit = samOutfit(plan.samOutfitId);
  if (!outfit) return `${SAM_IDENTITY} He wears an orange-and-cream striped T-shirt, navy overalls, and yellow sneakers.`;
  return `${SAM_IDENTITY} THIS BOOK'S OUTFIT: ${outfit.description}. This outfit replaces the clothes on the canonical identity sheet. This signed outfit takes precedence over clothing mentioned in prose, the visual bible or other illustration hints. Keep its design and colors throughout all nine pages, including home scenes; do not copy the sheet's striped T-shirt or yellow shoes. Add or remove only practical protective equipment when the scene requires it. Clothes are background continuity, never a new plot object, power or focus of the composition.`;
}
