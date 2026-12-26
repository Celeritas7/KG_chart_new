import assert from 'node:assert/strict';
import test from 'node:test';
import '../../js/kg-ol2-lifecycle.js';
import '../../js/kg-olr1b-enrollment.js';
const {catalogOptions,intent,payload,verifiedReview,ackMatches,readbackMatches}=globalThis.KGOLR1BEnrollment;
const actor='11000000-0000-4000-8000-000000000001',uid='22000000-0000-4000-8000-000000000011',email='fresh@example.invalid',digest='a'.repeat(64);
const ja={language_code:'ja',topic_id:'food'},my={language_code:'my',topic_id:'animals'};
const catalog=catalogOptions({languages:[{code:'ja',is_active:true},{code:'my',is_active:true},{code:'xx',is_active:false}],
 topics:[{id:'food',is_hidden:false},{id:'animals',is_hidden:false},{id:'hidden',is_hidden:true}],
 topicTranslations:[{...ja,title_native:'Food'},{...my,title_native:'Animals'},{language_code:'ja',topic_id:'hidden'}]});
const raw={uid,email,reference:'Fictional independent review',languages:['ja'],topics:[ja]};
const proposed=intent(raw,catalog);
const review={contract:1,actor_id:actor,uid,email,expected_revision:0,review_digest:digest,feature:'chart'};
const plan=verifiedReview(review,proposed,actor);
const ack={contract:1,actor_id:actor,uid,email,mode:'restricted',state:'active',revision:1,review_digest:digest};
const current={contract:1,actor_id:actor,uid,email,mode:'restricted',state:'active',revision:1,languages:['ja'],topics:[ja],features:['chart'],
 available_languages:[],available_topics:[],identity_verified:true,restore_available:false,
 last_transition:{actor_id:actor,revision:1,previous_revision:0,from_state:'unbound',to_state:'active'}};
test('visible translated choices and exact Chart-only payload',()=>{
 assert.deepEqual(catalog.languages.map(x=>x.code),['ja','my']);assert.deepEqual(catalog.topics.map(x=>x.topic_id),['food','animals']);
 assert.deepEqual(payload(plan),{p_uid:uid,p_email:email,p_review_reference:raw.reference,p_languages:['ja'],p_topics:[ja],p_review_digest:digest,p_expected_revision:0});
 assert.ok(ackMatches(ack,plan,actor));assert.ok(readbackMatches(current,plan,actor));
});
for(const [name,patch] of Object.entries({badEmail:{email:'Fresh@example.invalid'},wrongUid:{uid:'x'},emptyReference:{reference:' '},emptyLanguage:{languages:[]},duplicate:{languages:['ja','ja']},missingLesson:{languages:['ja','my']},hidden:{topics:[{language_code:'ja',topic_id:'hidden'}]},crossLanguage:{topics:[my]},extra:{topics:[{...ja,other:true}]}}))
 test('invalid proposal '+name,()=>assert.throws(()=>intent({...raw,...patch},catalog)));
for(const [name,patch] of Object.entries({actor:{actor_id:uid},uid:{uid:actor},email:{email:'other@example.invalid'},revision:{expected_revision:1},digest:{review_digest:'bad'},feature:{feature:'progress'},extra:{history:[]},contract:{contract:'1'}}))
 test('invalid review '+name,()=>assert.throws(()=>verifiedReview({...review,...patch},proposed,actor)));
for(const patch of [{p_expected_revision:1},{p_features:['chart']},{p_topics:[ja,ja]},{p_review_digest:'wrong'}])test('invalid frozen payload '+JSON.stringify(patch),()=>assert.throws(()=>payload({...plan,...patch})));
for(const [name,patch] of Object.entries({actor:{actor_id:uid},uid:{uid:actor},email:{email:'other@example.invalid'},revision:{revision:2},mode:{mode:'legacy'},state:{state:'disabled'},digest:{review_digest:'b'.repeat(64)},extra:{unexpected:true}}))
 test('invalid ack '+name,()=>assert.equal(ackMatches({...ack,...patch},plan,actor),false));
for(const [name,patch] of Object.entries({actor:{actor_id:uid},uid:{uid:actor},email:{email:'other@example.invalid'},revision:{revision:2},languages:{languages:['my'],topics:[my]},features:{features:['chart','progress']},identity:{identity_verified:false},auditActor:{last_transition:{...current.last_transition,actor_id:uid}},auditRevision:{last_transition:{...current.last_transition,revision:2}},extra:{unexpected:true}}))
 test('mismatched current scope '+name,()=>assert.equal(readbackMatches({...current,...patch},plan,actor),false));
