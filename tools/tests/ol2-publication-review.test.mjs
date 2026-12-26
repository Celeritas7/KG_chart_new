import assert from 'node:assert/strict';
import test from 'node:test';
import '../../js/kg-ol2-publication-review.js';
const {intent,verifiedReview}=globalThis.KGOL2PublicationReview;
const uid='10000000-0000-0000-0000-000000000002',email='japanese@example.invalid';
const catalog={users:[{email,role:'operator'},{email:'admin@example.invalid',role:'admin'}],
 languages:[{code:'ja',is_active:true},{code:'my',is_active:true},{code:'xx',is_active:false}],
 topics:[{id:'food',is_hidden:false},{id:'hidden',is_hidden:true}],
 topicTranslations:[{language_code:'ja',topic_id:'food'},{language_code:'my',topic_id:'food'},{language_code:'ja',topic_id:'hidden'}]};
const raw={uid,email,reference:' External review 1 ',languages:['ja'],topics:[{language_code:'ja',topic_id:'food'}]};
const good=intent(raw,catalog);
const manifest={identity:{uid,email:'Japanese@example.invalid',confirmed:'2026-11-01T00:00:00Z'},revision:4,revision_floor:7,digest:'a'.repeat(64),sources:{'public.kg_chart_users':{count:1,digest:'b'.repeat(64)}}};
test('explicit target and chart-only proposal; no activation, no silent feature adoption',()=>{
 assert.deepEqual(good,{p_uid:uid,p_email:email,p_review_reference:'External review 1',p_languages:['ja'],p_topics:[{language_code:'ja',topic_id:'food'}],p_features:['chart']});
 assert.deepEqual(intent({...raw,features:['offline.pack','quiz.speak']},catalog).p_features,['chart']);
 assert.deepEqual(verifiedReview(manifest,good),{...good,p_review_digest:manifest.digest,p_expected_revision:4,revision_floor:7});
});
for(const [name,patch] of Object.entries({
 'invalid UID':{uid:'not-a-uid'},'unknown operator':{email:'unknown@example.invalid'},'admin target':{email:'admin@example.invalid'},
 'noncanonical email':{email:'Japanese@example.invalid'},'blank reference':{reference:' '},'overlong reference':{reference:'x'.repeat(501)},
 'missing language':{languages:[]},'inactive language':{languages:['xx']},'duplicate language':{languages:['ja','ja']},
 'unselected topic':{topics:[{language_code:'my',topic_id:'food'}]},'hidden topic':{topics:[{language_code:'ja',topic_id:'hidden'}]},
 'no topics':{topics:[]},'language without topic':{languages:['ja','my']},'duplicate topic':{topics:[raw.topics[0],raw.topics[0]]}
}))test('reject '+name,()=>assert.throws(()=>intent({...raw,...patch},catalog)));
for(const [name,patch] of Object.entries({
 'wrong owner':{identity:{...manifest.identity,uid:'10000000-0000-0000-0000-000000000003'}},
 'wrong email':{identity:{...manifest.identity,email:'other@example.invalid'}},'unconfirmed':{identity:{...manifest.identity,confirmed:null}},
 'string revision':{revision:'4'},'negative revision':{revision:-1},'regressed floor':{revision_floor:3},'terminal revision':{revision_floor:9007199254740990},
 'unsafe revision':{revision_floor:9007199254740992},'invalid digest':{digest:'x'},'missing sources':{sources:{}},'malformed source':{sources:{a:{count:0,digest:'bad'}}}
}))test('refuse '+name,()=>assert.throws(()=>verifiedReview({...manifest,...patch},good)));
