import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';

// Fictional identities, recordings and Edge receipts only. No network or
// application Supabase configuration is loaded by this suite.
const source=await fs.readFile(new URL('../../js/kg-pronunciation.js',import.meta.url),'utf8');
const OWNER='11000000-0000-4000-8000-000000000001';
const OTHER='22000000-0000-4000-8000-000000000002';
const WORD='33000000-0000-4000-8000-000000000003';
const SENTENCE='44000000-0000-4000-8000-000000000004';
const AT='2026-11-29T12:00:00.000Z';
const cp=x=>JSON.parse(JSON.stringify(x));
const waitPoint=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
let sequence=1;
const makeId=()=>`55000000-0000-4000-8000-${String(sequence++).padStart(12,'0')}`;

function audio(lastByte=0) {
  const b=Buffer.alloc(44+16000);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVE',8);b.write('fmt ',12);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);
  b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);
  b.writeUInt32LE(b.length-44,40);b[b.length-1]=lastByte;
  return b.toString('base64');
}
function api(crypto=webcrypto) {
  const context={window:{crypto,atob},TextEncoder,console};
  vm.createContext(context);vm.runInContext(source,context);
  return context.window.KGPronunciation;
}
function memoryStorage() {
  const values=new Map();
  const disk={values,sets:0,removes:0,failSet:null,failGet:null,failRemove:null,silentSet:null,silentRemove:null,
    onSet:null,
    get length(){return values.size;},
    key(i){return [...values.keys()][i] ?? null;},
    getItem(k){if(disk.failGet?.(k))throw Error('Synthetic read failure');return values.get(k) ?? null;},
    setItem(k,v){
      disk.sets++;if(disk.failSet?.(k,v))throw Error('Synthetic quota failure');
      if(!disk.silentSet?.(k,v))values.set(String(k),String(v));disk.onSet?.(k,v);
    },
    removeItem(k){
      disk.removes++;if(disk.failRemove?.(k))throw Error('Synthetic cleanup failure');
      if(!disk.silentRemove?.(k))values.delete(k);
    },
  };
  return disk;
}
function saved(body) {
  return {ok:true,saved:true,request_id:body.request_id,expected_revision:body.expected_revision,
    score:89,accuracy:92,fluency:86,completeness:95,words:[{w:'fictional',accuracy:92,error:'None'}],used:1,limit:100};
}
const identity=(body,reason)=>({ok:false,reason,request_id:body.request_id,expected_revision:body.expected_revision});
const non2xx=body=>({data:null,error:{context:{async json(){return cp(body);}}}});
function setup({API=api(),storage=memoryStorage(),kind='word'}={}) {
  const store=API.createStore({storage,makeId,now:()=>AT});
  let current={ownerId:OWNER,languageCode:'my',policy:{state:'restricted',revision:7}};
  const draft=store.make({ownerId:OWNER,languageCode:'my',revision:7},{text:'fictional reference',
    vocabularyId:kind==='word' ? WORD : null,sentenceId:kind==='word' ? null : SENTENCE,
    source:kind==='word' ? 'word' : 'speak_lines',audio:audio()});
  const client={ownerId:OWNER,authCalls:0,calls:[],onAuth:null,onInvoke:null,
    auth:{async getSession(){
      client.authCalls++;if(client.onAuth)await client.onAuth(client.authCalls);
      return {data:{session:client.ownerId ? {user:{id:client.ownerId}} : null},error:null};
    }},
    functions:{async invoke(name,{body}){
      assert.equal(name,'kg-pronounce');client.calls.push(cp(body));
      return client.onInvoke ? await client.onInvoke(cp(body)) : {data:saved(body),error:null};
    }},
  };
  const options={client,store,getScope:()=>current,offlineClient:false};
  const key=prefix=>prefix+draft.ownerId+':'+draft.languageCode+':'+draft.requestId;
  const f={API,storage,store,draft,client,options,key,
    setScope:value=>{current=value;},getScope:()=>current,
    save:(d=draft,overrides={})=>API.save({...options,...overrides},d),
    reload:()=>API.createStore({storage,makeId:()=>{throw Error('Recovery must not generate IDs');},now:()=>AT}),
    list:()=>store.list(OWNER,'my'),
  };
  return f;
}

