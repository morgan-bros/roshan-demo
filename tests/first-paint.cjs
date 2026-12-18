'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium,devices}=require('playwright');
const root=path.resolve(process.argv[2]||path.join(__dirname,'..'));
const palette=require(path.join(root,'assets/custom-palette.js'));
const prefix='/roshan-demo/',prefs='roshan-preview-20261028:appearance:styleColors:v1',legacy='roshan-preview-20261028:appearance:customThemeColor';
const types={html:'text/html',js:'application/javascript',css:'text/css',json:'application/json',webmanifest:'application/manifest+json',woff2:'font/woff2',png:'image/png'};
const html=fs.readFileSync(path.join(root,'Roshan.html'));
const cut=html.indexOf(Buffer.from('<script id="study-gloss-review"'));
assert.ok(cut>0);
const pending=new Map();
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const file=path.resolve(root,decodeURIComponent(url.pathname).slice(prefix.length)||'index.html');
  if(!url.pathname.startsWith(prefix)||!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':types[path.extname(file).slice(1)]||'application/octet-stream','Cache-Control':'no-store'});
  if(url.searchParams.has('first-paint-test')&&file.endsWith('/Roshan.html')){
    res.write(html.subarray(0,cut));
    pending.set(url.searchParams.get('first-paint-test'),()=>res.end(html.subarray(cut)));
  }else fs.createReadStream(file).pipe(res);
});
const sample=page=>page.evaluate(()=>{
  const root=document.documentElement,style=getComputedStyle(root);
  return {theme:root.dataset.theme||null,custom:root.dataset.colorsCustomized==='true',
    background:style.getPropertyValue('--bg').trim(),accent:style.getPropertyValue('--accent').trim()};
});
const frame=page=>page.evaluate(()=>{
  const shown=selector=>{
    const node=document.querySelector(selector);
    if(!node)return false;
    const style=getComputedStyle(node);
    return node.getClientRects().length>0&&style.visibility==='visible'&&style.opacity!=='0';
  };
  return {startup:shown('#roshan-startup'),header:shown('.top'),content:shown('#main'),menu:shown('.layout-menu'),search:shown('.search-wrap'),brand:document.querySelector('#brand-title')?.textContent,layout:document.documentElement.dataset.layout||null};
});
const cases=[
  {label:'phone',theme:'roshan',os:'dark',main:'#4420d0',accent:'#4dcff0'},
  {label:'phone',theme:'light',os:'dark',main:'#f3aa46',accent:'#351846',chi:true,legacyMode:true},
  {label:'desktop',theme:'dark',os:'light',main:'#e04527',accent:'#74e715'},
  {label:'desktop',theme:'light',os:'dark',removed:true},
  {label:'phone',theme:'light',os:'dark',broken:true,legacyMode:true},
  {label:'desktop',theme:'roshan',os:'light',legacyColor:'#73497e'},
  {label:'phone',theme:'roshan',os:'dark',fresh:true,layout:'desktop'},
  {label:'desktop',theme:'dark',os:'light',layout:'mobile',hash:'#quiz/reading'},
  {label:'phone',theme:'light',os:'dark',wide:true,hash:'#practice'}
];
async function test(browser,url,c,index){
  const profile=c.label==='phone'?{...devices['Pixel 7'],viewport:c.wide?{width:950,height:480}:{width:360,height:620}}:{viewport:{width:1280,height:820}};
  const context=await browser.newContext({...profile,colorScheme:c.os,reducedMotion:'reduce',serviceWorkers:'block'});
  let releaseArt,releaseLayout,layoutHit;
  const artGate=new Promise(resolve=>{releaseArt=resolve;});
  const layoutGate=new Promise(resolve=>{releaseLayout=resolve;});
  const layoutRequested=new Promise(resolve=>{layoutHit=resolve;});
  let committed;
  try{
    const theme=c.removed?'roshan':c.theme;
    const custom=Boolean(c.main||c.legacyColor);
    await context.addInitScript(({c,prefs,legacy})=>{
      if(location.pathname.endsWith('/seed')){
        const course=c.chi?'chimishe-dli-v1':'slte-2026', base='pcc:'+course+':', other='pcc:'+(c.chi?'slte-2026':'chimishe-dli-v1')+':';
        localStorage.setItem(other+'state-v2',JSON.stringify({version:1,values:{theme:c.theme==='dark'?'light':'dark'},removed:[]}));
        if(!c.fresh){
          if(c.legacyMode||c.removed)localStorage.setItem(base+'theme',JSON.stringify(c.theme));
          if(!c.legacyMode)localStorage.setItem(base+'state-v2',JSON.stringify({version:1,values:{theme:c.legacyColor?'custom':c.theme},removed:c.removed?['theme']:[]}));
        }
        if(c.layout)localStorage.setItem('roshan.layout.v1',c.layout);
        if(c.legacyColor)localStorage.setItem(legacy,c.legacyColor);
        else if(c.main)localStorage.setItem(prefs,JSON.stringify({version:1,themes:{[c.theme]:{main:c.main,accent:c.accent}}}));
        else if(c.broken)localStorage.setItem(prefs,'invalid');
      }
    },{c,prefs,legacy});
    await context.route('**/seed',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>seed</title>'}));
    await context.route('**/assets/roshan.js',async r=>{await artGate;await r.continue();});
    await context.route('**/assets/layout.js',async r=>{layoutHit();await layoutGate;await r.continue();});
    const page=await context.newPage(), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url+'seed');
    const target=url+'Roshan.html?first-paint-test='+index+(c.chi?'&curriculum=chimishe':'')+(c.hash||'#home');
    committed=page.goto(target,{waitUntil:'commit',timeout:90000});
    await committed;
    await page.locator('header.top').waitFor({state:'attached'});
    await page.waitForFunction(()=>performance.getEntriesByName('first-contentful-paint').length>0);
    const first=await sample(page), early=await frame(page);
    const art=await page.evaluate(()=>{
      const startup=document.querySelector('#roshan-startup');
      if(!startup)return null;
      const {width,height}=startup.getBoundingClientRect();
      const marks=[...startup.querySelectorAll('svg,.startup-rule,#roshan-startup-status')];
      return {art:marks.length,inside:marks.every(el=>{const b=el.getBoundingClientRect();return b.width>0&&b.height>0&&b.top>=0&&b.left>=0&&b.right<=width+1&&b.bottom<=height+1;}),
        inline:!startup.querySelector('img,video,iframe,[src],use,image,link'),motion:startup.getAnimations({subtree:true}).length};
    });
    assert.deepEqual(art,{art:4,inside:true,inline:true,motion:0},'startup art must fit and work without downloads or motion');
    const scene=prefix=>new Promise(resolve=>{
      const svg=document.querySelector(prefix);
      const geom=[...svg.children].filter(el=>el.localName!=='defs').map(el=>el.outerHTML.replaceAll('#startup-','#'));
      const names=[...new Set([...svg.outerHTML.matchAll(/url\(#([^\)]+)\)/g)].map(m=>m[1]))].sort();
      const refs=Object.fromEntries(names.map(name=>{
        const node=document.getElementById(name);
        return [name.replace(/^startup-/,''),node&&{type:node.localName,stops:[...node.querySelectorAll('stop')].map(stop=>getComputedStyle(stop).stopColor)}];
      }));
      resolve({size:svg.getAttribute('viewBox'),geom,refs});
    });
    const opening=await page.evaluate(scene,'#roshan-startup .startup-window');
    assert.equal(Object.keys(opening.refs).length,8,'opening illustration lost an SVG definition');
    assert.ok(Object.values(opening.refs).every(Boolean),'opening art is not self-contained');
    assert.equal(await page.evaluate(()=>typeof window.App),'undefined','core loaded before first sample');
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),prefs),c.legacyColor?null:(c.main?JSON.stringify({version:1,themes:{[c.theme]:{main:c.main,accent:c.accent}}}):c.broken?'invalid':null),'early rendering wrote appearance settings');
    pending.get(String(index))();pending.delete(String(index));
    await page.waitForFunction(()=>Boolean(window.App),{},{timeout:90000});
    const core=await sample(page);
    releaseArt();
    await layoutRequested;
    await page.waitForFunction(()=>document.querySelector('#brand-title')?.textContent==='Roshan',undefined,{timeout:90000});
    const intermediate=await frame(page);
    releaseLayout();
    await page.waitForLoadState('domcontentloaded',{timeout:90000});
    await page.locator('#appearance-dialog').waitFor({state:'attached'});
    const final=await sample(page), settled=await frame(page);
    if(!c.hash){
      const home=await page.evaluate(scene,'.roshan-welcome .roshan-art');
      assert.deepEqual(opening,home,'the opening illustration differs from Home geometry or themed gradient colors');
    }
    console.log(c.label,c.os,theme,c.legacyColor?'legacy':custom?'custom':'default',JSON.stringify({first,core,final}));
    if(custom){
      const expected=palette.derive(theme,c.main||c.legacyColor,c.accent).variables;
      assert.deepEqual(final,{theme,custom:true,background:expected['--bg'],accent:expected['--accent']});
    }else assert.equal(final.theme,theme);
    console.log('Visible startup stages',JSON.stringify({early,intermediate,settled}));
    for(const f of [early,intermediate]){
      assert.equal(f.startup,true,'stable startup surface is missing');
      assert.equal(f.header||f.content||f.menu||f.search,false,'unfinished interface was visible');
    }
    const wantedLayout=c.layout|| (c.label==='phone'?'mobile':'desktop');
    assert.equal(settled.startup,false,'startup surface was left open');
    assert.equal(settled.layout,wantedLayout);
    assert.equal(settled.menu,wantedLayout==='mobile');
    assert.equal(settled.search,wantedLayout==='desktop');
    assert.equal(settled.header&&settled.content,true);
    if(c.hash)assert.equal(new URL(page.url()).hash,c.hash,'deep link was lost');
    if(c.hash==='#quiz/reading')assert.equal(await page.locator('#reading-seconds-picker').isVisible(),true,'initial reading route was not ready');
    assert.deepEqual(first,final,'first painted palette differs from settled palette');
    assert.deepEqual(core,final,'core initialization changed the palette');
    assert.deepEqual(errors,[]);
  }finally{
    pending.get(String(index))?.();pending.delete(String(index));releaseArt();releaseLayout();await context.close();
  }
}
async function offlineReload(browser,url){
  const context=await browser.newContext({...devices['Pixel 7'],viewport:{width:360,height:620},colorScheme:'dark',reducedMotion:'reduce'});
  const main='#4420d0',accent='#4dcff0',urlHome=url+'Roshan.html#home';
  try{
    await context.addInitScript(()=>{
      new PerformanceObserver(entries=>{
        if(!entries.getEntries().some(entry=>entry.name==='first-contentful-paint'))return;
        window.firstRenderedPalette=getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
      }).observe({type:'paint',buffered:true});
    });
    const page=await context.newPage();
    await page.goto(urlHome,{waitUntil:'domcontentloaded',timeout:90000});
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:90000});
    await page.evaluate(({prefs,main,accent})=>{
      App.store.set('theme','roshan');
      localStorage.setItem(prefs,JSON.stringify({version:1,themes:{roshan:{main,accent}}}));
    },{prefs,main,accent});
    await context.setOffline(true);
    await page.reload({waitUntil:'domcontentloaded',timeout:90000});
    await page.waitForFunction(()=>Boolean(window.firstRenderedPalette));
    const bg=palette.derive('roshan',main,accent).variables['--bg'];
    assert.equal((await sample(page)).background,bg);
    assert.equal(await page.evaluate(()=>window.firstRenderedPalette),bg);
    assert.equal((await frame(page)).startup,false);
    assert.equal((await frame(page)).menu,true);
    const icons=await page.evaluate(async()=>{
      const manifestURL=new URL(document.querySelector('link[rel="manifest"]').href);
      const manifest=await (await fetch(manifestURL)).json();
      if(manifest.id!=='./Roshan.html'||manifest.start_url!=='./Roshan.html#home')throw Error('App identity or launch URL changed');
      const assets=manifest.icons.concat({src:document.querySelector('link[rel="apple-touch-icon"]').href,purpose:'apple'});
      return Promise.all(assets.map(async icon=>{
        const r=await fetch(new URL(icon.src,manifestURL));
        if(!r.ok)throw Error('Missing cached icon: '+icon.src);
        const img=await createImageBitmap(await r.blob());
        const c=document.createElement('canvas');c.width=c.height=img.width;
        const pen=c.getContext('2d');pen.drawImage(img,0,0);
        const cornerAlpha=pen.getImageData(0,0,1,1).data[3];
        return [img.width,img.height,icon.purpose,cornerAlpha];
      }));
    });
    assert.deepEqual(icons,[[192,192,'any',0],[512,512,'any',0],[512,512,'maskable',255],[180,180,'apple',255]],'icons did not survive offline or mask padding changed');
    const cdp=await context.newCDPSession(page);
    const result=await cdp.send('Page.getInstallabilityErrors');
    // A fresh Playwright context can be incognito on some Chromium builds.\n    // Keep it isolated, and fail on every app defect, not the profile restriction.\n    const appErrors=result.installabilityErrors.filter(error=>error.errorId!=='in-incognito');\n    assert.deepEqual(appErrors,[],'Chromium found an app installation blocker');
    console.log('Phone: custom Roshan palette survives offline reload with its service worker.');
  }finally{await context.close();}
}
async function failedLoad(browser,url){
  const context=await browser.newContext({serviceWorkers:'block'});
  try{
    await context.route('**/assets/layout.js',r=>r.abort());
    const page=await context.newPage();
    await page.goto(url+'Roshan.html#home',{waitUntil:'domcontentloaded',timeout:90000});
    assert.equal((await frame(page)).startup,true);
    assert.equal((await frame(page)).header,false);
    const retry=page.locator('#roshan-startup-retry');
    assert.equal(await retry.isVisible(),true);
    await context.unroute('**/assets/layout.js');
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:90000}),retry.click()]);
    assert.equal((await frame(page)).header,true);
    assert.equal((await frame(page)).startup,false);
    console.log('Missing layout script: one retry surface, then recovered without clearing data.');
  }finally{await context.close();}
}
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+server.address().port+prefix;
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,args:['--no-sandbox']});
  try{for(const [i,c] of cases.entries())await test(browser,url,c,i);await offlineReload(browser,url);await failedLoad(browser,url);}
  finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
