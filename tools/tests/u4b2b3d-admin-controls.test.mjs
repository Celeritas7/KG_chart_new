import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';

// Fictional control state only. The actual PostgreSQL role/lock/transaction
// protocol is tested separately in the isolated required database job.
const source=await fs.readFile(new URL('../../js/kg-admin-path-controls.js',import.meta.url),'utf8');
const ADMIN='10000000-0000-4000-8000-000000000001';
const OTHER_ADMIN='20000000-0000-4000-8000-000000000002';
const LEARNER='30000000-0000-4000-8000-000000000003';
const OTHER='40000000-0000-4000-8000-000000000004';
const EMAIL='learner@example.invalid';
const AT='2026-11-29T12:00:00.123456+00:00';
const AFTER='2026-11-29T12:01:00.654321+00:00';
const cp=x=>JSON.parse(JSON.stringify(x));
let seq=1;
const id=()=>`50000000-0000-4000-8000-${String(seq++).padStart(12,'0')}`;
const point=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};

function memory() {
  const values=new Map();
  const disk={values,failGet:null,failSet:null,failRemove:null,silentSet:null,silentRemove:null,onSet:null,
    get length(){return values.size;},key:i=>[...values.keys()][i]??null,
    getItem(k){if(disk.failGet?.(k))throw Error('Synthetic read failure');return values.get(k)??null;},
    setItem(k,v){if(disk.failSet?.(k))throw Error('Synthetic quota failure');if(!disk.silentSet?.(k))values.set(k,String(v));disk.onSet?.(k,v);},
    removeItem(k){if(disk.failRemove?.(k))throw Error('Synthetic removal failure');if(!disk.silentRemove?.(k))values.delete(k);},
  };return disk;
}
function api({crypto=webcrypto,online=true}={}) {
  const window={crypto,navigator:{onLine:online}},context={window,TextEncoder,console};
  vm.createContext(context);vm.runInContext(source,context);return {API:window.KGAdminPathControls,window};
}
function baseline(extra={}) {
  return {actor_id:ADMIN,owner_id:LEARNER,email:EMAIL,mode:'restricted',permission_revision:7,
    language_code:'my',language_allowed:true,allowed_topics:['food','colours'],manual_unlocks:[],
    applicable_unlocks:[],reset_at:null,level:{level:3,unlocked:4,version:2,admin_cutoff_at:null},...extra};
}
function setup({operation='manual_unlock',snapshot=baseline(),desired=true,storage=memory(),API=api().API}={}) {
  const store=API.createStore({storage,makeId:id,now:()=>AT}),server={snapshots:new Map(),bypass:{enabled:false,version:0},events:new Map()};
  server.snapshots.set(snapshot.email+'|'+snapshot.language_code,cp(snapshot));
  let generation=1,currentId=ADMIN;
  const calls=[],authCalls=[],faults={};
  const client={auth:{async getUser(){authCalls.push(currentId);await faults.auth?.(authCalls.length);
    return {data:{user:currentId?{id:currentId}:null},error:faults.authError||null};}},
    async rpc(name,args){
      calls.push({name,args:cp(args)});
      if(faults.before)await faults.before(name,args);
      let data;
      if(name==='kg_chart_f2_admin_path_snapshot')data=cp(server.snapshots.get(args.p_email+'|'+args.p_lang)??null);
      else if(name==='kg_chart_f2_admin_bypass_state')data=cp(server.bypass);
      else if(name==='kg_chart_f2_admin_path_control')data=commit(args);
      else throw Error('Unexpected RPC');
      if(faults.after)return faults.after(name,args,data);
      return {data,error:null};
    }};
  function commit(args) {
    const old=server.events.get(args.p_event_id);
    if(old) { assert.deepEqual(cp(args),old.args);return {...cp(old.receipt),replayed:true}; }
    const results=[];
    if(args.p_operation==='admin_bypass') {
      const c=args.p_changes[0],before=cp(server.bypass),changed=c.enabled!==before.enabled;
      assert.equal(c.expected_version,before.version);
      server.bypass={enabled:c.enabled,version:before.version+(changed?1:0)};
      results.push({changed,before,after:cp(server.bypass)});
    } else {
      for(const c of args.p_changes) {
        const b=[...server.snapshots.values()].find(x=>x.owner_id===c.owner_id && x.language_code===c.language_code);
        assert.equal(c.expected_revision,b.permission_revision);
        let before,after,changed;
        if(args.p_operation==='manual_unlock') {
          before={enabled:b.manual_unlocks.includes(c.topic_id)};after={enabled:c.enabled};changed=before.enabled!==after.enabled;
          b.manual_unlocks=b.manual_unlocks.filter(t=>t!==c.topic_id);if(c.enabled)b.manual_unlocks.push(c.topic_id);
        } else if(args.p_operation==='path_reset') {
          before={reset_at:b.reset_at};after={reset_at:AFTER};changed=true;b.reset_at=AFTER;
        } else {
          before=cp(b.level);assert.equal(c.expected_level_version,b.level.version);changed=c.unlocked!==b.level.unlocked;
          after={level:Math.min(b.level.level,c.unlocked),unlocked:c.unlocked,version:b.level.version+(changed?1:0),
            admin_cutoff_at:c.unlocked<b.level.unlocked?AFTER:b.level.admin_cutoff_at};b.level=cp(after);
        }
        const previous_revision=b.permission_revision;if(changed)b.permission_revision++;
        results.push({owner_id:c.owner_id,language_code:c.language_code,topic_id:c.topic_id??null,
          changed,previous_revision,permission_revision:b.permission_revision,before,after});
      }
    }
    const receipt={event_id:args.p_event_id,operation:args.p_operation,results,replayed:false};
    server.events.set(args.p_event_id,{args:cp(args),receipt:cp(receipt)});return receipt;
  }
  const items=operation==='admin_bypass'?[{snapshot:server.bypass,enabled:desired}]:[
    {snapshot,topicId:'food',enabled:desired,unlocked:typeof desired==='number'?desired:2}];
  const draft=store.make(ADMIN,operation,items);
  const options=()=>{const capture=generation;return {client,store,actorId:ADMIN,isCurrent:()=>capture===generation,offlineClient:false};};
  return {API,storage,store,server,client,draft,calls,authCalls,faults,options,
    send:(d=draft,o=options())=>API.submit(o,d),
    switchTo:who=>{generation++;currentId=who;},
    current:()=>server.snapshots.get(snapshot.email+'|'+snapshot.language_code),
    writes:()=>calls.filter(c=>c.name==='kg_chart_f2_admin_path_control'),
    pendingKey:()=>API.prefixes.pending+draft.actorId+':'+draft.eventId,
    receiptKey:()=>API.prefixes.receipt+draft.actorId+':'+draft.eventId,
    list:()=>store.list(ADMIN),
  };
}

