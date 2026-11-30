import { createArtworkContinuationToken, readArtworkContinuationToken } from "../artwork-continuation.js";
import { STORY_IMAGE_MODEL, STORY_IMAGE_COMPLEXITY, STORY_IMAGE_QUALITY } from "../image-rendering.js";
import { readImageResult } from "../image-result.js";
import { samAppearance, samOutfit } from "../../sam-wardrobe.js";
import {
  CHARACTER_CHECK_THRESHOLD,
  CHARACTER_CHECK_TIMEOUT_MS,
  characterCheckCorrection,
  characterCheckFailureCode,
  characterCheckPasses,
  checkPageCharacter,
} from "./character-check.js";
import { recordGenerationOutcome } from "../generation-ledger.js";
import { canonicalBadGuyId } from "../generate-story/story-generator.js";
import {
  storyVillain,
  storyWorld,
  supportingCharacter,
} from "../../story-assets.js";
import {
  artGenerationClaimKey,
  createPageOneAnchorToken,
  drawingMatchesToken,
  pageOneAnchorMatchesToken,
  readArtToken,
  vehicleStateMatchesToken,
  vehicleStateTimelineFromStory,
} from "../generation-token.js";
import { customVillainSnapshotMatchesId } from "../custom-villain-snapshot.js";
import { ORIGINAL_WORLD_ID, normalizeStoryDesign } from "../../story-design.js";

const PROVIDER_DEADLINE_MS = 130_000;
const PAGE_REQUEST_BUDGET_MS = 140_000;
const PROVIDER_ATTEMPTS = 2;
const MAX_REFERENCE_BYTES = 2_000_000;
const MAX_IMAGE_DATA_URL_LENGTH = 6_500_000;