test('make normalizes only new reference text and UUIDs; it does not persist or dispatch',()=>{
  const API=api(),storage=memoryStorage();
  const store=API.createStore({storage,makeId:()=> 'ABCDEF00-0000-4000-8000-000000000001',now:()=>AT});
  const d=store.make({ownerId:OWNER.toUpperCase(),languageCode:'my',policy:{state:'restricted',revision:7}},
    {text:'  e\u0301  ',vocabularyId:'ABCDEF00-0000-4000-8000-000000000003',source:'word',audio:audio()});
  assert.equal(d.text,'é');assert.equal(d.requestId,'abcdef00-0000-4000-8000-000000000001');
  assert.equal(d.vocabularyId,'abcdef00-0000-4000-8000-000000000003');assert.equal(d.sentenceId,null);
  assert.equal(storage.sets,0);assert.equal(store.list(OWNER,'my').length,0);
  assert.throws(()=>{d.revision=8;},TypeError);
  assert.equal(API.validate(d),d);
});

for(const kind of ['word','sentence'])test(`${kind}: exact durable WAV precedes invoke; only full saved receipt produces a result`,async()=>{
  const f=setup({kind});
  f.client.onInvoke=async body=>{
    assert.deepEqual(cp(f.store.sameStored(f.draft)),cp(f.draft));
    assert.deepEqual(Object.keys(body).sort(),['request_id','expected_revision','lang','text','audio','vocabulary_id','sentence_id','source'].sort());
    assert.equal(body.audio,f.draft.audio);assert.equal(body.expected_revision,7);
    assert.equal(body.vocabulary_id,kind==='word' ? WORD : null);
    assert.equal(body.sentence_id,kind==='word' ? null : SENTENCE);
    return {data:saved(body),error:null};
  };
  const result=await f.save();
  assert.equal(result.status,'saved');assert.deepEqual(cp(result.result),saved(f.client.calls[0]));
  assert.equal(f.client.authCalls,2);assert.equal(f.list().length,0);
  const marker=JSON.parse(f.storage.getItem(f.key(f.API.completePrefix)));
  assert.equal(marker.status,'saved');assert.match(marker.payloadHash,/^[0-9a-f]{64}$/);assert.match(marker.receiptHash,/^[0-9a-f]{64}$/);
  for(const field of ['text','audio','words','score','result'])assert.equal(Object.hasOwn(marker,field),false);
  assert.equal((await f.store.completed(f.draft)).status,'saved');
});

test('lost committed reply survives reload and explicit exact retry does not create another provider operation',async()=>{
  const f=setup();let provider=0;const server=new Map();
  f.client.onInvoke=async body=>{
    if(!server.has(body.request_id)) {
      provider++;server.set(body.request_id,saved(body));throw Error('Synthetic reply lost after commit');
    }
    return {data:server.get(body.request_id),error:null};
  };
  const lost=await f.save();assert.equal(lost.status,'pending');assert.equal(lost.result,undefined);
  const restored=f.reload().list(OWNER,'my');assert.deepEqual(cp(restored),[cp(f.draft)]);
  assert.equal(f.client.calls.length,1,'Reload and list do not invoke Edge');
  const result=await f.save(restored[0],{store:f.reload()});
  assert.equal(result.status,'saved');assert.equal(provider,1);
  assert.deepEqual(f.client.calls[0],f.client.calls[1]);assert.equal(f.list().length,0);
});

for(const reason of ['pending','limit'])test(`${reason}: identified non-2xx reply retains the same draft without automatic replay`,async()=>{
  const f=setup();f.client.onInvoke=async body=>non2xx(identity(body,reason));
  const result=await f.save();assert.equal(result.status,reason);assert.equal(result.result,undefined);
  assert.deepEqual(cp(f.list()),[cp(f.draft)]);assert.equal(await f.store.completed(f.draft),null);
  assert.equal(f.client.calls.length,1);
  const reloaded=f.reload();assert.equal(reloaded.list(OWNER,'my').length,1);assert.equal(f.client.calls.length,1);
  await f.save(f.draft,{store:reloaded});assert.deepEqual(f.client.calls[0],f.client.calls[1]);
});

