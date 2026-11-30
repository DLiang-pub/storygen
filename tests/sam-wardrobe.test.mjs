import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { SAM_OUTFITS, samOutfit, outfitForStory, storyWardrobe, samAppearance } from '../app/sam-wardrobe.js';
import { STORY_WORLD_IDS } from '../app/story-assets.js';
import { buildCharacterCheckRequest, characterCheckCorrection } from '../app/api/generate-page-image/character-check.js';
import { buildPartialStory } from '../app/api/generate-story-status/prose-stream.js';
import { storyDesignMetadata } from '../app/story-storage.ts';
import { normalizeBookManifest } from '../app/story-book-format.js';
import { manifestFixture } from './helpers/book-fixture.mjs';

test('every world has repeatable outfit variety without adding a prose requirement', () => {
  assert.equal(Object.keys(SAM_OUTFITS).length, 12);
  for (const world of STORY_WORLD_IDS) {
    const choices = new Set(Array.from({length: 20}, (_, i) => outfitForStory(world, `Adventure ${i}`)));
    assert.equal(choices.size, 2, world);
    for (const id of choices) assert.ok(samOutfit(id), `${world}: ${id}`);
    assert.deepEqual(storyWardrobe({worldId:world,title:'The Bridge'}, 1), storyWardrobe({worldId:world,title:'The Bridge'}, 1));
  }
  assert.deepEqual(storyWardrobe({worldId:'ocean',title:'The Boat'}, undefined), {});
  assert.equal(samOutfit('__proto__'), null);
  assert.match(samAppearance({}), /orange-and-cream striped T-shirt/);
});

test('an original night village keeps ordinary clothes while an actual moon base gets a spacesuit', () => {
  const choose = (name, description) => outfitForStory('original-world', 'The Lantern Delivery', { name, description });
  const ordinary = new Set(['trail-ochre', 'trail-teal']);
  const space = new Set(['space-white', 'space-orange']);
  for (const [name, description] of [
    ['Lantern Village', 'A village beneath a bright moon, with a wooden bridge and warm lanterns.'],
    ['Moon Festival', 'A moon-themed lantern festival in a village square.'],
    ['Lunar New Year', 'A festive village square beneath the moon and stars.'],
  ]) assert.ok(ordinary.has(choose(name, description)), name);
  for (const [name, description] of [
    ['Moon Base', 'A small glass habitat beside a crater.'],
    ['Silver Landing', 'A settlement on the moon with a clear path between airlocks.'],
    ['Crater Camp', 'A lunar outpost beside the dusty lunar surface.'],
    ['Orbit Station', 'A space station in outer space with a docking bridge.'],
  ]) assert.ok(space.has(choose(name, description)), name);
});

test('partial books retain their pinned outfit when provider metadata changes', () => {
  const job = { wardrobeVersion:1, samOutfitId:'snow-plum', storyTitle:'The Crossing', storyHeader:{worldId:'ocean',creationName:'Boat',creationDescriptors:[]}, frozenPages:[{title:'Across',text:'Sam crossed.'}] };
  assert.equal(buildPartialStory(job).samOutfitId, 'snow-plum');
  const legacy = {...job}; delete legacy.samOutfitId; delete legacy.wardrobeVersion;
  assert.equal(buildPartialStory(legacy).samOutfitId, undefined);
});

test('character QA and corrections preserve the approved outfit and still judge identity', () => {
  const prompt = buildCharacterCheckRequest({samOutfitId:'snow-blue',pageNumber:3,referenceDataUrl:'ref',pageDataUrl:'page'}).input[0].content[0].text;
  assert.match(prompt, /face, hair, skin tone and child proportions/);
  assert.match(prompt, /cobalt padded coat/);
  assert.match(prompt, /Do not penalize differences/);
  assert.match(prompt, /photorealistic/);
  const correction = characterCheckCorrection({sameChild:false,sameIllustrationStyle:true,photographic:false,score:40}, 'snow-blue');
  assert.match(correction, /cobalt padded coat/);
  assert.match(correction, /Do not restore/);
  assert.match(buildCharacterCheckRequest({pageNumber:1}).input[0].content[0].text, /clothing must also match the character sheet/);
});

test('phone metadata and private backup preserve valid outfit IDs and reject unknown ones', () => {
  assert.deepEqual(storyDesignMetadata({samOutfitId:'castle-blue'}), {samOutfitId:'castle-blue'});
  assert.deepEqual(storyDesignMetadata({samOutfitId:'invented'}), {});
  const manifest = manifestFixture(); manifest.story.samOutfitId='castle-blue';
  assert.equal(normalizeBookManifest(manifest).story.samOutfitId, 'castle-blue');
  manifest.story.samOutfitId='invented';
  assert.throws(() => normalizeBookManifest(manifest), /outfit/);
});

test('new world plates are real webp assets with stable landscape dimensions', async () => {
  const {default:sharp} = await import('sharp');
  for (const id of ['castle','garden','fossil']) {
    const bytes=await readFile(new URL(`../public/story/assets/worlds/${id}-reference.webp`,import.meta.url));
    const meta=await sharp(bytes).metadata();
    assert.equal(meta.format,'webp'); assert.equal(meta.width,1536); assert.equal(meta.height,1024);
    assert.ok(bytes.length < 2_000_000);
  }
});