test('new exact event freezes verified identity, original baseline, values and microsecond strings without IO',()=>{
  const f=setup({snapshot:baseline({reset_at:AT})});
  assert.equal(f.storage.values.size,0);assert.equal(f.calls.length,0);
  assert.equal(f.draft.baselines[0].reset_at,AT);
  assert.equal(f.draft.changes[0].expected_revision,7);assert.equal(f.draft.changes[0].owner_id,LEARNER);
  assert.throws(()=>{f.draft.changes[0].expected_revision=8;},TypeError);
  assert.throws(()=>{f.draft.baselines[0].manual_unlocks.push('food');},{name:'TypeError'});
});

test('target read uses only exact normalized email and language, verified actor, and no write',async()=>{
  const f=setup();const b=await f.API.readTarget(f.options(),{email:' LEARNER@EXAMPLE.INVALID ',languageCode:'my'});
  assert.equal(b.owner_id,LEARNER);assert.equal(f.authCalls.length,2);assert.equal(f.writes().length,0);
  assert.deepEqual(f.calls[0],{name:'kg_chart_f2_admin_path_snapshot',args:{p_email:EMAIL,p_lang:'my'}});
});

for(const mutate of [b=>{b.actor_id=OTHER_ADMIN;},b=>{b.owner_id='email';},b=>{b.mode='legacy';},
  b=>{b.permission_revision=0;},b=>{b.email='other@example.invalid';},b=>{b.language_code='ja';},
  b=>{b.language_allowed=false;},b=>{b.allowed_topics.push('food');},b=>{b.applicable_unlocks=['private'];},
  b=>{b.level.version=-1;},b=>{b.level.level=5;},b=>{b.reset_at='2026-02-30T00:00:00Z';},
  b=>{b.unreviewed=true;},b=>{delete b.level;}]) {
  test('invalid target baseline is unavailable: '+mutate.toString(),async()=>{
    const f=setup();mutate(f.current());
    await assert.rejects(()=>f.API.readTarget(f.options(),{email:EMAIL,languageCode:'my'}),/baseline/);
    assert.equal(f.writes().length,0);
  });
}

