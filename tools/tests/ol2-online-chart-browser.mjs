// Actual App/AuthProvider/AuthGate, isolated fictional Auth and RPC.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {transform} from 'esbuild';
import {chromium} from 'playwright';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import {historicalReaderSource} from './ol2-historical-reader-presentation.mjs';

const releasedSource=historicalReaderSource(await readFile('index.html','utf8'));
const releaseGate='const KG_OL2_ONLINE_CHART_ENABLED = true;';
const releaseGates=[releaseGate,
  'const KG_OL2_ONLINE_MEDIA_ENABLED = true;',
  'const KG_OL2_ONLINE_PATH_ENABLED = true;',
  'const KG_OL2_ONLINE_AUDIO_PREFS_ENABLED = true;',
  'const KG_OL2_ONLINE_FLAGS_ENABLED = true;',
  'const KG_OL2_ONLINE_QUIZ_ENABLED = true;'];
for(const anchor of releaseGates)assert.equal(releasedSource.split(anchor).length,2);
// Keep this reader-only fixture independent of optional feature releases. The
// shared media fixture separately verifies the exact released combination.
const source=releaseGates.reduce((text,anchor)=>text.replace(anchor,anchor.replace('true','false')),releasedSource);
const script=source.match(/<script type="text\/babel">([\s\S]*?)<\/script>/)?.[1];
const gate='const KG_OL2_ONLINE_CHART_ENABLED = false;';
const client='const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);';
for(const anchor of [gate,client])assert.equal(script.split(anchor).length,2);
const config=source.match(/<script>\s*(tailwind\.config\s*=[\s\S]*?)<\/script>/)?.[1];
const tailwind={};runInNewContext(config,{tailwind});
const styles=(await postcss([tailwindcss({...tailwind.config,content:[{raw:source,extension:'html'}]})])
  .process('@tailwind base; @tailwind components; @tailwind utilities;',{from:undefined})).css+
  [...source.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/g)].map(x=>x[1]).join('\n');
const older=await readFile('tools/tests/u4b2b3d-quiz-ui-browser.mjs','utf8');
const start=older.indexOf('function installFakeClient(){')>=0?older.indexOf('function installFakeClient(){'):older.indexOf('function installFakeClient() {');
const end=older.indexOf('\n\nconst harness =',start);
assert.ok(start>=0&&end>start,'Existing isolated legacy fixture boundary');

