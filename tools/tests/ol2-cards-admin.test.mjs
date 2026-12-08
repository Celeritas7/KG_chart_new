import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const gate='const KG_OL2_ADMIN_CARDS_ENABLED = true;';
const source=path=>readFileSync(new URL('../../js/'+path,import.meta.url),'utf8');
function load(path,name,enabled){
 const code=source(path);assert.equal(code.split(gate).length,2);
 const scope={setTimeout,clearTimeout};
 // Enabled tests run exact released source. Only gate-off regressions use a fixture substitution.
 runInNewContext(enabled?code:code.replace(gate,gate.replace('true','false')),scope);
 return scope[name];
}
const actor='11000000-0000-4000-8000-000000000001',uid='22000000-0000-4000-8000-000000000001',email='fictional@example.invalid';
const target={p_uid:uid,p_email:email},topic={language_code:'ja',topic_id:'food'};
const replacement={contract:1,actor_id:actor,uid,email,mode:'restricted',state:'active',revision:4,
 languages:['ja'],topics:[topic],features:['chart'],available_languages:['ja'],available_topics:[topic],chart_available:true};
const active={contract:1,actor_id:actor,uid,email,mode:'restricted',state:'active',revision:4,
 languages:['ja'],topics:[topic],features:['chart'],available_languages:[],available_topics:[],identity_verified:true,restore_available:false,
 last_transition:{actor_id:actor,revision:1,previous_revision:0,from_state:'unbound',to_state:'active'}};
const revoked={...active,state:'revoked',revision:5,available_languages:['ja'],available_topics:[topic],restore_available:true,
 last_transition:{actor_id:actor,revision:5,previous_revision:4,from_state:'active',to_state:'revoked'}};
