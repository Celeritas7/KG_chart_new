// Actual administrator page, same fictional base auth/table fixture used by F2E2g.
// Only the new source gate is flipped in served fixture HTML. No external network.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {chromium} from 'playwright';

const admin='11000000-0000-4000-8000-000000000001',other='11000000-0000-4000-8000-000000000099';
const alice='alice@example.invalid',bob='bob@example.invalid',uid='22000000-0000-4000-8000-000000000001',bobUid='22000000-0000-4000-8000-000000000002';
const releasedSource=await readFile('kg-chart-admin.html','utf8');
// Construct the original isolated gate matrix without changing the released source.
let source=releasedSource;
for(const flag of ['REVIEW','PUBLISH','REPLACE','LIFECYCLE']){
  const enabled='const KG_OL2_ONLINE_'+flag+'_ENABLED = true;';
  assert.equal(source.split(enabled).length,2);
  source=source.replace(enabled,enabled.replace('true','false'));
}
const gate='const KG_OL2_ONLINE_REVIEW_ENABLED = false;';
const realId="const ADMIN_USER_ID='d469efb7-f9e1-4b49-8b14-75a42b4d22e0';";
const cdn='<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>';
for(const anchor of [gate,realId,cdn])assert.equal(source.split(anchor).length,2);
const html=source.replace(cdn,'<script src="/fixture.js"></script>').replace(realId,"const ADMIN_USER_ID='"+admin+"';");
const older=await readFile('tools/tests/u4b2b3d-admin-ui-browser.mjs','utf8');
const start=older.indexOf('function installFixture(){'),end=older.indexOf('\n\nconst assets=',start);
assert.ok(start>=0&&end>start,'Reviewed fictional Auth fixture boundary');
function extendFixture(){
  const calls=[],pending=[];
  let fault='',hold=false;
  const fixtureActor='11000000-0000-4000-8000-000000000001';
  const users={'alice@example.invalid':'22000000-0000-4000-8000-000000000001','bob@example.invalid':'22000000-0000-4000-8000-000000000002'};
  window.__admin.tables({
    kg_chart_languages:[{code:'ja',name_english:'Japanese',is_active:true,sort_order:1},
      {code:'my',name_english:'Burmese',is_active:true,sort_order:2},{code:'xx',name_english:'Inactive',is_active:false,sort_order:3}],
    kg_chart_topics:[{id:'food',icon:'🍎',sort_order:1,is_hidden:false},{id:'animals',sort_order:2,is_hidden:false},{id:'hidden',sort_order:3,is_hidden:true}],
    kg_chart_topic_translations:[{topic_id:'food',language_code:'ja',title_native:'Food'},
      {topic_id:'animals',language_code:'my',title_native:'Animals'},{topic_id:'hidden',language_code:'ja',title_native:'Hidden'}],
    kg_chart_access_feature_catalog:[{feature_key:'chart',family:'navigation',label:'Chart',is_active:true,sort_order:1}]
  });
  const create=window.supabase.createClient;
  window.supabase.createClient=()=>{
    const client=create(),oldRpc=client.rpc;
    client.rpc=async(name,args={})=>{
      if(name!=='kg_chart_ol1b_review_learner')return oldRpc(name,args);
      calls.push(JSON.parse(JSON.stringify(args)));
      const state=window.__admin.snapshot(),f=fault;fault='';
      if(f==='throw')throw Error('invented transport failure');
      const denied={data:null,error:{code:'42501',message:'invented denial'}};
      let response=denied;
      if(state.actor===fixtureActor&&state.isAdmin&&users[args.p_email]===args.p_uid&&f!=='deny'){
        const data={identity:{uid:args.p_uid,email:args.p_email,confirmed:'2026-11-01T00:00:00Z'},
          revision:2,revision_floor:3,digest:'a'.repeat(64),
          sources:{'public.kg_chart_users':{count:5,digest:'b'.repeat(64)}}};
        if(f==='wrong-owner')data.identity.uid='99000000-0000-4000-8000-000000000001';
        if(f==='wrong-email')data.identity.email='wrong@example.invalid';
        if(f==='bad-digest')data.digest='bad';
        if(f==='exhausted')data.revision_floor=9007199254740990;
        response={data,error:null};
      }
      if(hold){hold=false;return new Promise(resolve=>pending.push(()=>resolve(response)));}
      return response;
    };
    return client;
  };
  window.__ol2={calls:()=>calls.slice(),fault:v=>{fault=v;},hold:()=>{hold=true;},
    waiting:()=>pending.length,release:()=>pending.shift()?.()};
}
const assets=new Map([['/fixture.js',older.slice(start,end)+'\ninstallFixture();\n('+extendFixture.toString()+')();']]);
for(const name of ['kg-shared.js','kg-admin-access-core.js','kg-admin-access-ui.js','kg-admin-path-controls.js','kg-admin-path-ui.js','kg-ol2-publication-review.js'])
  assets.set('/js/'+name,await readFile('js/'+name));
