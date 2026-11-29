// R1A: run the actual generated AuthProvider, AuthGate, AppContent and offline
// runtime from both release artifacts. Only the SDK and timing of real IDB
// transactions are controlled; every context has a fresh fictional database.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {resolve,join,extname} from 'node:path';
import {chromium} from 'playwright';

const A='81000000-0000-4000-8000-000000000001';
const B='81000000-0000-4000-8000-000000000002';
const C='81000000-0000-4000-8000-000000000003';
const email=id=>({[A]:'a',[B]:'b',[C]:'c'}[id]+'@example.invalid');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.webmanifest':'application/manifest+json'};
let edition='dist-offline';
const server=createServer(async(req,res)=>{
  try{
    const pathname=new URL(req.url,'http://localhost').pathname;
    if(pathname==='/__r1a_seed__'){
      res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>R1A isolated seed</title>');return;
    }
    const path=pathname==='/'?'index.html':decodeURIComponent(pathname.slice(1));
    if(!path||path.split('/').some(part=>part==='..'||part==='.')||path.includes('\\'))throw Error('Invalid fixture path');
    const bytes=await readFile(join(resolve(edition),path));
    res.writeHead(200,{'Content-Type':types[extname(path)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);
  }catch(_){res.writeHead(404);res.end('Not found');}
});
if(process.env.CI)assert.deepEqual((await readdir('/sys/class/net')).sort(),['lo'],'R1A requires isolated network namespace');
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;

function installSDK() {
  const {A,B,C,config}=window.__r1aSetup;
  const email=id=>({[A]:'a',[B]:'b',[C]:'c'}[id]+'@example.invalid');
  const session=id=>id?{user:{id,email:email(id)}}:null;
  let owner=config.sdkOwner??null, sessionReads=0, signouts=[], callbacks=new Set();
  let heldSession=null, heldApproval=null, heldTransaction=null, hold=config.hold||null;
  let aborted=0, committed=0;
  const result=data=>({data,error:null});
  const language=id=>({code:id===B?'ja':id===C?'zh':'my',name_english:id===B?'Japanese':id===C?'Chinese':'Burmese',is_active:true,sort_order:1});
  const emit=(id,event=id?'SIGNED_IN':'SIGNED_OUT',stale=false)=>{
    if(!stale)owner=id;
    for(const callback of [...callbacks])callback(event,session(id));
  };
  const client={
    auth:{
      getSession(){
        sessionReads++;
        const value=result({session:session(owner)});
        if(config.holdInitial && sessionReads===1)
          return new Promise(resolve=>{heldSession=()=>resolve(value);});
        return Promise.resolve(value);
      },
      getUser:async()=>result({user:session(owner)?.user||null}),
      onAuthStateChange(callback){
        callbacks.add(callback);
        return {data:{subscription:{unsubscribe(){callbacks.delete(callback);}}}};
      },
      async signOut(){
        signouts.push(owner);
        emit(null);return {error:null};
      },
      signInWithPassword:async()=>result(null),
      signInWithOAuth:async()=>result(null),
      signUp:async()=>result(null),
    },
    async rpc(name){
      if(name==='kg_chart_is_allowed'){
        if(config.holdApproval && owner===A && !heldApproval){
          config.holdApproval=false;
          return new Promise(resolve=>{heldApproval=allowed=>resolve(result(allowed));});
        }
        return result(!(config.denyA&&owner===A));
      }
      if(name==='kg_chart_is_admin')return result(false);
      if(name==='kg_chart_my_private_lesson_visibility')return result({contract:1,topics:[],groups:[]});
      return result(null);
    },
    from(table){
      let single=false;
      const query={
        then(resolve,reject){return Promise.resolve(result(single?null:table==='kg_chart_languages'?[language(owner)]:[])).then(resolve,reject);},
        single(){single=true;return query;},maybeSingle(){single=true;return query;},
      };
      for(const key of ['select','eq','in','is','order','limit','range','neq','gt','gte','lt','lte','upsert','insert','update','delete','match','filter','not'])
        query[key]=()=>query;
      return query;
    },
    storage:{from:()=>({getPublicUrl:name=>({data:{publicUrl:'https://example.supabase.co/storage/v1/object/public/vocabulary-assets/'+name}})})},
    functions:{invoke:async()=>result(null)},
  };
  // Keep a real readwrite transaction alive with successive IDB requests.
  // No runtime functions are replaced. Abort the actual enrollment transaction
  // for the storage-failure case, ensuring its two puts are rolled back.
  const originalPut=IDBObjectStore.prototype.put, originalGet=IDBObjectStore.prototype.get;
  IDBObjectStore.prototype.put=function(value,key){
    const request=originalPut.call(this,value,key);
    if(this.name!=='kv'||typeof key!=='string'||!key.startsWith('enroll:'))return request;
    const kind=value?.unlocked===true?'enroll':'lock', id=key.slice(7), tx=this.transaction;
    if(kind==='enroll'){
      tx.addEventListener('abort',()=>{aborted++;},{once:true});
      tx.addEventListener('complete',()=>{committed++;},{once:true});
    }
    if(kind==='enroll'&&config.failOwner===id){
      request.addEventListener('success',()=>{try{tx.abort();}catch(_){}},{once:true});
    }
    if(hold===kind && !heldTransaction){
      hold=null;
      const held={kind,id,released:false};heldTransaction=held;
      const store=this;
      const keepAlive=()=>{
        if(held.released)return;
        try{originalGet.call(store,key).onsuccess=keepAlive;}catch(_){}
      };
      keepAlive();
    }
    return request;
  };
  window.supabase={createClient:()=>client};
  window.__r1a={
    emit,
    online:value=>{window.__r1aOnline=value;},
    hold:kind=>{hold=kind;},
    releaseTransaction:()=>{if(!heldTransaction)throw Error('No held transaction');heldTransaction.released=true;},
    releaseInitial:()=>{if(!heldSession)throw Error('No held session');heldSession();heldSession=null;},
    releaseApproval:allowed=>{if(!heldApproval)throw Error('No held approval');heldApproval(allowed);heldApproval=null;},
    stats:()=>({owner,sessionReads,signouts:[...signouts],subscriptions:callbacks.size,
      heldSession:!!heldSession,heldApproval:!!heldApproval,heldTransaction:heldTransaction?{...heldTransaction}:null,aborted,committed}),
  };
}

const rootHook=";{const original=window.ReactDOM.createRoot;window.ReactDOM.createRoot=function(...args){const root=original.apply(this,args);window.__r1a.unmount=()=>root.unmount();return root;};}\n";
async function seed(page){
  await page.goto(origin+'/__r1a_seed__');
  await page.evaluate(async({A,B,C,email})=>{
    const db=await new Promise((resolve,reject)=>{
      const q=indexedDB.open('kg-chart-offline-v1',1);
      q.onupgradeneeded=()=>{q.result.createObjectStore('kv');q.result.createObjectStore('outbox',{keyPath:'id'});};
      q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
    });
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(['kv','outbox'],'readwrite'),kv=tx.objectStore('kv');
      kv.put(A,'active-owner');
      kv.put({id:A,email,unlocked:true,admin:false,verifiedAt:'2026-11-18T00:00:00Z'},'enroll:'+A);
      kv.put('r1a-pack','active:'+A+':my');
      kv.put({ownerId:A,schemaVersion:1,lang:'my',data:{
        kg_chart_languages:[{code:'my',name_english:'Burmese',is_active:true,sort_order:1}],
        kg_chart_settings:[{key:'kg_private_visibility:my',value:{contract:1,topics:[],groups:[]}}],
      }},'pack:r1a-pack');
      // Separate offline edition reads its own saved catalogue, not the SDK
      // catalogue. Give B/C distinct pre-existing packs without pre-enrolling
      // either account; enrollment, revocation and identity are still tested.
      for(const [id,lang,name] of [[B,'ja','Japanese'],[C,'zh','Chinese']]){
        const pointer='r1a-pack-'+lang;
        kv.put(pointer,'active:'+id+':'+lang);
        kv.put({ownerId:id,schemaVersion:1,lang,data:{
          kg_chart_languages:[{code:lang,name_english:name,is_active:true,sort_order:1}],
          kg_chart_settings:[{key:'kg_private_visibility:'+lang,value:{contract:1,topics:[],groups:[]}}],
        }},'pack:'+pointer);
      }
      kv.put([{user_id:A,vocabulary_id:'r1a-word',rating:4}],'rows:'+A+':kg_chart_user_ratings');
      tx.objectStore('outbox').put({id:'r1a-event',ownerId:A,table:'kg_chart_user_ratings',kind:'upsert',sequence:1,
        at:'2026-11-18T00:00:00Z',row:{user_id:A,vocabulary_id:'r1a-word',rating:4}});
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });db.close();
  },{A,B,C,email:email(A)});
}
const state=page=>page.evaluate(async({A,B,C})=>{
  const db=await new Promise((resolve,reject)=>{
    const q=indexedDB.open('kg-chart-offline-v1',1);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
  });
  const get=(store,key)=>new Promise((resolve,reject)=>{
    const q=db.transaction(store).objectStore(store).get(key);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
  });
  const [active,a,b,c,pack,rating,outbox]=await Promise.all([
    get('kv','active-owner'),get('kv','enroll:'+A),get('kv','enroll:'+B),get('kv','enroll:'+C),
    get('kv','active:'+A+':my'),get('kv','rows:'+A+':kg_chart_user_ratings'),get('outbox','r1a-event'),
  ]);
  db.close();return {active,a,b,c,pack,rating,outbox,memory:window.KGOffline.status(),sdk:window.__r1a.stats()};
},{A,B,C});
const wait=async(page,predicate,arg)=>page.waitForFunction(predicate,arg,{timeout:15000});
const header=page=>page.getByRole('heading',{name:'KG Vocabulary Chart'});
const welcome=page=>page.getByRole('heading',{name:'Welcome Back'});
const ownerIs=async(page,id)=>{
  await wait(page,id=>window.KGOffline?.status().ownerId===id,id);
  await header(page).waitFor({timeout:15000});
  const menu=page.getByRole('button',{name:'👤',exact:true});
  await menu.click();await page.getByText(email(id),{exact:true}).waitFor();await menu.click();
  assert.deepEqual(await page.evaluate(()=>window.KGOffline.status().readyLanguages),[id===A?'my':id===B?'ja':'zh']);
  const ratings=await page.evaluate(()=>window.KGOffline.client.from('kg_chart_user_ratings').select('*'));
  assert.equal(ratings.error,null);
  assert.deepEqual(ratings.data,id===A?[{user_id:A,vocabulary_id:'r1a-word',rating:4}]:[]);
};
const assertRetained=s=>{
  assert.equal(s.pack,'r1a-pack');
  assert.deepEqual(s.rating,[{user_id:A,vocabulary_id:'r1a-word',rating:4}]);
  assert.equal(s.outbox.id,'r1a-event');assert.equal(s.outbox.ownerId,A);assert.equal(s.outbox.sequence,1);
};
const held=(page,kind,id)=>wait(page,({kind,id})=>{
  const value=window.__r1a?.stats().heldTransaction;
  return value?.kind===kind&&value.id===id;
},{kind,id});
const release=page=>page.evaluate(()=>window.__r1a.releaseTransaction());
const emit=(page,id,event,stale=false)=>page.evaluate(({id,event,stale})=>window.__r1a.emit(id,event,stale),{id,event,stale});
const signedOut=async page=>{
  await welcome(page).waitFor({timeout:15000});
  assert.equal(await header(page).count(),0);
  assert.equal(await page.evaluate(()=>window.KGOffline.status().ownerId),null);
};
let browser;
async function scenario(name,config,run){
  const context=await browser.newContext({serviceWorkers:'block'});
  try{
    const page=await context.newPage();
    await page.addInitScript(({A,B,C,config})=>{
      window.__r1aSetup={A,B,C,config};window.__r1aOnline=config.online;
      Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>window.__r1aOnline});
    },{A,B,C,config});
    await page.route('**/*',async route=>{
      const url=route.request().url();
      if(!url.startsWith(origin+'/'))return route.abort();
      if(new URL(url).pathname==='/assets/supabase.js')return route.fulfill({
        contentType:'text/javascript',body:'('+installSDK.toString()+')();'});
      if(new URL(url).pathname==='/assets/app.js'){
        const code=await readFile(join(resolve(edition),'assets/app.js'),'utf8');
        return route.fulfill({contentType:'text/javascript',body:rootHook+code});
      }
      return route.continue();
    });
    await seed(page);await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
    await wait(page,()=>window.__r1a?.stats().subscriptions===1);
    try{await run(page);}catch(error){
      const diagnostic=await page.evaluate(()=>({root:document.querySelector('#root')?.innerText?.slice(0,1200),memory:window.KGOffline?.status(),sdk:window.__r1a?.stats()})).catch(()=>null);
      console.error('R1A fictional fixture diagnostic',edition,name,JSON.stringify(diagnostic));throw error;
    }
    console.log('PASS R1A',edition,name);
  }finally{await context.close();}
}