function extend(){
  const a='11000000-0000-4000-8000-000000000001',b='11000000-0000-4000-8000-000000000002';
  const base=window.__fakeClient,auth=window.__kgAuth;
  const clone=x=>JSON.parse(JSON.stringify(x));
  const accounts={
    [a]:{mode:'restricted',revision:17,languages:['ja'],topics:[['ja','food'],['ja','animals']],features:['chart','quiz.words']},
    [b]:{mode:'restricted',revision:23,languages:['my'],topics:[['my','food']],features:['chart']}
  };
  if(window.__ol2Initial?.legacy)accounts[a].mode='legacy';
  if(window.__ol2Initial?.colours){accounts[a].topics=[['ja','colours'],['ja','food']];accounts[a].features=['chart'];}
  if(window.__ol2Initial?.both){accounts[a].languages=['ja','my'];accounts[a].topics.push(['my','food']);}
  if(window.__ol2Initial?.noChart)accounts[a].features=['quiz.words'];
  if(window.__ol2Initial?.empty){accounts[a].languages=[];accounts[a].topics=[];}
  if(window.__ol2Initial?.offlineAdapter)window.KGOffline={};
  let online=true,hidden=false,fault=null,serial=0,promptCalls=0;
  const holds=[],waiting=new Map(),calls=[],raw=[],userCalls=[];
  Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>online});
  Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
  function boundary(kind,data){
    const id=++serial,idx=holds.indexOf(kind);
    if(idx<0)return Promise.resolve(data);
    holds.splice(idx,1);
    return new Promise(resolve=>waiting.set(id,{kind,release:()=>{waiting.delete(id);resolve(data);}}));
  }
  const owner=()=>window.__kgF1.snapshot().owner;
  const response=data=>({data,error:null});
  const denied=()=>({data:null,error:{code:'42501',message:'fictional denial'}});
  const summarize=(lang,id)=>({language_code:lang,topic_id:id,
    title_native:(lang==='ja'?'Japanese':'Burmese')+' '+id,title_devanagari:null,pinyin:null});
  const envelope=(id,p)=>({contract:1,mode:'restricted',server_enforced:true,owner_id:id,permission_revision:p.revision});
  window.__fakeClient={
    ...base,
    auth:{...base.auth,getUser:()=>{
      const id=owner();userCalls.push(id);
      return boundary('user',{data:{user:id?{id}:null},error:null});
    }},
    from(table){raw.push(table);return base.from(table);},
    async rpc(name,args={}){
      if(name==='kg_chart_is_allowed')return base.rpc(name,args);
      const id=owner(),p=accounts[id];
      calls.push({name,args:clone(args),owner:id});
      if(!['kg_chart_u3_my_access_snapshot','kg_chart_ol2_my_chart_catalog','kg_chart_ol2_my_chart_topic'].includes(name))
        return base.rpc(name,args);
      const kind=name.includes('snapshot')?'snapshot':name.endsWith('catalog')?'catalog':'topic';
      const f=fault?.kind===kind?fault.type:null;if(f)fault=null;
      let data;
      if(!p||p.mode==='disabled'||f==='deny')return boundary(kind,denied());
      if(f==='throw')throw Error('fictional transport failure');
      if(kind==='snapshot'){
        data=p.mode==='legacy'?{contract:1,mode:'legacy',revision:0,server_enforced:false,languages:null,topics:null,features:null}:
          {contract:1,mode:'restricted',revision:p.revision,server_enforced:true,languages:clone(p.languages),
            topics:p.topics.map(([language_code,topic_id])=>({language_code,topic_id})),features:clone(p.features)};
        if(f==='unenforced')data.server_enforced=false;
        if(f==='bad-legacy'){data.mode='legacy';data.server_enforced=true;}
      }else if(kind==='catalog'){
        if(p.mode!=='restricted'||!p.features.includes('chart'))return boundary(kind,denied());
        data={...envelope(id,p),languages:p.languages.map(code=>({code,name_english:code==='ja'?'Japanese':'Burmese',
          name_native:null,flag_emoji:null})),topics:p.topics.map(([l,t])=>summarize(l,t))};
        if(f==='extra-language')data.languages.push({code:'th',name_english:'Denied language',name_native:null,flag_emoji:null});
        if(f==='extra-topic')data.topics.push(summarize(p.languages[0],'private'));
      }else{
        const lang=args.p_language,topic=args.p_topic;
        if(p.mode!=='restricted'||args.p_expected_revision!==p.revision||
           !p.topics.some(x=>x[0]===lang&&x[1]===topic))return boundary(kind,denied());
        data={...envelope(id,p),language_code:lang,topic:{...summarize(lang,topic),
          question_english:null,question_native:null,question_devanagari:null,question_pinyin:null},
          words:[{id:'22000000-0000-4000-8000-000000000001',topic_id:topic,language_code:lang,
            english_text:'Meaning '+lang+' '+topic,native_text:'Word '+lang+' '+topic,devanagari:'शब्द',pinyin:null}]};
        if(topic==='colours')data.words[0].english_text='Red';
        if(f==='wrong-language')data.words[0].language_code=lang==='ja'?'my':'ja';
        if(f==='raw-media')data.words[0].audio_url='https://example.invalid/forbidden';
        if(f==='empty')data.words=[];
      }
      if(f==='wrong-owner')data.owner_id=id===a?b:a;
      if(f==='wrong-revision')data.permission_revision=p.revision+1;
      return boundary(kind,response(data));
    }
  };
  const installEvent=new Event('beforeinstallprompt',{cancelable:true});
  installEvent.prompt=async()=>{promptCalls++;};installEvent.userChoice=Promise.resolve({outcome:'dismissed'});
  window.__ol2={a,b,calls:()=>clone(calls),raw:()=>raw.slice(),userCalls:()=>userCalls.slice(),
    fault:(kind,type)=>{fault={kind,type};},hold:kind=>holds.push(kind),
    waiting:()=>[...waiting].map(([id,x])=>({id,kind:x.kind})),release:id=>waiting.get(id)?.release(),
    change:(id,patch)=>Object.assign(accounts[id],clone(patch)),
    actor:id=>auth.emit(id),silent:id=>auth.silent(id),
    online:value=>{online=value;window.dispatchEvent(new Event(value?'online':'offline'));},
    hidden:value=>{hidden=value;document.dispatchEvent(new Event('visibilitychange'));},
    install:()=>window.dispatchEvent(installEvent),promptCalls:()=>promptCalls};
}
const normal=script.replace(client,'const supabase = window.__fakeClient;');
const compiledOff=(await transform(normal,{loader:'jsx',target:'es2022',format:'iife'})).code;
const compiledOn=(await transform(normal.replace(gate,gate.replace('false','true')),{loader:'jsx',target:'es2022',format:'iife'})).code;
const assets=new Map([
  ['/react.js',await readFile('node_modules/react/umd/react.development.js')],
  ['/react-dom.js',await readFile('node_modules/react-dom/umd/react-dom.development.js')],
  ['/fixture.js',older.slice(start,end)+'\ninstallFakeClient();\n('+extend.toString()+')();'],
  ['/app-off.js',compiledOff],['/app-on.js',compiledOn],['/app.css',styles],
  ['/js/install.js',await readFile('js/install.js')]
]);
for(const name of ['kg-shared.js','kg-learner-access.js','kg-sentence-access.js','kg-quiz-save.js','kg-pronunciation.js'])
  assets.set('/'+name,await readFile('js/'+name));
