#!/usr/bin/env node
// npm install --no-save playwright && npx playwright install chromium
// node tests/install_flow.cjs http://127.0.0.1:8080/{app-entry} Roshan|Bitbloom
// Synthetic browser events. The test does not perform an OS installation.
const assert = require('node:assert/strict');
const { chromium, devices } = require('playwright');

async function run(url, name, options={}) {
  const roshan = name === 'Roshan', outcomes = [];
  const selector = {
    settings: roshan ? '#roshan-offline' : '#bar [data-do=settings]',
    install: roshan ? '#roshan-install' : '[data-do=install]',
    note: roshan ? '#roshan-install-note' : '#bitbloom-install-note',
    ready: roshan ? '#roshan-offline-shell' : '#modal [data-offline]'
  };
  const browser = await chromium.launch(options.browserOptions || {});
  const profiles = [
    ['Android phone', devices['Pixel 7']],
    ['short Android phone', {...devices['Pixel 7'], viewport:{width:360,height:500}}],
    ['iPhone-style viewport', devices['iPhone 13']],
    ['desktop', {viewport:{width:1280,height:800}}]
  ];
  try {
    for (const [profile, config] of profiles) {
      const context = await browser.newContext({...config, defaultBrowserType: undefined});
      try {
        await context.addInitScript(({apple}) => {
          const original = window.matchMedia.bind(window);
          window.testDisplay = new EventTarget();
          window.testDisplay.matches = false;
          window.matchMedia = q => q === '(display-mode: standalone)' ? testDisplay : original(q);
          if (apple) Object.defineProperty(navigator, 'standalone', { configurable:true,value:false });
          window.testInstallCalls = 0;
          window.addEventListener('beforeinstallprompt', e => {
            if (e.isTrusted) { e.preventDefault(); e.stopImmediatePropagation(); }
          }, {capture:true});
          window.installEvent = (mode) => {
            const event = new Event('beforeinstallprompt', {cancelable:true});
            const choice = {outcome:mode === 'dismissed' ? 'dismissed' : 'accepted'};
            event.prompt = async () => {
              ++window.testInstallCalls;
              if (mode === 'rejected') throw Error('Prompt no longer available');
              if (mode === 'pending') return new Promise(() => {});
              return mode === 'legacy' ? undefined : choice;
            };
            event.userChoice = Promise.resolve(choice);
            window.dispatchEvent(event);
            return event.defaultPrevented;
          };
        }, {apple: profile.startsWith('iPhone')});
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(String(e)));
        await page.goto(url);
        if (roshan && profile !== 'desktop') {
          const toggle = page.locator('#roshan-main-menu-toggle, .roshan-menu-toggle, #roshan-menu-toggle').first();
          if (await toggle.count() && await toggle.isVisible()) await toggle.click();
        }
        const button = page.locator(selector.install), note = page.locator(selector.note), ready = page.locator(selector.ready);
        const open = async () => {
          const setting = page.locator(selector.settings);
          if (roshan && !(await setting.isVisible())) {
            await page.getByRole('button',{name:/^(menu|open menu|more)$/i}).click();
          }
          await setting.click();
          await button.waitFor({state:'visible'});
        };
        const label = async text => { await page.waitForFunction(([s,t])=>document.querySelector(s)?.textContent.trim()===t,[selector.install,text]); };
        const contains = async re => assert.match(await note.textContent(),re,profile);
        if (roshan) {
          const welcome = page.locator('.quick-start-links button').first();
          if (await welcome.count() && await welcome.isVisible()) await welcome.click();
          await page.keyboard.press('Escape');
        }
        await open();
        await label('How to install');
        await page.waitForFunction(s=>/ready offline|ready for offline/i.test(document.querySelector(s)?.textContent),selector.ready,{timeout:25000});
        assert.ok(await button.isVisible(), 'Offline readiness must not hide installation');
        await button.click();
        if (profile.startsWith('iPhone')) await contains(/Safari.*Share.*Add to Home Screen/);
        else await contains(/browser menu|Install app.*Add to Home screen/i);

        for (const [mode, expectation] of [
          ['dismissed', /Install not confirmed/],
          ['rejected', /Install prompt unavailable/],
          ['accepted', /Install requested/],
          ['legacy', /Install requested/],
          ['pending', /Install app|Add to Home Screen/i]
        ]) {
          assert.equal(await page.evaluate(mode=>installEvent(mode), mode), true);
          await label('Install ' + name);
          await button.click();
          await label('How to install');
          await contains(expectation);
          await button.click();
          await contains(/Install app|Add to Home screen/i);
        }
        assert.equal(await page.evaluate(()=>window.testInstallCalls),5,'Each prompt must be consumed exactly once');

        // Android WebAPK can emit appinstalled while installation is still pending.
        await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
        await label('How to install');
        assert.ok(await button.isVisible());
        await contains(/Install requested.*check for/i);
        assert.doesNotMatch(await note.textContent(), /was installed|successfully installed/i);
        assert.match(await ready.textContent(),/ready offline|ready for offline/i);

        // Retry remains available after closing and reopening Settings.
        await page.getByRole('button',{name:'Close',exact:true}).click();
        await open();
        await button.click();
        await contains(/Install app|Add to Home screen/i);
        await page.evaluate(() => {
          testDisplay.matches = true;
          testDisplay.dispatchEvent(new Event('change'));
        });
        assert.equal(await button.isVisible(),false);
        await contains(new RegExp('Running as the ' + name + ' app'));
        await page.evaluate(() => {
          testDisplay.matches = false;
          testDisplay.dispatchEvent(new Event('change'));
        });
        await label('How to install');
        assert.ok(await button.isVisible());
        if (profile.startsWith('iPhone')) {
          await page.evaluate(() => {
            Object.defineProperty(navigator, 'standalone', {configurable:true,value:true});
            testDisplay.dispatchEvent(new Event('change'));
          });
          assert.equal(await button.isVisible(),false);
          await contains(/Running as the .* app/);
        }
        assert.deepEqual(errors,[],profile);
        outcomes.push(profile);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
  return outcomes;
}
module.exports = { run };
if (require.main === module) {
  const [, , url, name] = process.argv;
  if (!url || !['Roshan','Bitbloom'].includes(name)) {
    console.error('Usage: node tests/install_flow.cjs <app URL> Roshan|Bitbloom');
    process.exit(2);
  }
  run(url,name).then(result=>console.log('Passed: ' + result.join(', ')),error=>{console.error(error);process.exitCode=1;});
}