test('missing baseline RPC never infers legacy mode or falls back to raw table writes',async()=>{
  const f=setup();f.faults.after=()=>({data:null,error:{code:'PGRST202'}});
  await assert.rejects(()=>f.API.readTarget(f.options(),{email:EMAIL,languageCode:'my'}));assert.equal(f.writes().length,0);
});

test('manual add requires permitted topic; historical denied-language removal remains explicit',()=>{
  const f=setup(),denied=baseline({language_allowed:false,allowed_topics:[],applicable_unlocks:[],manual_unlocks:['old'],level:null});
  assert.throws(()=>f.store.make(ADMIN,'manual_unlock',[{snapshot:denied,topicId:'old',enabled:true}]));
  const d=f.store.make(ADMIN,'manual_unlock',[{snapshot:denied,topicId:'old',enabled:false}]);
  assert.equal(d.changes[0].enabled,false);
  assert.throws(()=>f.store.make(ADMIN,'path_reset',[{snapshot:denied}]));
  assert.throws(()=>f.store.make(ADMIN,'level_override',[{snapshot:denied,unlocked:2}]));
});

test('wildcard reset is targeted, retains no client cutoff, and cannot be a level override',()=>{
  const f=setup(),b=baseline({language_code:'*',level:null,allowed_topics:[],applicable_unlocks:[]});
  const d=f.store.make(ADMIN,'path_reset',[{snapshot:b}]);
  assert.deepEqual(cp(d.changes),[{owner_id:LEARNER,expected_revision:7,language_code:'*'}]);
  assert.throws(()=>f.store.make(ADMIN,'level_override',[{snapshot:b,unlocked:2}]));
});

for(const operation of ['manual_unlock','path_reset','level_override','admin_bypass']) {
  test(operation+' validates exact receipt, preserves recovery, and establishes current readback',async()=>{
    const f=setup({operation}),result=await f.send();
    assert.equal(result.status,'confirmed');assert.equal(result.current.length,1);assert.equal(result.current[0].matchesReceipt,true);
    assert.equal(f.writes().length,1);assert.equal(f.list().length,1);assert.ok(f.list()[0].receipt);
    assert.equal(f.server.events.size,1);
    const repeat=await f.send();assert.equal(repeat.status,'confirmed');assert.equal(f.writes().length,1,'durable receipt makes this a read only');
  });
}

test('persist and exact readback happen before mutation; quota and silent storage failures send nothing',async()=>{
  for(const kind of ['failSet','silentSet']) {
    const f=setup();f.storage[kind]=k=>k.startsWith(f.API.prefixes.pending);
    assert.equal((await f.send()).status,'storage-error');assert.equal(f.writes().length,0);
    assert.match(f.store.export(f.draft),/"expected_revision": 7/);
  }
});

