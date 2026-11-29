// Actual admin HTML and production helpers against fictional browser/RPC data.
// No hosted service, real account, production mutation or installed PWA is used.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {chromium} from 'playwright';

const admin='11000000-0000-4000-8000-000000000001',other='11000000-0000-4000-8000-000000000099';
const alice='alice@example.invalid',bob='bob@example.invalid';
const longEmail='learner.name.with.a.very.long.email.address@example.invalid';
const source=await readFile('kg-chart-admin.html','utf8');
const gate='const KG_ADMIN_PATH_CONTROLS_ENABLED = false;';
assert.equal(source.split(gate).length,2,'The production gate is exactly source-disabled');
const realId="const ADMIN_USER_ID='d469efb7-f9e1-4b49-8b14-75a42b4d22e0';";
assert.equal(source.split(realId).length,2,'Only the fixture admin identity is substituted');
const cdn='<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>';
assert.equal(source.split(cdn).length,2,'Replace only the external client boundary');
const html=source.replace(cdn,'<script src="/fixture.js"></script>').replace(realId,`const ADMIN_USER_ID='${admin}';`);

function installFixture(){
  const key='__kg_admin_path_fictional_database__',actor='11000000-0000-4000-8000-000000000001';
  const clone=value=>JSON.parse(JSON.stringify(value));
  const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?
    Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
  const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
  const target=(email,n)=>({email,owner:'22000000-0000-4000-8000-'+String(n).padStart(12,'0'),revision:17,
    mode:'restricted',languages:['my'],topics:['food','animals'],manual:{my:[],ja:['animals'],xx:['retired-topic'],'*':[]},resets:{},
    level:{level:2,unlocked:3,version:4,admin_cutoff_at:null}});
  let db=JSON.parse(localStorage.getItem(key)||'null')||{actor,isAdmin:true,online:true,requests:[],mutations:[],raw:[],faults:[],receipts:{},
    targets:{'alice@example.invalid':target('alice@example.invalid',1),'bob@example.invalid':target('bob@example.invalid',2),
      'learner.name.with.a.very.long.email.address@example.invalid':target('learner.name.with.a.very.long.email.address@example.invalid',3)},
    bypass:{enabled:false,version:5},serial:0,history:{answers:['old-answer'],ratings:['old-rating'],completions:['old-completion']}};
  const persist=()=>localStorage.setItem(key,JSON.stringify(db));persist();
  // RPCs are fictional and loopback-only. Model their connectivity explicitly:
  // Docker --network none otherwise makes Chromium's host hint report offline.
  // The production online guard remains active and is exercised below.
  Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>db.online!==false});
  const listeners=new Set(),holds=[],waiting=new Map();let serial=0;
  const boundary=(name,value)=>{
    const i=holds.indexOf(name);if(i<0)return Promise.resolve(value);holds.splice(i,1);
    return new Promise((resolve,reject)=>waiting.set(++serial,{name,resolve,reject,value}));
  };
  const denied=(code='42501')=>({data:null,error:{code,message:'Fictional denied request'}});
  const snapshot=(email,lang)=>{
    const t=db.targets[email];if(!t)return null;
    const allowed=lang==='*'||t.languages.includes(lang),manual=t.manual[lang]||[],topics=allowed?t.topics:[];
    const reset=[t.resets[lang],...(lang==='*'?Object.values(t.resets):[t.resets['*']])].filter(Boolean).sort().at(-1)||null;
    return {actor_id:actor,owner_id:t.owner,email,mode:t.mode,permission_revision:t.revision,language_code:lang,
      language_allowed:allowed,allowed_topics:topics,manual_unlocks:manual,
      applicable_unlocks:allowed?[...new Set([...manual,...(lang==='*'?[]:t.manual['*'])])].filter(x=>topics.includes(x)):[],
      reset_at:reset,level:allowed&&lang!=='*'?clone(t.level):null};
  };
  const stamp=()=>`2026-11-29T10:00:00.${String(++db.serial).padStart(6,'0')}+00:00`;
  function mutate(args){
    const old=db.receipts[args.p_event_id];
    if(old){if(!same(old.args,args))return denied('23505');return {data:{...clone(old.receipt),replayed:true},error:null};}
    const operation=args.p_operation,changes=args.p_changes,results=[];
    if(operation==='admin_bypass'){
      const change=changes[0];if(change.expected_version!==db.bypass.version)return denied('40001');
      const before=clone(db.bypass),changed=before.enabled!==change.enabled;
      db.bypass={enabled:change.enabled,version:before.version+(changed?1:0)};
      results.push({changed,before,after:clone(db.bypass)});
    }else{
      const change=changes[0],t=Object.values(db.targets).find(t=>t.owner===change.owner_id);
      if(!t||t.mode!=='restricted')return denied();
      if(t.revision!==change.expected_revision)return denied('40001');
      const lang=change.language_code,baseline=snapshot(t.email,lang);let before,after,changed;
      if(operation==='manual_unlock'){
        if(change.enabled&&!baseline.allowed_topics.includes(change.topic_id))return denied();
        before={enabled:baseline.manual_unlocks.includes(change.topic_id)};after={enabled:change.enabled};changed=before.enabled!==after.enabled;
        t.manual[lang]=change.enabled?[...new Set([...baseline.manual_unlocks,change.topic_id])]:baseline.manual_unlocks.filter(x=>x!==change.topic_id);
      }else if(operation==='path_reset'){
        if(!baseline.language_allowed)return denied();before={reset_at:baseline.reset_at};after={reset_at:stamp()};changed=true;t.resets[lang]=after.reset_at;
      }else if(operation==='level_override'){
        if(!baseline.language_allowed||lang==='*')return denied();
        if(change.expected_level_version!==t.level.version)return denied('40001');
        before=clone(t.level);changed=before.unlocked!==change.unlocked;
        after={level:Math.min(before.level,change.unlocked),unlocked:change.unlocked,version:before.version+(changed?1:0),
          admin_cutoff_at:change.unlocked<before.unlocked?stamp():before.admin_cutoff_at};t.level=after;
      }else throw Error('Unexpected fictional operation');
      t.revision+=changed?1:0;
      results.push({owner_id:t.owner,language_code:lang,topic_id:change.topic_id??null,changed,
        previous_revision:change.expected_revision,permission_revision:t.revision,before,after});
    }
    const receipt={event_id:args.p_event_id,operation,results,replayed:false};
    db.receipts[args.p_event_id]={args:clone(args),receipt:clone(receipt)};persist();return {data:receipt,error:null};
  }
  const tables=()=>({
    kg_chart_languages:[{code:'my',name_english:'Burmese',is_active:true,sort_order:1},{code:'ja',name_english:'Japanese',is_active:false,sort_order:2}],
    kg_chart_topics:[{id:'food',icon:'🍎',sort_order:1},{id:'animals',icon:'🐈',sort_order:2}],
    kg_chart_users:[{email:'alice@example.invalid',name:'Alice',role:'operator'},{email:'bob@example.invalid',name:'Bob',role:'operator'},
      {email:'learner.name.with.a.very.long.email.address@example.invalid',name:'Long email learner',role:'operator'},
      {email:'admin@example.invalid',name:'Administrator',role:'admin'}],
    kg_chart_topic_translations:[{topic_id:'food',language_code:'my',title_native:'Food'},{topic_id:'animals',language_code:'my',title_native:'Animals'}],
    kg_chart_user_levels:Object.values(db.targets).map(t=>({email:t.email,language_code:'my',...t.level})),
    kg_chart_topic_unlocks:[{email:'alice@example.invalid',language_code:'xx',topic_id:'retired-topic'}],kg_chart_settings:[{key:'admin_bypass_lock',value:db.bypass.enabled}],
    kg_chart_vocabulary:[],kg_chart_vocabulary_translations:[],kg_chart_quiz_sessions:[],kg_chart_flags:[],kg_chart_sentences:[],kg_chart_reviews:[],
    ...(db.tableOverrides||{})
  });
  const client={
    auth:{getSession:()=>boundary('session',{data:{session:db.actor?{user:{id:db.actor}}:null},error:null}),
      getUser:()=>boundary('user',{data:{user:db.actor?{id:db.actor}:null},error:null}),
      onAuthStateChange:callback=>{listeners.add(callback);return {data:{subscription:{unsubscribe:()=>listeners.delete(callback)}}};}},
    from(table){
      let kind='read',value,filters=[];
      const chain={select(){return this;},order(){return this;},limit(){return this;},eq(k,v){filters.push([k,v]);return this;},in(){return this;},
        upsert(v){kind='upsert';value=v;return this;},insert(v){kind='insert';value=v;return this;},delete(){kind='delete';return this;},update(v){kind='update';value=v;return this;},
        async maybeSingle(){const result=await this;return {...result,data:result.data?.[0]||null};},
        then(resolve,reject){
          if(kind!=='read'){db.raw.push({table,kind,value:clone(value??null),filters:clone(filters)});persist();return Promise.resolve({data:null,error:null}).then(resolve,reject);}
          if(db.legacyUnavailable&&['kg_chart_topic_unlocks','kg_chart_settings'].includes(table))return Promise.resolve({data:null,error:{message:'Fictional legacy table unavailable'}}).then(resolve,reject);
          let rows=tables()[table]||[];for(const [field,v]of filters)rows=rows.filter(row=>row[field]===v);
          return boundary('table:'+table,{data:clone(rows),error:null}).then(resolve,reject);
        }};return chain;
    },
    async rpc(name,args={}){
      if(name==='kg_chart_rule_int')return {data:85,error:null};
      db.requests.push({name,args:clone(args)});
      const i=db.faults.findIndex(f=>f.name===name),fault=i<0?null:db.faults.splice(i,1)[0];persist();
      if(db.actor!==actor||!db.isAdmin)return denied();
      if(fault?.mode==='deny')return denied();if(fault?.mode==='conflict')return denied('40001');
      if(fault?.mode==='fail')return {data:null,error:{message:'Fictional reply unavailable'}};
      let result;
      if(name==='kg_chart_f2_admin_path_snapshot')result={data:snapshot(args.p_email,args.p_lang),error:null};
      else if(name==='kg_chart_f2_admin_bypass_state')result={data:clone(db.bypass),error:null};
      else if(name==='kg_chart_f2_admin_path_control'){
        const rows=window.KGAdminPathControls.createStore().list(actor),draft=rows.find(row=>row.draft?.eventId===args.p_event_id)?.draft;
        if(!draft||!same({p_event_id:draft.eventId,p_operation:draft.operation,p_changes:draft.changes},args))throw Error('Mutation must use the exact original durable draft');
        db.mutations.push(clone(args));persist();result=mutate(args);
        if(fault?.mode==='readback-fail')db.faults.push({name:args.p_operation==='admin_bypass'?'kg_chart_f2_admin_bypass_state':'kg_chart_f2_admin_path_snapshot',mode:'fail'});
      }else throw Error('Unexpected fictional RPC '+name);
      persist();
      if(fault?.mode==='lost-ack')return {data:null,error:{message:'Fictional reply lost after commit'}};
      if(fault?.mode==='wrong-id')result.data.event_id='99000000-0000-4000-8000-000000000001';
      if(fault?.mode==='wrong-operation')result.data.operation='admin_bypass';
      if(fault?.mode==='partial')result.data.results=[];
      if(fault?.mode==='wrong-owner')result.data.results[0].owner_id='99000000-0000-4000-8000-000000000002';
      if(fault?.mode==='wrong-after')result.data.results[0].after={enabled:false};
      return boundary(name,result);
    }
  };
  window.supabase={createClient:()=>client};
  window.__admin={snapshot:()=>clone(db),fault:(name,mode)=>{db.faults.push({name,mode});persist();},hold:name=>holds.push(name),
    waiting:()=>[...waiting].map(([id,r])=>({id,name:r.name})),release:id=>{const r=waiting.get(id);if(!r)throw Error('No held boundary');waiting.delete(id);r.resolve(r.value);},
    actor:(id,event='SIGNED_IN')=>{db.actor=id;persist();for(const cb of listeners)cb(event,id?{user:{id}}:null);},
    target:(email,patch)=>{Object.assign(db.targets[email],patch);persist();},bypass:patch=>{Object.assign(db.bypass,patch);persist();},
    admin:allowed=>{db.isAdmin=allowed;persist();},tables:value=>{db.tableOverrides=value;persist();},
    online:value=>{db.online=value===true;persist();window.dispatchEvent(new Event(db.online?'online':'offline'));},
    legacyUnavailable:value=>{db.legacyUnavailable=value;persist();},subscribers:()=>listeners.size};
}

