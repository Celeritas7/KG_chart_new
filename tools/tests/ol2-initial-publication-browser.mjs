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
const publishGate='const KG_OL2_ONLINE_PUBLISH_ENABLED = false;';
const realId="const ADMIN_USER_ID='d469efb7-f9e1-4b49-8b14-75a42b4d22e0';";
const cdn='<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>';
for(const anchor of [gate,publishGate,realId,cdn])assert.equal(source.split(anchor).length,2);
const html=source.replace(cdn,'<script src="/fixture.js"></script>').replace(realId,"const ADMIN_USER_ID='"+admin+"';");
const older=await readFile('tools/tests/u4b2b3d-admin-ui-browser.mjs','utf8');
const start=older.indexOf('function installFixture(){'),end=older.indexOf('\n\nconst assets=',start);
assert.ok(start>=0&&end>start,'Reviewed fictional Auth fixture boundary');
function extendFixture(){
  const calls=[],pending=[],writes=[],audits=[];
  let fault='',hold=false,publishFault='',holdPublish=false,holdAudit=false,wrongUserOnce=false;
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
    const client=create(),oldRpc=client.rpc,oldFrom=client.from,oldGetUser=client.auth.getUser;
    client.auth.getUser=()=>{if(wrongUserOnce){wrongUserOnce=false;return Promise.resolve({data:{user:{id:'11000000-0000-4000-8000-000000000099'}},error:null});}return oldGetUser();};
    client.from=table=>{
      if(table!=='kg_chart_access_draft_audit')return oldFrom.call(client,table);
      const filters=[];const chain={select(fields){filters.push(['select',fields]);return this;},eq(k,v){filters.push([k,v]);return this;},order(){return this;},limit(n){filters.push(['limit',n]);return this;},then(resolve,reject){
        const state=window.__admin.snapshot();
        const selected=audits.filter(row=>filters.filter(f=>f[0]==='email'||f[0]==='revision').every(([k,v])=>row[k]===v));
        const response=state.actor===fixtureActor&&state.isAdmin?{data:JSON.parse(JSON.stringify(selected)),error:null}: {data:null,error:{code:'42501'}};
        if(holdAudit){holdAudit=false;return new Promise(r=>pending.push(()=>r(response))).then(resolve,reject);}
        return Promise.resolve(response).then(resolve,reject);
      }};return chain;
    };
    client.rpc=async(name,args={})=>{
      if(name==='kg_chart_ol1b_publish_learner'){
        writes.push(JSON.parse(JSON.stringify(args)));
        const state=window.__admin.snapshot(),f=publishFault;publishFault='';
        const denied=code=>({data:null,error:{code}});
        let response;
        if(state.actor!==fixtureActor||!state.isAdmin||users[args.p_email]!==args.p_uid||audits.some(a=>a.email===args.p_email))response=denied('42501');
        else if(f==='stale')response=denied('40001');
        else if(f==='activation')response=denied('23514');
        else{
          if(args.p_review_digest!=='a'.repeat(64)||args.p_expected_revision!==2||args.p_features.join(',')!=='chart')throw Error('Incorrect publication payload');
          const row={email:args.p_email,revision:4,changed_by:fixtureActor,snapshot:{mode:'restricted',publication:'reviewed_adoption',languages:args.p_languages,topics:args.p_topics,features:args.p_features}};
          if(f==='wrong-audit')row.snapshot.features=['chart','quiz.words'];
          if(f!=='missing-audit')audits.push(row);
          response={data:{uid:args.p_uid,mode:'restricted',state:'active',revision:4},error:null};
          if(f==='wrong-ack')response.data.uid='99000000-0000-4000-8000-000000000001';
          if(f==='lost-ack')response={data:null,error:{message:'Fictional transport failure'}};
        }
        if(f==='wrong-current-actor')wrongUserOnce=true;
        if(holdPublish){holdPublish=false;return new Promise(resolve=>pending.push(()=>resolve(response)));}
        return response;
      }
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
  window.__ol2={calls:()=>calls.slice(),writes:()=>writes.slice(),wrongUserOnce:()=>{wrongUserOnce=true;},publishFault:v=>{publishFault=v;},holdPublish:()=>{holdPublish=true;},holdAudit:()=>{holdAudit=true;},fault:v=>{fault=v;},hold:()=>{hold=true;},
    waiting:()=>pending.length,release:()=>pending.shift()?.()};
}
const assets=new Map([['/fixture.js',older.slice(start,end)+'\ninstallFixture();\n('+extendFixture.toString()+')();']]);
for(const name of ['kg-shared.js','kg-admin-access-core.js','kg-admin-access-ui.js','kg-admin-path-controls.js','kg-admin-path-ui.js','kg-ol2-publication-review.js','kg-ol2-initial-publication.js'])
  assets.set('/js/'+name,await readFile('js/'+name));
const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/kg-chart-admin.html'){
    res.writeHead(200,{'content-type':'text/html'});let served=url.searchParams.has('enabled')?html.replace(gate,gate.replace('false','true')):html;
    if(url.searchParams.get('enabled')==='publish')served=served.replace(publishGate,publishGate.replace('false','true'));
    if(url.searchParams.get('enabled')==='publish-only')served=html.replace(publishGate,publishGate.replace('false','true'));
    res.end(served);return;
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
async function scenario(name,run,enabled='publish'){
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort('blockedbyclient'));
  const p=await context.newPage(),errors=[];p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));
  try{
    await p.goto(origin+'/kg-chart-admin.html'+(enabled?'?enabled='+enabled:''));
    await p.locator('#badge-topics').getByText('3',{exact:true}).waitFor();
    // Existing sidebar is collapsed on narrow devices; open with the actual menu function.
    if(!await p.locator('#sidebar').evaluate(el=>el.classList.contains('open')))await p.evaluate(()=>toggleSidebar());
    await p.locator('.nav-item[data-page="access"]').click();
    await run(p);
    assert.deepEqual(errors,[]);
    const db=await p.evaluate(()=>window.__admin.snapshot());
    assert.deepEqual(db.raw,[],'review never uses legacy writes');
    assert.deepEqual(db.mutations,[],'no fallback admin mutations');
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

const publishButton=p=>panel(p).getByRole('button',{name:'Publish reviewed initial permissions',exact:true});
const confirm=p=>panel(p).getByLabel('I confirm the exact learner, external ownership review, and complete Chart-only selection.',{exact:true});
const writes=p=>p.evaluate(()=>window.__ol2.writes());
async function explicit(p){await confirm(p).check();await publishButton(p).click();}
async function outcome(p,text){await status(p).filter({hasText:text}).waitFor();}
try{
  await scenario('both gates OFF: unchanged U2 entry',async p=>{
    assert.equal(await p.getByRole('button',{name:'Prepare online learner review'}).count(),0);
    assert.deepEqual(await writes(p),[]);
  },false);
  await scenario('publication gate alone cannot expose review',async p=>{
    assert.equal(await p.getByRole('button',{name:'Prepare online learner review'}).count(),0);
    assert.deepEqual(await writes(p),[]);
  },'publish-only');
  await scenario('review-only gate retains no publication control',async p=>{
    await prepare(p);await reviewed(p);assert.equal(await publishButton(p).count(),0);
    assert.deepEqual(await writes(p),[]);
  },'review');
  for(const [email,owner,lang,topic,code,topicId] of [
    [alice,uid,'Japanese','ja — Food','ja','food'],[bob,bobUid,'Burmese','my — Animals','my','animals']
  ])await scenario('confirmed Chart-only initial publication '+code,async p=>{
    await prepare(p,email,owner,lang,topic);await reviewed(p);
    assert.equal(await publishButton(p).isDisabled(),true);
    assert.deepEqual(await writes(p),[]);await explicit(p);
    await outcome(p,'Initial publication confirmed at revision 4');
    assert.deepEqual(await writes(p),[{p_uid:owner,p_email:email,p_review_digest:'a'.repeat(64),
      p_review_reference:'Fictional ownership check',p_expected_revision:2,p_languages:[code],
      p_topics:[{language_code:code,topic_id:topicId}],p_features:['chart']}]);
    assert.equal(await publishButton(p).isDisabled(),true);
    assert.equal(await read(p).isDisabled(),true);
  });
  await scenario('input edit invalidates reviewed proposal and confirmation',async p=>{
    await prepare(p);await reviewed(p);await confirm(p).check();
    await panel(p).getByLabel('External ownership-review reference').fill('Changed ownership reference');
    assert.equal(await result(p).isVisible(),false);assert.deepEqual(await writes(p),[]);
    await reviewed(p);assert.equal(await publishButton(p).isDisabled(),true);
  });
  await scenario('programmatic form drift cannot dispatch an obsolete review',async p=>{
    await prepare(p);await reviewed(p);await confirm(p).check();
    await p.locator('[data-ol2-reference]').evaluate(el=>{el.value='Changed without an event';});
    await publishButton(p).click();await outcome(p,'Inputs changed');assert.deepEqual(await writes(p),[]);
  });
  for(const [fault,message] of [
    ['stale','Server rejected this request'],['activation','Server rejected this request'],
    ['missing-audit','Publication outcome unconfirmed'],['wrong-audit','Publication outcome unconfirmed'],
    ['wrong-ack','Matching historical grant audit found'],['lost-ack','Matching historical grant audit found']
  ])await scenario('one dispatch; '+fault+' is never confirmed',async p=>{
    await prepare(p);await reviewed(p);await p.evaluate(f=>window.__ol2.publishFault(f),fault);
    await explicit(p);await outcome(p,message);
    assert.equal((await writes(p)).length,1);assert.equal(await publishButton(p).isDisabled(),true);
    assert.equal(await read(p).isDisabled(),true);assert.doesNotMatch(await status(p).innerText(),/^Initial publication confirmed/);
  });
  await scenario('auth change before confirmation invalidates proposal',async p=>{
    await prepare(p);await reviewed(p);await confirm(p).check();
    await p.evaluate(id=>window.__admin.actor(id),other);
    await outcome(p,'Authentication changed');assert.equal(await result(p).isVisible(),false);
    assert.deepEqual(await writes(p),[]);
  });
  await scenario('silent wrong getUser before dispatch clears reviewed identity',async p=>{
    await prepare(p);await reviewed(p);await p.evaluate(()=>window.__ol2.wrongUserOnce());await explicit(p);
    await outcome(p,'Current administrator could not be verified before dispatch');
    assert.equal(await result(p).isVisible(),false);assert.deepEqual(await writes(p),[]);
    assert.equal(await panel(p).getByLabel('Confirmed Auth UID').inputValue(),'');
  });
  await scenario('silent wrong getUser after dispatch clears reviewed identity',async p=>{
    await prepare(p);await reviewed(p);await p.evaluate(()=>window.__ol2.publishFault('wrong-current-actor'));await explicit(p);
    await outcome(p,'Current administrator could not be verified after dispatch');
    assert.equal(await result(p).isVisible(),false);assert.equal((await writes(p)).length,1);
    assert.equal(await panel(p).getByLabel('Confirmed Auth UID').inputValue(),'');
  });
  await scenario('auth A-B-A during publication reply fences result',async p=>{
    await prepare(p);await reviewed(p);await p.evaluate(()=>window.__ol2.holdPublish());await explicit(p);await waitHeld(p);
    await p.evaluate(([a,b])=>{window.__admin.actor(b);window.__admin.actor(a);},[admin,other]);
    await release(p);await outcome(p,'Authentication changed after a publication attempt');
    assert.equal(await result(p).isVisible(),false);assert.equal((await writes(p)).length,1);
  });
  await scenario('offline during readback fences result; no retry',async p=>{
    await prepare(p);await reviewed(p);await p.evaluate(()=>window.__ol2.holdAudit());await explicit(p);await waitHeld(p);
    await p.evaluate(()=>window.__admin.online(false));await release(p);
    await outcome(p,'Connection lost after a publication attempt');assert.equal(await result(p).isVisible(),false);
    await p.evaluate(()=>window.__admin.online(true));assert.equal(await read(p).isDisabled(),true);
    assert.equal((await writes(p)).length,1);
  });
  await scenario('close after dispatch cannot resurrect or cancel result',async p=>{
    await prepare(p);await reviewed(p);await p.evaluate(()=>window.__ol2.holdPublish());await explicit(p);await waitHeld(p);
    await panel(p).getByRole('button',{name:'Close',exact:true}).click();await release(p);
    assert.equal(await panel(p).count(),0);assert.equal(await p.evaluate(()=>window.__admin.subscribers()),0);
    assert.equal((await writes(p)).length,1);
  });
  console.log('OL2_INITIAL_PUBLICATION_BROWSER_PASS '+passed);
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