test('an unreadable receipt does not block exporting the in-memory exact original',()=>{
  const f=setup();f.storage.failGet=()=>true;
  const exported=JSON.parse(f.store.export(f.draft));assert.equal(exported.draft.eventId,f.draft.eventId);assert.match(exported.storageError,/could not be read/);
});

test('lost committed reply and reload retry use the identical old revision and event without another reset',async()=>{
  const f=setup({operation:'path_reset'});let lose=true;
  f.faults.after=(name,args,data)=>{if(name.endsWith('path_control')&&lose){lose=false;throw Error('lost');}return {data,error:null};};
  const first=await f.send();assert.equal(first.status,'pending');assert.equal(f.current().permission_revision,8);assert.equal(f.list()[0].receipt,null);
  const recovered=f.API.createStore({storage:f.storage,makeId:()=>{throw Error('Recovery must not make an ID');}});
  const d=recovered.list(ADMIN)[0].draft;assert.deepEqual(cp(d),cp(f.draft));assert.equal(f.writes().length,1);
  const result=await f.API.submit({...f.options(),store:recovered},d);
  assert.equal(result.status,'confirmed');assert.equal(result.receipt.replayed,true);assert.equal(f.server.events.size,1);
  assert.deepEqual(f.writes()[0].args,f.writes()[1].args);assert.equal(f.current().permission_revision,8);
});

test('historical replay can acknowledge the original while current values are superseded',async()=>{
  const f=setup();let lost=true;
  f.faults.after=(name,args,data)=>{if(name.endsWith('path_control')&&lost){lost=false;throw Error('lost');}return {data,error:null};};
  await f.send();f.current().manual_unlocks=[];f.current().permission_revision=9;
  const result=await f.send();assert.equal(result.status,'confirmed');assert.equal(result.receipt.replayed,true);
  assert.equal(result.receipt.results[0].after.enabled,true);assert.equal(result.current[0].matchesReceipt,false);
  assert.deepEqual(cp(result.current[0].snapshot.manual_unlocks),[]);assert.match(result.message,/changed since/);
});

test('noop retains revision/version and replay, while real lowering clamps level and retains server cutoff',async()=>{
  const noop=setup({operation:'level_override',desired:4}),a=await noop.send();
  assert.equal(a.receipt.results[0].changed,false);assert.equal(noop.current().permission_revision,7);assert.equal(noop.current().level.version,2);
  const down=setup({operation:'level_override',desired:1}),b=await down.send();
  assert.equal(b.current[0].snapshot.level.level,1);assert.equal(b.current[0].snapshot.level.admin_cutoff_at,AFTER);
});

test('raising a ceiling preserves the prior administrative cutoff',async()=>{
  const f=setup({operation:'level_override',desired:4,snapshot:baseline({level:{level:1,unlocked:2,version:9,admin_cutoff_at:AT}})});
  const result=await f.send();assert.equal(result.status,'confirmed');assert.equal(result.receipt.results[0].after.admin_cutoff_at,AT);
});

test('newer learner level version is authoritative even under the same permission revision',async()=>{
  const f=setup({operation:'level_override',desired:2});await f.send();
  f.current().level.level=1;f.current().level.version++;
  const r=await f.send();assert.equal(r.status,'confirmed');assert.equal(r.current[0].matchesReceipt,false);
  assert.equal(r.current[0].snapshot.permission_revision,8);assert.equal(r.current[0].snapshot.level.level,1);
  assert.equal(f.writes().length,1);
});

