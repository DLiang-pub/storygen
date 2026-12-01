"use client";

import { ChangeEvent, DragEvent, KeyboardEvent as ReactKeyboardEvent, TouchEvent as ReactTouchEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bookmark,
  BrickWall,
  Camera,
  CarFront,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  Cloud,
  Dice5,
  Ghost,
  ImageUp,
  Library,
  MapPinned,
  Maximize2,
  AlignLeft,
  Moon,
  Palette,
  Pause,
  PencilLine,
  Pickaxe,
  Play,
  RefreshCw,
  Clock3,
  Volume2,
  Save,
  Star,
  Search,
  Download,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Trees,
  Rocket,
  WavesHorizontal,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  classifyStoryPlanUpdate,
  isMonotonicStoryPlanCheckpoint,
} from "./story-plan-update.js";
import {
  archiveStoredStory,
  ArchivedStorySummary,
  clearStoredPageNarration,
  clearPendingStoryJob,
  clearStoredStory,
  getPendingStoryResumeDisposition,
  listArchivedStorySummaries,
  loadArchivedStory,
  loadPendingStoryJob,
  loadStoredPageNarration,
  loadStoredStory,
  MAX_ARCHIVED_STORIES,
  PendingStoryJob,
  removeArchivedStory,
  saveArchivedStory,
  savePendingStoryJob,
  StoryRecordInvalidError,
  savePendingStoryPageArtwork,
  saveStoredPageNarration,
  saveStoredStory,
  loadStoryLedger,
  loadStoryFeedback,
  loadBookPreferences,
  updateStoryFavorite,
  ReturnAdventure,
  updateStoryFeedback,
  feedbackHistoryFromStory,
  StoryFeedback,
  loadReusableVehicle,
  recordCompletedStory,
  saveReusableVehicle,
  StoryLedgerEntry,
  StoryIntensity,
  StoryMode,
  ReusableVehicle,
  StoredStory,
  StoryStorageUnavailableError,
  StoryDesignMetadata,
  StorySetting,
  hasValidStoryDesignMetadata,
  StoredStoryPage,
  StoredNarrationPosition,
  storyDesignMetadata,
  needsVehicleStateSheet,
  narrationCacheKey,
  loadNarrationPosition,
  saveNarrationPosition,
  clearNarrationPosition,
} from "./story-storage";
import { backUpBook, listMacBooks, restoreMacBook, syncMacBookPreferences, filterShelf, type MacBookSummary } from "./book-library";
import { StoryReview } from "./story-review";
import { MAX_TONIGHT_IDEA_LENGTH, parseReturnAdventure } from "./story-preferences.js";
import { ORIGINAL_WORLD_ID, normalizeStorySetting, normalizeStoryCastNames } from "./story-design.js";
import { storyInputFields, storyDirectionFields, localPreparationNeedsRestart, hasValidStoryCreation, freshStoryRequest, preparationStatusRequests } from "./story-start";
import {
  STORY_VILLAINS,
  STORY_WORLDS,
  STORY_WORLD_IDS,
  SUPPORTING_CAST_IDS,
  canonicalStoryVillainId,
  canonicalStoryWorldId,
} from "./story-assets.js";

type IllustrationStatus = "idle" | "loading" | "ready" | "error";
type StoryPage = StoredStoryPage;
type GeneratedStoryResponse = StoryDesignMetadata & {
  want?: string;
  synopsis?: string;
  reviewToken?: string;
  title: string;
  creationName: string;
  creationType: CreationType;
  physicalFeatures: string[];
  drawingSummary: string;
  visualBible: string;
  moral: string;
  worldId: string;
  worldName: string;
  supportingCharacterId: string;
  ledgerSummary: string;
  callbackSourceId: string;
  callbackUsed: string;
  safeEndingHook?: string;
  intensity?: StoryIntensity;
  readingLevel: ReadingLevel;
  artToken: string;
  narrationToken?: string;
  retellTest?: { text: string; coherent: boolean };
  pages: Array<Omit<StoredStoryPage, "alt"> & {
    imageAlt: string;
    illustrationPrompt: string;
    imageUrl?: string;
    narrationUrl?: string;
    imageDataUrl?: string;
  }>;
  pageOneAnchorToken?: string;
  vehicleStateDataUrl?: string;
  vehicleStateToken?: string;
};
type PartialGeneratedStoryResponse = StoryDesignMetadata & {
  title: string;
  creationName: string;
  creationType?: CreationType;
  physicalFeatures?: string[];
  drawingSummary: string;
  visualBible: string;
  moral: string;
  worldId?: string;
  worldName?: string;
  supportingCharacterId?: string;
  ledgerSummary?: string;
  callbackSourceId?: string;
  callbackUsed?: string;
  safeEndingHook?: string;
  intensity?: StoryIntensity;
  pages: Array<Omit<StoredStoryPage, "alt"> & {
    title: string;
    text: string;
    imageAlt: string;
    illustrationPrompt: string;
  }>;
};
type StoryPlanJobResponse = {
  status: "queued" | "in_progress";
  jobToken: string;
  retryAfterMs?: number;
  needsDrawingReference?: boolean;
  passId?: string;
  streamCursor?: number;
  partialRevision?: 0 | 1 | 2;
  partialStory?: PartialGeneratedStoryResponse;
  provisionalArtToken?: string;
  generationProgress?: {
    stage?: string;
  };
  error?: string;
};
type StoryPlanErrorResponse = { error?: string; retryable?: boolean };
type LocalPreparationResponse = {
  storyId?: string;
  libraryStatus?: "saved" | "pending";
  canResume?: boolean;
  canRetryArtwork?: boolean;
  artworkRetryRevision?: number;
  missingPictures?: number;
  settling?: boolean;
  jobId: string;
  capability: string;
  status: "queued" | "running" | "awaiting-review" | "complete" | "failed" | "needs-attention" | "cancelled";
  review?: { revision: number; canSimplify: boolean; message?: string };
  stage?: string;
  writing?: { phase: "writing" | "revising"; attempt: number } | null;
  timings?: { elapsedMs: number; textReadyMs: number | null };
  progress?: { imagesReady: number; narrationsReady: number; totalPages: number };
  expiresAt?: number;
  error?: string;
  story?: GeneratedStoryResponse;
};
type GeneratedPageImageResponse = {
  pageNumber: number;
  imageDataUrl: string;
  pageOneAnchorToken?: string;
  error?: string;
  limitReason?: "page-client" | "page-global" | "art-token" | "art-page";
  retryAfterSeconds?: number;
};
type GeneratedVehicleStateResponse = {
  imageDataUrl?: string;
  vehicleStateToken?: string;
  error?: string;
};
type WakeLockSentinelLike = {
  release: () => Promise<void>;
  addEventListener?: (type: "release", listener: () => void, options?: { once?: boolean }) => void;
};
type NarrationRequest = {
  controller: AbortController;
  promise: Promise<ArrayBuffer | null>;
};
type StoryAllowanceBucket = { limit: number; remaining: number; resetsAt: number | null };
type StoryAllowance = {
  availableNow: boolean;
  daily: StoryAllowanceBucket;
  hourly: StoryAllowanceBucket;
};
type StoryAllowanceStatus = "loading" | "ready" | "unavailable";

type Scenario = { id: keyof typeof STORY_WORLDS; icon: LucideIcon; title: string; hook: string };
type CreationType = "VEHICLE" | "CHARACTER" | "STRUCTURE" | "OTHER" | "NONE";
type VillainId = string;
type VillainChoice = "match-world" | VillainId;
type Villain = {
  id: VillainId;
  icon: LucideIcon;
  title: string;
  hook: string;
  imageUrl: string;
  custom: boolean;
};
type ReadingLevel = "age-6" | "age-7-9";
type StoryLocation = "sample" | "current" | "archive";
type RecipePreferences = {
  version: 6;
  reviewBeforePictures: boolean;
  storyMode: StoryMode;
  worldMode: "surprise" | "chosen";
  scenario: string;
  addBadGuy: boolean;
  villainChoice: VillainChoice;
  intensity: StoryIntensity;
  interests: string[];
};
type ContinuationMode = "fresh" | "same-vehicle" | "same-world";
type ConfirmAction =
  | { kind: "replace-draft"; title: string }
  | { kind: "restart-pending"; title: string }
  | { kind: "retry-artwork"; requestId: string; jobId: string; retryRevision: number; missingPictures: number }
  | { kind: "discard-draft"; title: string }
  | { kind: "discard-pending"; title: string }
  | { kind: "remove-archive"; story: ArchivedStorySummary };

const STORY_PLAN_TIMEOUT_MS = 25 * 60 * 1000;
// The initial request uploads two prepared photo copies before the provider's
// background response can start. On a relayed Tailscale path from cellular that
// upload alone has taken over a minute, and a start that the server completed
// successfully was still thrown away at 75s. The request is idempotent and the
// pending job is already saved before it is sent, so waiting costs nothing and
// giving up early costs the whole upload again.
const STORY_PLAN_REQUEST_TIMEOUT_MS = 150_000;
const STORY_PLAN_STATUS_REQUEST_TIMEOUT_MS = 75_000;
const STORY_PLAN_POLL_INTERVAL_MS = 2_000;
const PAGE_ART_TIMEOUT_MS = 150_000;
// Pages 1 and 2 are painted from the provisional pass while prose is still
// streaming, so the final pass has seven pages left. Seven slots finish them in
// one wave instead of two.
const PAGE_ART_CONCURRENCY = 7;
// A page that fails on a transient provider error retries itself once before
// asking a parent to tap "Paint this page again" at bedtime.
const PAGE_ART_AUTO_RETRY_DELAY_MS = 4_000;
const NARRATION_REQUEST_TIMEOUT_MS = 70_000;
// 10ms of silence (8kHz 8-bit mono WAV). Played inside the read-aloud tap it
// blesses the narration <audio> element so later clips may start without a
// fresh gesture; a media element also stays audible when the phone's hardware
// silent switch would mute Web Audio.
const SILENT_UNLOCK_WAV = "data:audio/wav;base64,UklGRnQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==";
const FALLBACK_ART_PASS_LIFETIME_MS = 2 * 60 * 60 * 1000;
const NIGHT_MODE_KEY = "storygen2-night-mode";
const RECENT_VILLAIN_ENDINGS_KEY = "storygen2-recent-villain-endings";

// A villain that is always revealed as lonely and misunderstood stops being
// frightening: after two of those a reader knows by page 4 that nothing is at
// stake. The sympathetic reveal is kept as one ending in five, and the last two
// used are remembered so the same one cannot land three nights running.
const VILLAIN_ENDINGS = [
  "outwitted",
  "evaded",
  "undone-by-its-own-move",
  "traded-off",
  "understood",
] as const;

function readRecentVillainEndings(): string[] {
  try {
    const stored = JSON.parse(window.localStorage.getItem(RECENT_VILLAIN_ENDINGS_KEY) ?? "[]");
    return Array.isArray(stored)
      ? stored.filter((entry): entry is string => typeof entry === "string").slice(-2)
      : [];
  } catch {
    return [];
  }
}

export function chooseVillainEnding(recent: string[], random = Math.random) {
  const excluded = new Set(recent.slice(-2));
  const eligible = VILLAIN_ENDINGS.filter((ending) => !excluded.has(ending));
  const pool = eligible.length > 0 ? eligible : [...VILLAIN_ENDINGS];
  return pool[Math.floor(random() * pool.length)] ?? VILLAIN_ENDINGS[0];
}

// Keep a returning creation recognizable; choose a new personality only when
// its saved record and adventure history have no trait yet.
const COMPANION_TRAIT_CHOICES = [
  "eager-impatient",
  "over-cautious",
  "show-off",
  "easily-distracted",
] as const;
const RECENT_COMPANION_TRAIT_KEY = "storygen2-recent-companion-trait";

export function chooseCompanionTrait(previous: string, random = Math.random) {
  const pool = COMPANION_TRAIT_CHOICES.filter((trait) => trait !== previous);
  const eligible = pool.length > 0 ? pool : [...COMPANION_TRAIT_CHOICES];
  return eligible[Math.floor(random() * eligible.length)] ?? COMPANION_TRAIT_CHOICES[0];
}

function readRecentCompanionTrait(): string {
  try {
    return window.localStorage.getItem(RECENT_COMPANION_TRAIT_KEY) ?? "";
  } catch {
    return "";
  }
}

function rememberCompanionTrait(trait: string) {
  try {
    window.localStorage.setItem(RECENT_COMPANION_TRAIT_KEY, trait);
  } catch {
    // A device that cannot remember simply gets a fully random trait.
  }
}

function rememberVillainEnding(ending: string) {
  try {
    const next = [...readRecentVillainEndings(), ending].slice(-2);
    window.localStorage.setItem(RECENT_VILLAIN_ENDINGS_KEY, JSON.stringify(next));
  } catch {
    // A device that cannot remember simply gets a fully random ending.
  }
}
const RECIPE_PREFERENCES_KEY = "storygen2-tonights-recipe";
const CUSTOM_VILLAIN_ID_PATTERN = /^custom-[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/u;
const SAMPLE_MORAL = "Big ideas and big feelings work best with a steady breath and a thoughtful plan.";
// Optional extras were removed from the studio: they were light guidance the
// planner could ignore, and one more thing to shoehorn into a story that
// already serves a creation, a world and a villain. The field stays on saved
// recipes, stored stories and signed job passes so nothing in flight breaks.
const NO_EXTRAS: string[] = [];

const DEFAULT_RECIPE: RecipePreferences = {
  version: 6,
  reviewBeforePictures: false,
  storyMode: "sam-adventure",
  worldMode: "surprise",
  scenario: "city",
  addBadGuy: false,
  villainChoice: "match-world",
  intensity: "MILD",
  interests: [],
};

const sampleStory: StoryPage[] = [
  { title: "The best build yet", text: "Sam loved building cars that looked fast even when they were standing still. That evening, they drew their boldest design yet: three wheels, two rocket fins, a low blue canopy, and a secret compartment for emergency bricks. They checked every line the way a master builder checks every connection. “Perfect,” Sam whispered. Then the red crayon car blinked its headlights. The wheels began to hum. The paper rippled like a doorway, and Sam’s careful drawing invited them inside.", sound: "VROOM!", image: "/story/page-1-v2.webp", alt: "Sam drawing a carefully designed red three-wheeled rocket car" },
  { title: "Off the page!", text: "Before Sam could call anyone, the car bounced off the paper and landed on the rug. It was just big enough for one excellent driver. “One quick test drive,” said Sam. They climbed in, tightened an imaginary seat belt, and tapped the smallest glowing button. ZING! A blue-and-gold tunnel spiraled open in the wall. Crayons, blocks, and scraps of paper whirled around them, but Sam held the wheel steady. The three wheels skipped once, twice—then the bedroom vanished behind them.", sound: "WHOOSH!", image: "/story/page-2-v2.webp?v=20261201-driving", alt: "Sam driving his red rocket car toward a glowing blue-and-gold portal in his bedroom" },
  { title: "The missing piece", text: "The tunnel dropped Sam into Brick City, where colorful towers rose like enormous toy builds. They had watched enough block-world adventures—and built enough tricky cars—to know when something was wrong. The great river bridge had collapsed. Friendly cars waited on both banks, unable to cross. Sam studied the fallen arches, sorted the pieces by shape, and spotted the real problem: the curved golden block from the very top was missing. Across the river, tiny purple footprints led toward a lumpy canvas sack.", image: "/story/page-3-v2.webp", alt: "Sam arriving at a fallen Brick City bridge while a small purple troublemaker hides with a golden block" },
  { title: "The Brick Snatcher", text: "The Brick Snatcher bounced out from behind the bridge. Brass goggles wobbled above his eyes, and a patched cape flapped behind him. “I took the golden curve!” he boasted. “It will finish my mega-fortress. Then everyone will know I am the greatest builder!” Sam’s energy shot in ten directions at once. They tried to carry every bridge block and chase the Snatcher at the same time. Blocks tumbled. Plans bumped. “Give it back!” Sam roared, with a feeling as big as thunder.", image: "/story/page-4-v2.webp", alt: "Frustrated Sam holds too many blocks while the silly Brick Snatcher boasts with the golden piece" },
  { title: "Three dragon breaths", text: "Sam wanted to race after him, rebuild the bridge, rescue the cars, and prove they were the better builder—all right now. Their body was moving faster than their plans. Then Sam remembered their wushu stance. Feet wide. Knees soft. Hands near their belly. In… and out. Three slow dragon breaths unwound the thunder inside them. The Brick Snatcher watched from beside his sack. “You’re not chasing me?” he asked. Sam opened their eyes. “Not until I have a better plan.” Now they could see the whole problem.", image: "/story/page-5-v2.webp", alt: "Sam takes three steady wushu breaths while the Brick Snatcher watches curiously" },
  { title: "A builder’s challenge", text: "One red block. Click. One blue block. Click. Sam rebuilt the arch slowly, checking each connection before adding the next. “A real master builder makes something strong enough for everyone,” they called. The Brick Snatcher crept closer. Sam held out a yellow block. “Help me finish. Your golden piece can be the final block.” No one had ever invited the Snatcher to build before. He placed the yellow block crooked. Sam did not laugh. “Turn it once,” they said. CLICK. Perfect. Side by side, they made the bridge stronger than before.", image: "/story/page-6-v2.webp", alt: "Sam and the Brick Snatcher carefully rebuild the bridge together" },
  { title: "The golden shot", text: "Only one gap remained, right at the top. The Brick Snatcher pulled the golden piece from his sack, but the middle of the bridge was too far to reach safely. Sam noticed a badminton racket beside a pile of supplies. A bright idea zipped into place. “Toss it gently,” they said. The Snatcher gulped, then threw. Sam watched the block, steadied their feet, and swung with soft hands. POP! The racket lifted the golden piece in a perfect shining arc. Every car held its breath as it sailed toward the gap.", image: "/story/page-7-v2.webp", alt: "Sam sends the golden bridge block toward its place with a careful badminton shot" },
  { title: "Everyone can cross", text: "The golden block landed with the most satisfying CLICK in Brick City. The bridge stood bright and strong. Instead of grabbing the piece again, the Brick Snatcher folded his empty sack. Cars honked and cheered. Sam led a VROOM-VROOM parade across the river, and the Snatcher joined in the last little car. “Maybe I wasn’t bad at building,” he admitted. “Maybe I was bad at asking.” Sam grinned. “You can practise.” Together they planned a giant community garage with ramps, repair bays, and room for everybody’s best car.", image: "/story/page-8-v2.webp", alt: "Sam and the reformed Brick Snatcher join a joyful parade across the rebuilt bridge" },
  { title: "Sam knows how to steer", text: "The paper doorway carried Sam home just as the room turned golden with evening light. Their rocket car became a drawing again, but a tiny purple thread from the Snatcher’s cape was caught beside one wheel. Sam added a golden star to the page and looked at the bridge model. Big ideas could zoom. Big feelings could thunder. Neither one was bad—but both worked better with a steady breath and a thoughtful plan. Somewhere in Brick City, Sam imagined a new building partner clicking the first block into their garage.", image: "/story/page-9-v2.webp", alt: "Sam adds a golden star to the rocket-car drawing and remembers the adventure" },
];

const scenarios: Scenario[] = [
  { id: "castle", icon: BrickWall, title: STORY_WORLDS.castle.name, hook: "Castle bridges, hidden courtyards and meadow streams." },
  { id: "garden", icon: Trees, title: STORY_WORLDS.garden.name, hook: "A tiny Sam in a garden full of enormous discoveries." },
  { id: "fossil", icon: Pickaxe, title: STORY_WORLDS.fossil.name, hook: "Giant footprints, fern trails and ancient fossil cliffs." },
  { id: "jungle", icon: Trees, title: STORY_WORLDS.jungle.name, hook: "Leafy trails, rope bridges and rushing waterfalls." },
  { id: "desert", icon: Sun, title: STORY_WORLDS.desert.name, hook: "Sand dunes, stone arches and a hidden oasis." },
  { id: "lunar", icon: Rocket, title: STORY_WORLDS.lunar.name, hook: "Moon craters, rover tracks and a bright little base." },
  { id: "city", icon: BrickWall, title: STORY_WORLDS.city.name, hook: "Looping streets, roof gardens and glowing lamps." },
  { id: "workshop", icon: Wrench, title: STORY_WORLDS.workshop.name, hook: "Repair bays, pulley bridges and parts drawers." },
  { id: "cave", icon: Pickaxe, title: STORY_WORLDS.cave.name, hook: "Crystal pools, chalk paths and singing echoes." },
  { id: "sky", icon: Cloud, title: STORY_WORLDS.sky.name, hook: "Floating islands, kite bridges and cloud tunnels." },
  { id: "ocean", icon: WavesHorizontal, title: STORY_WORLDS.ocean.name, hook: "Tide roads, sea caves and lantern buoys." },
  { id: "snow", icon: Moon, title: STORY_WORLDS.snow.name, hook: "Snowy passes, ice chimes and warm cabins." },
];


// Automatic mode keeps a fitting default for each world. A manually selected
// villain overrides this mapping while retaining the same canonical artwork.
const villainForScenario: Record<string, VillainId> = {
  castle: "minecraft-ender-dragon",
  garden: "minecraft-creeper",
  fossil: "minecraft-zombie",
  jungle: "minecraft-zombie",
  desert: "minecraft-creeper",
  lunar: "minecraft-ender-dragon",
  city: "patchwork-prowler",
  workshop: "torque-toad",
  cave: "echo-mole",
  sky: "cloud-crank",
  ocean: "gloom-gull",
  snow: "frostbell-giant",
};

const builtInVillains: Villain[] = [
  { id: "minecraft-zombie", icon: Ghost, title: STORY_VILLAINS["minecraft-zombie"].name, hook: STORY_VILLAINS["minecraft-zombie"].method, imageUrl: "/api/villain-reference?id=minecraft-zombie", custom: false },
  { id: "minecraft-ender-dragon", icon: Cloud, title: STORY_VILLAINS["minecraft-ender-dragon"].name, hook: STORY_VILLAINS["minecraft-ender-dragon"].method, imageUrl: "/api/villain-reference?id=minecraft-ender-dragon", custom: false },
  { id: "minecraft-creeper", icon: Ghost, title: STORY_VILLAINS["minecraft-creeper"].name, hook: STORY_VILLAINS["minecraft-creeper"].method, imageUrl: "/api/villain-reference?id=minecraft-creeper", custom: false },
  { id: "patchwork-prowler", icon: MapPinned, title: STORY_VILLAINS["patchwork-prowler"].name, hook: STORY_VILLAINS["patchwork-prowler"].method, imageUrl: "/api/villain-reference?id=patchwork-prowler", custom: false },
  { id: "torque-toad", icon: Wrench, title: STORY_VILLAINS["torque-toad"].name, hook: STORY_VILLAINS["torque-toad"].method, imageUrl: "/api/villain-reference?id=torque-toad", custom: false },
  { id: "gloom-gull", icon: WavesHorizontal, title: STORY_VILLAINS["gloom-gull"].name, hook: STORY_VILLAINS["gloom-gull"].method, imageUrl: "/api/villain-reference?id=gloom-gull", custom: false },
  { id: "frostbell-giant", icon: Cloud, title: STORY_VILLAINS["frostbell-giant"].name, hook: STORY_VILLAINS["frostbell-giant"].method, imageUrl: "/api/villain-reference?id=frostbell-giant", custom: false },
  { id: "cloud-crank", icon: Cloud, title: STORY_VILLAINS["cloud-crank"].name, hook: STORY_VILLAINS["cloud-crank"].method, imageUrl: "/api/villain-reference?id=cloud-crank", custom: false },
  { id: "echo-mole", icon: Pickaxe, title: STORY_VILLAINS["echo-mole"].name, hook: STORY_VILLAINS["echo-mole"].method, imageUrl: "/api/villain-reference?id=echo-mole", custom: false },
  { id: "tide-tinkerer", icon: Wrench, title: STORY_VILLAINS["tide-tinkerer"].name, hook: STORY_VILLAINS["tide-tinkerer"].method, imageUrl: "/api/villain-reference?id=tide-tinkerer", custom: false },
  { id: "ribbon-racer", icon: CarFront, title: STORY_VILLAINS["ribbon-racer"].name, hook: STORY_VILLAINS["ribbon-racer"].method, imageUrl: "/api/villain-reference?id=ribbon-racer", custom: false },
  { id: "sootcap-collector", icon: Sparkles, title: STORY_VILLAINS["sootcap-collector"].name, hook: STORY_VILLAINS["sootcap-collector"].method, imageUrl: "/api/villain-reference?id=sootcap-collector", custom: false },
];
const villainIds = new Set<VillainId>(builtInVillains.map((villain) => villain.id));
const LEGACY_VILLAIN_IDS: Record<string, VillainId> = {
  "brick-snatcher": "patchwork-prowler",
  "giggle-glitch": "sootcap-collector",
  "gear-king": "torque-toad",
  "shadow-dragon": "cloud-crank",
  "block-shambler": "frostbell-giant",
  "green-hisser": "echo-mole",
};
function canonicalVillainId<T extends string | null | undefined>(value: T): T | VillainId {
  return typeof value === "string" ? (LEGACY_VILLAIN_IDS[value] ?? value) : value;
}

function isStoryIntensity(value: unknown): value is StoryIntensity {
  return value === "MILD" || value === "ADVENTURE" || value === "THRILLING";
}

function readingLevelForIntensity(_intensity: StoryIntensity): ReadingLevel {
  return "age-6";
}

function intensityFromLegacy(readingLevel: ReadingLevel | undefined): StoryIntensity {
  return readingLevel === "age-7-9" ? "ADVENTURE" : "MILD";
}

const INTENSITY_LABELS: Record<StoryIntensity, string> = {
  MILD: "Mild",
  ADVENTURE: "Adventure",
  THRILLING: "Thrilling",
};

function AppIcon({ icon: Icon, className = "" }: { icon: LucideIcon; className?: string }) {
  return <Icon className={`app-icon ${className}`.trim()} aria-hidden="true" focusable="false" strokeWidth={1.9} />;
}

export function resolveVillainChoice(
  addBadGuy: boolean,
  villainChoice: VillainChoice,
  scenarioId: string,
  recentVillainIds: Array<string | null> = [],
  random = Math.random,
  roster: Villain[] = builtInVillains,
): VillainId | null {
  if (!addBadGuy) return null;
  const excluded = new Set(recentVillainIds.filter((id): id is string => typeof id === "string")
    .map((id) => canonicalVillainId(id)));
  const eligible = roster.filter((villain) => !excluded.has(villain.id));
  const pool = eligible.length > 0 ? eligible : roster;
  if (villainChoice !== "match-world" && roster.some((villain) => villain.id === villainChoice)) return villainChoice;
  // Surprise deliberately draws across the whole available roster. The world
  // is adapted around the chosen mechanic, while the previous two villains
  // remain off the table.
  void scenarioId;
  return pool[Math.floor(random() * pool.length)].id;
}

function normalizeRecipePreferences(value: unknown): RecipePreferences {
  if (!value || typeof value !== "object") return DEFAULT_RECIPE;
  const candidate = value as Partial<RecipePreferences>;
  const canonicalScenario = typeof candidate.scenario === "string"
    ? canonicalStoryWorldId(candidate.scenario)
    : "";
  const scenario = scenarios.some((item) => item.id === canonicalScenario)
    ? canonicalScenario
    : DEFAULT_RECIPE.scenario;
  const villainChoice: VillainChoice = candidate.villainChoice === "match-world"
    || (typeof candidate.villainChoice === "string" && (
      villainIds.has(canonicalVillainId(candidate.villainChoice) as VillainId)
      || CUSTOM_VILLAIN_ID_PATTERN.test(candidate.villainChoice)
    ))
    ? canonicalVillainId(candidate.villainChoice) as VillainChoice
    : DEFAULT_RECIPE.villainChoice;
  return {
    version: 6,
    reviewBeforePictures: candidate.reviewBeforePictures === true,
    storyMode: candidate.storyMode === "sam-adventure" ? "sam-adventure" : "creation",
    worldMode: candidate.worldMode === "chosen" && canonicalScenario !== ORIGINAL_WORLD_ID ? "chosen" : "surprise",
    scenario,
    // Older installs enabled a random catalogue villain by default. Keep a
    // deliberate named favorite, but let new surprise stories choose their cast.
    addBadGuy: Number(candidate.version ?? 0) < 6 && villainChoice === "match-world" ? false
      : typeof candidate.addBadGuy === "boolean" ? candidate.addBadGuy : DEFAULT_RECIPE.addBadGuy,
    villainChoice,
    // The old recipe exposed reading age as a separate control. Preserve an
    // existing richer-language choice by migrating it to Adventure; a new
    // install still begins at Mild.
    intensity: isStoryIntensity(candidate.intensity)
      ? candidate.intensity
      : intensityFromLegacy((candidate as { readingLevel?: ReadingLevel }).readingLevel),
    interests: NO_EXTRAS,
  };
}

// Every new story asks the storyteller to invent a world fitted to this exact
// creation, so no pre-set list has to suit a block-built car and a drawn knight at
// once. The named scenarios above remain only so shelved and resumed stories
// keep their original world labels.
const OPEN_WORLD_SCENARIO = "auto-world";



const HEIF_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "mif1", "msf1"]);

async function isHeifPhoto(file: File) {
  const mimeType = file.type.toLowerCase();
  const fileName = file.name.toLowerCase();
  if (mimeType.includes("heic") || mimeType.includes("heif") || /\.(?:heic|heif)$/.test(fileName)) return true;
  if (file.size < 12) return false;
  const brand = await file.slice(8, 12).text();
  return HEIF_BRANDS.has(brand);
}

// WebP carries the same visible quality as JPEG in roughly two-thirds the
// bytes, and every byte here crosses the network at least ten times: once to
// plan the story and once more with each of the nine page-art calls. A browser
// that cannot encode WebP returns some other type from toDataURL rather than
// failing, and a PNG of a photograph would be far larger than the JPEG it
// replaced, so the format is measured once and only used when it is real.
let encodesWebp: boolean | null = null;

function supportsWebpEncoding() {
  if (encodesWebp !== null) return encodesWebp;
  try {
    const probe = document.createElement("canvas");
    probe.width = 1;
    probe.height = 1;
    encodesWebp = probe.toDataURL("image/webp").startsWith("data:image/webp");
  } catch {
    encodesWebp = false;
  }
  return encodesWebp;
}

