'use strict';
// npm install --no-save playwright && npx playwright install chromium
// CHROME_BIN=/optional/chromium node tests/pickers.cjs [release-root]
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium,devices}=require('playwright');
const root=path.resolve(process.argv[2]||path.join(__dirname,'..'));
const basePath='/roshan-demo/';
const types={html:'text/html',js:'application/javascript',css:'text/css',json:'application/json',webmanifest:'application/manifest+json',woff2:'font/woff2',png:'image/png',svg:'image/svg+xml',ico:'image/x-icon'};
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const p=decodeURIComponent(url.pathname);
  const file=path.resolve(root,p.slice(basePath.length)||'index.html');
  if(!p.startsWith(basePath)||!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':types[path.extname(file).slice(1)]||'application/octet-stream','Cache-Control':'no-store'});
  fs.createReadStream(file).pipe(res);
});
const qaTimeout=60000;
const live=(p,id)=>p.locator('#'+id+'-picker');
const backing=(p,id)=>p.locator('#'+id);
const popup=p=>p.locator('.roshan-select-dialog[open]');
const vocPopup=p=>p.locator('.vocabulary-picker-dialog[open]:not(.roshan-select-dialog)');
const assertVisible=async loc=>loc.waitFor({state:'visible',timeout:qaTimeout});
const assertClosed=async loc=>loc.waitFor({state:'hidden',timeout:qaTimeout});
const chooseRoute=async(p,hash,marker)=>{
  await p.evaluate(hash=>{location.hash=hash;},hash);
  await p.waitForFunction(hash=>location.hash===hash,hash);
  if(marker) await assertVisible(p.locator(marker));
};
const click=async loc=>{await assertVisible(loc);await loc.click();};
const value=(p,id)=>backing(p,id).inputValue();
const getTheme=p=>p.locator('html').getAttribute('data-theme');
async function popupAppearance(d,theme){
  const info=await d.evaluate(el=>{
    const box=el.getBoundingClientRect(),close=el.querySelector('header button'),list=el.querySelector('.vocabulary-picker-list');
    const sample=document.createElement('span');
    sample.style.cssText='position:absolute;pointer-events:none;visibility:hidden;background-color:var(--surface);color:var(--ink)';
    el.append(sample);
    const style=getComputedStyle(el),themeStyles=getComputedStyle(sample);
    const values={left:box.left,right:box.right,top:box.top,bottom:box.bottom,w:innerWidth,h:innerHeight,
      theme:document.documentElement.dataset.theme,background:style.backgroundColor,backgroundExpected:themeStyles.backgroundColor,ink:style.color,inkExpected:themeStyles.color,
      closeHeight:close.getBoundingClientRect().height,listY:getComputedStyle(list).overflowY,
      listWidth:list.clientWidth,listScrollWidth:list.scrollWidth};
    sample.remove();return values;
  });
  assert.equal(info.theme,theme);
  assert.equal(info.background,info.backgroundExpected);
  assert.equal(info.ink,info.inkExpected);
  assert.notEqual(info.background,info.ink);
  assert(info.left>=0&&info.top>=0&&info.right<=info.w+1&&info.bottom<=info.h+1,JSON.stringify(info));
  assert(info.closeHeight>=44&&info.listY==='auto',JSON.stringify(info));
  assert(info.listScrollWidth<=info.listWidth+1,JSON.stringify(info));
  return info.background;
}
async function open(p,id,theme){
  const b=live(p,id);await click(b);
  const d=popup(p);await assertVisible(d);const backdrop=await popupAppearance(d,theme);
  assert.equal(await b.getAttribute('aria-expanded'),'true');
  assert.equal(await d.getByRole('heading',{level:2}).count(),1);
  assert.equal(await backing(p,id).isVisible(),false);
  assert.equal(await d.locator('[data-picker-option][aria-pressed="true"]').count(),1);
  return {d,backdrop,b};
}
async function pick(p,id,theme,target){
  const {d}=await open(p,id,theme);
  const index=await backing(p,id).evaluate((s,v)=>[...s.options].find(o=>o.value===v)?.index,target);
  assert.notEqual(index,undefined,id+' missing '+target);
  await click(d.locator('[data-picker-option="'+index+'"]'));
  await assertClosed(d);
  assert.equal(await value(p,id),target,id+' handler did not retain selection');
  const expected=await backing(p,id).evaluate(s=>s.selectedOptions[0].label);
  assert.equal(await live(p,id).locator('span').first().textContent(),expected,id+' trigger lost current label');
}
async function cancel(p,id,theme){
  const previous=await value(p,id);
  const {d,b}=await open(p,id,theme);await p.keyboard.press('Escape');await assertClosed(d);
  assert.equal(await b.getAttribute('aria-expanded'),'false');
  assert.equal(await value(p,id),previous);
  assert.equal(await p.evaluate(()=>document.activeElement.id),id+'-picker');
}
async function themeChange(p,current,next){
  await chooseRoute(p,'#settings','#st-color-theme-picker');
  const {d,backdrop}=await open(p,'st-color-theme',current);
  const ix=await backing(p,'st-color-theme').evaluate((s,v)=>[...s.options].find(o=>o.value===v).index,next);
  await click(d.locator('[data-picker-option="'+ix+'"]'));
  await assertClosed(d);
  await p.waitForFunction(v=>document.documentElement.dataset.theme===v,next);
  assert.equal(await value(p,'st-color-theme'),next);
  return backdrop;
}
async function settings(p,theme,profile){
  const explicit=profile==='phone'?'desktop':'mobile';
  await pick(p,'st-display-mode',theme,explicit);
  assert.equal(await p.locator('html').getAttribute('data-layout'),explicit);
  await pick(p,'st-display-mode',theme,'auto');
  const font=theme==='light'?'amiri':theme==='dark'?'vazirmatn':'notonastaliqurdu';
  await pick(p,'st-persian-font',theme,font);
  assert.equal(await p.locator('html').getAttribute('data-persian-font'),font);
  assert.equal(await p.locator('input#tx-file[type="file"]').count(),1);
  assert.equal(await p.locator('input#appearance-main[type="color"]').count(),1);
  return font;
}
async function tutorial(p,theme,profile){
  await chooseRoute(p,'#settings','#quick-start-settings button');
  await click(p.locator('#quick-start-settings button'));
  const d=p.locator('#quick-start-dialog[open]');
  await assertVisible(d);
  for(let i=0;i<2;i++)await click(d.getByRole('button',{name:'Next',exact:true}));
  await click(d.locator('.quick-start-layout summary'));
  const explicit=profile==='phone'?'desktop':'mobile';
  await cancel(p,'quick-start-layout',theme);
  assert.equal(await d.isVisible(),true,'Escape closed Quick Start instead of its nested picker');
  await pick(p,'quick-start-layout',theme,explicit);
  assert.equal(await d.isVisible(),true,'selection closed Quick Start');
  assert.equal(await p.locator('html').getAttribute('data-layout'),explicit);
  await pick(p,'quick-start-layout',theme,'auto');
  await p.keyboard.press('Escape');await assertClosed(d);
  assert.equal(await value(p,'st-display-mode'),'auto','display mirror diverged');
}
async function reading(p,theme,savedFont){
  await chooseRoute(p,'#quiz/reading','#reading-seconds-picker');
  const summary=p.locator('.reading-font-shortcut summary');
  const state=await summary.evaluate(s=>s.parentElement.open);
  if(!state)await click(summary);
  const font=p.locator('.reading-font-shortcut select[data-persian-font-picker]');
  const id=await font.getAttribute('id');
  assert.equal(await value(p,id),savedFont,'Reading did not use Settings font');
  const next=savedFont==='amiri'?'gulzar':'amiri';
  await pick(p,id,theme,next);
  assert.equal(await p.locator('html').getAttribute('data-persian-font'),next);
  const idTime='reading-seconds';
  const before=await value(p,idTime);
  const short=await backing(p,idTime).evaluate(s=>s.options[0].value);
  const long=await backing(p,idTime).evaluate(s=>s.options[2].value);
  const target=before===long?short:long;
  const {d}=await open(p,idTime,theme);
  const key=target===long?'End':'Home';
  await p.keyboard.press(key);await p.keyboard.press('Enter');await assertClosed(d);
  assert.equal(await value(p,idTime),target,'Reading timer did not apply keyboard selection');
  await p.waitForFunction(()=>document.activeElement.id==='reading-seconds-picker');
  assert.notEqual(await p.evaluate(()=>App.speedReading.state.selection.timingOffsets[App.speedReading.state.selection.level]),0);
}
async function lesson(p,theme,chi=false){
  const withRecording=await p.evaluate(chi=>{
    return App.days.find(d=>d.terms.some(r=>{
      const rows=(r.audio_variants||[]).filter(a=>a.audio_file&&a.audio_sha256);
      return chi?rows.length>1:new Set([r.audio_sha256,...rows.map(a=>a.audio_sha256)]).size>1;
    }))?.key;
  },chi);
  assert(withRecording,'fixture course exposes no known selector');
  await chooseRoute(p,'#lesson/'+encodeURIComponent(withRecording),'#roshan-lesson-jump-picker');
  const id='roshan-lesson-jump';
  const other=await backing(p,id).evaluate(s=>[...s.options].find(o=>o.value!==s.value&&o.textContent.includes('term'))?.value);
  const {d}=await open(p,id,theme);
  const list=d.locator('.vocabulary-picker-list');
  const close=d.getByRole('button',{name:'Close',exact:true});
  const old=await close.boundingBox();
  await list.evaluate(l=>{l.scrollTop=l.scrollHeight;});
  assert(await list.evaluate(l=>l.scrollTop>0),'long lesson list failed to scroll inside modal');
  assert.deepEqual(await close.boundingBox(),old,'Close controls scrolled away');
  const ix=await backing(p,id).evaluate((s,v)=>[...s.options].find(o=>o.value===v).index,other);
  await click(d.locator('[data-picker-option="'+ix+'"]'));await assertClosed(d);
  await p.waitForFunction(key=>App.parseRoute().day===key,other);
  assert.equal(await value(p,id),other);
  await chooseRoute(p,'#lesson/'+encodeURIComponent(withRecording),'#roshan-lesson-jump-picker');
  const row=p.locator('#main select[data-roshan-recording-picker]').first();
  await row.waitFor({state:'attached'});
  const recID=await row.evaluate(s=>s.nextElementSibling.id.replace(/-picker$/,''));
  // Recording selectors may not have source IDs; choose through the generated button.
  const b=live(p,recID);await click(b);await assertVisible(popup(p));await popupAppearance(popup(p),theme);
  const before=await row.evaluate(s=>({index:s.selectedIndex,hash:App.byKey.get(s.closest('.term').dataset.id).audio_sha256}));
  await click(popup(p).locator('[data-picker-option="'+(before.index===0?1:0)+'"]'));await assertClosed(popup(p));
  const after=await row.evaluate(s=>({index:s.selectedIndex,hash:App.byKey.get(s.closest('.term').dataset.id).audio_sha256}));
  assert.notEqual(after.index,before.index);
  assert.notEqual(after.hash,before.hash,chi?'ChiMiShe variant did not change':'WLC variant did not change');
}
async function vocabulary(p,theme){
  for(const mode of ['study','practice','quiz']){
    await chooseRoute(p,'#'+mode,'#'+mode+'-set-picker');
    await click(live(p,mode+'-set'));
    const d=vocPopup(p);await assertVisible(d);await popupAppearance(d,theme);
    const target=await value(p,mode+'-set')==='week:1'?'week:2':'week:1';
    await click(d.locator('[data-vocabulary-scope="'+target+'"]'));
    await assertClosed(d);assert.equal(await value(p,mode+'-set'),target);
  }
}
async function offline(p,theme){
  await chooseRoute(p,'#home','#main h1');
  if(!(await p.locator('#roshan-offline').isVisible())){
    const menu=p.locator('.layout-menu');await click(menu);
  }
  await click(p.locator('#roshan-offline'));
  const parent=p.locator('#roshan-offline-dialog[open]');
  await assertVisible(parent);
  const ids=Array.from({length:3},(_,i)=>'roshan-audio-scope-'+i);
  await assertVisible(live(p,ids[0]));
  await cancel(p,ids[0],theme);
  assert.equal(await parent.isVisible(),true,'Escape closed Offline instead of nested picker');
  if(await value(p,ids[0])!=='all')await pick(p,ids[0],theme,'all');
  await assertClosed(live(p,ids[1]));
  await pick(p,ids[0],theme,'chimishe');
  await pick(p,ids[1],theme,'chi-2');
  await pick(p,ids[2],theme,'chi-2-1');
  await backing(p,ids[2]).evaluate(s=>{s.disabled=true;});
  await p.waitForFunction(id=>document.getElementById(id+'-picker').disabled,ids[2]);
  await backing(p,ids[2]).evaluate(s=>{s.disabled=false;});
  await p.waitForFunction(id=>!document.getElementById(id+'-picker').disabled,ids[2]);
  // Selecting the same choice must not reset dependent selections.
  const {d}=await open(p,ids[0],theme);
  await click(d.locator('[data-picker-option][aria-pressed="true"]'));await assertClosed(d);
  assert.equal(await value(p,ids[2]),'chi-2-1');
  await p.keyboard.press('Escape');await assertClosed(parent);
}
async function testProfile(browser,url,label,profile){
  const context=await browser.newContext({...profile,colorScheme:'dark',reducedMotion:'reduce',serviceWorkers:'allow'});
  try{
    const p=await context.newPage();p.setDefaultTimeout(qaTimeout);
    const errors=[];p.on('pageerror',error=>errors.push(error.stack||error.message));
    await p.goto(url+'#home',{waitUntil:'domcontentloaded',timeout:90000});
    const backgrounds=new Set();let current=await getTheme(p);
    for(const theme of ['light','dark','roshan']){
      backgrounds.add(await themeChange(p,current,theme));current=theme;
      const font=await settings(p,theme,label);
      await tutorial(p,theme,label);
      await reading(p,theme,font);
      await lesson(p,theme);
      await vocabulary(p,theme);
      await offline(p,theme);
      assert.deepEqual(await p.evaluate(()=>App.progress),{},'picker changes graded words');
      console.log(label+' '+theme+': theme/display/font, nested Quick Start, reading timer/font, lesson/recording, 3 vocabulary modes, nested 3-level Offline');
    }
    assert.equal(backgrounds.size,3,'the three theme modes did not paint different menu surfaces');
    const chi=await context.newPage();chi.on('pageerror',e=>errors.push(e.stack||e.message));
    await chi.goto(url+'?curriculum=chimishe#home',{waitUntil:'domcontentloaded',timeout:90000});
    const chiTheme=await getTheme(chi);
    await lesson(chi,chiTheme,true);
    assert.deepEqual(errors,[]);
    console.log(label+' ChiMiShe source recording picker passed');
  }finally{await context.close();}
}
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+server.address().port+basePath+'Roshan.html';
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,args:['--no-sandbox']});
  try{
    const profiles={phone:{...devices['Pixel 7'],viewport:{width:360,height:620}},desktop:{viewport:{width:1280,height:820}}};
    await Promise.all(Object.entries(profiles).filter(([name])=>!process.env.PICKER_PROFILE||process.env.PICKER_PROFILE===name)
      .map(([name,profile])=>testProfile(browser,url,name,profile)));
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
