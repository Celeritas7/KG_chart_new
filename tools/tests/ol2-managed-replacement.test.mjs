import assert from 'node:assert/strict';
import test from 'node:test';
import '../../js/kg-ol2-managed-replacement.js';
const {snapshot,selection,read,replace,ackMatches,readbackMatches}=globalThis.KGOL2ManagedReplacement;
const actor='11000000-0000-4000-8000-000000000001',uid='22000000-0000-4000-8000-000000000001',email='alice@example.invalid';
const target={p_uid:uid,p_email:email},ja={language_code:'ja',topic_id:'food'},my={language_code:'my',topic_id:'animals'};
const baseline={contract:1,actor_id:actor,uid,email,mode:'restricted',state:'active',revision:4,
 languages:['ja'],topics:[ja],features:['chart'],available_languages:['ja','my'],available_topics:[ja,my],chart_available:true};
const args=selection(snapshot(baseline,target,actor),['my'],[my]);
const after={...baseline,revision:5,languages:['my'],topics:[my]};
const ack={uid,mode:'restricted',state:'active',revision:5};
test('exact complete replacement and retained stored vs eligible grants',()=>{
 assert.deepEqual(args,{...target,p_expected_revision:4,p_languages:['my'],p_topics:[my],p_features:['chart']});
 assert.ok(ackMatches(ack,args));assert.ok(readbackMatches(after,args));
 const hidden={...baseline,available_languages:['my'],available_topics:[my]};
 assert.deepEqual(snapshot(hidden,target,actor).topics,[ja]);assert.deepEqual(selection(hidden,['my'],[my]),args);
});
for(const [name,patch] of Object.entries({foreign:{uid:actor},wrongActor:{actor_id:uid},wrongEmail:{email:'wrong@example.invalid'},
 state:{state:'revoked'},mode:{mode:'legacy'},revision:{revision:'4'},terminal:{revision:9007199254740991},zero:{revision:0},
 duplicate:{languages:['ja','ja']},topic:{topics:[my]},catalog:{available_topics:[{...my,language_code:'xx'}]},
 extra:{raw_private_membership:[]},feature:{features:['chart','chart']}}))
 test('reject malformed snapshot '+name,()=>assert.throws(()=>snapshot({...baseline,...patch},target,actor)));
for(const [name,b,l,t] of [
 ['held features',{...baseline,features:['chart','progress']},['my'],[my]],
 ['chart unavailable',{...baseline,chart_available:false},['my'],[my]],
 ['revision exhausted',{...baseline,revision:9007199254740990},['my'],[my]],
 ['no change',baseline,['ja'],[ja]],['empty',baseline,[],[]],['no topics',baseline,['ja','my'],[ja]],
 ['duplicate',baseline,['my'],[my,my]],['not eligible',baseline,['my'],[{...my,topic_id:'hidden'}]]
])test('reject selection '+name,()=>assert.throws(()=>selection(b,l,t)));
function fixture({reply={data:ack,error:null},projection={data:after,error:null},auth=[actor,actor,actor],onWrite,onRead}={}){
 const calls=[];let generation=true,i=0;
 const sb={auth:{getUser:async()=>({data:{user:{id:auth[i++]??null}},error:null})},
  rpc:async(name,body)=>{calls.push([name,body]);if(name==='kg_chart_ol1b_replace_grants'){onWrite?.(()=>generation=false);if(reply instanceof Error)throw reply;return reply;}
   if(name==='kg_chart_ol2_admin_managed_grants'){onRead?.(()=>generation=false);return projection;}throw Error('Unexpected RPC');}};
 return {calls,run:(a=args)=>replace({sb,actorId:actor,current:()=>generation,baseline,args:a}),read:()=>read({sb,actorId:actor,current:()=>generation,target})};
}
test('read exact active identity',async()=>{const x=fixture({projection:{data:baseline,error:null}});assert.deepEqual(await x.read(),{kind:'read',data:baseline});assert.deepEqual(x.calls,[['kg_chart_ol2_admin_managed_grants',target]]);});
test('one atomic replace and current readback',async()=>{const x=fixture();assert.deepEqual(await x.run(),{kind:'confirmed',revision:5});assert.deepEqual(x.calls,[['kg_chart_ol1b_replace_grants',args],['kg_chart_ol2_admin_managed_grants',target]]);});
test('altered expected revision, target or feature never dispatched',async()=>{for(const a of [{...args,p_expected_revision:5},{...args,p_uid:actor},{...args,p_features:['chart','progress']}]){const x=fixture();assert.equal((await x.run(a)).kind,'not-sent');assert.equal(x.calls.length,0);}});
for(const [name,opts,kind] of [
 ['wrong actor before mutation',{auth:[uid]},'actor-unverified'],
 ['wrong actor after mutation',{auth:[actor,uid]},'actor-unverified'],
 ['wrong actor after readback',{auth:[actor,actor,uid]},'actor-unverified'],
 ['invalidated after mutation',{onWrite:stop=>stop()},'actor-unverified'],
 ['invalidated after readback',{onRead:stop=>stop()},'actor-unverified'],
 ['stale refusal',{reply:{data:null,error:{code:'40001'}},projection:{data:baseline,error:null}},'rejected'],
 ['gateway conflict refusal',{reply:{data:null,error:{code:'PT409'}},projection:{data:baseline,error:null}},'rejected'],
 ['lost acknowledgement',{reply:Error('network')},'unknown'],
 ['wrong acknowledgement',{reply:{data:{...ack,uid:actor},error:null}},'unknown'],
 ['readback error',{projection:{data:null,error:{code:'42501'}}},'unknown'],
 ['wrong grants',{projection:{data:{...after,languages:['ja'],topics:[ja]},error:null}},'unknown'],
 ['newer revision',{projection:{data:{...after,revision:6},error:null}},'unknown']
])test(name,async()=>{const x=fixture(opts);const result=await x.run();assert.equal(result.kind,kind);assert.ok(x.calls.filter(c=>c[0]==='kg_chart_ol1b_replace_grants').length<=1);if(name==='lost acknowledgement')assert.equal(result.matchingCurrent,true);if(name==='newer revision')assert.equal(result.newer,true);});
