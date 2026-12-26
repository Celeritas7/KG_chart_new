// Exercise the actual inline contract parsers, without browser storage or API.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
const source=await readFile('index.html','utf8');
const from=source.indexOf('    const OL2_CHART_MAX_REVISION');
const to=source.indexOf('    // One owner/generation-bound controller.',from);
assert.ok(from>=0&&to>from);
const {snapshot,catalog,lesson}=runInNewContext(source.slice(from,to)+
  '\n({snapshot:ol2ChartParseSnapshot,catalog:ol2ChartParseCatalog,lesson:ol2ChartParseLesson})',{TextEncoder});
const owner='11000000-0000-4000-8000-000000000001';
const policy={contract:1,mode:'restricted',server_enforced:true,revision:17,languages:['ja'],
  topics:[{language_code:'ja',topic_id:'food'}],features:['chart']};
const env={contract:1,mode:'restricted',server_enforced:true,owner_id:owner,permission_revision:17};
const topic={language_code:'ja',topic_id:'food',title_native:'Food',title_devanagari:null,pinyin:null};
const cat={...env,languages:[{code:'ja',name_english:'Japanese',name_native:null,flag_emoji:null}],topics:[topic]};
const word={id:'22000000-0000-4000-8000-000000000001',topic_id:'food',language_code:'ja',
  native_text:'Rice',devanagari:null,pinyin:null,english_text:'Rice'};
const body={...env,language_code:'ja',topic:{...topic,question_english:null,question_native:null,
  question_devanagari:null,question_pinyin:null},words:[word]};
const legacy={contract:1,mode:'legacy',server_enforced:false,revision:0,languages:null,topics:null,features:null};
test('valid managed and explicit verified legacy shapes',()=>{
  assert.equal(snapshot(policy),policy);
  assert.equal(snapshot(legacy),legacy);
  assert.equal(catalog(cat,owner,policy),cat);
  assert.equal(lesson(body,owner,cat,'ja','food'),body);
});
test('empty authorized catalog and empty translated words are legitimate',()=>{
  const p={...policy,languages:[],topics:[]};
  const c={...cat,languages:[],topics:[]};
  assert.equal(catalog(c,owner,p),c);
  const b={...body,words:[]};
  assert.equal(lesson(b,owner,cat,'ja','food'),b);
});
for(const [name,patch] of Object.entries({
  'unknown mode':{mode:'other'},'unenforced restricted':{server_enforced:false},'unsafe revision':{revision:9007199254740992},
  'zero revision':{revision:0},'terminal revision':{revision:9007199254740991},
  'string revision':{revision:'17'},'duplicate language':{languages:['ja','ja']},
  'unselected topic':{topics:[{language_code:'my',topic_id:'food'}]},
  'duplicate topic':{topics:[policy.topics[0],policy.topics[0]]},'invalid language':{languages:['JA']},
  'offline grant':{features:['chart','offline.pack']},'duplicate feature':{features:['chart','chart']},
  'extra snapshot field':{owner_id:owner}
}))test('snapshot refuses '+name,()=>assert.throws(()=>snapshot({...policy,...patch})));
test('legacy must be explicit and unenforced with null scope',()=>{
  assert.throws(()=>snapshot({...legacy,server_enforced:true}));
  assert.throws(()=>snapshot({...legacy,languages:[]}));
  assert.throws(()=>snapshot(null));
});
for(const [name,patch] of Object.entries({
  'wrong owner':{owner_id:'11000000-0000-4000-8000-000000000002'},'wrong revision':{permission_revision:18},
  'unenforced':{server_enforced:false},'unknown language':{languages:[...cat.languages,{...cat.languages[0],code:'my'}]},
  'missing language':{languages:[]},'duplicate language':{languages:[cat.languages[0],cat.languages[0]]},
  'extra topic':{topics:[topic,{...topic,topic_id:'other'}]},'missing topic':{topics:[]},
  'duplicate topic':{topics:[topic,topic]},'unknown metadata':{private_lessons:[]},
  'nontext title':{topics:[{...topic,title_native:{x:1}}]}
}))test('catalog refuses '+name,()=>assert.throws(()=>catalog({...cat,...patch},owner,policy)));
test('catalog requires chart grant',()=>assert.throws(()=>catalog(cat,owner,{...policy,features:['quiz.words']})));
for(const [name,patch] of Object.entries({
  'wrong owner':{owner_id:'11000000-0000-4000-8000-000000000002'},'wrong revision':{permission_revision:18},
  'wrong language':{language_code:'my'},'wrong topic':{topic:{...body.topic,topic_id:'other'}},
  'changed summary':{topic:{...body.topic,title_native:'different'}},
  'cross-language word':{words:[{...word,language_code:'my'}]},'cross-topic word':{words:[{...word,topic_id:'other'}]},
  'duplicate word':{words:[word,word]},'raw media field':{words:[{...word,audio_url:'private'}]},
  'raw history field':{history:[]},'nontext word':{words:[{...word,native_text:['bad']}]},
  'oversize words':{words:[{...word,native_text:'x'.repeat(2097152)}]}
}))test('lesson refuses '+name,()=>assert.throws(()=>lesson({...body,...patch},owner,cat,'ja','food')));
test('unassigned topic never renders',()=>assert.throws(()=>lesson(body,owner,cat,'ja','other')));