for(const reason of ['no_speech','assessment_failed','expired'])test(`${reason}: confirmed terminal receipt removes WAV and local retry never invokes again`,async()=>{
  const f=setup();f.client.onInvoke=async body=>non2xx(identity(body,reason));
  const result=await f.save();assert.equal(result.status,reason);assert.equal(result.result,undefined);
  assert.equal(f.list().length,0);assert.equal((await f.store.completed(f.draft)).status,reason);
  f.store.put(f.draft);assert.equal(f.list().length,0,'Stale put cannot resurrect terminal raw audio');
  const local=await f.save();assert.equal(local.status,reason);assert.equal(local.recovered,true);assert.equal(local.result,undefined);
  assert.equal(f.client.calls.length,1);assert.equal(f.client.authCalls,2,'Local cleanup recovery needs no client call');
});

for(const [reason,status] of [['auth','blocked'],['not_allowed','blocked'],['reconcile','blocked'],
  ['bad_request','blocked'],['config','pending'],['unconfirmed','pending']])
test(`${reason}: a reason-only error body is understood without being treated as a receipt`,async()=>{
  const f=setup();f.client.onInvoke=async()=>non2xx({ok:false,reason});
  const result=await f.save();assert.equal(result.status,status);assert.equal(result.reason,reason);
  assert.equal(result.result,undefined);assert.deepEqual(cp(f.list()),[cp(f.draft)]);
  assert.equal(await f.store.completed(f.draft),null);assert.equal(f.client.authCalls,2);
});

test('malformed, mismatched and device receipts cannot confirm scores or remove recovery',async()=>{
  const variants=[
    x=>{delete x.request_id;return x;},x=>({...x,request_id:WORD}),x=>({...x,expected_revision:8}),
    x=>({...x,saved:false}),x=>({...x,score:null}),x=>({...x,score:101}),x=>({...x,accuracy:0.1}),
    x=>{delete x.completeness;return x;},x=>({...x,words:[{w:'fake',accuracy:90}]}),
    x=>({...x,words:[{w:'fake',accuracy:90,error:'None',owner:OTHER}]}),
    x=>({...x,words:[{w:'x'.repeat(301),accuracy:90,error:'None'}]}),
    x=>({...x,words:[{w:'fake',accuracy:90,error:'x'.repeat(65)}]}),
    x=>({...x,used:-1}),x=>({...x,used:Number.MAX_SAFE_INTEGER+1}),x=>({...x,limit:0}),
    x=>({...x,owner:OWNER}),x=>({...x,saveDestination:'device'}),
    ()=>({ok:false,reason:'expired'}),x=>({ok:false,reason:'no_speech',request_id:x.request_id,expected_revision:8}),
  ];
  for(const mutate of variants) {
    const f=setup();f.client.onInvoke=async body=>({data:mutate(saved(body)),error:null});
    const result=await f.save();assert.notEqual(result.status,'saved');assert.equal(result.result,undefined);
    assert.deepEqual(cp(f.list()),[cp(f.draft)]);assert.equal(await f.store.completed(f.draft),null);
  }
  const f=setup();f.client.onInvoke=async body=>({data:saved(body),error:null,saveDestination:'device'});
  assert.equal((await f.save()).status,'blocked');assert.equal(f.list().length,1);
});

test('invalid identity, text, audio and target drafts never reach the client',async()=>{
  const f=setup();
  const changes=[{ownerId:'invalid'},{requestId:'ABCDEF00-0000-4000-8000-000000000003'},{revision:0},{languageCode:'toString'},
    {text:' pending trim '},{text:'e\u0301'},{text:'x'.repeat(301)},{audio:'not WAV'},
    {audio:audio().slice(0,-1)+'!'},{sentenceId:SENTENCE},{source:'speak_lines'},
    {createdAt:'not a timestamp'},{score:100},{contract:2}];
  for(const change of changes) {
    const outcome=await f.save({...cp(f.draft),...change});assert.equal(outcome.status,'blocked');
  }
  assert.equal(f.client.authCalls,0);assert.equal(f.client.calls.length,0);assert.equal(f.list().length,0);
});

