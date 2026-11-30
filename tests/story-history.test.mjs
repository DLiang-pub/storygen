import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {BookLibrary} from '../scripts/local/book-library.mjs';
import {PreparationManager} from '../scripts/local/preparation-manager.mjs';
import {manifestFixture} from './helpers/book-fixture.mjs';
import {storyDesignFixture} from './helpers/story-design-fixture.mjs';
import {parseStoryInput} from '../app/api/generate-story/story-generator.js';
import {normalizeBookManifest} from '../app/story-book-format.js';

async function root(t){const dir=await mkdtemp(path.join(tmpdir(),'story-history-'));t.after(()=>rm(dir,{recursive:true,force:true}));return dir;}

test('Mac freshness memory uses the last twenty books and exposes no pages or generation credentials', async t=>{
 const dir=await root(t), library=new BookLibrary({root:dir});await library.initialize();
 for(let i=0;i<23;i++){
  const manifest=manifestFixture('memory-'+i,1000+i);
  manifest.story.adventureFingerprint={storyType:'race',centralProblem:'A rival cheats',setPiece:'A moon race',resolution:'Sam helps the rival',emotionalArc:'Winning to friendship',featurePayoff:'Driving',villainRole:'Rival'};
  await writeFile(path.join(dir,'index',createHash('sha256').update(manifest.story.id).digest('hex')+'.json'),JSON.stringify({manifest,revision:'ab'.repeat(16),backedUpAt:100000-i}));
 }
 await writeFile(path.join(dir,'index','cd'.repeat(32)+'.json'),'broken');
 const entries=await library.recentAdventures();assert.equal(entries.length,20);
 assert.equal(entries[0].id,'memory-22');assert.equal(entries[19].id,'memory-3');
 assert.equal(entries[0].feedback,'loved');assert.equal(entries[0].adventureFingerprint.storyType,'race');
 assert.doesNotMatch(JSON.stringify(entries),/secret-|data:image|pages|artToken|imageUrl/);
});

test('readable retired books cannot poison Mac freshness memory and valid legacy aliases remain useful', async t=>{
 const dir=await root(t), library=new BookLibrary({root:dir});await library.initialize();
 const variants=[
  ['retired-world',{worldId:'retired-island',scenario:'retired-island',worldName:'Retired Island'}],
  ['retired-villain',{badGuy:'retired-villain'}],
  ['invalid-custom-villain',{badGuy:'custom-../retired'}],
  ['retired-helper',{supportingCharacterId:'retired-helper'}],
  ['known-aliases',{worldId:'storm-harbour',scenario:'storm-harbour',badGuy:'shadow-dragon'}],
  ['custom-villain-memory',{badGuy:'custom-paper-dragon'}],
  ['original-setting',{worldId:'original-world',scenario:'original-world',worldName:'Pebble Pocket Beach',storyDesign:storyDesignFixture()}],
 ];
 for(const [id,changes] of variants){
  const manifest=manifestFixture(id,1000);Object.assign(manifest.story,changes);
  assert.equal(normalizeBookManifest(manifest).story.id,id,'every fixture remains a readable book');
  await writeFile(path.join(dir,'index',createHash('sha256').update(id).digest('hex')+'.json'),JSON.stringify({manifest,revision:'ab'.repeat(16)}));
 }
 const entries=await library.recentAdventures();
 assert.deepEqual(entries.map(entry=>entry.id).sort(),['custom-villain-memory','known-aliases','original-setting']);
 const alias=entries.find(entry=>entry.id==='known-aliases');
 assert.equal(alias.worldId,'ocean');assert.equal(alias.worldName,'Tideglass Bay');assert.equal(alias.villainId,'cloud-crank');
 assert.equal(entries.find(entry=>entry.id==='original-setting').setting.name,'Pebble Pocket Beach');
 assert.deepEqual(entries.find(entry=>entry.id==='original-setting').castNames,['Miri']);
 assert.equal(entries.find(entry=>entry.id==='known-aliases').castNames,undefined);
 const parsed=parseStoryInput({storyMode:'sam-adventure',scenario:'auto-world',badGuy:null,intensity:'MILD',recentAdventures:entries});
 assert.equal(parsed.ok,true,'automatic Mac history must satisfy the actual writer input contract');
 assert.deepEqual(parsed.context.recentAdventures.find(entry=>entry.id==='original-setting').castNames,['Miri']);
 for(const [id] of variants)assert.equal((await library.pointer(id)).manifest.story.id,id,'filtering memory never removes the saved book');
});