const all=['chart','quiz.words','cards'],json=x=>JSON.parse(JSON.stringify(x));
const sets=[['chart'],['chart','quiz.words'],['chart','cards'],['chart','cards','quiz.words']];
const invalid=[[],['cards'],['quiz.words','cards'],['chart','cards','cards'],['chart','progress'],['chart','cards','offline.pack'],['chart','quiz.picture'],['chart','cards','unknown']];
for(const enabled of [false,true]){
 const R=load('kg-ol2-managed-replacement.js','KGOL2ManagedReplacement',enabled);
 const L=load('kg-ol2-lifecycle.js','KGOL2Lifecycle',enabled);
 test('complete feature selection, gate '+enabled,()=>{
  for(const before of sets)for(const after of sets){
   const b={...replacement,features:before};
   const allowed=JSON.stringify(before)!==JSON.stringify(after)&&(enabled||!before.includes('cards')&&!after.includes('cards'));
   if(allowed){
    const p=R.selection(b,['ja'],[topic],after,all);
    assert.deepEqual(json(p.p_features),[...after].sort());assert.equal(p.p_expected_revision,4);
   }else assert.throws(()=>R.selection(b,['ja'],[topic],after,all));
  }
  for(const f of invalid)assert.throws(()=>R.selection(replacement,['ja'],[topic],f,all));
  assert.throws(()=>R.selection(replacement,['ja'],[topic],['chart','cards'],['chart']));
 });
 test('explicit restoration and emergency closure, gate '+enabled,()=>{
  for(const features of sets){
   const b={...revoked,features};
   if(enabled||!features.includes('cards')){
    assert.ok(L.snapshot(b,target,actor));
    for(const desired of sets){
     if(enabled||!desired.includes('cards'))assert.deepEqual(json(L.plan(b,'active',['ja'],[topic],desired,all).p_features),[...desired].sort());
     else assert.throws(()=>L.plan(b,'active',['ja'],[topic],desired,all));
    }
   }else assert.throws(()=>L.snapshot(b,target,actor));
  }
  for(const f of invalid)assert.throws(()=>L.plan(revoked,'active',['ja'],[topic],f,all));
  assert.throws(()=>L.plan(revoked,'active',['ja'],[topic],['chart','cards'],['chart']));
  for(const features of [...sets,['chart','unknown']]){
   const b={...active,features};
   assert.ok(L.snapshot(b,target,actor));
   for(const to of ['disabled','revoked']){
    const p=L.plan(b,to);
    assert.equal(p.p_features,null);assert.equal(p.p_languages,null);assert.equal(p.p_topics,null);
   }
  }
 });
 for(const [name,api,b,readName] of [['replace',R,replacement,'kg_chart_ol2_admin_managed_grants'],['restore',L,revoked,'kg_chart_ol2_admin_lifecycle_state']]){
  test(name+' bounded catalog and gate '+enabled,async()=>{
   for(const rows of [
    [{feature_key:'chart',is_active:true},{feature_key:'quiz.words',is_active:true},{feature_key:'cards',is_active:true}],
    [{feature_key:'chart',is_active:true},{feature_key:'cards',is_active:false}],
    [{feature_key:'chart',is_active:true},{feature_key:'cards',is_active:true},{feature_key:'progress',is_active:true}],
    [{feature_key:'chart',is_active:true},{feature_key:'cards',is_active:true},{feature_key:'cards',is_active:true}]
   ]){
    let filter,limit;const calls=[];
    const sb={auth:{getUser:async()=>({data:{user:{id:actor}}})},rpc:async(n,a)=>{calls.push([n,a]);return {data:b};},
     from:()=>({select(){return this;},in(_,f){filter=f;return this;},limit(n){limit=n;return Promise.resolve({data:rows});}})};
    const out=await api.read({sb,actorId:actor,current:()=>true,target});
    const permitted=enabled?all:all.slice(0,2);
    assert.deepEqual(json(filter),permitted);assert.equal(limit,permitted.length+1);
    assert.deepEqual(json(calls),[[readName,target]]);
    const valid=rows.every(x=>permitted.includes(x.feature_key))&&new Set(rows.map(x=>x.feature_key)).size===rows.length;
    assert.deepEqual(json(out.availableFeatures),valid?permitted.filter(f=>rows.some(x=>x.feature_key===f&&x.is_active)):null);
   }
  });
 }
}
test('exact confirmation, no blind resend or widening for Cards',async()=>{
 const R=load('kg-ol2-managed-replacement.js','KGOL2ManagedReplacement',true);
 const L=load('kg-ol2-lifecycle.js','KGOL2Lifecycle',true);
 for(const mode of ['replacement','restore']){
  const b=mode==='replacement'?replacement:revoked,api=mode==='replacement'?R:L;
  const args=mode==='replacement'?R.selection(b,['ja'],[topic],all,all):L.plan(b,'active',['ja'],[topic],all,all);
  const ack={uid,mode:'restricted',state:'active',revision:b.revision+1};
  const after=mode==='replacement'?{...b,revision:b.revision+1,features:args.p_features}:
   {...active,revision:b.revision+1,features:args.p_features,last_transition:{actor_id:actor,revision:b.revision+1,previous_revision:b.revision,from_state:'revoked',to_state:'active'}};
  for(const fault of ['none','lost','wrong-features','tampered-payload']){
   const calls=[],mutation=mode==='replacement'?'kg_chart_ol1b_replace_grants':'kg_chart_ol1b_learner_lifecycle';
   const sb={auth:{getUser:async()=>({data:{user:{id:actor}}})},rpc:async(n,p)=>{calls.push([n,p]);if(n===mutation){if(fault==='lost')throw Error('lost response');return {data:ack};}
     return {data:fault==='wrong-features'?{...after,features:['chart']}:after};}};
   const ctx={sb,actorId:actor,current:()=>true,baseline:b,availableFeatures:all,args:fault==='tampered-payload'?{...args,p_features:['chart','progress']}:args};
   const out=await (mode==='replacement'?api.replace(ctx):api.apply(ctx));
   assert.equal(out.kind,fault==='none'?'confirmed':fault==='tampered-payload'?'not-sent':'unknown');
   assert.equal(calls.filter(c=>c[0]===mutation).length,fault==='tampered-payload'?0:1);
  }
 }
});