const assets=new Map([['/fixture.js','('+installFixture.toString()+')();']]);
for(const name of ['kg-shared.js','kg-admin-access-core.js','kg-admin-access-ui.js','kg-admin-path-controls.js','kg-admin-path-ui.js'])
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
if(process.env.CI)assert.deepEqual((await readdir('/sys/class/net')).filter(n=>n!=='lo'),[],
  'CI browser must run in the existing --network none container');
const browser=await chromium.launch({headless:true,...(process.env.KG_CHROMIUM_EXECUTABLE?{executablePath:process.env.KG_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox']});
let passed=0;
const rpc='kg_chart_f2_admin_path_control';
const ui=page=>page.locator('[data-admin-path]');
const review=page=>ui(page).locator('[data-admin-review]');
const recovery=page=>ui(page).locator('[data-admin-recovery]');
const snap=page=>page.evaluate(()=>window.__admin.snapshot());
const originals=page=>page.evaluate(id=>window.KGAdminPathControls.createStore().list(id).filter(x=>x.draft).map(x=>x.draft),admin);
const hold=async(page,name)=>{await page.evaluate(name=>window.__admin.hold(name),name);};
const held=async(page,name)=>{const h=await page.waitForFunction(name=>window.__admin.waiting().find(x=>x.name===name),name);return h.jsonValue();};
const release=(page,row)=>page.evaluate(id=>window.__admin.release(id),row.id);
const noRaw=db=>{assert.deepEqual(db.raw,[],'Enabled controls must never fall back to legacy table mutations');assert.deepEqual(db.history,{answers:['old-answer'],ratings:['old-rating'],completions:['old-completion']});};
async function scenario(name,run,enabled=true){
  if(process.env.KG_ADMIN_UI_SCENARIO&&!name.includes(process.env.KG_ADMIN_UI_SCENARIO))return;
  const context=await browser.newContext({serviceWorkers:'block'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort('blockedbyclient'));
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(8000);page.on('pageerror',error=>errors.push(error.message));
  page.on('dialog',dialog=>dialog.accept());
  try{
    await page.goto(origin+'/kg-chart-admin.html'+(enabled?'?enabled=1':''));
    await page.locator('#badge-topics').getByText('2',{exact:true}).waitFor();
    await run(page);assert.deepEqual(errors,[]);++passed;console.log('PASS '+name);
  }catch(error){console.error('FAIL '+name+': '+error.message);console.error((await page.locator('body').innerText()).slice(-5500));throw error;}
  finally{await context.close();}
}
async function open(page,operation){
  await page.locator('.nav-item[data-page="'+(operation==='level_override'?'levels':'topics')+'"]').click();
  if(operation==='manual_unlock')await page.locator('button[onclick="openUnlock(\'food\')"]').click();
  else await page.getByRole('button',{name:operation==='path_reset'?'↺ Reset a learner':operation==='level_override'?'Review learner level':'Review administrator bypass',exact:true}).click();
  await ui(page).getByRole('button',{name:'Read current state',exact:true}).first().waitFor();
}
async function prepare(page,operation,{email=alice,lang='my',enabled='true',level='1'}={}){
  await open(page,operation);
  if(operation!=='admin_bypass'){await ui(page).getByLabel('Learner',{exact:true}).selectOption(email);await ui(page).getByLabel('Language',{exact:true}).selectOption(lang);}
  if(operation==='manual_unlock')await ui(page).getByLabel('Manual access',{exact:true}).selectOption(enabled);
  if(operation==='admin_bypass')await ui(page).getByLabel('Administrator bypass',{exact:true}).selectOption(enabled);
  if(operation==='level_override')await ui(page).getByLabel('Highest unlocked level',{exact:true}).selectOption(level);
  await ui(page).locator('[data-admin-action="read"]').click();await ui(page).locator('[data-admin-baseline]').waitFor();
  await ui(page).getByRole('button',{name:'Review change',exact:true}).click();await review(page).waitFor();
  return (await originals(page)).at(-1);
}
async function apply(page){await review(page).getByRole('button',{name:'Apply change',exact:true}).click();}
async function message(page,pattern){await ui(page).locator('[data-admin-message]').filter({hasText:pattern}).waitFor();}
async function download(page,button){const event=page.waitForEvent('download');await button.click();const file=await event;return JSON.parse(await readFile(await file.path(),'utf8'));}

try{
  await scenario('F2E2g source gate OFF preserves all four legacy handlers and makes no control RPC',async page=>{
    await page.locator('.nav-item[data-page="topics"]').click();
    await page.getByRole('button',{name:'🔒 Admin bypass: OFF',exact:true}).click();
    await page.waitForFunction(()=>window.__admin.snapshot().raw.length===1);
    await page.locator('button[onclick="openUnlock(\'food\')"]').click();
    await page.locator('.unl-cb').first().check();await page.getByRole('button',{name:'Save',exact:true}).click();
    await page.waitForFunction(()=>window.__admin.snapshot().raw.length===2);
    await page.getByRole('button',{name:'↺ Reset a learner',exact:true}).click();await page.getByRole('button',{name:'Reset path',exact:true}).click();
    await page.locator('.nav-item[data-page="levels"]').click();await page.locator('#content select').first().selectOption('4');
    await page.waitForFunction(()=>window.__admin.snapshot().raw.length===4);
    const db=await snap(page);assert.deepEqual(db.requests,[]);assert.equal(await ui(page).count(),0);
    assert.deepEqual(db.raw.map(x=>x.table),['kg_chart_settings','kg_chart_topic_unlocks','kg_chart_progress_resets','kg_chart_user_levels']);
    assert.equal(await page.evaluate(()=>window.__admin.subscribers()),0);
  },false);

  for(const operation of ['manual_unlock','path_reset','level_override','admin_bypass'])await scenario('F2E2g actual '+operation+' freezes verified scope before explicit apply',async page=>{
    const draft=await prepare(page,operation);assert.ok(draft);assert.equal((await snap(page)).mutations.length,0);
    assert.equal(await review(page).getByText('Review the original change',{exact:true}).count(),1);
    if(operation!=='admin_bypass')assert.equal(await ui(page).getByLabel('Learner',{exact:true}).isDisabled(),true);
    await apply(page);await message(page,/original change is confirmed/);
    const db=await snap(page);assert.equal(db.mutations.length,1);assert.equal(db.mutations[0].p_event_id,draft.eventId);
    assert.deepEqual(db.mutations[0].p_changes,draft.changes);assert.equal(Object.keys(db.receipts).length,1);noRaw(db);
    if(operation==='admin_bypass')assert.equal(db.targets[alice].revision,17,'Administrator bypass cannot grant or change learner scope');
    if(operation==='path_reset')assert.match(db.targets[alice].resets.my,/\.000001\+00:00$/,'Server timestamp precision is retained');
  });

  for(const operation of ['manual_unlock','path_reset'])await scenario('F2E2g explicit wildcard '+operation+' is bound to one chosen learner',async page=>{
    const draft=await prepare(page,operation,{lang:'*'});assert.equal(draft.changes[0].language_code,'*');
    await apply(page);await message(page,/original change is confirmed/);const db=await snap(page);
    assert.equal(db.targets[bob].revision,17);assert.equal(db.targets[alice].revision,18);noRaw(db);
  });

  await scenario('F2E2g removes exact manual access even after the concrete language is revoked',async page=>{
    await open(page,'manual_unlock');await ui(page).getByLabel('Learner',{exact:true}).selectOption(alice);
    await ui(page).getByLabel('Language',{exact:true}).selectOption('ja');await ui(page).getByLabel('Topic',{exact:true}).selectOption('animals');
    await ui(page).getByLabel('Manual access',{exact:true}).selectOption('false');
    await ui(page).locator('[data-admin-action="read"]').click();await ui(page).locator('[data-admin-baseline]').waitFor();
    await ui(page).getByRole('button',{name:'Review change',exact:true}).click();await review(page).waitFor();await apply(page);
    await message(page,/original change is confirmed/);const db=await snap(page);assert.deepEqual(db.targets[alice].manual.ja,[]);noRaw(db);
  });

  await scenario('F2E2g denied target grants cannot be converted into a manual unlock',async page=>{
    await open(page,'manual_unlock');await ui(page).getByLabel('Learner',{exact:true}).selectOption(alice);
    await ui(page).getByLabel('Language',{exact:true}).selectOption('ja');
    await ui(page).locator('[data-admin-action="read"]').click();await ui(page).locator('[data-admin-baseline]').waitFor();
    await ui(page).getByRole('button',{name:'Review change',exact:true}).click();
    await message(page,/invalid|not.*sent/);assert.equal((await snap(page)).mutations.length,0);assert.equal(await review(page).count(),0);
  });

  await scenario('F2E2g historical language and deleted topic are removable only after verified lookup',async page=>{
    await page.locator('.nav-item[data-page="topics"]').click();
    await page.locator('[data-admin-path-intro]').getByRole('button',{name:'Review manual access',exact:true}).click();
    await ui(page).getByLabel('Learner',{exact:true}).selectOption(alice);await ui(page).getByLabel('Language',{exact:true}).selectOption('xx');
    assert.equal(await ui(page).getByLabel('Topic',{exact:true}).locator('option[value="retired-topic"]').count(),0);
    await ui(page).locator('[data-admin-action="read"]').click();await ui(page).locator('[data-admin-baseline]').waitFor();
    await ui(page).getByLabel('Topic',{exact:true}).selectOption('retired-topic');await ui(page).getByLabel('Manual access',{exact:true}).selectOption('false');
    assert.equal(await ui(page).locator('[data-admin-baseline]').count(),1,'Desired fields keep the same verified target baseline');
    await ui(page).getByRole('button',{name:'Review change',exact:true}).click();await apply(page);await message(page,/original change is confirmed/);
    const db=await snap(page);assert.deepEqual(db.targets[alice].manual.xx,[]);assert.equal(db.mutations[0].p_changes[0].topic_id,'retired-topic');noRaw(db);
  });

  await scenario('F2E2g revoked administrator cannot display local recovery using a matching user id',async page=>{
    const draft=await prepare(page,'path_reset');await ui(page).getByRole('button',{name:'Close',exact:true}).click();
    await page.evaluate(()=>window.__admin.admin(false));await page.getByRole('button',{name:'↺ Reset a learner',exact:true}).click();
    await ui(page).getByText(/server denied this administrator/).waitFor();
    assert.equal(await recovery(page).count(),0);assert.equal(await ui(page).getByText(alice,{exact:true}).count(),0);
    assert.deepEqual(await originals(page),[draft]);assert.equal((await snap(page)).mutations.length,0);
    await page.evaluate(()=>window.__admin.admin(true));await ui(page).getByRole('button',{name:'Verify administrator',exact:true}).click();
    await recovery(page).locator('[data-admin-event="'+draft.eventId+'"]').waitFor();assert.equal((await snap(page)).mutations.length,0);
  });

  for(const change of ['learner','language'])await scenario('F2E2g changing '+change+' clears historical selections before another target can be reviewed',async page=>{
    await open(page,'manual_unlock');await ui(page).getByLabel('Learner',{exact:true}).selectOption(alice);await ui(page).getByLabel('Language',{exact:true}).selectOption('xx');
    await ui(page).locator('[data-admin-action="read"]').click();await ui(page).locator('[data-admin-baseline]').waitFor();
    await ui(page).getByLabel('Topic',{exact:true}).selectOption('retired-topic');await ui(page).getByLabel('Manual access',{exact:true}).selectOption('false');
    if(change==='learner'){
      await ui(page).getByLabel('Learner',{exact:true}).selectOption(bob);assert.equal(await ui(page).getByLabel('Language',{exact:true}).inputValue(),'');
    }
    await ui(page).getByLabel('Language',{exact:true}).selectOption('my');assert.equal(await ui(page).getByLabel('Topic',{exact:true}).inputValue(),'');
    assert.equal(await ui(page).locator('[data-admin-baseline]').count(),0);
    await ui(page).locator('[data-admin-action="read"]').click();await ui(page).locator('[data-admin-baseline]').waitFor();
    await ui(page).getByRole('button',{name:'Review change',exact:true}).click();await message(page,/Choose a topic/);
    assert.equal(await review(page).count(),0);assert.equal((await snap(page)).mutations.length,0);
    await ui(page).getByLabel('Topic',{exact:true}).selectOption('food');await ui(page).getByRole('button',{name:'Review change',exact:true}).click();
    const draft=(await originals(page))[0];assert.equal(draft.baselines[0].email,change==='learner'?bob:alice);assert.equal(draft.changes[0].topic_id,'food');
  });

  await scenario('F2E2g lost reply reload offers exact event recovery without a second reset',async page=>{
    const draft=await prepare(page,'path_reset');await page.evaluate(name=>window.__admin.fault(name,'lost-ack'),rpc);await apply(page);
    await message(page,/not confirm|not received|retained/);const before=await snap(page);
    await page.reload();await open(page,'path_reset');assert.equal((await snap(page)).mutations.length,1);
    const card=recovery(page).locator('[data-admin-event="'+draft.eventId+'"]');
    await card.getByRole('button',{name:'Retry original change',exact:true}).click();await message(page,/original change is confirmed/);
    const after=await snap(page);assert.deepEqual(after.mutations[1],after.mutations[0]);assert.equal(Object.keys(after.receipts).length,1);
    assert.deepEqual(after.targets[alice].resets,before.targets[alice].resets);noRaw(after);
  });

  await scenario('F2E2g acknowledged event with failed readback retries only the verified read',async page=>{
    const draft=await prepare(page,'level_override');await page.evaluate(name=>window.__admin.fault(name,'readback-fail'),rpc);await apply(page);
    await message(page,/acknowledged.*could not be verified/);
    assert.equal(await review(page).count(),0,'Acknowledged work is no longer offered as a new Apply');
    assert.equal(await recovery(page).getByRole('button',{name:'Refresh acknowledged change',exact:true}).count(),1);
    await recovery(page).locator('[data-admin-event="'+draft.eventId+'"] button[data-admin-action="retry"]').click();
    await message(page,/original change is confirmed/);const db=await snap(page);assert.equal(db.mutations.length,1);noRaw(db);
  });

  for(const fault of ['wrong-id','wrong-operation','partial','wrong-owner','wrong-after'])await scenario('F2E2g rejects '+fault+' receipt without discarding or rebasing the original',async page=>{
    const draft=await prepare(page,'manual_unlock');await page.evaluate(({name,fault})=>window.__admin.fault(name,fault),{name:rpc,fault});await apply(page);
    await message(page,/valid acknowledgement/);assert.deepEqual(await originals(page),[draft]);
    await recovery(page).locator('[data-admin-event="'+draft.eventId+'"] button[data-admin-action="retry"]').click();await message(page,/original change is confirmed/);
    const db=await snap(page);assert.deepEqual(db.mutations[1],db.mutations[0]);noRaw(db);
  });

  for(const operation of ['manual_unlock','level_override','admin_bypass'])await scenario('F2E2g stale '+operation+' baseline remains explicit and cannot silently rebase',async page=>{
    const draft=await prepare(page,operation);
    if(operation==='admin_bypass')await page.evaluate(()=>window.__admin.bypass({version:6}));
    else await page.evaluate(email=>window.__admin.target(email,{revision:18}),alice);
    await apply(page);await message(page,/baseline changed/);assert.deepEqual(await originals(page),[draft]);
    assert.equal(Object.keys((await snap(page)).receipts).length,0);noRaw(await snap(page));
  });

  await scenario('F2E2g historical acknowledgement never replaces a newer current state',async page=>{
    const draft=await prepare(page,'level_override');await apply(page);await message(page,/original change is confirmed/);
    await page.evaluate(email=>window.__admin.target(email,{revision:19,level:{level:2,unlocked:4,version:6,admin_cutoff_at:null}}),alice);
    await recovery(page).locator('[data-admin-event="'+draft.eventId+'"] button[data-admin-action="current"]').click();
    await message(page,/Current state was read/);await recovery(page).getByText('The current state differs from this earlier event.',{exact:true}).waitFor();
    assert.equal((await snap(page)).mutations.length,1);assert.equal((await snap(page)).targets[alice].level.unlocked,4);
  });

  for(const change of ['signout','account','token','aba','close','navigation','reopen'])await scenario('F2E2g held mutation after '+change+' never applies an old result to the current dialog',async page=>{
    const draft=await prepare(page,'manual_unlock');await hold(page,rpc);await apply(page);const pending=await held(page,rpc);
    if(change==='signout')await page.evaluate(()=>window.__admin.actor(null,'SIGNED_OUT'));
    if(change==='account')await page.evaluate(id=>window.__admin.actor(id),other);
    if(change==='token')await page.evaluate(id=>window.__admin.actor(id,'TOKEN_REFRESHED'),admin);
    if(change==='aba'){
      await page.evaluate(({other,admin})=>{window.__admin.actor(other);window.__admin.actor(admin);},{other,admin});
      await ui(page).getByRole('button',{name:'Verify administrator',exact:true}).click();await recovery(page).waitFor();
    }
    if(change==='close')await ui(page).getByRole('button',{name:'Close',exact:true}).click();
    if(change==='navigation')await page.locator('.nav-item[data-page="languages"]').dispatchEvent('click');
    if(change==='reopen'){await ui(page).getByRole('button',{name:'Close',exact:true}).click();await open(page,'path_reset');}
    await release(page,pending);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await page.getByText('The original change is confirmed and current state was verified.',{exact:true}).count(),0);
    assert.deepEqual(await originals(page),[draft]);assert.equal((await snap(page)).mutations.length,1);noRaw(await snap(page));
  });

  for(const checkpoint of [false,true])await scenario('F2E2g '+(checkpoint?'receipt':'initial')+' storage failure retains exportable original work',async page=>{
    await page.evaluate(checkpoint=>{
      const original=Storage.prototype.setItem,prefix=checkpoint?'kg-chart-admin-path-receipt-v1:':'kg-chart-admin-path-recovery-v1:';
      window.__restore=()=>{Storage.prototype.setItem=original;};
      Storage.prototype.setItem=function(k,v){if(String(k).startsWith(prefix))throw Error('Fictional storage failure');return original.call(this,k,v);};
    },checkpoint);
    const draft=await prepare(page,'path_reset');
    await apply(page);await message(page,/Device recovery could not be verified/);
    assert.equal((await snap(page)).mutations.length,checkpoint?1:0);
    const saved=await download(page,review(page).getByRole('button',{name:'Download original change',exact:true}));assert.ok(saved.draft.eventId);
    await page.evaluate(()=>window.__restore());await apply(page);await message(page,/original change is confirmed/);
    const db=await snap(page);assert.equal(db.mutations.length,checkpoint?2:1);
    assert.ok(db.mutations.every(x=>x.p_event_id===saved.draft.eventId));if(checkpoint)assert.equal(saved.draft.eventId,draft.eventId);noRaw(db);
  });

  await scenario('F2E2g explicit local discard never undoes or resubmits a saved server change',async page=>{
    const draft=await prepare(page,'path_reset');await page.evaluate(name=>window.__admin.fault(name,'lost-ack'),rpc);await apply(page);await message(page,/not confirm|retained/);
    await recovery(page).locator('[data-admin-event="'+draft.eventId+'"] button[data-admin-action="discard"]').click();await message(page,/local record was discarded/);
    assert.deepEqual(await originals(page),[]);await page.reload();await open(page,'path_reset');assert.equal((await snap(page)).mutations.length,1);
    assert.equal(Object.keys((await snap(page)).receipts).length,1);noRaw(await snap(page));
  });

  await scenario('F2E2g unsent memory original can be discarded after storage recovers without dispatch',async page=>{
    await page.evaluate(()=>{
      const original=Storage.prototype.setItem;window.__restore=()=>{Storage.prototype.setItem=original;};
      Storage.prototype.setItem=function(k,v){if(String(k).startsWith('kg-chart-admin-path-recovery-v1:'))throw Error('Fictional quota');return original.call(this,k,v);};
    });
    await prepare(page,'path_reset');await message(page,/kept only on this page/);assert.deepEqual(await originals(page),[]);
    await page.evaluate(()=>window.__restore());await recovery(page).getByRole('button',{name:'Discard local record',exact:true}).click();
    await message(page,/local record was discarded/);assert.equal(await recovery(page).locator('[data-admin-event]').count(),0);assert.equal(await review(page).count(),0);
    await page.reload();await open(page,'path_reset');assert.equal(await recovery(page).locator('[data-admin-event]').count(),0);assert.equal((await snap(page)).mutations.length,0);
  });

  await scenario('F2E2g terminal cleanup failure exposes only device cleanup and never resends',async page=>{
    const draft=await prepare(page,'level_override');await apply(page);await message(page,/original change is confirmed/);
    await page.evaluate(()=>{
      const original=Storage.prototype.removeItem;window.__restore=()=>{Storage.prototype.removeItem=original;};
      Storage.prototype.removeItem=function(k){if(String(k).startsWith('kg-chart-admin-path-recovery-v1:'))throw Error('Fictional cleanup failure');return original.call(this,k);};
    });
    const card=recovery(page).locator('[data-admin-event="'+draft.eventId+'"]');
    await card.getByRole('button',{name:'Discard local record',exact:true}).click();await message(page,/Device recovery could not be verified/);
    assert.equal(await card.locator('[data-admin-action="retry"]').isDisabled(),true);assert.equal(await card.locator('[data-admin-action="current"]').isDisabled(),true);
    await card.getByRole('button',{name:'Finish device cleanup',exact:true}).waitFor();
    await page.evaluate(()=>window.__restore());await card.getByRole('button',{name:'Finish device cleanup',exact:true}).click();await message(page,/local record was discarded/);
    assert.deepEqual(await originals(page),[]);await page.reload();await open(page,'level_override');assert.equal((await snap(page)).mutations.length,1);noRaw(await snap(page));
  });

  for(const mode of ['retry','readback','unsent'])await scenario('F2E2g other-tab discard clears '+({retry:'an original first persisted by retry',readback:'memory after failed persistence readback',unsent:'an original never persisted'}[mode]),async page=>{
    await page.evaluate(failedRead=>{
      const method=failedRead?'getItem':'setItem',original=Storage.prototype[method];window.__restore=()=>{Storage.prototype[method]=original;};
      Storage.prototype[method]=function(...args){if(String(args[0]).startsWith('kg-chart-admin-path-recovery-v1:'))throw Error('Fictional local failure');return original.apply(this,args);};
    },mode==='readback');
    // Failed initial writes remain available in memory, even across an unrelated
    // storage refresh, until their exact terminal marker is verified.
    await open(page,'path_reset');await ui(page).getByLabel('Learner',{exact:true}).selectOption(alice);await ui(page).getByLabel('Language',{exact:true}).selectOption('my');
    await ui(page).locator('[data-admin-action="read"]').click();await ui(page).locator('[data-admin-baseline]').waitFor();
    await ui(page).getByRole('button',{name:'Review change',exact:true}).click();await message(page,/kept only on this page/);
    const saved=await download(page,review(page).getByRole('button',{name:'Download original change',exact:true}));
    await page.evaluate(()=>{window.__restore();window.dispatchEvent(new StorageEvent('storage',{key:'unrelated'}));});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(await review(page).count(),1);
    if(mode==='retry'){await page.evaluate(name=>window.__admin.fault(name,'lost-ack'),rpc);await apply(page);await message(page,/not confirm|retained/);}
    const peer=await page.context().newPage();await peer.goto(origin+'/kg-chart-admin.html?enabled=1');await peer.waitForFunction(()=>!!window.KGAdminPathControls);
    await peer.evaluate(async draft=>{await window.KGAdminPathControls.createStore().discard(draft,()=>true);},saved.draft);
    await review(page).waitFor({state:'detached'});assert.equal(await recovery(page).locator('[data-admin-event]').count(),0);
    assert.equal((await snap(page)).mutations.length,mode==='retry'?1:0);noRaw(await snap(page));await peer.close();
  });

  await scenario('F2E2g held baseline auth ABA cannot populate a newly verified dialog',async page=>{
    await open(page,'manual_unlock');await ui(page).getByLabel('Learner',{exact:true}).selectOption(alice);await ui(page).getByLabel('Language',{exact:true}).selectOption('my');
    await hold(page,'kg_chart_f2_admin_path_snapshot');await ui(page).locator('[data-admin-action="read"]').click();const pending=await held(page,'kg_chart_f2_admin_path_snapshot');
    await page.evaluate(({other,admin})=>{window.__admin.actor(other);window.__admin.actor(admin);},{other,admin});
    await ui(page).getByRole('button',{name:'Verify administrator',exact:true}).click();await recovery(page).waitFor();await release(page,pending);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await ui(page).locator('[data-admin-baseline]').count(),0);assert.equal(await review(page).count(),0);assert.equal((await snap(page)).mutations.length,0);
  });

  await scenario('F2E2g focus stays within asynchronous dialogs and Escape returns to the launcher',async page=>{
    await open(page,'path_reset');await ui(page).getByLabel('Learner',{exact:true}).selectOption(alice);await ui(page).getByLabel('Language',{exact:true}).selectOption('my');
    await hold(page,'kg_chart_f2_admin_path_snapshot');await ui(page).locator('[data-admin-action="read"]').click();const pending=await held(page,'kg_chart_f2_admin_path_snapshot');
    const focused=()=>page.evaluate(()=>!!document.activeElement.closest('[data-admin-path]'));
    assert.equal(await focused(),true);await page.keyboard.press('Shift+Tab');assert.equal(await focused(),true);
    await release(page,pending);await ui(page).locator('[data-admin-baseline]').waitFor();assert.equal(await focused(),true);
    await ui(page).getByRole('button',{name:'Review change',exact:true}).click();await hold(page,rpc);await apply(page);const submitting=await held(page,rpc);
    assert.equal(await focused(),true);await release(page,submitting);await message(page,/original change is confirmed/);assert.equal(await focused(),true);
    await page.keyboard.press('Escape');assert.equal(await ui(page).count(),0);assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('onclick')),'openReset()');
  });

  await scenario('F2E2g 375px dialog wraps full precision timestamps and long learner email',async page=>{
    await page.evaluate(email=>window.__admin.target(email,{resets:{my:'2026-11-29T09:00:00.123456+00:00'}}),longEmail);
    await prepare(page,'path_reset',{email:longEmail});await page.setViewportSize({width:375,height:812});
    await review(page).getByText('2026-11-29T09:00:00.123456+00:00',{exact:true}).waitFor();
    const dimensions=await page.locator('.modal').evaluate(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth,left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right}));
    assert.ok(dimensions.scrollWidth<=dimensions.width+1,JSON.stringify(dimensions));assert.ok(dimensions.left>=0&&dimensions.right<=375);
    await apply(page);await message(page,/original change is confirmed/);noRaw(await snap(page));
  });

  for(const emptyTopics of [false,true])await scenario('F2E2g verified controls remain available with '+(emptyTopics?'an empty topic catalog':'unavailable legacy path tables'),async page=>{
    await page.evaluate(empty=>{window.__admin.legacyUnavailable(true);if(empty)window.__admin.tables({kg_chart_topics:[]});},emptyTopics);
    await page.reload();await page.locator('.nav-item[data-page="topics"]').click();
    await page.locator('[data-admin-path-intro]').waitFor();assert.equal(await page.getByText(/Run.*kg-chart-phase8/).count(),0);
    await page.getByRole('button',{name:'Review administrator bypass',exact:true}).click();await ui(page).locator('[data-admin-action="read"]').click();await ui(page).locator('[data-admin-baseline]').waitFor();
    await ui(page).getByRole('button',{name:'Review change',exact:true}).click();await apply(page);await message(page,/original change is confirmed/);noRaw(await snap(page));
  });

  await scenario('F2E2g corrupt device records stay visible for export without dispatch or deletion',async page=>{
    await page.evaluate(id=>localStorage.setItem('kg-chart-admin-path-recovery-v1:'+id+':99000000-0000-4000-8000-000000000001','{invalid'),admin);
    await open(page,'path_reset');await ui(page).locator('[data-admin-corrupt]').waitFor();
    const saved=await download(page,recovery(page).getByRole('button',{name:'Download all recovery records',exact:true}));
    assert.equal(Object.values(saved.records)[0],'{invalid');assert.equal((await snap(page)).mutations.length,0);
  });

  for(const mode of ['offline facade','browser offline'])await scenario('F2E2g '+mode+' blocks dispatch and original recovery until connectivity is restored',async page=>{
    const draft=await prepare(page,'path_reset'),before=await snap(page);
    await page.evaluate(mode=>{if(mode==='browser offline')window.__admin.online(false);else window.KGOffline={};},mode);
    if(mode==='browser offline')assert.equal(await page.evaluate(()=>navigator.onLine),false);
    await apply(page);await message(page,/verified online connection/);
    const card=recovery(page).locator('[data-admin-event="'+draft.eventId+'"]');
    await card.getByRole('button',{name:'Retry original change',exact:true}).click();await message(page,/verified online connection/);
    let db=await snap(page);assert.equal(db.mutations.length,0);assert.deepEqual(db.requests,before.requests);
    assert.deepEqual(await originals(page),[draft]);noRaw(db);
    if(mode==='browser offline'){
      await page.reload();await page.locator('.nav-item[data-page="topics"]').click();
      await page.getByRole('button',{name:'↺ Reset a learner',exact:true}).click();
      await ui(page).getByText(/verified online connection/).waitFor();assert.equal(await recovery(page).count(),0);
      assert.equal((await snap(page)).mutations.length,0);assert.deepEqual(await originals(page),[draft]);
      await page.evaluate(()=>window.__admin.online(true));await ui(page).getByRole('button',{name:'Verify administrator',exact:true}).click();
      await card.waitFor();
    }else await page.evaluate(()=>{delete window.KGOffline;});
    await card.getByRole('button',{name:'Retry original change',exact:true}).click();await message(page,/original change is confirmed/);
    db=await snap(page);assert.equal(db.mutations.length,1);assert.equal(db.mutations[0].p_event_id,draft.eventId);
    assert.deepEqual(db.mutations[0].p_changes,draft.changes);noRaw(db);
  });

  console.log('F2E2G_RENDERED_ADMIN_UI_PASS: '+passed+' scenarios; actual admin HTML and helpers; fictional local clients only');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