test('level receipts and current readback compare cutoff instants without changing stored spelling',async()=>{
  const f=setup({operation:'level_override',desired:4,snapshot:baseline({level:{level:1,unlocked:2,version:2,admin_cutoff_at:AT}})});
  const local='2026-11-29T21:00:00.123456+09:00';
  f.faults.after=(name,args,data)=>{
    if(name.endsWith('path_control')) {
      data.results[0].before.admin_cutoff_at=local;data.results[0].after.admin_cutoff_at=local;
    }
    return {data,error:null};
  };
  const r=await f.send();assert.equal(r.status,'confirmed');assert.equal(r.current[0].matchesReceipt,true);
  assert.equal(f.draft.baselines[0].level.admin_cutoff_at,AT);assert.equal(r.receipt.results[0].after.admin_cutoff_at,local);
});

test('targeted readback never substitutes a replacement account with the same email',async()=>{
  const f=setup();f.faults.after=(name,args,data)=>({data:name.endsWith('path_snapshot')?{...data,owner_id:OTHER}:data,error:null});
  const r=await f.send();assert.equal(r.status,'acknowledged');assert.match(r.message,/identity/);assert.equal(f.writes().length,1);
});

test('valid receipt followed by unavailable readback retries only the read, including after reload',async()=>{
  const f=setup();f.faults.after=(name,args,data)=>name.endsWith('path_snapshot')?{data:null,error:{code:'42501'}}:{data,error:null};
  assert.equal((await f.send()).status,'acknowledged');assert.ok(f.list()[0].receipt);
  f.faults.after=null;const store=f.API.createStore({storage:f.storage});
  assert.equal((await f.API.submit({...f.options(),store},store.list(ADMIN)[0].draft)).status,'confirmed');assert.equal(f.writes().length,1);
});

test('read-current without receipt reads state but never invents an acknowledgement or sends work',async()=>{
  const f=setup();f.store.put(f.draft);const r=await f.API.readCurrent(f.options(),f.draft);
  assert.equal(r.status,'current');assert.equal(r.receipt,null);assert.equal(r.current[0].matchesReceipt,null);assert.equal(f.writes().length,0);
});

test('invalid, missing, duplicated, foreign or extra receipt fields stay recoverable',async()=>{
  const changes=[r=>{r.event_id=id();},r=>{r.operation='path_reset';},r=>{r.results=[];},r=>{r.results.push(cp(r.results[0]));},
    r=>{r.results[0].owner_id=OTHER;},r=>{r.results[0].language_code='ja';},r=>{r.results[0].topic_id='private';},
    r=>{r.results[0].before.enabled=true;},r=>{r.results[0].after.enabled=false;},r=>{r.results[0].changed=false;},
    r=>{r.results[0].previous_revision=8;},r=>{r.results[0].permission_revision=9;},r=>{r.results[0].after.device=true;},
    r=>{r.replayed='true';},r=>{r.source='device';},r=>{delete r.results[0].before;}];
  for(const change of changes) {
    const f=setup();f.faults.after=(name,args,data)=>{if(name.endsWith('path_control'))change(data);return {data,error:null};};
    assert.equal((await f.send()).status,'pending',change.toString());assert.equal(f.list()[0].receipt,null);
  }
});

test('full timestamp precision rejects an earlier reset in the same millisecond and accepts the next microsecond',async()=>{
  const before='2026-11-29T12:00:00.123456+00:00';
  for(const [after,expected] of [['2026-11-29T12:00:00.123455+00:00','pending'],['2026-11-29T12:00:00.123457+00:00','confirmed']]) {
    const f=setup({operation:'path_reset',snapshot:baseline({reset_at:before})});
    f.faults.after=(name,args,data)=>{
      if(name.endsWith('path_control')){data.results[0].after.reset_at=after;f.current().reset_at=after;}return {data,error:null};
    };
    assert.equal((await f.send()).status,expected);
  }
  assert.equal(setup().API.instant('2026-11-29T21:00:00.123456+09:00'),setup().API.instant(before));
});