export async function createPageImageResponse(request, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.nowImpl ?? Date.now;
  const startedAt = now();
  try {
    const body = await request.json();
    const pageNumber = Number(body.pageNumber);
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 9) {
      return Response.json({ error: "Please choose a valid story page." }, { status: 400 });
    }

    const hasAnchorData = body.pageOneAnchorDataUrl !== undefined && body.pageOneAnchorDataUrl !== null;
    const hasAnchorToken = body.pageOneAnchorToken !== undefined && body.pageOneAnchorToken !== null;
    if (pageNumber === 1 && (hasAnchorData || hasAnchorToken)) {
      return Response.json({ error: "The first page creates the story’s consistency reference." }, { status: 400 });
    }
    if (pageNumber > 1 && (!hasAnchorData || !hasAnchorToken)) {
      return Response.json({ error: "Paint page one first so the remaining pages can stay visually consistent." }, { status: 400 });
    }
    if (hasAnchorData !== hasAnchorToken) {
      return Response.json({ error: "The page-one consistency reference is incomplete." }, { status: 400 });
    }
    if (hasAnchorData && !isSupportedImage(body.pageOneAnchorDataUrl)) {
      return Response.json({ error: "The page-one consistency reference could not be opened." }, { status: 400 });
    }
    const hasVehicleStateData = body.vehicleStateDataUrl !== undefined && body.vehicleStateDataUrl !== null;
    const hasVehicleStateToken = body.vehicleStateToken !== undefined && body.vehicleStateToken !== null;
    if (hasVehicleStateData !== hasVehicleStateToken) {
      return Response.json({ error: "The vehicle-state reference is incomplete." }, { status: 400 });
    }
    if (hasVehicleStateData && !isSupportedImage(body.vehicleStateDataUrl)) {
      return Response.json({ error: "The vehicle-state reference could not be opened." }, { status: 400 });
    }

    if (!options.apiKey) {
      return Response.json(
        { error: "Live page artwork still needs its private OpenAI connection." },
        { status: 503 },
      );
    }

    const continuation = body.continuationToken && options.allowArtworkContinuation === true
      ? await readArtworkContinuationToken(body.continuationToken, { body, scope: "page-image" }, options.apiKey) : null;
    if (body.continuationToken !== undefined && !continuation) {
      return Response.json({ error: "This picture continuation could not be verified." }, { status: 403 });
    }

    const plan = await readArtToken(body.artToken, options.apiKey);
    if (!plan) {
      return Response.json({ error: "This story’s private art pass expired. Make the story again." }, { status: 403 });
    }
    const samAdventure = plan.storyMode === "sam-adventure";
    if (!samAdventure && !isSupportedImage(body.drawingDataUrl)) {
      return Response.json({ error: "The page painter needs the uploaded creation." }, { status: 400 });
    }
    if (samAdventure && body.drawingDataUrl != null && body.drawingDataUrl !== "") {
      return Response.json({ error: "This Sam adventure has no uploaded creation." }, { status: 400 });
    }
    if (!(await drawingMatchesToken(samAdventure ? "" : body.drawingDataUrl, plan.drawingDigest))) {
      return Response.json({ error: "This story’s private art pass expired. Make the story again." }, { status: 403 });
    }
    if (plan.version === 3 && plan.kind === "narration") {
      return Response.json({ error: "This pass reads stories aloud; it cannot paint pages." }, { status: 403 });
    }
    if (plan.version === 3 && plan.kind === "provisional" && pageNumber > plan.pages.length) {
      return Response.json(
        { error: "That page is still being written. Please paint it when the story reaches it." },
        { status: 409 },
      );
    }
    const scene = pageScene(plan, pageNumber);
    const needsVehicleStates = plan.creationType === "VEHICLE"
      && !(plan.scenePlanVersion === 1 && plan.vehicleStatesRequired === false);
    if (needsVehicleStates && !hasVehicleStateData) {
      return Response.json(
        { error: "Paint the vehicle’s four story states before painting its pages." },
        { status: 409 },
      );
    }
    if (plan.creationType !== "VEHICLE" && hasVehicleStateData) {
      return Response.json({ error: "This creation does not use vehicle-state artwork." }, { status: 400 });
    }
    if (hasVehicleStateData && !(await vehicleStateMatchesToken({
      token: body.vehicleStateToken,
      artToken: body.artToken,
      imageDataUrl: body.vehicleStateDataUrl,
    }, options.apiKey))) {
      return Response.json({ error: "The vehicle-state reference does not belong to this story." }, { status: 403 });
    }
    if (hasAnchorData && !(await pageOneAnchorMatchesToken({
      token: body.pageOneAnchorToken,
      artToken: body.artToken,
      imageDataUrl: body.pageOneAnchorDataUrl,
    }, options.apiKey))) {
      return Response.json({ error: "The page-one consistency reference does not belong to this story." }, { status: 403 });
    }

    const storyDesign = normalizeStoryDesign(plan.storyDesign);
    const originalWorld = plan.worldId === ORIGINAL_WORLD_ID;
    const selectedWorld = originalWorld && storyDesign?.setting.kind === "original"
      ? { id: ORIGINAL_WORLD_ID, name: storyDesign.setting.name, terrain: storyDesign.setting.description, palette: storyDesign.setting.palette }
      : storyWorld(plan.worldId ?? plan.scenario);
    const scenario = selectedWorld
      ? `${selectedWorld.name} — ${selectedWorld.terrain}. Palette: ${selectedWorld.palette}.`
      : "";
    // Art passes signed before the rename still carry the old villain ids.
    plan.badGuy = plan.badGuy === null ? null : canonicalBadGuyId(plan.badGuy);
    const customVillain = plan.badGuy === null
      ? null
      : customVillainSnapshotMatchesId(plan.customVillainSnapshot, plan.badGuy);
    const villain = customVillain ?? (plan.badGuy === null ? null : storyVillain(plan.badGuy));
    // Keep the future weakness out of the villain's ordinary visual descriptor.
    // An activation phrase on pages 4–6 can make a painter illustrate that
    // future state even when the same prompt says not to. Pages 7 and 8 receive
    // the signed insight and action separately in villainSolutionVisualLock.
    const motiveForThisPage = villain && !scene && pageNumber >= 8
      ? ` Motive: ${villain.motive}.`
      : "";
    const selectedBadGuy = villain
      ? scene
        ? `${villain.name}: ${villain.description}. Scale: ${villain.scale}. Its action and role on this page come only from the signed scene, not from its catalogue habits.`
        : `${villain.name}: ${villain.description}.${motiveForThisPage} Method: ${villain.method ?? villain.description} Tell: ${villain.tell ?? "its physical trace"} Scale and temperament: ${villain.scaleAndTemperament ?? villain.scale}.`
      : null;
    if (!scenario || (plan.badGuy !== null && !selectedBadGuy)) {
      return Response.json({ error: "This story recipe could not be verified." }, { status: 400 });
    }

    const pagePlan = plan.pages[pageNumber - 1];
    const signedCharactersPresent = getSignedPageCharacters(plan, pagePlan);
    const childName = "Sam";
    const creationName = cleanText(plan.creationName, 90) || "Sam’s creation";
    if (signedCharactersPresent.length < 1) {
      return Response.json({ error: "This page’s cast could not be verified." }, { status: 400 });
    }
    // New story designs can open in an encounter and establish that cast in the
    // first anchor. Older passes retain their original hero-only contract.
    if (pageNumber === 1 && ((!storyDesign && signedCharactersPresent.length !== (samAdventure ? 1 : 2))
      || !hasExactCharacter(signedCharactersPresent, childName)
      || (!samAdventure && !hasExactCharacter(signedCharactersPresent, creationName)))) {
      if (storyDesign) return Response.json({ error: samAdventure ? "The first page must contain Sam." : "The first page must contain Sam and his creation." }, { status: 400 });
      return Response.json({ error: samAdventure ? "The first page must contain only Sam." : "The first page must contain only Sam and his creation." }, { status: 400 });
    }

    const selectedBadGuyNames = villain
      ? [villain.name, ...(Array.isArray(villain.legacyNames) ? villain.legacyNames : [])]
      : [];
    const signedBadGuyPresent = selectedBadGuyNames.some(
      (name) => hasExactCharacter(signedCharactersPresent, name),
    );
    // Version-three story passes minted before page 7 joined the villain's
    // locked cast can still paint the discovery coherently. Both the selected
    // villain and the insight come from the signed token; request data cannot
    // opt a villain into the page. New outlines include the villain on 4–8.
    const legacyPageSevenDiscovery = !scene && pageNumber === 7
      && villain !== null
      && !signedBadGuyPresent
      && Boolean(cleanText(plan.page7Insight, 450));
    const effectiveCharactersPresent = legacyPageSevenDiscovery
      ? [...signedCharactersPresent, villain.name]
      : signedCharactersPresent;
    const badGuyPresent = signedBadGuyPresent || legacyPageSevenDiscovery;
    const charactersPresent = badGuyPresent
      ? canonicalizeVillainCast(effectiveCharactersPresent, villain)
      : effectiveCharactersPresent;
    const pageBadGuyId = badGuyPresent ? plan.badGuy : null;
    const pageBadGuy = badGuyPresent ? selectedBadGuy : null;
    const support = supportingCharacter(plan.supportingCharacterId);
    const supportPresent = support && hasExactCharacter(charactersPresent, support.name);
    const pageSupportingCharacterId = supportPresent ? support.id : null;

    if (typeof options.loadCanonicalReferences !== "function") {
      return Response.json({ error: "The page painter’s character references are unavailable." }, { status: 503 });
    }
    let references;
    try {
      references = await options.loadCanonicalReferences({
        badGuy: pageBadGuyId,
        customVillainSnapshot: badGuyPresent ? customVillain : null,
        worldId: selectedWorld.id,
        ...(originalWorld ? { storySetting: storyDesign.setting } : {}),
        pageNumber,
        intensity: normalizeIntensity(plan.intensity),
        supportingCharacterId: pageSupportingCharacterId,
        scene,
      });
    } catch (error) {
      console.error("Canonical page-art references failed to load", error instanceof Error ? error.message : error);
      return Response.json({ error: "The page painter’s character references are unavailable." }, { status: 503 });
    }
    if (!isCanonicalReference(references?.style)
      || !isCanonicalReference(references?.sam)
      || (!originalWorld && !isCanonicalReference(references?.world))
      || (pageBadGuyId !== null && !isCanonicalReference(references?.villain))
      || (references?.villainContext !== undefined
        && !isCanonicalReference(references.villainContext))
      || (pageSupportingCharacterId !== null && !isCanonicalReference(references?.supporting))) {
      return Response.json({ error: "The page painter’s character references are unavailable." }, { status: 503 });
    }

    if (!continuation && typeof options.claimGeneration === "function") {
      let claim;
      try {
        claim = await options.claimGeneration({
          artToken: artGenerationClaimKey(plan, body.artToken),
          pageNumber,
          tokenExpiresAt: plan.expiresAt,
        });
      } catch (error) {
        console.error("Page-art spending guard failed", error instanceof Error ? error.message : error);
      }
      if (!claim?.ok) {
        if (claim?.status === 429) {
          console.warn("StoryGen page generation limit reached", {
            reason: claim.reason,
            retryAfterSeconds: claim.retryAfterSeconds,
          });
        }
        return spendingGuardResponse(claim);
      }
    }

    const referenceInputs = [];
    const addReference = (blob, filename, rule) => {
      const number = referenceInputs.length + 1;
      referenceInputs.push({ blob, filename, rule: `- Reference image ${number} ${rule}` });
    };
    addReference(references.style, "storygen-style-anchor.webp", "is the definitive rendering-style plate. Match its warm paper, watercolor-and-colored-pencil edges, cut-paper depth, palette discipline, and expressive painted finish. Keep the same rendering language while following this story intensity’s required lighting and contrast; do not copy the plate’s calm illumination, scene, or characters.");
    const expectedSam = !storyDesign || hasExactCharacter(charactersPresent, "Sam");
    addReference(references.sam, "sam-character-reference.webp", !expectedSam
      ? "identifies Sam for continuity only. Sam is absent from this signed cutaway; do not add him or copy a child from this reference. Match the painted style while showing only the listed cast."
      : samOutfit(plan.samOutfitId) ? "is Sam’s IDENTITY reference. Match his face, hair, skin tone, age, proportions and painted style. Its clothes are NOT this book’s outfit: use the signed outfit below instead." : "is the canonical character sheet for Sam. Follow his face, hair, clothing, age, and proportions exactly.");
    if (!samAdventure) addReference(dataUrlToBlob(body.drawingDataUrl), "sam-uploaded-creation.jpg", `is Sam’s uploaded drawing or photographed build. Reinterpret it as the polished story creation called "${creationName}" while retaining its recognizable child-made shapes, colors, parts, and quirks.`);
    if (!originalWorld) addReference(references.world, `world-${selectedWorld.id}-page-${pageNumber}.webp`, scene
      ? `is a visual vocabulary reference for the signed ${scene.locationKind} location. Borrow its materials and architectural language to create “${cleanText(scene.location, 240)}”. The signed scene's exact location, time of day, lighting, action and camera take precedence over this plate's composition, weather, hazards and illumination. Do not copy damage or danger merely because it appears in the plate.`
      : `is the canonical location plate for page ${pageNumber} in ${selectedWorld.name}. Preserve its architecture, terrain, palette, materials, landmark language, and atmosphere while composing a fresh camera angle for the locked action.`);
    if (pageBadGuyId !== null) {
      addReference(references.villain, `${pageBadGuyId}-reference.webp`, "is the canonical villain sheet. Preserve that villain’s face, colors, clothing, props, and proportions while creating a new pose.");
      if (references.villainContext) {
        const contextKind = references.villainContextKind === "lair" ? "lair" : "menace";
        addReference(
          references.villainContext,
          `${pageBadGuyId}-${contextKind}.webp`,
          scene
            ? "shows this villain's physical construction and scale during motion. Use it only for identity and mass; this page's signed action determines its behavior, surroundings and actual degree of menace."
            : contextKind === "menace"
            ? "is the canonical peak-menace plate for this original villain. Preserve its industrial scale, mass, movement mechanics, and most intimidating silhouette, but create the exact new action and camera angle required by this page."
            : "is the canonical lair plate for this original villain. Preserve its materials, machinery, stored objects, entrances, and landmark shapes when the locked scene reaches or overlooks the lair; never replace the selected story world or force the scene indoors.",
        );
      }
    }
    if (pageSupportingCharacterId !== null) {
      addReference(references.supporting, `${pageSupportingCharacterId}-reference.webp`, `is the canonical sheet for ${support.name}. Preserve that helper’s face, colors, clothing, props, and proportions while creating a new pose.`);
    }
    if (hasVehicleStateData) {
      const state = vehicleStateForPage(plan, pageNumber);
      addReference(dataUrlToBlob(body.vehicleStateDataUrl), "vehicle-four-state-reference.webp", scene
        ? `is this story's vehicle continuity sheet: top-left BUILT, top-right the first declared DAMAGED state (or BUILT if none), bottom-left the first declared ADAPTED state (or BUILT if none), bottom-right FINAL. Use ${state} as the closest identity reference; the signed scene's exact vehicle change is authoritative, including any later explicitly declared alteration. Never copy an undeclared break, upgrade, or lighting change. ${vehicleStateCausalReferenceRule(plan, pageNumber, state)}`
        : `is this story’s signed four-state vehicle sheet in fixed order: top-left BUILT, top-right DAMAGED, bottom-left UPGRADED, bottom-right NIGHT-LIT. For this page, use the ${state} quadrant as the exact machine-state reference while keeping the same vehicle identity. ${vehicleStateCausalReferenceRule(plan, pageNumber, state)}`);
    }
    if (hasAnchorData) {
      addReference(dataUrlToBlob(body.pageOneAnchorDataUrl), "page-one-consistency-reference.webp", storyDesign
        ? "is the signed page-one continuity anchor from this story. Match the established rendering, outfit, palette, materials and proportions of returning listed figures only, while creating this page's new action. Reuse its background geometry only when this scene returns to the same location; otherwise follow this page's named location. Never carry an absent character into the picture."
        : `is the signed page-one continuity anchor from this story. Match its established rendering of ${samAdventure ? "Sam" : `Sam and "${creationName}"`}, including this book’s outfit, palette, materials, and proportions, but make the new action and composition required here.`);
    }

    const paintOnce = (correctionNote) => {
      const remainingMs = PAGE_REQUEST_BUDGET_MS - (now() - startedAt) - 4_000;
      if (remainingMs <= 0) throw new ProviderTimeoutError();
      const form = new FormData();
      form.append("model", STORY_IMAGE_MODEL);
      form.append("complexity", STORY_IMAGE_COMPLEXITY);
      for (const reference of referenceInputs) form.append("image[]", reference.blob, reference.filename);
      const prompt = buildImagePrompt(
        plan,
        scenario,
        pageBadGuy,
        pageNumber,
        charactersPresent,
        referenceInputs.map((reference) => reference.rule).join("\n"),
      );
      form.append("prompt", correctionNote ? `${prompt}\n\n${correctionNote}` : prompt);
      form.append("size", "1536x1024");
      form.append("quality", STORY_IMAGE_QUALITY);
      form.append("output_format", "webp");
      form.append("output_compression", "82");
      form.append("background", "opaque");
      form.append("moderation", "auto");
      form.append("n", "1");
      form.append("stream", "true");
      form.append("partial_images", "1");
      return fetchOpenAIImageWithRetry({
        fetchImpl,
        form,
        apiKey: options.apiKey,
        maxStartAttempts: correctionNote ? undefined : continuation?.maxStartAttempts,
        requestSignal: request.signal,
        timeoutMs: Math.min(options.providerTimeoutMs ?? PROVIDER_DEADLINE_MS, remainingMs),
        randomImpl: options.randomImpl ?? Math.random,
        sleepImpl: options.sleepImpl,
      });
    };

    const { response: openAIResponse, body: responseBody } = await paintOnce("");

    if (!openAIResponse.ok) {
      console.error("OpenAI page image request failed", {
        status: openAIResponse.status,
        code: responseBody.error?.code,
        type: responseBody.error?.type,
        requestId: getProviderRequestId(openAIResponse),
      });
      const pending = options.allowArtworkContinuation === true && responseBody.error?.code === "image_job_pending"
        && [1, 2].includes(responseBody.error?.continuationStartAttempts);
      const continuationToken = pending ? await createArtworkContinuationToken({ body, scope: "page-image",
        maxStartAttempts: responseBody.error.continuationStartAttempts,
        expiresAt: Math.min(plan.expiresAt, Date.now() + 600_000) }, options.apiKey) : null;
      return Response.json(
        { error: getOpenAIUserMessage(openAIResponse.status, responseBody.error),
          ...(continuationToken ? { artworkPending: true, continuationToken } : {}),
          ...(["image_job_pending", "image_start_retryable"].includes(responseBody.error?.code) ? { retryableArtwork: true } : {}) },
        { status: openAIResponse.status === 429 ? 429 : 502 },
      );
    }

    const imageBase64 = responseBody.data?.[0]?.b64_json;
    if (!isWebpBase64(imageBase64)) {
      return Response.json({ error: "This page’s artwork came back incomplete. Try painting it again." }, { status: 502 });
    }

    // Polling an accepted image is free, but judging a completed image is a
    // separate paid call. Bound delivery replays without charging pending polls
    // against the budget needed to finish the book's other pictures.
    if (options.checkPageCharacter === true && typeof options.claimCharacterCheck === "function") {
      let claim;
      try {
        claim = await options.claimCharacterCheck({
          artToken: artGenerationClaimKey(plan, body.artToken), pageNumber, tokenExpiresAt: plan.expiresAt,
        });
      } catch (error) {
        console.error("Page-art check guard failed", error instanceof Error ? error.message : error);
      }
      if (!claim?.ok) return spendingGuardResponse(claim);
    }
    const imageDataUrl = await deliverVerifiedPage({
      imageDataUrl: `data:image/webp;base64,${imageBase64}`,
      references,
      pageNumber,
      paintOnce,
      options,
      plan,
      artToken: body.artToken,
      fetchImpl,
      elapsedMs: () => Math.max(0, now() - startedAt),
    });
    const pageOneAnchorToken = pageNumber === 1
      ? await createPageOneAnchorToken({ artToken: body.artToken, imageDataUrl }, options.apiKey)
      : undefined;
    return Response.json(
      { pageNumber, imageDataUrl, ...(pageOneAnchorToken ? { pageOneAnchorToken } : {}) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof ProviderTimeoutError) {
      return Response.json(
        { error: "This page took too long to paint. Please try painting it again.", retryableArtwork: true },
        { status: 504 },
      );
    }
    console.error("Page image generation failed", error instanceof Error ? error.message : error);
    return Response.json(
      { error: "Something interrupted this page’s artwork. Please try painting it again." },
      { status: 500 },
    );
  }
}

