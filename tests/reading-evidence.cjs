'use strict';
// node tests/reading-evidence.cjs .  (Playwright + Chromium)
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const root = path.resolve(process.argv[2] || path.join(__dirname,'..'));
const ids = [13,14,85,88,95];
const paired = new Set([41,255,263,264,283,285]);
const other = [3,1,0,2,1,3,0,1,0,2,0,0,2,0,3];
const norm = text => text.replace(/\s+/gu,' ').trim();
async function check(page) {
  const errors = [];
  page.on('pageerror',err => errors.push(err.message));
  await page.goto(pathToFileURL(path.join(root,'Roshan.html')).href+'#home',{waitUntil:'domcontentloaded'});
  const {all,notes} = await page.evaluate(() => ({
    all:App.speedReading.content.passages,notes:JSON.parse(document.getElementById('reading-highlight-data').textContent).passages
  }));
  const passages = ids.map(id => all.find(p => p.id === id));
  // Recheck the written explanations if any stem, key or alternative changes.
  const content = passages.flatMap(p => p.questions.map(q => [q.number,q.prompt,q.answer,q.options]));
  assert.equal(createHash('sha256').update(JSON.stringify(content)).digest('hex'),
    'd35116c54bcdf5d8bd6fd4befd427c3b843020bae06b37a37fd7083fb57731c6','Recheck evidence explanations after question changes');
  const off = async () => assert.equal(await page.locator('.evidence-offer,#evidence-dialog').count(),0);
  const state = () => page.evaluate(() => localStorage.getItem(App.speedReading.storageKey));
  await page.evaluate(() => {location.hash='#quiz/reading';});
  await page.locator('#reading-level-nav').waitFor();
  await off();
  // Include a non-pilot passage. A submitted passage must remain hidden
  // until the rest of the bundle has also been scored.
  for (const id of [...ids,46]) {
    const level = all.find(p => p.id === id).level.replace('+','plus');
    await page.locator('#reading-level-'+level).click();
    await page.locator('#reading-select-'+id).check();
  }
  await page.locator('#reading-start').click();
  for (let n=0;n<6;n++) {
    await page.locator('#reading-ready').waitFor();
    await off();
    await page.locator('#reading-ready').click();
    await off();
    const groups = page.locator('.reading-question-group');
    for (let j=0;j<3;j++) await groups.nth(j).getByRole('radio').first().check();
    await page.locator('#reading-submit').click();
  }
  await page.locator('.reading-score').waitFor();
  assert.equal(await page.locator('.evidence-offer').count(),5);
  assert.equal(await page.locator('#evidence-open-46').count(),0);
  assert.equal(await page.locator('.reading-answer').count(),18);
  const before = await state();
  const answers = await page.locator('.reading-review').allTextContents();
  const score = await page.locator('.reading-score').innerText();
  const d = page.locator('#evidence-dialog[open]');
  const action = () => d.locator('.evidence-actions .primary');
  const next = async () => action().click();
  let seen = 0;
  for (const p of passages) {
    const button = page.locator('#evidence-open-'+p.id);
    await button.click();
    await d.waitFor();
    await page.keyboard.press('Escape');
    await d.waitFor({state:'detached'});
    assert(await button.evaluate(b => b === document.activeElement));
    await button.press('Enter');
    for (const q of p.questions) {
      const expected = notes[p.id].questions.find(z => z.number === q.number).excerpts[0];
      assert.equal(await d.locator('h3').textContent(),q.prompt);
      assert((await d.locator('.evidence-answer').innerText()).includes(q.options[q.answer]));
      assert(await action().isDisabled());
      const parts = await d.locator('.evidence-line span').allTextContents();
      assert.equal(norm(parts.join(' ')),norm(p.passageFa));
      assert(parts.includes(expected));
      if (!seen) {
        await d.getByRole('radio').first().press('Space');
        await next();
        await d.locator('textarea').fill('A private <b>note</b>');
        await next();
        assert.equal(await d.locator('.evidence-draft').textContent(),'A private <b>note</b>');
        assert.equal(await d.locator('.evidence-draft b').count(),0);
        await d.getByRole('button',{name:'Try again'}).click();
      }
      await d.getByRole('radio').nth(parts.indexOf(expected)).check();
      await next();
      const alternative = q.options[other[seen++]];
      assert.equal(await d.locator('.evidence-foil').textContent(),alternative);
      assert.notEqual(alternative,q.options[q.answer]);
      if (seen>1) assert.equal(await d.locator('textarea').inputValue(),'');
      await next();
      const spans = await d.locator('.evidence-clue .fa').allTextContents();
      assert.equal(spans[0],expected);
      assert.equal(new Set(spans).size,paired.has(q.number) ? 2 : 1);
      for (const text of spans) assert(p.passageFa.includes(text) && parts.includes(text));
      assert.equal(await d.locator('.evidence-clue strong').count(),spans.length);
      assert((await d.locator('.evidence-why').textContent()).length>30);
      assert(await d.evaluate(e => e.scrollWidth<=e.clientWidth+1));
      await next();
    }
    await d.waitFor({state:'detached'});
  }
  assert.equal(seen,15);
  assert.equal(await state(),before);
  assert.equal(await page.locator('.reading-score').innerText(),score);
  assert.deepEqual(await page.locator('.reading-review').allTextContents(),answers);
  assert(!await page.evaluate(() => JSON.stringify(localStorage).includes('A private')));
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#evidence-open-13').waitFor();
  assert.equal(await page.locator('.evidence-offer').count(),5);
  assert.equal(await state(),before);
  assert.deepEqual(errors,[]);
  console.log('Scored review only. 5 pilots, 15 questions, 6 pairs, 1 control. Original scores, review and storage retained.');
}
(async () => {
  const b = await chromium.launch({executablePath:process.env.CHROME_BIN||undefined});
  try {
    const page = await b.newPage({serviceWorkers:'block',viewport:{width:390,height:844}});
    await check(page);
  } finally {await b.close();}
})().catch(err => {console.error(err);process.exitCode=1;});