async function renderDrawing(blob: Blob) {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const nextImage = new Image();
      nextImage.onload = () => resolve(nextImage);
      nextImage.onerror = () => reject(new Error("Picture decode failed."));
      nextImage.src = objectUrl;
    });
    const renderAt = (maximumEdge: number, quality: number) => {
      const scale = Math.min(1, maximumEdge / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser could not prepare the picture.");
      context.fillStyle = "#fffdf8";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return supportsWebpEncoding()
        ? canvas.toDataURL("image/webp", quality)
        : canvas.toDataURL("image/jpeg", quality);
    };
    // A story start uploads both copies before any work can begin, and a phone
    // on cellular reaches the home server through a Tailscale relay rather than a
    // direct connection. 1600px cost roughly a minute of uplink on that path.
    // 1024px stays comfortably above what the planner needs to read a drawing
    // or a brick build — vision tiles at 512px — and roughly halves the wait.
    // The art reference keeps its size: those exact bytes are re-sent with
    // every page-art call and feed the illustrator.
    return {
      planningDataUrl: renderAt(1024, 0.84),
      artReferenceDataUrl: renderAt(768, 0.86),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function prepareDrawing(file: File) {
  const isHeif = await isHeifPhoto(file);
  if (!file.type.startsWith("image/") && !isHeif) throw new Error("Please choose a picture file.");
  if (file.size > 12 * 1024 * 1024) throw new Error("That picture is too large. Please choose one under 12 MB.");

  try {
    return await renderDrawing(file);
  } catch {
    if (!isHeif) throw new Error("That picture could not be opened. Try a JPG, PNG, WebP, HEIC, or HEIF image.");
  }

  try {
    const { heicTo } = await import("heic-to/csp");
    const jpeg = await heicTo({ blob: file, type: "image/jpeg", quality: 0.92 });
    return await renderDrawing(jpeg);
  } catch {
    throw new Error("That iPhone photo could not be prepared. Try a JPG or PNG copy.");
  }
}

async function createCoverThumbnail(imageDataUrl: string) {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const nextImage = new Image();
    nextImage.onload = () => resolve(nextImage);
    nextImage.onerror = () => reject(new Error("The cover preview could not be prepared."));
    nextImage.src = imageDataUrl;
  });
  const scale = Math.min(1, 480 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) return imageDataUrl;
  context.fillStyle = "#fffaf0";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  // Shelf covers stay on the device, so this is browser storage rather than
  // network, but the shelf holds up to twenty of them.
  return supportsWebpEncoding()
    ? canvas.toDataURL("image/webp", 0.76)
    : canvas.toDataURL("image/jpeg", 0.76);
}

class StoryCancelledError extends Error {}
// A page-art failure that repainting cannot fix: a spent allowance, an expired
// pass, or a plan the server rejected. Everything else is treated as transient.
class PageArtPermanentError extends Error {}
class StoryConnectionError extends Error {
  retryAfterMs?: number;

  constructor(message: string, retryAfterMs?: number) {
    super(message);
    this.retryAfterMs = retryAfterMs;
  }
}
class StoryRequestTimeoutError extends Error {}
class StoryRecoveryError extends Error {}
const explicitlyCancelledRequests = new WeakSet<AbortController>();

function cancelRequest(controller: AbortController) {
  explicitlyCancelledRequests.add(controller);
  controller.abort();
}

async function withRequestTimeout<T>(
  task: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  controller = new AbortController(),
) {
  let timedOut = false;
  const requestController = new AbortController();
  const forwardAbort = () => requestController.abort(controller.signal.reason);
  if (controller.signal.aborted) forwardAbort();
  else controller.signal.addEventListener("abort", forwardAbort, { once: true });
  const timeout = window.setTimeout(() => {
    timedOut = true;
    requestController.abort(new DOMException("Request timed out", "TimeoutError"));
  }, timeoutMs);
  try {
    return await task(requestController.signal);
  } catch (error) {
    if (explicitlyCancelledRequests.has(controller)) throw new StoryCancelledError("Story creation cancelled.");
    if (timedOut) throw new StoryRequestTimeoutError("StoryGen took too long this time. Please try again.");
    if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) throw new StoryCancelledError("Story creation cancelled.");
    if (error instanceof StoryConnectionError || error instanceof StoryRequestTimeoutError) throw error;
    throw new StoryConnectionError("StoryGen lost the connection for a moment. Please try again.");
  } finally {
    window.clearTimeout(timeout);
    controller.signal.removeEventListener("abort", forwardAbort);
  }
}

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit, timeoutMs: number, controller = new AbortController()) {
  return withRequestTimeout(
    (signal) => fetch(input, { ...init, signal }),
    timeoutMs,
    controller,
  );
}

async function fetchStoryPlanWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
  controller: AbortController,
) {
  return withRequestTimeout(async (signal) => {
    const response = await fetch(input, { ...init, signal });
    try {
      const result = await response.json() as GeneratedStoryResponse | StoryPlanJobResponse | StoryPlanErrorResponse;
      return { response, result };
    } catch {
      throw new StoryConnectionError("StoryGen received an incomplete update. Please try again.");
    }
  }, timeoutMs, controller);
}

function waitForStoryPoll(delayMs: number, controller: AbortController) {
  return new Promise<void>((resolve, reject) => {
    if (controller.signal.aborted) {
      reject(new StoryCancelledError("Story creation cancelled."));
      return;
    }
    const timeout = window.setTimeout(() => {
      controller.signal.removeEventListener("abort", stopWaiting);
      resolve();
    }, delayMs);
    const stopWaiting = () => {
      window.clearTimeout(timeout);
      reject(new StoryCancelledError("Story creation cancelled."));
    };
    controller.signal.addEventListener("abort", stopWaiting, { once: true });
  });
}

function isStoryPlanJobResponse(value: unknown): value is StoryPlanJobResponse {
  if (!value || typeof value !== "object") return false;
  const job = value as Partial<StoryPlanJobResponse>;
  return (job.status === "queued" || job.status === "in_progress")
    && typeof job.jobToken === "string"
    && job.jobToken.length > 0;
}

function isPartialGeneratedStoryResponse(
  value: unknown,
  expectedPageCount: number,
): value is PartialGeneratedStoryResponse {
  if (!value || typeof value !== "object") return false;
  const story = value as Partial<PartialGeneratedStoryResponse>;
  return typeof story.title === "string"
    && story.title.trim().length > 0
    && typeof story.creationName === "string"
    && hasValidStoryCreation(story)
    && typeof story.drawingSummary === "string"
    && typeof story.visualBible === "string"
    && typeof story.moral === "string"
    && story.moral.length <= 320
    && (story.safeEndingHook === undefined || typeof story.safeEndingHook === "string")
    && (story.intensity === undefined || isStoryIntensity(story.intensity))
    && typeof story.worldId === "string"
    && (STORY_WORLD_IDS.includes(story.worldId) || story.worldId === ORIGINAL_WORLD_ID)
    && hasValidStoryDesignMetadata(story)
    && typeof story.worldName === "string"
    && story.worldName.trim().length > 0
    && typeof story.supportingCharacterId === "string"
    && typeof story.ledgerSummary === "string"
    && story.ledgerSummary.trim().length > 0
    && typeof story.callbackSourceId === "string"
    && typeof story.callbackUsed === "string"
    && Array.isArray(story.pages)
    && story.pages.length === expectedPageCount
    && story.pages.every((page) => page
      && typeof page.title === "string"
      && page.title.trim().length > 0
      && typeof page.text === "string"
      && page.text.trim().length > 0
      && typeof page.imageAlt === "string"
      && page.imageAlt.trim().length > 0
      && typeof page.illustrationPrompt === "string"
      && page.illustrationPrompt.trim().length > 0);
}

function hasValidPartialStoryCheckpoint(
  value: StoryPlanJobResponse,
): value is StoryPlanJobResponse & {
  streamCursor: number;
  partialRevision: 1 | 2;
  partialStory: PartialGeneratedStoryResponse;
  provisionalArtToken: string;
} {
  return (value.partialRevision === 1 || value.partialRevision === 2)
    && Number.isInteger(value.streamCursor)
    && Number(value.streamCursor) >= 0
    && typeof value.provisionalArtToken === "string"
    && value.provisionalArtToken.length > 0
    && isPartialGeneratedStoryResponse(value.partialStory, value.partialRevision);
}

function isGeneratedStoryResponse(value: unknown): value is GeneratedStoryResponse {
  if (!value || typeof value !== "object") return false;
  const story = value as Partial<GeneratedStoryResponse>;
  return typeof story.title === "string"
    && story.title.trim().length > 0
    && typeof story.creationName === "string"
    && hasValidStoryCreation(story)
    && typeof story.drawingSummary === "string"
    && typeof story.visualBible === "string"
    && typeof story.moral === "string"
    && story.moral.length <= 320
    && (story.safeEndingHook === undefined || typeof story.safeEndingHook === "string")
    && (story.intensity === undefined || isStoryIntensity(story.intensity))
    && typeof story.worldId === "string"
    && (STORY_WORLD_IDS.includes(canonicalStoryWorldId(story.worldId)) || story.worldId === ORIGINAL_WORLD_ID)
    && hasValidStoryDesignMetadata(story)
    && typeof story.worldName === "string"
    && story.worldName.trim().length > 0
    && typeof story.supportingCharacterId === "string"
    && (story.supportingCharacterId === "none" || SUPPORTING_CAST_IDS.includes(story.supportingCharacterId))
    && typeof story.ledgerSummary === "string"
    && story.ledgerSummary.trim().length >= 10
    && typeof story.callbackSourceId === "string"
    && typeof story.callbackUsed === "string"
    && (story.readingLevel === "age-6" || story.readingLevel === "age-7-9")
    && typeof story.artToken === "string"
    && (story.artToken.length > 0 || (typeof story.reviewToken === "string" && story.reviewToken.length > 0))
    && Array.isArray(story.pages)
    && story.pages.length === 9
    && story.pages.every((page) => page
      && typeof page.title === "string"
      && page.title.trim().length > 0
      && typeof page.text === "string"
      && page.text.trim().length > 0
      && typeof page.imageAlt === "string"
      && page.imageAlt.trim().length > 0
      && typeof page.illustrationPrompt === "string"
      && page.illustrationPrompt.trim().length > 0);
}

function isGeneratedPageImageResponse(value: unknown): value is GeneratedPageImageResponse {
  if (!value || typeof value !== "object") return false;
  const image = value as Partial<GeneratedPageImageResponse>;
  return Number.isInteger(image.pageNumber)
    && typeof image.imageDataUrl === "string"
    && image.imageDataUrl.length > 100
    && /^data:image\/webp;base64,UklGR/i.test(image.imageDataUrl);
}

function isGeneratedVehicleStateResponse(value: GeneratedVehicleStateResponse): value is Required<Pick<GeneratedVehicleStateResponse, "imageDataUrl" | "vehicleStateToken">> {
  return typeof value.imageDataUrl === "string"
    && value.imageDataUrl.length > 100
    && /^data:image\/webp;base64,UklGR/i.test(value.imageDataUrl)
    && typeof value.vehicleStateToken === "string"
    && value.vehicleStateToken.length > 20;
}

function getStoryPlanError(value: unknown) {
  if (!value || typeof value !== "object") return "";
  const error = (value as { error?: unknown }).error;
  return typeof error === "string" ? error : "";
}

function isRetryableStoryPlanError(response: Response, value: unknown) {
  // 502 belongs here: the server answers transient provider trouble — a busy
  // judge, an interrupted stream — with 502 bodies that literally say "please
  // try again". Treating it as fatal made the client cancel the freshly
  // launched retry pass seconds after the server started it, which pinned the
  // story dead: the observed cancelled zero-character relay rows.
  return [408, 425, 429, 500, 502, 503, 504].includes(response.status)
    || Boolean(value && typeof value === "object" && (value as StoryPlanErrorResponse).retryable === true);
}

function getRetryAfterMs(response: Response) {
  const value = response.headers.get("retry-after");
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.min(30_000, Math.max(1_000, seconds * 1_000));
  const retryAt = Date.parse(value);
  return Number.isFinite(retryAt) ? Math.min(30_000, Math.max(1_000, retryAt - Date.now())) : undefined;
}

function cancelBackgroundStoryJob(jobToken: string) {
  if (!jobToken) return;
  void fetch("/api/generate-story-status", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jobToken }),
    keepalive: true,
  }).catch(() => undefined);
}

function createPreparationCapability() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function cancelLocalPreparation(preparation: PendingStoryJob["localPreparation"], requestId: string) {
  if (!preparation) return;
  void fetch("/api/local-preparation", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "cancel", capability: preparation.capability,
      ...(preparation.jobId ? { jobId: preparation.jobId } : { requestId }) }),
    keepalive: true,
  }).catch(() => undefined);
}

function preparedMediaUrl(value: string) {
  const url = new URL(value, window.location.href);
  if (url.origin !== window.location.origin || url.pathname !== "/api/local-preparation") {
    throw new StoryRecoveryError("The prepared story returned an invalid picture or narration link.");
  }
  return url.href;
}

function imageBlobDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("The picture could not be saved."));
    reader.onerror = () => reject(reader.error ?? new Error("The picture could not be saved."));
    reader.readAsDataURL(blob);
  });
}

function createStoryId() {
  return `story-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function createStoryStartRequestId() {
  return `start_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
}

function getArtPassExpiry(artToken: string) {
  try {
    const encoded = artToken.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "="));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    if (Number.isFinite(payload?.expiresAt)) return Number(payload.expiresAt);
  } catch {
    // The signed token remains opaque; use the server's current two-hour window.
  }
  return Date.now() + FALLBACK_ART_PASS_LIFETIME_MS;
}

function formatArchiveDate(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(timestamp);
}

function formatAllowanceReset(timestamp: number | null) {
  if (!timestamp) return "later";
  const reset = new Date(timestamp);
  const now = new Date();
  const resetDay = Date.UTC(reset.getFullYear(), reset.getMonth(), reset.getDate());
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const dayOffset = Math.round((resetDay - today) / (24 * 60 * 60 * 1000));
  const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(reset);
  if (dayOffset === 0) return `at ${clock}`;
  if (dayOffset === 1) return `tomorrow at ${clock}`;
  return new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }).format(reset);
}

function isStoryAllowance(value: unknown): value is StoryAllowance {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<StoryAllowance>;
  const validBucket = (bucket: StoryAllowanceBucket | undefined) => Boolean(bucket
    && Number.isInteger(bucket.limit)
    && bucket.limit > 0
    && Number.isInteger(bucket.remaining)
    && bucket.remaining >= 0
    && bucket.remaining <= bucket.limit
    && (bucket.resetsAt === null || Number.isFinite(bucket.resetsAt)));
  return typeof candidate.availableNow === "boolean"
    && validBucket(candidate.daily)
    && validBucket(candidate.hourly);
}