test('a lower or contradictory current revision cannot make an acknowledged change look current',async()=>{
  for(const change of [b=>{b.permission_revision=7;},b=>{b.manual_unlocks=[];}]) {
    const f=setup();f.faults.after=(name,args,data)=>{if(name.endsWith('path_snapshot'))change(data);return {data,error:null};};
    assert.equal((await f.send()).status,'acknowledged');assert.ok(f.list()[0].receipt);
  }
});

test('batch target set validates independent of server ordering and dispatches exact original list once',async()=>{
  const f=setup(),second=baseline({owner_id:OTHER,email:'second@example.invalid',permission_revision:12});
  f.server.snapshots.set(second.email+'|my',cp(second));
  const d=f.store.make(ADMIN,'manual_unlock',[{snapshot:second,topicId:'colours',enabled:true},{snapshot:baseline(),topicId:'food',enabled:true}]);
  f.faults.after=(name,args,data)=>{if(name.endsWith('path_control'))data.results.reverse();return {data,error:null};};
  const r=await f.send(d);assert.equal(r.status,'confirmed');assert.equal(r.current.length,2);assert.equal(f.writes().length,1);
  assert.equal(f.writes()[0].args.p_changes[0].owner_id,OTHER);
});

test('batch rejects duplicate owner, empty/oversized batch, changed revision, unknown fields and unsafe versions',()=>{
  const f=setup(),item={snapshot:baseline(),topicId:'food',enabled:true};
  for(const items of [[],[item,item],Array(51).fill(item)])assert.throws(()=>f.store.make(ADMIN,'manual_unlock',items));
  for(const change of [d=>{d.changes[0].expected_revision++;},d=>{d.changes[0].email=EMAIL;},
    d=>{d.baselines[0].permission_revision=Number.MAX_SAFE_INTEGER+1;},d=>{d.createdAt='now';},
    d=>{d.actorId=OTHER_ADMIN;},d=>{d.changes[0].enabled=1;}]) {
    const d=cp(f.draft);change(d);assert.throws(()=>f.API.validate(d));
  }
});

test('fifty distinct original targets fit the server bound but oversized payloads are rejected',()=>{
  const f=setup();const items=Array.from({length:50},(_,i)=>({snapshot:baseline({owner_id:`60000000-0000-4000-8000-${String(i).padStart(12,'0')}`,email:`learner${i}@example.invalid`}),topicId:'food',enabled:true}));
  assert.equal(f.store.make(ADMIN,'manual_unlock',items).changes.length,50);
  const huge=cp(f.draft);huge.baselines[0].allowed_topics=Array.from({length:10000},(_,i)=>String(i)+'x'.repeat(180));
  assert.throws(()=>f.API.validate(huge));
});

test('server stale, denied, collision and historical errors retain original event without rebasing',async()=>{
  for(const code of ['40001','42501','23505','22023']) {
    const f=setup();f.faults.before=async()=>{};f.client.rpc=async(name,args)=>{f.calls.push({name,args:cp(args)});return {data:null,error:{code,message:'synthetic'}};};
    assert.equal((await f.send()).status,'blocked');assert.equal(f.list()[0].draft.changes[0].expected_revision,7);
    assert.equal(f.list()[0].draft.eventId,f.draft.eventId);assert.equal(f.writes().length,1);
  }
});

test('unverified auth and offline bridge state block all mutation',async()=>{
  for(const mode of ['auth','offline','wrong','missing-guard']) {
    const f=setup();let opts=f.options();
    if(mode==='auth')f.faults.authError={message:'unavailable'};
    if(mode==='offline')opts.offlineClient=true;
    if(mode==='wrong')f.switchTo(OTHER_ADMIN);
    if(mode==='missing-guard')delete opts.isCurrent;
    const r=await f.send(f.draft,opts);assert.ok(['blocked','stale'].includes(r.status));assert.equal(f.writes().length,0);
  }
});

