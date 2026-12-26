// Actual administrator page, same fictional base auth/table fixture used by F2E2g.
// Only the new enrollment gate is flipped in served fixture HTML. No external network.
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
const gate='const KG_OLR1B_ENROLLMENT_ENABLED = false;';
const realId="const ADMIN_USER_ID='d469efb7-f9e1-4b49-8b14-75a42b4d22e0';";
const cdn='<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>';
for(const anchor of [gate,realId,cdn])assert.equal(source.split(anchor).length,2);
const html=source.replace(cdn,'<script src="/fixture.js"></script>').replace(realId,"const ADMIN_USER_ID='"+admin+"';");
const older=await readFile('tools/tests/u4b2b3d-admin-ui-browser.mjs','utf8');
const start=older.indexOf('function installFixture(){'),end=older.indexOf('\n\nconst assets=',start);
assert.ok(start>=0&&end>start,'Reviewed fictional Auth fixture boundary');
function extendFixture(){
 const actor='11000000-0000-4000-8000-000000000001',other='11000000-0000-4000-8000-000000000099';
 const uid='22000000-0000-4000-8000-000000000011',email='fresh@example.invalid',digest='a'.repeat(64);
 const clone=v=>JSON.parse(JSON.stringify(v)),calls=[],records={},pending=[];
 let fault='',held='',silent=null,wrongUser=false;
 const denied=code=>new Response(JSON.stringify({code}),{status:code==='42501'?403:400,headers:{'Content-Type':'application/json'}});
 const ok=data=>new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
 window.__admin.tables({
  kg_chart_languages:[{code:'ja',name_english:'Japanese',is_active:true,sort_order:1},{code:'my',name_english:'Burmese',is_active:true,sort_order:2},{code:'xx',name_english:'Inactive',is_active:false}],
  kg_chart_topics:[{id:'food',icon:'🍎',is_hidden:false},{id:'animals',icon:'🐈',is_hidden:false},{id:'hidden',is_hidden:true}],
  kg_chart_topic_translations:[{topic_id:'food',language_code:'ja',title_native:'Food'},{topic_id:'animals',language_code:'my',title_native:'Animals'},{topic_id:'hidden',language_code:'ja',title_native:'Hidden'}],
  kg_chart_access_feature_catalog:[{feature_key:'chart',family:'navigation',label:'Chart',is_active:true,sort_order:1}]
 });
 const create=window.supabase.createClient;
 window.supabase.createClient=()=>{
  const client=create(),getSession=client.auth.getSession,getUser=client.auth.getUser;
  client.auth.getSession=async()=>{const r=await getSession(),s=r?.data?.session;if(!s)return r;const id=silent||s.user.id;return {...r,data:{session:{...s,user:{id},access_token:'fictional-'+id}}};};
  client.auth.getUser=async token=>{
   if(wrongUser){wrongUser=false;return {data:{user:{id:other}},error:null};}
   const r=await getUser(),id=silent||r?.data?.user?.id;
   return token&&token!=='fictional-'+id?{data:{user:null},error:{code:'42501'}}:{...r,data:{user:id?{id}:null}};
  };
  return client;
 };
 const originalFetch=window.fetch.bind(window);
 window.fetch=async(url,init)=>{
  const op=String(url).split('/rest/v1/rpc/')[1];
  if(!op)return originalFetch(url,init);
  if(!['kg_chart_olr1a_review_new_learner','kg_chart_olr1a_enroll_new_learner','kg_chart_ol2_admin_lifecycle_state'].includes(op))throw Error('Unexpected RPC');
  const kind=op.includes('review_new')?'review':op.includes('enroll_new')?'enroll':'state',args=JSON.parse(init.body),id=String(init.headers.Authorization).replace(/^Bearer fictional-/,'');
  calls.push({kind,op,id,args:clone(args),method:init.method,cache:init.cache,credentials:init.credentials,redirect:init.redirect,profile:init.headers['Content-Profile'],referrerPolicy:init.referrerPolicy,hasSignal:init.signal instanceof AbortSignal});
  const state=window.__admin.snapshot();
  let response;
  if(id!==actor||state.actor!==actor||!state.isAdmin||silent)response=denied('42501');
  else if(args.p_uid!==uid||args.p_email!==email)response=denied('42501');
  else if(kind==='review'){
   const d={contract:1,actor_id:actor,uid,email,expected_revision:0,review_digest:digest,feature:'chart'};
   if(records[email]||fault==='review-deny')response=denied('42501');
   else{if(fault==='review-actor')d.actor_id=other;if(fault==='review-extra')d.raw_history=[];if(fault==='review-email')d.email='other@example.invalid';response=ok(d);}
   if(fault.startsWith('review-'))fault='';
  }else if(kind==='enroll'){
   if(records[email]||fault==='reject'||fault==='gateway-conflict'){const code=fault==='gateway-conflict'?'PT409':'40001';fault='';response=denied(code);}
   else if(args.p_expected_revision!==0||args.p_review_digest!==digest||!args.p_review_reference||!args.p_languages?.length||
     !args.p_topics?.length||Object.keys(args).sort().join(',')!=='p_email,p_expected_revision,p_languages,p_review_digest,p_review_reference,p_topics,p_uid')response=denied('22023');
   else{
    records[email]={contract:1,actor_id:actor,uid,email,mode:'restricted',state:'active',revision:1,
     languages:clone(args.p_languages),topics:clone(args.p_topics),features:['chart'],available_languages:[],available_topics:[],
     identity_verified:true,restore_available:false,last_transition:{actor_id:actor,revision:1,previous_revision:0,from_state:'unbound',to_state:'active'}};
    const a={contract:1,actor_id:actor,uid,email,mode:'restricted',state:'active',revision:1,review_digest:digest};
    if(fault==='lost'){fault='';throw Error('Fictional committed enrollment with lost reply');}
    if(fault==='wrong-ack'){a.review_digest='b'.repeat(64);fault='';}
    if(fault==='extra-ack'){a.extra=true;fault='';}
    if(fault==='wrong-actor'){a.actor_id=other;fault='';}
    if(fault==='newer'){records[email].revision=2;fault='';}
    if(fault==='wrong-scope'){records[email].languages=['my'];records[email].topics=[{language_code:'my',topic_id:'animals'}];fault='';}
    if(fault==='auth-after'){wrongUser=true;fault='';}
    response=ok(a);
   }
  }else{
   if(!records[email]||fault==='read-deny'){fault='';response=denied('42501');}
   else{const d=clone(records[email]);if(fault==='wrong-audit'){d.last_transition.actor_id=other;fault='';}
    if(fault==='read-extra'){d.extra=true;fault='';}response=ok(d);}
  }
  if(held===kind){held='';return new Promise(resolve=>pending.push(()=>resolve(response)));}
  return response;
 };
 window.__enroll={calls:()=>clone(calls),rows:()=>clone(records),fault:x=>{fault=x;},hold:x=>{held=x;},
  waiting:()=>pending.length,release:()=>pending.shift()?.(),silent:id=>{silent=id;},wrongUser:()=>{wrongUser=true;}};
}
const assets=new Map([['/fixture.js',older.slice(start,end)+'\ninstallFixture();\n('+extendFixture.toString()+')();']]);
for(const name of ['kg-shared.js','kg-admin-access-core.js','kg-admin-access-ui.js','kg-admin-path-controls.js','kg-admin-path-ui.js','kg-ol2-publication-review.js','kg-ol2-initial-publication.js','kg-ol2-managed-replacement.js','kg-ol2-lifecycle.js','kg-olr1b-enrollment.js'])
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
const fresh='fresh@example.invalid',freshUid='22000000-0000-4000-8000-000000000011';
const panel=p=>p.locator('[data-olr1b-enrollment]'),result=p=>panel(p).locator('[data-enroll-result]'),status=p=>panel(p).locator('[data-enroll-status]');
const review=p=>panel(p).getByRole('button',{name:'Prepare enrollment review',exact:true});
const apply=p=>panel(p).getByRole('button',{name:'Enroll reviewed learner',exact:true});
const recover=p=>panel(p).getByRole('button',{name:'Read current learner state',exact:true});
const confirm=p=>panel(p).getByLabel('I confirm this exact new learner, independent identity review, and complete Chart-only selection.',{exact:true});
const calls=p=>p.evaluate(()=>window.__enroll.calls()),writes=async p=>(await calls(p)).filter(x=>x.kind==='enroll');
const outcome=(p,s)=>status(p).filter({hasText:s}).waitFor();
async function scenario(name,run,enabled=true){
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
 await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort('blockedbyclient'));
 const p=await context.newPage(),errors=[];p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));
 try{
  await p.goto(origin+'/kg-chart-admin.html'+(enabled?'?enabled=1':''));
  await p.locator('#badge-topics').getByText('3',{exact:true}).waitFor();
  if(!await p.locator('#sidebar').evaluate(el=>el.classList.contains('open')))await p.evaluate(()=>toggleSidebar());
  await p.locator('.nav-item[data-page="access"]').click();
  await run(p);
  assert.deepEqual(errors,[]);
  const db=await p.evaluate(()=>window.__admin.snapshot());
  assert.deepEqual(db.raw,[]);assert.deepEqual(db.mutations,[]);
  assert.deepEqual(db.history,{answers:['old-answer'],ratings:['old-rating'],completions:['old-completion']});
  ++passed;console.log('PASS '+name);
 }catch(error){console.error('FAIL '+name+': '+error.message);console.error((await p.locator('body').innerText()).slice(-5000));console.error('Browser errors: '+JSON.stringify(errors));throw error;}finally{await context.close();}
}
async function open(p){
 await p.getByRole('button',{name:'Enroll new restricted learner',exact:true}).click();
 await outcome(p,'Enter the exact confirmed new learner identity');
}
async function fill(p){
 await panel(p).getByLabel('Confirmed learner email',{exact:true}).fill(fresh);
 await panel(p).getByLabel('Confirmed Auth UID',{exact:true}).fill(freshUid);
 await panel(p).getByLabel('Independent identity and ownership-review reference',{exact:true}).fill('Fictional review');
}
async function choose(p,language='ja'){
 await panel(p).getByLabel(language==='ja'?'Japanese (ja)':'Burmese (my)',{exact:true}).check();
 await panel(p).getByLabel(language==='ja'?'ja / food — Food':'my / animals — Animals',{exact:true}).check();
}
async function prepare(p,language='ja'){await open(p);await fill(p);await choose(p,language);await review(p).click();await outcome(p,'Review prepared.');}
async function explicit(p){await confirm(p).check();await apply(p).click();}
async function held(p){await p.waitForFunction(()=>window.__enroll.waiting()===1);}
async function release(p){await p.evaluate(()=>window.__enroll.release());await p.evaluate(()=>new Promise(r=>setTimeout(r,0)));}
async function close(p){await panel(p).getByRole('button',{name:'Close',exact:true}).click();}
try{
 await scenario('source gate off leaves existing admin unchanged',async p=>{assert.equal(await p.getByRole('button',{name:'Enroll new restricted learner'}).count(),0);assert.deepEqual(await calls(p),[]);},false);
 await scenario('explicit selected language enrollment with strict pinned transport and receipt + state',async p=>{
  await prepare(p);assert.equal(await apply(p).isDisabled(),true);assert.equal((await writes(p)).length,0);
  assert.equal(await panel(p).getByLabel('Inactive (xx)',{exact:true}).count(),0);assert.equal(await panel(p).getByLabel(/hidden/i).count(),0);
  assert.match(await result(p).innerText(),/Selected languages: ja/);
  await explicit(p);await outcome(p,'Enrollment confirmed: restricted, active, revision 1');
  const c=await calls(p);assert.deepEqual(c.map(x=>x.kind),['review','enroll','state']);
  assert.deepEqual(c[1].args,{p_uid:freshUid,p_email:fresh,p_review_reference:'Fictional review',p_languages:['ja'],p_topics:[{language_code:'ja',topic_id:'food'}],p_review_digest:'a'.repeat(64),p_expected_revision:0});
  for(const x of c){assert.equal(x.id,admin);assert.equal(x.method,'POST');assert.equal(x.cache,'no-store');assert.equal(x.credentials,'omit');assert.equal(x.redirect,'error');assert.equal(x.profile,'public');assert.equal(x.referrerPolicy,'no-referrer');assert.equal(x.hasSignal,true);}
  assert.equal(await apply(p).count(),0);assert.equal(await review(p).isDisabled(),true);assert.match(await result(p).innerText(),/Stored languages: ja/);
  assert.ok(await panel(p).evaluate(el=>el.scrollWidth<=el.clientWidth+2),'mobile enrollment panel overflow');
 });
 await scenario('Burmese selection, no automatic language/lesson grants',async p=>{
  await prepare(p,'my');await explicit(p);await outcome(p,'Enrollment confirmed: restricted');assert.deepEqual((await writes(p))[0].args.p_languages,['my']);assert.deepEqual((await writes(p))[0].args.p_topics,[{language_code:'my',topic_id:'animals'}]);
 });
 await scenario('missing lesson per selected language is refused locally',async p=>{
  await open(p);await fill(p);await choose(p);await panel(p).getByLabel('Burmese (my)',{exact:true}).check();await review(p).click();
  await outcome(p,'Select at least one available translated lesson');assert.deepEqual(await calls(p),[]);
 });
 await scenario('selection change invalidates displayed review',async p=>{
  await prepare(p);await confirm(p).check();await panel(p).getByLabel('Japanese (ja)',{exact:true}).uncheck();assert.equal(await apply(p).count(),0);assert.equal((await writes(p)).length,0);
 });
 await scenario('silent DOM edit invalidates confirmation before dispatch',async p=>{
  await prepare(p);await confirm(p).check();await panel(p).locator('[data-enroll-reference]').evaluate(el=>el.value='Changed without event');await apply(p).click();await outcome(p,'Inputs changed');assert.equal((await writes(p)).length,0);
 });
 for(const fault of ['review-deny','review-actor','review-extra','review-email'])await scenario(fault+' review cannot enable enrollment',async p=>{
  await open(p);await fill(p);await choose(p);await p.evaluate(f=>window.__enroll.fault(f),fault);await review(p).click();await outcome(p,'New learner review unavailable or refused');
  assert.equal(await apply(p).count(),0);assert.equal((await writes(p)).length,0);
 });
 for(const [fault,message] of [['reject','Server rejected enrollment'],['gateway-conflict','Server rejected enrollment'],['lost','Current restricted state matches, but exact enrollment receipt is unconfirmed'],['wrong-ack','Current restricted state matches, but exact enrollment receipt is unconfirmed'],['extra-ack','Current restricted state matches, but exact enrollment receipt is unconfirmed'],['wrong-actor','Current restricted state matches, but exact enrollment receipt is unconfirmed'],['newer','Enrollment outcome or current scope unconfirmed'],['wrong-scope','Enrollment outcome or current scope unconfirmed'],['read-deny','Enrollment outcome or current scope unconfirmed'],['wrong-audit','Enrollment outcome or current scope unconfirmed'],['read-extra','Enrollment outcome or current scope unconfirmed']])
 await scenario(fault+' never invents success or retries',async p=>{
  await prepare(p);await p.evaluate(f=>window.__enroll.fault(f),fault);await explicit(p);await outcome(p,message);
  assert.equal((await writes(p)).length,1);assert.equal(await review(p).isDisabled(),true);
  if(await apply(p).count())assert.equal(await apply(p).isDisabled(),true);
 });
 await scenario('lost reply recovery after closing uses only retained read and no fabricated receipt',async p=>{
  await prepare(p);await p.evaluate(()=>window.__enroll.fault('lost'));await explicit(p);await outcome(p,'exact enrollment receipt is unconfirmed');
  await close(p);await open(p);await fill(p);await recover(p).click();await outcome(p,'Authoritative current state observed');
  assert.match(await result(p).innerText(),/Current retained learner state — read only/);assert.equal(await review(p).isDisabled(),true);assert.equal((await writes(p)).length,1);
 });
 await scenario('unavailable recovery does not prove no commit',async p=>{
  await open(p);await fill(p);await recover(p).click();await outcome(p,'This does not prove that no enrollment was committed');assert.equal((await writes(p)).length,0);
 });
 await scenario('silent administrator change before dispatch',async p=>{
  await prepare(p);await p.evaluate(id=>window.__enroll.silent(id),other);await explicit(p);await outcome(p,'before dispatch');assert.equal((await writes(p)).length,0);assert.equal(await result(p).isVisible(),false);
 });
 await scenario('administrator mismatch after dispatch does not read back or claim success',async p=>{
  await prepare(p);await p.evaluate(()=>window.__enroll.fault('auth-after'));await explicit(p);await outcome(p,'after dispatch');
  assert.equal((await writes(p)).length,1);assert.equal((await calls(p)).filter(x=>x.kind==='state').length,0);assert.equal(await result(p).isVisible(),false);
 });
 await scenario('held review invalidated by account A-B-A',async p=>{
  await open(p);await fill(p);await choose(p);await p.evaluate(()=>window.__enroll.hold('review'));await review(p).click();await held(p);
  await p.evaluate(([a,b])=>{window.__admin.actor(b);window.__admin.actor(a);},[admin,other]);await release(p);await outcome(p,'Authentication changed');assert.equal(await result(p).isVisible(),false);assert.equal((await writes(p)).length,0);
 });
 for(const transition of ['offline','hidden','close','navigate','auth'])await scenario('held enrollment interrupted by '+transition,async p=>{
  await prepare(p);await p.evaluate(()=>window.__enroll.hold('enroll'));await explicit(p);await held(p);
  if(transition==='offline')await p.evaluate(()=>window.__admin.online(false));
  if(transition==='hidden')await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});
  if(transition==='auth')await p.evaluate(id=>window.__admin.actor(id),other);
  if(transition==='close')await close(p);
  if(transition==='navigate'){await p.evaluate(()=>document.querySelector('.nav-item[data-page="languages"]').click());}
  await release(p);
  if(['close','navigate'].includes(transition)){assert.equal(await panel(p).count(),0);assert.equal(await p.evaluate(()=>window.__admin.subscribers()),0);}
  else{await outcome(p,'after enrollment dispatch');assert.equal(await result(p).isVisible(),false);}
  assert.equal((await writes(p)).length,1);assert.equal((await calls(p)).filter(x=>x.kind==='state').length,0);
 });
 await scenario('synchronous double click dispatches only once',async p=>{
  await prepare(p);await confirm(p).check();await apply(p).evaluate(b=>{b.click();b.click();});await outcome(p,'Enrollment confirmed: restricted');assert.equal((await writes(p)).length,1);
 });
 console.log('OLR1B_ADMIN_ENROLLMENT_BROWSER_PASS '+passed);
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