export default function Home() {
  const [view, setView] = useState<"studio" | "making" | "review" | "book">("studio");
  const [studioSection, setStudioSection] = useState<"tonight" | "create" | "library">("tonight");
  const [pictureOnly, setPictureOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [drawingUrl, setDrawingUrl] = useState<string | null>(null);
  const [artDrawingUrl, setArtDrawingUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [isPreparingDrawing, setIsPreparingDrawing] = useState(false);
  const [drawingHint, setDrawingHint] = useState("");
  const [activeStory, setActiveStory] = useState<StoryPage[]>(sampleStory);
  const [activeStoryId, setActiveStoryId] = useState("");
  const [storyTitle, setStoryTitle] = useState("The Three-Wheel Thunderbolt");
  const [storyMoral, setStoryMoral] = useState(SAMPLE_MORAL);
  const [storyCoverImage, setStoryCoverImage] = useState<string | undefined>(undefined);
  const [creationName, setCreationName] = useState("");
  const [storyCreationType, setStoryCreationType] = useState<CreationType>("OTHER");
  const [storyPhysicalFeatures, setStoryPhysicalFeatures] = useState<string[]>([]);
  const [drawingSummary, setDrawingSummary] = useState("");
  const [artToken, setArtToken] = useState("");
  const narrationTokenRef = useRef("");
  const storyDesignRef = useRef<StoryDesignMetadata>({});
  const [pageOneAnchorToken, setPageOneAnchorToken] = useState("");
  const [artExpiresAt, setArtExpiresAt] = useState(0);
  const [storyUsesDrawing, setStoryUsesDrawing] = useState(false);
  const [storyStillWriting, setStoryStillWriting] = useState(false);
  const [generationError, setGenerationError] = useState("");
  const [tonightIdea, setTonightIdea] = useState("");
  const [returnAdventure, setReturnAdventure] = useState<ReturnAdventure | null>(null);
  const returnSelectionRun = useRef(0);
  const [reviewBeforePictures, setReviewBeforePictures] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const reviewActionInFlight = useRef(false);
  const [reviewMessage, setReviewMessage] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [storyFeedback, setStoryFeedback] = useState<StoryFeedback | null>(null);
  const feedbackLoadRun = useRef(0);
  const feedbackSaving = useRef(false);
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackStatus, setFeedbackStatus] = useState("");
  const [preparationPreview, setPreparationPreview] = useState<GeneratedStoryResponse | null>(null);
  const [storyPlanStatus, setStoryPlanStatus] = useState("Starting Sam’s story");
  const [preparationCounts, setPreparationCounts] = useState<{ images: number; audio: number } | null>(null);
  const [preparationElapsedMs, setPreparationElapsedMs] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [narrationStatus, setNarrationStatus] = useState("");
  const [narrationPaused, setNarrationPaused] = useState(false);
  const [cachedNarrationKeys, setCachedNarrationKeys] = useState<string[]>([]);
  const [cachedPictureStatus, setCachedPictureStatus] = useState({ storyId: "", count: 0 });
  const narrationCacheKeysRef = useRef(new Set<string>());
  const narrationPositionRef = useRef<StoredNarrationPosition | null>(null);
  const [localPreparationAvailable, setLocalPreparationAvailable] = useState(false);
  // The AI-voice disclosure appears once per session, when narration is first
  // started, instead of sitting in the reader header on every page.
  const [voiceDisclosureVisible, setVoiceDisclosureVisible] = useState(false);
  const [savedStory, setSavedStory] = useState<StoredStory | null>(null);
  const [archivedStories, setArchivedStories] = useState<ArchivedStorySummary[]>([]);
  const [shelfSearch, setShelfSearch] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [favoriteBusy, setFavoriteBusy] = useState<string | null>(null);
  const favoriteHydrationRun = useRef(0);
  const [favoritesRevision, setFavoritesRevision] = useState(0);
  const [macBooks, setMacBooks] = useState<MacBookSummary[]>([]);
  const [macLibraryStatus, setMacLibraryStatus] = useState("");
  const [macLibraryBusy, setMacLibraryBusy] = useState(false);
  const macLibraryRefreshInFlight = useRef(false);
  const [backupStatus, setBackupStatus] = useState<Record<string, string>>({});
  const [backupBusy, setBackupBusy] = useState<string | null>(null);
  const bookTransferBusy = useRef(false);
  const autoBackupVersions = useRef(new Map<string, number>());
  const visibleShelf = filterShelf(archivedStories, shelfSearch, favoritesOnly, favoriteIds);
  const visibleMacBooks = filterShelf(macBooks, shelfSearch, favoritesOnly, new Set(macBooks.filter((book) => book.favorite.value).map((book) => book.id)));
  const [readerTextSize, setReaderTextSize] = useState(1.2);
  const [storyLedger, setStoryLedger] = useState<StoryLedgerEntry[]>([]);
  const [reusableVehicle, setReusableVehicle] = useState<ReusableVehicle | null>(null);
  const [archiveStatus, setArchiveStatus] = useState("");
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [libraryLoaded, setLibraryLoaded] = useState(false);
  const [openingStoryId, setOpeningStoryId] = useState<string | null>(null);
  const [removingStoryId, setRemovingStoryId] = useState<string | null>(null);
  const [activeStoryLocation, setActiveStoryLocation] = useState<StoryLocation>("sample");
  const [nightMode, setNightMode] = useState(false);
  const [recipeExpanded, setRecipeExpanded] = useState(false);
  const [selectedStoryMode, setSelectedStoryMode] = useState<StoryMode>(DEFAULT_RECIPE.storyMode);
  const [recipePreferencesLoaded, setRecipePreferencesLoaded] = useState(false);
  const [surpriseWorld, setSurpriseWorld] = useState(true);
  const [selectedScenario, setSelectedScenario] = useState<string>(scenarios[0].id);
  const [addBadGuy, setAddBadGuy] = useState(DEFAULT_RECIPE.addBadGuy);
  const [selectedVillain, setSelectedVillain] = useState<VillainChoice>("match-world");
  const [customVillains, setCustomVillains] = useState<Villain[]>([]);
  const [customVillainsLoaded, setCustomVillainsLoaded] = useState(false);
  const [selectedIntensity, setSelectedIntensity] = useState<StoryIntensity>("MILD");
  const [storyScenario, setStoryScenario] = useState<string>(scenarios[0].id);
  const [storyWorldName, setStoryWorldName] = useState(STORY_WORLDS.city.name);
  const [storyBadGuy, setStoryBadGuy] = useState<string | null>(villainForScenario[scenarios[0].id]);
  const [storySupportingCharacter, setStorySupportingCharacter] = useState<string | null>(null);
  const [storyLedgerSummary, setStoryLedgerSummary] = useState("");
  const [storyCallbackSourceId, setStoryCallbackSourceId] = useState("");
  const [storyCallbackUsed, setStoryCallbackUsed] = useState("");
  const [storySafeEndingHook, setStorySafeEndingHook] = useState("");
  const [vehicleStateDataUrl, setVehicleStateDataUrl] = useState("");
  const [vehicleStateToken, setVehicleStateToken] = useState("");
  const [continuationMode, setContinuationMode] = useState<ContinuationMode>("fresh");
  const [activeCreationId, setActiveCreationId] = useState("");
  const [storyReadingLevel, setStoryReadingLevel] = useState<ReadingLevel>("age-6");
  const [storyIntensity, setStoryIntensity] = useState<StoryIntensity>("MILD");
  const [storyInterests, setStoryInterests] = useState<string[]>([]);
  const [storyAllowance, setStoryAllowance] = useState<StoryAllowance | null>(null);
  const [storyAllowanceStatus, setStoryAllowanceStatus] = useState<StoryAllowanceStatus>("loading");
  const [pendingStoryJob, setPendingStoryJob] = useState<PendingStoryJob | null>(null);
  const [storageNotice, setStorageNotice] = useState("");
  const [documentVisible, setDocumentVisible] = useState(true);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const readerShell = useRef<HTMLElement>(null);
  const readerControls = useRef<HTMLElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const confirmCancelButton = useRef<HTMLButtonElement>(null);
  const confirmDialog = useRef<HTMLElement>(null);
  const artRequests = useRef(new Set<number>());
  const artControllers = useRef(new Map<number, AbortController>());
  // Pages that have already spent their one automatic repaint this story.
  const artAutoRetried = useRef(new Set<number>());
  const storyPlanController = useRef<AbortController | null>(null);
  const storyPlanJobToken = useRef("");
  const storyStartRequest = useRef<{ fingerprint: string; id: string; resolvedScenario: string; resolvedBadGuy: string | null } | null>(null);
  const pendingStoryJobRef = useRef<PendingStoryJob | null>(null);
  const resumePendingStoryRef = useRef<(job: PendingStoryJob) => void>(() => undefined);
  const openPendingPartialStoryRef = useRef<(job: PendingStoryJob) => boolean>(() => false);
  const openStoredStoryRef = useRef<(story: StoredStory, location: Exclude<StoryLocation, "sample">) => void>(() => undefined);
  const storyPlanningRun = useRef(0);
  const storyRun = useRef(0);
  const creatingStory = useRef(false);
  const activeStoryRef = useRef(activeStory);
  const activeStoryIdRef = useRef(activeStoryId);
  const activeStoryLocationRef = useRef(activeStoryLocation);
  const storySourceRequestIdRef = useRef("");
  const storyRetellTestRef = useRef<StoredStory["retellTest"]>(undefined);
  const pageRef = useRef(page);
  const pageOneAnchorTokenRef = useRef("");
  const vehicleStateDataUrlRef = useRef("");
  const vehicleStateTokenRef = useRef("");
  const vehicleStateArtTokenRef = useRef("");
  const vehicleStateRequestRef = useRef<{ artToken: string; promise: Promise<{ imageDataUrl: string; token: string }> } | null>(null);
  const artTokenRef = useRef("");
  const artExpiresAtRef = useRef(0);
  const storyStillWritingRef = useRef(false);
  const speechRun = useRef(0);
  // Narration plays through a media element, not Web Audio: on iPhones the
  // hardware silent switch mutes Web Audio output entirely, while <audio>
  // playback stays audible — a bedtime phone is usually on silent.
  const narrationAudioEl = useRef<HTMLAudioElement | null>(null);
  const narrationObjectUrl = useRef<string | null>(null);
  const narrationPlaybackFinish = useRef<((completed: boolean) => void) | null>(null);
  const narrationRequests = useRef(new Map<string, NarrationRequest>());
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const wakeLock = useRef<WakeLockSentinelLike | null>(null);
  const storyPersistenceRun = useRef(0);
  const archiveOperationRun = useRef(0);
  const shelfOpenRun = useRef(0);
  const storyAllowanceController = useRef<AbortController | null>(null);

  const villains = [...builtInVillains, ...customVillains];
  const currentVillainNameById = Object.fromEntries(villains.map((villain) => [villain.id, villain.title]));
  const tonightScenario = scenarios.find((scenario) => scenario.id === selectedScenario) ?? null;
  const tonightVillain = !addBadGuy
    ? "Story-led cast"
    : selectedVillain === "match-world"
      ? "Surprise villain"
      : currentVillainNameById[selectedVillain] ?? "Surprise villain";
  const tonightRecipe = [
    returnAdventure?.setting?.name ?? (surpriseWorld ? "A fresh adventure" : tonightScenario?.title ?? "A fresh adventure"),
    tonightVillain,
    `${INTENSITY_LABELS[selectedIntensity]} intensity`,
  ].join(" · ");
  const recentVillainIds = new Set(
    storyLedger.slice(0, 2).flatMap((entry) => entry.villainId ? [canonicalStoryVillainId(entry.villainId)] : []),
  );
  const paintedPageCount = activeStory.filter((storyPage) => Boolean(storyPage.image)).length;
  const narrationReadyCount = cachedNarrationKeys.filter((key) => key.startsWith(`${activeStoryId}:`)).length;
  const deviceVoicePageCount = activeStory.filter((storyPage) => storyPage.narrationUnavailable).length;
  const readyForTonight = !storyStillWriting && storyUsesDrawing && activeStory.length === 9
    && paintedPageCount === 9 && cachedPictureStatus.storyId === activeStoryId
    && cachedPictureStatus.count === 9 && narrationReadyCount + deviceVoicePageCount === 9;
  const activeStoryIsArchived = activeStoryLocation === "archive"
    && archivedStories.some((story) => story.id === activeStoryId);
  const hasFamilyStories = Boolean(savedStory || archivedStories.length || storyLedger.length || macBooks.length);
  const latestArchivedStory = archivedStories[0];
  const completedPendingBook = macBooks.find((book) => book.id === pendingStoryJob?.localPreparation?.storyId);
  // A book that finished while the phone slept should be visible on Tonight,
  // even when this device already has older bedtime favorites.
  const readyMacBook = completedPendingBook ?? macBooks.find((book) => book.pictureCount === 9
    && book.id !== savedStory?.id && !archivedStories.some((story) => story.id === book.id));
  const storyAllowanceBlocked = storyAllowanceStatus === "ready" && storyAllowance?.availableNow === false;
  const pendingNeedsRestart = Boolean(
    pendingStoryJob && (localPreparationNeedsRestart(pendingStoryJob)
      || (pendingStoryJob.jobToken && getPendingStoryResumeDisposition(pendingStoryJob, true) === "manual")),
  );
  const pendingCanFinish = !pendingNeedsRestart && Boolean(pendingStoryJob?.localPreparation?.canResume || pendingStoryJob?.localPreparation?.canRetryArtwork);
  const storyAllowanceCopy = storyAllowanceStatus === "loading"
    ? "Checking tonight’s story count…"
    : storyAllowanceStatus === "unavailable" || !storyAllowance
      ? "Story count unavailable. Check your server setup before starting."
      : storyAllowance.daily.remaining <= 0
        ? `No story starts left in this 24-hour allowance · More ready ${formatAllowanceReset(storyAllowance.daily.resetsAt)}.`
        : storyAllowance.hourly.remaining <= 0
          ? `${storyAllowance.daily.remaining} story starts left in the 24-hour allowance · Next story ${formatAllowanceReset(storyAllowance.hourly.resetsAt)}.`
          : `${storyAllowance.daily.remaining} ${storyAllowance.daily.remaining === 1 ? "story start" : "story starts"} left in the family’s 24-hour allowance.`;
  const nightlyCtaCopy = pendingStoryJob
    ? pendingStoryJob.localPreparation?.status === "awaiting-review" ? "Review tonight’s story" : pendingCanFinish ? "Finish saved story" : pendingNeedsRestart ? "Start again" : pendingStoryJob.localPreparation ? "Check tonight’s preparation" : "Continue making tonight’s story"
    : selectedStoryMode === "creation" && !drawingUrl
    ? "Add a picture to begin"
    : storyAllowanceBlocked
      ? storyAllowance?.daily.remaining === 0 ? "Daily story allowance is resting" : `Next story ${formatAllowanceReset(storyAllowance?.hourly.resetsAt ?? null)}`
      : tonightIdea.trim() ? "Make this adventure" : "Surprise Sam";
  const confirmationCopy = confirmAction?.kind === "retry-artwork"
    ? { title: "Finish this saved story?", message: `Keep the story and its finished pictures. Generate ${confirmAction.missingPictures} missing ${confirmAction.missingPictures === 1 ? "picture" : "pictures"}; these use image credits, and the interrupted request may already have been charged. Missing narration will use the phone’s voice.`, confirmLabel: "Finish saved story", destructive: false }
    : confirmAction?.kind === "restart-pending"
    ? { title: "Start this story again?", message: "The previous request has stopped. Start a new story using your saved choices. This counts as a new story start.", confirmLabel: "Start again", destructive: false }
    : confirmAction?.kind === "replace-draft"
    ? {
      title: "Start a new story?",
      message: `“${confirmAction.title}” is still in progress. It will stay safe unless the new story is completed and takes its place.`,
      confirmLabel: "Start a new story",
      destructive: false,
    }
    : confirmAction?.kind === "discard-draft"
      ? { title: "Remove the current copy?", message: `“${confirmAction.title}” will be removed from Tonight. Copies already saved on the bookshelf or backed up to the home server will stay available. An unsaved copy cannot be recovered.`, confirmLabel: "Remove current copy", destructive: true }
      : confirmAction?.kind === "discard-pending"
      ? {
        title: "Discard this draft?",
        message: `“${confirmAction.title}” will be removed from this device. This cannot be undone.`,
        confirmLabel: "Discard draft",
        destructive: true,
      }
      : confirmAction?.kind === "remove-archive"
        ? {
          title: "Remove this story?",
          message: `“${confirmAction.story.title}” will be removed from this phone. Any saved Mac backup will remain available.`,
          confirmLabel: "Remove story",
          destructive: true,
        }
        : null;

  const cancelArtRequests = useCallback(() => {
    storyRun.current += 1;
    for (const controller of artControllers.current.values()) cancelRequest(controller);
    artControllers.current.clear();
    artRequests.current.clear();
    artAutoRetried.current.clear();
    for (const request of narrationRequests.current.values()) request.controller.abort();
    narrationRequests.current.clear();
  }, []);

  const stopReading = useCallback(() => {
    const position = narrationPositionRef.current;
    if (position && position.storyId === activeStoryIdRef.current) {
      const currentAudio = narrationAudioEl.current;
      const bookmark = { ...position, updatedAt: Date.now(),
        ...(currentAudio?.src.startsWith("blob:") && Number.isFinite(currentAudio.currentTime)
          ? { seconds: currentAudio.currentTime } : {}) };
      narrationPositionRef.current = bookmark;
      void saveNarrationPosition(bookmark).catch(() => undefined);
    }
    speechRun.current += 1;
    const finishPlayback = narrationPlaybackFinish.current;
    narrationPlaybackFinish.current = null;
    finishPlayback?.(false);
    const audioEl = narrationAudioEl.current;
    if (audioEl) {
      try { audioEl.pause(); } catch { /* Pausing an idle element is fine. */ }
    }
    if (narrationObjectUrl.current) {
      URL.revokeObjectURL(narrationObjectUrl.current);
      narrationObjectUrl.current = null;
    }
    window.speechSynthesis?.cancel();
    setIsSpeaking(false);
    setNarrationStatus("");
  }, []);

  const pauseReading = useCallback(() => {
    stopReading();
    setNarrationPaused(true);
    setNarrationStatus("Paused — continue when you’re ready");
  }, [stopReading]);

  const refreshStoryAllowance = useCallback(async () => {
    storyAllowanceController.current?.abort();
    const controller = new AbortController();
    storyAllowanceController.current = controller;
    setStoryAllowanceStatus((current) => current === "ready" ? current : "loading");
    const timeout = window.setTimeout(() => controller.abort(), 8_000);
    try {
      const response = await fetch("/api/story-allowance", {
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      const result = await response.json() as unknown;
      if (!response.ok || !isStoryAllowance(result)) throw new Error("Story allowance unavailable");
      if (storyAllowanceController.current !== controller) return;
      setStoryAllowance(result);
      setStoryAllowanceStatus("ready");
    } catch {
      if (storyAllowanceController.current !== controller) return;
      setStoryAllowanceStatus("unavailable");
    } finally {
      window.clearTimeout(timeout);
      if (storyAllowanceController.current === controller) storyAllowanceController.current = null;
    }
  }, []);

  const ensureVehicleStateSheet = useCallback(async (
    targetArtToken: string,
    vehicleDrawingDataUrl: string,
    targetIntensity: StoryIntensity,
  ) => {
    if (vehicleStateArtTokenRef.current === targetArtToken
      && vehicleStateDataUrlRef.current
      && vehicleStateTokenRef.current) {
      return { imageDataUrl: vehicleStateDataUrlRef.current, token: vehicleStateTokenRef.current };
    }
    if (vehicleStateRequestRef.current?.artToken === targetArtToken) {
      return vehicleStateRequestRef.current.promise;
    }

    const promise = (async () => {
      const controller = new AbortController();
      const response = await fetchWithTimeout("/api/generate-vehicle-states", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          artToken: targetArtToken,
          drawingDataUrl: vehicleDrawingDataUrl,
          intensity: targetIntensity,
        }),
      }, PAGE_ART_TIMEOUT_MS, controller);
      const result = await response.json() as GeneratedVehicleStateResponse;
      if (!response.ok || !isGeneratedVehicleStateResponse(result)) {
        throw new Error(result.error || "The vehicle’s four story states could not be painted.");
      }
      if (artTokenRef.current === targetArtToken) {
        vehicleStateArtTokenRef.current = targetArtToken;
        vehicleStateDataUrlRef.current = result.imageDataUrl;
        vehicleStateTokenRef.current = result.vehicleStateToken;
        setVehicleStateDataUrl(result.imageDataUrl);
        setVehicleStateToken(result.vehicleStateToken);
      }
      return { imageDataUrl: result.imageDataUrl, token: result.vehicleStateToken };
    })();
    vehicleStateRequestRef.current = { artToken: targetArtToken, promise };
    try {
      return await promise;
    } finally {
      if (vehicleStateRequestRef.current?.promise === promise) vehicleStateRequestRef.current = null;
    }
  }, []);

  const openPendingPartialStory = (job: PendingStoryJob) => {
    if (!job.partialStory || !job.partialStoryId || !job.provisionalArtToken) return false;
    const samePartialBook = activeStoryIdRef.current === job.partialStoryId
      && storyStillWritingRef.current;
    const partialExpiry = job.partialArtExpiresAt
      ?? getArtPassExpiry(job.provisionalArtToken);
    const partialArtPassActive = partialExpiry > Date.now();
    const partialPages: StoryPage[] = job.partialStory.pages.map((storyPage, index) => {
      const livePage = samePartialBook ? activeStoryRef.current[index] : undefined;
      const sameLockedPage = livePage?.title === storyPage.title
        && livePage?.text === storyPage.text;
      if (sameLockedPage && (livePage.image
        || (partialArtPassActive && livePage.illustrationStatus === "loading"))) {
        return livePage;
      }
      return storyPage.image ? {
        ...storyPage,
        illustrationStatus: "ready" as IllustrationStatus,
        illustrationError: undefined,
      } : !partialArtPassActive ? {
        ...storyPage,
        illustrationStatus: "error" as IllustrationStatus,
        illustrationError: "This unfinished picture’s art pass has ended. Restart the story from the studio to paint it.",
      } : {
        ...storyPage,
        illustrationStatus: storyPage.illustrationStatus === "loading"
          ? "idle" as IllustrationStatus
          : storyPage.illustrationStatus ?? "idle" as IllustrationStatus,
      };
    });
    storyStillWritingRef.current = true;
    setStoryStillWriting(true);
    activeStoryRef.current = partialPages;
    setActiveStory(partialPages);
    activeStoryIdRef.current = job.partialStoryId;
    setActiveStoryId(job.partialStoryId);
    storySourceRequestIdRef.current = job.requestId;
    activeStoryLocationRef.current = "current";
    setActiveStoryLocation("current");
    setStoryTitle(job.partialStory.title);
    setCreationName(job.partialStory.creationName);
    setStoryCreationType(job.partialStory.creationType ?? "OTHER");
    setStoryPhysicalFeatures(job.partialStory.physicalFeatures ?? []);
    setDrawingSummary(job.partialStory.drawingSummary);
    setStoryMoral(job.partialStory.moral);
    storyRetellTestRef.current = undefined;
    storyDesignRef.current = storyDesignMetadata(job.partialStory);
    setStoryCoverImage(partialPages[0]?.image);
    setDrawingUrl(job.planningDrawingDataUrl);
    setArtDrawingUrl(job.artDrawingDataUrl);
    setDrawingHint(job.drawingHint);
    setFileName("Story request saved on this device");
    artTokenRef.current = partialArtPassActive ? job.provisionalArtToken : "";
    setArtToken(artTokenRef.current);
    if (vehicleStateArtTokenRef.current !== artTokenRef.current) {
      vehicleStateDataUrlRef.current = "";
      vehicleStateTokenRef.current = "";
      vehicleStateArtTokenRef.current = "";
      setVehicleStateDataUrl("");
      setVehicleStateToken("");
    }
    artExpiresAtRef.current = partialExpiry;
    setArtExpiresAt(partialExpiry);
    pageOneAnchorTokenRef.current = partialArtPassActive ? job.partialPageOneAnchorToken ?? "" : "";
    setPageOneAnchorToken(pageOneAnchorTokenRef.current);
    setStoryScenario(job.partialStory.worldId ?? canonicalStoryWorldId(job.scenario));
    setStoryWorldName(job.partialStory.worldName ?? STORY_WORLDS[canonicalStoryWorldId(job.scenario)]?.name ?? "Story world");
    setStoryBadGuy(job.badGuy);
    setStorySupportingCharacter(job.partialStory.supportingCharacterId ?? job.supportingCharacter ?? null);
    setStoryLedgerSummary(job.partialStory.ledgerSummary ?? "");
    setStoryCallbackSourceId(job.partialStory.callbackSourceId ?? "");
    setStoryCallbackUsed(job.partialStory.callbackUsed ?? "");
    setStorySafeEndingHook(job.partialStory.safeEndingHook ?? "");
    setContinuationMode(job.continuationMode ?? "fresh");
    setReturnAdventure(job.returnAdventure ?? null);
    setActiveCreationId(job.creationId ?? "");
    setStoryReadingLevel(job.readingLevel);
    setStoryIntensity(job.intensity ?? job.partialStory.intensity ?? intensityFromLegacy(job.readingLevel));
    setStoryInterests(job.interests);
    setStoryUsesDrawing(true);
    const nextPage = samePartialBook
      ? Math.min(pageRef.current, Math.max(0, partialPages.length - 1))
      : 0;
    pageRef.current = nextPage;
    setPage(nextPage);
    setView("book");
    return true;
  };
  openPendingPartialStoryRef.current = openPendingPartialStory;

  const openSample = () => {
    cancelArtRequests();
    stopReading();
    storyStillWritingRef.current = false;
    setStoryStillWriting(false);
    activeStoryRef.current = sampleStory;
    setActiveStory(sampleStory);
    activeStoryIdRef.current = "";
    setActiveStoryId("");
    storySourceRequestIdRef.current = "";
    setStoryTitle("The Three-Wheel Thunderbolt");
    setStoryMoral(SAMPLE_MORAL);
    storyRetellTestRef.current = undefined;
    storyDesignRef.current = {};
    narrationPositionRef.current = null;
    setNarrationPaused(false);
    setStoryCoverImage(undefined);
    setStoryUsesDrawing(false);
    activeStoryLocationRef.current = "sample";
    setActiveStoryLocation("sample");
    setArchiveStatus("");
    setCreationName("");
    setStoryCreationType("OTHER");
    setStoryPhysicalFeatures([]);
    setDrawingSummary("");
    setStoryInterests([]);
    setStoryWorldName(STORY_WORLDS.city.name);
    setStorySupportingCharacter(null);
    setStoryLedgerSummary("");
    setStoryCallbackSourceId("");
    setStoryCallbackUsed("");
    setStorySafeEndingHook("");
    setStoryIntensity("MILD");
    setStoryReadingLevel("age-6");
    setVehicleStateDataUrl("");
    setVehicleStateToken("");
    vehicleStateDataUrlRef.current = "";
    vehicleStateTokenRef.current = "";
    vehicleStateArtTokenRef.current = "";
    artTokenRef.current = "";
    setArtToken("");
    setPageOneAnchorToken("");
    pageOneAnchorTokenRef.current = "";
    artExpiresAtRef.current = 0;
    setArtExpiresAt(0);
    pageRef.current = 0;
    setPage(0);
    setView("book");
  };

  const selectDrawing = async (file?: File) => {
    if (!file) return;
    if (isPreparingDrawing) return;
    const pending = pendingStoryJobRef.current;
    if (pending && !pending.jobToken) {
      setGenerationError("A story request is already saved on this device. Tap Continue to finish it before choosing another picture.");
      return;
    }
    if (!pending?.partialStory) cancelArtRequests();
    stopReading();
    const resumedReadablePages = Boolean(pending && openPendingPartialStory(pending));
    if (!resumedReadablePages) {
      storyStillWritingRef.current = false;
      storyRetellTestRef.current = undefined;
      setStoryStillWriting(false);
      setStoryUsesDrawing(false);
    }
    setGenerationError("");
    setIsPreparingDrawing(true);
    try {
      const prepared = await prepareDrawing(file);
      if (pending?.jobToken) {
        await clearPendingStoryJob(pending.requestId);
        cancelBackgroundStoryJob(pending.jobToken);
        pendingStoryJobRef.current = null;
        setPendingStoryJob(null);
      }
      setSelectedStoryMode("creation");
      setDrawingUrl(prepared.planningDataUrl);
      setArtDrawingUrl(prepared.artReferenceDataUrl);
      setFileName(file.name);
      setDrawingHint("");
      if (continuationMode !== "same-world") setContinuationMode("fresh");
      setActiveCreationId("");
      setVehicleStateDataUrl("");
      setVehicleStateToken("");
      vehicleStateDataUrlRef.current = "";
      vehicleStateTokenRef.current = "";
      vehicleStateArtTokenRef.current = "";
      storyStartRequest.current = null;
    } catch (error) {
      setDrawingUrl(null);
      setArtDrawingUrl(null);
      setFileName("");
      storyStartRequest.current = null;
      setGenerationError(error instanceof Error ? error.message : "That picture could not be opened.");
    } finally {
      setIsPreparingDrawing(false);
    }
  };

  const handleDrawing = (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    void selectDrawing(selectedFile);
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (isPreparingDrawing) return;
    void selectDrawing(event.dataTransfer.files?.[0]);
  };

  const startSameVehicleAdventure = () => {
    if (!reusableVehicle || pendingStoryJobRef.current || creatingStory.current) return;
    returnSelectionRun.current++;
    setSelectedStoryMode("creation");
    setStudioSection("create");
    setDrawingUrl(reusableVehicle.drawingDataUrl);
    setArtDrawingUrl(reusableVehicle.drawingDataUrl);
    setFileName(`${reusableVehicle.creationName} — remembered vehicle`);
    setDrawingHint(reusableVehicle.creationName);
    setActiveCreationId(reusableVehicle.creationId);
    setContinuationMode("same-vehicle");
    setReturnAdventure(null);
    setSurpriseWorld(true);
    setVehicleStateDataUrl("");
    setVehicleStateToken("");
    vehicleStateDataUrlRef.current = "";
    vehicleStateTokenRef.current = "";
    vehicleStateArtTokenRef.current = "";
    setGenerationError("");
    window.setTimeout(() => document.getElementById("studio-create")?.scrollIntoView({ behavior: "smooth", block: "center" }), 0);
  };

  const startNewBuildInWorld = async (entry: StoryLedgerEntry, sourceBook?: StoredStory) => {
    if (pendingStoryJobRef.current || creatingStory.current) return;
    const selectionRun = ++returnSelectionRun.current;
    const source = sourceBook ?? await loadArchivedStory(entry.id);
    if (pendingStoryJobRef.current || creatingStory.current || returnSelectionRun.current !== selectionRun) return;
    const snapshot = parseReturnAdventure({ id: entry.id, title: source?.title ?? `Sam in ${entry.worldName}`,
      worldId: entry.worldId, summary: source?.ledgerSummary || entry.summary,
      ...(source?.storyDesign?.setting || entry.setting ? { setting: source?.storyDesign?.setting ?? entry.setting } : {}) });
    const worldId = canonicalStoryWorldId(entry.worldId);
    if (!snapshot || (!STORY_WORLD_IDS.includes(worldId) && worldId !== ORIGINAL_WORLD_ID) || pendingStoryJobRef.current) return;
    setReturnAdventure(snapshot as ReturnAdventure);
    const mode = entry.storyMode === "sam-adventure" ? "sam-adventure" : selectedStoryMode;
    setSelectedStoryMode(mode);
    setStudioSection("create");
    setContinuationMode("same-world");
    setSurpriseWorld(false);
    setSelectedScenario(worldId);
    setDrawingUrl(null);
    setArtDrawingUrl(null);
    setFileName("");
    setDrawingHint("");
    setActiveCreationId("");
    setVehicleStateDataUrl("");
    setVehicleStateToken("");
    vehicleStateDataUrlRef.current = "";
    vehicleStateTokenRef.current = "";
    vehicleStateArtTokenRef.current = "";
    setGenerationError("");
    if (mode === "creation") window.setTimeout(() => fileInput.current?.click(), 0);
  };

  const createStory = async (resumeJob?: PendingStoryJob, startFresh = false, recovery: { resumeMedia?: boolean; retryRevision?: number; showRecovery?: boolean } = {}) => {
    if (creatingStory.current || reviewActionInFlight.current) return;
    returnSelectionRun.current++;
    if (startFresh && resumeJob) resumeJob = freshStoryRequest(resumeJob, createStoryStartRequestId());
    const resolvedStoryMode = resumeJob ? resumeJob.storyMode ?? "creation" : selectedStoryMode;
    const samAdventure = resolvedStoryMode === "sam-adventure";
    const planningDrawingDataUrl = samAdventure ? "" : resumeJob?.planningDrawingDataUrl ?? drawingUrl ?? "";
    const storyArtDrawingDataUrl = samAdventure ? "" : resumeJob?.artDrawingDataUrl ?? artDrawingUrl ?? "";
    if (!samAdventure && (!planningDrawingDataUrl || !storyArtDrawingDataUrl)) {
      setGenerationError("Add a picture first so it can become part of the story.");
      setStudioSection("create");
      setView("studio");
      window.setTimeout(() => document.getElementById("drawing-upload")?.focus(), 0);
      return;
    }
    cancelArtRequests();
    stopReading();
    setStoryUsesDrawing(false);
    const resumedReadablePages = Boolean(
      resumeJob?.partialStory && openPendingPartialStory(resumeJob),
    );
    // Lock before history hydration: a second tap must not buy another story.
    creatingStory.current = true;
    const startingRun = ++storyPlanningRun.current;
    const fullLedger = resumeJob ? null : await loadStoryLedger();
    if (storyPlanningRun.current !== startingRun) return;
    const latestLedger = resumeJob?.recentAdventures
      ?? fullLedger?.slice(0, 20)
      ?? [];
    if (fullLedger) setStoryLedger(fullLedger);
    const resolvedReturn = resumeJob ? resumeJob.returnAdventure : returnAdventure;
    const resolvedContinuation = resolvedReturn ? "same-world" : samAdventure && continuationMode === "same-vehicle" && !resumeJob
      ? "fresh" : resumeJob?.continuationMode ?? continuationMode;
    const resolvedScenario = resumeJob?.scenario
      ?? resolvedReturn?.worldId
      ?? (resolvedContinuation === "same-world" || !surpriseWorld
        ? selectedScenario
        : OPEN_WORLD_SCENARIO);
    const recentVillainIds = latestLedger.slice(0, 2).map((entry) => entry.villainId);
    const resolvedBadGuy = resumeJob
      ? resumeJob.badGuy
      : resolveVillainChoice(addBadGuy, selectedVillain, resolvedScenario, recentVillainIds, Math.random, villains);
    // Sam's uploaded creation is the co-star. A random third figure made every
    // nine-page story busier without giving that figure enough room to matter.
    // Preserve an explicitly saved helper for a story already in flight, but
    // start every new story with no recurring supporting character.
    const resolvedSupportingCharacter = resumeJob?.supportingCharacter ?? "none";
    const resolvedCreationId = samAdventure ? "" : resumeJob?.creationId
      || activeCreationId
      || `creation-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const resolvedIntensity = resumeJob
      ? resumeJob.intensity ?? intensityFromLegacy(resumeJob.readingLevel)
      : selectedIntensity;
    const resolvedReadingLevel = resumeJob?.readingLevel ?? readingLevelForIntensity(resolvedIntensity);
    const requestFingerprint = resumeJob?.requestFingerprint ?? JSON.stringify({
      storyMode: resolvedStoryMode,
      tonightIdea: tonightIdea.trim(), reviewBeforePictures,
      ...(resolvedReturn ? { returnAdventure: resolvedReturn } : {}),
      drawingHint: samAdventure ? "" : drawingHint.trim(),
      worldMode: surpriseWorld ? "surprise" : "chosen",
      scenario: selectedScenario,
      addBadGuy,
      villainChoice: selectedVillain,
      intensity: resolvedIntensity,
      readingLevel: resolvedReadingLevel,
      interests: NO_EXTRAS,
      continuationMode: resolvedContinuation,
      creationId: resolvedCreationId,
      recentAdventureIds: latestLedger.map((entry) => entry.id),
      supportingCharacter: resolvedSupportingCharacter,
    });
    // Drawn once per story, avoiding the previous two nights' endings.
    const resolvedVillainEnding = resumeJob?.villainResolution
      ?? (resolvedBadGuy ? chooseVillainEnding(readRecentVillainEndings()) : "none");
    const rememberedTrait = reusableVehicle?.creationId === resolvedCreationId
      ? reusableVehicle.companionTrait
      : fullLedger?.find((entry) => entry.creationId === resolvedCreationId && entry.companionTrait)?.companionTrait;
    const resolvedCompanionTrait = samAdventure ? undefined : resumeJob?.companionTrait
      ?? (COMPANION_TRAIT_CHOICES.some((trait) => trait === rememberedTrait) ? rememberedTrait : undefined)
      ?? chooseCompanionTrait(readRecentCompanionTrait());
    let currentPendingJob: PendingStoryJob = resumeJob ?? {
      storyProvider: "astra",
      storyReasoningEffort: "low",
      storyMode: resolvedStoryMode,
      tonightIdea: tonightIdea.trim(), reviewBeforePictures,
      ...(resolvedReturn ? { returnAdventure: resolvedReturn } : {}),
      version: 1,
      requestId: createStoryStartRequestId(),
      requestFingerprint,
      startedAt: Date.now(),
      updatedAt: Date.now(),
      planningDrawingDataUrl,
      artDrawingDataUrl: storyArtDrawingDataUrl,
      drawingHint: samAdventure ? "" : drawingHint.trim(),
      scenario: resolvedScenario,
      badGuy: resolvedBadGuy,
      villainResolution: resolvedVillainEnding,
      companionTrait: resolvedCompanionTrait,
      interests: NO_EXTRAS,
      readingLevel: resolvedReadingLevel,
      intensity: resolvedIntensity,
      recentAdventures: latestLedger,
      continuationMode: resolvedContinuation,
      supportingCharacter: resolvedSupportingCharacter,
      creationId: resolvedCreationId,
    };
    const startRequestId = currentPendingJob.requestId;
    storyStartRequest.current = null;

    if (resumeJob) {
      setSelectedStoryMode(resolvedStoryMode);
      setTonightIdea(resumeJob.tonightIdea ?? "");
      setReturnAdventure(resumeJob.returnAdventure ?? null);
      setReviewBeforePictures(resumeJob.reviewBeforePictures === true);
      setDrawingUrl(resumeJob.planningDrawingDataUrl);
      setArtDrawingUrl(resumeJob.artDrawingDataUrl);
      setDrawingHint(resumeJob.drawingHint);
      setFileName("Story request saved on this device");
      setSurpriseWorld(resumeJob.scenario === OPEN_WORLD_SCENARIO);
      if (resumeJob.scenario !== OPEN_WORLD_SCENARIO) {
        setSelectedScenario(canonicalStoryWorldId(resumeJob.scenario));
      }
      setAddBadGuy(Boolean(resumeJob.badGuy));
      setSelectedVillain(resumeJob.badGuy && (villainIds.has(resumeJob.badGuy as VillainId) || CUSTOM_VILLAIN_ID_PATTERN.test(resumeJob.badGuy))
        ? resumeJob.badGuy as VillainId
        : "match-world");
      setSelectedIntensity(resolvedIntensity);
    }

    pendingStoryJobRef.current = currentPendingJob;
    setPendingStoryJob(currentPendingJob);
    setActiveCreationId(currentPendingJob.creationId ?? resolvedCreationId);
    setContinuationMode(currentPendingJob.continuationMode ?? resolvedContinuation);
    const planningRun = storyPlanningRun.current + 1;
    storyPlanningRun.current = planningRun;
    creatingStory.current = true;
    const controller = new AbortController();
    storyPlanController.current = controller;
    storyPlanJobToken.current = currentPendingJob.jobToken ?? "";
    const storyPlanningIsActive = () => (
      storyPlanningRun.current === planningRun
      && storyPlanController.current === controller
      && !controller.signal.aborted
    );
    const requireActiveStoryPlanning = () => {
      if (!storyPlanningIsActive()) throw new StoryCancelledError("Story creation cancelled.");
    };
    try {
      setGenerationError("");
      setPreparationPreview(null);
      setPreparationCounts(null);
      setPreparationElapsedMs(null);
      setStorageNotice("");
      setStoryPlanStatus(resumeJob ? "Picking up Sam’s saved story" : "Starting Sam’s story");
      if (!resumedReadablePages) setView("making");
      if (!resumeJob || startFresh) {
        try {
          await savePendingStoryJob(currentPendingJob);
        } catch (error) {
          if (!storyPlanningIsActive()) {
            if (pendingStoryJobRef.current?.requestId === startRequestId) {
              pendingStoryJobRef.current = null;
              setPendingStoryJob(null);
            }
            throw new StoryCancelledError("Story creation cancelled.");
          }
          if (pendingStoryJobRef.current?.requestId === startRequestId) {
            pendingStoryJobRef.current = null;
            setPendingStoryJob(null);
          }
          throw new StoryRecoveryError(error instanceof StoryStorageUnavailableError
            ? error.message
            : "StoryGen could not save this request on the device. Check available browser storage and try again.");
        }
        requireActiveStoryPlanning();
        try { void navigator.storage?.persist?.().catch(() => undefined); } catch { /* Recovery still works while storage is available. */ }
      }

      // The private Mac can finish the complete book after the phone sleeps.
      // Persist its capability before the first submit; replay uses the same job.
      if (!currentPendingJob.jobToken && !currentPendingJob.localPreparation) {
        let available = localPreparationAvailable;
        if (!available) {
          try {
            const response = await fetchWithTimeout("/api/local-preparation", { method: "GET" }, 5_000, controller);
            const capability = response.ok ? await response.json() : null;
            available = capability?.available === true;
            if (available) setLocalPreparationAvailable(true);
          } catch (error) {
            if (controller.signal.aborted) throw error;
          }
        }
        requireActiveStoryPlanning();
        if (available) {
          currentPendingJob = {
            ...currentPendingJob,
            localPreparation: { capability: createPreparationCapability(), storyId: createStoryId(), status: "queued" },
            updatedAt: Date.now(),
          };
          await savePendingStoryJob(currentPendingJob);
          requireActiveStoryPlanning();
          pendingStoryJobRef.current = currentPendingJob;
          setPendingStoryJob(currentPendingJob);
        }
      }
      if (currentPendingJob.reviewBeforePictures && !currentPendingJob.localPreparation) throw new StoryRecoveryError("The Mac’s review service is unavailable. Your choices are saved; try again when it is connected.");
      const storyBody = {
        ...(currentPendingJob.storyProvider ? { storyProvider: currentPendingJob.storyProvider } : {}),
        ...(currentPendingJob.storyReasoningEffort ? { storyReasoningEffort: currentPendingJob.storyReasoningEffort } : {}),
        ...storyInputFields(currentPendingJob),
        ...storyDirectionFields(currentPendingJob),
        scenario: currentPendingJob.scenario,
        badGuy: currentPendingJob.badGuy,
        villainResolution: currentPendingJob.villainResolution,
        companionTrait: currentPendingJob.companionTrait,
        interests: currentPendingJob.interests,
        intensity: resolvedIntensity,
        readingLevel: resolvedReadingLevel,
        requestId: currentPendingJob.requestId,
        recentAdventures: currentPendingJob.recentAdventures ?? [],
        continuationMode: currentPendingJob.continuationMode ?? "fresh",
        supportingCharacter: currentPendingJob.supportingCharacter ?? "none",
        creationId: currentPendingJob.creationId ?? "",
      };
      const preparedNarrations = new Map<number, ArrayBuffer>();
      const pollingStartedAt = Date.now();
      let planResult: GeneratedStoryResponse | StoryPlanJobResponse | StoryPlanErrorResponse;
      if (currentPendingJob.localPreparation) {
        let preparation = currentPendingJob.localPreparation;
        const nextStatusRequest = preparationStatusRequests(recovery);
        let failures = 0;
        while (true) {
          requireActiveStoryPlanning();
          if (Date.now() - pollingStartedAt >= STORY_PLAN_TIMEOUT_MS) {
            throw new StoryRecoveryError("The home server is still preparing tonight’s book. Come back here to collect it.");
          }
          let prepared: LocalPreparationResponse;
          const submitting = !preparation.jobId;
          try {
            const update = await withRequestTimeout(async (signal) => {
              const response = await fetch("/api/local-preparation", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(preparation.jobId
                  ? nextStatusRequest(preparation)
                  : { action: "submit", requestId: startRequestId, storyId: preparation.storyId, capability: preparation.capability, storyBody }),
                signal,
              });
              return { response, prepared: await response.json() as LocalPreparationResponse };
            }, STORY_PLAN_REQUEST_TIMEOUT_MS, controller);
            const { response } = update;
            prepared = update.prepared;
            requireActiveStoryPlanning();
            if (!response.ok) throw new StoryConnectionError(prepared.error || "The home server could not be reached.");
            if (!prepared.jobId || prepared.capability !== preparation.capability
              || (preparation.jobId && prepared.jobId !== preparation.jobId)) {
              throw new StoryRecoveryError("The home server returned a different preparation job. This request is still saved.");
            }
            failures = 0;
          } catch (error) {
            if (controller.signal.aborted || error instanceof StoryRecoveryError) throw error;
            failures += 1;
            if (failures >= 4) throw new StoryRecoveryError("The home server connection paused; its saved preparation continues independently.");
            setStoryPlanStatus("Reconnecting to the home server");
            await waitForStoryPoll(Math.min(10_000, failures * 2_000), controller);
            continue;
          }
          preparation = { ...preparation, jobId: prepared.jobId, status: prepared.status, canResume: prepared.canResume === true,
            ...(prepared.storyId ? { storyId: prepared.storyId } : {}),
            canRetryArtwork: prepared.canRetryArtwork === true, artworkRetryRevision: prepared.artworkRetryRevision,
            missingPictures: prepared.missingPictures,
            ...(prepared.review ? { reviewRevision: prepared.review.revision, canSimplify: prepared.review.canSimplify } : {}),
            ...(Number.isFinite(prepared.expiresAt) ? { expiresAt: prepared.expiresAt } : {}) };
          currentPendingJob = { ...currentPendingJob, localPreparation: preparation, updatedAt: Date.now() };
          await savePendingStoryJob(currentPendingJob);
          requireActiveStoryPlanning();
          pendingStoryJobRef.current = currentPendingJob;
          setPendingStoryJob(currentPendingJob);
          if (prepared.progress) setPreparationCounts({ images: prepared.progress.imagesReady, audio: prepared.progress.narrationsReady });
          if (Number.isFinite(prepared.timings?.elapsedMs)) setPreparationElapsedMs(prepared.timings!.elapsedMs);
          if (submitting || prepared.status === "complete") void refreshStoryAllowance();
          if (submitting && (!resumeJob || startFresh)) {
            if (resolvedVillainEnding !== "none") rememberVillainEnding(resolvedVillainEnding);
            if (resolvedCompanionTrait) rememberCompanionTrait(resolvedCompanionTrait);
          }
          if (prepared.settling) {
            setStoryPlanStatus("Saving the finished pages before recovery");
            await waitForStoryPoll(2_500, controller);
            continue;
          }
          if (prepared.canRetryArtwork) {
            if (recovery.showRecovery && Number.isSafeInteger(prepared.artworkRetryRevision)) {
              setStudioSection("create");
              setView("studio");
              setConfirmAction({ kind: "retry-artwork", requestId: currentPendingJob.requestId, jobId: prepared.jobId,
                retryRevision: prepared.artworkRetryRevision!, missingPictures: prepared.missingPictures ?? 9 });
              return;
            }
            throw new StoryRecoveryError("Your story and finished pictures are saved. Choose Finish saved story to retry only the missing artwork.");
          }
          if (prepared.canResume) {
            throw new StoryRecoveryError("Your story and finished pictures are saved. Choose Finish saved story to complete the remaining pictures, using the device voice for the missing narration.");
          }
          if (["failed", "needs-attention", "cancelled"].includes(prepared.status)) {
            if (recovery.showRecovery) {
              setStudioSection("create");
              setView("studio");
              setConfirmAction({ kind: "restart-pending", title: currentPendingJob.partialStory?.title ?? "Tonight’s story" });
              return;
            }
            throw new StoryRecoveryError(prepared.error || "Preparation paused on the home server. This job will not restart automatically; keep it for review or discard it before starting another.");
          }
          const writtenStory = isGeneratedStoryResponse(prepared.story) ? prepared.story : null;
          setPreparationPreview(writtenStory);
          if (prepared.status === "awaiting-review") {
            if (!writtenStory?.want || !writtenStory.synopsis) throw new StoryRecoveryError("The saved draft is missing its plot. Please check it again.");
            setReviewMessage(prepared.review?.message ?? "");
            setReviewError("");
            setView("review");
            return;
          }
          setStoryPlanStatus(writtenStory
            ? `9 pages written · ${prepared.progress?.imagesReady ?? 0} of 9 pictures · ${prepared.progress?.narrationsReady ?? 0} of 9 narrations`
            : prepared.status === "queued" ? "Waiting for the home server to start writing"
            : prepared.writing?.phase === "revising" ? "Making the story clearer before painting"
            : "Writing tonight’s nine pages, then checking the plot");
          if (prepared.status === "complete") {
            if (prepared.libraryStatus === "pending") setStorageNotice("Your book is ready. Its Mac library copy is still waiting to save; the preparation files are being kept safely.");
            if (!isGeneratedStoryResponse(prepared.story)) throw new StoryRecoveryError("The prepared book is incomplete. Its job is still saved on the home server.");
            const importedStory = prepared.story;
            setStoryPlanStatus("Saving tonight’s pictures and narration on this phone");
            for (let offset = 0; offset < importedStory.pages.length; offset += 2) {
              await Promise.all(importedStory.pages.slice(offset, offset + 2).map(async (preparedPage, batchIndex) => {
                const pageNumber = offset + batchIndex + 1;
                if (!preparedPage.imageUrl || (!preparedPage.narrationUrl && preparedPage.narrationUnavailable !== true)) throw new StoryRecoveryError("The home server is missing a prepared picture or narration.");
                const [picture, audioData] = await Promise.all([
                  withRequestTimeout(async (signal) => {
                    const response = await fetch(preparedMediaUrl(preparedPage.imageUrl!), { signal });
                    if (!response.ok || !/^image\/(?:png|jpeg|webp)\b/iu.test(response.headers.get("content-type") ?? "")) throw new Error("Prepared picture unavailable");
                    return response.blob();
                  }, PAGE_ART_TIMEOUT_MS, controller),
                  preparedPage.narrationUnavailable && !preparedPage.narrationUrl ? Promise.resolve(null) : withRequestTimeout(async (signal) => {
                    const response = await fetch(preparedMediaUrl(preparedPage.narrationUrl!), { signal });
                    if (!response.ok || !/^audio\/mpeg\b/iu.test(response.headers.get("content-type") ?? "")) throw new Error("Prepared narration unavailable");
                    return response.arrayBuffer();
                  }, NARRATION_REQUEST_TIMEOUT_MS, controller),
                ]);
                preparedPage.imageDataUrl = await imageBlobDataUrl(picture);
                if (audioData) {
                  if (audioData.byteLength < 100) throw new StoryRecoveryError("A prepared narration clip was incomplete.");
                  preparedNarrations.set(pageNumber, audioData);
                }
              }));
              requireActiveStoryPlanning();
            }
            planResult = importedStory;
            break;
          }
          await waitForStoryPoll(2_500, controller);
        }
      } else if (currentPendingJob.jobToken) {
        planResult = {
          status: "in_progress",
          jobToken: currentPendingJob.jobToken,
          retryAfterMs: 0,
        };
      } else {
        const startedStory = await (async () => {
          try {
            return await fetchStoryPlanWithTimeout("/api/generate-story", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(storyBody),
            }, STORY_PLAN_REQUEST_TIMEOUT_MS, controller);
          } finally {
            void refreshStoryAllowance();
          }
        })();
        if (controller.signal.aborted || storyPlanController.current !== controller) {
          throw new StoryCancelledError("Story creation cancelled.");
        }
        // Remembered only once the start is accepted, so a failed attempt does
        // not use up an ending the next story could have had.
        if (startedStory.response.ok && !resumeJob && resolvedVillainEnding !== "none") {
          rememberVillainEnding(resolvedVillainEnding);
        }
        if (startedStory.response.ok && !resumeJob) {
          if (resolvedCompanionTrait) rememberCompanionTrait(resolvedCompanionTrait);
        }
        if (!startedStory.response.ok) {
          const message = getStoryPlanError(startedStory.result) || "The story could not be made. Please try again.";
          if (isRetryableStoryPlanError(startedStory.response, startedStory.result)) {
            throw new StoryConnectionError(message, getRetryAfterMs(startedStory.response));
          }
          throw new Error(message);
        }
        planResult = startedStory.result;
      }

      let reconnects = 0;
      while (isStoryPlanJobResponse(planResult)) {
        // A stream cursor and a page revision are only comparable inside one
        // prose pass. When the server moves to a new pass its cursor restarts,
        // and treating that as a rollback would pin this device to a job pass
        // the server has already replaced — making every later poll redo the
        // same paid work. Only guard against rollback within the same pass.
        const samePass = typeof planResult.passId === "string"
          && typeof currentPendingJob.passId === "string"
          && planResult.passId === currentPendingJob.passId;
        const responseHasCheckpoint = Number.isInteger(planResult.partialRevision)
          && Number.isInteger(planResult.streamCursor);
        const checkpointIsCurrent = !responseHasCheckpoint || !samePass
          || isMonotonicStoryPlanCheckpoint(
            currentPendingJob.partialRevision,
            currentPendingJob.streamCursor,
            planResult.partialRevision,
            planResult.streamCursor,
          );
        if (checkpointIsCurrent) {
          const existingPendingJob = pendingStoryJobRef.current?.requestId === startRequestId
            ? pendingStoryJobRef.current
            : currentPendingJob;
          let updatedPendingJob: PendingStoryJob = {
            ...currentPendingJob,
            jobToken: planResult.jobToken,
            ...(typeof planResult.passId === "string" ? { passId: planResult.passId } : {}),
            // Carrying the previous pass's cursor into a new pass would make
            // the next poll read as a rollback and re-enter the relaunch trap.
            // The checkpoint and the partial material it describes have to be
            // dropped together: a record holding one without the other is
            // rejected as incomplete and cannot be saved at all. A pass that
            // still owns those pages re-sends them in this same response and
            // they are restored below.
            ...(samePass ? {} : {
              streamCursor: undefined,
              partialRevision: undefined,
              partialStoryId: undefined,
              partialStory: undefined,
              provisionalArtToken: undefined,
              partialArtExpiresAt: undefined,
              partialPageOneAnchorToken: undefined,
            }),
            ...(responseHasCheckpoint ? {
              streamCursor: planResult.streamCursor,
              partialRevision: planResult.partialRevision,
            } : {}),
            updatedAt: Date.now(),
          };
          if (hasValidPartialStoryCheckpoint(planResult)) {
            const existingPages = existingPendingJob.partialStory?.pages ?? [];
            const livePages = activeStoryIdRef.current === existingPendingJob.partialStoryId
              && storyStillWritingRef.current
              ? activeStoryRef.current
              : [];
            const partialPages: StoryPage[] = planResult.partialStory.pages.map((storyPage, index) => {
              const existingPage = existingPages[index];
              const livePage = livePages[index];
              const sameLockedPage = existingPage?.title === storyPage.title
                && existingPage?.text === storyPage.text;
              const sameLiveLockedPage = livePage?.title === storyPage.title
                && livePage?.text === storyPage.text;
              const preservedImage = sameLiveLockedPage && livePage?.image
                ? livePage.image
                : sameLockedPage ? existingPage?.image : undefined;
              return {
                scene: storyPage.scene,
                mood: storyPage.mood,
                beat: storyPage.beat,
                narrationDirection: storyPage.narrationDirection,
                title: storyPage.title,
                text: storyPage.text,
                alt: storyPage.imageAlt,
                illustrationPrompt: storyPage.illustrationPrompt,
                ...(preservedImage ? {
                  image: preservedImage,
                  illustrationStatus: "ready" as IllustrationStatus,
                } : sameLiveLockedPage && livePage?.illustrationStatus === "loading" ? {
                  illustrationStatus: "loading" as IllustrationStatus,
                } : {
                  illustrationStatus: "idle" as IllustrationStatus,
                }),
              };
            });
            updatedPendingJob = {
              ...updatedPendingJob,
              partialStoryId: existingPendingJob.partialStoryId ?? createStoryId(),
              partialStory: {
                ...storyDesignMetadata(planResult.partialStory),
                title: planResult.partialStory.title,
                creationName: planResult.partialStory.creationName,
                creationType: planResult.partialStory.creationType,
                physicalFeatures: planResult.partialStory.physicalFeatures,
                drawingSummary: planResult.partialStory.drawingSummary,
                visualBible: planResult.partialStory.visualBible,
                moral: planResult.partialStory.moral,
                worldId: planResult.partialStory.worldId,
                worldName: planResult.partialStory.worldName,
                supportingCharacterId: planResult.partialStory.supportingCharacterId,
                ledgerSummary: planResult.partialStory.ledgerSummary,
                callbackSourceId: planResult.partialStory.callbackSourceId,
                callbackUsed: planResult.partialStory.callbackUsed,
                safeEndingHook: planResult.partialStory.safeEndingHook,
                intensity: planResult.partialStory.intensity ?? resolvedIntensity,
                pages: partialPages,
              },
              provisionalArtToken: planResult.provisionalArtToken,
              partialArtExpiresAt: getArtPassExpiry(planResult.provisionalArtToken),
              ...((partialPages[0]?.image
                && (pageOneAnchorTokenRef.current
                  || existingPendingJob.partialPageOneAnchorToken)) ? {
                partialPageOneAnchorToken: pageOneAnchorTokenRef.current
                  || existingPendingJob.partialPageOneAnchorToken,
              } : {}),
            };
          }
          try {
            await savePendingStoryJob(updatedPendingJob);
          } catch (error) {
            if (!storyPlanningIsActive()) throw new StoryCancelledError("Story creation cancelled.");
            // An inconsistent record is a defect on our side, not a device out
            // of room. The story is already paid for and still being written,
            // so keep reading it rather than ending bedtime over a lost
            // sleep-recovery copy. Only real storage trouble is worth stopping
            // for, because that is something a parent can act on.
            if (error instanceof StoryRecordInvalidError) {
              console.error("StoryGen could not save a consistent recovery pass", error.message);
              setStorageNotice("StoryGen is still writing this story, but it could not save a sleep-recovery copy. Keep the app open if you can.");
            } else {
              throw new StoryRecoveryError("StoryGen is still writing, but this device could not save its recovery pass. Free a little browser storage, then continue the story.");
            }
          }
          requireActiveStoryPlanning();
          currentPendingJob = updatedPendingJob;
          pendingStoryJobRef.current = updatedPendingJob;
          setPendingStoryJob(updatedPendingJob);
          storyPlanJobToken.current = updatedPendingJob.jobToken ?? "";
          if (updatedPendingJob.partialStory) openPendingPartialStory(updatedPendingJob);
        } else {
          // A delayed response must never roll the device back to an older
          // prose cursor, page revision, token, or already-painted page.
          storyPlanJobToken.current = currentPendingJob.jobToken ?? planResult.jobToken;
        }
        setStoryPlanStatus(reconnects > 0
          ? "Reconnecting to the story engine"
          : currentPendingJob.partialRevision
            ? `Writing the remaining chapters · ${currentPendingJob.partialRevision} ready to read`
            : "Writing and checking nine bedtime chapters");
        if (Date.now() - pollingStartedAt >= STORY_PLAN_TIMEOUT_MS) {
          throw new StoryRequestTimeoutError("This request is saved on this device. Open StoryGen again to continue checking it.");
        }

        const requestedDelay = Number(planResult.retryAfterMs);
        const pollDelay = Number.isFinite(requestedDelay)
          ? Math.min(5_000, Math.max(750, requestedDelay))
          : STORY_PLAN_POLL_INTERVAL_MS;
        await waitForStoryPoll(pollDelay, controller);

        try {
          const storyUpdate = await fetchStoryPlanWithTimeout("/api/generate-story-status", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              jobToken: storyPlanJobToken.current,
              ...(isStoryPlanJobResponse(planResult) && planResult.needsDrawingReference === true
                ? { drawingDataUrl: currentPendingJob.artDrawingDataUrl }
                : {}),
            }),
          }, STORY_PLAN_STATUS_REQUEST_TIMEOUT_MS, controller);
          const nextPlanResult = storyUpdate.result;
          if (controller.signal.aborted || storyPlanController.current !== controller) {
            throw new StoryCancelledError("Story creation cancelled.");
          }
          const classifiedUpdate = classifyStoryPlanUpdate(planResult, storyUpdate.response.status, nextPlanResult);
          if (classifiedUpdate.kind !== "accepted") {
            const statusError = getStoryPlanError(nextPlanResult) || "The story could not be finished. Please try again.";
            if (classifiedUpdate.kind === "retry") {
              planResult = classifiedUpdate.result;
              throw new StoryConnectionError(statusError, getRetryAfterMs(storyUpdate.response));
            }
            throw new Error(statusError);
          }
          planResult = classifiedUpdate.result;
          reconnects = 0;
        } catch (error) {
          if (error instanceof StoryCancelledError) throw error;
          if (!(error instanceof StoryConnectionError || error instanceof StoryRequestTimeoutError)) throw error;
          reconnects += 1;
          if (Date.now() - pollingStartedAt >= STORY_PLAN_TIMEOUT_MS) throw error;
          setStoryPlanStatus("Reconnecting to the story engine");
          const retryDelay = error instanceof StoryConnectionError && error.retryAfterMs
            ? error.retryAfterMs
            : Math.min(10_000, reconnects * 1_500);
          await waitForStoryPoll(retryDelay, controller);
        }
      }

      if (!isGeneratedStoryResponse(planResult)) {
        throw new Error(getStoryPlanError(planResult) || "The story came back incomplete. Please try again.");
      }
      const result = planResult;
      if ((result.storyMode ?? "creation") !== resolvedStoryMode) {
        throw new StoryRecoveryError("The finished story did not match tonight’s adventure choice. Your request is still saved.");
      }
      const completedIntensity = result.intensity ?? resolvedIntensity;
      if (completedIntensity !== resolvedIntensity) {
        throw new Error("The finished story did not match tonight’s intensity setting. Please try again.");
      }
      const completedReadingLevel = readingLevelForIntensity(completedIntensity);
      const latestPendingJob = pendingStoryJobRef.current?.requestId === startRequestId
        ? pendingStoryJobRef.current
        : currentPendingJob;
      const earlyPages = latestPendingJob.partialStory?.pages ?? [];
      const nextPages: StoryPage[] = result.pages.map((storyPage) => ({
        scene: storyPage.scene,
        mood: storyPage.mood,
        beat: storyPage.beat,
        narrationDirection: storyPage.narrationDirection,
        ...(storyPage.narrationUnavailable === true ? { narrationUnavailable: true } : {}),
        ...(storyPage.imageDataUrl ? { image: storyPage.imageDataUrl, illustrationStatus: "ready" as IllustrationStatus } : earlyPages.find((earlyPage) => (
          earlyPage.title === storyPage.title && earlyPage.text === storyPage.text
        ))?.image ? {
          image: earlyPages.find((earlyPage) => (
            earlyPage.title === storyPage.title && earlyPage.text === storyPage.text
          ))?.image,
          illustrationStatus: "ready" as IllustrationStatus,
        } : {
          illustrationStatus: "idle" as IllustrationStatus,
        }),
        title: storyPage.title,
        text: storyPage.text,
        alt: storyPage.imageAlt,
        illustrationPrompt: storyPage.illustrationPrompt,
      }));
      const liveEarlyPages = activeStoryIdRef.current === latestPendingJob.partialStoryId
        ? activeStoryRef.current
        : [];
      for (let index = 0; index < Math.min(nextPages.length, liveEarlyPages.length); index += 1) {
        const earlyPage = liveEarlyPages[index];
        if (earlyPage?.title !== nextPages[index].title || earlyPage.text !== nextPages[index].text) continue;
        if (earlyPage.image) {
          nextPages[index] = {
            ...nextPages[index],
            image: earlyPage.image,
            illustrationStatus: "ready",
            illustrationError: undefined,
          };
        } else if (earlyPage.illustrationStatus === "loading") {
          nextPages[index] = {
            ...nextPages[index],
            illustrationStatus: "loading",
            illustrationError: undefined,
          };
        }
      }
      const nextStoryId = currentPendingJob.localPreparation?.storyId ?? latestPendingJob.partialStoryId ?? createStoryId();
      const nextExpiry = getArtPassExpiry(result.artToken);
      const nextAnchorToken = result.pageOneAnchorToken || latestPendingJob.partialPageOneAnchorToken
        || pageOneAnchorTokenRef.current;
      artTokenRef.current = result.artToken;
      narrationTokenRef.current = result.narrationToken ?? "";
      artExpiresAtRef.current = nextExpiry;
      let nextVehicleStateDataUrl = result.vehicleStateDataUrl ?? "";
      let nextVehicleStateToken = result.vehicleStateToken ?? "";
      storyDesignRef.current = storyDesignMetadata(result);
      setDrawingUrl(currentPendingJob.planningDrawingDataUrl);
      setArtDrawingUrl(currentPendingJob.artDrawingDataUrl);
      setDrawingHint(currentPendingJob.drawingHint);
      if (needsVehicleStateSheet(result.creationType, result) && !currentPendingJob.localPreparation) {
        if (vehicleStateArtTokenRef.current !== result.artToken) {
          vehicleStateDataUrlRef.current = "";
          vehicleStateTokenRef.current = "";
          vehicleStateArtTokenRef.current = "";
        }
        setStoryPlanStatus("Painting four consistent vehicle states");
        try {
          const vehicleStates = await ensureVehicleStateSheet(
            result.artToken,
            currentPendingJob.artDrawingDataUrl,
            completedIntensity,
          );
          requireActiveStoryPlanning();
          nextVehicleStateDataUrl = vehicleStates.imageDataUrl;
          nextVehicleStateToken = vehicleStates.token;
        } catch {
          requireActiveStoryPlanning();
          setStorageNotice("The story is written, but its vehicle state sheet still needs to be painted before page art can begin.");
        }
      } else {
        vehicleStateDataUrlRef.current = "";
        vehicleStateTokenRef.current = "";
        vehicleStateArtTokenRef.current = "";
        setVehicleStateDataUrl("");
        setVehicleStateToken("");
      }
      storyStillWritingRef.current = false;
      setStoryStillWriting(false);
      const initialRecord: StoredStory = {
        ...storyDesignMetadata(result),
        version: 1,
        id: nextStoryId,
        sourceRequestId: startRequestId,
        title: result.title,
        creationId: currentPendingJob.creationId ?? resolvedCreationId,
        creationName: result.creationName,
        creationType: result.creationType,
        physicalFeatures: result.physicalFeatures,
        drawingSummary: result.drawingSummary,
        moral: result.moral,
        retellTest: result.retellTest,
        coverImage: nextPages[0]?.image,
        drawingHint: currentPendingJob.drawingHint,
        drawingDataUrl: currentPendingJob.artDrawingDataUrl,
        artToken: result.artToken,
        narrationToken: result.narrationToken ?? undefined,
        pageOneAnchorToken: nextAnchorToken,
        scenario: result.worldId,
        worldId: result.worldId,
        worldName: result.worldName,
        badGuy: currentPendingJob.badGuy,
        supportingCharacterId: result.supportingCharacterId,
        ledgerSummary: result.ledgerSummary,
        callbackSourceId: result.callbackSourceId,
        callbackUsed: result.callbackUsed,
        safeEndingHook: result.safeEndingHook || undefined,
        vehicleStateDataUrl: nextVehicleStateDataUrl || undefined,
        vehicleStateToken: nextVehicleStateToken || undefined,
        interests: currentPendingJob.interests,
        readingLevel: completedReadingLevel,
        intensity: completedIntensity,
        pages: nextPages,
        lastPage: 0,
        expiresAt: nextExpiry,
        updatedAt: Date.now(),
      };
      const persistenceRun = storyPersistenceRun.current + 1;
      storyPersistenceRun.current = persistenceRun;
      try {
        // Publish the finished private book only after every prepared clip is
        // saved. Cold-load dedup can then clear its pending capability safely.
        for (const [pageNumber, audioData] of preparedNarrations) {
          const cacheKey = await narrationCacheKey(nextPages[pageNumber - 1], result.narrationGuide);
          await saveStoredPageNarration({ storyId: nextStoryId, pageNumber, audioData, cacheKey });
          narrationCacheKeysRef.current.add(`${nextStoryId}:${pageNumber}:${cacheKey}`);
        }
        await saveStoredStory(initialRecord);
        setCachedPictureStatus({ storyId: initialRecord.id, count: initialRecord.pages.filter((page) => page.image).length });
        if (preparedNarrations.size) setCachedNarrationKeys([...narrationCacheKeysRef.current]);
      } catch {
        if (!storyPlanningIsActive()) throw new StoryCancelledError("Story creation cancelled.");
        throw new StoryRecoveryError("Your story is written, but this device could not save it yet. Free a little browser storage, then reopen StoryGen to recover it.");
      }
      requireActiveStoryPlanning();
      if (storyPersistenceRun.current === persistenceRun) setSavedStory(initialRecord);
      const completedEntry: StoryLedgerEntry = {
        version: 1,
        ...(result.storyMode ? { storyMode: result.storyMode } : {}),
        id: nextStoryId,
        completedAt: initialRecord.updatedAt,
        creationId: currentPendingJob.creationId ?? resolvedCreationId,
        creationName: result.creationName,
        creationType: result.creationType,
        drawingSummary: result.drawingSummary,
        physicalFeatures: result.physicalFeatures,
        worldId: result.worldId,
        worldName: result.worldName,
        ...(normalizeStorySetting(result.storyDesign?.setting) ? { setting: normalizeStorySetting(result.storyDesign?.setting) as StorySetting } : {}),
        ...(result.storyDesign ? { castNames: normalizeStoryCastNames(result.storyDesign.cast.map(({ name }) => name)) ?? [] } : {}),
        villainId: currentPendingJob.badGuy,
        ...(currentPendingJob.badGuy && currentVillainNameById[currentPendingJob.badGuy]
          ? { villainName: currentVillainNameById[currentPendingJob.badGuy] }
          : {}),
        supportingCharacterId: result.supportingCharacterId === "none" ? null : result.supportingCharacterId,
        summary: result.ledgerSummary,
        adventureFingerprint: result.adventureFingerprint,
        companionTrait: resolvedCompanionTrait,
        ...(result.callbackUsed ? { callbackUsed: result.callbackUsed } : {}),
        ...(result.safeEndingHook ? { safeEndingHook: result.safeEndingHook } : {}),
        intensity: completedIntensity,
      };
      try {
        await recordCompletedStory(completedEntry);
        setStoryLedger((current) => [completedEntry, ...current.filter((entry) => entry.id !== completedEntry.id)]);
        if (result.creationType === "VEHICLE") {
          const reusable: ReusableVehicle = {
            version: 1,
            creationId: completedEntry.creationId,
            creationName: result.creationName,
            drawingSummary: result.drawingSummary,
            physicalFeatures: result.physicalFeatures,
            drawingDataUrl: currentPendingJob.artDrawingDataUrl,
            companionTrait: resolvedCompanionTrait,
            updatedAt: completedEntry.completedAt,
          };
          await saveReusableVehicle(reusable);
          setReusableVehicle(reusable);
        }
      } catch {
        setStorageNotice("The book is safe, but the adventure map could not be updated on this device.");
      }
      try {
        await clearPendingStoryJob(startRequestId);
      } catch {
        requireActiveStoryPlanning();
        setStorageNotice("The finished story is safe, but StoryGen could not clear an old recovery marker on this device.");
      }
      requireActiveStoryPlanning();
      pendingStoryJobRef.current = null;
      setPendingStoryJob(null);
      activeStoryRef.current = nextPages;
      setActiveStory(nextPages);
      setTonightIdea("");
      setReturnAdventure(null);
      if (resolvedScenario === ORIGINAL_WORLD_ID) {
        setSurpriseWorld(true);
        setSelectedScenario(DEFAULT_RECIPE.scenario);
        setContinuationMode("fresh");
      }
      activeStoryIdRef.current = nextStoryId;
      setActiveStoryId(nextStoryId);
      narrationPositionRef.current = null;
      setNarrationPaused(false);
      storySourceRequestIdRef.current = startRequestId;
      storyRetellTestRef.current = result.retellTest;
      setStoryTitle(result.title);
      setStoryMoral(result.moral);
      setStoryCoverImage(nextPages[0]?.image);
      setCreationName(result.creationName);
      setStoryCreationType(result.creationType);
      setStoryPhysicalFeatures(result.physicalFeatures);
      setDrawingSummary(result.drawingSummary);
      setArtToken(result.artToken);
      setPageOneAnchorToken(nextAnchorToken);
      pageOneAnchorTokenRef.current = nextAnchorToken;
      setArtExpiresAt(nextExpiry);
      setStoryUsesDrawing(true);
      activeStoryLocationRef.current = "current";
      setActiveStoryLocation("current");
      setStoryScenario(result.worldId);
      setStoryWorldName(result.worldName);
      setStoryBadGuy(currentPendingJob.badGuy);
      setStorySupportingCharacter(result.supportingCharacterId === "none" ? null : result.supportingCharacterId);
      setStoryLedgerSummary(result.ledgerSummary);
      setStoryCallbackSourceId(result.callbackSourceId);
      setStoryCallbackUsed(result.callbackUsed);
      setStorySafeEndingHook(result.safeEndingHook ?? "");
      setActiveCreationId(currentPendingJob.creationId ?? resolvedCreationId);
      setStoryReadingLevel(completedReadingLevel);
      setStoryIntensity(completedIntensity);
      setStoryInterests(currentPendingJob.interests);
      pageRef.current = 0;
      setPage(0);
      setView("book");
    } catch (error) {
      if (storyPlanningRun.current !== planningRun) return;
      if (storyPlanController.current && storyPlanController.current !== controller) return;
      // An accepted private preparation owns the paid work. Any collection or
      // local-storage failure keeps its capability so Continue only polls it.
      const recoverable = Boolean(currentPendingJob.localPreparation)
        || error instanceof StoryConnectionError
        || error instanceof StoryRequestTimeoutError
        || error instanceof StoryRecoveryError;
      const readablePartialJob = pendingStoryJobRef.current?.requestId === startRequestId
        && pendingStoryJobRef.current.partialStory
        ? pendingStoryJobRef.current
        : null;
      if (!(error instanceof StoryCancelledError) && !recoverable && !readablePartialJob) {
        cancelBackgroundStoryJob(storyPlanJobToken.current);
        void clearPendingStoryJob(startRequestId).catch(() => undefined);
        if (pendingStoryJobRef.current?.requestId === startRequestId) {
          pendingStoryJobRef.current = null;
          setPendingStoryJob(null);
        }
      }
      if (!(error instanceof StoryCancelledError)) {
        setGenerationError(pendingStoryJobRef.current?.localPreparation?.canRetryArtwork
          ? "Some pictures could not be finished. Your story and finished pictures are saved. Choose Finish saved story to retry only the missing pictures."
          : pendingStoryJobRef.current?.localPreparation?.canResume
          ? "Your story and finished pictures are saved. Choose Finish saved story to complete the remaining pictures. Missing narration will use the device voice."
          : localPreparationNeedsRestart(pendingStoryJobRef.current)
          ? `${error instanceof Error ? error.message : "The preparation stopped."} Choose Start again to make a new story with these choices.`
          : (recoverable || readablePartialJob) && pendingStoryJobRef.current
          ? `${error instanceof Error ? error.message : "The connection paused."} Your unfinished story is saved here; tap continue when the phone is awake and online.`
          : error instanceof Error ? error.message : "The story could not be made. Please try again.");
      }
      if (readablePartialJob) openPendingPartialStory(readablePartialJob);
      else {
        setStudioSection("create");
        setView("studio");
      }
      if (!(error instanceof StoryCancelledError) && !readablePartialJob) {
        window.setTimeout(() => document.getElementById("studio-create")?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
      }
    } finally {
      if (storyPlanController.current === controller) {
        creatingStory.current = false;
        storyPlanController.current = null;
        storyPlanJobToken.current = "";
      }
    }
  };

  const chooseStoryReview = async (action: "approve" | "simplify") => {
    const pending = pendingStoryJobRef.current;
    const preparation = pending?.localPreparation;
    if (!pending || !preparation?.jobId || !Number.isInteger(preparation.reviewRevision) || reviewActionInFlight.current) return;
    reviewActionInFlight.current = true;
    setReviewBusy(true);
    setReviewError("");
    try {
      const response = await fetchWithTimeout("/api/local-preparation", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, jobId: preparation.jobId, capability: preparation.capability, revision: preparation.reviewRevision }),
      }, 30_000);
      const result = await response.json() as LocalPreparationResponse;
      if (!response.ok) throw new Error(result.error || "Your choice could not be confirmed. Check the latest draft before trying again.");
      if (result.jobId !== preparation.jobId || result.capability !== preparation.capability) throw new Error("The saved draft did not match this review.");
      if (pendingStoryJobRef.current?.requestId !== pending.requestId) return;
      const updated: PendingStoryJob = { ...pending, updatedAt: Date.now(), localPreparation: { ...preparation, status: result.status,
        ...(result.review ? { reviewRevision: result.review.revision, canSimplify: result.review.canSimplify } : {}) } };
      await savePendingStoryJob(updated);
      pendingStoryJobRef.current = updated;
      setPendingStoryJob(updated);
      reviewActionInFlight.current = false;
      void createStory(updated);
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : "Your choice could not be confirmed. Check the latest draft.");
    } finally { reviewActionInFlight.current = false; setReviewBusy(false); }
  };

  const rateStory = async (choice: StoryFeedback) => {
    const storyId = activeStoryIdRef.current;
    if (!storyId || feedbackSaving.current) return;
    feedbackSaving.current = true;
    feedbackLoadRun.current += 1;
    setFeedbackBusy(true);
    const next = storyFeedback === choice ? null : choice;
    try {
      await updateStoryFeedback(storyId, next);
      let ledger = await loadStoryLedger();
      if (next && !ledger.some((entry) => entry.id === storyId)) {
        const current = await loadStoredStory();
        const book = current?.id === storyId ? current : await loadArchivedStory(storyId);
        const recovered = book ? feedbackHistoryFromStory(book) : null;
        if (recovered) { await recordCompletedStory(recovered); ledger = await loadStoryLedger(); }
      }
      if (activeStoryIdRef.current === storyId) {
        setStoryFeedback(next);
        setFeedbackStatus(next ? ledger.some((entry) => entry.id === storyId)
          ? "Saved for future stories. Tap again to clear."
          : "Saved on this book. This older book has too little story history to guide new stories."
          : "Feedback cleared.");
      }
      setStoryLedger(ledger);
      if (macBooks.some((book) => book.id === storyId)) {
        try { upsertMacBook(await syncMacBookPreferences(storyId)); }
        catch { setBackupStatus((statuses) => ({ ...statuses, [storyId]: "Feedback saved on this phone. Refresh the backup when the home server is reachable." })); }
      }
    } catch {
      if (activeStoryIdRef.current === storyId) setFeedbackStatus("Feedback could not be saved on this device. Please try again.");
    } finally { feedbackSaving.current = false; setFeedbackBusy(false); }
  };

  const cancelStoryPlanning = () => {
    const jobToken = storyPlanJobToken.current;
    const pending = pendingStoryJobRef.current;
    storyPlanningRun.current += 1;
    if (storyPlanController.current) cancelRequest(storyPlanController.current);
    storyPlanController.current = null;
    storyPlanJobToken.current = "";
    creatingStory.current = false;
    setGenerationError("");
    setView("studio");
    if (jobToken) {
      cancelBackgroundStoryJob(jobToken);
      if (pending?.requestId) void clearPendingStoryJob(pending.requestId).catch(() => undefined);
      pendingStoryJobRef.current = null;
      setPendingStoryJob(null);
    } else if (pending) {
      setPendingStoryJob(pending);
    }
  };

  const requestStoryCreation = () => {
    if (pendingStoryJobRef.current) {
      const preparation = pendingStoryJobRef.current.localPreparation;
      if (preparation?.jobId && ["failed", "needs-attention"].includes(preparation.status ?? "")
        && (!preparation.expiresAt || preparation.expiresAt > Date.now())) {
        // Refresh stopped jobs before offering a restart, even when an older
        // phone copy cached canResume:false. Artwork always needs confirmation.
        void createStory(pendingStoryJobRef.current, false, { showRecovery: true, resumeMedia: true });
        return;
      }
      if (localPreparationNeedsRestart(pendingStoryJobRef.current)) {
        setConfirmAction({ kind: "restart-pending", title: pendingStoryJobRef.current.partialStory?.title ?? "Tonight’s story" });
        return;
      }
      if (
        pendingStoryJobRef.current.jobToken
        && getPendingStoryResumeDisposition(pendingStoryJobRef.current, true) === "manual"
      ) {
        const stalePending = pendingStoryJobRef.current;
        void clearPendingStoryJob(stalePending.requestId)
          .catch(() => undefined)
          .then(() => {
            if (pendingStoryJobRef.current?.requestId !== stalePending.requestId) return;
            pendingStoryJobRef.current = null;
            setPendingStoryJob(null);
            cancelBackgroundStoryJob(stalePending.jobToken);
            void createStory();
          });
        return;
      }
      void createStory(pendingStoryJobRef.current, false, { resumeMedia: true });
      return;
    }
    if (savedStory) {
      setConfirmAction({ kind: "replace-draft", title: savedStory.title });
      return;
    }
    void createStory();
  };

  resumePendingStoryRef.current = (job) => { void createStory(job); };

  const paintPage = useCallback(async (index: number, retry = false) => {
    const storyPage = activeStoryRef.current[index];
    const pageOneAnchorDataUrl = activeStoryRef.current[0]?.image;
    const anchorToken = pageOneAnchorTokenRef.current;
    if (!storyUsesDrawing || (!artDrawingUrl && storyDesignRef.current.storyMode !== "sam-adventure") || !artToken || artExpiresAt <= Date.now() || !storyPage?.illustrationPrompt || storyPage.image || storyPage.illustrationStatus === "loading" || (!retry && storyPage.illustrationStatus === "error") || artRequests.current.has(index)) return;
    // A provisional vehicle pass would create and pay for a sheet tied to a
    // short-lived token, then create it again for the final pass. Wait until the
    // nine-page story is locked so each vehicle gets exactly one state sheet.
    if (storyCreationType === "VEHICLE" && storyStillWritingRef.current) return;
    if (index > 0 && (!pageOneAnchorDataUrl || !anchorToken)) return;
    if (artRequests.current.size >= PAGE_ART_CONCURRENCY) {
      if (retry) setActiveStory((pages) => pages.map((item, itemIndex) => itemIndex === index ? { ...item, illustrationStatus: "idle", illustrationError: undefined } : item));
      return;
    }

    const requestRun = storyRun.current;
    const controller = new AbortController();
    artRequests.current.add(index);
    artControllers.current.set(index, controller);
    setActiveStory((pages) => pages.map((item, itemIndex) => itemIndex === index
      ? { ...item, illustrationStatus: "loading", illustrationError: undefined }
      : item));

    try {
      const activeVehicleStates = needsVehicleStateSheet(storyCreationType, storyDesignRef.current)
        ? await ensureVehicleStateSheet(artToken, artDrawingUrl ?? "", storyIntensity)
        : null;
      const response = await fetchWithTimeout("/api/generate-page-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          artToken,
          pageNumber: index + 1,
          intensity: storyIntensity,
          ...(storyDesignRef.current.storyMode === "sam-adventure" ? {} : { drawingDataUrl: artDrawingUrl }),
          ...(activeVehicleStates ? {
            vehicleStateDataUrl: activeVehicleStates.imageDataUrl,
            vehicleStateToken: activeVehicleStates.token,
          } : {}),
          ...(index > 0 ? { pageOneAnchorDataUrl, pageOneAnchorToken: anchorToken } : {}),
        }),
      }, PAGE_ART_TIMEOUT_MS, controller);
      const result = await response.json() as GeneratedPageImageResponse;
      if (!response.ok) {
        const broadLimit = result.limitReason === "page-client" || result.limitReason === "page-global";
        const retryAfterSeconds = Number(result.retryAfterSeconds ?? response.headers.get("Retry-After"));
        if (response.status === 429 && broadLimit && Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
          const retryAt = Date.now() + (retryAfterSeconds * 1000);
          throw new PageArtPermanentError(`StoryGen’s picture allowance is resting. Try again ${formatAllowanceReset(retryAt)}.`);
        }
        const message = result.error || "This page could not be painted. Please try again.";
        // 4xx answers describe this request: a spent allowance, an expired
        // pass, or a rejected plan. Repainting them changes nothing.
        throw response.status >= 400 && response.status < 500
          ? new PageArtPermanentError(message)
          : new Error(message);
      }
      if (!isGeneratedPageImageResponse(result) || result.pageNumber !== index + 1) {
        throw new Error("The page painter returned an unreadable picture. Please paint this page again.");
      }
      if (requestRun !== storyRun.current) return;
      const nextAnchorToken = index === 0 ? result.pageOneAnchorToken : anchorToken;
      if (index === 0) {
        if (!nextAnchorToken) throw new Error("The first page needs one more brushstroke before the book can continue.");
        pageOneAnchorTokenRef.current = nextAnchorToken;
        setPageOneAnchorToken(nextAnchorToken);
        void createCoverThumbnail(result.imageDataUrl)
          .then((coverImage) => {
            if (requestRun === storyRun.current) setStoryCoverImage(coverImage);
          })
          .catch(() => {
            if (requestRun === storyRun.current) setStoryCoverImage(result.imageDataUrl);
          });
      }
      const nextPages: StoryPage[] = activeStoryRef.current.map((item, itemIndex) => itemIndex === index
        ? { ...item, image: result.imageDataUrl, illustrationStatus: "ready", illustrationError: undefined }
        : item);
      activeStoryRef.current = nextPages;
      setActiveStory(nextPages);

      const storyIdAtCompletion = activeStoryIdRef.current;
      const storyLocationAtCompletion = activeStoryLocationRef.current;
      if (storyStillWritingRef.current && storySourceRequestIdRef.current) {
        try {
          const savedPending = await savePendingStoryPageArtwork(
            storySourceRequestIdRef.current,
            index + 1,
            result.imageDataUrl,
            index === 0 ? nextAnchorToken : undefined,
          );
          if (
            savedPending
            && storyStillWritingRef.current
            && savedPending.requestId === storySourceRequestIdRef.current
          ) {
            pendingStoryJobRef.current = savedPending;
            setPendingStoryJob(savedPending);
          }
          if (requestRun === storyRun.current) setStorageNotice("");
        } catch {
          if (requestRun === storyRun.current) {
            setStorageNotice("This early picture is visible, but StoryGen could not save its sleep-recovery copy. Keep the app open if you can.");
          }
        }
        return;
      }
      if (storyIdAtCompletion && storyLocationAtCompletion !== "sample") {
        const record: StoredStory = {
          ...storyDesignRef.current,
          version: 1,
          id: storyIdAtCompletion,
          sourceRequestId: storySourceRequestIdRef.current || undefined,
          title: storyTitle,
          creationId: activeCreationId,
          creationName,
          creationType: storyCreationType,
          physicalFeatures: storyPhysicalFeatures,
          drawingSummary,
          moral: storyMoral,
          coverImage: storyCoverImage || nextPages[0]?.image,
          drawingHint,
          drawingDataUrl: storyDesignRef.current.storyMode === "sam-adventure" ? "" : artDrawingUrl || "",
          artToken: artTokenRef.current,
          narrationToken: narrationTokenRef.current || undefined,
          pageOneAnchorToken: nextAnchorToken || "",
          scenario: storyScenario,
          worldId: storyScenario,
          worldName: storyWorldName,
          badGuy: storyBadGuy,
          supportingCharacterId: storySupportingCharacter ?? "none",
          ledgerSummary: storyLedgerSummary,
          callbackSourceId: storyCallbackSourceId,
          callbackUsed: storyCallbackUsed,
          safeEndingHook: storySafeEndingHook || undefined,
          vehicleStateDataUrl: vehicleStateDataUrlRef.current || undefined,
          vehicleStateToken: vehicleStateTokenRef.current || undefined,
          interests: storyInterests,
          readingLevel: storyReadingLevel,
          intensity: storyIntensity,
          pages: nextPages,
          lastPage: pageRef.current,
          expiresAt: artExpiresAtRef.current,
          updatedAt: Date.now(),
        };
        try {
          if (storyLocationAtCompletion === "current") {
            await saveStoredStory(record);
            setCachedPictureStatus({ storyId: record.id, count: record.pages.filter((page) => page.image).length });
            if (
              requestRun === storyRun.current
              && activeStoryLocationRef.current === "current"
              && activeStoryIdRef.current === record.id
            ) setSavedStory(record);
          } else {
            const summary = await saveArchivedStory(record);
            setCachedPictureStatus({ storyId: record.id, count: record.pages.filter((page) => page.image).length });
            if (requestRun === storyRun.current) upsertArchivedSummary(summary);
          }
          if (requestRun === storyRun.current) setStorageNotice("");
        } catch {
          if (requestRun === storyRun.current) setStorageNotice("This picture is visible, but StoryGen could not save it on the device. Check available browser storage.");
        }
      }
    } catch (error) {
      if (requestRun !== storyRun.current) return;
      if (error instanceof StoryCancelledError) return;
      // One silent repaint for transient provider trouble. The page stays in
      // its loading state meanwhile, so a parent sees a slow page rather than a
      // broken one, and the scheduler picks it back up when a slot frees.
      if (!(error instanceof PageArtPermanentError) && !artAutoRetried.current.has(index)) {
        artAutoRetried.current.add(index);
        window.setTimeout(() => {
          if (requestRun !== storyRun.current) return;
          setActiveStory((pages) => pages.map((item, itemIndex) => itemIndex === index && !item.image
            ? { ...item, illustrationStatus: "idle", illustrationError: undefined }
            : item));
        }, PAGE_ART_AUTO_RETRY_DELAY_MS);
        return;
      }
      setActiveStory((pages) => pages.map((item, itemIndex) => itemIndex === index
        ? { ...item, illustrationStatus: "error", illustrationError: error instanceof Error ? error.message : "This page could not be painted." }
        : item));
    } finally {
      if (artControllers.current.get(index) === controller) {
        artControllers.current.delete(index);
        artRequests.current.delete(index);
      }
    }
  }, [activeCreationId, artDrawingUrl, artExpiresAt, artToken, creationName, drawingHint, drawingSummary, ensureVehicleStateSheet, storyBadGuy, storyCallbackSourceId, storyCallbackUsed, storyCoverImage, storyCreationType, storyIntensity, storyInterests, storyLedgerSummary, storyMoral, storyPhysicalFeatures, storyReadingLevel, storySafeEndingHook, storyScenario, storySupportingCharacter, storyTitle, storyUsesDrawing, storyWorldName]);

  // Every manual page change abandons the previous page's audio bookmark.
  // Automatic read-aloud progression keeps its separate playback controller.
  const selectReaderPage = useCallback((index: number) => {
    const nextPage = Math.max(0, Math.min(activeStoryRef.current.length - 1, index));
    if (nextPage === pageRef.current) return;
    stopReading();
    narrationPositionRef.current = null;
    setNarrationPaused(false);
    void clearNarrationPosition(activeStoryIdRef.current).catch(() => undefined);
    pageRef.current = nextPage;
    setPage(nextPage);
  }, [stopReading]);

  const turnPage = useCallback((direction: number) => {
    selectReaderPage(pageRef.current + direction);
  }, [selectReaderPage]);

  const goToPage = (index: number) => {
    selectReaderPage(index);
  };

  const loadOrCreatePageNarration = useCallback(async (
    storyId: string,
    pageNumber: number,
    storyArtToken: string,
  ) => {
    if (!storyId || pageNumber < 1 || pageNumber > 9 || activeStoryIdRef.current !== storyId) return null;
    const storyPage = activeStoryRef.current[pageNumber - 1];
    if (!storyPage) return null;
    const design = storyDesignRef.current;
    const cacheKey = await narrationCacheKey(storyPage, design.narrationGuide);
    const key = `${storyId}:${pageNumber}:${cacheKey}`;
    const markCached = () => {
      const pagePrefix = `${storyId}:${pageNumber}:`;
      for (const existing of narrationCacheKeysRef.current) {
        if (existing.startsWith(pagePrefix)) narrationCacheKeysRef.current.delete(existing);
      }
      narrationCacheKeysRef.current.add(key);
      setCachedNarrationKeys([...narrationCacheKeysRef.current]);
    };
    const stored = await loadStoredPageNarration(storyId, pageNumber, cacheKey, design.scenePlanVersion !== 1);
    if (stored) {
      markCached();
      return stored.audioData.slice(0);
    }
    const pagePrefix = `${storyId}:${pageNumber}:`;
    let removed = false;
    for (const existing of narrationCacheKeysRef.current) {
      if (existing.startsWith(pagePrefix)) { narrationCacheKeysRef.current.delete(existing); removed = true; }
    }
    if (removed) setCachedNarrationKeys([...narrationCacheKeysRef.current]);
    if (storyPage.narrationUnavailable || !storyArtToken || activeStoryIdRef.current !== storyId) return null;
    const inFlight = narrationRequests.current.get(key);
    if (inFlight) return inFlight.promise;

    const controller = new AbortController();
    const promise = (async () => {
      const timeout = window.setTimeout(() => controller.abort(), NARRATION_REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch("/api/generate-page-narration", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ artToken: storyArtToken, pageNumber }),
          signal: controller.signal,
        });
        if (!response.ok || !/^audio\/mpeg\b/iu.test(response.headers.get("content-type") ?? "")) return null;
        const audioData = await response.arrayBuffer();
        if (audioData.byteLength < 100) return null;
        try {
          await saveStoredPageNarration({ storyId, pageNumber, audioData, cacheKey });
          markCached();
        } catch {
          // Playback can use this clip, but readiness requires a durable cache.
        }
        return audioData;
      } catch {
        return null;
      } finally {
        window.clearTimeout(timeout);
        if (narrationRequests.current.get(key)?.controller === controller) narrationRequests.current.delete(key);
      }
    })();
    narrationRequests.current.set(key, { controller, promise });
    return promise;
  }, []);

  const readAloud = () => {
    if (isSpeaking) {
      pauseReading();
      return;
    }
    try {
      if (!window.sessionStorage.getItem("storygen2-voice-disclosure-shown")) {
        window.sessionStorage.setItem("storygen2-voice-disclosure-shown", "1");
        setVoiceDisclosureVisible(true);
        window.setTimeout(() => setVoiceDisclosureVisible(false), 8_000);
      }
    } catch {
      // Without session storage the disclosure simply shows on each first tap.
      setVoiceDisclosureVisible(true);
      window.setTimeout(() => setVoiceDisclosureVisible(false), 8_000);
    }
    const run = speechRun.current + 1;
    speechRun.current = run;
    setIsSpeaking(true);
    setNarrationPaused(false);
    const storyId = activeStoryIdRef.current;
    if (!narrationAudioEl.current && typeof Audio === "function") {
      const element = new Audio();
      element.preload = "auto";
      (element as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
      narrationAudioEl.current = element;
    }
    const audioEl = narrationAudioEl.current;
    if (audioEl) {
      // Playing a 10ms silent clip inside the tap blesses this element for
      // programmatic playback later, when the first real clip has loaded.
      try {
        audioEl.src = SILENT_UNLOCK_WAV;
        void audioEl.play().catch(() => undefined);
      } catch {
        // The browser voice remains available when the element cannot start.
      }
    }

    const prefetchFollowingPages = (index: number) => {
      for (const nextIndex of [index + 1, index + 2]) {
        if (nextIndex >= activeStoryRef.current.length) continue;
        void loadOrCreatePageNarration(storyId, nextIndex + 1, narrationTokenRef.current || artTokenRef.current);
      }
    };

    const playGeneratedNarration = async (audioData: ArrayBuffer, index: number) => {
      if (!audioEl || speechRun.current !== run) return false;
      const cacheKey = await narrationCacheKey(activeStoryRef.current[index], storyDesignRef.current.narrationGuide);
      if (speechRun.current !== run) return false;
      const savedPosition = narrationPositionRef.current;
      const resumeSeconds = savedPosition?.storyId === storyId && savedPosition.pageNumber === index + 1
        && savedPosition.cacheKey === cacheKey ? savedPosition.seconds : 0;
      narrationPositionRef.current = { storyId, pageNumber: index + 1, seconds: resumeSeconds, cacheKey, updatedAt: Date.now() };
      const clipUrl = URL.createObjectURL(new Blob([audioData], { type: "audio/mpeg" }));
      if (narrationObjectUrl.current) URL.revokeObjectURL(narrationObjectUrl.current);
      narrationObjectUrl.current = clipUrl;
      try {
        const played = await new Promise<boolean>((resolve) => {
          let settled = false;
          let started = false;
          let lastBookmarkAt = 0;
          const settle = (completed: boolean) => {
            if (settled) return;
            settled = true;
            if (narrationPlaybackFinish.current === settle) narrationPlaybackFinish.current = null;
            audioEl.onended = null;
            audioEl.onerror = null;
            audioEl.onpause = null;
            audioEl.ontimeupdate = null;
            audioEl.onloadedmetadata = null;
            resolve(completed);
          };
          narrationPlaybackFinish.current = settle;
          audioEl.onended = () => {
            narrationPositionRef.current = null;
            void clearNarrationPosition(storyId).catch(() => undefined);
            settle(true);
          };
          audioEl.onloadedmetadata = () => {
            if (resumeSeconds > 0 && Number.isFinite(audioEl.duration)) {
              audioEl.currentTime = Math.min(resumeSeconds, Math.max(0, audioEl.duration - 0.1));
            }
          };
          audioEl.ontimeupdate = () => {
            if (!started || speechRun.current !== run) return;
            const position = { storyId, pageNumber: index + 1, seconds: audioEl.currentTime, cacheKey, updatedAt: Date.now() };
            narrationPositionRef.current = position;
            if (Date.now() - lastBookmarkAt >= 5000) {
              lastBookmarkAt = Date.now();
              void saveNarrationPosition(position).catch(() => undefined);
            }
          };
          audioEl.onpause = () => {
            if (started && !audioEl.ended && speechRun.current === run) pauseReading();
          };
          audioEl.onerror = () => {
            // Do not trap the reader on a corrupt local cache entry.
            void clearStoredPageNarration(storyId, index + 1).catch(() => undefined);
            const prefix = `${storyId}:${index + 1}:`;
            for (const key of narrationCacheKeysRef.current) if (key.startsWith(prefix)) narrationCacheKeysRef.current.delete(key);
            setCachedNarrationKeys([...narrationCacheKeysRef.current]);
            settle(false);
          };
          audioEl.src = clipUrl;
          audioEl.play().then(() => {
            if (speechRun.current !== run) return settle(false);
            started = true;
            setNarrationStatus("AI-generated narration");
            prefetchFollowingPages(index);
          }).catch(() => settle(false));
        });
        return played;
      } finally {
        if (narrationObjectUrl.current === clipUrl) narrationObjectUrl.current = null;
        URL.revokeObjectURL(clipUrl);
      }
    };

    const playBrowserFallback = async (storyPage: StoryPage, index: number) => {
      const cacheKey = await narrationCacheKey(storyPage, storyDesignRef.current.narrationGuide);
      if (!("speechSynthesis" in window) || speechRun.current !== run) return false;
      return new Promise<boolean>((resolve) => {
        setNarrationStatus((narrationTokenRef.current || artTokenRef.current)
          ? "AI narration unavailable right now — using the browser voice"
          : "This story’s AI voice has expired — using the browser voice");
        const fullText = `${storyPage.title}. ${storyPage.text}`;
        const position = narrationPositionRef.current;
        const offset = position?.storyId === storyId && position.pageNumber === index + 1 && position.cacheKey === cacheKey
          ? Math.min(position.textOffset ?? 0, fullText.length) : 0;
        narrationPositionRef.current = { storyId, pageNumber: index + 1, seconds: 0, textOffset: offset, cacheKey, updatedAt: Date.now() };
        const speech = new SpeechSynthesisUtterance(fullText.slice(offset));
        speech.rate = 0.9;
        speech.pitch = 1.08;
        let settled = false;
        const settle = (completed: boolean) => {
          if (settled) return;
          settled = true;
          if (narrationPlaybackFinish.current === settle) narrationPlaybackFinish.current = null;
          resolve(completed);
        };
        narrationPlaybackFinish.current = settle;
        speech.onboundary = (event) => {
          if (speechRun.current !== run) return;
          narrationPositionRef.current = { storyId, pageNumber: index + 1, seconds: 0, textOffset: offset + event.charIndex, cacheKey, updatedAt: Date.now() };
        };
        speech.onend = () => {
          narrationPositionRef.current = null;
          void clearNarrationPosition(storyId).catch(() => undefined);
          settle(true);
        };
        speech.onerror = () => settle(false);
        try { window.speechSynthesis.speak(speech); } catch { settle(false); }
      });
    };

    const narrateFrom = async (firstIndex: number) => {
      for (let index = firstIndex; index < activeStoryRef.current.length; index += 1) {
        if (speechRun.current !== run) return;
        const storyPage = activeStoryRef.current[index];
        if (!storyPage) break;
        pageRef.current = index;
        setPage(index);
        setNarrationStatus(storyId ? "Preparing AI-generated narration…" : "Preparing browser voice…");

        // A paused browser voice resumes its word boundary even if an AI clip
        // became available meanwhile; switching voices would replay the page.
        const bookmark = narrationPositionRef.current;
        const resumeBrowserVoice = bookmark?.storyId === storyId && bookmark.pageNumber === index + 1
          && (bookmark.textOffset ?? 0) > 0;
        const audioData = audioEl && !resumeBrowserVoice
          ? await loadOrCreatePageNarration(storyId, index + 1, narrationTokenRef.current || artTokenRef.current)
          : null;
        if (speechRun.current !== run) return;
        const playedGenerated = audioData
          ? await playGeneratedNarration(audioData, index)
          : false;
        if (speechRun.current !== run) return;
        if (!playedGenerated) {
          const playedFallback = await playBrowserFallback(storyPage, index);
          if (!playedFallback || speechRun.current !== run) {
            if (speechRun.current === run) pauseReading();
            return;
          }
        }
        if (index + 1 < activeStoryRef.current.length) {
          await new Promise((resolve) => window.setTimeout(resolve, 250));
        }
      }
      if (speechRun.current === run) {
        narrationPositionRef.current = null;
        void clearNarrationPosition(storyId).catch(() => undefined);
        setNarrationPaused(false);
        setIsSpeaking(false);
        setNarrationStatus("");
      }
    };
    void narrateFrom(page);
  };

  const upsertArchivedSummary = (summary: ArchivedStorySummary) => {
    setArchivedStories((stories) => [summary, ...stories.filter((story) => story.id !== summary.id)]
      .sort((left, right) => right.archivedAt - left.archivedAt));
  };

  const openStoredStory = (story: StoredStory, location: Exclude<StoryLocation, "sample">) => {
    cancelArtRequests();
    stopReading();
    storyStillWritingRef.current = false;
    setStoryStillWriting(false);
    storyStartRequest.current = null;
    const artPassActive = Boolean(story.artToken && (story.drawingDataUrl || story.storyMode === "sam-adventure") && story.expiresAt > Date.now());
    const resumedPages = story.pages.map((storyPage) => {
      if (storyPage.image) return { ...storyPage, illustrationStatus: "ready" as IllustrationStatus, illustrationError: undefined };
      if (artPassActive) return storyPage.illustrationStatus === "loading"
        ? { ...storyPage, illustrationStatus: "idle" as IllustrationStatus }
        : storyPage;
      return {
        ...storyPage,
        illustrationStatus: "error" as IllustrationStatus,
        illustrationError: "This picture wasn’t finished before its art pass ended.",
      };
    });
    activeStoryRef.current = resumedPages;
    setActiveStory(resumedPages);
    activeStoryIdRef.current = story.id;
    setActiveStoryId(story.id);
    setCachedPictureStatus({ storyId: story.id, count: story.pages.filter((page) => page.image).length });
    narrationPositionRef.current = null;
    setNarrationPaused(false);
    const bookmarkRun = speechRun.current;
    void loadNarrationPosition(story.id).then(async (position) => {
      if (!position) return;
      const storedPage = story.pages[position.pageNumber - 1];
      if (!storedPage) return;
      const key = await narrationCacheKey(storedPage, story.narrationGuide);
      if (position.cacheKey !== key || activeStoryIdRef.current !== story.id || speechRun.current !== bookmarkRun) return;
      narrationPositionRef.current = position;
      pageRef.current = position.pageNumber - 1;
      setPage(position.pageNumber - 1);
      setNarrationPaused(true);
    });
    storySourceRequestIdRef.current = story.sourceRequestId ?? "";
    activeStoryLocationRef.current = location;
    setActiveStoryLocation(location);
    setStoryTitle(story.title);
    setStoryMoral(story.moral ?? "");
    storyDesignRef.current = storyDesignMetadata(story);
    storyRetellTestRef.current = story.retellTest;
    setStoryCoverImage(story.coverImage);
    const coverRun = storyRun.current;
    if (story.pages[0]?.image) {
      void createCoverThumbnail(story.pages[0].image)
        .then((coverImage) => {
          if (coverRun === storyRun.current) setStoryCoverImage(coverImage);
        })
        .catch(() => undefined);
    }
    setCreationName(story.creationName);
    setStoryCreationType(story.creationType ?? "OTHER");
    setStoryPhysicalFeatures(story.physicalFeatures ?? []);
    setDrawingSummary(story.drawingSummary);
    setDrawingHint(story.drawingHint);
    setDrawingUrl(story.drawingDataUrl || null);
    setArtDrawingUrl(story.drawingDataUrl || null);
    setFileName(location === "archive" ? "Saved on the story shelf" : "Saved on this device");
    artTokenRef.current = artPassActive ? story.artToken : "";
    setArtToken(artTokenRef.current);
    narrationTokenRef.current = story.narrationToken ?? "";
    setPageOneAnchorToken(artPassActive ? story.pageOneAnchorToken : "");
    pageOneAnchorTokenRef.current = artPassActive ? story.pageOneAnchorToken : "";
    artExpiresAtRef.current = story.expiresAt;
    setArtExpiresAt(story.expiresAt);
    const savedWorldId = canonicalStoryWorldId(story.worldId ?? story.scenario);
    setStoryScenario(savedWorldId);
    setStoryWorldName(story.worldName ?? STORY_WORLDS[savedWorldId]?.name ?? "Story world");
    setStoryBadGuy(story.badGuy);
    setStorySupportingCharacter(
      story.supportingCharacterId && story.supportingCharacterId !== "none"
        ? story.supportingCharacterId
        : null,
    );
    setStoryLedgerSummary(story.ledgerSummary ?? "");
    setStoryCallbackSourceId(story.callbackSourceId ?? "");
    setStoryCallbackUsed(story.callbackUsed ?? "");
    setStorySafeEndingHook(story.safeEndingHook ?? "");
    vehicleStateDataUrlRef.current = story.vehicleStateDataUrl ?? "";
    vehicleStateTokenRef.current = story.vehicleStateToken ?? "";
    vehicleStateArtTokenRef.current = story.vehicleStateDataUrl && story.vehicleStateToken ? story.artToken : "";
    setVehicleStateDataUrl(vehicleStateDataUrlRef.current);
    setVehicleStateToken(vehicleStateTokenRef.current);
    setActiveCreationId(story.creationId ?? "");
    const savedReadingLevel: ReadingLevel = story.readingLevel === "age-7-9" ? "age-7-9" : "age-6";
    setStoryReadingLevel(savedReadingLevel);
    setStoryIntensity(story.intensity ?? intensityFromLegacy(savedReadingLevel));
    setStoryInterests(Array.isArray(story.interests) ? story.interests : []);
    setStoryUsesDrawing(true);
    const resumedPage = Math.min(story.lastPage, resumedPages.length - 1);
    pageRef.current = resumedPage;
    setPage(resumedPage);
    setGenerationError("");
    setArchiveStatus(location === "archive" ? "Opened from your story shelf." : "");
    setView("book");
  };

  const continueSavedStory = () => {
    if (savedStory) openStoredStory(savedStory, "current");
  };

  openStoredStoryRef.current = openStoredStory;

  const upsertMacBook = useCallback((book: MacBookSummary) => {
    setMacBooks((books) => [book, ...books.filter((item) => item.id !== book.id)].sort((a, b) => b.backedUpAt - a.backedUpAt));
  }, []);

  const refreshMacBooks = useCallback(async () => {
    if (macLibraryRefreshInFlight.current || bookTransferBusy.current) return;
    macLibraryRefreshInFlight.current = true;
    setMacLibraryBusy(true);
    setMacLibraryStatus("Checking the home server library…");
    try {
      const { books, unavailableCount } = await listMacBooks();
      setMacBooks(books);
      setMacLibraryStatus(unavailableCount ? `${unavailableCount} backup record could not be read. The available books are listed below.` : books.length ? `${books.length} ${books.length === 1 ? "book is" : "books are"} safe on the home server.` : "New books save here automatically when finished. You can also back up older phone books.");
    } catch (error) { setMacLibraryStatus(error instanceof Error ? error.message : "Connect to the home server through Tailscale to open backups."); }
    finally { macLibraryRefreshInFlight.current = false; setMacLibraryBusy(false); }
  }, []);

  const backUpSavedBook = useCallback(async (storyId: string) => {
    if (bookTransferBusy.current) return;
    bookTransferBusy.current = true;
    setBackupBusy(storyId);
    const progress = (message: string) => setBackupStatus((statuses) => ({ ...statuses, [storyId]: message }));
    try {
      progress("Preparing a Mac backup…");
      const book = await backUpBook(storyId, progress);
      upsertMacBook(book);
      autoBackupVersions.current.set(storyId, book.narrationCount);
      progress(`Backed up on the home server · 9 pictures · ${book.narrationCount} narrated pages${book.preferencesPending ? ". Refresh the backup later to sync the latest favorite and feedback." : ""}`);
    } catch (error) { progress(error instanceof Error ? error.message : "Backup paused. Your phone copy is safe; try again."); }
    finally { bookTransferBusy.current = false; setBackupBusy(null); }
  }, [upsertMacBook]);

  const backUpShelf = async () => {
    if (bookTransferBusy.current) return;
    for (const book of archivedStories) if (book.pictureCount === 9) await backUpSavedBook(book.id);
    await refreshMacBooks();
  };

  const toggleFavorite = async (storyId: string) => {
    if (favoriteBusy) return;
    favoriteHydrationRun.current++;
    setFavoriteBusy(storyId);
    try {
      const current = await loadBookPreferences(storyId);
      const next = !current.favorite.value;
      await updateStoryFavorite(storyId, next);
      setFavoriteIds((ids) => { const changed = new Set(ids); if (next) changed.add(storyId); else changed.delete(storyId); return changed; });
      if (macBooks.some((book) => book.id === storyId)) {
        try { upsertMacBook(await syncMacBookPreferences(storyId)); }
        catch { setBackupStatus((statuses) => ({ ...statuses, [storyId]: "Favorite saved on this phone. Refresh the backup when the home server is reachable." })); }
      }
    } catch { setArchiveStatus("That favorite could not be saved. Please try again."); }
    finally { setFavoriteBusy(null); setFavoritesRevision((value) => value + 1); }
  };

  const restoreBook = async (book: MacBookSummary) => {
    if (bookTransferBusy.current) return;
    bookTransferBusy.current = true; setBackupBusy(book.id);
    try {
      if (archivedStories.length >= MAX_ARCHIVED_STORIES && !archivedStories.some((item) => item.id === book.id)) throw new Error("Your phone shelf is full. Remove one phone copy, then restore this book. Its Mac copy is safe.");
      const summary = await restoreMacBook(book.id, setMacLibraryStatus);
      favoriteHydrationRun.current++;
      upsertArchivedSummary(summary);
      const preferences = await loadBookPreferences(book.id);
      setFavoriteIds((ids) => { const changed = new Set(ids); if (preferences.favorite.value) changed.add(book.id); else changed.delete(book.id); return changed; });
      setStoryLedger(await loadStoryLedger());
      setMacLibraryStatus(`“${book.title}” is ready on this phone.`);
      const pending = pendingStoryJobRef.current;
      if (pending?.localPreparation?.storyId === book.id) {
        try {
          await clearPendingStoryJob(pending.requestId);
          if (pendingStoryJobRef.current?.requestId === pending.requestId) {
            pendingStoryJobRef.current = null;
            setPendingStoryJob(null);
          }
        } catch { /* The restored book is safe; a later visit can clear the old preparation. */ }
      }
      await openStoryFromShelf(summary);
    } catch (error) { const message = error instanceof Error ? error.message : "Restore paused. Your existing phone books are unchanged."; setMacLibraryStatus(message); setStorageNotice(message); }
    finally { bookTransferBusy.current = false; setBackupBusy(null); setFavoritesRevision((value) => value + 1); }
  };

  useEffect(() => {
    try { const size = Number(localStorage.getItem("storygen2-reader-text-size")); if ([1.2, 1.4, 1.65].includes(size)) setReaderTextSize(size); } catch { /* Optional preference. */ }
  }, []);

  const returnToShelfAdventure = async (storyId: string) => {
    if (pendingStoryJobRef.current || creatingStory.current) return;
    const selectionRun = ++returnSelectionRun.current;
    const book = await loadArchivedStory(storyId);
    if (pendingStoryJobRef.current || creatingStory.current || selectionRun !== returnSelectionRun.current) return;
    const entry = storyLedger.find((item) => item.id === storyId) ?? (book ? feedbackHistoryFromStory(book) : null);
    if (entry) await startNewBuildInWorld(entry, book ?? undefined);
    else setArchiveStatus("This older book has too little remembered detail to return to it. Choose its world for a fresh adventure.");
  };

  const openStoryFromShelf = async (summary: ArchivedStorySummary) => {
    if (openingStoryId || removingStoryId) return;
    const openRun = shelfOpenRun.current + 1;
    shelfOpenRun.current = openRun;
    setOpeningStoryId(summary.id);
    setArchiveStatus(`Opening “${summary.title}”…`);
    try {
      const story = await loadArchivedStory(summary.id);
      if (shelfOpenRun.current !== openRun) return;
      if (!story) {
        setArchivedStories((stories) => stories.filter((item) => item.id !== summary.id));
        setArchiveStatus("That saved story could not be opened on this device.");
        return;
      }
      openStoredStory(story, "archive");
    } finally {
      if (shelfOpenRun.current === openRun) setOpeningStoryId(null);
    }
  };

  const saveCurrentStoryToShelf = async () => {
    if (storyStillWriting || !storyUsesDrawing || !activeStoryId || activeStoryLocation !== "current" || archiveBusy) return;
    const record: StoredStory = {
      ...storyDesignRef.current,
      version: 1,
      id: activeStoryId,
      sourceRequestId: storySourceRequestIdRef.current || undefined,
      title: storyTitle,
      creationId: activeCreationId,
      creationName,
      creationType: storyCreationType,
      physicalFeatures: storyPhysicalFeatures,
      drawingSummary,
      moral: storyMoral,
      retellTest: storyRetellTestRef.current,
      coverImage: storyCoverImage || activeStory[0]?.image,
      drawingHint,
      drawingDataUrl: artDrawingUrl || "",
      artToken,
      narrationToken: narrationTokenRef.current || undefined,
      pageOneAnchorToken,
      scenario: storyScenario,
      worldId: storyScenario,
      worldName: storyWorldName,
      badGuy: storyBadGuy,
      supportingCharacterId: storySupportingCharacter ?? "none",
      ledgerSummary: storyLedgerSummary,
      callbackSourceId: storyCallbackSourceId,
      callbackUsed: storyCallbackUsed,
      safeEndingHook: storySafeEndingHook || undefined,
      vehicleStateDataUrl: vehicleStateDataUrl || undefined,
      vehicleStateToken: vehicleStateToken || undefined,
      interests: storyInterests,
      readingLevel: storyReadingLevel,
      intensity: storyIntensity,
      pages: activeStory,
      lastPage: page,
      expiresAt: artExpiresAt,
      updatedAt: Date.now(),
    };
    storyPersistenceRun.current += 1;
    const archiveRun = archiveOperationRun.current + 1;
    archiveOperationRun.current = archiveRun;
    setArchiveBusy(true);
    setArchiveStatus("Saving this story to your shelf…");
    activeStoryLocationRef.current = "archive";
    setActiveStoryLocation("archive");
    try {
      const summary = await archiveStoredStory(record);
      setCachedPictureStatus({ storyId: record.id, count: record.pages.filter((page) => page.image).length });
      if (archiveOperationRun.current !== archiveRun) return;
      setSavedStory(null);
      upsertArchivedSummary(summary);
      setArchiveStatus("Saved to your story shelf.");
      if (localPreparationAvailable && summary.pictureCount === 9) void backUpSavedBook(record.id);
      try { void navigator.storage?.persist?.().catch(() => undefined); } catch { /* Saving still works without persistent-storage permission. */ }
    } catch (error) {
      if (archiveOperationRun.current !== archiveRun) return;
      activeStoryLocationRef.current = "current";
      setActiveStoryLocation("current");
      setSavedStory(await loadStoredStory());
      setArchiveStatus(error instanceof Error ? error.message : "This story could not be saved. Remove an older story and try again.");
    } finally {
      if (archiveOperationRun.current === archiveRun) setArchiveBusy(false);
    }
  };

  const deleteStoryFromShelf = async (summary: ArchivedStorySummary) => {
    if (openingStoryId || removingStoryId || archiveBusy) return;
    shelfOpenRun.current += 1;
    setRemovingStoryId(summary.id);
    const previousStories = archivedStories;
    setArchivedStories((stories) => stories.filter((story) => story.id !== summary.id));
    setArchiveStatus(`Removing “${summary.title}”…`);
    if (activeStoryLocation === "archive" && activeStoryId === summary.id) {
      storyPersistenceRun.current += 1;
      cancelArtRequests();
      stopReading();
      activeStoryLocationRef.current = "sample";
      setActiveStoryLocation("sample");
      activeStoryIdRef.current = "";
      setActiveStoryId("");
      storySourceRequestIdRef.current = "";
      setStoryUsesDrawing(false);
    }
    try {
      const removed = await removeArchivedStory(summary.id);
      if (removed) setArchiveStatus(`Removed “${summary.title}” from your story shelf.`);
      else {
        setArchivedStories(previousStories);
        setArchiveStatus("That story could not be removed. Please try again.");
      }
    } finally {
      setRemovingStoryId(null);
    }
  };

  const discardSavedStory = async () => {
    if (!savedStory) return;
    const storyId = savedStory.id;
    const persistenceRun = storyPersistenceRun.current + 1;
    storyPersistenceRun.current = persistenceRun;
    if (savedStory.id === activeStoryId && activeStoryLocation === "current") {
      cancelArtRequests();
      setStoryUsesDrawing(false);
      activeStoryLocationRef.current = "sample";
      setActiveStoryLocation("sample");
      activeStoryIdRef.current = "";
      setActiveStoryId("");
      storySourceRequestIdRef.current = "";
      artTokenRef.current = "";
      setArtToken("");
      setPageOneAnchorToken("");
      pageOneAnchorTokenRef.current = "";
    }
    setSavedStory(null);
    await clearStoredStory(storyId);
    const remainingStory = await loadStoredStory();
    if (storyPersistenceRun.current === persistenceRun) setSavedStory(remainingStory);
  };

  const discardPendingStory = async () => {
    const pending = pendingStoryJobRef.current;
    if (!pending) return;
    storyPlanningRun.current += 1;
    if (storyPlanController.current) cancelRequest(storyPlanController.current);
    storyPlanController.current = null;
    storyPlanJobToken.current = "";
    creatingStory.current = false;
    cancelArtRequests();
    stopReading();
    if (pending.jobToken) cancelBackgroundStoryJob(pending.jobToken);
    cancelLocalPreparation(pending.localPreparation, pending.requestId);
    await clearPendingStoryJob(pending.requestId);
    if (pendingStoryJobRef.current?.requestId !== pending.requestId) return;
    pendingStoryJobRef.current = null;
    setPendingStoryJob(null);
    storyStillWritingRef.current = false;
    setStoryStillWriting(false);
    setStoryUsesDrawing(false);
    artTokenRef.current = "";
    setArtToken("");
    artExpiresAtRef.current = 0;
    setArtExpiresAt(0);
    pageOneAnchorTokenRef.current = "";
    setPageOneAnchorToken("");
    setGenerationError("");
    setStorageNotice("");
  };

  const confirmPendingAction = async () => {
    if (!confirmAction || confirmBusy) return;
    const action = confirmAction;
    setConfirmBusy(true);
    try {
      if (action.kind === "retry-artwork") {
        const pending = pendingStoryJobRef.current;
        setConfirmAction(null);
        if (pending?.requestId !== action.requestId || pending.localPreparation?.jobId !== action.jobId) return;
        await createStory(pending, false, { retryRevision: action.retryRevision });
      } else if (action.kind === "restart-pending") {
        const stoppedRequest = pendingStoryJobRef.current;
        if (!stoppedRequest) return;
        await discardPendingStory();
        setConfirmAction(null);
        await createStory(stoppedRequest, true);
      } else if (action.kind === "replace-draft") {
        setConfirmAction(null);
        await createStory();
      } else if (action.kind === "discard-draft") {
        await discardSavedStory();
        setConfirmAction(null);
      } else if (action.kind === "discard-pending") {
        await discardPendingStory();
        setConfirmAction(null);
      } else {
        await deleteStoryFromShelf(action.story);
        setConfirmAction(null);
      }
    } finally {
      setConfirmBusy(false);
    }
  };

  const toggleNightMode = () => {
    setNightMode((current) => {
      const next = !current;
      document.documentElement.classList.toggle("storygen-night", next);
      try { window.localStorage.setItem(NIGHT_MODE_KEY, next ? "night" : "day"); } catch { /* Preference remains active for this visit. */ }
      return next;
    });
  };

  const handleTouchStart = (event: ReactTouchEvent<HTMLElement>) => {
    const touch = event.changedTouches[0];
    touchStart.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event: ReactTouchEvent<HTMLElement>) => {
    if (!touchStart.current) return;
    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - touchStart.current.x;
    const deltaY = touch.clientY - touchStart.current.y;
    touchStart.current = null;
    if (Math.abs(deltaX) < 55 || Math.abs(deltaX) <= Math.abs(deltaY)) return;
    turnPage(deltaX < 0 ? 1 : -1);
  };

  useEffect(() => { activeStoryRef.current = activeStory; }, [activeStory]);
  useEffect(() => { activeStoryIdRef.current = activeStoryId; }, [activeStoryId]);
  useEffect(() => {
    const run = ++feedbackLoadRun.current;
    setStoryFeedback(null);
    setFeedbackStatus("");
    if (!activeStoryId || activeStoryLocation === "sample") return;
    void loadStoryFeedback(activeStoryId).then((choice) => {
      if (feedbackLoadRun.current === run) setStoryFeedback(choice);
    }).catch(() => { if (feedbackLoadRun.current === run) setFeedbackStatus("Saved feedback is unavailable on this device."); });
  }, [activeStoryId, activeStoryLocation]);
  useEffect(() => { activeStoryLocationRef.current = activeStoryLocation; }, [activeStoryLocation]);
  useEffect(() => { pageRef.current = page; }, [page]);
  useEffect(() => { artTokenRef.current = artToken; }, [artToken]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/local-villains", {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    })
      .then(async (response) => response.ok ? response.json() as Promise<unknown> : { villains: [] })
      .then((payload) => {
        if (controller.signal.aborted) return;
        const source = payload && typeof payload === "object" && Array.isArray((payload as { villains?: unknown }).villains)
          ? (payload as { villains: unknown[] }).villains
          : [];
        const safeVillains = source.flatMap((candidate): Villain[] => {
          if (!candidate || typeof candidate !== "object") return [];
          const item = candidate as Record<string, unknown>;
          if (
            typeof item.id !== "string"
            || !CUSTOM_VILLAIN_ID_PATTERN.test(item.id)
            || typeof item.name !== "string"
            || item.name.length < 1
            || item.name.length > 80
            || typeof item.method !== "string"
            || item.method.length < 1
            || item.method.length > 240
            || typeof item.imageUrl !== "string"
            || item.imageUrl !== `/api/villain-reference?id=${encodeURIComponent(item.id)}`
            || item.custom !== true
          ) return [];
          return [{
            id: item.id,
            icon: Ghost,
            title: item.name,
            hook: item.method,
            imageUrl: item.imageUrl,
            custom: true,
          }];
        }).slice(0, 12);
        setCustomVillains(safeVillains);
        setCustomVillainsLoaded(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCustomVillains([]);
          setCustomVillainsLoaded(true);
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/local-preparation", { signal: controller.signal })
      .then(async (response) => response.ok ? response.json() : null)
      .then((capability) => { if (!controller.signal.aborted) setLocalPreparationAvailable(capability?.available === true); })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!customVillainsLoaded || !selectedVillain.startsWith("custom-")) return;
    if (!customVillains.some((villain) => villain.id === selectedVillain)) setSelectedVillain("match-world");
  }, [customVillains, customVillainsLoaded, selectedVillain]);

  useEffect(() => {
    if (storyStillWriting || !storyUsesDrawing || !activeStoryId || activeStoryLocation === "sample") return;
    const pass = narrationTokenRef.current || artTokenRef.current;
    if (!documentVisible) return;
    let cancelled = false;
    // Pre-generate every page's narration while the pictures are still
    // painting, two at a time, so the first tap of Read is instant from cache.
    void (async () => {
      for (let pageNumber = 1; pageNumber <= 8 && !cancelled; pageNumber += 2) {
        await Promise.all([
          loadOrCreatePageNarration(activeStoryId, pageNumber, pass),
          loadOrCreatePageNarration(activeStoryId, pageNumber + 1, pass),
        ]);
      }
      if (!cancelled) await loadOrCreatePageNarration(activeStoryId, 9, pass);
    })();
    return () => { cancelled = true; };
  }, [activeStoryId, activeStoryLocation, documentVisible, loadOrCreatePageNarration, storyStillWriting, storyUsesDrawing]);
  useEffect(() => { artExpiresAtRef.current = artExpiresAt; }, [artExpiresAt]);
  useEffect(() => { storyStillWritingRef.current = storyStillWriting; }, [storyStillWriting]);

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshStoryAllowance();
        void loadStoryLedger().then(setStoryLedger);
        void loadReusableVehicle().then(setReusableVehicle);
      }
    };
    void refreshStoryAllowance();
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      storyAllowanceController.current?.abort();
      storyAllowanceController.current = null;
    };
  }, [refreshStoryAllowance]);

  useEffect(() => {
    if (storyAllowanceStatus !== "ready" || !storyAllowance) return;
    const nextReset = [storyAllowance.hourly.resetsAt, storyAllowance.daily.resetsAt]
      .filter((timestamp): timestamp is number => typeof timestamp === "number" && timestamp > Date.now())
      .sort((left, right) => left - right)[0];
    if (!nextReset) return;
    const timer = window.setTimeout(() => void refreshStoryAllowance(), Math.max(1_000, nextReset - Date.now() + 1_000));
    return () => window.clearTimeout(timer);
  }, [refreshStoryAllowance, storyAllowance, storyAllowanceStatus]);

  useEffect(() => {
    let disposed = false;
    void Promise.all([
      loadStoredStory(),
      listArchivedStorySummaries(),
      loadStoryLedger(),
      loadReusableVehicle(),
      loadPendingStoryJob().catch((error) => {
        if (!disposed) setStorageNotice(error instanceof Error ? error.message : "StoryGen could not check saved progress on this device.");
        return null;
      }),
    ]).then(async ([story, summaries, ledgerEntries, latestVehicle, loadedPendingJob]) => {
      if (disposed) return;
      let pending = loadedPendingJob;
      if (story && pending && story.sourceRequestId === pending.requestId) {
        await clearPendingStoryJob(pending.requestId).catch(() => undefined);
        pending = null;
      }
      if (disposed) return;
      setSavedStory(story);
      setArchivedStories(summaries);
      setStoryLedger(ledgerEntries);
      setReusableVehicle(latestVehicle);
      pendingStoryJobRef.current = pending;
      setPendingStoryJob(pending);
      setLibraryLoaded(true);
      if (pending) {
        setSelectedStoryMode(pending.storyMode ?? "creation");
        setTonightIdea(pending.tonightIdea ?? "");
        setReturnAdventure(pending.returnAdventure ?? null);
        setReviewBeforePictures(pending.reviewBeforePictures === true);
        setDrawingUrl(pending.planningDrawingDataUrl);
        setArtDrawingUrl(pending.artDrawingDataUrl);
        setDrawingHint(pending.drawingHint);
        setFileName("Story request saved on this device");
        setSurpriseWorld(pending.scenario === OPEN_WORLD_SCENARIO);
        if (pending.scenario !== OPEN_WORLD_SCENARIO) {
          setSelectedScenario(canonicalStoryWorldId(pending.scenario));
        }
        setContinuationMode(pending.continuationMode ?? "fresh");
        setActiveCreationId(pending.creationId ?? "");
        setAddBadGuy(Boolean(pending.badGuy));
        setSelectedVillain(pending.badGuy && (villainIds.has(pending.badGuy as VillainId) || CUSTOM_VILLAIN_ID_PATTERN.test(pending.badGuy))
          ? pending.badGuy as VillainId
          : "match-world");
        setSelectedIntensity(pending.intensity ?? intensityFromLegacy(pending.readingLevel));
        if (pending.partialStory) openPendingPartialStoryRef.current(pending);
        const resumeDisposition = getPendingStoryResumeDisposition(
          pending,
          document.visibilityState === "visible",
        );
        // Refresh terminal recovery flags read-only, including cached false
        // values. Hydration never grants consent to repeat paid artwork.
        const discoverRecovery = pending.localPreparation?.jobId
          && ["failed", "needs-attention"].includes(pending.localPreparation.status ?? "");
        if (resumeDisposition === "auto" || discoverRecovery) resumePendingStoryRef.current(pending);
        else if (resumeDisposition === "manual" && pending.partialStory) {
          setGenerationError("The saved opening is still readable, but its online writing pass has ended. Go back to the studio to restart or discard it.");
        }
      } else if (
        story
        && story.expiresAt > Date.now()
        && story.artToken
        && (story.drawingDataUrl || story.storyMode === "sam-adventure")
        && story.pages.some((storyPage) => !storyPage.image)
      ) {
        openStoredStoryRef.current(story, "current");
      }
    });
    return () => { disposed = true; };
  }, []);

  useEffect(() => {
    let recipe = DEFAULT_RECIPE;
    try {
      const storedRecipe = window.localStorage.getItem(RECIPE_PREFERENCES_KEY);
      if (storedRecipe) recipe = normalizeRecipePreferences(JSON.parse(storedRecipe));
    } catch { /* Tonight's warm defaults remain available. */ }
    setSelectedStoryMode(recipe.storyMode);
    setReviewBeforePictures(recipe.reviewBeforePictures);
    setSurpriseWorld(recipe.worldMode === "surprise");
    setSelectedScenario(recipe.scenario);
    setAddBadGuy(recipe.addBadGuy);
    setSelectedVillain(recipe.villainChoice);
    setSelectedIntensity(recipe.intensity);
    setRecipePreferencesLoaded(true);
  }, []);

  useEffect(() => {
    if (!recipePreferencesLoaded) return;
    const recipe: RecipePreferences = {
      version: 6,
      reviewBeforePictures,
      storyMode: selectedStoryMode,
      worldMode: surpriseWorld ? "surprise" : "chosen",
      scenario: selectedScenario,
      addBadGuy,
      villainChoice: selectedVillain,
      intensity: selectedIntensity,
      interests: NO_EXTRAS,
    };
    try { window.localStorage.setItem(RECIPE_PREFERENCES_KEY, JSON.stringify(recipe)); } catch { /* The recipe remains active for this visit. */ }
  }, [addBadGuy, recipePreferencesLoaded, reviewBeforePictures, selectedIntensity, selectedScenario, selectedStoryMode, selectedVillain, surpriseWorld]);

  useEffect(() => {
    if (!confirmAction) return;
    const priorFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const priorOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const keepFocusInDialog = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !confirmBusy) {
        event.preventDefault();
        setConfirmAction(null);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = confirmDialog.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      if (!focusable?.length) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", keepFocusInDialog);
    window.setTimeout(() => confirmCancelButton.current?.focus(), 0);
    return () => {
      document.removeEventListener("keydown", keepFocusInDialog);
      document.body.style.overflow = priorOverflow;
      priorFocus?.focus();
    };
  }, [confirmAction, confirmBusy]);

  useEffect(() => {
    if (!storyUsesDrawing || activeStoryLocation === "sample" || !artExpiresAt) return;
    const finishArtPass = () => {
      cancelArtRequests();
      setActiveStory((pages) => pages.map((storyPage) => storyPage.image ? storyPage : {
        ...storyPage,
        illustrationStatus: "error",
        illustrationError: "This picture wasn’t finished before its art pass ended.",
      }));
      setDrawingUrl(null);
      setArtDrawingUrl(null);
      setFileName("");
      artTokenRef.current = "";
      setArtToken("");
      setPageOneAnchorToken("");
      pageOneAnchorTokenRef.current = "";
      artExpiresAtRef.current = 0;
      setArchiveStatus("The art pass has finished. Your story text and completed pictures are still here.");
    };
    const remaining = artExpiresAt - Date.now();
    if (remaining <= 0) {
      finishArtPass();
      return;
    }
    const timer = window.setTimeout(finishArtPass, remaining);
    return () => window.clearTimeout(timer);
  }, [activeStoryLocation, artExpiresAt, cancelArtRequests, storyUsesDrawing]);

  useEffect(() => {
    if (!savedStory) return;
    if (!savedStory.artToken && !savedStory.drawingDataUrl) return;
    const refreshExpiredStory = () => {
      const persistenceRun = storyPersistenceRun.current + 1;
      storyPersistenceRun.current = persistenceRun;
      void loadStoredStory()
        .then((remainingStory) => {
          if (storyPersistenceRun.current === persistenceRun) setSavedStory(remainingStory);
        })
        .catch(() => setStorageNotice("StoryGen could not refresh the saved story on this device."));
    };
    const remaining = savedStory.expiresAt - Date.now();
    if (remaining <= 0) {
      refreshExpiredStory();
      return;
    }
    const timer = window.setTimeout(refreshExpiredStory, remaining);
    return () => window.clearTimeout(timer);
  }, [savedStory]);

  useEffect(() => {
    const currentHour = new Date().getHours();
    let nextNightMode = currentHour >= 18 || currentHour < 6;
    try {
      const storedPreference = window.localStorage.getItem(NIGHT_MODE_KEY);
      nextNightMode = storedPreference ? storedPreference === "night" : nextNightMode;
    } catch { /* The local bedtime default still applies. */ }
    document.documentElement.classList.toggle("storygen-night", nextNightMode);
    setNightMode(nextNightMode);
  }, []);

  useEffect(() => {
    if (!archiveStatus) return;
    const timer = window.setTimeout(() => setArchiveStatus(""), 5_000);
    return () => window.clearTimeout(timer);
  }, [archiveStatus]);

  const shelfIds = archivedStories.map((story) => story.id).join(",");
  useEffect(() => {
    let cancelled = false;
    const hydrationRun = ++favoriteHydrationRun.current;
    const ids = shelfIds ? shelfIds.split(",") : [];
    void Promise.all(ids.map(async (id) => [id, (await loadBookPreferences(id)).favorite.value] as const))
      .then((values) => { if (!cancelled && hydrationRun === favoriteHydrationRun.current) setFavoriteIds(new Set(values.filter(([, favorite]) => favorite).map(([id]) => id))); })
      .catch(() => { if (!cancelled) setArchiveStatus("Favorites could not be loaded on this phone."); });
    return () => { cancelled = true; };
  }, [shelfIds, favoritesRevision]);

  useEffect(() => {
    if (!localPreparationAvailable || !documentVisible || view !== "studio"
      || (studioSection !== "library" && studioSection !== "tonight")) return;
    void refreshMacBooks();
    // Only observe the library while waiting for an accepted background book.
    // Opening Tonight never starts another paid request.
    if (!pendingStoryJob?.localPreparation || completedPendingBook) return;
    const timer = window.setInterval(() => void refreshMacBooks(), 15_000);
    return () => window.clearInterval(timer);
  }, [studioSection, view, documentVisible, localPreparationAvailable, pendingStoryJob?.requestId,
    Boolean(pendingStoryJob?.localPreparation), completedPendingBook?.id, refreshMacBooks]);

  useEffect(() => {
    if (!localPreparationAvailable || !activeStoryIsArchived || paintedPageCount !== 9 || backupBusy
      || narrationReadyCount + deviceVoicePageCount !== 9
      || (autoBackupVersions.current.get(activeStoryId) ?? -1) >= narrationReadyCount) return;
    // Wait for the normal local-save effect, then freeze persisted assets.
    const timer = window.setTimeout(() => {
      if (bookTransferBusy.current) return;
      autoBackupVersions.current.set(activeStoryId, narrationReadyCount);
      void backUpSavedBook(activeStoryId);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [activeStoryId, activeStoryIsArchived, paintedPageCount, narrationReadyCount, deviceVoicePageCount, localPreparationAvailable, backupBusy, backUpSavedBook]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (view !== "book") return;
      const target = event.target as HTMLElement | null;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
        || target?.closest("input, textarea, select, button, [contenteditable], [role=slider], [role=dialog]")) return;
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        turnPage(event.key === "ArrowRight" ? 1 : -1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [turnPage, view]);

  useEffect(() => {
    if (!documentVisible || !storyUsesDrawing || !artToken || (!artDrawingUrl && storyDesignRef.current.storyMode !== "sam-adventure") || artExpiresAt <= Date.now()) return;
    if (!activeStory[0]?.image) {
      if (activeStory[0]?.illustrationStatus === "idle") void paintPage(0);
      return;
    }
    if (!pageOneAnchorToken) return;
    const availableSlots = PAGE_ART_CONCURRENCY - artRequests.current.size;
    if (availableSlots <= 0) return;
    const candidates = activeStory
      .map((storyPage, index) => ({ storyPage, index }))
      .filter(({ storyPage, index }) => index > 0 && !storyPage.image && storyPage.illustrationStatus === "idle")
      .sort((left, right) => left.index === page ? -1 : right.index === page ? 1 : left.index - right.index);
    for (const candidate of candidates.slice(0, availableSlots)) void paintPage(candidate.index);
  }, [activeStory, artDrawingUrl, artExpiresAt, artToken, documentVisible, page, pageOneAnchorToken, paintPage, storyUsesDrawing]);

  useEffect(() => {
    if (storyStillWriting || !storyUsesDrawing || !activeStoryId || activeStoryLocation === "sample") return;
    if (activeStoryLocation === "current" && ((!artDrawingUrl && storyDesignRef.current.storyMode !== "sam-adventure") || !artToken || artExpiresAt <= Date.now())) return;
    const record: StoredStory = {
      ...storyDesignRef.current,
      version: 1,
      id: activeStoryId,
      sourceRequestId: storySourceRequestIdRef.current || undefined,
      title: storyTitle,
      creationId: activeCreationId,
      creationName,
      creationType: storyCreationType,
      physicalFeatures: storyPhysicalFeatures,
      drawingSummary,
      moral: storyMoral,
      coverImage: storyCoverImage || activeStory[0]?.image,
      drawingHint,
      drawingDataUrl: artDrawingUrl || "",
      artToken,
      narrationToken: narrationTokenRef.current || undefined,
      pageOneAnchorToken,
      scenario: storyScenario,
      worldId: storyScenario,
      worldName: storyWorldName,
      badGuy: storyBadGuy,
      supportingCharacterId: storySupportingCharacter ?? "none",
      ledgerSummary: storyLedgerSummary,
      callbackSourceId: storyCallbackSourceId,
      callbackUsed: storyCallbackUsed,
      safeEndingHook: storySafeEndingHook || undefined,
      vehicleStateDataUrl: vehicleStateDataUrl || undefined,
      vehicleStateToken: vehicleStateToken || undefined,
      interests: storyInterests,
      readingLevel: storyReadingLevel,
      intensity: storyIntensity,
      pages: activeStory,
      lastPage: page,
      expiresAt: artExpiresAt,
      updatedAt: Date.now(),
    };
    const persistenceRun = storyPersistenceRun.current;
    const timer = window.setTimeout(() => {
      if (storyPersistenceRun.current !== persistenceRun) return;
      if (activeStoryLocation === "current") {
        void saveStoredStory(record)
          .then(() => {
            if (storyPersistenceRun.current === persistenceRun) setSavedStory(record);
          })
          .catch(() => setStorageNotice("StoryGen could not save the latest page on this device. Check available browser storage."));
      } else {
        void saveArchivedStory(record)
          .then((summary) => {
            if (storyPersistenceRun.current !== persistenceRun) return;
            setArchivedStories((stories) => [summary, ...stories.filter((story) => story.id !== summary.id)]
              .sort((left, right) => right.archivedAt - left.archivedAt));
          })
          .catch(() => setStorageNotice("StoryGen could not update this saved book on the device."));
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [activeCreationId, activeStory, activeStoryId, activeStoryLocation, artDrawingUrl, artExpiresAt, artToken, creationName, drawingHint, drawingSummary, page, pageOneAnchorToken, storyBadGuy, storyCallbackSourceId, storyCallbackUsed, storyCoverImage, storyCreationType, storyIntensity, storyInterests, storyLedgerSummary, storyMoral, storyPhysicalFeatures, storyReadingLevel, storySafeEndingHook, storyScenario, storyStillWriting, storySupportingCharacter, storyTitle, storyUsesDrawing, storyWorldName, vehicleStateDataUrl, vehicleStateToken]);

  useEffect(() => {
    if (view !== "book" && view !== "making") return;
    let active = true;
    let requestPending = false;
    const requestWakeLock = async () => {
      if (!active || document.visibilityState !== "visible" || wakeLock.current || requestPending) return;
      requestPending = true;
      try {
        const wakeLockApi = (navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> } }).wakeLock;
        if (wakeLockApi) {
          const nextLock = await wakeLockApi.request("screen");
          if (!active || document.visibilityState !== "visible" || wakeLock.current) await nextLock.release();
          else {
            wakeLock.current = nextLock;
            nextLock.addEventListener?.("release", () => {
              if (wakeLock.current !== nextLock) return;
              wakeLock.current = null;
              if (active && document.visibilityState === "visible") {
                window.setTimeout(() => void requestWakeLock(), 0);
              }
            }, { once: true });
          }
        }
      } catch {
        // Reading still works on browsers without Screen Wake Lock permission.
      } finally {
        requestPending = false;
      }
    };
    const onVisibilityChange = () => {
      if (!active) return;
      if (document.visibilityState === "hidden") {
        const currentLock = wakeLock.current;
        wakeLock.current = null;
        void currentLock?.release().catch(() => undefined);
      } else void requestWakeLock();
    };
    void requestWakeLock();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      const currentLock = wakeLock.current;
      wakeLock.current = null;
      void currentLock?.release().catch(() => undefined);
    };
  }, [view]);

  useEffect(() => {
    const resumeWhenReady = () => {
      const visible = document.visibilityState === "visible";
      setDocumentVisible(visible);
      if (!visible) {
        if (narrationPlaybackFinish.current) pauseReading();
        if (pendingStoryJobRef.current?.localPreparation && storyPlanController.current) {
          cancelRequest(storyPlanController.current);
        }
        return;
      }
      const pending = pendingStoryJobRef.current;
      if (!pending || creatingStory.current || reviewActionInFlight.current) return;
      const resumeDisposition = getPendingStoryResumeDisposition(pending, true);
      if (resumeDisposition === "expired") {
        pendingStoryJobRef.current = null;
        setPendingStoryJob(null);
        void clearPendingStoryJob(pending.requestId).catch(() => undefined);
        return;
      }
      if (resumeDisposition === "auto") resumePendingStoryRef.current(pending);
      else if (resumeDisposition === "manual" && pending.partialStory) {
        setGenerationError("The saved opening is still readable, but its online writing pass has ended. Go back to the studio to restart or discard it.");
      }
    };
    setDocumentVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", resumeWhenReady);
    window.addEventListener("pageshow", resumeWhenReady);
    window.addEventListener("online", resumeWhenReady);
    return () => {
      document.removeEventListener("visibilitychange", resumeWhenReady);
      window.removeEventListener("pageshow", resumeWhenReady);
      window.removeEventListener("online", resumeWhenReady);
    };
  }, [pauseReading]);

  useEffect(() => () => {
    storyPlanningRun.current += 1;
    if (storyPlanController.current) cancelRequest(storyPlanController.current);
    cancelArtRequests();
    stopReading();
    const audioEl = narrationAudioEl.current;
    narrationAudioEl.current = null;
    if (audioEl) {
      try { audioEl.pause(); } catch { /* Already idle. */ }
      audioEl.removeAttribute("src");
    }
  }, [cancelArtRequests, stopReading]);

  useEffect(() => {
    if (view === "studio") window.scrollTo({ top: 0, behavior: "instant" });
  }, [studioSection, view]);

  useEffect(() => {
    if (view !== "book") return;
    // Page controls keep keyboard focus; only the reading surface returns to its start.
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [page, view]);

  useEffect(() => {
    if (view !== "book" || !readerControls.current || !readerShell.current) return;
    const controls = readerControls.current;
    const shell = readerShell.current;
    const measureControls = () => shell.style.setProperty("--reader-dock-height", `${Math.ceil(controls.getBoundingClientRect().height)}px`);
    measureControls();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measureControls);
    observer?.observe(controls);
    window.addEventListener("resize", measureControls);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measureControls);
    };
  }, [view]);

  const handleChoiceKeys = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    const choices = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="radio"]:not(:disabled)'));
    const current = choices.indexOf(event.target as HTMLButtonElement);
    if (current < 0 || !choices.length) return;
    event.preventDefault();
    const direction = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    const next = event.key === "Home" ? 0 : event.key === "End" ? choices.length - 1 : (current + direction + choices.length) % choices.length;
    choices[next].focus();
    choices[next].click();
  };

  if (view === "review" && preparationPreview) return <StoryReview
    draft={preparationPreview} nightMode={nightMode} busy={reviewBusy}
    canSimplify={pendingStoryJob?.localPreparation?.canSimplify === true}
    message={reviewMessage} error={reviewError}
    onApprove={() => void chooseStoryReview("approve")} onSimplify={() => void chooseStoryReview("simplify")}
    onRefresh={() => { const pending = pendingStoryJobRef.current; if (pending) void createStory(pending); }}
    onBack={() => { setView("studio"); setStudioSection("tonight"); }}
  />;

  if (view === "making") {
    const localPreparation = Boolean(pendingStoryJob?.localPreparation);
    const writingDone = Boolean(preparationPreview);
    const picturesReady = preparationCounts?.images ?? 0;
    const audioReady = preparationCounts?.audio ?? 0;
    const allMediaReady = picturesReady === 9 && audioReady === 9;
    const openingPicture = preparationPreview?.pages[0]?.imageUrl;
    const preparingWorld = preparationPreview?.worldName
      || scenarios.find((world) => world.id === pendingStoryJob?.scenario)?.title;
    const preparationStatus = /^(?:Reconnecting|Saving)/u.test(storyPlanStatus) ? storyPlanStatus
      : allMediaReady ? "Saving your finished book on this phone"
      : writingDone ? picturesReady ? "Bringing the rest of the adventure to life" : "Painting the opening scene"
      : storyPlanStatus;
    return (
      <main className={`making-screen ${nightMode ? "night-mode" : ""}`} aria-labelledby="making-title">
        <div className="making-card">
          <div className="making-topline">
            <span className="eyebrow">Tonight’s storybook</span>
            {preparationElapsedMs !== null ? <span className="making-elapsed"><AppIcon icon={Clock3} /><span>{Math.floor(preparationElapsedMs / 60_000)}:{String(Math.floor(preparationElapsedMs / 1000) % 60).padStart(2, "0")} elapsed</span></span> : null}
          </div>
          <div className={`making-cover ${openingPicture ? "has-art" : ""}`}>
            {openingPicture ? <img src={preparedMediaUrl(openingPicture)} alt={preparationPreview!.pages[0].imageAlt} />
              : drawingUrl && pendingStoryJob?.storyMode !== "sam-adventure" ? <img src={drawingUrl} alt="Sam’s creation for tonight’s story" />
              : <div className="making-book-symbol" aria-hidden="true"><AppIcon icon={BookOpen} /><AppIcon icon={Sparkles} /></div>}
            <span className="making-cover-caption">{openingPicture ? "The first picture is ready" : preparingWorld || "A new adventure for Sam"}</span>
          </div>
          <h1 id="making-title">{preparationPreview ? preparationPreview.title : "A little adventure, just for Sam"}</h1>
          <p className="making-current" role="status" aria-live="polite" aria-atomic="true"><span className="working-dot" aria-hidden="true" />{preparationStatus}</p>
          <ol className="making-progress" aria-label="Story creation progress">
            <li className={writingDone ? "done" : "active"}>
              <span className="making-step-icon"><AppIcon icon={writingDone ? Check : PencilLine} /></span>
              <div><strong>Story</strong><small>{writingDone ? "Nine pages written and checked" : "Writing nine pages and checking the plot"}</small></div>
              <span className="making-step-state">{writingDone ? "Ready" : "Writing"}</span>
            </li>
            <li className={picturesReady === 9 ? "done" : writingDone ? "active" : ""}>
              <span className="making-step-icon"><AppIcon icon={picturesReady === 9 ? Check : Palette} /></span>
              <div><strong>Pictures</strong><small>{picturesReady === 9 ? "Every illustration is saved" : picturesReady ? "Each finished picture is saved" : writingDone ? "Keeping Sam and his world consistent" : "Begins after the story check"}</small>
                <progress max={9} value={picturesReady} aria-label="Pictures finished" /></div>
              <span className="making-step-state">{picturesReady}<span> / 9</span></span>
            </li>
            <li className={audioReady === 9 ? "done" : writingDone ? "active" : ""}>
              <span className="making-step-icon"><AppIcon icon={audioReady === 9 ? Check : Volume2} /></span>
              <div><strong>Narration</strong><small>{audioReady === 9 ? "Ready to read aloud" : writingDone ? "Recording while the pictures are painted" : "Follows the finished words"}</small>
                <progress max={9} value={audioReady} aria-label="Narration finished" /></div>
              <span className="making-step-state">{audioReady}<span> / 9</span></span>
            </li>
          </ol>
          {preparationPreview ? <details className="preparation-preview"><summary><AppIcon icon={BookOpen} /><span>Peek at the opening</span><AppIcon icon={ChevronDown} /></summary>
            <h2>{preparationPreview.pages[0].title}</h2><p>{preparationPreview.pages[0].text}</p>
          </details> : null}
          <div className="making-reassurance"><AppIcon icon={localPreparation ? Cloud : Bookmark} /><p>{localPreparation ? "You can close this screen. Your Mac keeps working and saves the finished book automatically." : "Your request is saved on this device. StoryGen picks it up when you return."}</p></div>
          <button className="secondary-button making-back" onClick={() => { if (localPreparation) setStudioSection("tonight"); cancelStoryPlanning(); }}><AppIcon icon={ArrowLeft} />{localPreparation ? "Back to Tonight" : pendingStoryJob?.jobToken ? "Cancel story and go back" : "Back to studio"}</button>
          {localPreparation ? <p className="making-footnote">Your finished book will be waiting on Tonight.</p> : null}
        </div>
      </main>
    );
  }

  if (view === "book") {
    const current = activeStory[page];
    const isLast = page === activeStory.length - 1;
    const storyIsFinished = isLast && !storyStillWriting;
    return (
      <main ref={readerShell} className={`reader-shell ${nightMode ? "night-mode" : ""} ${pictureOnly ? "picture-only" : ""}`}>
        <header className="reader-header">
          <button className="mini-brand" onClick={() => { stopReading(); setStudioSection("tonight"); setView("studio"); }} aria-label="Back to StoryGen studio"><AppIcon icon={ArrowLeft} /><span>Home</span></button>
          <div className="reader-title"><strong>{storyTitle}</strong><span>{storyUsesDrawing ? storyWorldName : "Sample story"}</span></div>
          <div className="reader-header-actions">{storyUsesDrawing && !storyStillWriting ? <button className={`shelf-save-button ${activeStoryIsArchived ? "saved" : ""}`} onClick={() => void saveCurrentStoryToShelf()} disabled={activeStoryIsArchived || archiveBusy} aria-label={activeStoryIsArchived ? `“${storyTitle}” is saved to the story shelf` : `Save “${storyTitle}” to the story shelf`}><AppIcon icon={activeStoryIsArchived ? CircleCheck : Bookmark} /><b>{activeStoryIsArchived ? "Saved" : archiveBusy ? "Saving…" : "Save story"}</b></button> : null}<button className="night-toggle" onClick={toggleNightMode} aria-pressed={nightMode} aria-label={nightMode ? "Use day mode" : "Use night mode"}><AppIcon icon={nightMode ? Sun : Moon} />{nightMode ? "Day" : "Night"}</button></div>
        </header>
        {storyUsesDrawing ? <p className="mobile-book-readiness" role="status">{readyForTonight ? deviceVoicePageCount ? `Ready for tonight · device voice on ${deviceVoicePageCount} ${deviceVoicePageCount === 1 ? "page" : "pages"}` : "Ready for tonight · pictures and narration saved" : `${paintedPageCount} of 9 pictures · ${narrationReadyCount} of 9 narrations saved`}</p> : null}
        {voiceDisclosureVisible || narrationStatus ? <p className="narration-disclosure" role="status" aria-live="polite">
          {voiceDisclosureVisible ? <span>Read-aloud uses an AI-generated voice. A browser voice takes over if live narration is unavailable.</span> : null}
          {narrationStatus ? <strong>{narrationStatus}</strong> : null}
        </p> : null}
        {archiveStatus ? <p className="archive-reader-status" role="status" aria-live="polite">{archiveStatus}</p> : null}
        {storageNotice ? <p className="archive-reader-status" role="alert">{storageNotice}</p> : null}
        {generationError ? <p className="archive-reader-status" role="alert">{generationError}</p> : null}
        <p className="visually-hidden" role="status" aria-live="polite">Page {page + 1} of {storyStillWriting ? 9 : activeStory.length}: {current.title}</p>
        <section className="book-stage" aria-label="Story">
          <article className="book" key={page} onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd} onTouchCancel={() => { touchStart.current = null; }}>
            {storyUsesDrawing ? <div className={`picture-page generated-picture ${current.image ? "has-page-art" : "awaiting-page-art"} picture-${(page % 4) + 1}`}>
              {current.image ? <img className="fresh-page-art" src={current.image} alt={current.alt} onError={() => {
                const repairedPages = activeStoryRef.current.map((storyPage, index) => index === page
                  ? { ...storyPage, image: undefined, illustrationStatus: "error" as IllustrationStatus, illustrationError: "This saved picture could not be opened. Please paint the page again." }
                  : storyPage);
                activeStoryRef.current = repairedPages;
                setActiveStory(repairedPages);
              }} /> : current.illustrationStatus === "error" ? <div className="illustration-error" role="alert">
                <AppIcon icon={Palette} />
                <strong>Page {page + 1} needs another brushstroke</strong>
                <p>{current.illustrationError}</p>
                {artToken && (artDrawingUrl || storyDesignRef.current.storyMode === "sam-adventure") && artExpiresAt > Date.now() ? <button className="secondary-button" onClick={() => void paintPage(page, true)}>Paint this page again</button> : null}
              </div> : <div className="illustration-loading" aria-live="polite">
                <div className="paint-ingredients" aria-hidden="true"><span className="paint-sam">N</span>{storyDesignRef.current.storyMode !== "sam-adventure" ? <><b>+</b><img src={(artDrawingUrl || drawingUrl) ?? undefined} alt="" /></> : null}</div>
                <span className="paint-orbit"><AppIcon icon={Sparkles} /></span>
                <strong>{current.illustrationStatus === "loading" ? `Painting a fresh page ${page + 1}…` : `Page ${page + 1} is in the paint queue…`}</strong>
                <p>{page === 0 ? "The first picture sets the look for every scene that follows." : `Bringing Sam${storyDesignRef.current.storyMode === "sam-adventure" ? "" : ` and ${creationName || "tonight’s creation"}`}${storyBadGuy ? " and the bad guy" : ""} into a brand-new scene.`}</p>
              </div>}
            </div> : <div className="picture-page"><img src={current.image} alt={current.alt} /></div>}
            <div className="words-page" hidden={pictureOnly}>
              <p className="eyebrow">Page {page + 1} of {storyStillWriting ? 9 : activeStory.length}</p><h1>{current.title}</h1>
              <div className="reader-text-size" role="group" aria-label="Reading text size"><span>Text size</span>{[1.2, 1.4, 1.65].map((size, index) => <button type="button" key={size} aria-label={["Standard text", "Large text", "Largest text"][index]} aria-pressed={readerTextSize === size} onClick={() => { setReaderTextSize(size); try { localStorage.setItem("storygen2-reader-text-size", String(size)); } catch { /* Reading still works without preferences. */ } }}>{["A", "A+", "A++"][index]}</button>)}</div>
              <p className="story-copy" style={{ fontSize: `${readerTextSize}rem` }}>{current.text}</p>
              {storyStillWriting && isLast ? <section className="story-writing-note" aria-live="polite"><AppIcon icon={PencilLine} /><strong>The next chapters are still being written.</strong><p>You can read this page now. StoryGen will add the rest here, even if the phone sleeps.</p></section> : null}
              {storyIsFinished ? <section className={`story-finish ${current.image ? "art-ready" : ""}`} aria-label="Story finished"><AppIcon icon={Sparkles} className="finish-spark" /><h2>The End</h2>{storyIntensity === "MILD" && storyMoral ? <p>{storyMoral}</p> : null}<div className="last-page-actions">{storyUsesDrawing ? <button className="primary-button compact" onClick={() => void saveCurrentStoryToShelf()} disabled={activeStoryIsArchived || archiveBusy}><AppIcon icon={activeStoryIsArchived ? CircleCheck : Save} />{activeStoryIsArchived ? "Saved to shelf" : archiveBusy ? "Saving…" : "Save to shelf"}</button> : null}<button className="secondary-button" onClick={() => goToPage(0)}><AppIcon icon={RefreshCw} />Read again</button><button className="text-button" onClick={() => { stopReading(); setStudioSection("tonight"); setView("studio"); window.setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 0); }}><AppIcon icon={Moon} />Good night</button></div></section> : null}
            </div>
          </article>
        </section>
        {storyIsFinished && activeStoryId && activeStoryLocation !== "sample" ? <details className="parent-feedback"><summary>For parents: how was this story?</summary><p>Your choice helps shape future stories.</p><div className="feedback-choices">{([["loved", "Loved it"], ["hard-to-follow", "Hard to follow"], ["too-scary", "Too scary"], ["too-slow", "Too slow"], ["too-similar", "Too similar"]] as const).map(([choice, label]) => <button type="button" key={choice} className="secondary-button" aria-pressed={storyFeedback === choice} disabled={feedbackBusy} onClick={() => void rateStory(choice)}>{label}</button>)}</div><p role="status">{feedbackBusy ? "Saving…" : feedbackStatus || (storyFeedback ? "Saved. Tap your choice again to clear it." : "Optional — choose after reading together.")}</p></details> : null}
        <nav ref={readerControls} className="reader-controls" aria-label="Story pages">
          <div className="reader-transport">
            <button className="turn-button" onClick={() => turnPage(-1)} disabled={page === 0} aria-label="Previous page"><AppIcon icon={ChevronLeft} /><span>Back</span></button>
            <button className={`listen-button ${isSpeaking ? "is-speaking" : ""}`} onClick={readAloud} aria-pressed={isSpeaking} aria-label={isSpeaking ? "Pause reading" : narrationPaused ? "Continue reading" : "Read from here"}><span><AppIcon icon={isSpeaking ? Pause : Play} /></span><b className="listen-label">{isSpeaking ? "Pause reading" : narrationPaused ? "Continue reading" : "Read from here"}</b></button>
            <button className="turn-button next" onClick={() => turnPage(1)} disabled={isLast} aria-label="Next page"><span>Next</span><AppIcon icon={ChevronRight} /></button>
          </div>
          <div className="reader-tools">
            <button className="picture-toggle" onClick={() => setPictureOnly((value) => !value)} aria-pressed={pictureOnly}><AppIcon icon={pictureOnly ? AlignLeft : Maximize2} />{pictureOnly ? "Show words" : "Picture only"}</button>
            <div className="page-dots">{activeStory.map((storyPage, index) => <button key={`${index}-${storyPage.title}`} className={index === page ? "active" : ""} onClick={() => goToPage(index)} aria-label={`Go to page ${index + 1}: ${storyPage.title}`} aria-current={index === page ? "page" : undefined}><span aria-hidden="true" /></button>)}</div>
            <label className="page-chooser"><span className="visually-hidden">Go to story page</span><select value={page} onChange={(event) => goToPage(Number(event.target.value))}>{activeStory.map((storyPage, index) => <option key={index} value={index}>Page {index + 1} of {storyStillWriting ? 9 : activeStory.length}</option>)}</select><AppIcon icon={ChevronDown} /></label>
          </div>
        </nav>
      </main>
    );
  }

  return (
    <main className={`studio-shell ${nightMode ? "night-mode" : ""}`}>
      <header className="site-header" id="top">
        <button className="brand" onClick={() => setStudioSection("tonight")} aria-label="StoryGen home"><span className="brand-squiggle"><AppIcon icon={BookOpen} /></span><span className="brand-words"><strong>StoryGen</strong><small>Sam’s storybooks</small></span></button>
        <button className="night-toggle" onClick={toggleNightMode} aria-pressed={nightMode} aria-label={nightMode ? "Use day mode" : "Use night mode"}><AppIcon icon={nightMode ? Sun : Moon} /><span>{nightMode ? "Day" : "Night"}</span></button>
      </header>
      <nav className="studio-navigation" aria-label="StoryGen">
        <button onClick={() => setStudioSection("tonight")} aria-current={studioSection === "tonight" ? "page" : undefined}><AppIcon icon={Moon} />Tonight</button>
        <button onClick={() => setStudioSection("create")} aria-current={studioSection === "create" ? "page" : undefined}><AppIcon icon={PencilLine} />Make a story</button>
        <button onClick={() => setStudioSection("library")} aria-current={studioSection === "library" ? "page" : undefined}><AppIcon icon={Library} />Bookshelf{archivedStories.length > 0 ? <span>{archivedStories.length}</span> : null}</button>
      </nav>
      {archiveStatus ? <p className="story-shelf-status studio-archive-status" role="status" aria-live="polite">{archiveStatus}</p> : null}
      {storageNotice ? <p className="generation-error studio-archive-status" role="alert">{storageNotice}</p> : null}
      {generationError ? <p className="generation-error studio-archive-status" role="alert">{generationError}</p> : null}
      <div className="tonight-panel" hidden={studioSection !== "tonight"}>
      <div className="section-heading"><p className="eyebrow">One more adventure before sleep</p><h1>Tonight with Sam</h1></div>
      {pendingStoryJob && !completedPendingBook ? <section className="preparation-card" aria-label="Unfinished story"><span className="preparation-icon"><AppIcon icon={Sparkles} /></span><div><strong>{pendingStoryJob.partialStory?.title || (pendingStoryJob.localPreparation?.status === "awaiting-review" ? "Your story is ready to review" : pendingNeedsRestart ? "Tonight’s preparation stopped" : "Tonight’s story is underway")}</strong><p>{pendingStoryJob.localPreparation?.status === "awaiting-review" ? "Read the plot and choose when pictures and narration should begin." : pendingCanFinish ? "Keep this story and its finished pictures. Complete the remaining pictures, using the device voice wherever narration is missing." : pendingNeedsRestart ? "Start again with your saved choices, or discard this request to choose a different adventure." : pendingStoryJob.localPreparation ? "Check progress and collect the finished book here." : "Your place is saved. Continue preparing your story."}</p></div><button className="primary-button compact" onClick={requestStoryCreation}>{pendingStoryJob.localPreparation?.status === "awaiting-review" ? "Review story" : pendingCanFinish ? "Finish saved story" : pendingNeedsRestart ? "Start again" : "Check story"} <AppIcon icon={ArrowRight} /></button></section> : null}
      {!libraryLoaded ? <p className="library-loading" role="status">Opening Sam’s books…</p> : null}
      {libraryLoaded && readyMacBook ? <section className="continue-card mac-latest" aria-label="Finished book ready on the home server">
        <div className="continue-copy"><p className="eyebrow"><AppIcon icon={CircleCheck} />Ready on your home server</p><h2>{readyMacBook.title}</h2><p>{readyMacBook.worldName} · All nine pictures saved{readyMacBook.narrationCount === 9 ? " · Narration ready" : ""}</p></div>
        <div className="continue-actions"><button type="button" className="primary-button compact" disabled={Boolean(backupBusy)} onClick={() => void restoreBook(readyMacBook)}><AppIcon icon={Download} />{backupBusy === readyMacBook.id ? "Opening your book…" : "Download & read"}</button>{backupBusy === readyMacBook.id ? <p className="ready-book-transfer" role="status">{macLibraryStatus}</p> : null}</div>
      </section> : null}
      {savedStory ? <section className="continue-card" aria-labelledby="continue-title">
        {savedStory.pages.find((storyPage) => storyPage.image)?.image || savedStory.drawingDataUrl
          ? <img src={savedStory.pages.find((storyPage) => storyPage.image)?.image || savedStory.drawingDataUrl} alt="Preview of the story saved on this device" />
          : <div className="cover-drying"><AppIcon icon={BookOpen} /><span>Story saved</span></div>}
        <div className="continue-copy"><p className="eyebrow">Your latest story</p><h2 id="continue-title">{savedStory.title}</h2><p>Continue at page {savedStory.lastPage + 1} of {savedStory.pages.length} · {savedStory.pages.filter((storyPage) => storyPage.image).length} pictures saved</p></div>
        <div className="continue-actions"><button className={pendingStoryJob ? "secondary-button" : "primary-button compact"} onClick={continueSavedStory}>Continue reading <AppIcon icon={ArrowRight} /></button><button className="text-button clear-story" onClick={() => setConfirmAction({ kind: "discard-draft", title: savedStory.title })}><Trash2 className="app-icon" aria-hidden="true" focusable="false" strokeWidth={1.9} />{savedStory.pages.every((page) => page.image) ? "Remove current copy" : "Discard draft"}</button></div>
      </section> : null}
      {!savedStory && latestArchivedStory ? <section className="continue-card" aria-labelledby="latest-book-title">
        {latestArchivedStory.coverImage ? <img src={latestArchivedStory.coverImage} alt="" /> : <div className="cover-drying"><AppIcon icon={BookOpen} /></div>}
        <div className="continue-copy"><p className="eyebrow">From Sam’s bookshelf</p><h2 id="latest-book-title">{latestArchivedStory.title}</h2><p>{latestArchivedStory.creationName || (latestArchivedStory.storyMode === "sam-adventure" ? "Sam’s adventure" : "Sam’s creation")} · {latestArchivedStory.pictureCount} pictures saved</p></div>
        <div className="continue-actions"><button className={pendingStoryJob ? "secondary-button" : "primary-button compact"} disabled={Boolean(openingStoryId)} onClick={() => void openStoryFromShelf(latestArchivedStory)}><AppIcon icon={BookOpen} />{openingStoryId ? "Opening…" : "Read story"}</button></div>
      </section> : null}
      {libraryLoaded ? <section className={`make-tonight-card ${hasFamilyStories ? "has-books" : ""}`}>
        <span className="make-tonight-icon"><AppIcon icon={PencilLine} /></span><div><h2>Where will Sam go tonight?</h2><p>A fresh story for Sam, with an idea or creation if he has one.</p></div><button className={hasFamilyStories ? "secondary-button" : "primary-button compact"} onClick={() => setStudioSection("create")}>Make a story <AppIcon icon={ArrowRight} /></button>
      </section> : null}
      {libraryLoaded && !hasFamilyStories ? <section className="sample-band" aria-labelledby="sample-title"><img src="/story/page-1-v2.webp" alt="" /><div className="sample-copy"><p className="eyebrow">Try a story</p><h2 id="sample-title">The Three-Wheel Thunderbolt</h2><p>A clever car and a shadowy brick thief.</p><button className="secondary-button" onClick={openSample}><AppIcon icon={BookOpen} />Read the sample</button></div></section> : null}
      </div>
      <section className="studio-workbench" hidden={studioSection !== "create"} aria-labelledby="upload-title">
        <div className="section-heading create-heading"><p className="eyebrow">A new adventure, every night</p><h1 id="upload-title">Surprise Sam</h1><p>A funny surprise, a little mystery, or something he has never tried. Start with an idea, or leave it to the story.</p></div>
        <section className="story-direction" aria-labelledby="tonight-idea-label">
          <label id="tonight-idea-label" htmlFor="tonight-idea">A spark for the story <span>(optional)</span></label>
          {returnAdventure ? <p className="continuation-choice" role="status"><AppIcon icon={MapPinned} /><span>Returning to <strong>{returnAdventure.title}</strong></span><button type="button" disabled={Boolean(pendingStoryJob)} onClick={() => { returnSelectionRun.current++; setReturnAdventure(null); setContinuationMode("fresh"); if (selectedScenario === ORIGINAL_WORLD_ID) setSurpriseWorld(true); }}>Start fresh</button></p> : null}
          <textarea id="tonight-idea" rows={2} maxLength={MAX_TONIGHT_IDEA_LENGTH} value={tonightIdea} onChange={(event) => setTonightIdea(event.target.value)} disabled={Boolean(pendingStoryJob)} placeholder="Sam enters a race with a very unusual teammate." aria-describedby="tonight-idea-help" />
          <p id="tonight-idea-help">A wish, a question, or something that makes him laugh. Leave it blank for a surprise.</p>
          <div className="idea-suggestions" role="group" aria-label="Ideas for tonight">{[
            ["Something funny", "Sam tries something ordinary that goes hilariously wrong, then finds a clever way through."],
            ["A little mystery", "Sam notices something puzzling and discovers a surprising, easy-to-understand answer."],
            ["A new experience", "Sam tries something he has never done before, with a memorable surprise along the way."],
          ].map(([label, idea]) => <button type="button" className="secondary-button" key={label} disabled={Boolean(pendingStoryJob)} onClick={() => setTonightIdea(idea)}>{label}</button>)}</div>
          <label className="review-choice"><input type="checkbox" checked={reviewBeforePictures} onChange={(event) => setReviewBeforePictures(event.target.checked)} disabled={Boolean(pendingStoryJob)} /><span><strong>Review the plot before pictures</strong><small>Read the plan first. Pictures and narration wait for your approval.</small></span></label>
        </section>
        <p className="creation-option-label">Who’s coming along?</p>
        <div className="story-mode-options" role="radiogroup" aria-label="Who is going on this adventure?" onKeyDown={handleChoiceKeys}>
          <button type="button" role="radio" aria-checked={selectedStoryMode === "sam-adventure"} className={`story-mode-choice ${selectedStoryMode === "sam-adventure" ? "selected" : ""}`} disabled={Boolean(pendingStoryJob) || isPreparingDrawing} onClick={() => { returnSelectionRun.current++; setSelectedStoryMode("sam-adventure"); if (continuationMode === "same-vehicle") setContinuationMode("fresh"); setActiveCreationId(""); setGenerationError(""); }}><AppIcon icon={BookOpen} /><span><strong>Just Sam</strong><small>A new adventure. No photo needed.</small></span>{selectedStoryMode === "sam-adventure" ? <AppIcon icon={CircleCheck} /> : null}</button>
          <button type="button" role="radio" aria-checked={selectedStoryMode === "creation"} className={`story-mode-choice ${selectedStoryMode === "creation" ? "selected" : ""}`} disabled={Boolean(pendingStoryJob) || isPreparingDrawing} onClick={() => { returnSelectionRun.current++; setSelectedStoryMode("creation"); setActiveCreationId(""); setGenerationError(""); }}><AppIcon icon={CarFront} /><span><strong>Add his creation</strong><small>Optional: a Lego build or drawing.</small></span>{selectedStoryMode === "creation" ? <AppIcon icon={CircleCheck} /> : null}</button>
        </div>

        {selectedStoryMode === "creation" ? <section className="upload-paper">

          <label className={`drop-zone ${drawingUrl ? "has-drawing" : ""} ${isDragging ? "is-dragging" : ""}`} aria-busy={isPreparingDrawing} onDragEnter={(event) => { event.preventDefault(); setIsDragging(true); }} onDragOver={(event) => event.preventDefault()} onDragLeave={() => setIsDragging(false)} onDrop={handleDrop}>
            <input ref={fileInput} className="drop-input" id="drawing-upload" type="file" accept="image/*" disabled={isPreparingDrawing || Boolean(pendingStoryJob)} aria-label={drawingUrl ? "Choose a different picture" : "Snap his drawing or build"} onChange={handleDrawing} />
            {drawingUrl ? <><img src={drawingUrl} alt="Preview of Sam’s uploaded creation" /><span className="upload-success"><AppIcon icon={CircleCheck} />Picture added</span><span className="change-photo"><AppIcon icon={RefreshCw} />Choose another</span></> : <><span className="camera-bubble"><AppIcon icon={Camera} /></span><strong>Snap his drawing or build.</strong><span>Take a photo or choose one from this device.</span><span className="upload-button-look"><AppIcon icon={ImageUp} />Choose a picture</span><small>JPG, PNG, WebP or iPhone HEIC. You can also drop it here.</small></>}
          </label>
          {isPreparingDrawing ? <p className="file-note" role="status" aria-live="polite">Preparing this photo on your device…</p> : fileName ? <p className="file-note">Ready: {fileName}</p> : null}
          {drawingUrl ? <div className="drawing-hint-field">
            <label htmlFor="drawing-hint">What is it? <span>Optional, but useful for names</span></label>
            <input id="drawing-hint" disabled={Boolean(pendingStoryJob)} value={drawingHint} maxLength={90} onChange={(event) => setDrawingHint(event.target.value)} placeholder="Skybolt, or Sam’s red brick race car" autoComplete="off" />
            <small>StoryGen will use your spelling instead of guessing.</small>
          </div> : null}
          {continuationMode !== "fresh" && !returnAdventure ? <p className="continuation-choice" role="status"><AppIcon icon={continuationMode === "same-vehicle" ? CarFront : MapPinned} /><span>{continuationMode === "same-vehicle" ? `Continuing with ${reusableVehicle?.creationName ?? "the same vehicle"}` : `Returning to ${STORY_WORLDS[canonicalStoryWorldId(selectedScenario)]?.name ?? "the same world"}`}</span><button type="button" disabled={Boolean(pendingStoryJob)} onClick={() => { returnSelectionRun.current++; setContinuationMode("fresh"); setReturnAdventure(null); if (selectedScenario === ORIGINAL_WORLD_ID) setSurpriseWorld(true); }}>Start fresh</button></p> : null}
        </section> : null}

            <section className="world-selection" aria-label="Optional familiar setting">
              <details className="world-gallery" open={!surpriseWorld && selectedScenario !== ORIGINAL_WORLD_ID}><summary><span className="world-preview">{!surpriseWorld && tonightScenario ? <img src={`/api/world-reference?id=${tonightScenario.id}`} alt="" width={120} height={80} /> : <AppIcon icon={Dice5} />}</span><span><small>Favourite places · optional</small><strong>{returnAdventure?.setting?.name ?? (surpriseWorld ? "Let the story choose" : tonightScenario?.title)}</strong><span>{surpriseWorld ? "Or revisit a familiar world" : "Choose a different setting"}</span></span><AppIcon icon={ChevronDown} /></summary><fieldset disabled={Boolean(pendingStoryJob)} className="choice-fieldset"><legend className="visually-hidden">World choices</legend><div className="scenario-grid world-grid" role="radiogroup" onKeyDown={handleChoiceKeys} aria-label="Tonight's story world">
                <button type="button" className={`scenario-card open-world-card ${surpriseWorld ? "selected" : ""}`} onClick={() => { returnSelectionRun.current++; setSurpriseWorld(true); setReturnAdventure(null); if (continuationMode === "same-world") setContinuationMode("fresh"); }} role="radio" aria-checked={surpriseWorld}><span className="scenario-icon"><AppIcon icon={Dice5} /></span><strong>Let the story choose</strong><small>A fresh setting for this story’s idea.</small>{surpriseWorld ? <span className="scenario-check"><AppIcon icon={Check} /></span> : null}</button>
                {scenarios.map((scenario) => <button type="button" key={scenario.id} className={`scenario-card world-card ${!surpriseWorld && selectedScenario === scenario.id ? "selected" : ""}`} onClick={() => { returnSelectionRun.current++; setSurpriseWorld(false); setSelectedScenario(scenario.id); if (continuationMode === "same-world" && (returnAdventure?.worldId ?? selectedScenario) !== scenario.id) { setContinuationMode("fresh"); setReturnAdventure(null); } }} role="radio" aria-checked={!surpriseWorld && selectedScenario === scenario.id}><img className="world-card-art" src={`/api/world-reference?id=${scenario.id}`} alt="" width={384} height={256} loading="lazy" /><span className="world-card-copy"><strong>{scenario.title}</strong>{["castle", "garden", "fossil"].includes(scenario.id) ? <em>New</em> : null}<small>{scenario.hook}</small></span>{!surpriseWorld && selectedScenario === scenario.id ? <span className="scenario-check"><AppIcon icon={Check} /></span> : null}</button>)}
              </div></fieldset></details>
              <p className="world-outfit-note"><AppIcon icon={Sparkles} />The story shapes the setting, the characters, and Sam’s outfit.</p>
            </section>


        <section className="recipe-card" aria-labelledby="recipe-title">
          <div className="recipe-row">
            <span className="recipe-icon"><AppIcon icon={!surpriseWorld && tonightScenario ? tonightScenario.icon : Dice5} /></span>
            <p aria-live="polite" aria-atomic="true"><small id="recipe-title">Excitement &amp; favourite characters</small><strong>{tonightRecipe}</strong></p>
            <button className="recipe-change" onClick={() => setRecipeExpanded((expanded) => !expanded)} aria-expanded={recipeExpanded} aria-controls="recipe-choices">Choose <AppIcon icon={recipeExpanded ? ChevronUp : ChevronDown} /></button>
          </div>
          <div className="recipe-sheet" id="recipe-choices" hidden={!recipeExpanded}><fieldset className="choice-fieldset" disabled={Boolean(pendingStoryJob)}><legend className="visually-hidden">Excitement and villain choices</legend>
            <div className="recipe-sheet-heading"><div><p className="eyebrow">Make it his kind of adventure</p><h2>Change the adventure</h2></div><button className="icon-button" onClick={() => setRecipeExpanded(false)} aria-label="Close story choices"><AppIcon icon={X} /></button></div>
            <section className="recipe-section" aria-labelledby="intensity-title">
              <div className="recipe-section-heading"><div><h3 id="intensity-title">Intensity</h3><p>Simple language at every level. Choose how exciting tonight’s adventure feels.</p></div></div>
              <div className="intensity-grid" role="radiogroup" onKeyDown={handleChoiceKeys} aria-label="Choose tonight’s story intensity">
                <button type="button" className={`scenario-card intensity-card intensity-mild ${selectedIntensity === "MILD" ? "selected" : ""}`} onClick={() => setSelectedIntensity("MILD")} role="radio" aria-checked={selectedIntensity === "MILD"}><span className="scenario-icon"><AppIcon icon={ShieldCheck} /></span><strong>Mild</strong><small>Warm challenges, clear language, and gentle suspense.</small>{selectedIntensity === "MILD" ? <span className="scenario-check"><AppIcon icon={Check} /></span> : null}</button>
                <button type="button" className={`scenario-card intensity-card intensity-adventure ${selectedIntensity === "ADVENTURE" ? "selected" : ""}`} onClick={() => setSelectedIntensity("ADVENTURE")} role="radio" aria-checked={selectedIntensity === "ADVENTURE"}><span className="scenario-icon"><AppIcon icon={CarFront} /></span><strong>Adventure</strong><small>Bigger obstacles, brave choices, and clear action.</small>{selectedIntensity === "ADVENTURE" ? <span className="scenario-check"><AppIcon icon={Check} /></span> : null}</button>
                <button type="button" className={`scenario-card intensity-card intensity-thrilling ${selectedIntensity === "THRILLING" ? "selected" : ""}`} onClick={() => setSelectedIntensity("THRILLING")} role="radio" aria-checked={selectedIntensity === "THRILLING"}><span className="scenario-icon"><AppIcon icon={Sparkles} /></span><strong>Thrilling</strong><small>Chases, close calls, and a safe, warm ending.</small>{selectedIntensity === "THRILLING" ? <span className="scenario-check"><AppIcon icon={Check} /></span> : null}</button>
              </div>
            </section>
            <section className="villain-builder" aria-labelledby="villain-title">
              <div className="villain-builder-heading"><div className="villain-toggle-copy"><span className="villain-step"><AppIcon icon={Ghost} /></span><div><h3 id="villain-title">Bring a favourite villain?</h3><p>Choose someone Sam loves, or let the story invent its own cast.</p></div></div><button type="button" className={`toggle ${addBadGuy ? "on" : ""}`} onClick={() => setAddBadGuy((current) => !current)} role="switch" aria-checked={addBadGuy}><span />{addBadGuy ? "Favourite villain" : "Story-led cast"}</button></div>
              {addBadGuy ? <div className="villain-picker" role="radiogroup" onKeyDown={handleChoiceKeys} aria-label="Choose tonight’s villain">
                <button type="button" className={`villain-match-button ${selectedVillain === "match-world" ? "selected" : ""}`} onClick={() => setSelectedVillain("match-world")} role="radio" aria-checked={selectedVillain === "match-world"}><span className="villain-choice-icon"><AppIcon icon={Dice5} /></span><span className="villain-choice-copy"><strong>Surprise me</strong><small>StoryGen draws from every available villain except the last two used.</small></span>{selectedVillain === "match-world" ? <span className="villain-choice-check"><AppIcon icon={Check} /></span> : null}</button>
                <div className="villain-grid">{villains.map((villain) => {
                  const isRecent = recentVillainIds.has(villain.id);
                  return <button type="button" key={villain.id} className={`villain-card ${selectedVillain === villain.id ? "selected" : ""} ${isRecent ? "recent" : ""}`} onClick={() => setSelectedVillain(villain.id)} role="radio" aria-checked={selectedVillain === villain.id} aria-describedby={isRecent ? `villain-resting-${villain.id}` : undefined}><span className="villain-card-art"><img src={villain.imageUrl} alt="" /><span className="villain-card-icon"><AppIcon icon={villain.icon} /></span></span><span className="villain-card-name"><strong>{villain.title}</strong>{villain.custom ? <em>Custom</em> : null}</span><small id={isRecent ? `villain-resting-${villain.id}` : undefined}>{isRecent ? "A recent favorite — choose again anytime." : villain.hook}</small>{selectedVillain === villain.id ? <span className="villain-choice-check"><AppIcon icon={Check} /></span> : null}</button>;
                })}</div>
              </div> : <p className="no-villain-note"><AppIcon icon={ShieldCheck} />The story can introduce a fitting friend, rival, or surprising stranger. No familiar villain is required.</p>}
            </section>
            </fieldset><div className="recipe-sheet-actions"><button className="secondary-button" onClick={() => setRecipeExpanded(false)}>Done</button></div>
          </div>
        </section>

        <div className="story-start-dock" id="studio-create"><button className="primary-button nightly-cta" onClick={requestStoryCreation} disabled={!pendingStoryJob && ((selectedStoryMode === "creation" && !drawingUrl) || storyAllowanceBlocked || isPreparingDrawing)} aria-describedby="story-allowance-status"><AppIcon icon={Sparkles} />{nightlyCtaCopy}</button><p id="story-allowance-status" className={`story-allowance ${storyAllowanceStatus === "ready" ? storyAllowanceBlocked ? "blocked" : "available" : ""}`} role="status" aria-live="polite" aria-atomic="true" aria-busy={storyAllowanceStatus === "loading"} title="A story start is counted when StoryGen begins writing, even if the story later pauses."><AppIcon icon={BookOpen} /><span>{storyAllowanceCopy}</span></p>{pendingStoryJob ? <button className="text-button pending-discard" onClick={() => setConfirmAction({ kind: "discard-pending", title: pendingStoryJob.partialStory?.title ?? "Tonight’s unfinished story" })}><AppIcon icon={Trash2} />Discard unfinished story</button> : null}</div>
        {reusableVehicle || storyLedger[0] ? <details className="continuity-offers"><summary><AppIcon icon={MapPinned} />Bring back a favorite<AppIcon icon={ChevronDown} /></summary>
          <div className="continuity-offer-grid">
            {reusableVehicle ? <button type="button" className={`continuity-offer ${continuationMode === "same-vehicle" ? "selected" : ""}`} disabled={Boolean(pendingStoryJob)} onClick={startSameVehicleAdventure}><AppIcon icon={CarFront} /><span><strong>Same car, new adventure</strong><small>Bring back {reusableVehicle.creationName} and drive somewhere new.</small></span><AppIcon icon={ArrowRight} /></button> : null}
            {storyLedger[0] ? <button type="button" className={`continuity-offer ${continuationMode === "same-world" ? "selected" : ""}`} disabled={Boolean(pendingStoryJob)} onClick={() => void startNewBuildInWorld(storyLedger[0])}><AppIcon icon={ImageUp} /><span><strong>Return to an adventure</strong><small>Return to {storyLedger[0].worldName}.</small></span><AppIcon icon={ArrowRight} /></button> : null}
          </div>
        </details> : null}
        <details className="privacy-note"><summary>How tonight’s story is made</summary><p>OpenAI writes new stories and creates the pictures. Previously started Claude stories still finish with Anthropic. Any picture you add, chosen visual references, and up to 20 compact adventure-map entries are sent to these providers. Sam-only adventures use his existing illustrated reference without an uploaded creation. If you choose Surprise me in the favourite-villain picker, a family-supplied villain may be selected; its reference art and supplied mechanics are sent too. The three most recent adventures can supply a small callback. When you return to a particular adventure, a short memory of that book is sent too; older entries otherwise help avoid repeating plots. Live narration sends the story text and reading directions to OpenAI. Your phone keeps the adventure map and saved books. On the private connection, newly completed books save automatically to the home server, with pictures, downloaded narration, favorites and feedback. Mac book backups do not expire after seven days and are available to devices that can reach this private app. Source photos and generation passes are not included.{localPreparationAvailable ? " The home server can finish while your phone sleeps. Uploaded source photos are removed after seven days. Finished reading material is retained if a Mac-library save needs retrying. Your private preparation link opens the in-progress book; completed books can also be downloaded from the home server library." : " While a story is being made, its request and picture stay in this browser so it can resume after sleep; that recovery copy is cleared when the story finishes or you cancel it."}</p></details>
      </section>
      <div className="library-panel" hidden={studioSection !== "library"}>
      <section className="story-shelf" id="story-shelf" aria-labelledby="story-shelf-title">
        <div className="story-shelf-heading"><div><p className="eyebrow">Saved on this device</p><h1 id="story-shelf-title">The story shelf</h1><p>Favorite adventures wait here for another bedtime.</p></div><span>{archivedStories.length} of {MAX_ARCHIVED_STORIES}</span></div>
        <div className="shelf-toolbar">
          <label className="shelf-search"><span>Find a story</span><span><AppIcon icon={Search} /><input type="search" value={shelfSearch} onChange={(event) => setShelfSearch(event.target.value)} placeholder="Search titles" /></span></label>
          <button type="button" className="secondary-button shelf-favorites" aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly((value) => !value)}><AppIcon icon={Star} />Favorites</button>
          {shelfSearch || favoritesOnly ? <button type="button" className="text-button" onClick={() => { setShelfSearch(""); setFavoritesOnly(false); }}>Show all</button> : null}
        </div>
        <p className="shelf-result-count" role="status">{visibleShelf.length} {visibleShelf.length === 1 ? "story" : "stories"}{favoritesOnly ? " in favorites" : " on this phone"}</p>
        {visibleShelf.length > 0 ? <div className="story-shelf-grid">{visibleShelf.map((story) => {
          const isOpening = openingStoryId === story.id;
          const isRemoving = removingStoryId === story.id;
          const shelfActionsBusy = Boolean(openingStoryId || removingStoryId || archiveBusy);
          const summaryIntensity = story.intensity ?? intensityFromLegacy(story.readingLevel);
          return <article className="story-shelf-card" key={story.id} aria-busy={isOpening || isRemoving}>
            <figure className="story-shelf-book">{story.coverImage ? <img src={story.coverImage} alt="" /> : <div className="cover-drying"><AppIcon icon={Palette} /><span>Cover still drying</span></div>}<figcaption>{story.title}</figcaption></figure>
            <div className="story-shelf-copy"><p className="eyebrow">{story.pictureCount} {story.pictureCount === 1 ? "picture" : "pictures"}</p><em className={`intensity-badge intensity-${summaryIntensity.toLowerCase()}`}>{INTENSITY_LABELS[summaryIntensity]}</em><p>{story.creationName || (story.storyMode === "sam-adventure" ? "Sam’s adventure" : "Sam’s creation")}<br />Saved {formatArchiveDate(story.archivedAt)}</p>{story.safeEndingHook ? <p className="shelf-story-hook"><AppIcon icon={Sparkles} />{story.safeEndingHook}</p> : null}</div>
            <div className="story-shelf-actions">
              <button className="primary-button compact" onClick={() => void openStoryFromShelf(story)} disabled={shelfActionsBusy}><AppIcon icon={BookOpen} />{isOpening ? "Opening…" : "Read story"}</button>
              <button type="button" className="secondary-button favorite-button" aria-pressed={favoriteIds.has(story.id)} aria-label={`${favoriteIds.has(story.id) ? "Unfavorite" : "Favorite"} ${story.title}`} disabled={Boolean(favoriteBusy)} onClick={() => void toggleFavorite(story.id)}><AppIcon icon={Star} /></button>
              <details className="book-options"><summary aria-label={`Book options for ${story.title}`}>Book options<AppIcon icon={ChevronDown} /></summary><div>
              <button type="button" className="text-button shelf-return" disabled={Boolean(pendingStoryJob) || shelfActionsBusy} onClick={() => void returnToShelfAdventure(story.id)}><AppIcon icon={MapPinned} />Return to this adventure</button>
              {localPreparationAvailable ? <button type="button" className="text-button" disabled={Boolean(backupBusy) || story.pictureCount !== 9} onClick={() => void backUpSavedBook(story.id)}><AppIcon icon={Cloud} />{backupBusy === story.id ? "Backing up…" : macBooks.some((book) => book.id === story.id) ? "Refresh Mac backup" : "Back up to Mac"}</button> : null}
              <button className="text-button" onClick={() => setConfirmAction({ kind: "remove-archive", story })} disabled={shelfActionsBusy || backupBusy === story.id}><AppIcon icon={Trash2} />{isRemoving ? "Removing…" : "Remove from phone"}</button>
              </div></details>
              {backupStatus[story.id] ? <p className="book-backup-status" role="status">{backupStatus[story.id]}</p> : macBooks.some((book) => book.id === story.id) ? <p className="book-backup-status"><AppIcon icon={ShieldCheck} />Mac backup saved</p> : null}
            </div>
          </article>;
        })}</div> : <div className="story-shelf-empty"><span><AppIcon icon={Library} /></span><div><h3>{archivedStories.length ? "No matching stories" : "The shelf is ready"}</h3><p>{archivedStories.length ? "Try another title or choose Show all. Tap a book’s star to add it to favorites." : "Save a finished story and its real cover will appear here. You can also restore a Mac backup below."}</p></div></div>}
      </section>
      <details className="mac-library" open onToggle={(event) => { if (event.currentTarget.open) void refreshMacBooks(); }}>
        <summary><AppIcon icon={Cloud} /><span>Mac library</span><span>{macBooks.length ? `${macBooks.length} saved` : "Keep books safe"}</span></summary>
        <p>Backups keep all nine pictures and downloaded narration, plus favorites and feedback. They stay on your home server when a phone copy is removed. Pages without saved narration use the device voice after restoring.</p>
        <div className="mac-library-actions"><button type="button" className="secondary-button" disabled={macLibraryBusy} onClick={() => void refreshMacBooks()}><AppIcon icon={RefreshCw} />Refresh list</button><button type="button" className="secondary-button" disabled={Boolean(backupBusy) || !archivedStories.some((book) => book.pictureCount === 9)} onClick={() => void backUpShelf()}><AppIcon icon={Cloud} />Back up phone books</button></div>
        <p role="status">{macLibraryStatus}</p>
        {visibleMacBooks.length ? <ul className="mac-book-list">{visibleMacBooks.map((book) => <li key={book.id}><div><strong>{book.title}</strong><span>{book.pictureCount} pictures · {book.narrationCount} narrated pages · {formatArchiveDate(book.backedUpAt)}</span></div><button type="button" className="secondary-button" disabled={Boolean(backupBusy)} onClick={() => void restoreBook(book)}><AppIcon icon={Download} />{backupBusy === book.id ? "Working…" : archivedStories.some((story) => story.id === book.id) ? "Open Mac copy" : "Download & read"}</button></li>)}</ul> : null}
      </details>
      <details className="adventure-map" id="adventure-map"><summary><AppIcon icon={MapPinned} /><span>Sam’s adventure map</span><span>{storyLedger.length} remembered</span><AppIcon icon={ChevronDown} /></summary>
        <p className="map-introduction">Past adventures help each new story find a different path.</p>
        {storyLedger.length > 0 ? <ol className="adventure-ledger">{storyLedger.map((entry, index) => {
          const world = STORY_WORLDS[canonicalStoryWorldId(entry.worldId)];
          const villain = entry.villainId ? STORY_VILLAINS[canonicalStoryVillainId(entry.villainId)] : null;
          const entryIntensity = entry.intensity ?? "MILD";
          return <li key={entry.id} className={`adventure-entry adventure-${entry.creationType.toLowerCase()}`}>
            <span className="adventure-route" aria-hidden="true">{index + 1}</span>
            <div className="adventure-entry-heading"><span className="scenario-icon"><AppIcon icon={entry.creationType === "VEHICLE" ? CarFront : entry.creationType === "STRUCTURE" ? BrickWall : entry.creationType === "CHARACTER" ? Ghost : Sparkles} /></span><div><p className="eyebrow">{entry.creationType === "NONE" ? "adventure" : entry.creationType.toLowerCase()} · {formatArchiveDate(entry.completedAt)}</p><h3>{entry.creationName || "Sam’s adventure"}</h3><em className={`intensity-badge intensity-${entryIntensity.toLowerCase()}`}>{INTENSITY_LABELS[entryIntensity]}</em></div></div>
            <p>{entry.summary}</p>
            <dl><div><dt>World</dt><dd>{world?.name ?? entry.worldName}</dd></div><div><dt>Cast</dt><dd>{villain?.name ?? entry.villainName ?? "Story-led cast"}</dd></div></dl>
            {entry.callbackUsed ? <p className="adventure-callback"><AppIcon icon={Bookmark} /><span>Callback: {entry.callbackUsed}</span></p> : null}
            {entry.safeEndingHook ? <p className="adventure-hook"><AppIcon icon={Sparkles} /><span>Next-adventure hook: {entry.safeEndingHook}</span></p> : null}
            <button type="button" className="text-button adventure-return" onClick={() => void startNewBuildInWorld(entry)}><AppIcon icon={MapPinned} />Return to an adventure</button>
          </li>;
        })}</ol> : <div className="story-shelf-empty"><span><AppIcon icon={MapPinned} /></span><div><h3>The first pin is waiting</h3><p>Finish a story and its world will appear here.</p></div></div>}
      </details>
      <section className="sample-link-row"><button className="sample-link" onClick={openSample}><AppIcon icon={BookOpen} />Read the sample</button></section>
      </div>
      <footer><span>Finished books stay on the home server. Download favorites for bedtime.</span><span><a href="/open-source-notices.txt">Open-source notices</a></span></footer>
      {confirmationCopy ? <div className="dialog-backdrop" onMouseDown={(event) => { if (event.currentTarget === event.target && !confirmBusy) setConfirmAction(null); }}><section ref={confirmDialog} className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message"><span className="dialog-icon"><AppIcon icon={confirmationCopy.destructive ? Trash2 : Sparkles} /></span><h2 id="confirm-title">{confirmationCopy.title}</h2><p id="confirm-message">{confirmationCopy.message}</p><div className="dialog-actions"><button ref={confirmCancelButton} className="secondary-button" onClick={() => setConfirmAction(null)} disabled={confirmBusy}>Keep it</button><button className={`primary-button compact ${confirmationCopy.destructive ? "danger" : ""}`} onClick={() => void confirmPendingAction()} disabled={confirmBusy}>{confirmBusy ? "One moment…" : confirmationCopy.confirmLabel}</button></div></section></div> : null}
    </main>
  );
}