function isWebpBase64(value) {
  if (typeof value !== "string" || value.length < 100) return false;
  try {
    const header = atob(value.slice(0, 32));
    return header.length >= 12
      && header.slice(0, 4) === "RIFF"
      && header.slice(8, 12) === "WEBP";
  } catch {
    return false;
  }
}

function spendingGuardResponse(claim) {
  const status = claim?.status === 429 ? 429 : 503;
  const headers = claim?.retryAfterSeconds
    ? { "Retry-After": String(Math.max(1, Math.ceil(claim.retryAfterSeconds))) }
    : undefined;
  return Response.json(
    {
      error: claim?.error || "StoryGen paused painting to protect the family’s API credits. Please try again shortly.",
      ...(claim?.reason ? { limitReason: claim.reason } : {}),
      ...(claim?.retryAfterSeconds ? { retryAfterSeconds: claim.retryAfterSeconds } : {}),
    },
    { status, ...(headers ? { headers } : {}) },
  );
}

export function buildImagePrompt(plan, scenario, badGuy, pageNumber, charactersPresent, referenceRules) {
  if (plan.storyMode === "sam-adventure") return buildSamAdventureImagePrompt(plan, scenario, badGuy, pageNumber, charactersPresent, referenceRules);
  const storyDesign = normalizeStoryDesign(plan.storyDesign);
  const designedCast = visibleStoryCast(storyDesign, charactersPresent);
  const designedOpponent = designedCast.some((character) => ["rival", "opponent"].includes(character.role));
  const showSam = !storyDesign || hasExactCharacter(charactersPresent, "Sam");
  const showCreation = !storyDesign || hasExactCharacter(charactersPresent, plan.creationName);
  const page = plan.pages[pageNumber - 1];
  const scene = pageScene(plan, pageNumber);
  const intensity = normalizeIntensity(plan.intensity);
  const highIntensity = intensity !== "MILD";
  const creationName = cleanText(plan.creationName, 90) || "Sam’s creation";
  const drawingHint = cleanText(plan.drawingHint, 120);
  const drawingSummary = cleanText(plan.drawingSummary, 300);
  // A selected villain can be described in the global visual bible. Withhold
  // that global field on pages where the locked outline excludes the villain,
  // so the page-local cast gate cannot be undermined by a textual reference.
  const visualBible = storyDesign ? storyFirstPropContinuity(plan, storyDesign)
    : (plan.badGuy !== null && !badGuy) ? "" : verbatimText(plan.visualBible);
  const moral = highIntensity ? "" : verbatimText(plan.moral);
  const costOfFailure = scene ? "" : verbatimText(plan.costOfFailure);
  const lastingConsequence = scene ? "" : verbatimText(plan.lastingConsequence);
  const safeEndingHook = verbatimText(plan.safeEndingHook);
  const tickingResource = scene ? "" : pageResourceContinuity(plan.tickingResource, pageNumber);
  const resourceVisualLock = !scene && highIntensity
    ? (highIntensityResourceVisualLock(plan.tickingResource, pageNumber)
      || postPeakResourceVisualLock(plan.tickingResource, pageNumber))
    : "";
  const vehicleContinuity = plan.creationType === "VEHICLE"
    ? vehicleStateContinuity(plan, pageNumber)
    : "";
  const villainSolutionLock = scene ? "" : villainSolutionVisualLock(plan, pageNumber);
  const creationDescriptors = Array.isArray(plan.creationDescriptors)
    ? plan.creationDescriptors.filter((value) => typeof value === "string" && value.length > 0)
    : [];
  const physicalFeatures = scene && Array.isArray(plan.physicalFeatures)
    ? [...new Set([...creationDescriptors, ...plan.physicalFeatures.filter((value) => typeof value === "string" && value.length > 0)])]
    : creationDescriptors;
  const pageTitle = cleanText(page.title, 100);
  const pageText = verbatimText(page.text);
  const pageBeat = verbatimText(page.beat) || pageText;
  const pageMood = verbatimText(page.mood) || "Honor the emotional mood and character feelings stated in the story action.";
  const illustrationPrompt = verbatimText(page.illustrationPrompt);
  const allowedCast = charactersPresent.map((character) => cleanText(character, 90));
  const allowedCastList = allowedCast.map((character) => `"${character}"`).join(", ");
  const pageOneAnchorRule = pageNumber === 1
    ? storyDesign ? "PAGE-ONE ANCHOR CONTENT\n- Establish Sam, the creation and exactly the signed visible cast in the actual opening action. Preserve their identities on subsequent pages; this is a story scene, not a character sheet." : `PAGE-ONE ANCHOR CONTENT
- Child: Sam.
- Creation: "${creationName}".
- Setting: only the page-one setting described in the locked story action and illustrator’s scene plan below.
- Sam and "${creationName}" are the only two figures in this anchor image.`
    : "";

  return `Create one brand-new landscape ${highIntensity ? "painted adventure-book illustration for readers aged 7–10" : "children’s picture-book illustration"} for page ${pageNumber} of "${cleanText(plan.storyTitle, 120)}".

REFERENCE RULES
${referenceRules}
${drawingHint ? `- The parent’s authoritative label is "${drawingHint}". Preserve that meaning and spelling; do not guess a different word from the picture.` : "- No parent label was supplied, so follow the story’s creation name and fixed physical descriptors."}
- Produce a completely fresh scene. Do not copy either reference as a flat picture, framed drawing, collage, split screen, photograph, character sheet, or page-within-a-page.
${scene ? `- Follow the signed scene for Sam’s position: riding, standing, crouching or walking alongside the creation. Do not turn an explicitly on-foot action into driving. Preserve stated counts and positions of distinctive parts such as wings, flags and unusual appendages; do not invent extra mirrored copies for perspective.` : `- If "${creationName}" is a vehicle Sam could ride — a car, truck, boat, plane, rocket, anything with a seat, deck, or saddle — show Sam riding IN or ON it, hands on the wheel or controls, whenever the page shows travel or action. He is its driver, never a pedestrian walking beside his own vehicle. Show him dismounted only when this page's story action explicitly has him leave it.`}

FIXED PHYSICAL DESCRIPTORS — preserve every detail below verbatim in the rendered design
${showSam ? `- ${samAppearance(plan)}` : "- Sam is absent from this cutaway. Do not add him or a replacement child."}
${showCreation ? physicalFeatures.length > 0 ? physicalFeatures.map((descriptor) => `- ${descriptor}`).join("\n") : `- Preserve the uploaded creation exactly as specified by the visual bible and reference image 2.` : "- The uploaded creation is absent from this cutaway. Its reference is identity context only."}
${badGuy ? `- ${badGuy}` : designedOpponent ? "- The planned opponent follows only this page's signed action; do not invent an extra threat." : "- There is no villain on this page. Do not add a sinister character, looming watcher, or hidden shadow figure."}
${storyDesignArtDirection(storyDesign, designedCast)}

${visualBible ? storyDesign ? propContinuityDirection(visualBible) : `VISUAL BIBLE — binding and reproduced verbatim
${visualBible}` : ""}

STORY CONTINUITY
- Intensity: ${intensity}. ${scene ? "This is the story's upper bound for danger, not a requirement to make every page tense. Follow this page's signed tension and lighting exactly." : "This one setting controls the stakes, menace, composition, lighting, and energy; do not dilute it into a calmer register."}
- Story world: ${scenario}.
- Uploaded creation summary: ${drawingSummary}.
- Separate vehicle facing from travel direction. If this page shows reversing away from a threat, keep the nose and front windscreen facing the threat and the rear toward the escape route. The vehicle moves rear-first without turning around; Sam looks over his shoulder toward the rearward escape route. Make that relationship readable in the chosen camera angle. This rule adds no threat or reversing action when the story does not call for one.
${moral ? `- Overall story heart: ${moral}` : ""}
${costOfFailure ? `- Named cost of failure: ${costOfFailure}` : ""}
${tickingResource ? `- Tightening resource or deadline: ${tickingResource}` : ""}
${resourceVisualLock}
${lastingConsequence ? `- Signed lasting consequence: ${lastingConsequence} Do not show it before the locked action causes it; after it happens, keep it visibly true and never repair, replace, or restore it by magic.` : ""}
${vehicleContinuity}
${villainSolutionLock}
${pageNumber === 9 && safeEndingHook ? `- Safe ending hook: ${safeEndingHook} Show it only as a small background clue after physical safety is unmistakable, never as an immediate threat.` : ""}

REQUIRED CAST — EXCLUSIVE
- The complete allowed cast for this page is exactly: ${allowedCastList}.
${storyDesign ? "- Show every listed individual, creation or group. A group explicitly listed in the signed cast authorizes its visible members; do not require a separate character-design entry for every member.\n- Do not add unlisted people, creatures, silhouettes, crowds or distant watchers." : "- Show every listed character or living creation, and no one else.\n- Do not add any other person, creature, face, silhouette, shadow figure, background crowd, or distant watcher."}
${showSam && showCreation ? `- Sam and "${creationName}" are two distinct focal characters. Do not merge them.` : "- This cutaway includes only the signed visible cast, even when the references show other figures."}
${badGuy ? `- Show the selected villain described above because the locked page outline includes them. The creation is not the villain. The villain must have a clearly visible face and body and cannot be replaced by a logo, gear, shadow, prop, symbol, building, or distant hidden figure.` : showSam && showCreation ? `- Show both Sam and "${creationName}" clearly in the same scene.` : ""}
${pageOneAnchorRule}

PAGE SCENE
- Page title: ${pageTitle}.
- Story action (verbatim): ${pageText}
- Narrative beat (verbatim): ${pageBeat}
- Page mood (verbatim and binding): ${pageMood}
- Illustrator’s scene plan (verbatim): ${illustrationPrompt}
- Honor the page mood exactly through facial expressions, body language, lighting, palette, weather, and composition. Do not replace it with a generic cheerful pose.
${scene ? sceneArtDirection(scene, intensity, false, showSam) : intensityArtDirection({ intensity, pageNumber, hasVillain: Boolean(badGuy), lastingConsequence })}

COMPOSITION AND STYLE
${showSam ? "- Sam must be clearly visible and actively doing the page’s main action." : "- Compose the signed cutaway without Sam."}
${showCreation ? `- "${creationName}" must be clearly visible and important to the action.` : "- Do not insert the absent creation into this scene."}
- Use the definitive style plate exactly as the rendering language: warm tactile paper, watercolor-and-colored-pencil edges, modest cut-paper depth, lively expressions, cinematic landscape composition, and rich but controlled color. Higher intensity changes camera, lighting, scale, and energy—not the established painted style.
- Show one unified moment with a clear focal point and enough background detail to establish the story world.
- No captions, speech bubbles, labels, logos, signatures, watermarks, readable words, UI, borders, or page numbers.`;
}

function buildSamAdventureImagePrompt(plan, scenario, badGuy, pageNumber, charactersPresent, referenceRules) {
  const page = plan.pages[pageNumber - 1];
  const scene = pageScene(plan, pageNumber);
  const intensity = normalizeIntensity(plan.intensity);
  const storyDesign = normalizeStoryDesign(plan.storyDesign);
  const designedCast = visibleStoryCast(storyDesign, charactersPresent);
  const designedOpponent = designedCast.some((character) => ["rival", "opponent"].includes(character.role));
  const showSam = !storyDesign || hasExactCharacter(charactersPresent, "Sam");
  const visualBible = storyDesign ? storyFirstPropContinuity(plan, storyDesign)
    : (plan.badGuy !== null && !badGuy) ? "" : verbatimText(plan.visualBible);
  return `Create one new landscape children's adventure-book illustration for page ${pageNumber} of "${cleanText(plan.storyTitle, 120)}".

REFERENCE RULES
${referenceRules}
- This is a Sam adventure with no uploaded creation. Do not invent a LEGO car, toy companion, vehicle co-hero or placeholder creation. Objects and equipment explicitly established by this page's story are allowed.
${showSam ? "- Follow Sam's canonical reference for his face, hair, age and proportions; the signed outfit below owns his clothing. A page-one continuity reference reinforces this identity but never dictates the new pose or action." : "- Sam is absent from this signed cutaway. His identity reference identifies who must not be added; it is not an instruction to include him or a replacement child."}
- Make one unified scene, not a photograph, character sheet, collage, split screen or framed drawing.

FIXED APPEARANCE
${showSam ? `- ${samAppearance(plan)}` : "- Keep Sam absent, including from reflections and background silhouettes."}
${badGuy ? `- ${badGuy}` : designedOpponent ? "- The planned opponent follows only this page's signed action; do not invent an extra threat." : "- There is no villain visible on this page; do not add a hidden watcher or shadow figure."}
${storyDesignArtDirection(storyDesign, designedCast)}
${visualBible ? storyDesign ? propContinuityDirection(visualBible) : `VISUAL BIBLE\n${visualBible}` : ""}

STORY AND CAST
- World: ${scenario}.
- Intensity: ${intensity}. This bounds the story's danger; follow this page's actual mood, tension and lighting, not a fixed page-number formula.
- The complete visible cast is exactly: ${charactersPresent.map((name) => `"${cleanText(name, 90)}"`).join(", ")}.
${storyDesign ? "- Show every listed individual or group. A group explicitly listed in the signed cast authorizes its visible members; no separate character-design entry is needed for every member. Do not add unlisted people, creatures, silhouettes, crowds or distant watchers." : "- Show every listed figure and no added people, creatures, faces, silhouettes, crowds or distant watchers."}
${pageNumber === 1 ? storyDesign ? "- Page one establishes Sam and exactly the signed visible cast in the actual opening action, not a character-sheet backdrop." : "- Page one is Sam's visual anchor: Sam is the only figure. Use the actual opening location, not a character-sheet backdrop." : "- Preserve established identities and recurring objects while changing the composition to fit this page's action."}
${badGuy ? "- The selected villain must remain recognizable with a readable face and body; do not replace it with a symbol, prop or shadow." : ""}

PAGE SCENE
- Title: ${cleanText(page.title, 100)}.
- Story action (verbatim): ${verbatimText(page.text)}
- Beat: ${verbatimText(page.beat)}.
- Mood: ${verbatimText(page.mood)}.
- Illustrator's scene plan (verbatim): ${verbatimText(page.illustrationPrompt)}
${scene ? sceneArtDirection(scene, intensity, true, showSam) : "- Follow the stated action and setting exactly. Keep danger non-graphic and the final page physically safe."}

COMPOSITION AND STYLE
${showSam ? "- Make Sam's action easy to read and his likeness recognizable." : "- Make the listed cast's action easy to read without adding Sam."} Match the canonical style plate: warm tactile paper, watercolor-and-colored-pencil edges, modest cut-paper depth and expressive painted faces.
- Keep one visible instant, clear geography and a strong focal point. Use scene-appropriate clothing additions only when required by the stated action; preserve Sam's identity underneath.
- No captions, speech bubbles, labels, logos, signatures, watermarks, readable words, UI, borders or page numbers.
- No sexual content, blood, gore, serious injury, death, cruelty, humiliation or weapons aimed at Sam.`;
}

function visibleStoryCast(design, charactersPresent) {
  return design?.cast.filter((character) => hasExactCharacter(charactersPresent, character.name)) ?? [];
}

function propContinuityDirection(value) {
  return `RECURRING OBJECT AND ENVIRONMENT CONTINUITY
${value}
- These facts preserve geometry and materials when an object or place occurs in this page's signed scene. This is not an inventory to illustrate: do not add an object merely because it is described here.
- The signed scene and visible cast determine presence and action. Never use these notes to add a person, creature, outfit, gesture or event; character appearance comes only from the references and this page's planned cast.`;
}

