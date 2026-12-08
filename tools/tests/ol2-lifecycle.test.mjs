import assert from 'node:assert/strict';
import test from 'node:test';
import '../../js/kg-ol2-lifecycle.js';
const {snapshot,actions,plan,ackMatches,readbackMatches,read,apply}=globalThis.KGOL2Lifecycle;
const actor='11000000-0000-4000-8000-000000000001',uid='22000000-0000-4000-8000-000000000001',email='alice@example.invalid';
const target={p_uid:uid,p_email:email},ja={language_code:'ja',topic_id:'food'},my={language_code:'my',topic_id:'animals'};
const transition=(from_state,to_state,previous_revision,revision=previous_revision+1,actor_id=actor)=>({actor_id,revision,previous_revision,from_state,to_state});
const active={contract:1,actor_id:actor,uid,email,mode:'restricted',state:'active',revision:4,
 languages:['ja'],topics:[ja],features:['chart'],available_languages:[],available_topics:[],identity_verified:true,restore_available:false,
 last_transition:transition('unbound','active',0,2)};
const disabled={...active,state:'disabled',revision:5,available_languages:['ja','my'],available_topics:[ja,my],restore_available:true,last_transition:transition('active','disabled',4)};
const revoked={...disabled,state:'revoked',revision:6,last_transition:transition('disabled','revoked',5)};
const restored={...active,revision:7,languages:['my'],topics:[my],last_transition:transition('revoked','active',6)};
const terminal={...revoked,revision:9007199254740991,available_languages:[],available_topics:[],restore_available:false,last_transition:transition('disabled','revoked',9007199254740990)};
const aDisable=plan(active,'disabled'),aRevoke=plan(disabled,'revoked'),aRestore=plan(revoked,'active',['my'],[my]);
const ack=(a)=>({uid:a.p_uid,mode:'restricted',state:a.p_to_state,revision:a.p_expected_revision+1});
const allFeatures=['chart','quiz.words'],catalogRows=allFeatures.map(feature_key=>({feature_key,is_active:true}));
test('all retained states use exact UID/email and audit',()=>{
 for(const b of [active,disabled,revoked,restored,terminal])assert.deepEqual(snapshot(b,target,actor),b);
 assert.deepEqual(actions(active),['disabled','revoked']);assert.deepEqual(actions(disabled),['revoked','active']);
 assert.deepEqual(actions(revoked),['active']);assert.deepEqual(actions(terminal),[]);
});
test('close retains selection even if identity unconfirmed or features held',()=>{
 const b={...active,identity_verified:false,features:['chart','progress']};
 assert.deepEqual(snapshot(b,target,actor),b);assert.deepEqual(actions(b),['disabled','revoked']);
 for(const to of ['disabled','revoked'])assert.deepEqual(plan(b,to),{...target,p_expected_revision:4,p_to_state:to,p_languages:null,p_topics:null,p_features:null});
});
test('ordinary limit allows terminal closure but not restore',()=>{
 const b={...disabled,revision:9007199254740990,restore_available:false,available_languages:[],available_topics:[]};
 assert.deepEqual(snapshot(b,target,actor),b);assert.deepEqual(actions(b),['revoked']);assert.equal(plan(b,'revoked').p_expected_revision,9007199254740990);
 assert.ok(readbackMatches(terminal,b,plan(b,'revoked'),actor));
});
test('same exact retained account and complete reviewed restore scope',()=>{
 assert.deepEqual(aRestore,{...target,p_expected_revision:6,p_to_state:'active',p_languages:['my'],p_topics:[my],p_features:['chart']});
 assert.deepEqual(plan(revoked,'active',['ja'],[ja]).p_languages,['ja'],'unchanged stored selection can restore closed learner');
 for(const [b,a,after] of [[active,aDisable,disabled],[disabled,aRevoke,revoked],[revoked,aRestore,restored]]){assert.ok(ackMatches(ack(a),a));assert.ok(readbackMatches(after,b,a,actor));}
});
for(const [name,patch] of Object.entries({
 foreign:{uid:actor},wrongActor:{actor_id:uid},wrongEmail:{email:'wrong@example.invalid'},state:{state:'legacy'},
 mode:{mode:'legacy'},revision:{revision:'4'},terminalActive:{revision:9007199254740991},zero:{revision:0},
 duplicate:{languages:['ja','ja']},topic:{topics:[my]},extra:{raw_allowlist_row:{}},feature:{features:['chart','chart']},
 noAudit:{last_transition:null},foreignAuditState:{last_transition:transition('active','disabled',3)},
 futureAudit:{last_transition:transition('unbound','active',0,5)},badAuditRevision:{last_transition:transition('disabled','active',1,3)},
 wrongAuditShape:{last_transition:{...active.last_transition,details:{}}},unexpectedCatalog:{available_languages:['ja']},
 activeRestore:{restore_available:true,available_languages:['ja'],available_topics:[ja]},nonBoolean:{identity_verified:1}
}))test('reject malformed snapshot '+name,()=>assert.throws(()=>snapshot({...active,...patch},target,actor)));
for(const [name,b,to,l,t] of [
 ['same state',active,'active',null,null],['disabled twice',disabled,'disabled',null,null],['revoked disable',revoked,'disabled',null,null],
 ['terminal',terminal,'active',['ja'],[ja]],['close with selection',active,'disabled',['ja'],[ja]],
 ['restore absent selection',revoked,'active',null,null],['restore empty',revoked,'active',[],[]],
 ['restore missing topic',revoked,'active',['ja','my'],[ja]],['restore duplicate',revoked,'active',['my'],[my,my]],
 ['restore hidden',revoked,'active',['my'],[{...my,topic_id:'hidden'}]],
 ['restore unverified',{...revoked,identity_verified:false,restore_available:false,available_languages:[],available_topics:[]},'active',['ja'],[ja]],
 ['restore held features',{...revoked,features:['chart','progress'],restore_available:false,available_languages:[],available_topics:[]},'active',['ja'],[ja]]
])test('reject lifecycle plan '+name,()=>assert.throws(()=>plan(b,to,l,t)));
test('false restoration eligibility cannot expose catalog or held feature restore',()=>{
 for(const b of [{...revoked,identity_verified:false},{...revoked,features:['chart','progress']},{...revoked,restore_available:false},{...revoked,revision:9007199254740990}])assert.throws(()=>snapshot(b,target,actor));
});
function fixture({baseline=active,args=aDisable,availableFeatures=allFeatures,reply={data:ack(args),error:null},projection={data:disabled,error:null},catalog={data:catalogRows,error:null},auth=[actor,actor,actor],onWrite,onRead,onCatalog}={}){
 const calls=[],catalogCalls=[];let generation=true,i=0;
 const sb={auth:{getUser:async()=>({data:{user:{id:auth[i++]??null}},error:null})},
  from:table=>{const query={table};return {select(columns){query.columns=columns;return this;},in(column,values){query.filter={column,values};return this;},limit(count){query.limit=count;return this;},then(resolve,reject){catalogCalls.push(query);onCatalog?.(()=>generation=false);return (catalog instanceof Error?Promise.reject(catalog):Promise.resolve(catalog)).then(resolve,reject);}};},
  rpc:async(name,body)=>{calls.push([name,body]);if(name==='kg_chart_ol1b_learner_lifecycle'){onWrite?.(()=>generation=false);if(reply instanceof Error)throw reply;return reply;}
   if(name==='kg_chart_ol2_admin_lifecycle_state'){onRead?.(()=>generation=false);return projection;}throw Error('Unexpected RPC');}};
 return {calls,catalogCalls,run:(a=args)=>apply({sb,actorId:actor,current:()=>generation,baseline,args:a,availableFeatures}),read:()=>read({sb,actorId:actor,current:()=>generation,target})};
}
test('read current revoked identity and bounded feature catalog without roster',async()=>{
 const x=fixture({projection:{data:revoked,error:null}});assert.deepEqual(await x.read(),{kind:'read',data:revoked,availableFeatures:allFeatures});assert.deepEqual(x.calls,[['kg_chart_ol2_admin_lifecycle_state',target]]);
 assert.deepEqual(x.catalogCalls,[{table:'kg_chart_access_feature_catalog',columns:'feature_key,is_active',filter:{column:'feature_key',values:[...allFeatures,'cards']},limit:4}]);
});
for(const [name,baseline,args,after] of [['disable',active,aDisable,disabled],['revoke',disabled,aRevoke,revoked],['restore',revoked,aRestore,restored]])test('one atomic '+name+' and exact state/audit readback',async()=>{
 const x=fixture({baseline,args,projection:{data:after,error:null}});assert.deepEqual(await x.run(),{kind:'confirmed',data:after});
 assert.deepEqual(x.calls,[['kg_chart_ol1b_learner_lifecycle',args],['kg_chart_ol2_admin_lifecycle_state',target]]);
});
test('altered revision, identity, state or grant payload never dispatched',async()=>{
 for(const a of [{...aDisable,p_expected_revision:5},{...aDisable,p_uid:actor},{...aDisable,p_email:'else@example.invalid'},
 {...aDisable,p_to_state:'active'},{...aDisable,p_languages:['ja']},{...aDisable,p_features:['chart']},{...aDisable,extra:true}]){
  const x=fixture();assert.equal((await x.run(a)).kind,'not-sent');assert.equal(x.calls.length,0);
 }
});
for(const [name,opts,kind] of [
 ['wrong actor before mutation',{auth:[uid]},'actor-unverified'],
 ['wrong actor after mutation',{auth:[actor,uid]},'actor-unverified'],
 ['wrong actor after readback',{auth:[actor,actor,uid]},'actor-unverified'],
 ['invalidated after mutation',{onWrite:stop=>stop()},'actor-unverified'],
 ['invalidated after readback',{onRead:stop=>stop()},'actor-unverified'],
 ['stale refusal',{reply:{data:null,error:{code:'40001'}},projection:{data:active,error:null}},'rejected'],
 ['gateway conflict refusal',{reply:{data:null,error:{code:'PT409'}},projection:{data:active,error:null}},'rejected'],
 ['lost acknowledgement',{reply:Error('network')},'unknown'],
 ['wrong acknowledgement',{reply:{data:{...ack(aDisable),uid:actor},error:null}},'unknown'],
 ['readback error',{projection:{data:null,error:{code:'42501'}}},'unknown'],
 ['wrong stored grants',{projection:{data:{...disabled,languages:['my'],topics:[my]},error:null}},'unknown'],
 ['wrong audit actor',{projection:{data:{...disabled,last_transition:transition('active','disabled',4,5,uid)},error:null}},'unknown'],
 ['newer revision',{projection:{data:{...disabled,revision:6},error:null}},'unknown']
])test(name,async()=>{
 const x=fixture(opts),result=await x.run();assert.equal(result.kind,kind);
 assert.ok(x.calls.filter(c=>c[0]==='kg_chart_ol1b_learner_lifecycle').length<=1);
 if(name==='lost acknowledgement')assert.equal(result.matchingCurrent,true);
 if(name==='wrong audit actor')assert.equal(result.matchingCurrent,false);
 if(name==='newer revision')assert.equal(result.newer,true);
});
test('initial restorable catalog read is fenced by actor and generation checks',async()=>{
 for(const opts of [{onCatalog:stop=>stop()},{auth:[actor,uid]}]){
  const x=fixture({projection:{data:revoked,error:null},...opts});assert.equal((await x.read()).kind,'actor-unverified');
  assert.equal(x.catalogCalls.length,1);assert.equal(x.calls.filter(c=>c[0]==='kg_chart_ol1b_learner_lifecycle').length,0);
 }
});
test('restore retains available prior quiz or explicitly selects Chart-only',()=>{
 const quiz={...revoked,features:allFeatures};assert.deepEqual(snapshot(quiz,target,actor),quiz);
 const retained=plan(quiz,'active',['ja'],[ja],quiz.features,allFeatures);
 assert.deepEqual(retained.p_features,allFeatures);
 assert.deepEqual(plan(quiz,'active',['ja'],[ja],['chart'],allFeatures).p_features,['chart']);
 assert.throws(()=>plan(quiz,'active',['ja'],[ja]),'default cannot silently discard an unavailable prior quiz grant');
 assert.throws(()=>plan(quiz,'active',['ja'],[ja],allFeatures,['chart']));
 assert.deepEqual(plan(quiz,'active',['ja'],[ja],['chart'],['chart']).p_features,['chart']);
 assert.deepEqual(plan(revoked,'active',['ja'],[ja],['quiz.words','chart'],allFeatures).p_features,allFeatures);
 for(const features of [[],['quiz.words'],['chart','progress'],['chart','quiz.words','offline.pack']])assert.throws(()=>plan(quiz,'active',['ja'],[ja],features,allFeatures));
});
test('catalog failure withholds quiz restore while emergency closure preserves any stored features',async()=>{
 assert.deepEqual(actions(revoked,null),['active']);assert.deepEqual(actions(disabled,null),['revoked','active']);assert.deepEqual(actions(active,null),['disabled','revoked']);
 assert.deepEqual(actions(revoked,[]),[],'successful catalog without Chart cannot use projection fallback');
 const quiz={...revoked,features:allFeatures},requested=plan(quiz,'active',['ja'],[ja],allFeatures,allFeatures);
 const blocked=fixture({baseline:quiz,args:requested,availableFeatures:null});assert.equal((await blocked.run()).kind,'not-sent');assert.deepEqual(blocked.calls,[]);
 for(const features of [allFeatures,['chart','progress','offline.pack']]){
  const b={...active,features},after={...disabled,features,restore_available:false,available_languages:[],available_topics:[]};
  const x=fixture({baseline:b,projection:{data:after,error:null},availableFeatures:null,catalog:{data:null,error:{code:'42501'}}});
  assert.equal((await x.run()).kind,'confirmed');assert.deepEqual(x.calls[0][1],aDisable);
  assert.deepEqual(after.features,features);assert.ok(readbackMatches(after,b,aDisable,actor));
 }
});
test('catalog failure permits explicitly reviewed Chart-only restoration',async()=>{
 const quiz={...revoked,features:allFeatures},args=plan(quiz,'active',['my'],[my],['chart'],null);
 const x=fixture({baseline:quiz,args,availableFeatures:null,catalog:{data:null,error:{code:'42501'}},projection:{data:restored,error:null}});
 assert.equal((await x.run()).kind,'confirmed');assert.deepEqual(x.calls[0][1].p_features,['chart']);
});
for(const [name,catalog] of [
 ['refusal',{data:null,error:{code:'42501'}}],['network',Error('catalog unavailable')],
 ['duplicate',{data:[catalogRows[0],catalogRows[0]],error:null}],
 ['unknown feature',{data:[{feature_key:'progress',is_active:true}],error:null}],
 ['unbounded',{data:[...catalogRows,{feature_key:'cards',is_active:true},catalogRows[0]],error:null}],
 ['extra field',{data:[{...catalogRows[0],label:'Chart'}],error:null}]
])test('catalog '+name+' retains readable lifecycle state',async()=>{
 const x=fixture({projection:{data:revoked,error:null},catalog});assert.deepEqual(await x.read(),{kind:'read',data:revoked,availableFeatures:null});
});
test('inactive optional quiz can only be explicitly narrowed during restore',async()=>{
 const quiz={...revoked,features:allFeatures},catalog={data:[catalogRows[0],{feature_key:'quiz.words',is_active:false}],error:null};
 const x=fixture({projection:{data:quiz,error:null},catalog});assert.deepEqual((await x.read()).availableFeatures,['chart']);
 assert.deepEqual(actions(quiz,['chart']),['active']);assert.throws(()=>plan(quiz,'active',['my'],[my],allFeatures,['chart']));
 const args=plan(quiz,'active',['my'],[my],['chart'],['chart']);
 assert.equal((await fixture({baseline:quiz,args,availableFeatures:['chart'],catalog,projection:{data:restored,error:null}}).run()).kind,'confirmed');
});
test('quiz restore confirms only exact saved feature set and audit',async()=>{
 const quiz={...revoked,features:allFeatures},args=plan(quiz,'active',['my'],[my],allFeatures,allFeatures),saved={...restored,features:allFeatures};
 assert.equal((await fixture({baseline:quiz,args,projection:{data:saved,error:null}}).run()).kind,'confirmed');
 const x=fixture({baseline:quiz,args,projection:{data:restored,error:null}}),out=await x.run();
 assert.equal(out.kind,'unknown');assert.equal(out.matchingCurrent,false);assert.equal(x.calls.filter(c=>c[0]==='kg_chart_ol1b_learner_lifecycle').length,1);
 assert.equal((await fixture({baseline:quiz,args,projection:{data:saved,error:null},catalog:{data:null,error:{code:'42501'}}}).run()).kind,'confirmed');
});
test('active and non-restorable reads never request or wait for optional catalog',{timeout:1000},async()=>{
 for(const data of [active,terminal,{...disabled,features:['chart','progress'],restore_available:false,available_languages:[],available_topics:[]}]){
  const x=fixture({projection:{data,error:null},catalog:new Promise(()=>{})});assert.deepEqual(await x.read(),{kind:'read',data,availableFeatures:null});assert.deepEqual(x.catalogCalls,[]);
 }
});
test('lifecycle readback never waits for catalog, including disabled to revoked',{timeout:1000},async()=>{
 for(const [baseline,args,data] of [[active,aDisable,disabled],[disabled,aRevoke,revoked],[revoked,aRestore,restored]]){
  const x=fixture({baseline,args,projection:{data,error:null},catalog:new Promise(()=>{})});assert.deepEqual(await x.run(),{kind:'confirmed',data});assert.deepEqual(x.catalogCalls,[]);
 }
});
test('pending restoration catalog times out to reviewed Chart-only selection and ignores late reply',{timeout:6000},async()=>{
 let release;const catalog=new Promise(resolve=>{release=resolve;}),quiz={...revoked,features:allFeatures};
 const x=fixture({projection:{data:quiz,error:null},catalog}),out=await x.read();
 assert.deepEqual(out,{kind:'read',data:quiz,availableFeatures:null});assert.equal(x.catalogCalls.length,1);
 assert.throws(()=>plan(out.data,'active',['ja'],[ja],allFeatures,out.availableFeatures));
 assert.deepEqual(plan(out.data,'active',['ja'],[ja],['chart'],out.availableFeatures).p_features,['chart']);
 release({data:catalogRows,error:null});await new Promise(resolve=>setImmediate(resolve));
 assert.equal(out.availableFeatures,null);assert.equal(x.calls.filter(c=>c[0]==='kg_chart_ol1b_learner_lifecycle').length,0);
});