try{
  browser=await chromium.launch({headless:true});
  for(edition of ['dist-offline','dist-unified']){
    await scenario('disconnected cold start ignores absent SDK session',{online:false,sdkOwner:null},async page=>{
      await ownerIs(page,A);
      await emit(page,null,'INITIAL_SESSION');await emit(page,null,'SIGNED_OUT');
      const s=await state(page);assert.equal(s.active,A);assert.equal(s.memory.ownerId,A);
      assert.equal(s.sdk.sessionReads,0);assert(s.memory.readyLanguages.includes('my'));assertRetained(s);
      await ownerIs(page,A);
    });
    await scenario('online initial null cannot restore saved owner',{online:true,sdkOwner:null},async page=>{
      await signedOut(page);const s=await state(page);
      assert.equal(s.active,null);assert.equal(s.a.unlocked,false);assertRetained(s);
      assert.equal(await page.evaluate(async()=> (await window.KGOffline.client.auth.getSession()).data.session),null);
    });
    for(const target of [C,A]){
      await scenario('held lock A -> B -> '+(target===A?'A':'C'),{online:false,sdkOwner:A},async page=>{
        await ownerIs(page,A);
        await page.evaluate(()=>{window.__r1a.online(true);window.__r1a.hold('lock');});
        await emit(page,B);await held(page,'lock',A);
        await emit(page,target);
        assert.equal(await page.evaluate(()=>window.KGOffline.status().ownerId),null);
        await release(page);await ownerIs(page,target);
        const s=await state(page);assert.equal(s.active,target);assert.equal(s.sdk.owner,target);assertRetained(s);
        assert.equal(s.a.unlocked,target===A);
        if(target===A)assert(s.memory.readyLanguages.includes('my'));
        else assert.deepEqual(s.memory.readyLanguages,['zh']);
      });
      await scenario('held enrollment B -> '+(target===A?'A':'C'),{online:false,sdkOwner:A},async page=>{
        await ownerIs(page,A);
        await page.evaluate(()=>{window.__r1a.online(true);window.__r1a.hold('enroll');});
        await emit(page,B);await held(page,'enroll',B);
        assert.equal(await page.evaluate(()=>window.KGOffline.status().ownerId),null);
        await emit(page,target);await release(page);await ownerIs(page,target);
        const s=await state(page);assert.equal(s.active,target);assert.equal(s.sdk.owner,target);
        assert.equal(s.b,undefined);assert(s.sdk.aborted>=1);assertRetained(s);
      });
    }
    await scenario('explicit logout delayed by A lock cannot sign out B',{online:false,sdkOwner:A},async page=>{
      await ownerIs(page,A);
      await page.evaluate(()=>{window.__r1a.online(true);window.__r1a.hold('lock');});
      await page.getByRole('button',{name:'👤',exact:true}).click();
      await page.getByRole('button',{name:'Sign Out',exact:true}).click();
      await held(page,'lock',A);await emit(page,B);await release(page);await ownerIs(page,B);
      const s=await state(page);assert.deepEqual(s.sdk.signouts,[]);assert.equal(s.active,B);assertRetained(s);
    });
    await scenario('current denial delayed by A lock cannot sign out B',{online:true,sdkOwner:A,denyA:true,hold:'lock'},async page=>{
      await held(page,'lock',A);await emit(page,B);await release(page);await ownerIs(page,B);
      const s=await state(page);assert.deepEqual(s.sdk.signouts,[]);assert.equal(s.active,B);assertRetained(s);
    });
    await scenario('stale allowlist denial is ignored after B login',{online:true,sdkOwner:A,holdApproval:true},async page=>{
      await wait(page,()=>window.__r1a.stats().heldApproval);
      await emit(page,B);await ownerIs(page,B);
      await page.evaluate(()=>window.__r1a.releaseApproval(false));await ownerIs(page,B);
      const s=await state(page);assert.deepEqual(s.sdk.signouts,[]);assert.equal(s.active,B);assertRetained(s);
    });
    await scenario('late initial read and INITIAL_SESSION cannot resurrect A',{online:true,sdkOwner:A,holdInitial:true},async page=>{
      await wait(page,()=>window.__r1a.stats().heldSession);
      await emit(page,B);await ownerIs(page,B);
      await emit(page,A,'INITIAL_SESSION',true);
      await page.evaluate(()=>window.__r1a.releaseInitial());await ownerIs(page,B);
      const s=await state(page);assert.equal(s.active,B);assert.equal(s.sdk.owner,B);assertRetained(s);
    });
    await scenario('online null event immediately locks valid saved A',{online:false,sdkOwner:A},async page=>{
      await ownerIs(page,A);
      await page.evaluate(()=>window.__r1a.online(true));
      await emit(page,null);await signedOut(page);
      const s=await state(page);assert.equal(s.active,null);assert.equal(s.a.unlocked,false);assertRetained(s);
      assert.equal(await page.evaluate(async()=> (await window.KGOffline.client.auth.getSession()).data.session),null);
    });
    await scenario('failed enrollment transaction does not publish B',{online:true,sdkOwner:B,failOwner:B},async page=>{
      await wait(page,()=>window.__r1a.stats().aborted>=1);
      await signedOut(page);const s=await state(page);
      assert.equal(s.b,undefined);assert.equal(s.active,null);assert.equal(s.sdk.committed,0);assertRetained(s);
    });
    await scenario('unmount aborts held enrollment and drops stale callbacks',{online:true,sdkOwner:B,hold:'enroll'},async page=>{
      await held(page,'enroll',B);
      await page.evaluate(()=>window.__r1a.unmount());
      await release(page);await wait(page,()=>window.__r1a.stats().aborted>=1);
      await emit(page,C);
      const s=await state(page);assert.equal(s.sdk.subscriptions,0);assert.equal(s.b,undefined);
      assert.equal(s.active,null);assert.equal(s.memory.ownerId,null);assertRetained(s);
    });
  }
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