test('A to B to A during request cannot publish a receipt or current state into a later control',async()=>{
  const f=setup(),arrived=point(),resume=point();
  f.faults.after=async(name,args,data)=>{if(name.endsWith('path_control')){arrived.resolve();await resume.promise;}return {data,error:null};};
  const job=f.send();await arrived.promise;f.switchTo(OTHER_ADMIN);f.switchTo(ADMIN);resume.resolve();
  const result=await job;assert.equal(result.status,'stale');assert.equal(result.receipt,null);
  assert.equal(f.list()[0].receipt,null);assert.equal(f.current().permission_revision,8);
});

test('a changed generation during getUser prevents dispatch and reads',async()=>{
  const f=setup();f.faults.auth=async()=>{f.switchTo(OTHER_ADMIN);f.switchTo(ADMIN);};
  assert.equal((await f.send()).status,'stale');assert.equal(f.calls.length,0);
});

test('concurrent same event calls do not create a second dispatch or result for a different capture',async()=>{
  const f=setup(),arrived=point(),resume=point();
  f.faults.before=async name=>{if(name.endsWith('path_control')){arrived.resolve();await resume.promise;}};
  const one=f.send();await arrived.promise;const two=await f.send();assert.equal(two.code,'KG_ADMIN_BUSY');
  resume.resolve();assert.equal((await one).status,'confirmed');assert.equal(f.writes().length,1);
});

test('receipt persistence failure keeps an exact pending original; no success is claimed',async()=>{
  const f=setup();f.storage.silentSet=k=>k.startsWith(f.API.prefixes.receipt);
  const r=await f.send();assert.equal(r.status,'storage-error');assert.ok(r.receipt);assert.equal(f.list()[0].receipt,null);
  f.storage.silentSet=null;assert.equal((await f.send()).status,'confirmed');assert.deepEqual(f.writes()[0].args,f.writes()[1].args);
});

test('explicit archive requires a verified receipt and never sends a server mutation',async()=>{
  const f=setup();f.store.put(f.draft);await assert.rejects(()=>f.store.archive(f.draft),/recovery/);
  await f.send();const count=f.writes().length;await f.store.archive(f.draft);
  assert.equal(f.list().length,0);assert.equal(f.writes().length,count);assert.equal((await f.send()).status,'discarded');
  assert.equal(f.storage.values.size,1,'only a minimal exact terminal marker remains');
  assert.doesNotMatch([...f.storage.values.values()][0],/learner@example|food|expected_revision/);
});

test('discard marks exact event before cleanup and late response cannot resurrect it',async()=>{
  const f=setup(),arrived=point(),resume=point();
  f.faults.after=async(name,args,data)=>{if(name.endsWith('path_control')){arrived.resolve();await resume.promise;}return {data,error:null};};
  const job=f.send();await arrived.promise;await f.store.discard(f.draft);resume.resolve();
  assert.equal((await job).status,'discarded');assert.equal(f.list().length,0);assert.equal((await f.send()).status,'discarded');
  assert.equal(f.server.events.size,1,'local discard does not undo a server commit');
});

test('a cross-tab discard during preflight auth is checked before dispatch',async()=>{
  const f=setup();let once=true;f.faults.auth=async()=>{if(once){once=false;await f.store.discard(f.draft);}};
  assert.equal((await f.send()).status,'discarded');assert.equal(f.writes().length,0);
});

test('a cross-tab acknowledgement during auth changes the action to read only',async()=>{
  const f=setup(),other=f.API.createStore({storage:f.storage});let once=true;
  f.faults.auth=async()=>{
    if(!once)return;once=false;
    const r={event_id:f.draft.eventId,operation:'manual_unlock',replayed:false,results:[{owner_id:LEARNER,
      language_code:'my',topic_id:'food',changed:true,previous_revision:7,permission_revision:8,before:{enabled:false},after:{enabled:true}}]};
    other.acknowledge(f.draft,r);f.current().permission_revision=8;f.current().manual_unlocks=['food'];
  };
  assert.equal((await f.send()).status,'confirmed');assert.equal(f.writes().length,0);
});