test('new preparation freezes Mac and phone memory once and replay keeps the original request identity',async t=>{
 const dir=await root(t);let reads=0;
 let remembered=[{id:'mac-book',completedAt:30,summary:'New adventure',worldId:'ocean',feedback:'loved'}, {id:'shared-book',completedAt:20,summary:'Authoritative plot',worldId:'ocean',feedback:'loved'}];
 const manager=new PreparationManager({root:dir,origin:'http://127.0.0.1:3810',loadRecentAdventures:async()=>{reads++;return remembered;}});manager.pump=()=>{};await manager.initialize();
 const req={requestId:'story-memory-request-1234',capability:'ab'.repeat(32),storyBody:{requestId:'story-memory-request-1234',storyMode:'sam-adventure',scenario:'auto-world',recentAdventures:[{id:'shared-book',completedAt:20,summary:'Stale summary',worldId:'ocean',feedback:'too-similar'},{id:'phone-book',completedAt:25,summary:'Phone adventure',worldId:'city'}]}};
 const accepted=await manager.submit(req);const saved=JSON.parse(await readFile(path.join(dir,accepted.jobId,'input.json'),'utf8'));
 assert.deepEqual(saved.recentAdventures.map(e=>e.id),['mac-book','phone-book','shared-book']);
 assert.equal(saved.recentAdventures[2].summary,'Authoritative plot');assert.equal(saved.recentAdventures[2].feedback,'too-similar');
 remembered=[];assert.equal((await manager.submit(req)).jobId,accepted.jobId);assert.equal(reads,1);
 const restarted=new PreparationManager({root:dir,origin:'http://127.0.0.1:3810',loadRecentAdventures:async()=>{throw Error('must not reread accepted history');}});restarted.pump=()=>{};await restarted.initialize();
 assert.equal((await restarted.submit(req)).jobId,accepted.jobId);
 assert.deepEqual(JSON.parse(await readFile(path.join(dir,accepted.jobId,'input.json'),'utf8')),saved);
 await assert.rejects(manager.submit({...req,storyBody:{...req.storyBody,tonightIdea:'A different request'}}),{status:409});
});

test('an unavailable Mac history read retains the phone recipe and malformed history is not silently replaced',async t=>{
 const dir=await root(t);let reads=0;
 const manager=new PreparationManager({root:dir,origin:'http://127.0.0.1:3810',loadRecentAdventures:async()=>{reads++;throw Error('unavailable');}});manager.pump=()=>{};await manager.initialize();
 const requestId='story-history-fallback-1234',storyBody={requestId,scenario:'auto-world',recentAdventures:[]};
 const accepted=await manager.submit({requestId,storyBody,capability:'ab'.repeat(32)});
 assert.deepEqual(JSON.parse(await readFile(path.join(dir,accepted.jobId,'input.json'),'utf8')),storyBody);assert.equal(reads,1);
 const other={...storyBody,requestId:'story-history-malformed-1234',recentAdventures:'invalid'};
 const result=await manager.submit({requestId:other.requestId,storyBody:other,capability:'cd'.repeat(32)});
 assert.equal(reads,1);assert.deepEqual(JSON.parse(await readFile(path.join(dir,result.jobId,'input.json'),'utf8')),other);
});

test('the portable book reader includes its metadata dependencies', async () => {
 const {normalizeBookManifest}=await import('../app/story-book-format.js');
 assert.equal(normalizeBookManifest(manifestFixture()).story.title,'Sam and the Empty Boat');
});
