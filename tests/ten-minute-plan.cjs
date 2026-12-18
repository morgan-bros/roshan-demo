'use strict';
// node tests/ten-minute-plan.cjs .  (Playwright + Chromium)
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const root = path.resolve(process.argv[2] || path.join(__dirname,'..'));
const url = pathToFileURL(path.join(root,'Roshan.html')).href;
async function run(browser) {
  const p = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  const errors = [];
  p.on('pageerror',e => errors.push(e.message));
  const click = id => p.locator('#'+id).click();
  const wait = id => p.locator('#'+id).waitFor();
  const route = async (hash,id) => { await p.evaluate(h => {location.hash=h;},hash); await wait(id); };
  const queues = () => p.evaluate(() => JSON.stringify([App.store.snapshot(['session','quiz','study']),App.speedReading.state]));
  const plan = () => p.evaluate(() => App.shortPlan.current());
  const counts = async () => {
    await wait('plan-start');
    return p.locator('.plan-list details').evaluateAll(ds => Object.fromEntries(ds.map(d => [d.dataset.kind,d.querySelectorAll('li').length])));
  };
  const words = () => p.locator('.plan-list bdi').allTextContents();
  await p.goto(url+'#home',{waitUntil:'domcontentloaded',timeout:90000});
  await click('home-plan');
  assert.deepEqual(await counts(),{fresh:24,read:4});
  assert.equal(await plan(),null);
  const first = await words();
  await click('plan-length-5');
  assert.deepEqual(await counts(),{fresh:12,read:2});
  await click('plan-length-15');
  assert.deepEqual(await counts(),{fresh:36,read:6});
  await click('plan-length-10');
  assert.deepEqual(await counts(),{fresh:24,read:4});
  assert.deepEqual(await words(),first);
  assert.equal(await p.evaluate(() => Object.keys(App.progress).length),0);
  // Seed real unfinished queues and a selection of due and future terms.
  await route('#practice','practice-start');
  await click('practice-start'); await wait('practice-reveal');
  await route('#quiz','quiz-start'); await click('quiz-start'); await wait('quiz-option-0');
  await route('#study','study-start'); await click('study-start'); await wait('study-intro-skip-all');
  await route('#quiz/reading','reading-level-3'); await click('reading-level-3');
  await p.locator('#reading-select-13').check(); await click('reading-start'); await click('reading-ready');
  await p.locator('#reading-q-37-0').check();
  const expected = await p.evaluate(() => {
    for (const row of App.all.slice(0,15)) App.grade(row,'again');
    App.grade(App.all[15],'known');
    return [...App.all.slice(0,12),...App.all.slice(16,28)].map(r => r.id);
  });
  const original = await queues();
  await route('#home','home-plan'); await click('home-plan');
  assert.deepEqual(await counts(),{due:12,fresh:12,read:4});
  await click('plan-start'); await wait('plan-task');
  const start = await plan();
  assert.deepEqual(start.steps.slice(0,24).map(x => x.id),expected);
  assert(!start.steps.some(x => x.kind === 'listen'),'Unverified recording in text-only profile');
  await click('plan-reveal'); await click('plan-known');
  assert.equal(await p.evaluate(id => App.progressFor(id).n,expected[0]),2);
  await click('plan-reveal');
  const paused = await plan();
  assert.equal(paused.index,1); assert.equal(paused.shown,true);
  await click('plan-pause'); await wait('home-plan');
  assert.equal(await queues(),original);
  await p.reload({waitUntil:'domcontentloaded',timeout:90000});
  assert.deepEqual(await plan(),paused);
  await click('home-plan'); await wait('plan-again');
  assert.equal(await p.locator('#plan-task').getAttribute('data-id'),expected[1]);
  await click('plan-again');
  for (let i=2;i<24;i++) { await click('plan-reveal'); await click('plan-known'); }
  for (let i=0;i<4;i++) {
    const sample = p.locator('#plan-task[data-kind=read] .fa');
    assert((await sample.textContent()).length>5);
    assert.equal(await p.locator('.plan-meaning').count(),0);
    await click('plan-reveal');
    assert((await p.locator('.plan-meaning').textContent()).length>5);
    await click('plan-next');
  }
  await wait('plan-home');
  assert.equal(await plan(),null);
  assert.equal(await queues(),original);
  assert.equal(await p.evaluate(() => Object.values(App.progress).reduce((n,r) => n+r.n,0)),40);
  await click('plan-home'); await click('home-plan'); await click('plan-course');
  await p.waitForFunction(() => window.App?.catalogId === 'chimishe');
  assert.deepEqual(await counts(),{fresh:24,read:4});
  assert.notDeepEqual(await words(),first);
  await click('plan-start'); await wait('plan-task');
  assert.equal((await plan()).catalog,'chimishe');
  await p.locator('.plan-end summary').click(); await click('plan-cancel');
  assert(await plan());
  await p.locator('.plan-end summary').click(); await click('plan-end'); await wait('home-plan');
  assert.equal(await plan(),null);
  assert.deepEqual(errors,[]);
  console.log('Plans cover two courses, three durations, deterministic due/new and future exclusions, text-only study, reentry, one rating per card, and four unchanged queues.');
}
// A single real 12.6 kB clip is enough to distinguish saved bytes from
// an entry that merely exists, a network-only URL or a missing recording.
async function offline(browser) {
  const fs = require('node:fs');
  const clip = 'media/eff35adc5cd7f9c15b43d6aa0dc2570cf481763acad7489f1f8c6b0f545e4246.mp3';
  const data = fs.readFileSync(path.join(process.env.ROSHAN_AUDIO_ROOT||root,clip));
  const page = await browser.newPage({serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror',err => errors.push(err.message));
  await page.route('**/*',route => {
    const url = new URL(route.request().url());
    const rel = url.pathname.slice(1);
    if (url.origin !== 'http://127.0.0.1' || !/^(Roshan\.html|assets\/[\w.-]+|fonts\/[\w.-]+|pwa-[\w.-]+\.json)$/.test(rel)) return route.abort();
    return route.fulfill({path:path.join(root,rel)});
  });
  await page.goto('http://127.0.0.1/Roshan.html#home',{waitUntil:'domcontentloaded',timeout:90000});
  const id = await page.evaluate(async ([file,data]) => {
    const row = App.all.find(r => r.audio_file === file);
    const cache = await caches.open(RoshanPwa.names(new URL('./',location.href)).audioCache);
    await cache.put(file,new Response(new Uint8Array(data)));
    await cache.put(App.all[0].audio_file,new Response('broken'));
    return row.id;
  },[clip,[...data]]);
  await page.context().setOffline(true);
  const click = id => page.locator('#'+id).click();
  await click('home-plan'); await page.locator('#plan-start').waitFor();
  assert.equal(await page.locator('.plan-list [data-kind=listen] li').count(),1);
  await click('plan-start');
  const planned = () => page.evaluate(() => App.shortPlan.current().steps);
  const first = await planned();
  assert.deepEqual(first.filter(x => x.kind === 'listen'),[{kind:'listen',id}]);
  await click('plan-pause');
  await page.evaluate(async file => {
    const cache = await caches.open(RoshanPwa.names(new URL('./',location.href)).audioCache);
    await cache.delete(file);
  },clip);
  // Viewing a saved plan during a temporary loss of audio is read-only.
  await page.evaluate(() => {location.hash='#plan';});
  await page.locator('#plan-start').waitFor();
  assert.equal(await page.locator('[data-kind=listen]').count(),0);
  assert.deepEqual(await planned(),first,'Preview must leave the saved plan intact');
  await click('plan-home');
  await click('home-plan'); await page.locator('#plan-task').waitFor();
  assert.deepEqual(await planned(),first.filter(x => x.kind !== 'listen'));
  assert.deepEqual(errors,[]);
  console.log('Verified one saved recording, rejected damaged bytes and skipped a removed clip on resume.');
}
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN||undefined});
  try {await run(browser); await offline(browser);} finally {await browser.close();}
})().catch(err => {console.error(err);process.exitCode=1;});
