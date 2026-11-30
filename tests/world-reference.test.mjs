import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {worldReferenceResponse} from '../app/api/world-reference/world-reference.js';
import {STORY_WORLDS} from '../app/story-assets.js';
const request=id=>new Request(`http://storygen.test/api/world-reference?id=${encodeURIComponent(id)}`);

test('the gallery streams each allowlisted world picture through the private reference boundary',async()=>{
  for(const [id,world] of Object.entries(STORY_WORLDS)) {
    const bytes=await readFile(new URL('../public'+world.plates.approach,import.meta.url));
    const response=await worldReferenceResponse(request(id),{fetch:async req=>{
      assert.equal(new URL(req.url).pathname,world.plates.approach);
      return new Response(bytes,{headers:{'content-type':'image/webp'}});
    }});
    assert.equal(response.status,200,id);
    assert.equal(response.headers.get('cross-origin-resource-policy'),'same-origin');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
  }
});

test('world previews cannot fetch private characters, arbitrary paths or remote URLs',async()=>{
  for(const id of ['','__proto__','constructor','../sam-character-reference.webp','/story/sam-character-reference.webp','https://example.com/picture','custom-secret','unknown']) {
    assert.equal((await worldReferenceResponse(request(id),{fetch:()=>{throw new Error('must not fetch');}})).status,404,id);
  }
});

test('missing or non-image world assets return a non-cacheable failure',async()=>{
  for(const assets of [null,{fetch:async()=>new Response('missing',{status:404})},{fetch:async()=>new Response('<html>fallback</html>',{headers:{'content-type':'text/html'}})},{fetch:async()=>{throw new Error('offline');}}]) {
    const response=await worldReferenceResponse(request('castle'),assets);
    assert.equal(response.status,404); assert.equal(response.headers.get('cache-control'),'no-store');
  }
});