test('offline facade and unavailable, legacy, wrong-owner or changed-revision scope cannot invoke',async()=>{
  for(const live of [null,{ownerId:OTHER,languageCode:'my',policy:{state:'restricted',revision:7}},
    {ownerId:OWNER,languageCode:'ja',policy:{state:'restricted',revision:7}},
    {ownerId:OWNER,languageCode:'my',policy:{state:'legacy'}},
    {ownerId:OWNER,languageCode:'my',policy:{state:'restricted',revision:8}}]) {
    const f=setup();f.store.put(f.draft);f.setScope(live);
    assert.equal((await f.save()).status,'blocked');assert.equal(f.client.calls.length,0);assert.equal(f.client.authCalls,0);
    assert.deepEqual(cp(f.list()),[cp(f.draft)]);
  }
  const f=setup();f.store.put(f.draft);
  assert.equal((await f.save(f.draft,{offlineClient:true})).status,'blocked');
  assert.equal(f.client.calls.length,0);assert.equal(f.client.authCalls,0);assert.equal(f.list().length,1);
});

test('actual session owner is checked before invoke and after a returned receipt',async()=>{
  const before=setup();before.client.ownerId=OTHER;
  assert.equal((await before.save()).status,'blocked');assert.equal(before.client.calls.length,0);assert.equal(before.list().length,1);
  const after=setup();after.client.onInvoke=async body=>{
    after.client.ownerId=OTHER;return {data:saved(body),error:null};
  };
  assert.equal((await after.save()).status,'blocked');assert.equal(after.list().length,1);
  assert.equal(await after.store.completed(after.draft),null);assert.equal(after.client.authCalls,2);
  after.client.ownerId=OWNER;after.client.onInvoke=null;
  assert.equal((await after.save()).status,'saved');assert.deepEqual(after.client.calls[0],after.client.calls[1]);
});

test('a generation break during auth or error-body decoding blocks old continuations',async()=>{
  const before=setup();before.client.onAuth=async()=>{before.setScope(null);};
  assert.equal((await before.save()).status,'blocked');assert.equal(before.client.calls.length,0);
  const parsed=setup();parsed.client.onInvoke=async body=>({data:null,error:{context:{async json(){
    parsed.setScope(null);return saved(body);
  }}}});
  assert.equal((await parsed.save()).status,'blocked');assert.equal(parsed.list().length,1);
  assert.equal(await parsed.store.completed(parsed.draft),null);
});

test('an unreadable non-2xx body remains unconfirmed with the durable original intact',async()=>{
  const f=setup();f.client.onInvoke=async()=>({data:null,error:{context:{async json(){throw Error('Invalid JSON');}}}});
  const result=await f.save();assert.equal(result.status,'pending');assert.equal(result.result,undefined);
  assert.deepEqual(cp(f.list()),[cp(f.draft)]);assert.equal(await f.store.completed(f.draft),null);
  assert.equal(f.client.authCalls,2);
});

test('A to B to A with a newer generation cannot adopt an old response or share its task',async()=>{
  const f=setup(),entered=waitPoint(),release=waitPoint();let generation=1;
  const captured=generation;
  const getScope=()=>generation===captured ? f.getScope() : null;
  f.client.onInvoke=async body=>{entered.resolve();await release.promise;return {data:saved(body),error:null};};
  const first=f.save(f.draft,{getScope});await entered.promise;
  generation++;f.client.ownerId=OTHER;generation++;f.client.ownerId=OWNER;
  const newer=f.save(f.draft,{getScope:()=>f.getScope()});
  assert.equal((await newer).status,'blocked','A new predicate cannot inherit an older task');
  release.resolve();assert.equal((await first).status,'blocked');assert.equal(f.client.calls.length,1);
  assert.equal(f.list().length,1);assert.equal(await f.store.completed(f.draft),null);
});

