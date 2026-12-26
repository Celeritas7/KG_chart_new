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
const gate='const KG_OL2_ONLINE_LIFECYCLE_ENABLED = false;';
const realId="const ADMIN_USER_ID='d469efb7-f9e1-4b49-8b14-75a42b4d22e0';";
const cdn='<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>';
for(const anchor of [gate,realId,cdn])assert.equal(source.split(anchor).length,2);
const html=source.replace(cdn,'<script src="/fixture.js"></script>').replace(realId,"const ADMIN_USER_ID='"+admin+"';");
const older=await readFile('tools/tests/u4b2b3d-admin-ui-browser.mjs','utf8');
const start=older.indexOf('function installFixture(){'),end=older.indexOf('\n\nconst assets=',start);
assert.ok(start>=0&&end>start,'Reviewed fictional Auth fixture boundary');
function extendFixture(){
 const actor='11000000-0000-4000-8000-000000000001',alice='alice@example.invalid',bob='bob@example.invalid',revokedEmail='revoked@example.invalid';
 const a='22000000-0000-4000-8000-000000000001',b='22000000-0000-4000-8000-000000000002',c='22000000-0000-4000-8000-000000000003';
 const ja={language_code:'ja',topic_id:'food'},my={language_code:'my',topic_id:'animals'};
 const transition=(from_state,to_state,previous_revision,revision=previous_revision+1,actor_id=actor)=>({actor_id,revision,previous_revision,from_state,to_state});
 const active={contract:1,actor_id:actor,uid:a,email:alice,mode:'restricted',state:'active',revision:4,
  languages:['ja'],topics:[ja],features:['chart'],available_languages:[],available_topics:[],identity_verified:true,restore_available:false,last_transition:transition('unbound','active',0,2)};
 const records={[alice]:active,[bob]:{...active,email:bob,uid:b,features:['chart','progress'],state:'disabled',revision:5,last_transition:transition('active','disabled',4)},
  [revokedEmail]:{...active,email:revokedEmail,uid:c,state:'revoked',revision:6,last_transition:transition('disabled','revoked',5)}};
 const clone=v=>JSON.parse(JSON.stringify(v)),writes=[],reads=[],catalogReads=[],pending=[];
 let fault='',held='',wrongUser=false,catalog={data:[{feature_key:'chart',is_active:true},{feature_key:'quiz.words',is_active:true}],error:null};
 const supportedFeatures=f=>JSON.stringify(f)==='["chart"]'||JSON.stringify(f)==='["chart","quiz.words"]'||
  (new URLSearchParams(location.search).get('enabled')==='cards'&&['["cards","chart"]','["cards","chart","quiz.words"]'].includes(JSON.stringify(f)));
 const projection=row=>{
  const d=clone(row);
  d.restore_available=d.state!=='active'&&d.identity_verified&&d.revision<9007199254740990&&supportedFeatures(d.features);
  d.available_languages=d.restore_available?['ja','my']:[];
  d.available_topics=d.restore_available?[ja,my]:[];
  return d;
 };
 window.__admin.tables({
  kg_chart_languages:[{code:'ja',name_english:'Japanese',is_active:true,sort_order:1},{code:'my',name_english:'Burmese',is_active:true,sort_order:2},{code:'xx',name_english:'Inactive',is_active:false}],
  kg_chart_topics:[{id:'food',icon:'🍎',is_hidden:false},{id:'animals',icon:'🐈',is_hidden:false},{id:'hidden',is_hidden:true}],
  kg_chart_topic_translations:[{topic_id:'food',language_code:'ja',title_native:'Food'},{topic_id:'animals',language_code:'my',title_native:'Animals'},{topic_id:'hidden',language_code:'ja',title_native:'Hidden'}],
  kg_chart_access_feature_catalog:[{feature_key:'chart',family:'navigation',label:'Chart',is_active:true,sort_order:1},{feature_key:'quiz.words',family:'quiz',label:'Word quiz',is_active:true,sort_order:2}]
 });
 const create=window.supabase.createClient;
 window.supabase.createClient=()=>{
  const client=create(),rpc=client.rpc,getUser=client.auth.getUser,from=client.from;
  client.auth.getUser=()=>{if(wrongUser){wrongUser=false;return Promise.resolve({data:{user:{id:b}},error:null});}return getUser();};
  client.from=table=>{
   const chain=from(table);if(table!=='kg_chart_access_feature_catalog')return chain;
   const select=chain.select;chain.select=function(columns){
    if(columns!=='feature_key,is_active')return select.call(this,columns);
    const query={table,columns};return {in(column,values){query.filter={column,values};return this;},limit(count){query.limit=count;return this;},then(resolve,reject){
     catalogReads.push(clone(query));const state=window.__admin.snapshot(),reply=state.isAdmin&&state.actor===actor?clone(catalog):{data:null,error:{code:'42501'}};
     const promise=held==='catalog'?(held='',new Promise(done=>pending.push(()=>done(reply)))):Promise.resolve(reply);return promise.then(resolve,reject);
    }};
   };return chain;
  };
  client.rpc=async(name,args={})=>{
   if(!['kg_chart_ol2_admin_lifecycle_state','kg_chart_ol1b_learner_lifecycle'].includes(name))return rpc(name,args);
   const state=window.__admin.snapshot(),row=records[args.p_email],denied=code=>({data:null,error:{code}});
   const reading=name==='kg_chart_ol2_admin_lifecycle_state';
   (reading?reads:writes).push(clone(args));let response;
   if(!state.isAdmin||state.actor!==actor||!row||row.uid!==args.p_uid)response=denied('42501');
   else if(reading){
    response={data:projection(row),error:null};
    if(fault==='wrong-read'){fault='';response.data.uid=b;}
    if(fault==='readback-fail'&&writes.length){fault='';response=denied('42501');}
    if(fault==='wrong-audit'&&writes.length){fault='';response.data.last_transition.actor_id=b;}
    if(fault==='wrong-features'&&writes.length){fault='';response.data.features=['chart'];}
   }else{
    const from=row.state,to=args.p_to_state,prev=row.revision;
    const legal=(from==='active'&&['disabled','revoked'].includes(to))||(from==='disabled'&&['active','revoked'].includes(to))||(from==='revoked'&&to==='active');
    const grants=to==='active'?projection(row).restore_available&&Array.isArray(args.p_languages)&&args.p_languages.length&&Array.isArray(args.p_topics)&&args.p_topics.length&&supportedFeatures(args.p_features):
     args.p_languages===null&&args.p_topics===null&&args.p_features===null;
    if(fault==='stale'||prev!==args.p_expected_revision){fault='';response=denied('40001');}
    else if(!legal||!grants||prev>=9007199254740991)response=denied('42501');
    else{
     row.state=to;row.revision=prev+1;row.last_transition=transition(from,to,prev);
     if(to==='active')Object.assign(row,{languages:clone(args.p_languages),topics:clone(args.p_topics),features:clone(args.p_features)});
     response={data:{uid:row.uid,mode:'restricted',state:row.state,revision:row.revision},error:null};
     if(fault==='lost'){fault='';response={data:null,error:{message:'Fictional lost reply'}};}
     if(fault==='wrong-ack'){fault='';response.data.uid=b;}
     if(fault==='newer'){fault='';row.revision++;}
     if(fault==='wrong-actor'){fault='';wrongUser=true;}
    }
   }
   if(held===(reading?'read':'write')){held='';return new Promise(resolve=>pending.push(()=>resolve(response)));}
   return response;
  };
  return client;
 };
 window.__life={reads:()=>clone(reads),writes:()=>clone(writes),catalogReads:()=>clone(catalogReads),catalog:x=>{catalog=clone(x);},fault:x=>{fault=x;},hold:x=>{held=x;},wrongUser:()=>{wrongUser=true;},waiting:()=>pending.length,release:()=>pending.shift()?.(),patch:(e,p)=>Object.assign(records[e],clone(p))};
}
const assets=new Map([['/fixture.js',older.slice(start,end)+'\ninstallFixture();\n('+extendFixture.toString()+')();']]);
for(const name of ['kg-shared.js','kg-admin-access-core.js','kg-admin-access-ui.js','kg-admin-path-controls.js','kg-admin-path-ui.js','kg-ol2-publication-review.js','kg-ol2-initial-publication.js','kg-ol2-managed-replacement.js','kg-ol2-lifecycle.js'])
  assets.set('/js/'+name,await readFile('js/'+name));