function storyFirstPropContinuity(plan, design) {
  let value = verbatimText(plan.visualBible);
  if (!value) return "";
  const villain = plan.badGuy === null ? null : customVillainSnapshotMatchesId(plan.customVillainSnapshot, plan.badGuy) ?? storyVillain(plan.badGuy);
  const helper = supportingCharacter(plan.supportingCharacterId);
  const names = ["Sam", ...design.cast.map((character) => character.name),
    ...(villain ? [villain.name, ...(villain.legacyNames ?? [])] : []), ...(helper ? [helper.name] : []),
    ...(plan.creationType === "CHARACTER" ? [plan.creationName] : [])].filter(Boolean);
  // New writers keep this field actor-free. If a mixed description slips
  // through, discard it as a whole rather than retaining a pronoun-led fragment
  // of an absent character's appearance. An ordinary possessive object (Sam's
  // lantern) can retain its geometry after its ownership label is removed.
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    const possessive = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}['’]s\\s+`, "giu");
    if (possessive.test(value) && /\b(?:face|hair|eyes|skin|feathers|fur|wings|tail|shirt|trousers|jacket|coat|shoes|boots|outfit|clothes)\b/iu.test(value)) return "";
    value = value.replace(possessive, "the ");
  }
  const normalized = ` ${value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  if (names.some((name) => normalized.includes(` ${name.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `))) return "";
  return value;
}

function storyDesignArtDirection(design, visibleCast) {
  if (!design) return "";
  const setting = design.setting;
  return `BOOK SETTING — SIGNED
- ${setting.name}: ${setting.description}
- Palette: ${setting.palette}.
- Stable places: ${setting.locations.map((location) => `${location.name}: ${location.description}`).join("; ")}.
- Show only the location named by this page's scene. Other places are continuity notes, not extra scenes or backgrounds to combine.
${visibleCast.length ? `PLANNED CAST VISIBLE ON THIS PAGE\n${visibleCast.map((character) => `- ${character.name}: ${character.appearance}. Keep this design consistent, using only the pose and behavior in this page's signed scene.`).join("\n")}` : ""}`;
}

function pageScene(plan, pageNumber) {
  const scene = plan.scenePlanVersion === 1 ? plan.pages?.[pageNumber - 1]?.scene : null;
  return scene && typeof scene === "object" && !Array.isArray(scene) ? scene : null;
}

export function vehicleStateForPage(plan, pageNumber) {
  const scene = pageScene(plan, pageNumber);
  if (scene) {
    if (pageNumber === plan.pages.length && scene.vehicleState !== "unchanged") return "FINAL";
    return scene.vehicleState === "damaged" ? "DAMAGED" : scene.vehicleState === "adapted" ? "ADAPTED" : "BUILT";
  }
  const timeline = vehicleStateTimelineFromStory(plan);
  if (pageNumber >= 9) return "NIGHT-LIT";
  if (pageNumber >= timeline.upgradeFirstVisiblePage) return "UPGRADED";
  if (pageNumber >= timeline.damageFirstVisiblePage) return "DAMAGED";
  return "BUILT";
}

function vehicleStateCausalReferenceRule(plan, pageNumber, state) {
  const scene = pageScene(plan, pageNumber);
  if (scene) {
    return scene.vehicleState === "unchanged"
      ? "The vehicle is unchanged from the uploaded build. Preserve every physical feature; do not invent damage, repairs, additions, upgrades or glowing parts. Lighting comes only from this scene's time of day and lighting."
      : `The signed vehicle state is ${scene.vehicleState}. Show exactly this visible change: “${cleanText(scene.vehicleChange, 420)}”. Preserve the uploaded identity and every earlier declared change that has not been explicitly repaired or removed in this scene. No additional damage, equipment or upgrade may be invented. Lighting comes only from this scene's time of day and lighting.`;
  }
  const timeline = vehicleStateTimelineFromStory(plan);
  if (state === "BUILT") {
    return `The locked damage does not happen until page ${timeline.damageFirstVisiblePage}; keep the vehicle intact on page ${pageNumber}.`;
  }
  if (state === "DAMAGED") {
    return `The damage first becomes visible on page ${timeline.damageFirstVisiblePage} after this locked action: ${timeline.damageAction || "the page-5 failed attempt"}. Keep that exact damage and do not show the successful workaround before page ${timeline.upgradeFirstVisiblePage}.`;
  }
  if (state === "UPGRADED") {
    return `The field workaround first becomes visible on page ${timeline.upgradeFirstVisiblePage} because Sam performs this locked action: ${timeline.upgradeAction || "the page-8 decisive action"}. Preserve every prior scar, missing part, and lasting consequence.`;
  }
  return `This is the safe page-9 state after the page-${timeline.upgradeFirstVisiblePage} workaround. Preserve every prior scar, missing part, and signed lasting consequence in the warm night lighting.`;
}

function vehicleStateContinuity(plan, pageNumber) {
  if (pageScene(plan, pageNumber)) {
    return `- Vehicle continuity for this scene: ${vehicleStateCausalReferenceRule(plan, pageNumber, vehicleStateForPage(plan, pageNumber))}`;
  }
  const timeline = vehicleStateTimelineFromStory(plan);
  const state = vehicleStateForPage(plan, pageNumber);
  return `- Signed vehicle-state timeline: the damage first appears on page ${timeline.damageFirstVisiblePage} after “${timeline.damageAction || "the failed attempt"}”; the field workaround first appears on page ${timeline.upgradeFirstVisiblePage} when “${timeline.upgradeAction || "Sam takes the decisive action"}”. This page must show ${state}. ${vehicleStateCausalReferenceRule(plan, pageNumber, state)}`;
}

function pageResourceContinuity(resource, pageNumber) {
  if (!resource || typeof resource !== "object") return "";
  const name = cleanText(resource.name, 160);
  const pageState = pageNumber >= 4 && pageNumber <= 6
    ? cleanText(resource[`page${pageNumber}`], 320)
    : "";
  const unresolvedPeak = pageNumber >= 7 && pageNumber <= 8
    ? cleanText(resource.page6, 320)
    : "";
  if (!name) return pageState;
  return pageState
    ? `${name}. On this page specifically: ${pageState}`
    : unresolvedPeak
      ? `${name}. It has not been restored yet, so the locked page-6 state still applies: ${unresolvedPeak}`
    : name;
}

function highIntensityResourceVisualLock(resource, pageNumber) {
  if (!resource || typeof resource !== "object" || pageNumber < 4 || pageNumber > 6) return "";
  const resourceName = cleanText(resource.name, 160);
  const exactState = cleanText(resource[`page${pageNumber}`], 320);
  if (!exactState) return "";
  const pageSixPeak = pageNumber === 6
    ? "- PAGE 6 DEPLETION PEAK: this is the worst and most depleted state. Give it the darkest exposure, least usable visibility, weakest indicator, greatest structural failure, or highest locked hazard of pages 4–6. A route described as nearly invisible must remain mostly swallowed by darkness, weather, smoke, or the stated obstruction; reveal only the immediate geometry needed to read Sam’s silhouette and predicament. Honor every stated impossibility in the scene geometry: if there is no road, ledge, ramp, or way back, show a visibly severed edge immediately behind Sam with no continuous slab, side path, or easy retreat."
    : pageNumber === 5
      ? "- Show a clear visual worsening from page 4 while leaving room for page 6 to become the depletion peak."
      : "- Establish this as the first unmistakably depleted state while leaving clear visual room for pages 5 and 6 to worsen it.";
  const lightResource = /\b(?:dark|glow|illum|lamp|lantern|light|lit|torch)\w*\b/iu.test(`${resourceName} ${exactState}`)
    ? "- LIGHT CEILING: the exact surviving named light is the only meaningful route-light source. Windows, villain eyes, sparks, fire, and decorative lamps may be dim pinpricks only: no broad spill, bright amber panels, second readable route, or incidental light strong enough to activate a mechanism. If the state says dull, coal, barely, flicker, gutter, or thin thread, paint the surviving source as a tiny weak ember with no halo, bloom, beam, or pool of light; it must not read as a normally burning lamp."
    : "";
  return `RESOURCE DEPLETION — VISUALLY BINDING
- Exact signed state for page ${pageNumber}${resourceName ? ` of “${resourceName}”` : ""}: “${exactState}”
- Treat that exact state as a hard visual ceiling. Never show more remaining light, fuel, power, time, structural integrity, air, or clear route than the locked state says; for a rising hazard, never show less water, smoke, fire, collapse, or encroachment than it says.
- The depletion must dominate exposure and visibility. Do not brighten, refill, repair, lower, or clarify the resource for a prettier composition. Keep faces and action readable through narrow rim light, reflected storm or moon light, silhouette separation, or local headlights only when the locked scene permits them—never by restoring the dwindling resource.
${lightResource}
${pageSixPeak}`;
}

function postPeakResourceVisualLock(resource, pageNumber) {
  if (!resource || typeof resource !== "object" || pageNumber < 7 || pageNumber > 8) return "";
  const resourceName = cleanText(resource.name, 160);
  const peakState = cleanText(resource.page6, 320);
  if (!resourceName || !peakState) return "";
  return `UNRESOLVED RESOURCE — PRESERVE PAGE 6
- The named pressure has not been restored: “${resourceName}” remains exactly at “${peakState}”.
- Keep the page-6 exposure, depleted indicator, broken route, and stated impossibilities visibly continuous on page ${pageNumber}. Do not return to daylight, relight background lamps or windows, rebuild a route, or open an escape unless this page’s verbatim child action directly causes that exact change.
- A discovery on page 7 changes what Sam understands, never the physical resource. On page 8 show only the physical changes directly caused by Sam’s depicted action; defer any later restoration named for page 9.`;
}

function villainSolutionVisualLock(plan, pageNumber) {
  const weakness = cleanText(plan?.villainWeakness, 420);
  const insight = cleanText(plan?.page7Insight, 450);
  const action = cleanText(plan?.page8ChildAction, 450);
  if (!weakness && !insight && !action) return "";

  if (pageNumber <= 3) return "";

  if (pageNumber <= 6) {
    return `FUTURE VILLAIN SOLUTION — DETAILS WITHHELD
- The signed future vulnerability and Sam’s later insight are intentionally withheld from this prompt. Do not infer, invent, stage, label, illuminate, or preview either one.
- Preserve the villain’s ordinary canonical design in a neutral working state. Do not add, spotlight, isolate, pair, activate, expose, or give conspicuous contrast to any control or mechanical detail not plainly required by this page’s current obstruction.
- Do not use Sam’s gaze, pointing hand, pose, a compositional sight line, selective sharpness, conspicuous colour contrast, or reaction from the villain to imply that Sam has found a useful feature. Any activated or highlighted state visible in a reference plate is identity context only, never permission to copy that future state onto this page.
- Override only the one physical state that this page’s verbatim Story action or Illustrator’s scene plan explicitly activates. Mere presence in the weakness, future insight, visual bible, or reference art is not an activation instruction, and the feature must still not be framed as understood before page 7.`;
  }

  if (pageNumber === 7) {
    return `PAGE 7 DISCOVERY ONLY — DO NOT RESOLVE
- Locked insight: “${insight || weakness}”
- Show every feature named in the insight with the exact count, shape, colour, and position established by the canonical references. Compose a clear visual comparison from Sam’s gaze to the villain feature and back to the matching physical feature on his creation; no substitute feature or extra matching light may compete with that pair.
- Sam may now notice the ordinary visible feature through his gaze, gesture, proximity, or restrained edge contrast. Keep the exploitable mechanism itself dormant: no glow, full activation, reversal, trap, defeat, surrender, or successful villain reaction yet.
${action ? `- Reserve this activation and decisive action exclusively for page 8: “${action}”` : "- Reserve the decisive activation exclusively for page 8."}`;
  }

  if (pageNumber === 8) {
    return `PAGE 8 ACTIVATION — CHILD ACTION IS THE CAUSE
- Locked weakness: “${weakness || "the page-7 discovery"}”
${action ? `- Locked decisive action: “${action}”` : ""}
- Sam’s exact bodily action and the creation’s required orientation are the primary foreground event. Do not substitute pointing, explaining, watching, celebrating, or a pose after the action. Show the same villain features from page 7 with the same count, shape, and position, now physically aligned with the matching creation features named in the action.
- Show the exploitable state activating only as the immediate physical consequence of Sam’s depicted action. It must not already be glowing, open, reversed, aligned, exposed, or effective before he acts; compose the image so his action and the villain’s response are one unmistakable cause-and-effect moment.`;
  }

  return "";
}

function sceneArtDirection(scene, intensity, samAdventure = false, expectedSam = true) {
  const framing = {
    wide: "A wide establishing view with readable silhouettes and a clear route through the environment.",
    medium: !expectedSam ? "A medium view emphasizing the listed cast's action and the relevant visible detail." : samAdventure ? "A medium view emphasizing Sam's physical action and the visible detail he is using." : "A medium view emphasizing Sam's physical action and his creation's useful feature.",
    close: !expectedSam ? "A close view of the decisive detail and the listed cast's response, with no added child." : samAdventure ? "A close view of the decisive detail and Sam's response, preserving his recognizable face." : "A close view of the decisive detail and Sam's response, with enough of the creation and allowed cast visible to identify them.",
    overhead: "An overhead view making the spatial relationship, route or puzzle clear while keeping the heroes recognizable.",
    "low-angle": "A low camera angle with clear depth and scale; keep faces and the causal action readable.",
  }[scene.framing];
  const tension = {
    calm: "Give the moment stable shapes, breathing room and unhurried movement. Do not add pursuit, looming menace or a storm.",
    curious: "Focus attention on the discovery or question through gaze and composition; keep wonder distinct from danger.",
    suspenseful: "Let the actual uncertainty in the action create suspense through spacing, partial concealment and careful anticipation.",
    urgent: "Make the actual action immediate and readable through a strong movement line and active poses, without adding a new hazard.",
    relieved: "Show earned relief with relaxed posture, stable composition and visible physical safety. Retain any declared damage.",
  }[scene.tension];
  return `SIGNED PAGE SCENE — AUTHORITATIVE
- Location kind: ${scene.locationKind}. Exact location: ${cleanText(scene.location, 240)}.
- Time of day: ${scene.timeOfDay}. Exact lighting: ${cleanText(scene.lighting, 240)}.
- Framing: ${scene.framing}. ${framing ?? "Follow the signed framing."}
- Visible action: ${cleanText(scene.action, 500)}.
- Tension: ${scene.tension}. ${tension ?? "Follow the signed tension."}
- These are the facts of this page. Do not introduce a different setting, villain scheme, resource crisis or machine change from catalogue art. Preserve scene continuity when the action moves to a new location.
- ${intensity === "MILD" ? "Keep obstacles gentle and playful, with visible safe space around Sam and no physical peril." : "Allow the signed adventure action to feel consequential while keeping danger non-graphic."} No death, blood, gore, serious injury, cruelty, humiliation, weapons aimed at Sam, or a villain grabbing, biting or striking his body.`;
}

function intensityArtDirection({ intensity, pageNumber, hasVillain, lastingConsequence }) {
  if (intensity === "MILD") {
    if (hasVillain && pageNumber === 6) {
      return "- This is the story’s single fear peak. Make the villain at their most spooky and imposing: let them loom larger than life through towering scale, a long shadow stretching across the scene, storm-dark sky, harsh dramatic rim lighting, an intense expression, pursuit, and cinematic tension. Leave visible safe space around Sam and show no physical contact, weapons, realistic horror, or threatening teeth.";
    }
    if (hasVillain && pageNumber >= 4 && pageNumber <= 5) {
      return "- Build spooky suspense with lengthening shadows, cooling colors, an ominous entrance or pursuit beginning, and the feeling that the villain is closer than they appear, while keeping the intensity clearly below page 6. Leave visible safe space around Sam and show no physical contact, weapons, realistic horror, or threatening teeth.";
    }
    if (hasVillain && pageNumber >= 7) {
      return `- Soften the villain’s posture, expression, lighting, and shadow to show Sam regaining control and complete safety returning.${pageNumber === 9 ? " Return to reassuring bedtime warmth and a stable, welcoming composition." : ""}`;
    }
    return pageNumber === 9
      ? "- Return to reassuring bedtime warmth, gentle golden light, and a stable, welcoming composition."
      : "";
  }

  const safety = "Keep every danger non-graphic: no death, blood, gore, graphic injury, cruelty, humiliation, weapons aimed at Sam, or a villain grabbing, biting, or striking Sam’s body. Show a minor scrape, bruise, soaked clothing, or winded posture only when the locked story action states it.";
  if (pageNumber <= 3) {
    return `- Establish a confident adventure tone with clear silhouettes, purposeful movement, and a readable environment. Keep these pages brighter, steadier, and more spacious than pages 4–6 so the coming escalation has visible contrast. ${safety}`;
  }
  if (pageNumber >= 4 && pageNumber <= 6) {
    const peak = pageNumber === 6
      ? "This is the visual danger peak: make it the darkest, most turbulent, and most compressed image in the book."
      : "Make this visibly darker and more turbulent than pages 1–3, while leaving page 6 room to escalate further.";
    const camera = intensity === "THRILLING"
      ? "Use an extreme low or high camera angle, aggressive foreshortening, a hard diagonal action line, and—when the villain is present—let part of its immense body loom beyond the frame so Sam reads small but active against it."
      : "Use a decisive low or high camera angle, strong foreground-to-background depth, dramatic foreshortening, and—when the villain is present—clear scale contrast that makes Sam look small but capable.";
    return `- ${peak} ${camera} Put motion blur or painted speed lines on moving machinery, wheels, water, or debris—not on faces. Use strong rim light, deep cast shadow, sparks, smoke, dust, spray, fragments, firelight, or storm light wherever the locked action supports them. A chase, collision aftermath, blast, structural collapse, caught fall, fire, deep water, or machinery tearing apart may be shown when specified by the page, and all persistent damage must remain visible. ${hasVillain ? "The villain stays recognisable and physically imposing; its one catalogued method must be the source of the visible danger." : "Make the environmental or mechanical hazard itself the dominant visual pressure."} ${safety}`;
  }
  if (pageNumber === 7) {
    return `- Keep the aftermath, darkness, debris, and signed damage visible, but shift the composition toward Sam’s discovery: use his gaze, gesture, a restrained sight line, or ordinary edge contrast to connect what he notices to the physical tool he can use next. Do not make a future reflector, lamp, sensor, mechanism, or weakness glow or activate merely to highlight it, and do not make the danger look solved yet. ${safety}`;
  }
  if (pageNumber === 8) {
    return `- Compose the resolution as a clear action-and-reaction image: Sam actively uses the page-7 discovery in the foreground or centre, while ${hasVillain ? "the still-formidable villain visibly reacts by being outwitted, blocked, beaten to the goal, trapped by its own method, or forced to surrender something" : "the obstacle visibly changes because of his move"}. Keep all prior damage and loss in view; success must not look accidental. ${safety}`;
  }
  return `- Page 9 is physically safe. Return to warm amber or golden light, stable horizons, open breathing room, and a clearly sheltered composition after the darker middle. ${lastingConsequence ? "Keep the signed breakage, absence, repair scar, or object left behind honestly visible; warmth is not magical restoration." : "Do not erase any damage or loss established in the locked scene."} If a safe hook exists, it is only a small distant clue after safety is unmistakable. ${safety}`;
}

function verbatimText(value) {
  return typeof value === "string" ? value : "";
}

function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function getSignedPageCharacters(plan, page) {
  if (Array.isArray(page?.charactersPresent)) {
    return [...new Set(page.charactersPresent
      .filter((character) => typeof character === "string")
      .map((character) => cleanText(character, 90))
      .filter(Boolean))];
  }
  // Version-one no-villain art passes predate the locked outline cast. They
  // cannot attach a villain reference and may safely retain their two leads.
  if (plan.version === 1 && plan.badGuy === null) {
    return ["Sam", cleanText(plan.creationName, 90) || "Sam’s creation"];
  }
  return [];
}

function canonicalizeVillainCast(characters, villain) {
  if (!villain?.name) return characters;
  const aliases = new Set([
    villain.name,
    ...(Array.isArray(villain.legacyNames) ? villain.legacyNames : []),
  ].map(normalizeCharacterName));
  return [...new Set(characters.map((character) => (
    aliases.has(normalizeCharacterName(character)) ? villain.name : character
  )))];
}

function normalizeIntensity(value) {
  return value === "ADVENTURE" || value === "THRILLING" ? value : "MILD";
}

function hasExactCharacter(characters, expected) {
  const normalizedExpected = normalizeCharacterName(expected);
  return normalizedExpected.length > 0
    && characters.some((character) => normalizeCharacterName(character) === normalizedExpected);
}

function normalizeCharacterName(value) {
  return cleanText(value, 90).normalize("NFKC").toLocaleLowerCase("en-US");
}

function isSupportedImage(value) {
  return typeof value === "string"
    && value.length <= MAX_IMAGE_DATA_URL_LENGTH
    && /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=\s]+$/i.test(value);
}

