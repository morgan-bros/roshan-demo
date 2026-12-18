'use strict';
// node tests/reading-options.cjs . [--browser]
// The default uses just Node. --browser also checks the live model and an exercise in Chromium.
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path');
const {pathToFileURL}=require('node:url');
const root=path.resolve(process.argv.slice(2).find(s=>!s.startsWith('--'))||path.join(__dirname,'..'));
function loadBank(){
  const html=fs.readFileSync(path.join(root,'Roshan.html'));
  const tag='<script id="reading-challenge-data" type="application/json">';
  const start=html.indexOf(tag),end=html.indexOf('</script>',start);
  assert(start>=0&&end>start,'Missing Reading bank');
  const bank=JSON.parse(html.toString('utf8',start+tag.length,end));
  const js=fs.readFileSync(path.join(root,'assets/roshan.js'),'utf8');
  const match=js.match(/const readingOptionRevisions = (\[[\s\S]*?\n  \]);/);
  assert(match||!js.includes('readingOptionRevisions'),'Unreadable Reading revisions');
  const revisions=match?JSON.parse(match[1]):[];
  if(revisions.length) assert.equal(bank.contentId,'reading-speed-practice-1-v1','Check Reading revision scope');
  const used=new Set(), byId=new Map(bank.passages.map(p=>[p.id,p]));
  assert.equal(byId.size,bank.passages.length,'Duplicate passage ID');
  for(const [id,number,changes] of revisions){
    const p=byId.get(id),q=p?.questions.find(v=>v.number===number);
    assert(q&&p.provenance&&changes.length,'Unexpected practice source for question '+number);
    for(const [index,before,after] of changes){
      const slot=number+'/'+index;
      assert(!used.has(slot)&&q.options[index]===before&&before!==after,'Stale or duplicate correction '+slot);
      used.add(slot);
      q.options[index]=after;
    }
  }
  // Keep the source record intact. Only the practice edition narrows the prompt.
  const handoff=byId.get(46)?.questions.find(q=>q.number===136);
  assert.equal(handoff?.prompt,'What was missing from the original note about the call?');
  assert.equal(handoff.answer,1);
  handoff.prompt='What information did the next shift need in order to act?';
  return {bank,revisions};
}
// Each length tie shares credit across the ranks it occupies. For a tie of size k,
// a uniformly chosen key contributes 1/k with probability k/4 to each such rank.
// These are editorial warning thresholds, not a psychometric significance test.
function analyze(items,measure){
  const ranks=[0,0,0,0],variance=[0,0,0,0];
  let sole=0,ties=0,gaps=0,gapHits=0,shortGaps=0,shortHits=0;
  for(const q of items){
    const widths=q.options.map(measure),order=[...widths].sort((a,b)=>b-a);
    for(let i=0;i<4;i++){
      const k=order.filter(x=>x===order[i]).length;
      if(widths[q.answer]===order[i]) ranks[i]+=1/k;
      variance[i]+=1/(4*k)-1/16;
    }
    if(order[0]===order[1]) ties++;
    else if(order[0]===widths[q.answer]) sole++;
    const wide=measure===chars?10:3;
    if(order[3]+wide<=order[2]){
      shortGaps++;
      if(order[3]===widths[q.answer]) shortHits++;
    }
    if(order[0]-order[1]>=wide){
      gaps++;
      if(order[0]===widths[q.answer]) gapHits++;
    }
  }
  const issues=[];
  const skew=(value,n,v,label)=>{
    const delta=Math.abs(value-n/4);
    if(n>=24&&delta>n*.10&&delta>3.2*Math.sqrt(v)) issues.push(label+' '+value.toFixed(1)+'/'+n);
  };
  ranks.forEach((v,i)=>skew(v,items.length,variance[i],'rank '+(i+1)));
  skew(gapHits,gaps,3*gaps/16,'wide lead');
  skew(shortHits,shortGaps,3*shortGaps/16,'short outlier');
  return {ranks,sole,ties,gaps,gapHits,shortGaps,shortHits,issues};
}
const chars=s=>[...s].length, words=s=>s.trim().split(/\s+/u).length;
function check(bank){
  const groups=new Map([['All',[]]]),numbers=new Set(),issues=[];
  for(const p of bank.passages){
    if(!groups.has(p.level)) groups.set(p.level,[]);
    for(const q of p.questions){
      assert(!numbers.has(q.number),'Duplicate question '+q.number);
      numbers.add(q.number);
      assert(Number.isInteger(q.answer)&&q.answer>=0&&q.answer<4,'Invalid key '+q.number);
      assert(q.options.length===4&&q.options.every(t=>t&&t===t.trim()),'Invalid options '+q.number);
      assert.equal(new Set(q.options.map(t=>t.toLowerCase())).size,4,'Repeated option '+q.number);
      groups.get('All').push(q);
      groups.get(p.level).push(q);
    }
  }
  assert(numbers.size>0,'No questions');
  console.log('Rank 1 is longest. Ties split credit. Wide lead = 10+ characters or 3+ words.');
  for(const [level,items] of groups) for(const measure of [chars,words]){
    const s=analyze(items,measure),tag=level+' '+measure.name;
    console.log(tag,items.length,'ranks',s.ranks.map(v=>v.toFixed(1)).join('/'),
      'unique longest correct',s.sole,'longest ties',s.ties,'wide lead correct',s.gapHits+'/'+s.gaps,
      'short outlier correct',s.shortHits+'/'+s.shortGaps);
    for(const issue of s.issues) issues.push(tag+' '+issue);
  }
  return issues;
}
function controls(){
  const fixture=f=>Array.from({length:60},(_,i)=>({options:['one two three four','one two three','one two','one'],answer:f(i)}));
  for(const fn of [chars,words]){
    for(let i=0;i<4;i++) assert(analyze(fixture(()=>i),fn).issues.length);
    assert(analyze(fixture(i=>1+i%3),fn).issues.some(t=>t.startsWith('rank 1 ')));
    assert.equal(analyze(fixture(i=>i%4),fn).issues.length,0);
    const tied=fixture(()=>0).map(q=>({...q,options:['ax','by','cz','du']}));
    const allTied=analyze(tied,fn);
    assert.deepEqual(allTied.ranks,[15,15,15,15]);
    assert.deepEqual(allTied.issues,[]);
    const wide=fixture(()=>0).map(q=>({...q,options:['one two three four five six','one two','one two','one']}));
    assert(analyze(wide,fn).issues.some(t=>t.startsWith('wide lead ')));
    const short=fixture(()=>3).map(q=>({...q,options:['one two three four five six','one two three four','one two three four','one']}));
    assert(analyze(short,fn).issues.some(t=>t.startsWith('short outlier ')));
  }
}
async function browserCheck(bank,revisions){
  const {chromium}=require('playwright');
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined});
  try{
    const page=await browser.newPage({serviceWorkers:'block'});
    await page.goto(pathToFileURL(path.join(root,'Roshan.html')).href+'#home',{waitUntil:'domcontentloaded'});
    const got=await page.evaluate(()=>App.speedReading.content);
    assert.equal(JSON.stringify(got)===JSON.stringify(bank),true,'Runtime bank differs from reviewed source');
    const [id]=revisions[0]||[bank.passages[0].id],p=bank.passages.find(v=>v.id===id);
    await page.evaluate(()=>{location.hash='#quiz/reading';});
    await page.locator('#reading-level-'+p.level.replace('+','plus')).click();
    await page.locator('#reading-select-'+id).check();
    if(id!==46){
      await page.locator('#reading-level-3').click();
      await page.locator('#reading-select-46').check();
    }
    await page.locator('#reading-start').click();
    await page.locator('#reading-ready').click();
    await page.locator('#reading-submit').waitFor();
    const labels=await page.locator('.reading-question-group .reading-option span').allTextContents();
    assert.deepEqual(labels,p.questions.flatMap(q=>q.options.map((text,i)=>String.fromCharCode(65+i)+'. '+text)));
    const submit=async passage=>{
      for(const q of passage.questions) await page.locator('#reading-q-'+q.number+'-'+q.answer).check();
      await page.locator('#reading-submit').click();
    };
    if(id!==46){
      await submit(p);
      await page.locator('#reading-ready').click();
    }
    const shift=bank.passages.find(p=>p.id===46);
    const question=shift.questions.find(q=>q.number===136);
    const group=page.locator('fieldset').filter({has:page.locator('#reading-q-136-1')});
    assert.equal(await group.locator('legend').textContent(),'1. '+question.prompt);
    assert.deepEqual(await group.locator('.reading-option span').allTextContents(),
      question.options.map((text,i)=>String.fromCharCode(65+i)+'. '+text));
    await submit(shift);
    const review=page.locator('.reading-answer').filter({hasText:question.prompt});
    assert.equal(await review.locator('h3').textContent(),'1. '+question.prompt);
    assert.match(await review.getAttribute('class'),/reading-correct/);
    assert((await review.innerText()).includes('Your answer: B. '+question.options[1]));
    console.log('Runtime bank, displayed choices, and question 136 before and after scoring agree.');
  }finally{await browser.close();}
}
(async()=>{
  controls();
  const {bank,revisions}=loadBank();
  const issues=check(bank);
  if(process.argv.includes('--browser')) await browserCheck(bank,revisions);
  if(issues.length) throw Error('Review Reading choices for length clues. Check each item against its source. '+issues.join(', '));
})().catch(err=>{console.error(err);process.exitCode=1;});
