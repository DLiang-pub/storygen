import assert from 'node:assert/strict';
import test from 'node:test';
import { createHmac } from 'node:crypto';
import { createArtToken, createPageOneAnchorToken, readArtToken, createStoryJobToken, readStoryJobToken, createDrawingDigest } from '../app/api/generation-token.js';
import { buildImagePrompt, createPageImageResponse } from '../app/api/generate-page-image/page-image-generator.js';
import { buildVehicleStatePrompt } from '../app/api/generate-vehicle-states/vehicle-state-generator.js';
import { outfitForStory, storyWardrobe } from '../app/sam-wardrobe.js';

const SECRET = 'story-first-art-test-secret';
const DRAWING = 'data:image/jpeg;base64,AAAA';
const design = () => ({ version: 1,
  ideas: [
    { premise: 'Sam races a wind-up courier through a floating post office.', storyType: 'race', payoff: 'Both deliver the final letter together.' },
    { premise: 'Sam follows a trail of singing envelopes to a lost bird.', storyType: 'mystery', payoff: 'The bird finds the sender it was looking for.' },
    { premise: 'Sam catches a drifting parcel before the clouds swallow it.', storyType: 'rescue', payoff: 'The parcel brings a birthday cake to its island.' },
  ], chosenIdea: 0,
  developments: ['The courier challenges Sam to reach the bell first.', 'A drifting platform separates them from the bell.', 'Sam makes a shared bridge and both finish the delivery.'],
  setting: { kind: 'original', name: 'Cloud Post Office', description: 'A floating postal station of brass bells, broad white platforms and hanging fabric bridges.', palette: 'cream clouds, copper bells and saffron flags', locations: [
    { name: 'Sorting platform', description: 'A broad cream platform with a single copper bell and three parcel shelves.' },
    { name: 'Bell bridge', description: 'A wide fabric bridge suspended between two square white towers.' },
  ] },
  cast: [
    { name: 'Tock', role: 'rival', appearance: 'A round copper clockwork courier with two blue feet and a square white parcel bag.', personality: 'Impatient about arriving first but willing to share a good idea.' },
    { name: 'Wren', role: 'friend', appearance: 'A small violet bird with a cream beak and a golden tail feather.', personality: 'Patient and cheerful, waiting at the final delivery bell.' },
  ],
});
const scene = () => ({ locationKind: 'landmark', location: 'Sorting platform', timeOfDay: 'day', lighting: 'Clear daylight on pale clouds', framing: 'wide', action: 'Sam and Tock leap toward the hanging bridge as its platform drifts.', vehicleState: 'unchanged', vehicleChange: '', tension: 'urgent' });
function story(overrides = {}) {
  return { storyMode: 'sam-adventure', title: 'The Bell Above the Clouds', creationType: 'NONE', creationName: '', drawingSummary: '', creationDescriptors: [], physicalFeatures: [],
    worldId: 'original-world', worldName: 'Cloud Post Office', supportingCharacterId: 'none', intensity: 'ADVENTURE', moral: '', badGuy: null,
    visualBible: 'Wren is a small violet bird with a golden tail feather, waiting at the final bell.',
    storyDesign: design(),
    pages: Array.from({ length: 9 }, (_, index) => ({ title: `The delivery ${index + 1}`, text: 'Sam jumped beside Tock as the platform began to drift.', beat: 'The race begins.', mood: 'excited', illustrationPrompt: 'Sam and Tock jump toward the bridge.', charactersPresent: ['Sam', 'Tock'], scene: scene() })), ...overrides };
}
const tokenFor = plan => createArtToken({ story: plan, drawingHint: '', drawingDataUrl: plan.storyMode === 'sam-adventure' ? undefined : DRAWING, scenario: plan.worldId, badGuy: null }, SECRET);
const request = body => new Request('https://storygen.test/api/generate-page-image', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const reference = () => new Blob([new Uint8Array(180).fill(7)], { type: 'image/webp' });
function providerImage() { const b = Buffer.alloc(192, 9); b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WEBP', 8); return b.toString('base64'); }
function reSign(token, change) {
  const body = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString()); change(body);
  const encoded = Buffer.from(JSON.stringify(body)).toString('base64url');
  return `${encoded}.${createHmac('sha256', `storygen-art-token:${SECRET}`).update(encoded).digest('base64url')}`;
}
const artOptions = overrides => ({ apiKey: SECRET,
  loadCanonicalReferences: async () => ({ style: reference(), sam: reference() }),
  fetchImpl: async () => Response.json({ data: [{ b64_json: providerImage() }] }), ...overrides });

test('signed story-first art retains its original setting and cast without a catalogue alias', async () => {
  const plan = story(); const token = await tokenFor(plan); const signed = await readArtToken(token, SECRET);
  assert.deepEqual(signed.storyDesign, plan.storyDesign);
  assert.equal(signed.worldId, 'original-world'); assert.equal(signed.worldName, 'Cloud Post Office');
  for (const change of [p => { delete p.storyDesign; }, p => { p.worldName = 'Lantern City'; }, p => { p.storyDesign.setting.kind = 'familiar'; }, p => { p.worldId = 'city'; }, p => { p.storyDesign.cast[0].referencePath = '/private/photo.webp'; }]) {
    assert.equal(await readArtToken(reSign(token, change), SECRET), null);
  }
  await assert.rejects(tokenFor(story({ storyDesign: undefined })), /matching setting design/);
  await assert.rejects(tokenFor(story({ worldName: 'Other place' })), /matching setting design/);
  const changed = token.split('.'); const body = JSON.parse(Buffer.from(changed[0], 'base64url').toString()); body.storyDesign.cast[0].appearance = 'A completely different figure.';
  assert.equal(await readArtToken(`${Buffer.from(JSON.stringify(body)).toString('base64url')}.${changed[1]}`, SECRET), null);
});

test('original opening casts paint once using Sam and style references without buying a world plate', async () => {
  const token = await tokenFor(story()); let calls = 0, checks = 0, claims = 0;
  const response = await createPageImageResponse(request({ artToken: token, pageNumber: 1, storyDesign: { setting: { name: 'Injected city' } } }), artOptions({
    claimGeneration: async () => { claims++; return { ok: true }; },
    checkPageCharacter: true,
    checkPageCharacterImpl: async () => { checks++; return { kind: 'verdict', verdict: { sameChild: true, sameIllustrationStyle: true, photographic: false, score: 94 } }; },
    loadCanonicalReferences: async selection => {
      assert.equal(selection.worldId, 'original-world'); assert.equal(selection.storySetting.name, 'Cloud Post Office');
      return { style: reference(), sam: reference() };
    },
    fetchImpl: async (_url, init) => {
      calls++; assert.equal(init.body.getAll('image[]').length, 2);
      const prompt = init.body.get('prompt');
      assert.match(prompt, /Cloud Post Office/); assert.match(prompt, /round copper clockwork courier/);
      assert.doesNotMatch(prompt, /Wren|violet bird|only figure|no villain visible|Injected city|Lantern City/iu);
      assert.equal(init.body.get('quality'), 'high'); assert.equal(init.body.get('model'), 'gpt-image-2.6-sunburst');
      return Response.json({ data: [{ b64_json: providerImage() }] });
    },
  }));
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(typeof (await response.json()).pageOneAnchorToken, 'string');
  assert.equal(calls, 1); assert.equal(checks, 1); assert.equal(claims, 1);
});

test('story-first openings still require Sam', async () => {
  for (const charactersPresent of [['Tock'], ['paraders']]) {
    const plan = story(); plan.pages[0].charactersPresent = charactersPresent;
    let calls = 0; const response = await createPageImageResponse(request({ artToken: await tokenFor(plan), pageNumber: 1 }), artOptions({ fetchImpl: async () => { calls++; throw new Error('No paint expected'); } }));
    assert.equal(response.status, 400); assert.equal(calls, 0);
  }
});

test('signed opening groups can appear without individual cast designs, but request data cannot add figures', async () => {
  const plan = story(); plan.pages[0].charactersPresent = ['Sam', 'paraders'];
  plan.pages[0].illustrationPrompt = 'Sam waves to the paraders on the sorting platform.';
  const token = await tokenFor(plan); let calls = 0;
  const options = artOptions({ fetchImpl: async (_url, init) => {
    calls++; const prompt = init.body.get('prompt');
    assert.match(prompt, /complete visible cast is exactly: "Sam", "paraders"/);
    assert.match(prompt, /group explicitly listed in the signed cast authorizes its visible members/);
    assert.doesNotMatch(prompt, /Unsigned watcher|round copper clockwork courier|violet bird/);
    return Response.json({ data: [{ b64_json: providerImage() }] });
  } });
  const response = await createPageImageResponse(request({ artToken: token, pageNumber: 1, charactersPresent: ['Sam', 'Unsigned watcher'] }), options);
  assert.equal(response.status, 200, await response.clone().text()); assert.equal(calls, 1);
  const [payload, signature] = token.split('.');
  const changed = JSON.parse(Buffer.from(payload, 'base64url').toString());
  changed.pages[0].charactersPresent.push('Unsigned watcher');
  const forged = `${Buffer.from(JSON.stringify(changed)).toString('base64url')}.${signature}`;
  assert.equal((await createPageImageResponse(request({ artToken: forged, pageNumber: 1 }), options)).status, 403);
  assert.equal(calls, 1, 'changed signed cast never reaches the painter');
});

test('later original scenes keep the signed anchor but do not inherit its absent characters or location', async () => {
  const plan = story(); plan.pages[1].charactersPresent = ['Sam']; plan.pages[1].scene.location = 'Bell bridge';
  const token = await tokenFor(plan); const pageOneAnchorDataUrl = `data:image/webp;base64,${providerImage()}`;
  const pageOneAnchorToken = await createPageOneAnchorToken({ artToken: token, imageDataUrl: pageOneAnchorDataUrl }, SECRET);
  let calls = 0;
  const response = await createPageImageResponse(request({ artToken: token, pageNumber: 2, pageOneAnchorDataUrl, pageOneAnchorToken }), artOptions({ fetchImpl: async (_url, init) => {
    calls++; const prompt = init.body.get('prompt'); assert.equal(init.body.getAll('image[]').length, 3);
    assert.match(prompt, /Reuse its background geometry only when this scene returns to the same location/);
    assert.match(prompt, /Exact location: Bell bridge/); assert.doesNotMatch(prompt, /round copper clockwork courier|violet bird|PLANNED CAST VISIBLE/);
    return Response.json({ data: [{ b64_json: providerImage() }] });
  } }));
  assert.equal(response.status, 200); assert.equal(calls, 1);
  assert.equal((await createPageImageResponse(request({ artToken: token, pageNumber: 2 }), artOptions())).status, 400);
});

test('creation-led original books keep their uploaded creation in the opening anchor', async () => {
  const plan = story({ storyMode: 'creation', creationType: 'VEHICLE', creationName: 'Loop Car', drawingSummary: 'A small red car with four wheels.', creationDescriptors: ['four black wheels'], physicalFeatures: ['four black wheels'] });
  plan.pages = plan.pages.map(page => ({ ...page, charactersPresent: ['Sam', 'Loop Car', 'Tock'] }));
  plan.pages[0].charactersPresent.push('paraders');
  const statePrompt = buildVehicleStatePrompt({ ...plan, scenePlanVersion: 1 });
  assert.match(statePrompt, /four black wheels/); assert.doesNotMatch(statePrompt, /violet bird|golden tail feather/);
  let calls = 0;
  const response = await createPageImageResponse(request({ artToken: await tokenFor(plan), drawingDataUrl: DRAWING, pageNumber: 1 }), artOptions({ fetchImpl: async (_url, init) => {
    calls++; assert.equal(init.body.getAll('image[]').length, 3); const prompt = init.body.get('prompt');
    assert.match(prompt, /Establish Sam, the creation and exactly the signed visible cast/); assert.doesNotMatch(prompt, /only two figures/);
    assert.match(prompt, /group explicitly listed in the signed cast authorizes its visible members/);
    return Response.json({ data: [{ b64_json: providerImage() }] });
  } }));
  assert.equal(response.status, 200, await response.clone().text()); assert.equal(calls, 1);
  plan.pages[0].charactersPresent = ['Sam', 'Tock'];
  assert.equal((await createPageImageResponse(request({ artToken: await tokenFor(plan), drawingDataUrl: DRAWING, pageNumber: 1 }), artOptions())).status, 400);
});

test('legacy and familiar books retain their original reference requirements', async () => {
  const legacy = story({ worldId: 'city', worldName: 'Lantern City', storyDesign: undefined });
  legacy.pages[0].charactersPresent = ['Sam'];
  assert.ok(await readArtToken(await tokenFor(legacy), SECRET));
  assert.equal((await createPageImageResponse(request({ artToken: await tokenFor(legacy), pageNumber: 1 }), artOptions())).status, 503);
  legacy.pages[0].charactersPresent = ['Sam', 'Tock'];
  assert.equal((await createPageImageResponse(request({ artToken: await tokenFor(legacy), pageNumber: 1 }), artOptions())).status, 400);
  const familiar = story({ worldId: 'city', worldName: 'Lantern City' }); familiar.storyDesign.setting.kind = 'familiar'; familiar.storyDesign.setting.name = 'Lantern City';
  assert.equal((await createPageImageResponse(request({ artToken: await tokenFor(familiar), pageNumber: 1 }), artOptions({ loadCanonicalReferences: async () => ({ style: reference(), sam: reference(), world: reference() }) }))).status, 200);
});

test('original locations choose practical stable outfits while familiar worlds retain historical mapping', () => {
  const expected = { lunar: ['space-white', 'space-orange'], snow: ['snow-blue', 'snow-plum'], ocean: ['deck-blue', 'rain-yellow'] };
  for (const [word, group] of [['moon', 'lunar'], ['snow', 'snow'], ['ocean', 'ocean']]) {
    const plan = story(); plan.storyDesign.setting.description = `A broad ${word} landscape with a clear route between two landmarks.`;
    assert.ok(expected[group].includes(storyWardrobe(plan, 1).samOutfitId));
    assert.deepEqual(storyWardrobe(plan, 1), storyWardrobe(plan, 1));
  }
  assert.ok(['trail-ochre', 'trail-teal'].includes(storyWardrobe(story(), 1).samOutfitId));
  assert.equal(outfitForStory('ocean', 'The Crossing', { description: 'A snowy moon' }), outfitForStory('ocean', 'The Crossing'));
});

test('a large bounded story design survives the signed streaming header without relaxing legacy limits', async () => {
  const plan = story(); const d = plan.storyDesign;
  d.ideas = d.ideas.map((idea, i) => ({ premise: `${i}${'p'.repeat(319)}`, storyType: 't'.repeat(60), payoff: 'f'.repeat(180) }));
  d.developments = Array.from({ length: 5 }, (_, i) => `${i}${'d'.repeat(239)}`);
  d.setting.description = 's'.repeat(700); d.setting.palette = 'p'.repeat(180);
  d.setting.locations = Array.from({ length: 3 }, (_, i) => ({ name: `${i}${'n'.repeat(69)}`, description: 'l'.repeat(240) }));
  d.cast = d.cast.map((character, i) => ({ ...character, name: `${i}${'c'.repeat(69)}`, appearance: 'a'.repeat(320), personality: 'p'.repeat(220) }));
  const { pages, ...header } = plan;
  Object.assign(header, { synopsis: 's'.repeat(900), visualBible: 'v'.repeat(1200), narrationGuide: 'n'.repeat(600), want: 'w'.repeat(200) });
  assert.ok(JSON.stringify(header).length > 8_000);
  const options = { responseId: 'resp_story_first_header', attempt: 0, drawingDigest: await createDrawingDigest(''), drawingHint: '', scenario: 'auto-world', badGuy: null, interests: [], intensity: 'ADVENTURE', readingLevel: 'age-6', storyMode: 'sam-adventure', stage: 'prose', continuityId: 'a'.repeat(43), streamEnabled: true, storyHeader: header };
  const job = await readStoryJobToken(await createStoryJobToken(options, SECRET), SECRET);
  assert.ok(job); assert.deepEqual(job.storyHeader.storyDesign, d);
  const legacyHeader = { ...header, storyDesign: undefined, visualBible: 'v'.repeat(9000) };
  assert.equal(await readStoryJobToken(await createStoryJobToken({ ...options, storyHeader: legacyHeader }, SECRET), SECRET), null);
});

test('a signed cutaway passes absence to both quality checks and a correction never adds Sam', async () => {
  const plan = story(); plan.samOutfitId = 'trail-ochre';
  Object.assign(plan.pages[1], { charactersPresent: ['Tock'], text: 'Tock balanced on the tilting platform and held the parcel high.', illustrationPrompt: 'Tock alone on the tilting platform.' });
  Object.assign(plan.pages[1].scene, { action: 'Tock balances on the tilting platform.', framing: 'medium' });
  const token = await tokenFor(plan), pageOneAnchorDataUrl = `data:image/webp;base64,${providerImage()}`;
  const pageOneAnchorToken = await createPageOneAnchorToken({ artToken: token, imageDataUrl: pageOneAnchorDataUrl }, SECRET);
  let paints = 0, checks = 0;
  const claims = [];
  const response = await createPageImageResponse(request({ artToken: token, pageNumber: 2, pageOneAnchorDataUrl, pageOneAnchorToken, expectedSam: true }), artOptions({
    checkPageCharacter: true,
    claimGeneration: async claim => { claims.push(claim.kind ?? 'paint'); return { ok: true }; },
    checkPageCharacterImpl: async args => {
      assert.equal(args.expectedSam, false, 'the signed page, not request data, chooses expected presence');
      return { kind: 'verdict', verdict: { sameChild: ++checks === 2, sameIllustrationStyle: true, photographic: false, score: checks === 2 ? 95 : 40 } };
    },
    fetchImpl: async (_url, init) => {
      paints++; const prompt = init.body.get('prompt');
      assert.match(prompt, /Sam is absent from this signed cutaway/); assert.match(prompt, /round copper clockwork courier/);
      assert.doesNotMatch(prompt, /THIS BOOK'S OUTFIT|Sam must be clearly visible|Make Sam's action easy|Draw the same boy/);
      if (paints === 2) assert.match(prompt, /Remove Sam from this cutaway/);
      return Response.json({ data: [{ b64_json: providerImage() }] });
    },
  }));
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(paints, 2); assert.equal(checks, 2); assert.deepEqual(claims, ['paint', 'repaint']);
});

test('new books retain object geometry with scene-scoped continuity instead of an inventory', async () => {
  const plan = story({ visualBible: 'The delivery lantern has a hexagonal brass body and an opaque hinged shade. The parcel chest has one triangular lid and two blue handles.' });
  const signed = await readArtToken(await tokenFor(plan), SECRET);
  const prompt = buildImagePrompt(signed, signed.worldName, null, 1, signed.pages[0].charactersPresent, 'Canonical references.');
  assert.match(prompt, /hexagonal brass body and an opaque hinged shade/);
  assert.match(prompt, /one triangular lid and two blue handles/);
  assert.match(prompt, /not an inventory to illustrate/);
  assert.match(prompt, /do not add an object merely because it is described here/);
  assert.match(prompt, /character appearance comes only from the references and this page's planned cast/);
});

test('ordinary object ownership survives while mixed character appearance is conservatively excluded', async () => {
  const plan = story({ visualBible: "Sam's lantern has a hexagonal brass body and an opaque hinged shade." });
  let signed = await readArtToken(await tokenFor(plan), SECRET);
  let prompt = buildImagePrompt(signed, signed.worldName, null, 1, signed.pages[0].charactersPresent, 'Canonical references.');
  assert.match(prompt, /the lantern has a hexagonal brass body/);
  assert.doesNotMatch(prompt, /Sam's lantern/);
  for (const mixed of [
    'Wren is a small violet bird. Its golden tail feather glows beside the hexagonal lantern.',
    "Wren's violet feathers frame a golden tail feather beside the hexagonal lantern.",
  ]) {
    plan.visualBible = mixed;
    signed = await readArtToken(await tokenFor(plan), SECRET);
    prompt = buildImagePrompt(signed, signed.worldName, null, 1, signed.pages[0].charactersPresent, 'Canonical references.');
    assert.doesNotMatch(prompt, /violet bird|golden tail feather|violet feathers|RECURRING OBJECT AND ENVIRONMENT CONTINUITY/);
  }
});