test('cleanup failure retains visible recovery but a durable terminal blocks all later dispatch',async()=>{
  const f=setup();f.store.put(f.draft);f.storage.silentRemove=()=>true;
  await assert.rejects(()=>f.store.discard(f.draft),/recovery/);assert.equal(f.list()[0].terminal.state,'discarded');
  assert.equal((await f.send()).status,'discarded');assert.equal(f.writes().length,0);
  f.storage.silentRemove=null;await f.store.discard(f.draft);assert.equal(f.list().length,0);
});

test('an unsent draft whose first storage write failed can be discarded after storage recovers',async()=>{
  const f=setup();f.storage.failSet=()=>true;
  assert.throws(()=>f.store.put(f.draft));assert.equal(f.storage.values.size,0);
  await assert.rejects(()=>f.store.discard(f.draft),/recovery/);
  f.storage.failSet=null;const marker=await f.store.discard(f.draft);
  assert.equal(marker.state,'discarded');assert.equal(f.list().length,0);assert.equal(f.writes().length,0);
  assert.equal((await f.send()).status,'discarded');
});

test('receipt orphan from an interleaved terminal race stays visible for exact cleanup',async()=>{
  const f=setup();await f.send();const saved=f.storage.getItem(f.receiptKey());
  await f.store.discard(f.draft);f.storage.setItem(f.receiptKey(),saved);
  assert.equal(f.list()[0].draft.eventId,f.draft.eventId);assert.equal(f.list()[0].terminal.state,'discarded');
  await f.store.discard(f.list()[0].draft);assert.equal(f.list().length,0);
});

test('same-key changed payload and malformed markers never overwrite or send another request',async()=>{
  const f=setup();f.store.put(f.draft);const d=cp(f.draft);d.changes[0].enabled=false;
  assert.equal((await f.send(d)).status,'storage-error');assert.equal(f.writes().length,0);
  assert.deepEqual(cp(f.list()[0].draft),cp(f.draft));
  f.storage.setItem(f.API.prefixes.discard+f.draft.actorId+':'+f.draft.eventId,'{}');
  assert.equal((await f.send()).status,'storage-error');assert.equal(f.writes().length,0);
});

test('account listing and export include only its own event namespace and preserve unrelated device data',async()=>{
  const f=setup();f.storage.setItem('kg-chart-outbox','untouched');f.storage.setItem('kg-admin-theme','dark');f.store.put(f.draft);
  assert.equal(f.store.list(OTHER_ADMIN).length,0);assert.equal(Object.keys(JSON.parse(f.store.exportAll(OTHER_ADMIN)).records).length,0);
  await f.store.discard(f.draft);assert.equal(f.storage.getItem('kg-chart-outbox'),'untouched');assert.equal(f.storage.getItem('kg-admin-theme'),'dark');
});

test('malformed device record is surfaced and exported without sending, deleting or inventing an ID',()=>{
  const f=setup();f.storage.setItem(f.pendingKey(),'{broken');const rows=f.list();
  assert.equal(rows.length,1);assert.equal(rows[0].draft,null);assert.ok(rows[0].storageError);
  assert.match(f.store.exportAll(ADMIN),/broken/);assert.equal(f.writes().length,0);assert.equal(f.storage.getItem(f.pendingKey()),'{broken');
});

test('auth change during async local discard leaves original owner recovery intact',async()=>{
  const arrived=point(),resume=point(),crypto={subtle:{async digest(...args){arrived.resolve();await resume.promise;return webcrypto.subtle.digest(...args);}}};
  const f=setup({API:api({crypto}).API});f.store.put(f.draft);let current=true;
  const job=f.store.discard(f.draft,()=>current);await arrived.promise;current=false;resume.resolve();
  await assert.rejects(()=>job,/administrator/);assert.equal(f.list().length,1);assert.equal(f.list()[0].terminal,null);
});