assets.set('/icons/kg-brand.svg',await readFile('icons/kg-brand.svg'));
const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const html='<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div>'+
    ['/react.js','/react-dom.js','/fixture.js','/kg-shared.js','/kg-learner-access.js','/kg-sentence-access.js','/kg-quiz-save.js','/kg-pronunciation.js',url.searchParams.has('enabled')?'/app-on.js':'/app-off.js','/js/install.js']
      .map(path=>'<script src="'+path+'"></script>').join('')+'</body></html>';
  const body=url.pathname==='/'?html:assets.get(url.pathname);
  if(body===undefined){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'content-type':url.pathname==='/'?'text/html; charset=utf-8':url.pathname.endsWith('.css')?'text/css; charset=utf-8':url.pathname.endsWith('.svg')?'image/svg+xml':'text/javascript; charset=utf-8','cache-control':'no-store'});res.end(body);
});
if(process.env.CI)assert.deepEqual((await readdir('/sys/class/net')).sort(),['lo']);
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
let passed=0;
const route=p=>p.locator('[data-ol2-online-chart]');
const lesson=p=>p.locator('[data-ol2-chart-lesson]');
const lang=p=>p.locator('#ol2-chart-language'),topic=p=>p.locator('#ol2-chart-topic');
const refresh=p=>route(p).getByRole('button',{name:'Refresh access',exact:true});
const calls=p=>p.evaluate(()=>window.__ol2.calls());
const waitReady=p=>p.locator('[data-ol2-state="ready"]').waitFor();
const waitBlocked=p=>p.locator('[data-ol2-state="blocked"]').waitFor();
const waitChecking=p=>p.locator('[data-ol2-state="checking"]').waitFor();
async function hold(p,kind){await p.evaluate(k=>window.__ol2.hold(k),kind);}
async function held(p,kind){const v=await p.waitForFunction(k=>window.__ol2.waiting().find(x=>x.kind===k),kind);return v.jsonValue();}
async function release(p,row){await p.evaluate(id=>window.__ol2.release(id),row.id);await p.evaluate(()=>new Promise(resolve=>setTimeout(resolve,0)));}
async function open(p,id='food'){await topic(p).selectOption(id);await lesson(p).waitFor();}
async function scenario(name,run,{enabled=true,initial={},legacy=false,viewport={width:390,height:844}}={}){
  const context=await browser.newContext({serviceWorkers:'block',viewport});
  await context.addInitScript(value=>{
    window.__ol2Initial=value;
    window.__kgF1Initial={r4bLanguages:true,local:{kg_chart_language:'my',kg_chart_view:'quiz'}};
    // Preserve original unrelated device records, including a saved language
    // and a pending-owner canary; the restricted reader never writes them.
    localStorage.setItem('ol2-device-canary','unchanged');
  },initial);
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort('blockedbyclient'));
  const p=await context.newPage(),errors=[];p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.message));
  try{
    await p.goto(origin+'/?kind=auth'+(enabled?'&enabled=1':''));
    await run(p);
    assert.deepEqual(errors,[],'No uncaught actual App errors');
    if(!legacy){
      assert.deepEqual(await p.evaluate(()=>window.__ol2.raw()),[],'Restricted reader must not mount legacy table loaders');
      assert.ok((await calls(p)).every(x=>['kg_chart_u3_my_access_snapshot','kg_chart_ol2_my_chart_catalog','kg_chart_ol2_my_chart_topic'].includes(x.name)),
        'No legacy/private/media/save RPC in managed route');
      assert.equal(await p.evaluate(()=>localStorage.getItem('ol2-device-canary')),'unchanged');
      const db=await p.evaluate(()=>window.__kgF1.snapshot());
      assert.deepEqual(db.requests,[]);assert.deepEqual(db.tables.kg_chart_quiz_sessions,[]);
      assert.deepEqual(db.ratingRequests,[]);assert.deepEqual(db.flagRequests,[]);
      assert.deepEqual(await p.evaluate(()=>window.__kgF1.mediaCalls()),[]);
    }
    ++passed;console.log('PASS '+name);
  }catch(e){console.error('FAIL '+name+': '+e.message);console.error((await p.locator('body').innerText()).slice(0,3000));console.error('Page errors: '+JSON.stringify(errors));throw e;}
  finally{await context.close();}
}
try{
  await scenario('source gate OFF preserves actual legacy route and makes no OL2 calls',async p=>{
    await p.waitForFunction(()=>window.__ol2.raw().includes('kg_chart_languages'));
    assert.equal(await route(p).count(),0);
    assert.equal((await calls(p)).filter(x=>x.name.includes('ol2_')||x.name.endsWith('access_snapshot')).length,0);
  },{enabled:false,legacy:true});
  await scenario('enabled source gate still excludes offline runtime',async p=>{
    await p.waitForFunction(()=>window.__ol2.raw().includes('kg_chart_languages'));
    assert.equal(await route(p).count(),0);
    assert.equal((await calls(p)).filter(x=>x.name.includes('ol2_')||x.name.endsWith('access_snapshot')).length,0);
  },{initial:{offlineAdapter:true},legacy:true});
  await scenario('explicit legacy snapshot mounts original AppContent, not restricted Chart',async p=>{
    await p.waitForFunction(()=>window.__ol2.raw().includes('kg_chart_languages'));
    assert.equal(await route(p).count(),0);
    assert.ok((await calls(p)).some(x=>x.name.endsWith('access_snapshot')));
    assert.equal((await calls(p)).filter(x=>x.name.includes('ol2_')).length,0);
  },{initial:{legacy:true},legacy:true});
  await scenario('Japanese-only actual route ignores saved language and shows only positive assigned lessons',async p=>{
    await waitReady(p);
    assert.deepEqual(await lang(p).locator('option').evaluateAll(xs=>xs.map(x=>x.value)),['ja']);
    assert.deepEqual(await topic(p).locator('option').evaluateAll(xs=>xs.map(x=>x.value)),['','food','animals']);
    assert.equal(await lesson(p).count(),0);
    await open(p);
    assert.match(await lesson(p).innerText(),/Word ja food/);
    assert.doesNotMatch(await route(p).innerText(),/Word my|Denied language/);
    assert.deepEqual((await calls(p)).filter(x=>x.name.endsWith('_topic')).at(-1).args,
      {p_expected_revision:17,p_language:'ja',p_topic:'food'});
    assert.equal(await route(p).locator('audio,video,img:not([src="./icons/kg-brand.svg?v=2"])').count(),0);
    assert.equal(await route(p).getByRole('heading',{name:'KG Vocabulary Chart'}).count(),1);
    assert.equal(await route(p).locator('img[src="./icons/kg-brand.svg?v=2"]').count(),1);
    assert.equal(await route(p).locator('[data-ol2-assigned-topic-nav] button').count(),2);
    assert.equal(await route(p).getByRole('button',{name:/quiz|rating|flag|download|pronunciation|play/i}).count(),0);
    await p.evaluate(()=>window.__ol2.install());
    assert.equal(await p.locator('[data-kg-install-prompt]').isVisible(),false);
    await p.evaluate(()=>document.querySelector('[data-kg-install-prompt]').click());
    assert.equal(await p.evaluate(()=>window.__ol2.promptCalls()),0);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No mobile page overflow');
  });
  for(const viewport of [{width:390,height:844},{width:1360,height:900}]){
    await scenario('Original Chart branding, assigned lesson bar, local colour swatch and meanings toggle '+viewport.width,async p=>{
      await waitReady(p);
      const nav=route(p).locator('[data-ol2-assigned-topic-nav]');
      assert.deepEqual(await nav.locator('button').allTextContents(),['🎨Colours','🍎Food']);
      assert.equal(await route(p).getByRole('heading',{name:'KG Vocabulary Chart'}).count(),1);
      await nav.getByRole('button',{name:/Colours/}).click();
      await lesson(p).waitFor();
      assert.equal(await lesson(p).locator('[data-ol2-chart-grid] article').count(),1);
      assert.equal(await lesson(p).locator('[data-ol2-colour-swatch]').count(),1);
      assert.equal(await lesson(p).locator('[data-ol2-colour-swatch]').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(229, 57, 53)');
      await lesson(p).getByText('Red',{exact:true}).waitFor();
      await lesson(p).getByLabel('Show English').uncheck();
      assert.equal(await lesson(p).getByText('Red',{exact:true}).count(),0);
      await lesson(p).getByLabel('Show English').check();
      await lesson(p).getByText('Red',{exact:true}).waitFor();
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No page overflow');
      assert.equal(await route(p).locator('audio,video,img:not([src="./icons/kg-brand.svg?v=2"])').count(),0);
    },{initial:{colours:true},viewport});
  }
  await scenario('Burmese-only after account switch, no old Japanese lesson retained',async p=>{
    await waitReady(p);await open(p);
    await p.evaluate(()=>window.__ol2.actor(window.__ol2.b));
    await p.waitForFunction(()=>document.querySelector('#ol2-chart-language')?.value==='my');
    assert.equal(await lesson(p).count(),0);
    assert.deepEqual(await lang(p).locator('option').evaluateAll(xs=>xs.map(x=>x.value)),['my']);
    await open(p);assert.match(await lesson(p).innerText(),/Word my food/);
    assert.doesNotMatch(await route(p).innerText(),/Word ja/);
  });
  await scenario('different topics supersede held result and preserve the current selection',async p=>{
    await waitReady(p);await hold(p,'topic');await topic(p).selectOption('food');const row=await held(p,'topic');
    assert.equal(await lesson(p).count(),0);await open(p,'animals');
    await release(p,row);assert.match(await lesson(p).innerText(),/Word ja animals/);
    assert.doesNotMatch(await lesson(p).innerText(),/Word ja food/);
  });
  await scenario('language switch during held read discards old language response',async p=>{
    await waitReady(p);await hold(p,'topic');await topic(p).selectOption('food');const row=await held(p,'topic');
    await lang(p).selectOption('my');await release(p,row);assert.equal(await lesson(p).count(),0);
    await open(p);assert.match(await lesson(p).innerText(),/Word my food/);
  },{initial:{both:true}});
  await scenario('A to B to A fences original held topic response',async p=>{
    await waitReady(p);await hold(p,'topic');await topic(p).selectOption('food');const row=await held(p,'topic');
    await p.evaluate(()=>{window.__ol2.actor(window.__ol2.b);window.__ol2.actor(window.__ol2.a);});
    await waitReady(p);await release(p,row);
    assert.equal(await lesson(p).count(),0);await open(p,'animals');assert.match(await lesson(p).innerText(),/Word ja animals/);
  });
  await scenario('revocation removes current lesson and prevents fallback',async p=>{
    await waitReady(p);await open(p);
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{mode:'disabled'}));
    await refresh(p).click();await waitBlocked(p);
    assert.equal(await lesson(p).count(),0);assert.equal(await lang(p).count(),0);
  });
  await scenario('permission revision refresh reopens only still-authorized topic',async p=>{
    await waitReady(p);await open(p);
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{revision:18,topics:[['ja','animals']]}));
    await refresh(p).click();await waitReady(p);
    assert.equal(await lesson(p).count(),0);
    assert.deepEqual(await topic(p).locator('option').evaluateAll(xs=>xs.map(x=>x.value)),['','animals']);
    await open(p,'animals');assert.equal((await calls(p)).filter(x=>x.name.endsWith('_topic')).at(-1).args.p_expected_revision,18);
  });
  await scenario('same authorized selection refreshed at new revision, not cached lesson',async p=>{
    await waitReady(p);await open(p);await hold(p,'catalog');
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{revision:18}));
    await refresh(p).click();const row=await held(p,'catalog');await waitChecking(p);
    assert.equal(await lesson(p).count(),0);
    await release(p,row);await lesson(p).waitFor();
    assert.equal((await calls(p)).filter(x=>x.name.endsWith('_topic')).at(-1).args.p_expected_revision,18);
  });
  for(const [kind,type] of [['snapshot','deny'],['snapshot','unenforced'],['snapshot','bad-legacy'],
    ['catalog','wrong-owner'],['catalog','wrong-revision'],['catalog','extra-language'],['catalog','extra-topic'],
    ['topic','wrong-owner'],['topic','wrong-revision'],['topic','wrong-language'],['topic','raw-media'],['topic','throw'],['topic','deny']]){
    await scenario('fail closed '+kind+' '+type,async p=>{
      await waitReady(p);
      await p.evaluate(([k,t])=>window.__ol2.fault(k,t),[kind,type]);
      if(kind==='topic')await topic(p).selectOption('food');else await refresh(p).click();
      await waitBlocked(p);
      assert.equal(await lesson(p).count(),0);assert.equal(await lang(p).count(),0);
    });
  }
  await scenario('missing Chart grant never calls catalog or mounts held features',async p=>{
    await waitBlocked(p);assert.match(await route(p).innerText(),/No Chart access assigned/);
    assert.equal((await calls(p)).filter(x=>x.name.includes('ol2_')).length,0);
  },{initial:{noChart:true}});
  await scenario('empty positive catalog is distinct from denied access',async p=>{
    await waitReady(p);assert.match(await route(p).innerText(),/No assigned languages/);
    assert.equal(await lesson(p).count(),0);
  },{initial:{empty:true}});
  await scenario('offline invalidates held lesson, reconnect must reverify',async p=>{
    await waitReady(p);await hold(p,'topic');await topic(p).selectOption('food');const row=await held(p,'topic');
    await p.evaluate(()=>window.__ol2.online(false));await waitBlocked(p);await release(p,row);
    assert.equal(await lesson(p).count(),0);
    await p.evaluate(()=>window.__ol2.online(true));await lesson(p).waitFor();
    assert.equal((await calls(p)).filter(x=>x.name.endsWith('_topic')).length,2);
  });
  await scenario('hidden page and focus discard content before fresh verification',async p=>{
    await waitReady(p);await open(p);
    await p.evaluate(()=>window.__ol2.hidden(true));await waitBlocked(p);assert.equal(await lesson(p).count(),0);
    await hold(p,'catalog');await p.evaluate(()=>window.__ol2.hidden(false));const row=await held(p,'catalog');await waitChecking(p);
    assert.equal(await lesson(p).count(),0);await release(p,row);await lesson(p).waitFor();
  });
  await scenario('silent auth change detected before request dispatch',async p=>{
    await waitReady(p);await p.evaluate(()=>window.__ol2.silent(window.__ol2.b));
    const before=(await calls(p)).length;await topic(p).selectOption('food');await waitBlocked(p);
    assert.equal((await calls(p)).length,before);
  });
  await scenario('sign out while a read is held cannot republish lesson',async p=>{
    await waitReady(p);await hold(p,'topic');await topic(p).selectOption('food');const row=await held(p,'topic');
    await route(p).getByRole('button',{name:'Sign out',exact:true}).click();
    await route(p).waitFor({state:'detached'});await release(p,row);assert.equal(await lesson(p).count(),0);
  });
  console.log('OL2_ONLINE_CHART_BROWSER_PASS '+passed);
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