test('same captured scope deduplicates a concurrent request without changing its payload',async()=>{
  const f=setup(),entered=waitPoint(),release=waitPoint();
  f.client.onInvoke=async body=>{entered.resolve();await release.promise;return {data:saved(body),error:null};};
  const first=f.save();await entered.promise;const duplicate=f.save(cp(f.draft));
  assert.equal(first,duplicate);release.resolve();
  const [a,b]=await Promise.all([first,duplicate]);assert.equal(a.status,'saved');assert.equal(b.status,'saved');
  assert.equal(f.client.calls.length,1);
});

test('scope is rechecked after asynchronous hashing before a receipt checkpoint',async()=>{
  const entered=waitPoint(),release=waitPoint();let count=0;
  const API=api({randomUUID:()=>makeId(),subtle:{async digest(...args){
    count++;if(count===2){entered.resolve();await release.promise;}
    return webcrypto.subtle.digest(...args);
  }}});
  const f=setup({API});const operation=f.save();await entered.promise;
  f.setScope(null);release.resolve();const result=await operation;
  assert.equal(result.status,'blocked');assert.equal(result.result,undefined);assert.equal(f.list().length,1);
  assert.equal(f.storage.getItem(f.key(API.completePrefix)),null);
});

test('unavailable SHA-256 fails closed while retaining the recording and making no client call',async()=>{
  const f=setup({API:api({randomUUID:()=>makeId()})});f.store.put(f.draft);
  const result=await f.save();assert.equal(result.status,'storage-error');assert.equal(f.client.calls.length,0);
  assert.equal(f.client.authCalls,0);assert.equal(f.list().length,1);
});

for(const silent of [false,true])test(`raw persistence ${silent ? 'silent refusal' : 'quota failure'} prevents any invocation`,async()=>{
  const f=setup();
  f.storage[silent ? 'silentSet' : 'failSet']=k=>k.startsWith(f.API.storagePrefix);
  const result=await f.save();assert.equal(result.status,'storage-error');assert.equal(result.result,undefined);
  assert.deepEqual(cp(result.draft),cp(f.draft));assert.equal(f.client.calls.length,0);assert.equal(f.client.authCalls,0);
});

test('another payload cannot replace a stored request UUID or be dispatched under it',async()=>{
  const f=setup();f.store.put(f.draft);const changed={...cp(f.draft),audio:audio(1)};
  assert.throws(()=>f.store.put(changed),/recovery could not be verified/);
  assert.equal((await f.save(changed)).status,'storage-error');assert.equal(f.client.calls.length,0);
  assert.deepEqual(cp(f.list()),[cp(f.draft)]);
});

test('failed receipt checkpoint keeps exact WAV; retry can recover the same committed receipt',async()=>{
  const f=setup();let provider=0;const server=new Map();
  f.client.onInvoke=async body=>{
    if(!server.has(body.request_id)){provider++;server.set(body.request_id,saved(body));}
    return {data:server.get(body.request_id),error:null};
  };
  f.storage.failSet=k=>k.startsWith(f.API.completePrefix);
  assert.equal((await f.save()).status,'storage-error');assert.equal(f.list().length,1);
  assert.equal(await f.store.completed(f.draft),null);
  f.storage.failSet=null;
  assert.equal((await f.save()).status,'saved');assert.equal(provider,1);assert.deepEqual(f.client.calls[0],f.client.calls[1]);
});

test('lost checkpoint readback recovers from the local marker without invoking Edge again',async()=>{
  const f=setup();let fail=false;
  f.storage.onSet=k=>{if(k.startsWith(f.API.completePrefix))fail=true;};
  f.storage.failGet=k=>{if(fail && k.startsWith(f.API.completePrefix)){fail=false;return true;}return false;};
  assert.equal((await f.save()).status,'storage-error');assert.equal(f.list().length,1);
  f.storage.onSet=null;
  const result=await f.save();assert.equal(result.status,'saved');assert.equal(result.recovered,true);
  assert.equal(result.result,undefined,'A compact marker does not fabricate the old word scores');
  assert.equal(f.client.calls.length,1);assert.equal(f.list().length,0);
});

