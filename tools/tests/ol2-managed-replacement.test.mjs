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
const allFeatures=['chart','quiz.words'],catalogRows=allFeatures.map(feature_key=>({feature_key,is_active:true}));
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
function fixture({baseline:before=baseline,availableFeatures=allFeatures,reply={data:ack,error:null},projection={data:after,error:null},catalog={data:catalogRows,error:null},auth=[actor,actor,actor],onWrite,onRead,onCatalog}={}){
 const calls=[],catalogCalls=[];let generation=true,i=0;
 const sb={auth:{getUser:async()=>({data:{user:{id:auth[i++]??null}},error:null})},
  from:table=>{const query={table};return {select(columns){query.columns=columns;return this;},in(column,values){query.filter={column,values};return this;},limit(count){query.limit=count;return this;},then(resolve,reject){catalogCalls.push(query);onCatalog?.(()=>generation=false);return (catalog instanceof Error?Promise.reject(catalog):Promise.resolve(catalog)).then(resolve,reject);}};},
  rpc:async(name,body)=>{calls.push([name,body]);if(name==='kg_chart_ol1b_replace_grants'){onWrite?.(()=>generation=false);if(reply instanceof Error)throw reply;return reply;}
   if(name==='kg_chart_ol2_admin_managed_grants'){onRead?.(()=>generation=false);return projection;}throw Error('Unexpected RPC');}};
 return {calls,catalogCalls,run:(a=args)=>replace({sb,actorId:actor,current:()=>generation,baseline:before,args:a,availableFeatures}),read:()=>read({sb,actorId:actor,current:()=>generation,target})};
}
test('read exact active identity and bounded current feature catalog separately',async()=>{
 const x=fixture({projection:{data:baseline,error:null}});assert.deepEqual(await x.read(),{kind:'read',data:baseline,availableFeatures:allFeatures});assert.deepEqual(x.calls,[['kg_chart_ol2_admin_managed_grants',target]]);
 assert.deepEqual(x.catalogCalls,[{table:'kg_chart_access_feature_catalog',columns:'feature_key,is_active',filter:{column:'feature_key',values:[...allFeatures,'cards']},limit:4}]);
});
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
test('initial catalog read is fenced by actor and generation checks',async()=>{
 for(const opts of [{onCatalog:stop=>stop()},{auth:[actor,uid]}]){
  const x=fixture({projection:{data:baseline,error:null},...opts});assert.equal((await x.read()).kind,'actor-unverified');
  assert.equal(x.catalogCalls.length,1);assert.equal(x.calls.filter(c=>c[0]==='kg_chart_ol1b_replace_grants').length,0);
 }
});
test('Word quiz add, retain and removal use complete canonical explicit selections',()=>{
 const add=selection(baseline,['ja'],[ja],['quiz.words','chart'],allFeatures),quiz={...baseline,features:allFeatures};
 assert.deepEqual(add.p_features,allFeatures);assert.deepEqual(add.p_languages,['ja']);
 assert.deepEqual(selection(quiz,['my'],[my],quiz.features,allFeatures).p_features,allFeatures);
 assert.deepEqual(selection(quiz,['ja'],[ja],['chart'],allFeatures).p_features,['chart']);
 assert.throws(()=>selection(quiz,['ja'],[ja]),'default never silently drops an unavailable prior quiz grant');
 for(const features of [[],['quiz.words'],['chart','progress'],['chart','quiz.words','offline.pack'],['chart','quiz.words','quiz.words']])
  assert.throws(()=>selection(baseline,['my'],[my],features,allFeatures));
});
test('unavailable optional quiz requires reviewed Chart-only narrowing',()=>{
 const quiz={...baseline,features:allFeatures};
 assert.throws(()=>selection(quiz,['ja'],[ja],allFeatures,['chart']));
 assert.deepEqual(selection(quiz,['ja'],[ja],['chart'],['chart']).p_features,['chart']);
 for(const availableFeatures of [[],['quiz.words']])assert.throws(()=>selection(baseline,['my'],[my],['chart'],availableFeatures));
 assert.deepEqual(selection(quiz,['ja'],[ja],['chart'],null).p_features,['chart'],'failed supplemental catalog can use verified Chart availability');
 assert.throws(()=>selection(quiz,['ja'],[ja],allFeatures,null));
});
for(const [name,catalog] of [
 ['refusal',{data:null,error:{code:'42501'}}],['network',Error('catalog unavailable')],
 ['unknown feature',{data:[{feature_key:'progress',is_active:true}],error:null}],
 ['duplicate',{data:[catalogRows[0],catalogRows[0]],error:null}],
 ['unbounded',{data:[...catalogRows,{feature_key:'cards',is_active:true},catalogRows[0]],error:null}],
 ['extra field',{data:[{...catalogRows[0],label:'Chart'}],error:null}],
 ['invalid active flag',{data:[{feature_key:'chart',is_active:'true'}],error:null}]
])test('catalog '+name+' preserves stored read but withholds optional quiz',async()=>{
 const x=fixture({projection:{data:baseline,error:null},catalog,availableFeatures:null});
 assert.deepEqual(await x.read(),{kind:'read',data:baseline,availableFeatures:null});
 const quizArgs=selection(baseline,['ja'],[ja],allFeatures,allFeatures);
 assert.equal((await x.run(quizArgs)).kind,'not-sent');assert.equal(x.calls.filter(c=>c[0]==='kg_chart_ol1b_replace_grants').length,0);
});
test('catalog failure permits exact reviewed removal of prior quiz using Chart projection',async()=>{
 const quiz={...baseline,features:allFeatures},requested=selection(quiz,['ja'],[ja],['chart'],null),saved={...baseline,revision:5};
 const x=fixture({baseline:quiz,availableFeatures:null,catalog:{data:null,error:{code:'42501'}},projection:{data:saved,error:null}});
 assert.equal((await x.run(requested)).kind,'confirmed');assert.deepEqual(x.calls[0][1].p_features,['chart']);
});
test('inactive optional catalog entry is withheld',async()=>{
 const x=fixture({projection:{data:baseline,error:null},catalog:{data:[catalogRows[0],{feature_key:'quiz.words',is_active:false}],error:null}});
 assert.deepEqual((await x.read()).availableFeatures,['chart']);
});
test('quiz grant acknowledgement requires exact feature readback',async()=>{
 const requested=selection(baseline,['ja'],[ja],allFeatures,allFeatures),saved={...baseline,revision:5,features:allFeatures};
 assert.deepEqual(await fixture({projection:{data:saved,error:null}}).run(requested),{kind:'confirmed',revision:5});
 for(const features of [['chart'],['chart','quiz.words','progress']]){
  const x=fixture({projection:{data:{...saved,features},error:null}}),out=await x.run(requested);
  assert.equal(out.kind,'unknown');assert.equal(out.matchingCurrent,false);assert.equal(x.calls.filter(c=>c[0]==='kg_chart_ol1b_replace_grants').length,1);
 }
 const lostCatalog=fixture({projection:{data:saved,error:null},catalog:{data:null,error:{code:'42501'}}});
 assert.equal((await lostCatalog.run(requested)).kind,'confirmed','exact saved grants remain verifiable if catalog fails after dispatch');
});
test('replacement readback never requests or waits for supplemental catalog',{timeout:1000},async()=>{
 const x=fixture({catalog:new Promise(()=>{})});assert.deepEqual(await x.run(),{kind:'confirmed',revision:5});assert.deepEqual(x.catalogCalls,[]);
});
test('pending initial catalog times out to explicit Chart-only selection and ignores late reply',{timeout:6000},async()=>{
 let release;const catalog=new Promise(resolve=>{release=resolve;}),quiz={...baseline,features:allFeatures};
 const x=fixture({projection:{data:quiz,error:null},catalog}),out=await x.read();
 assert.deepEqual(out,{kind:'read',data:quiz,availableFeatures:null});assert.equal(x.catalogCalls.length,1);
 assert.throws(()=>selection(out.data,['ja'],[ja],allFeatures,out.availableFeatures));
 assert.deepEqual(selection(out.data,['ja'],[ja],['chart'],out.availableFeatures).p_features,['chart']);
 release({data:catalogRows,error:null});await new Promise(resolve=>setImmediate(resolve));
 assert.equal(out.availableFeatures,null);assert.equal(x.calls.filter(c=>c[0]==='kg_chart_ol1b_replace_grants').length,0);
});
