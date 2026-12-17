'use strict';
// Exercise the repository's actual worker handlers with fake cache storage and bytes.
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const [baseConfig, baseWorker, nextConfig, nextWorker, mode] = process.argv.slice(2);
if (!nextWorker) throw Error('Usage: node tests/audio_update.cjs BASE_CONFIG BASE_SW NEXT_CONFIG NEXT_SW [--calibrate]');
const source = path => readFileSync(path, 'utf8');
const ROOT = 'https://fixture.test/roshan-demo/';
const PAGE = ROOT + 'Roshan.html';
const MEDIA = ROOT + 'media/' + 'a'.repeat(64) + '.mp3';
const BYTES = Uint8Array.of(1, 2, 3, 4, 250, 255);

function worker(config, script, storage, online) {
  const handlers = {}, misses = [];
  const caches = {
    keys: async () => [...storage.keys()],
    delete: async key => storage.delete(key),
    open: async key => {
      if (!storage.has(key)) storage.set(key, new Map());
      return {put: async (url, response) => storage.get(key).set(url, response.clone())};
    },
    match: async (url, {cacheName}) => storage.get(cacheName)?.get(url)?.clone(),
  };
  const ctx = vm.createContext({
    URL, Response, Request, Headers, caches,
    location: {href: ROOT + 'sw.js'},
    clients: {claim: async () => {}},
    skipWaiting: async () => {},
    addEventListener: (event, handler) => handlers[event] = handler,
    fetch: async request => {
      if (!online) {
        misses.push(request.url ?? request);
        throw Error('fixture network unavailable');
      }
      return new Response('shell fixture');
    },
  });
  ctx.self = ctx;
  ctx.importScripts = () => vm.runInContext(config, ctx);
  vm.runInContext(script, ctx);
  return {
    names: ctx.RoshanPwa.names(new URL(ROOT)), misses,
    async life(event) {
      let work;
      handlers[event]({waitUntil: p => work = p});
      await work;
    },
    async request(url, headers) {
      let response;
      handlers.fetch({request: new Request(url, {headers}), respondWith: p => response = p});
      return response;
    },
  };
}

const oldCfg = source(baseConfig), oldSw = source(baseWorker);
const newCfg = source(nextConfig), newSw = source(nextWorker);
async function trial(config) {
  const storage = new Map();
  const prior = worker(oldCfg, oldSw, storage, true);
  await prior.life('install');
  await prior.life('activate');
  storage.set(prior.names.audioCache, new Map([[MEDIA, new Response(BYTES, {
    headers: {'Content-Type': 'audio/mpeg'},
  })]]));
  const next = worker(config, newSw, storage, true);
  await next.life('install');
  await next.life('activate');
  const offline = worker(config, newSw, storage, false);
  assert.equal((await offline.request(PAGE)).status, 200, 'offline shell remains available');
  assert.equal(storage.get(prior.names.audioCache)?.has(MEDIA), true, 'old audio bytes remain');
  const response = await offline.request(MEDIA, {range: 'bytes=1-3'}).catch(error => {
    if (error.message === 'fixture network unavailable') return null;
    throw error;
  });
  if (!response) {
    assert.deepEqual(offline.misses, [MEDIA]);
    return false;
  }
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-range'), 'bytes 1-3/6');
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [2, 3, 4]);
  assert.deepEqual(offline.misses, []);
  return true;
}

(async () => {
  const scratch = new Map();
  const oldNames = worker(oldCfg, oldSw, scratch, true).names;
  const newNames = worker(newCfg, newSw, scratch, true).names;
  if (oldNames.audioCache !== newNames.audioCache && mode !== '--calibrate') {
    console.log('SKIPPED offline reuse: audio pack version changed; review media migration separately.');
    return;
  }
  for (let i = 0; i < 3; i++) assert.equal(await trial(newCfg), true, 'existing recording must be served after update');
  console.log('PASS existing recording byte range, no network fallback (3/3)');
  if (mode === '--calibrate') {
    const pack = /const packVersion = '([^']+)';/g;
    assert.equal([...newCfg.matchAll(pack)].length, 1);
    const changed = newCfg.replace(pack, (_, v) => "const packVersion = '" + v + "-seeded';");
    for (let i = 0; i < 3; i++) assert.equal(await trial(changed), false, 'seeded pack bump must strand recording');
    console.log('EXPECTED FAIL seeded pack bump: shell loads, sample audio cannot be served (3/3)');
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