function isCanonicalReference(value) {
  return value instanceof Blob
    && value.size >= 100
    && value.size <= MAX_REFERENCE_BYTES
    && /^(?:image\/(?:jpeg|png|webp))$/i.test(value.type);
}

/**
 * Judges the painted page against the character sheet and repaints it once if
 * the child came out wrong. Every page is judged alone, so a page cannot pass
 * because its neighbours were fine.
 *
 * This is advisory: without a checker, without a verdict, or without budget for
 * a repaint, the page that was painted is delivered. A slightly off page beats
 * no page at bedtime, and only an actual verdict counts as a failure.
 */
async function deliverVerifiedPage({
  imageDataUrl,
  references,
  pageNumber,
  paintOnce,
  options,
  plan,
  artToken,
  fetchImpl,
  elapsedMs,
}) {
  if (options.checkPageCharacter !== true || typeof options.apiKey !== "string") return imageDataUrl;
  const runCheck = options.checkPageCharacterImpl ?? checkPageCharacter;
  const expectedSam = !normalizeStoryDesign(plan.storyDesign)
    || hasExactCharacter(plan.pages[pageNumber - 1].charactersPresent, "Sam");
  const referenceDataUrl = await blobToDataUrl(references.sam);
  if (!referenceDataUrl) return imageDataUrl;
  // Eight independent pictures can finish close together. Give each unchanged
  // quality judge its normal response window instead of a ten-second cutoff.
  const checkBudget = () => Math.min(options.characterCheckTimeoutMs ?? CHARACTER_CHECK_TIMEOUT_MS, PAGE_REQUEST_BUDGET_MS - elapsedMs() - 2_000);
  if (checkBudget() < 1_000) return imageDataUrl;

  const checked = await runCheck({
    fetchImpl,
    apiKey: options.apiKey,
    referenceDataUrl,
    pageDataUrl: imageDataUrl,
    pageNumber,
    timeoutMs: checkBudget(),
    samOutfitId: plan.samOutfitId,
    expectedSam,
  });
  // Every judged page leaves a bounded ledger row — page number, score, and
  // fault codes only — so the threshold is tuned from data instead of memory.
  const recordArtRow = (outcome, verdict, extraCodes = []) => recordGenerationOutcome({
    database: options.ledgerDatabase,
    entry: {
      stage: "art",
      outcome,
      attempt: pageNumber,
      codes: [
        ...(verdict ? [`score-${verdict.score}`] : []),
        ...(verdict && verdict.photographic ? ["photographic"] : []),
        ...(verdict && !verdict.sameChild ? [expectedSam ? "wrong-child" : "unexpected-child"] : []),
        ...(verdict && !verdict.sameIllustrationStyle ? ["style-drift"] : []),
        ...extraCodes,
      ],
      totalWords: verdict ? verdict.score : 0,
      // Includes the page paint, character verdict and any bounded repaint.
      stageMs: elapsedMs(),
      scenario: plan.scenario,
      badGuy: plan.badGuy ?? "",
    },
  });
  if (checked.kind !== "verdict") {
    await recordArtRow("accepted-with-advisories", null, ["check-unavailable", `check-${characterCheckFailureCode(checked)}`]);
    return imageDataUrl;
  }
  const threshold = Number.isInteger(options.characterCheckThreshold)
    ? options.characterCheckThreshold
    : CHARACTER_CHECK_THRESHOLD;
  if (characterCheckPasses(checked.verdict, threshold)) {
    await recordArtRow("accepted", checked.verdict);
    return imageDataUrl;
  }

  // Fix the wrong child or a photographic render on every page. A minor medium
  // difference in an otherwise correct illustration is advisory, including on
  // page one: later pages follow that saved anchor. Repainting a recognisable,
  // illustrated Sam for texture alone can add a minute before any page appears.
  const egregious = checked.verdict.photographic || !checked.verdict.sameChild;
  if (!egregious) {
    await recordArtRow("accepted-with-advisories", checked.verdict, ["soft-miss-delivered"]);
    return imageDataUrl;
  }

  console.warn("Repainting a page that drifted from the character sheet", {
    pageNumber,
    score: checked.verdict.score,
    sameChild: checked.verdict.sameChild,
    sameIllustrationStyle: checked.verdict.sameIllustrationStyle,
    photographic: checked.verdict.photographic,
  });

  if (PAGE_REQUEST_BUDGET_MS - elapsedMs() < 30_000) {
    await recordArtRow("accepted-with-advisories", checked.verdict, ["repaint-deadline-skipped"]);
    return imageDataUrl;
  }
  // A repaint is a second paid image, but it spends from its own pool so that
  // chasing quality on painted pages can never starve an unpainted one.
  if (typeof options.claimGeneration === "function") {
    let claim;
    try {
      claim = await options.claimGeneration({
        artToken: artGenerationClaimKey(plan, artToken),
        pageNumber,
        tokenExpiresAt: plan.expiresAt,
        kind: "repaint",
      });
    } catch (error) {
      console.error("Page-art repaint guard failed", error instanceof Error ? error.message : error);
    }
    if (!claim?.ok) {
      await recordArtRow("accepted-with-advisories", checked.verdict, ["repaint-unaffordable"]);
      return imageDataUrl;
    }
  }

  let repainted;
  try {
    repainted = await paintOnce(characterCheckCorrection(checked.verdict, plan.samOutfitId, expectedSam));
  } catch {
    // The quality pass is optional. A lost connection must not discard the
    // successful first painting or cause another automatic paid attempt.
    await recordArtRow("accepted-with-advisories", checked.verdict, ["repaint-interrupted"]);
    return imageDataUrl;
  }
  if (!repainted.response.ok) {
    await recordArtRow("accepted-with-advisories", checked.verdict, ["repaint-failed"]);
    return imageDataUrl;
  }
  const repaintedBase64 = repainted.body.data?.[0]?.b64_json;
  if (!isWebpBase64(repaintedBase64)) {
    await recordArtRow("accepted-with-advisories", checked.verdict, ["repaint-failed"]);
    return imageDataUrl;
  }
  const repaintedDataUrl = `data:image/webp;base64,${repaintedBase64}`;
  if (checkBudget() < 1_000) {
    await recordArtRow("retried", checked.verdict, ["repainted", "recheck-deadline-skipped"]);
    return repaintedDataUrl;
  }

  // Keep whichever attempt scored better, so a worse repaint cannot replace a
  // merely imperfect page.
  const rechecked = await runCheck({
    fetchImpl,
    apiKey: options.apiKey,
    referenceDataUrl,
    pageDataUrl: repaintedDataUrl,
    pageNumber,
    timeoutMs: checkBudget(),
    samOutfitId: plan.samOutfitId,
    expectedSam,
  });
  if (rechecked.kind !== "verdict") {
    await recordArtRow("retried", checked.verdict, ["repainted", "recheck-unavailable", `recheck-${characterCheckFailureCode(rechecked)}`]);
    return repaintedDataUrl;
  }
  const keptRepaint = rechecked.verdict.score >= checked.verdict.score;
  await recordArtRow("retried", keptRepaint ? rechecked.verdict : checked.verdict, [
    "repainted",
    keptRepaint ? "kept-repaint" : "kept-original",
  ]);
  return keptRepaint ? repaintedDataUrl : imageDataUrl;
}

