'use strict';
// npm install --no-save playwright && npx playwright install chromium
// node tests/study_flow.cjs [candidate-root] [baseline-html] [baseline-asset-root]
// With a baseline, checks old and new through the same origin, including offline update.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium,devices}=require('playwright');
const candidate=path.resolve(process.argv[2]||path.join(__dirname,'..'));
const baseline=process.argv[3]?path.resolve(process.argv[3]):null;
const baselineAssets=process.argv[4]?path.resolve(process.argv[4]):candidate;
const version=(root)=>fs.readFileSync(path.join(root,'assets/pwa-shared.js'),'utf8').match(/shellVersion = '([^']+)'/)[1];
const basename=(p)=>p.split('/').filter(Boolean)[0];
const rootPath='/roshan-demo/';
const mime={html:'text/html',js:'application/javascript',css:'text/css',json:'application/json',woff2:'font/woff2',ttf:'font/ttf',webmanifest:'application/manifest+json',png:'image/png',mp3:'audio/mpeg',ico:'image/x-icon',svg:'image/svg+xml'};
const archive=JSON.parse(fs.readFileSync(path.join(candidate,'pwa-media-index.json'),'utf8'));
const recording=archive.files.map(([rel])=>rel).find(rel=>fs.existsSync(path.join(candidate,rel))||fs.existsSync(path.join(baselineAssets,rel)))||null;
let old=false;
const server=http.createServer((req,res)=>{
  const p=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
  const rel=p.slice(rootPath.length)||'index.html';
  if(!p.startsWith(rootPath)||rel.includes('..')) return res.writeHead(404).end();
  let file=old&&rel==='Roshan.html'?baseline:path.join(old?baselineAssets:candidate,rel);
  if(!fs.existsSync(file)&&basename(rel)==='media') file=path.join(baselineAssets,rel);
  if(!fs.existsSync(file)||!fs.statSync(file).isFile()) return res.writeHead(404).end();
  const stat=fs.statSync(file),range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
  const headers={'Content-Type':mime[path.extname(file).slice(1)]||'application/octet-stream','Cache-Control':'no-store'};
  if(range) {
    const start=Number(range[1]),end=Math.min(range[2]?Number(range[2]):stat.size-1,stat.size-1);
    if(start>end)return res.writeHead(416).end();
    res.writeHead(206,{...headers,'Content-Length':end-start+1,'Content-Range':'bytes '+start+'-'+end+'/'+stat.size,'Accept-Ranges':'bytes'});
    fs.createReadStream(file,{start,end}).pipe(res);return;
  }
  res.writeHead(200,{...headers,'Content-Length':stat.size});fs.createReadStream(file).pipe(res);
});
const visible=(page,sel)=>page.locator(sel).first().waitFor({state:'visible'});
const blankContext = browser=>browser.newContext({viewport:{width:1200,height:900},reducedMotion:'reduce'});
const sessionSnapshot=(page,key)=>page.evaluate(key=>window.App.store.get(key,null),key);
const progress=page=>page.evaluate(()=>JSON.stringify(window.App.progress));
const waitHash=(page,hash)=>page.waitForFunction(hash=>location.hash===hash,hash);
const click=(p,s)=>p.locator(s).first().click();
const nav=async(p,hash)=>{
  await p.evaluate(h=>{location.hash=h;},hash);
  await waitHash(p,hash);
};
const picker = '.vocabulary-picker-dialog[open]';
const chooseSet=async(p,mode,value)=>{
  await click(p,'#'+mode+'-set-picker');await visible(p,picker);
  const pill=p.locator(picker+' button[data-vocabulary-scope='+JSON.stringify(value)+']');
  await pill.click();await p.locator(picker).waitFor({state:'hidden'});
  assert.equal(await p.locator('#'+mode+'-set').inputValue(),value);
};
async function wholeGroups(p,mode,isChimishe){
  await nav(p,'#'+mode);await visible(p,'#'+mode+'-set-picker');
  const start=await p.locator('#'+mode+'-set').inputValue();
  await click(p,'#'+mode+'-set-picker');await visible(p,picker);
  const h=await p.locator(picker).evaluate(el=>{
    const list=el.querySelector('.vocabulary-picker-list'),r=el.getBoundingClientRect();
    return {inViewport:r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1,
      scrollable:list.scrollHeight>list.clientHeight,groupCount:el.querySelectorAll('.whole-group').length,
      closeHeight:el.querySelector('header button').getBoundingClientRect().height,
      shortcuts:[...list.querySelector('.vocabulary-picker-group').querySelectorAll('[data-vocabulary-scope]')].map(x=>x.dataset.vocabularyScope),
      orderOK:[...el.querySelectorAll('.whole-group')].every(x=>x.previousElementSibling.tagName==='H3'&&x.nextElementSibling.classList.contains('vocabulary-picker-options')),
      first:[...el.querySelectorAll('.whole-group')].slice(0,2).map(x=>[x.dataset.vocabularyScope,x.textContent])};
  });
  assert(h.inViewport&&h.scrollable&&h.closeHeight>=44&&h.orderOK,JSON.stringify(h));
  assert.equal(h.groupCount,isChimishe?55:18);
  assert(h.shortcuts.every(x=>['due','review','all','audio'].includes(x)));
  if (!isChimishe){
    assert.deepEqual(h.first.map(x=>x[0]),['week:1','week:2']);
    assert.match(h.first[0][1],/^Whole week \(\d[\d,]*\)$/);
  } else assert.match(h.first[0][1],/^Whole section/);
  await p.keyboard.press('Escape');await p.locator(picker).waitFor({state:'hidden'});
  assert.equal(await p.locator('#'+mode+'-set').inputValue(),start);
  assert.equal(await p.evaluate(()=>document.activeElement.id),mode+'-set-picker');
  const exact=h.first[0][0];
  await chooseSet(p,mode,exact);
  await p.reload({waitUntil:'domcontentloaded'});await visible(p,'#'+mode+'-set-picker');
  assert.equal(await p.locator('#'+mode+'-set').inputValue(),exact);
  await chooseSet(p,mode,start);
}
const chooseOther=async(p,mode)=>{
  const next=await p.locator('#'+mode+'-set').evaluate(set=>[...set.options].find(o=>o.value.startsWith('lesson:')&&!o.disabled&&o.value!==set.value)?.value);
  assert(next,'At least one other lesson/source group must be available');
  await chooseSet(p,mode,next); return next.slice(7);
};
const assertVisibleInWidth=async(p,selector)=>{
  const bounds=await p.locator(selector).evaluate(e=>({l:e.getBoundingClientRect().left,r:e.getBoundingClientRect().right,w:document.documentElement.clientWidth,h:e.getBoundingClientRect().height}));
  assert(bounds.l>=-0.5&&bounds.r<=bounds.w+0.5&&bounds.h>=40,JSON.stringify(bounds));
};
async function firstVisit(context,url){
  const p=await context.newPage(),errors=[];
  p.on('pageerror',error=>errors.push(error.stack||error.message));
  await p.goto(url,{waitUntil:'domcontentloaded',timeout:90000});
  await p.waitForFunction(()=>!!window.App&&typeof App.views.learn==='function');
  return {p,errors};
}
async function tutorial(p){
  await click(p,'#quick-start-home');
  await visible(p,'#quick-start-dialog[open]');
  assert.match(await p.locator('#quick-start-title').textContent(),/Pick what to study/);
  await p.getByRole('button',{name:'Next',exact:true}).click();
  assert.match(await p.locator('#quick-start-dialog').textContent(),/Change set.* previous answers stay saved/);
  await click(p,'[data-sample-answer="Book"]');
  assert.match(await p.locator('#quick-start-feedback').textContent(),/Correct/);
  assert.equal(await progress(p),'{}');
  await p.getByRole('button',{name:'Next',exact:true}).click();
  await p.getByRole('button',{name:'Choose a study mode',exact:true}).click();
  await waitHash(p,'#learn');await visible(p,'.vocabulary-mode-grid');
}
async function study(p){
  await p.getByRole('button',{name:'Learn new words',exact:true}).click();await visible(p,'#study-set-picker');
  await click(p,'[data-study-format="fa-en"]');
  const set=await chooseOther(p,'study');
  await click(p,'#study-start');await visible(p,'#study-change-set');
  await assertVisibleInWidth(p,'#study-change-set');
  await click(p,'#study-intro-skip-all');
  await click(p,'#study-option-0');await visible(p,'.study-feedback');
  // Playback is scheduled after feedback renders. Wait for its saved
  // marker when applicable, then compare the entire snapshot unchanged.
  await p.waitForFunction(()=>{
    const study=App.store.get('study',null),s=study?.session;
    if(!s?.cur?.recorded)return false;
    const term=App.membershipRow(s.base[s.pos][0],study.pass.dayKey);
    return study.prefs.feedbackAudio===false||!App.hasAudio(term)||
      s.audio?.feedback===s.id+':'+s.phase+':'+s.pos;
  });
  const before=await sessionSnapshot(p,'study');
  const graded=await progress(p);assert.notEqual(graded,'{}');
  assert.equal(before.pass.dayKey,set);assert.equal(before.session.results.length,1);
  await click(p,'#study-change-set');await visible(p,'#study-set-picker');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'study-set-picker');
  assert.deepEqual(await sessionSnapshot(p,'study'),before);
  const other=await chooseOther(p,'study');
  await click(p,'#study-start');await visible(p,'#study-confirm-dialog[open]');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#study-confirm-dialog').count(),0);
  assert.equal(await p.evaluate(()=>document.activeElement.id),'study-start');
  await click(p,'#study-resume');await visible(p,'.study-feedback');
  const resumed=await sessionSnapshot(p,'study');
  assert.equal(resumed.session.id,before.session.id); assert.equal(resumed.session.results.length,1);
  await click(p,'#study-change-set');await visible(p,'#study-set-picker');
  await click(p,'#study-start');await visible(p,'#study-confirm-dialog[open]');
  await click(p,'#study-confirm');await visible(p,'#study-change-set');
  assert.equal((await sessionSnapshot(p,'study')).pass.dayKey,other);
  assert.equal(await progress(p),graded);
  await click(p,'#study-change-set');await visible(p,'#study-set-picker');
  await p.getByRole('button',{name:'All study modes',exact:true}).click();await waitHash(p,'#learn');
}
async function practice(p){
  await p.getByRole('button',{name:'Review flashcards',exact:true}).click();await visible(p,'#practice-set-picker');
  const set=await chooseOther(p,'practice');
  await click(p,'#practice-start');await visible(p,'#practice-reveal');
  await click(p,'#practice-reveal');await click(p,'#practice-known');
  const before=await sessionSnapshot(p,'session'),graded=await progress(p);
  assert.equal(before.dayKey,set);assert.equal(before.pos,1);
  await assertVisibleInWidth(p,'#practice-change-set');
  await click(p,'#practice-change-set');await visible(p,'#practice-set-picker');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'practice-set-picker');
  assert.deepEqual(await sessionSnapshot(p,'session'),before);
  const other=await chooseOther(p,'practice');
  await click(p,'#practice-start');await visible(p,'.vocabulary-replace[open]');
  await p.getByRole('button',{name:'Keep saved session',exact:true}).click();
  assert.equal(await p.evaluate(()=>document.activeElement.id),'practice-start');
  await p.getByRole('button',{name:'Resume practice',exact:true}).click();await visible(p,'#practice-reveal');
  assert.deepEqual(await sessionSnapshot(p,'session'),before);
  await click(p,'#practice-change-set');await visible(p,'#practice-set-picker');
  await click(p,'#practice-start');await visible(p,'.vocabulary-replace[open]');
  await p.locator('.vocabulary-replace').getByRole('button',{name:'Start new practice',exact:true}).click();
  await visible(p,'#practice-reveal');
  assert.equal((await sessionSnapshot(p,'session')).dayKey,other);
  assert.equal(await progress(p),graded);
  await click(p,'#practice-change-set');await visible(p,'#practice-set-picker');
  await p.getByRole('button',{name:'All study modes',exact:true}).click();await waitHash(p,'#learn');
}
async function quiz(p){
  await p.getByRole('button',{name:'Test yourself',exact:true}).click();await visible(p,'#quiz-set-picker');
  const set=await chooseOther(p,'quiz');
  await click(p,'#quiz-start');await visible(p,'#quiz-option-0');
  await p.locator('#quiz-option-0').click();
  await p.waitForFunction(()=>window.App.store.get('quiz',null)?.pos===1);
  const graded=await progress(p), before=await sessionSnapshot(p,'quiz');
  assert.equal(before.dayKey,set);assert.equal(before.results.length,1);
  await assertVisibleInWidth(p,'#quiz-change-set');
  await click(p,'#quiz-change-set');await visible(p,'#quiz-set-picker');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'quiz-set-picker');
  const saved=await sessionSnapshot(p,'quiz');
  assert.equal(saved.pos,before.pos);assert.deepEqual(saved.results,before.results);
  const other=await chooseOther(p,'quiz');
  await click(p,'#quiz-start');await visible(p,'.vocabulary-replace[open]');
  await p.keyboard.press('Escape');
  await p.locator('.vocabulary-replace').waitFor({state:'detached'});
  await p.getByRole('button',{name:'Resume quiz',exact:true}).click();await visible(p,'#quiz-option-0');
  assert.deepEqual((await sessionSnapshot(p,'quiz')).results,before.results);
  await click(p,'#quiz-change-set');await visible(p,'#quiz-set-picker');
  await click(p,'#quiz-start');await visible(p,'.vocabulary-replace[open]');
  await p.locator('.vocabulary-replace').getByRole('button',{name:'Start new quiz',exact:true}).click();await visible(p,'#quiz-option-0');
  assert.equal((await sessionSnapshot(p,'quiz')).dayKey,other);
  assert.equal(await progress(p),graded);
}
async function backup(p){
  await nav(p,'#settings');await visible(p,'#tx-export');
  const event=p.waitForEvent('download');
  await click(p,'#tx-export');
  const downloaded=await event;
  const data=JSON.parse(fs.readFileSync(await downloaded.path(),'utf8'));
  assert.equal(typeof data.keys.progress,'object');
  assert(data.keys.scope.startsWith('lesson:'));
  assert(data.keys.quizPrefs.scope.startsWith('lesson:'));
  assert(data.keys.study.prefs.scope.startsWith('lesson:'));
  assert.equal(data.keys.session.dayKey,data.keys.scope.slice(7));
  assert.equal(data.keys.quiz.dayKey,data.keys.quizPrefs.scope.slice(7));
}
async function completedStudy(p){
  await nav(p,'#study');await visible(p,'#study-set-picker');
  if(await p.locator('#study-discard').count()){
    await click(p,'#study-discard');await click(p,'#study-confirm');
  }
  const small=await p.evaluate(()=>App.days.filter(d=>d.terms.length>1).sort((a,b)=>a.terms.length-b.terms.length).map(d=>({key:d.key,count:d.terms.length}))[0]);
  assert(small,'Small real lesson needed for roster completion');
  await chooseSet(p,'study','lesson:'+small.key);
  await click(p,'[data-study-format="fa-en"]');await click(p,'[data-study-batch="0"]');
  await click(p,'#study-start');await visible(p,'#study-change-set');
  if(await p.locator('#study-intro-skip-all').count())await click(p,'#study-intro-skip-all');
  for(let i=0;i<small.count;i++){
    await click(p,'#study-skip');await click(p,'#study-next');
  }
  await click(p,'#study-finish-retries');await visible(p,'.study-summary');
  const done=await sessionSnapshot(p,'study');assert.equal(done.pass.offset,done.pass.keys.length);assert.equal(done.session.phase,'done');
  await click(p,'#study-change-set');await visible(p,'#study-set-picker');
  await chooseOther(p,'study');await click(p,'#study-start');
  await visible(p,'#study-change-set');assert.equal(await p.locator('#study-confirm-dialog').count(),0);
}
async function waitWorker(p,shellVersion){
  await p.evaluate(async()=>{
    await Promise.race([navigator.serviceWorker.ready,new Promise((_,rej)=>setTimeout(()=>rej(Error('SW ready timeout')),90000))]);
  });
  const until=Date.now()+100000;
  while(Date.now()<until){
    const ready=await p.evaluate(async v=>{
      const keys=await caches.keys(),cacheName=keys.find(x=>x.endsWith(':shell:'+v));
      if(!cacheName||keys.filter(x=>x.includes(':shell:')).length!==1)return false;
      return Boolean(await caches.match(new URL('.roshan-offline-shell-ready',location.href),{cacheName}));
    },shellVersion);
    if(ready) return;
    await new Promise(resolve=>setTimeout(resolve,300));
  }
  throw Error('Service worker shell never activated: '+shellVersion+'; '+JSON.stringify(await p.evaluate(()=>caches.keys())));
}
async function practiceClearance(browser,url,phone){
  const context=await browser.newContext({...phone,viewport:{width:320,height:548},serviceWorkers:'block'});
  try{
    const {p,errors}=await firstVisit(context,url);
    await nav(p,'#practice');
    await click(p,'[data-direction="listen"]');
    await click(p,'#practice-start');await click(p,'#practice-reveal');
    await visible(p,'#practice-information');
    for(const scale of [100,200,100]){
      await p.evaluate(scale=>{document.documentElement.style.fontSize=scale+'%';},scale);
      await p.evaluate(()=>document.fonts.ready);
      const end=await p.evaluate(async()=>{
        const frame=()=>new Promise(f=>requestAnimationFrame(f));
        await frame();await frame();
        window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'});await frame();
        const card=document.querySelector('main>.flash'),bar=document.querySelector('main>.sticky-controls');
        const button=document.getElementById('practice-information'),b=button.getBoundingClientRect();
        return {clear:card.getBoundingClientRect().bottom<=bar.getBoundingClientRect().top+1,
          hit:button.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))};
      });
      assert.deepEqual(end,{clear:true,hit:true},'Practice toolbar obscures the answer at '+scale+'%');
    }
    assert.equal(await progress(p),'{}');
    assert.deepEqual(errors,[]);
    console.log('Practice answer and Information remain reachable at enlarged text sizes.');
  }finally{await context.close();}
}
async function recordingNotice(browser,url,phone){
  const context=await browser.newContext({...phone,viewport:{width:320,height:548},serviceWorkers:'block'});
  try{
    await context.route('**/media/**',route=>route.fulfill({status:503}));
    const {p,errors}=await firstVisit(context,url);
    for(const mode of ['practice','quiz']){
      await nav(p,'#'+mode);await click(p,'[data-direction="listen"]');
      await click(p,'#'+mode+'-start');
      await p.waitForFunction(()=>App.audio.error&&
        /Check (?:your )?connection/i.test(document.querySelector('body > .toast')?.textContent||''));
      await visible(p,'body > .toast');
      await p.evaluate(()=>document.fonts.ready);
      const target=p.locator(mode==='practice'?'#practice-reveal':'#quiz-option-3');
      await target.scrollIntoViewIfNeeded();
      await p.evaluate(()=>new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f))));
      const center=await target.evaluate(e=>{
        const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
        return {x,y,hit:e.contains(document.elementFromPoint(x,y))};
      });
      assert(center.hit,mode+' warning covers the next action');
      await p.touchscreen.tap(center.x,center.y);
      await visible(p,mode==='practice'?'#practice-known':'#quiz-next');
      await p.evaluate(()=>App.toast('Independent message'));
      assert.equal(await p.locator('body > .toast').innerText(),'Independent message');
      await p.waitForFunction(()=>!document.querySelector('.recording-notice'));
      await click(p,'#brand');await visible(p,'#home-stats');
    }
    assert.deepEqual(errors,[]);
    console.log('A failed recording leaves Practice Reveal and Quiz answers tappable.');
  }finally{await context.close();}
}
async function delayedRecording(browser,url,phone){
  const context=await browser.newContext({...phone,serviceWorkers:'block'});
  try{
    const {p,errors}=await firstVisit(context,url);
    // Hold each actual playback request until a learner could have aimed.
    let hold;
    const pending=()=>new Promise(resolve=>{hold=resolve;});
    let request=pending();
    await p.route('**/media/**',route=>hold(route));
    async function check(selector){
      const target=p.locator(selector);
      await target.waitFor();await p.evaluate(()=>document.fonts.ready);
      await target.scrollIntoViewIfNeeded();
      await p.waitForFunction(()=>!!document.querySelector('#study-audio-status:empty'));
      const before=await target.boundingBox();
      assert(before);
      const x=before.x+before.width/2,y=before.y+before.height/2;
      const hit=()=>target.evaluate((el,[x,y])=>el.contains(document.elementFromPoint(x,y)),[x,y]);
      assert(await hit(),selector+' was obscured before the response');
      const route=await Promise.race([request,new Promise((_,reject)=>{
        setTimeout(()=>reject(new Error('No recording request for '+selector)),7000).unref();
      })]);
      request=pending();
      await route.fulfill({status:503});
      await p.waitForFunction(()=>!!document.querySelector('#study-audio-status').textContent);
      await visible(p,'#study-audio-status');
      const after=await target.boundingBox();
      assert(Math.abs(before.y-after.y)<1,selector+' moved after the late error');
      assert(await hit(),selector+' lost its original touch target');
      await p.waitForFunction(()=>document.querySelector('#study-audio-status')?.textContent.includes('Check your connection'));
      assert.equal(await p.locator('body > .toast').count(),0);
    }
    await nav(p,'#study');await click(p,'[data-study-format="audio-en"]');
    await click(p,'#study-start');await check('#study-intro-continue');
    await click(p,'#study-intro-skip-all');await check('#study-skip');
    await click(p,'#study-option-0');await check('#study-next');
    await click(p,'#study-next');
    await p.waitForFunction(()=>App.store.get('study',null).session.pos===1);
    assert.deepEqual(errors,[]);
    console.log('Late recording errors keep introduction, prompt and feedback controls in place.');
  }finally{await context.close();}
}
async function transferDirections(browser,url){
  const context=await blankContext(browser);
  try{
    const {p,errors}=await firstVisit(context,url);
    await click(p,'[data-nav="settings"]');
    await click(p,'.st-transfer-guide summary');
    await visible(p,'#tx-export');await visible(p,'#tx-import-file');
    const guide=await p.locator('.st-transfer-guide').innerText();
    assert.match(guide,/Open Settings.*Move progress to another device/);
    assert.match(guide,/open Settings and choose Import a backup/);
    assert.doesNotMatch(guide,/open More/i);
    await p.getByRole('button',{name:/Browse additional source recordings/}).click();
    await visible(p,'#source-audio-search');
    assert.equal(await p.locator('[data-nav][aria-current="page"]').getAttribute('data-nav'),'settings');
    await p.getByRole('button',{name:'Back to Settings',exact:true}).click();
    await waitHash(p,'#settings');await visible(p,'#tx-export');
    await click(p,'[data-nav="reading"]');
    for(const level of [null,3]){
      if(level)await click(p,'#reading-level-'+level);
      await click(p,'.reading-storage-note summary');
      assert.match(await p.locator('.reading-storage-note p.meta').first().innerText(),/vocabulary backup in Settings/);
    }
    assert.deepEqual(errors,[]);
    console.log('Settings, Reading and additional recordings point to the real transfer controls');
  }finally{await context.close();}
}
async function retryRecording(browser,url){
  const context=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce'});
  try{
    let unavailable=true,requests=0;
    // Supply a short silent PCM sample. No recordings or network needed.
    const wav=Buffer.alloc(844,128);
    wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
    wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
    wav.writeUInt32LE(8000,24);wav.writeUInt32LE(8000,28);
    wav.writeUInt16LE(1,32);wav.writeUInt16LE(8,34);wav.write('data',36);wav.writeUInt32LE(800,40);
    await context.route('**/media/**',route=>{
      requests++;
      return route.fulfill(unavailable?{status:503}:{status:200,contentType:'audio/wav',body:wav});
    });
    const {p,errors}=await firstVisit(context,url);
    await p.getByRole('button',{name:'Open lesson',exact:true}).first().click();
    const play=p.locator('.term [data-play]').first();
    await play.click();await p.waitForFunction(()=>!!App.audio.error);
    const before=requests,source=await p.evaluate(()=>App.audio.currentSrc);
    assert(before>0&&source);
    unavailable=false;
    await play.click();
    await p.waitForFunction(()=>App.audio.ended&&App.audio.error===null,null,{timeout:5000});
    assert(requests>before,'Retry must request the recording again');
    assert.equal(await p.evaluate(()=>App.audio.currentSrc),source);
    assert.equal(await progress(p),'{}');
    assert.deepEqual(errors,[]);
    console.log('One Play after a temporary failure reloaded the same recording and played to the end.');
  }finally{await context.close();}
}
async function progressLabels(browser,url){
  const context=await blankContext(browser);
  try{
    const {p,errors}=await firstVisit(context,url);
    await nav(p,'#practice');await click(p,'#practice-start');
    await click(p,'#practice-reveal');await click(p,'#practice-known');
    await click(p,'#practice-change-set');await chooseSet(p,'practice','lesson:18:88');
    await click(p,'#practice-start');
    await p.locator('.vocabulary-replace').getByRole('button',{name:'Start new practice',exact:true}).click();
    await click(p,'#practice-reveal');await click(p,'#practice-known');
    const snapshot=await progress(p),daily=await sessionSnapshot(p,'daily');
    assert.equal(Object.keys(daily).length,1);
    assert.equal(Object.values(daily)[0].answers,2);
    await nav(p,'#home');await visible(p,'#home-stats');
    const stat=p.locator('#home-stats .stat').last();
    assert.equal(await stat.locator('b').innerText(),'2');
    assert.equal(await stat.locator('span').innerText(),'lessons practiced');
    assert.equal(await p.locator('.st-count').innerText(),'2 of 30 graded answers');
    assert.match(await p.locator('.st-streak').innerText(),/1-day streak/);
    assert.match(await p.locator('.st-note').innerText(),/once per batch/);
    await nav(p,'#settings');await visible(p,'#st-goal');
    assert.equal(await p.locator('label[for="st-goal"]').innerText(),'Graded answers per day');
    assert.match(await p.locator('#st-goal').evaluate(e=>e.closest('section').textContent),/One graded answer a day keeps your streak/);
    assert.equal(await progress(p),snapshot);
    assert.deepEqual(await sessionSnapshot(p,'daily'),daily);
    assert.deepEqual(errors,[]);
    console.log('Two lessons on one date. Two grades and a one-day streak.');
  }finally{await context.close();}
}
async function practiceCard(browser,url){
  const context=await blankContext(browser);
  try{
    const {p,errors}=await firstVisit(context,url);
    await nav(p,'#practice');await click(p,'[data-direction="listen"]');
    await click(p,'#practice-start');await visible(p,'.flash .ear');
    const card=p.locator('#main > .flash');
    assert.equal(await card.getAttribute('role'),'group','Practice wraps real controls in a button');
    assert.equal(await card.getAttribute('aria-describedby'),'practice-reveal');
    assert.equal(await card.getAttribute('aria-keyshortcuts'),'Space Enter');
    assert.equal(await card.locator('.back').isVisible(),false);
    await click(p,'.flash .ear');
    assert.equal(await card.locator('.back').isVisible(),false,'playing audio revealed the answer');
    await card.focus();await p.keyboard.press('Space');await visible(p,'#practice-known');
    assert.equal(await card.getAttribute('role'),'group');
    assert.equal(await card.getAttribute('aria-label'),null);
    assert.equal(await card.getAttribute('aria-describedby'),'practice-answer');
    assert.equal(await card.getAttribute('aria-keyshortcuts'),null);
    assert(await card.locator('#practice-answer').isVisible());
    assert(await card.evaluate(e=>e===document.activeElement),'Focus fell out of the revealed card.');
    await p.keyboard.press('Tab');
    assert(await card.locator('.ear').evaluate(e=>e===document.activeElement),'Play must stay keyboard accessible.');
    await p.keyboard.press('Enter');
    assert(await card.locator('#practice-answer').isVisible());
    assert.equal(await progress(p),'{}');
    assert.deepEqual(errors,[]);
    console.log('Practice names its question and revealed answer and keeps audio independent.');
  }finally{await context.close();}
}
async function checkContrast(browser,url){
  const context=await blankContext(browser);
  try{
    const {p,errors}=await firstVisit(context,url);
    await nav(p,'#practice');await click(p,'#practice-start');await click(p,'#practice-reveal');
    for(const theme of ['light','dark','roshan']){
      await nav(p,'#settings');await click(p,'#st-color-theme-picker');
      const index=await p.locator('#st-color-theme').evaluate((e,t)=>[...e.options].find(o=>o.value===t).index,theme);
      await click(p,picker+' [data-picker-option="'+index+'"]');
      await p.waitForFunction(t=>document.documentElement.dataset.theme===t,theme);
      const muted=await p.evaluate(()=>{
        const style=getComputedStyle(document.documentElement);
        const v=k=>style.getPropertyValue(k).trim();
        return ['--bg','--surface','--surface-2'].map(k=>RoshanCustomPalette.contrast(v('--muted'),v(k)));
      });
      assert(muted.every(r=>r>=4.5),theme+' secondary text ratios '+muted.join(', '));
      await nav(p,'#practice/resume');
      const got=p.locator('#practice-known');await got.hover();
      const ratio=await got.evaluate(async b=>{
        await Promise.allSettled(b.getAnimations().map(a=>a.finished));
        const style=getComputedStyle(b);
        const hex=rgb=>'#'+rgb.match(/[0-9]+/g).slice(0,3).map(x=>Number(x).toString(16).padStart(2,'0')).join('');
        return RoshanCustomPalette.contrast(hex(style.color),hex(style.backgroundColor));
      });
      assert(ratio>=4.5,theme+' Got it on hover '+ratio);
      assert.equal(await got.locator('kbd').evaluate(e=>getComputedStyle(e).opacity),'1');
    }
    assert.equal(await progress(p),'{}');
    assert.deepEqual(errors,[]);
    console.log('Secondary text and hovered Got it pass in all three themes without grading.');
  }finally{await context.close();}
}
async function discardPractice(browser,url,settings){
  const context=await browser.newContext(settings);
  try {
    const {p,errors}=await firstVisit(context,url);
    await nav(p,'#practice'); await click(p,'#practice-start');
    await click(p,'#practice-reveal'); await click(p,'#practice-known');
    await p.waitForFunction(()=>App.store.get('session',null)?.pos===1);
    const saved=await sessionSnapshot(p,'session'), graded=await progress(p);
    assert.notEqual(graded,'{}');
    await nav(p,'#home');
    const discard=p.getByRole('button',{name:'Discard',exact:true});
    const dialog=p.getByRole('dialog',{name:'End this Practice session?'});
    for(const method of ['escape','cancel','confirm']){
      await discard.click();
      assert.deepEqual(await sessionSnapshot(p,'session'),saved,'opening Discard must keep the queue');
      await dialog.waitFor({state:'visible'});
      const cancel=dialog.getByRole('button',{name:'Keep practicing'});
      assert(await cancel.evaluate(e=>e===document.activeElement));
      if(method==='confirm') await dialog.getByRole('button',{name:'End session'}).click();
      else if(method==='cancel') await cancel.click();
      else await p.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      if(method!=='confirm') await p.waitForFunction(()=>document.activeElement?.id==='practice-discard');
      await p.reload({waitUntil:'domcontentloaded',timeout:90000});
      assert.deepEqual(await sessionSnapshot(p,'session'),method==='confirm'?null:saved);
      assert.equal(await progress(p),graded);
    }
    assert.deepEqual(errors,[]);
    console.log('Practice discard preserves queue on dismissal and grades after explicit confirmation.');
  } finally {await context.close();}
}
async function upgrade(browser,url){
  old=true;
  const ctx=await blankContext(browser),{p,errors}=await firstVisit(ctx,url);
  try{
    await nav(p,'#practice');
    assert.equal(await p.locator('#practice-set-picker').count(),0);
    if(await p.locator('#practice-start').count()) await click(p,'#practice-start');
    else await p.getByRole('button',{name:'Start',exact:true}).click();
    await visible(p,'#practice-reveal');
    await click(p,'#practice-reveal');await click(p,'#practice-known');
    await waitWorker(p,version(baselineAssets));
    const saved=await sessionSnapshot(p,'session'),graded=await progress(p);
    const cacheBytes=recording?await p.evaluate(async recording=>{
      const request=new URL(recording,location.href); const source=await fetch(request);
      if(!source.ok)throw Error('Missing test recording');
      const app=window.RoshanPwa,names=app.names(new URL('./',location.href));
      const bytes=Number(source.headers.get('Content-Length'));
      await (await caches.open(names.audioCache)).put(request,source);
      return {bytes,name:names.audioCache};
    },recording):null;
    old=false;
    await p.evaluate(async()=>{await (await navigator.serviceWorker.getRegistration())?.update();});
    await waitWorker(p,version(candidate));
    await p.reload({waitUntil:'domcontentloaded',timeout:90000});
    await p.waitForFunction(v=>window.RoshanPwa?.shellVersion===v,version(candidate));
    await visible(p,'#practice-change-set');
    await ctx.setOffline(true);
    await p.goto(url.replace('#home','#practice/go'),{waitUntil:'domcontentloaded',timeout:90000});
    await visible(p,'#practice-change-set');
    assert.deepEqual(await sessionSnapshot(p,'session'),saved);assert.equal(await progress(p),graded);
    if(cacheBytes) {
      const cached=await p.evaluate(async path=>{
        const response=await fetch(new URL(path,location.href),{headers:{Range:'bytes=0-15'}});
        return {status:response.status,bytes:(await response.arrayBuffer()).byteLength,cache:await caches.keys()};
      },recording);
      assert.equal(cached.status,206);assert.equal(cached.bytes,16);assert(cached.cache.includes(cacheBytes.name));
    }
    assert.deepEqual(errors,[]);
    console.log('Online shell update and offline reopen keep exact active Practice position, graded data and '+(cacheBytes?'cached audio byte ranges':'shell offline (no audio fixture available)'));
  }finally{old=false;await ctx.close();}
}
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port+rootPath+'Roshan.html';
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,args:['--no-sandbox']});
  try{
    const desktop={viewport:{width:1200,height:900},reducedMotion:'reduce'};
    const phones={
      'Android portrait':{...devices['Pixel 7'],viewport:{width:390,height:732},reducedMotion:'reduce'},
      'short phone':{...devices['Pixel 7'],viewport:{width:360,height:620},reducedMotion:'reduce'},
      'tablet':{...devices['Pixel 7'],viewport:{width:820,height:920},reducedMotion:'reduce'},
    };
    for (const [name,settings] of Object.entries({desktop,...phones})) {
      if(process.env.STUDY_PROFILE && !name.includes(process.env.STUDY_PROFILE)) continue;
      const context=await browser.newContext(settings);
      try{
        const suffix=name==='tablet'?'?curriculum=chimishe':'';
        const {p,errors}=await firstVisit(context,base+suffix+'#home');
        await tutorial(p);await study(p);await practice(p);await quiz(p);await backup(p);
        for (const mode of ['study','practice','quiz']) await wholeGroups(p,mode,name==='tablet');
        if(name==='desktop') await completedStudy(p);
        assert.deepEqual(errors,[]);
        console.log(name+suffix+': tutorial, three switch/resume/replace flows and progress backup'+(name==='desktop'?', completed Study starts without confirmation':''));
      }finally{await context.close();}
    }
    if(!process.env.STUDY_PROFILE||process.env.STUDY_PROFILE==='clearance')await practiceClearance(browser,base+'#home',phones['short phone']);
    if(!process.env.STUDY_PROFILE||process.env.STUDY_PROFILE==='notice')await recordingNotice(browser,base+'#home',phones['short phone']);
    if(!process.env.STUDY_PROFILE||process.env.STUDY_PROFILE==='late')await delayedRecording(browser,base+'#home',phones['short phone']);
    if(!process.env.STUDY_PROFILE||process.env.STUDY_PROFILE==='transfer')await transferDirections(browser,base+'?curriculum=chimishe#home');
    if(!process.env.STUDY_PROFILE||process.env.STUDY_PROFILE==='replay')await retryRecording(browser,base+'#home');
    if(!process.env.STUDY_PROFILE||process.env.STUDY_PROFILE==='counts')await progressLabels(browser,base+'#home');
    if(!process.env.STUDY_PROFILE||process.env.STUDY_PROFILE==='card')await practiceCard(browser,base+'#home');
    if(!process.env.STUDY_PROFILE||process.env.STUDY_PROFILE==='contrast')await checkContrast(browser,base+'#home');
    if(!process.env.STUDY_PROFILE||process.env.STUDY_PROFILE==='discard'){
      await discardPractice(browser,base+'#home',phones['short phone']);
      await discardPractice(browser,base+'?curriculum=chimishe#home',desktop);
    }
    if(baseline&&(!process.env.STUDY_PROFILE||process.env.STUDY_PROFILE==='upgrade')) await upgrade(browser,base+'#home');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
