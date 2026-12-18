'use strict';
// node tests/home-paths.cjs .  (Playwright + Chromium)
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const root = path.resolve(process.argv[2] || path.join(__dirname,'..'));
async function run(browser) {
  const p = await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const errors = [];
  p.on('pageerror',e => errors.push(e.message));
  await p.route('**/*',r => {
    const url = new URL(r.request().url()), rel = url.pathname.slice(1);
    if (url.origin !== 'http://127.0.0.1' || !/^(Roshan\.html|assets\/[\w.-]+|fonts\/[\w.-]+|pwa-[\w.-]+\.json)$/.test(rel)) return r.abort();
    return r.fulfill({path:path.join(root,rel)});
  });
  const tap = id => p.locator('#'+id).tap();
  const visible = id => p.locator('#'+id).waitFor();
  const saved = () => p.evaluate(() => [App.store.snapshot(['session','study','quiz','progress']),App.speedReading.state]);
  const home = async mode => {
    await tap('brand'); await visible('home-paths');
    const active = p.locator('#home-paths [data-home-continue]');
    assert.equal(await active.count(),1);
    assert.equal(await active.getAttribute('data-home-continue'),mode);
    assert.equal(await p.locator('#home-paths button.primary').count(),1);
    assert.equal(await p.locator('#home-paths button').filter({hasText:/Continue|Resume/}).count(),1);
  };
  await p.goto('http://127.0.0.1/Roshan.html#home',{waitUntil:'domcontentloaded',timeout:90000});
  await visible('home-paths');
  await p.evaluate(() => {App.prefs.autoplay=false;App.savePrefs();});
  for (const id of ['study','practice','quiz','reading','plan','offline']) {
    const b = p.locator('#home-'+id);
    assert(await b.isVisible());
    assert(await b.evaluate(e => {
      const box = e.getBoundingClientRect();
      return box.bottom<=innerHeight && box.height>=44 && box.left>=0 && box.right<=innerWidth;
    }),id+' should be within reach');
  }
  await tap('home-offline'); await visible('roshan-offline-dialog'); await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.activeElement.id === 'home-offline');
  await tap('quick-start-home');
  assert.match(await p.locator('.quick-start-body').innerText(),/10-minute plan/);
  await p.keyboard.press('Escape');
  await tap('home-practice'); await tap('practice-start'); await tap('practice-reveal'); await tap('practice-again');
  await home('practice');
  assert.equal(await p.getByText('Review 1 due words',{exact:true}).count(),0);
  const before = await saved();
  const prompts = [];
  p.on('dialog',async d => {prompts.push(d.message()); await d.dismiss();});
  await tap('home-quick-due');
  const keep = p.getByRole('button',{name:'Keep saved session'});
  await keep.waitFor();
  assert.deepEqual(prompts,[],'One themed replacement prompt is enough');
  assert(await keep.evaluate(e => e === document.activeElement));
  await keep.tap();
  assert.deepEqual(await saved(),before);
  await tap('practice-discard'); await tap('mode-end-cancel');
  assert.deepEqual(await saved(),before);
  await tap('home-study'); await visible('study-start');
  assert(await p.locator('#study-start').evaluate(e => e.getBoundingClientRect().bottom<=innerHeight));
  await tap('study-start'); await tap('study-intro-skip-all'); await visible('study-option-0');
  await home('study');
  await tap('home-quiz'); await tap('quiz-start'); await visible('quiz-option-0');
  await home('quiz');
  const multiple = await saved();
  await tap('home-practice'); await visible('practice-reveal');
  await home('practice');
  assert.deepEqual(await saved(),multiple);
  await tap('home-reading'); await tap('reading-level-3'); await tap('reading-select-13');
  assert.equal(await p.locator('#reading-start').count(),1);
  assert.equal(await p.locator('.evidence-offer').count(),0);
  await tap('reading-start'); await visible('reading-timer');
  const started = await saved();
  await home('reading');
  const time = p.locator('#home-reading-time');
  assert.match(await time.textContent(),/Timer running/);
  await p.waitForFunction(previous => document.getElementById('home-reading-time').textContent !== previous,await time.textContent());
  await tap('home-quiz'); await visible('quiz-option-0'); await home('reading');
  await tap('home-continue'); await visible('reading-timer');
  assert.deepEqual(await saved(),started,'Viewing Home and the quiz must preserve the Reading deadline');
  await tap('reading-ready'); await visible('reading-submit');
  await tap('reading-q-37-0');
  const responses = await saved();
  await home('reading');
  assert.match(await time.textContent(),/Questions ready/);
  await tap('home-continue');
  assert(await p.locator('#reading-q-37-0').isChecked());
  assert.equal(await p.locator('.reading-passage').count(),0);
  assert.deepEqual(await saved(),responses);
  assert.deepEqual(errors,[]);
  console.log('Six direct routes, one clear return, independent queues, real countdown, pending answers and focus restoration passed.');
}
async function nextBatch(browser) {
  const {pathToFileURL} = require('node:url');
  const p = await browser.newPage({serviceWorkers:'block'});
  const errors = [];
  p.on('pageerror',e => errors.push(e.message));
  const click = selector => p.locator(selector).click();
  await p.goto(pathToFileURL(path.join(root,'Roshan.html')).href+'#home',{waitUntil:'domcontentloaded',timeout:90000});
  await click('#home-study');
  await click('[data-study-format="fa-en"]');
  await click('#study-start');
  for (let i=0;i<5;i++) await click('#study-intro-continue');
  for (let i=0;i<5;i++) {await click('#study-skip'); await click('#study-next');}
  await click('#study-finish-retries');
  await click('#study-home');
  await p.locator('#home-continue').waitFor();
  const state = () => p.evaluate(() => App.study.state);
  const done = await state();
  assert.equal(done.pass.offset,5);
  assert.match(await p.locator('.home-resume').innerText(),/Next batch ready/);
  await click('#home-continue');
  await p.locator('#study-next-batch').waitFor();
  assert.deepEqual(await state(),done);
  await click('#study-next-batch');
  await p.locator('#study-intro-continue').waitFor();
  const next = await state();
  assert.equal(next.pass.id,done.pass.id);
  assert.deepEqual(next.session.keys,done.pass.keys.slice(5,10));
  assert.deepEqual(errors,[]);
  console.log('Five introductions, a completed first batch, and the exact next five terms remain reachable from Home.');
}
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN||undefined});
  try {await run(browser);await nextBatch(browser);} finally {await browser.close();}
})().catch(err => {console.error(err);process.exitCode=1;});