async function blobToDataUrl(blob) {
  try {
    if (!blob || typeof blob.arrayBuffer !== "function") return "";
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    const type = typeof blob.type === "string" && blob.type ? blob.type : "image/webp";
    return `data:${type};base64,${btoa(binary)}`;
  } catch {
    return "";
  }
}

function dataUrlToBlob(value) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([a-z0-9+/=\s]+)$/i.exec(value);
  if (!match) throw new Error("Unsupported reference image");
  const binary = atob(match[2].replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: match[1] });
}

class ProviderTimeoutError extends Error {
  constructor() {
    super("OpenAI page-image request exceeded its server deadline");
    this.name = "ProviderTimeoutError";
  }
}

async function fetchOpenAIImageWithRetry({
  fetchImpl,
  form,
  apiKey,
  maxStartAttempts,
  requestSignal,
  timeoutMs,
  randomImpl,
  sleepImpl,
}) {
  const budgetMs = Math.max(1, Math.min(PROVIDER_DEADLINE_MS, Number(timeoutMs) || PROVIDER_DEADLINE_MS));
  const deadline = Date.now() + budgetMs;

  for (let attempt = 1; attempt <= PROVIDER_ATTEMPTS; attempt += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) throw new ProviderTimeoutError();

    const { response, body } = await fetchJsonWithDeadline(
      fetchImpl,
      "https://api.openai.com/v1/images/edits",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, ...(maxStartAttempts ? { "x-storygen-max-start-attempts": String(maxStartAttempts) } : {}) },
        body: form,
      },
      remainingMs,
      requestSignal,
    );
    if (attempt === PROVIDER_ATTEMPTS || !isRetryableProviderFailure(response.status, body.error)) {
      return { response, body };
    }

    console.warn("Retrying transient OpenAI page image failure", {
      attempt,
      status: response.status,
      code: body.error?.code,
      type: body.error?.type,
      requestId: getProviderRequestId(response),
    });
    const remainingAfterResponse = deadline - Date.now();
    if (remainingAfterResponse <= 0) throw new ProviderTimeoutError();
    const jitterMs = 300 + Math.floor(Math.max(0, Math.min(1, randomImpl())) * 500);
    const delayMs = Math.min(jitterMs, Math.max(0, remainingAfterResponse - 1));
    if (delayMs > 0) {
      if (sleepImpl) await sleepImpl(delayMs);
      else await sleepWithSignal(delayMs, requestSignal);
    }
  }

  throw new Error("OpenAI page image retry loop ended unexpectedly");
}