for(const silent of [false,true])test(`terminal cleanup ${silent ? 'silent refusal' : 'failure'} remains listed and recovers locally`,async()=>{
  const f=setup();f.storage[silent ? 'silentRemove' : 'failRemove']=()=>true;
  const failed=await f.save();assert.equal(failed.status,'storage-error');assert.equal(failed.result,undefined);
  assert.equal((await f.store.completed(f.draft)).status,'saved');
  const removed=f.storage.removes,sets=f.storage.sets;
  assert.deepEqual(cp(f.reload().list(OWNER,'my')),[cp(f.draft)]);
  assert.equal(f.storage.removes,removed);assert.equal(f.storage.sets,sets,'Listing performs no cleanup or rewrite');
  f.storage.failRemove=null;f.storage.silentRemove=null;
  const result=await f.save();assert.equal(result.status,'saved');assert.equal(result.recovered,true);assert.equal(result.result,undefined);
  assert.equal(f.client.calls.length,1);assert.equal(f.client.authCalls,2);assert.equal(f.list().length,0);
});

test('explicit discard checkpoints before cleanup and stale copies never resurrect audio or claim saved',async()=>{
  const f=setup();f.store.put(f.draft);
  const marker=await f.store.discard(f.draft);assert.equal(marker.status,'discarded');assert.equal(f.list().length,0);
  assert.equal(f.storage.getItem(f.key(f.API.completePrefix)),null);
  f.store.put(f.draft);assert.equal(f.list().length,0);
  const result=await f.save();assert.equal(result.status,'discarded');assert.equal(result.result,undefined);
  assert.equal(f.client.calls.length,0);assert.equal(f.client.authCalls,0);
  const changed={...cp(f.draft),text:'changed reference'};
  assert.equal((await f.save(changed)).status,'storage-error');assert.equal(f.client.calls.length,0);
});

test('discard cleanup failure still suppresses a late successful callback and can be retried locally',async()=>{
  const f=setup(),entered=waitPoint(),release=waitPoint();
  f.client.onInvoke=async body=>{entered.resolve();await release.promise;return {data:saved(body),error:null};};
  const operation=f.save();await entered.promise;f.storage.failRemove=()=>true;
  await assert.rejects(f.store.discard(f.draft),/recovery could not be verified/);
  assert.equal((await f.store.completed(f.draft)).status,'discarded');
  release.resolve();assert.equal((await operation).status,'storage-error');assert.equal(f.list().length,1);
  f.storage.failRemove=null;
  const result=await f.save();assert.equal(result.status,'discarded');assert.equal(result.result,undefined);
  assert.equal(f.client.calls.length,1);assert.equal(f.list().length,0);
});

test('another tab can discard while a request is in flight; its marker wins over the late receipt',async()=>{
  const f=setup(),entered=waitPoint(),release=waitPoint();
  const otherAPI=api(),otherStore=otherAPI.createStore({storage:f.storage,makeId,now:()=>AT});
  f.client.onInvoke=async body=>{entered.resolve();await release.promise;return {data:saved(body),error:null};};
  const operation=f.save();await entered.promise;
  const original=otherStore.list(OWNER,'my')[0];await otherStore.discard(original);
  release.resolve();const result=await operation;
  assert.equal(result.status,'discarded');assert.equal(result.result,undefined);assert.equal(f.list().length,0);
  f.store.put(f.draft);assert.equal(f.list().length,0);assert.equal((await f.store.completed(f.draft)).status,'discarded');
  assert.equal(f.storage.getItem(f.key(f.API.completePrefix)),null);
});

test('discard during receipt hashing prevents the paused completion from overwriting it',async()=>{
  const entered=waitPoint(),release=waitPoint();let hashes=0;
  const API=api({randomUUID:makeId,subtle:{async digest(...args){
    hashes++;if(hashes===2){entered.resolve();await release.promise;}
    return webcrypto.subtle.digest(...args);
  }}});
  const f=setup({API});const operation=f.save();await entered.promise;
  const otherStore=api().createStore({storage:f.storage,makeId,now:()=>AT});
  await otherStore.discard(f.draft);release.resolve();
  const result=await operation;assert.equal(result.status,'discarded');assert.equal(result.result,undefined);
  assert.equal(f.list().length,0);assert.equal(f.storage.getItem(f.key(API.completePrefix)),null);
});