const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/kg-chart-admin.html'){
    res.writeHead(200,{'content-type':'text/html'});let served=url.searchParams.has('enabled')?html.replace(gate,gate.replace('false','true')):html;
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
const panel=p=>p.locator('[data-ol2-lifecycle]'),result=p=>p.locator('[data-life-result]');
const status=p=>p.locator('[data-life-status]');
const read=p=>panel(p).getByRole('button',{name:'Read retained learner state'});
const writes=p=>p.evaluate(()=>window.__life.writes());
async function scenario(name,run,enabled='publish'){
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
  await context.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin)return route.abort('blockedbyclient');
    if(u.pathname==='/js/kg-ol2-lifecycle.js'){
      const source=assets.get(u.pathname).toString(),gate='const KG_OL2_ADMIN_CARDS_ENABLED = true;';
      assert.equal(source.split(gate).length,2);
      // Cards scenarios use the exact shipped controller. Historical scenarios retain their original gate-off fixture.
      if(enabled!=='cards')return route.fulfill({contentType:'text/javascript',body:source.replace(gate,gate.replace('true','false'))});
    }
    return route.continue();
  });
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
    for(const query of await p.evaluate(()=>window.__life.catalogReads()))assert.deepEqual(query,{table:'kg_chart_access_feature_catalog',columns:'feature_key,is_active',filter:{column:'feature_key',values:enabled==='cards'?['chart','quiz.words','cards']:['chart','quiz.words']},limit:enabled==='cards'?4:3});
    ++passed;console.log('PASS '+name);
  }catch(error){console.error('FAIL '+name+': '+error.message);console.error((await p.locator('body').innerText()).slice(-5500));console.error('Browser errors: '+JSON.stringify(errors));throw error;}finally{await context.close();}
}