async function fetchJsonWithDeadline(fetchImpl, url, init, timeoutMs, requestSignal) {
  const controller = new AbortController();
  let timedOut = false;
  const onRequestAbort = () => controller.abort(requestSignal?.reason);
  if (requestSignal?.aborted) onRequestAbort();
  else requestSignal?.addEventListener("abort", onRequestAbort, { once: true });
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal });
    const body = await readImageResult(response);
    return { response, body };
  } catch (error) {
    if (timedOut) throw new ProviderTimeoutError();
    throw error;
  } finally {
    clearTimeout(timeout);
    requestSignal?.removeEventListener("abort", onRequestAbort);
  }
}

function isRetryableProviderFailure(status, error) {
  const classification = `${error?.code ?? ""} ${error?.type ?? ""}`.toLowerCase();
  if (/image_transport_uncertain|image_job_pending|image_start_uncertain|image_start_retryable/u.test(classification)) return false;
  if (/image_generation_user_error|moderation|content_policy|safety|blocked|insufficient_quota|billing|hard_limit/.test(classification)) return false;
  return status === 429 || status >= 500;
}

function getProviderRequestId(response) {
  return response.headers.get("x-request-id") ?? response.headers.get("openai-request-id") ?? undefined;
}

function sleepWithSignal(delayMs, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("Request was cancelled"));
      return;
    }
    const timeout = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      clearTimeout(timeout);
      reject(signal.reason ?? new Error("Request was cancelled"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function getOpenAIUserMessage(status, error) {
  const details = `${error?.code ?? ""} ${error?.type ?? ""} ${error?.message ?? ""}`.toLowerCase();
  if (status === 429 && /quota|billing|credit/.test(details)) {
    return "The OpenAI account has no API credits available. Add billing or API credits, then try again.";
  }
  if (status === 401 || status === 403) {
    return "OpenAI did not allow page artwork. Check the API key and image-model organization access.";
  }
  if (/moderation|safety|blocked/.test(details)) {
    return "StoryGen could not paint this picture safely. Try a different picture or description.";
  }
  if (status === 429) return "The page painter is busy. Please wait a moment and try again.";
  return "The page painter had trouble with this scene. Please try painting it again.";
}