test('an explicit discard guard is checked again after hashing before any local mutation',async()=>{
  const entered=waitPoint(),release=waitPoint();
  const API=api({randomUUID:makeId,subtle:{async digest(...args){
    entered.resolve();await release.promise;return webcrypto.subtle.digest(...args);
  }}});
  const f=setup({API});f.store.put(f.draft);let current=true;
  const guard=()=>{if(!current)throw Object.assign(Error('Changed owner generation'),{code:'KG_PRON_SCOPE',status:'blocked'});};
  const operation=f.store.discard(f.draft,guard);await entered.promise;current=false;release.resolve();
  await assert.rejects(operation,/Changed owner generation/);
  assert.equal(f.list().length,1);assert.equal(f.storage.getItem(f.key(API.discardPrefix)),null);
});

test('discard also wins after a valid completion checkpoint; no score is reconstructed from either marker',async()=>{
  const f=setup();f.store.put(f.draft);
  const body={request_id:f.draft.requestId,expected_revision:7};
  await f.store.checkpoint(f.draft,saved(body));
  const otherStore=api().createStore({storage:f.storage,makeId,now:()=>AT});
  await otherStore.discard(f.draft);
  assert.ok(f.storage.getItem(f.key(f.API.completePrefix)));assert.ok(f.storage.getItem(f.key(f.API.discardPrefix)));
  const result=await f.save();assert.equal(result.status,'discarded');assert.equal(result.result,undefined);
  assert.equal(f.client.calls.length,0);assert.equal(f.list().length,0);
});

test('a different completed-payload hash cannot authorize cleanup or resend',async()=>{
  const f=setup();await f.save();
  const changed={...cp(f.draft),audio:audio(1)};
  f.store.put(changed);assert.equal(f.list().length,0,'Presence of any marker prevents resurrection');
  const result=await f.save(changed);assert.equal(result.status,'storage-error');assert.equal(result.result,undefined);
  assert.equal(f.client.calls.length,1);assert.equal((await f.store.completed(f.draft)).status,'saved');
});

test('finish will not remove a conflicting raw record even beside a valid original marker',async()=>{
  const f=setup();f.store.put(f.draft);
  await f.store.checkpoint(f.draft,saved({request_id:f.draft.requestId,expected_revision:7}));
  const changed={...cp(f.draft),audio:audio(1)};
  f.storage.setItem(f.key(f.API.storagePrefix),JSON.stringify(changed));
  await assert.rejects(f.store.finish(f.draft),/recovery could not be verified/);
  assert.deepEqual(JSON.parse(f.storage.getItem(f.key(f.API.storagePrefix))),changed);
});

test('malformed terminal presence fails closed and cannot resurrect or upload a stale request',async()=>{
  const f=setup();f.storage.setItem(f.key(f.API.completePrefix),'{}');
  f.store.put(f.draft);assert.equal(f.list().length,0);
  const result=await f.save();assert.equal(result.status,'storage-error');assert.equal(f.client.calls.length,0);
});

test('listing preserves original stale revisions and separates account/language without mutating storage',()=>{
  const f=setup();f.store.put(f.draft);
  const old={...cp(f.draft),revision:6,requestId:makeId()};f.store.put(old);
  const other={...cp(f.draft),ownerId:OTHER,requestId:makeId()};f.store.put(other);
  const different={...cp(f.draft),languageCode:'ja',requestId:makeId()};f.store.put(different);
  const sets=f.storage.sets,removed=f.storage.removes;
  assert.deepEqual(cp(f.list()),[cp(f.draft),old].sort((a,b)=>a.requestId.localeCompare(b.requestId)));
  assert.deepEqual(cp(f.store.list(OTHER,'my')),[other]);assert.deepEqual(cp(f.store.list(OWNER,'ja')),[different]);
  assert.equal(f.storage.sets,sets);assert.equal(f.storage.removes,removed);
});