const outcome=(p,s)=>status(p).filter({hasText:s}).waitFor();
const action=p=>panel(p).getByRole('combobox',{name:/^Lifecycle action/});
const review=p=>panel(p).getByRole('button',{name:'Review lifecycle action',exact:true});
const apply=p=>panel(p).getByRole('button',{name:'Apply reviewed lifecycle action',exact:true});
const confirmation=p=>panel(p).getByLabel('I confirm this exact learner lifecycle action.',{exact:true});
const quiz=p=>panel(p).getByLabel('Word quiz (English → Native)',{exact:true});
const revokedEmail='revoked@example.invalid',revokedUid='22000000-0000-4000-8000-000000000003';
async function open(p,target=alice,owner=uid){
 await p.getByRole('button',{name:'Manage learner access',exact:true}).click();
 await outcome(p,'Enter the exact retained learner identity');
 await panel(p).getByLabel('Retained learner email').fill(target);
 await panel(p).getByLabel('Retained Auth UID').fill(owner);
}
async function loaded(p){await read(p).click();await result(p).getByText('Retained learner state',{exact:true}).waitFor();}
async function prepare(p,to='disabled',target=alice,owner=uid){
 await open(p,target,owner);await loaded(p);await action(p).selectOption(to);await review(p).click();await outcome(p,'Lifecycle action reviewed');
}
async function explicit(p){await confirmation(p).check();await apply(p).click();}
async function waitHeld(p){await p.waitForFunction(()=>window.__life.waiting()===1);}
async function release(p){await p.evaluate(()=>window.__life.release());await p.evaluate(()=>new Promise(r=>setTimeout(r,0)));}
try{
 await scenario('gate off unchanged existing admin',async p=>{assert.equal(await p.getByRole('button',{name:'Manage learner access'}).count(),0);assert.deepEqual(await writes(p),[]);},false);
 await scenario('exact disable with separate confirmation and no grant replacement',async p=>{
  await prepare(p);assert.equal(await apply(p).isDisabled(),true);assert.deepEqual(await writes(p),[]);
  assert.match(await result(p).innerText(),/Stored languages: ja/);await explicit(p);await outcome(p,'Lifecycle transition confirmed: disabled at revision 5');
  assert.deepEqual(await writes(p),[{p_uid:uid,p_email:alice,p_expected_revision:4,p_to_state:'disabled',p_languages:null,p_topics:null,p_features:null}]);
  assert.match(await result(p).innerText(),/State: disabled/);assert.equal(await apply(p).count(),0);assert.equal(await read(p).isDisabled(),true);
 });
 await scenario('active directly revoked, retains complete grants',async p=>{
  await prepare(p,'revoked');await explicit(p);await outcome(p,'Lifecycle transition confirmed: revoked at revision 5');
  assert.match(await result(p).innerText(),/Stored languages: ja/);assert.equal((await writes(p))[0].p_features,null);
 });
 await scenario('disabled with held features still permits revoke but never restore',async p=>{
  await open(p,bob,bobUid);await loaded(p);assert.match(await result(p).innerText(),/chart, progress/);
  assert.equal(await action(p).locator('option[value="active"]').count(),0);await action(p).selectOption('revoked');await review(p).click();await explicit(p);
  await outcome(p,'Lifecycle transition confirmed: revoked at revision 6');assert.match(await result(p).innerText(),/chart, progress/);assert.equal((await writes(p))[0].p_features,null);
 });
 await scenario('revoked learner absent from active choices restored with complete selected permissions',async p=>{
  await open(p,revokedEmail,revokedUid);await loaded(p);assert.match(await result(p).innerText(),/State: revoked/);
  assert.equal(await action(p).locator('option[value="disabled"]').count(),0);await action(p).selectOption('active');
  assert.ok(await panel(p).getByLabel('Japanese (ja)',{exact:true}).isChecked());
  await panel(p).getByLabel('Japanese (ja)',{exact:true}).uncheck();await panel(p).getByLabel('Burmese (my)',{exact:true}).check();
  await panel(p).getByLabel('my / animals — Animals',{exact:true}).check();
  assert.equal(await panel(p).getByLabel('Inactive (xx)',{exact:true}).count(),0);await review(p).click();await explicit(p);
  await outcome(p,'Lifecycle transition confirmed: active at revision 7');
  assert.deepEqual(await writes(p),[{p_uid:revokedUid,p_email:revokedEmail,p_expected_revision:6,p_to_state:'active',p_languages:['my'],p_topics:[{language_code:'my',topic_id:'animals'}],p_features:['chart']}]);
  assert.match(await result(p).innerText(),/Stored languages: my/);
 });
 await scenario('unconfirmed retained identity can close',async p=>{
  await p.evaluate(e=>window.__life.patch(e,{identity_verified:false}),alice);await prepare(p);assert.match(await result(p).innerText(),/Current Auth identity verified: No/);
  await explicit(p);await outcome(p,'Lifecycle transition confirmed: disabled at revision 5');
 });
 await scenario('unconfirmed revoked cannot restore',async p=>{
  await p.evaluate(e=>window.__life.patch(e,{identity_verified:false}),revokedEmail);await open(p,revokedEmail,revokedUid);await loaded(p);await outcome(p,'No further lifecycle action available');
  assert.equal(await review(p).count(),0);assert.deepEqual(await writes(p),[]);
 });
 await scenario('terminal closure stays readable without further actions',async p=>{
  await p.evaluate(([e,a])=>window.__life.patch(e,{revision:9007199254740991,last_transition:{actor_id:a,revision:9007199254740991,previous_revision:9007199254740990,from_state:'disabled',to_state:'revoked'}}),[revokedEmail,admin]);
  await open(p,revokedEmail,revokedUid);await loaded(p);await outcome(p,'No further lifecycle action available');
  assert.match(await result(p).innerText(),/9007199254740991/);assert.equal(await review(p).count(),0);
 });
 await scenario('wrong retained identity refused',async p=>{await open(p,alice,bobUid);await read(p).click();await outcome(p,'unavailable or refused');assert.equal(await result(p).isVisible(),false);assert.deepEqual(await writes(p),[]);});
 await scenario('malformed owner response refused',async p=>{await open(p);await p.evaluate(()=>window.__life.fault('wrong-read'));await read(p).click();await outcome(p,'unavailable or refused');assert.equal(await result(p).isVisible(),false);});
 await scenario('action change invalidates exact confirmation',async p=>{await prepare(p);await confirmation(p).check();await action(p).selectOption('revoked');assert.equal(await apply(p).count(),0);assert.deepEqual(await writes(p),[]);});
 await scenario('restore requires one translated lesson per language and re-review',async p=>{
  await prepare(p,'active',revokedEmail,revokedUid);await confirmation(p).check();await panel(p).getByLabel('Burmese (my)',{exact:true}).check();
  assert.equal(await apply(p).count(),0);await review(p).click();await outcome(p,'Select at least one available translated lesson');assert.deepEqual(await writes(p),[]);
 });
 await scenario('disable then restore retains explicitly reviewed quiz and history',async p=>{
  await p.evaluate(e=>window.__life.patch(e,{features:['chart','quiz.words']}),alice);await prepare(p);await explicit(p);await outcome(p,'Lifecycle transition confirmed: disabled at revision 5');
  assert.match(await result(p).innerText(),/Stored features: chart, quiz.words/);assert.equal((await writes(p))[0].p_features,null);
  await panel(p).getByRole('button',{name:'Close',exact:true}).click();await prepare(p,'active');assert.equal(await quiz(p).isChecked(),true);assert.match(await result(p).innerText(),/Restore features: chart, quiz.words/);
  assert.equal((await writes(p)).length,1);await explicit(p);await outcome(p,'Lifecycle transition confirmed: active at revision 6');assert.deepEqual((await writes(p))[1].p_features,['chart','quiz.words']);
  assert.match(await result(p).innerText(),/Stored features: chart, quiz.words/);
 });
 await scenario('restoration optional quiz is never added by default',async p=>{
  await prepare(p,'active',revokedEmail,revokedUid);assert.equal(await quiz(p).isChecked(),false);assert.match(await result(p).innerText(),/Restore features: chart\n/);
  await quiz(p).check();assert.equal(await apply(p).count(),0);await review(p).click();assert.match(await result(p).innerText(),/Restore features: chart, quiz.words/);
  assert.equal(await apply(p).isDisabled(),true);assert.deepEqual(await writes(p),[]);await explicit(p);await outcome(p,'Lifecycle transition confirmed: active at revision 7');assert.deepEqual((await writes(p))[0].p_features,['chart','quiz.words']);
 });
 await scenario('reviewed quiz retention can be explicitly changed to Chart-only',async p=>{
  await p.evaluate(e=>window.__life.patch(e,{features:['chart','quiz.words']}),revokedEmail);await prepare(p,'active',revokedEmail,revokedUid);await confirmation(p).check();await quiz(p).uncheck();
  assert.equal(await apply(p).count(),0);assert.deepEqual(await writes(p),[]);await review(p).click();assert.equal(await confirmation(p).isChecked(),false);assert.match(await result(p).innerText(),/Restore features: chart\n/);
  await explicit(p);await outcome(p,'Lifecycle transition confirmed: active at revision 7');assert.deepEqual((await writes(p))[0].p_features,['chart']);
 });
 for(const [name,catalog] of [
  ['inactive optional quiz',{data:[{feature_key:'chart',is_active:true},{feature_key:'quiz.words',is_active:false}],error:null}],
  ['failed optional catalog',{data:null,error:{code:'42501'}}]
 ])await scenario(name+' permits only reviewed Chart-only restoration',async p=>{
  await p.evaluate(([e,c])=>{window.__life.patch(e,{features:['chart','quiz.words']});window.__life.catalog(c);},[revokedEmail,catalog]);await prepare(p,'active',revokedEmail,revokedUid);
  assert.match(await result(p).innerText(),/Stored features: chart, quiz.words/);assert.equal(await quiz(p).count(),0);assert.match(await result(p).innerText(),/will remove Word quiz access and retain Chart only/);
  assert.match(await result(p).innerText(),/Restore features: chart\n/);assert.equal(await apply(p).isDisabled(),true);assert.deepEqual(await writes(p),[]);
  await explicit(p);await outcome(p,'Lifecycle transition confirmed: active at revision 7');assert.deepEqual((await writes(p))[0].p_features,['chart']);
 });
 for(const to of ['disabled','revoked'])await scenario('catalog failure preserves quiz grants on '+to,async p=>{
  await p.evaluate(e=>{window.__life.patch(e,{features:['chart','quiz.words']});window.__life.catalog({data:null,error:{code:'42501'}});},alice);
  await prepare(p,to);assert.match(await result(p).innerText(),/Stored grants and learner history: Retain; no replacement/);await explicit(p);await outcome(p,'Lifecycle transition confirmed: '+to+' at revision 5');
  assert.equal((await writes(p))[0].p_features,null);assert.match(await result(p).innerText(),/Stored features: chart, quiz.words/);
 });
 await scenario('successful catalog denying Chart withholds restore',async p=>{
  await p.evaluate(()=>window.__life.catalog({data:[{feature_key:'chart',is_active:false},{feature_key:'quiz.words',is_active:true}],error:null}));await open(p,revokedEmail,revokedUid);await loaded(p);
  await outcome(p,'No further lifecycle action available');assert.match(await result(p).innerText(),/Chart is unavailable/);assert.equal(await review(p).count(),0);assert.deepEqual(await writes(p),[]);
 });
 await scenario('quiz restore feature mismatch cannot confirm success',async p=>{
  await p.evaluate(e=>window.__life.patch(e,{features:['chart','quiz.words']}),revokedEmail);await prepare(p,'active',revokedEmail,revokedUid);await p.evaluate(()=>window.__life.fault('wrong-features'));await explicit(p);
  await outcome(p,'Lifecycle outcome unconfirmed');assert.equal((await writes(p)).length,1);assert.equal(await apply(p).isDisabled(),true);
 });
 await scenario('active closure and its confirmation never request optional catalog',async p=>{
  await p.evaluate(e=>{window.__life.patch(e,{features:['chart','quiz.words']});window.__life.hold('catalog');},alice);await prepare(p);await explicit(p);await outcome(p,'Lifecycle transition confirmed: disabled at revision 5');
  assert.equal(await p.evaluate(()=>window.__life.catalogReads().length),0);assert.equal(await p.evaluate(()=>window.__life.waiting()),0);assert.match(await result(p).innerText(),/Stored features: chart, quiz.words/);
 });
 await scenario('pending restoration catalog times out and late reply cannot re-add quiz',async p=>{
  await p.evaluate(e=>{window.__life.patch(e,{features:['chart','quiz.words']});window.__life.hold('catalog');},revokedEmail);await open(p,revokedEmail,revokedUid);await read(p).click();await waitHeld(p);
  await result(p).getByText('Retained learner state',{exact:true}).waitFor();assert.match(await result(p).innerText(),/Could not be verified/);await action(p).selectOption('active');
  assert.equal(await quiz(p).count(),0);assert.match(await result(p).innerText(),/Stored features: chart, quiz.words/);await review(p).click();assert.match(await result(p).innerText(),/Restore features: chart\n/);assert.equal(await apply(p).isDisabled(),true);
  await release(p);assert.equal(await quiz(p).count(),0);assert.equal(await confirmation(p).isChecked(),false);assert.deepEqual(await writes(p),[]);
  await explicit(p);await outcome(p,'Lifecycle transition confirmed: active at revision 7');assert.deepEqual((await writes(p))[0].p_features,['chart']);assert.equal(await p.evaluate(()=>window.__life.catalogReads().length),1);
 });
 await scenario('disabled can revoke after catalog timeout without awaiting pending reply',async p=>{
  await p.evaluate(([e,a])=>{window.__life.patch(e,{state:'disabled',revision:5,features:['chart','quiz.words'],last_transition:{actor_id:a,revision:5,previous_revision:4,from_state:'active',to_state:'disabled'}});window.__life.hold('catalog');},[alice,admin]);
  await open(p);await read(p).click();await waitHeld(p);await result(p).getByText('Retained learner state',{exact:true}).waitFor();await action(p).selectOption('revoked');await review(p).click();await explicit(p);
  await outcome(p,'Lifecycle transition confirmed: revoked at revision 6');assert.equal(await p.evaluate(()=>window.__life.catalogReads().length),1);assert.equal(await p.evaluate(()=>window.__life.waiting()),1);
  assert.equal((await writes(p))[0].p_features,null);assert.match(await result(p).innerText(),/Stored features: chart, quiz.words/);await release(p);assert.equal(await apply(p).count(),0);await outcome(p,'Lifecycle transition confirmed: revoked at revision 6');
 });
 for(const [fault,message] of [['stale','Server rejected'],['lost','Current state and audit match, but exact acknowledgement is unconfirmed'],['wrong-ack','Current state and audit match, but exact acknowledgement is unconfirmed'],['wrong-audit','Lifecycle outcome unconfirmed'],['newer','newer revision exists'],['readback-fail','Lifecycle outcome unconfirmed']])
  await scenario(fault+' cannot report success',async p=>{await prepare(p);await p.evaluate(f=>window.__life.fault(f),fault);await explicit(p);await outcome(p,message);assert.equal((await writes(p)).length,1);assert.equal(await apply(p).isDisabled(),true);});
 await scenario('silent Auth mismatch before dispatch clears target',async p=>{await prepare(p);await p.evaluate(()=>window.__life.wrongUser());await explicit(p);await outcome(p,'verification failed before dispatch');assert.deepEqual(await writes(p),[]);assert.equal(await result(p).isVisible(),false);});
 await scenario('silent Auth mismatch after dispatch clears target',async p=>{await prepare(p);await p.evaluate(()=>window.__life.fault('wrong-actor'));await explicit(p);await outcome(p,'verification failed after dispatch');assert.equal(await result(p).isVisible(),false);assert.equal((await writes(p)).length,1);});
 await scenario('held read account A-B-A invalidates result',async p=>{await open(p);await p.evaluate(()=>window.__life.hold('read'));await read(p).click();await waitHeld(p);await p.evaluate(([a,b])=>{window.__admin.actor(b);window.__admin.actor(a);},[admin,other]);await release(p);await outcome(p,'Authentication changed');assert.equal(await result(p).isVisible(),false);});
 await scenario('held feature catalog account A-B-A invalidates result',async p=>{await open(p,revokedEmail,revokedUid);await p.evaluate(()=>window.__life.hold('catalog'));await read(p).click();await waitHeld(p);await p.evaluate(([a,b])=>{window.__admin.actor(b);window.__admin.actor(a);},[admin,other]);await release(p);await outcome(p,'Authentication changed');assert.equal(await result(p).isVisible(),false);assert.deepEqual(await writes(p),[]);});
 await scenario('offline after dispatch invalidates result',async p=>{await prepare(p);await p.evaluate(()=>window.__life.hold('write'));await explicit(p);await waitHeld(p);await p.evaluate(()=>window.__admin.online(false));await release(p);await outcome(p,'Connection lost after lifecycle attempt');assert.equal(await result(p).isVisible(),false);assert.equal((await writes(p)).length,1);});
 await scenario('close while dispatched cannot revive view',async p=>{await prepare(p);await p.evaluate(()=>window.__life.hold('write'));await explicit(p);await waitHeld(p);await panel(p).getByRole('button',{name:'Close',exact:true}).click();await release(p);assert.equal(await panel(p).count(),0);assert.equal(await p.evaluate(()=>window.__admin.subscribers()),0);});
 await scenario('Cards restoration is explicit and preserves other features',async p=>{
  await p.evaluate(([e])=>{window.__life.patch(e,{features:['chart','quiz.words']});window.__life.catalog({data:['chart','quiz.words','cards'].map(feature_key=>({feature_key,is_active:true})),error:null});},[revokedEmail]);
  await prepare(p,'active',revokedEmail,revokedUid);
  const cards=panel(p).getByLabel('Cards (session-only practice)',{exact:true});
  assert.equal(await cards.isChecked(),false);assert.equal(await quiz(p).isChecked(),true);
  await cards.check();assert.equal(await apply(p).count(),0);
  await review(p).click();assert.match(await result(p).innerText(),/Restore features: cards, chart, quiz.words/);
  assert.deepEqual(await writes(p),[]);await explicit(p);await outcome(p,'Lifecycle transition confirmed: active at revision 7');
  assert.deepEqual((await writes(p))[0].p_features,['cards','chart','quiz.words']);
 },'cards');
 await scenario('Cards-bearing account can always close without catalog',async p=>{
  await p.evaluate(e=>{window.__life.patch(e,{features:['cards','chart']});window.__life.hold('catalog');},alice);
  await prepare(p);await explicit(p);await outcome(p,'Lifecycle transition confirmed: disabled at revision 5');
  assert.equal((await writes(p))[0].p_features,null);
  assert.equal(await p.evaluate(()=>window.__life.catalogReads().length),0);
  assert.match(await result(p).innerText(),/Stored features: cards, chart/);
 },'cards');
 console.log('OL2_LIFECYCLE_BROWSER_PASS '+passed);
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