const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/kg-chart-admin.html'){
    res.writeHead(200,{'content-type':'text/html'});res.end(url.searchParams.has('enabled')?html.replace(gate,gate.replace('false','true')):html);return;
  }
  const body=assets.get(url.pathname);if(body){res.writeHead(200,{'content-type':'text/javascript'});res.end(body);return;}
  res.writeHead(404);res.end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
if(process.env.CI)assert.deepEqual((await readdir('/sys/class/net')).filter(n=>n!=='lo'),[]);
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
let passed=0;
const panel=p=>p.locator('[data-ol2-review]'),result=p=>p.locator('[data-ol2-result]');
const status=p=>p.locator('[data-ol2-status]');
const read=p=>panel(p).getByRole('button',{name:'Read history and prepare proposal'});
const calls=p=>p.evaluate(()=>window.__ol2.calls());
async function scenario(name,run,enabled=true){
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort('blockedbyclient'));
  const p=await context.newPage(),errors=[];p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));
  try{
    await p.goto(origin+'/kg-chart-admin.html'+(enabled?'?enabled=1':''));
    await p.locator('#badge-topics').getByText('3',{exact:true}).waitFor();
    // Existing sidebar is collapsed on narrow devices; open with the actual menu function.
    if(!await p.locator('#sidebar').evaluate(el=>el.classList.contains('open')))await p.evaluate(()=>toggleSidebar());
    await p.locator('.nav-item[data-page="access"]').click();
    await run(p);
    assert.deepEqual(errors,[]);
    const db=await p.evaluate(()=>window.__admin.snapshot());
    assert.deepEqual(db.raw,[],'review never uses legacy writes');
    assert.deepEqual(db.mutations,[],'review never invokes admin mutations');
    assert.deepEqual(db.history,{answers:['old-answer'],ratings:['old-rating'],completions:['old-completion']});
    ++passed;console.log('PASS '+name);
  }catch(error){console.error('FAIL '+name+': '+error.message);console.error((await p.locator('body').innerText()).slice(-5500));console.error('Browser errors: '+JSON.stringify(errors));throw error;}finally{await context.close();}
}
async function open(p){
  await p.getByRole('button',{name:'Prepare online learner review'}).click();
  await panel(p).waitFor();
  assert.equal(await p.evaluate(()=>window.__admin.subscribers()),1);
}
async function prepare(p,email=alice,owner=uid,lang='Japanese',topic='ja — Food'){
  await open(p);
  await panel(p).getByLabel('Learner',{exact:true}).selectOption(email);
  await panel(p).getByLabel('Confirmed Auth UID').fill(owner);
  await panel(p).getByLabel('External ownership-review reference').fill('Fictional ownership check');
  await panel(p).getByLabel(lang,{exact:true}).check();
  await panel(p).getByLabel(topic,{exact:true}).check();
}
async function reviewed(p){
  await read(p).click();
  await result(p).getByText('Review prepared — NOT published',{exact:true}).waitFor();
}
async function waitHeld(p){await p.waitForFunction(()=>window.__ol2.waiting()===1);}
async function release(p){
  await p.evaluate(()=>window.__ol2.release());
  // The explicit promise is resolved; one browser task drains the continuation.
  await p.evaluate(()=>new Promise(resolve=>setTimeout(resolve,0)));
}
try{
  await scenario('source gate OFF retains U2 screen, no read or auth subscription',async p=>{
    assert.equal(await p.getByRole('button',{name:'Prepare online learner review'}).count(),0);
    assert.equal(await panel(p).count(),0);assert.deepEqual(await calls(p),[]);
    assert.equal(await p.evaluate(()=>window.__admin.subscribers()),0);
  },false);
  await scenario('Japanese operator, explicit selected topic; no mutation or held controls',async p=>{
    await prepare(p);
    assert.deepEqual(await calls(p),[]);
    assert.equal(await panel(p).getByLabel('Inactive',{exact:true}).count(),0);
    assert.equal(await panel(p).getByLabel('ja — Hidden',{exact:true}).count(),0);
    assert.equal(await panel(p).getByLabel('my — Animals',{exact:true}).count(),0);
    await reviewed(p);
    assert.deepEqual(await calls(p),[{p_uid:uid,p_email:alice}]);
    assert.match(await result(p).innerText(),/Selected languages: ja/);
    assert.match(await result(p).innerText(),/Translated topics: ja \/ food/);
    assert.match(await result(p).innerText(),/Proposed feature: chart/);
    assert.match(await result(p).innerText(),/Revision floor: 3/);
    assert.equal(await panel(p).getByRole('button',{name:/publish|apply|activate/i}).count(),0);
    await panel(p).getByRole('button',{name:'Close',exact:true}).click();
    assert.equal(await p.evaluate(()=>window.__admin.subscribers()),0);
  });
  await scenario('Burmese proposal and removed-language topic cannot persist',async p=>{
    await prepare(p,bob,bobUid,'Burmese','my — Animals');
    await panel(p).getByLabel('Japanese',{exact:true}).check();
    await panel(p).getByLabel('ja — Food',{exact:true}).check();
    await panel(p).getByLabel('Japanese',{exact:true}).uncheck();
    await reviewed(p);
    assert.deepEqual(await calls(p),[{p_uid:bobUid,p_email:bob}]);
    assert.match(await result(p).innerText(),/Selected languages: my/);
    assert.doesNotMatch(await result(p).innerText(),/ja \/ food/);
    await panel(p).getByLabel('Learner',{exact:true}).selectOption(alice);
    assert.equal(await result(p).isVisible(),false);
    assert.equal(await panel(p).getByLabel('Confirmed Auth UID').inputValue(),'');
    assert.equal(await panel(p).getByLabel('Burmese',{exact:true}).isChecked(),false);
  });
  for(const fault of ['deny','throw','wrong-owner','wrong-email','bad-digest','exhausted']){
    await scenario('reject '+fault,async p=>{
      await prepare(p);await p.evaluate(f=>window.__ol2.fault(f),fault);await read(p).click();
      await status(p).filter({hasText:'Review unavailable or refused'}).waitFor();
      assert.equal(await result(p).isVisible(),false);assert.equal((await calls(p)).length,1);
    });
  }
  await scenario('wrong administrator before opening cannot see learner options',async p=>{
    await p.evaluate(id=>window.__admin.actor(id,'SIGNED_IN'),other);
    await open(p);
    await status(p).filter({hasText:'Current administrator could not be verified'}).waitFor();
    assert.equal(await panel(p).getByLabel('Learner',{exact:true}).locator('option').count(),0);
    assert.equal(await read(p).isDisabled(),true);assert.deepEqual(await calls(p),[]);
  });
  await scenario('delayed initial administrator read cannot project an obsolete catalog',async p=>{
    await p.evaluate(()=>window.__admin.hold('user'));
    await open(p);
    await p.waitForFunction(()=>window.__admin.waiting().some(r=>r.name==='user'));
    assert.equal(await panel(p).getByLabel('Learner',{exact:true}).locator('option').count(),1);
    await p.evaluate(id=>window.__admin.actor(id,'SIGNED_IN'),other);
    await p.evaluate(()=>{const held=window.__admin.waiting().find(r=>r.name==='user');window.__admin.release(held.id);});
    await status(p).filter({hasText:'Authentication changed'}).waitFor();
    assert.equal(await panel(p).getByLabel('Learner',{exact:true}).locator('option').count(),0);
    assert.deepEqual(await calls(p),[]);
  });
  await scenario('wrong administrator blocks dispatch',async p=>{
    await prepare(p);await p.evaluate(id=>window.__admin.actor(id,'SIGNED_IN'),other);
    assert.equal(await read(p).isDisabled(),true);assert.deepEqual(await calls(p),[]);
    assert.equal(await result(p).isVisible(),false);
  });
  await scenario('edit invalidates held response',async p=>{
    await prepare(p);await p.evaluate(()=>window.__ol2.hold());await read(p).click();await waitHeld(p);
    await panel(p).getByLabel('External ownership-review reference').fill('New fictional review');
    await release(p);assert.equal(await result(p).isVisible(),false);
    await reviewed(p);assert.match(await result(p).innerText(),/New fictional review/);
    assert.equal((await calls(p)).length,2);
  });
  await scenario('A to B to A auth fence discards result and clears target',async p=>{
    await prepare(p);await p.evaluate(()=>window.__ol2.hold());await read(p).click();await waitHeld(p);
    await p.evaluate(([a,b])=>{window.__admin.actor(b);window.__admin.actor(a);},[admin,other]);
    await release(p);assert.equal(await result(p).isVisible(),false);assert.equal(await read(p).isDisabled(),true);
    assert.equal(await panel(p).getByLabel('Confirmed Auth UID').inputValue(),'');
  });
  await scenario('close while pending unsubscribes and does not restore review',async p=>{
    await prepare(p);await p.evaluate(()=>window.__ol2.hold());await read(p).click();await waitHeld(p);
    await panel(p).getByRole('button',{name:'Close',exact:true}).click();await release(p);
    assert.equal(await panel(p).count(),0);assert.equal(await p.evaluate(()=>window.__admin.subscribers()),0);
  });
  await scenario('navigation while pending closes and invalidates review',async p=>{
    await prepare(p);await p.evaluate(()=>window.__ol2.hold());await read(p).click();await waitHeld(p);
    // Dispatch the actual navigation action rather than clicking behind the modal.
    await p.evaluate(()=>document.querySelector('.nav-item[data-page="topics"]').click());
    await release(p);
    assert.equal(await panel(p).count(),0);assert.equal(await p.evaluate(()=>window.__admin.subscribers()),0);
  });
  await scenario('offline while pending invalidates; explicit reconnect read required',async p=>{
    await prepare(p);await p.evaluate(()=>window.__ol2.hold());await read(p).click();await waitHeld(p);
    await p.evaluate(()=>window.__admin.online(false));await release(p);
    assert.equal(await result(p).isVisible(),false);await read(p).click();
    assert.equal((await calls(p)).length,1);
    await p.evaluate(()=>window.__admin.online(true));await reviewed(p);assert.equal((await calls(p)).length,2);
  });
  console.log('OL2_PUBLICATION_REVIEW_BROWSER_PASS '+passed);
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
