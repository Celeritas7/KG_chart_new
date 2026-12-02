import test from 'node:test';
import assert from 'node:assert/strict';
import '../../js/kg-ol2-initial-publication.js';
const {payload,ackMatches,auditMatches,publish}=globalThis.KGOL2InitialPublication;
const actor='11000000-0000-4000-8000-000000000001',uid='22000000-0000-4000-8000-000000000001',email='alice@example.invalid';
const plan={p_uid:uid,p_email:email,p_review_reference:'External fictional review',p_review_digest:'a'.repeat(64),
 p_expected_revision:2,revision_floor:3,p_languages:['ja','my'],p_topics:[{language_code:'ja',topic_id:'food'},{language_code:'my',topic_id:'animals'}],p_features:['chart']};
const args=payload(plan),ack={uid,mode:'restricted',state:'active',revision:4};
const row={email,revision:4,changed_by:actor,snapshot:{mode:'restricted',publication:'reviewed_adoption',languages:['my','ja'],topics:[...args.p_topics].reverse(),features:['chart']}};
test('exact payload, no client-only revision floor or extra held feature',()=>{
 assert.deepEqual(Object.keys(args).sort(),['p_uid','p_email','p_review_reference','p_review_digest','p_expected_revision','p_languages','p_topics','p_features'].sort());
 assert.notEqual(args.p_topics,plan.p_topics);assert.notEqual(args.p_topics[0],plan.p_topics[0]);
 assert.ok(ackMatches(ack,args,4));assert.ok(auditMatches([row],args,4,actor));
});
for(const [name,patch] of Object.entries({
 uid:{p_uid:'bad'},email:{p_email:'ALICE@example.invalid'},digest:{p_review_digest:'bad'},reference:{p_review_reference:' '},
 revision:{p_expected_revision:'2'},floor:{revision_floor:1},terminal:{revision_floor:9007199254740990},
 feature:{p_features:['chart','offline.pack']},duplicate:{p_features:['chart','chart']},
 language:{p_languages:['ja','ja']},topic:{p_topics:[{language_code:'xx',topic_id:'food'}]},
 empty:{p_topics:[]},duplicateTopic:{p_topics:[...plan.p_topics,plan.p_topics[0]]},
 missingTopic:{p_topics:[plan.p_topics[0]]}
}))test('reject malformed plan '+name,()=>assert.throws(()=>payload({...plan,...patch})));
for(const patch of [{uid:actor},{revision:3},{revision:'4'},{mode:'legacy'},{state:'disabled'},{extra:1}])
 test('reject acknowledgement '+JSON.stringify(patch),()=>assert.equal(ackMatches({...ack,...patch},args,4),false));
for(const [name,rows] of Object.entries({
 absent:[],duplicate:[row,row],actor:[{...row,changed_by:uid}],email:[{...row,email:'other@example.invalid'}],
 revision:[{...row,revision:'4'}],legacy:[{...row,snapshot:{...row.snapshot,mode:'legacy'}}],
 wrongAction:[{...row,snapshot:{...row.snapshot,publication:'grant_replacement'}}],
 missingLanguage:[{...row,snapshot:{...row.snapshot,languages:['ja']}}],
 duplicateTopic:[{...row,snapshot:{...row.snapshot,topics:[args.p_topics[0],args.p_topics[0]]}}],
 heldFeature:[{...row,snapshot:{...row.snapshot,features:['chart','quiz.words']}}]
}))test('reject audit '+name,()=>assert.equal(auditMatches(rows,args,4,actor),false));
function fixture({reply={data:ack,error:null},audit={data:[row],error:null},authIds=[actor,actor,actor],afterRpc,afterAudit}={}){
 const calls=[],filters=[];let reads=0,current=true;
 const sb={auth:{getUser:async()=>({data:{user:{id:authIds[reads++]}}})},
   rpc:async(name,params)=>{calls.push([name,params]);afterRpc?.(()=>{current=false;});if(reply instanceof Error)throw reply;return reply;},
   from(table){calls.push([table]);return {select(v){filters.push(['select',v]);return this;},eq(k,v){filters.push([k,v]);return this;},
     limit(n){filters.push(['limit',n]);afterAudit?.(()=>{current=false;});return Promise.resolve(audit);}};}};
 return {calls,filters,run:()=>publish({sb,actorId:actor,plan,current:()=>current})};
}
test('RPC then exact immutable audit with verified actor',async()=>{
 const x=fixture();assert.deepEqual(await x.run(),{kind:'confirmed',revision:4});
 assert.deepEqual(x.calls,[['kg_chart_ol1b_publish_learner',args],['kg_chart_access_draft_audit']]);
 assert.deepEqual(x.filters,[['select','email,revision,changed_by,snapshot'],['email',email],['revision',4],['limit',2]]);
});
for(const [name,opts,expected] of [
 ['wrong initial actor',{authIds:[uid]},'actor-unverified'],
 ['wrong actor after RPC',{authIds:[actor,uid]},'actor-unverified'],
 ['wrong actor after audit',{authIds:[actor,actor,uid]},'actor-unverified'],
 ['generation changed after RPC',{afterRpc:invalidate=>invalidate()},'actor-unverified'],
 ['generation changed after audit',{afterAudit:invalidate=>invalidate()},'actor-unverified'],
 ['stale SQL refusal',{reply:{data:null,error:{code:'40001'}},audit:{data:[],error:null}},'rejected'],
 ['gateway conflict refusal',{reply:{data:null,error:{code:'PT409'}},audit:{data:[],error:null}},'rejected'],
 ['activation CHECK refusal',{reply:{data:null,error:{code:'23514'}},audit:{data:[],error:null}},'rejected'],
 ['lost acknowledgement',{reply:new Error('network')},'unknown'],
 ['missing acknowledgement',{reply:{data:null,error:null}},'unknown'],
 ['foreign UID acknowledgement',{reply:{data:{...ack,uid:actor},error:null}},'unknown'],
 ['readback unavailable',{audit:{data:null,error:{code:'42501'}}},'unknown'],
 ['readback mismatches',{audit:{data:[{...row,changed_by:uid}],error:null}},'unknown']
])test(name,async()=>{
 const x=fixture(opts),result=await x.run();assert.equal(result.kind,expected);
 assert.ok(x.calls.filter(c=>c[0]==='kg_chart_ol1b_publish_learner').length<=1);
 if(name==='wrong initial actor'){assert.deepEqual(x.calls,[]);assert.equal(result.dispatched,false);}
 else if(expected==='actor-unverified')assert.equal(result.dispatched,true);
 if(name==='lost acknowledgement')assert.equal(result.auditMatches,true);
 if(name==='generation changed after RPC'||name==='wrong actor after RPC')assert.equal(x.calls.length,1);
});
