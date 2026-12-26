// Fictional Auth, PostgreSQL response and Azure spies only. No actual network.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {makeOL3LegacyHandler,legacyRevision} from '../../supabase/functions/kg-pronounce/ol3-legacy.ts';
const USER='10000000-0000-4000-8000-000000000001',OTHER='10000000-0000-4000-8000-000000000002';
const WORD='20000000-0000-4000-8000-000000000001',TOKEN='Bearer invented-token';
const legacy=rev=>({contract:1,mode:'legacy',revision:rev,server_enforced:false,languages:null,topics:null,features:null});
const managed={contract:1,mode:'restricted',revision:1,server_enforced:true,languages:['ja'],topics:[{language_code:'ja',topic_id:'food'}],features:['chart']};
const clone=x=>JSON.parse(JSON.stringify(x));
function wav(){const b=Buffer.alloc(16044);b.write('RIFF',0);b.write('WAVE',8);b.write('fmt ',12);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt16LE(16,34);return b.toString('base64');}
const BODY={lang:'my',text:'ဘာလိုချင်လဲ',audio:wav(),vocabulary_id:WORD,sentence_id:null,source:'word'};
const success={RecognitionStatus:'Success',NBest:[{PronunciationAssessment:{PronScore:89,AccuracyScore:92,FluencyScore:86,CompletenessScore:95},Words:[]}]};
function setup(opts={}){
 const state={uid:USER,snapshot:legacy(0),error:null,count:0,limit:100,...opts};
 const calls={auth:[],rpc:[],admin:0,reads:[],provider:[],inserts:[]};
 const db={auth:{async getUser(t){calls.auth.push(t);if(state.authThrow)throw Error('Auth unavailable');return {data:{user:state.uid?{id:state.uid}:null},error:state.authError??null};}},
  async rpc(name,args){calls.rpc.push({name,args});assert.equal(name,'kg_chart_u3_my_access_snapshot');if(state.rpcThrow)throw Error('RPC unavailable');
   if(state.onSnapshot)state.onSnapshot(state,calls);return {data:clone(state.snapshot),error:state.error};}};
 const admin={
  from(name){calls.reads.push(name);
   if(name==='kg_chart_settings')return {select(){return this},eq(k,v){assert.equal(k,'key');assert.equal(v,'pronunciation_daily_limit');return this},async maybeSingle(){return {data:{value:state.limit},error:state.limitError??null}}};
   assert.equal(name,'kg_chart_pronunciation_attempts');return {select(){return this},eq(k,v){assert.equal(k,'user_id');assert.equal(v,USER);return this},
    async gte(){state.onQuota?.(state,calls);return {count:state.count,error:state.countError??null};},
    async insert(row){calls.inserts.push(clone(row));state.onInsert?.(state,calls);return {error:state.insertError??null}}};
  }
 };
 const deps={env:k=>({AZURE_SPEECH_KEY:'fake-key',AZURE_SPEECH_REGION:'fake-region'})[k],now:()=>new Date('2026-12-02T00:00:00Z'),
  userClient(auth){assert.equal(auth,TOKEN);return db;},adminClient(){calls.admin++;return admin;},
  async fetch(url,init){calls.provider.push({url:String(url),reference:JSON.parse(Buffer.from(init.headers['Pronunciation-Assessment'],'base64').toString()).ReferenceText});
   state.onProvider?.(state,calls);
   if(state.providerStatus&&state.providerStatus!==200)return new Response('{}',{status:state.providerStatus});
   return new Response(JSON.stringify(state.providerBody??success),{status:200});}};
 return {handler:makeOL3LegacyHandler(deps),state,calls,db,admin,deps};
}
const send=(f,body=BODY,header=TOKEN)=>f.handler(new Request('https://fictional.invalid/kg-pronounce',{method:'POST',headers:{Authorization:header,'Content-Type':'application/json'},body:JSON.stringify(body)}));
async function check(response,status,reason){assert.equal(response.status,status);const b=await response.json();if(reason)assert.equal(b.reason,reason);return b;}
const noPriv=c=>{assert.equal(c.admin,0);assert.equal(c.provider.length,0);assert.equal(c.inserts.length,0);assert.deepEqual(c.reads,[])};
test('exact positive legacy snapshots only',()=>{
 assert.equal(legacyRevision(legacy(0)),0);assert.equal(legacyRevision(legacy(17)),17);
 for(const s of [null,{},managed,{...legacy(0),server_enforced:true},{...legacy(0),features:[]},{...legacy(0),revision:'0'},{...legacy(0),revision:9007199254740991},{...legacy(0),revision:-1},{...legacy(0),extra:true}])assert.equal(legacyRevision(s),null);
});
for(const [name,opts,status,reason] of [
 ['Chart-only managed',{snapshot:managed},403,'not_allowed'],
 ['managed pronunciation grant still held',{snapshot:{...managed,features:['chart','quiz.say']}},403,'not_allowed'],
 ['disabled managed / denied snapshot',{error:{code:'42501'},snapshot:null},403,'not_allowed'],
 ['missing RPC',{error:{code:'PGRST202'},snapshot:null},503,'unconfirmed'],
 ['transport failure',{rpcThrow:true},503,'unconfirmed'],
 ['malformed snapshot',{snapshot:{...legacy(0),server_enforced:true}},503,'unconfirmed'],
 ['unknown snapshot',{snapshot:null},503,'unconfirmed'],
 ['Auth failure',{uid:null},401,'auth'],['Auth exception',{authThrow:true},401,'auth']
])test(name+' never reaches privileged or provider work',async()=>{const f=setup(opts);await check(await send(f),status,reason);noPriv(f.calls);});
test('no token, no privileged call',async()=>{const f=setup();await check(await send(f,BODY,''),401,'auth');noPriv(f.calls);assert.equal(f.calls.auth.length,0);});
test('legacy app retains Burmese reference scoring and exact saved score',async()=>{
 const f=setup();const b=await check(await send(f),200);assert.equal(b.ok,true);assert.equal(b.saved,true);assert.equal(b.score,89);assert.equal(b.used,1);assert.equal(b.limit,100);
 assert.equal(f.calls.provider.length,1);assert.equal(f.calls.provider[0].reference,'ဘာ လို ချင် လဲ');
 assert.equal(f.calls.inserts.length,1);assert.equal(f.calls.inserts[0].user_id,USER);assert.equal(f.calls.inserts[0].reference_text,BODY.text);
 assert.equal(f.calls.inserts[0].vocabulary_id,WORD);assert.ok(f.calls.auth.every(t=>t==='invented-token'));
 assert.ok(f.calls.rpc.length>=6);assert.ok(f.calls.rpc.every(r=>r.name==='kg_chart_u3_my_access_snapshot'&&r.args===undefined));
});
test('legacy sentence and optional reference IDs preserved',async()=>{
 const f=setup();await check(await send(f,{...BODY,lang:'ja',text:'こんにちは',vocabulary_id:null,sentence_id:WORD,source:'speak_lines'}),200);
 assert.equal(f.calls.inserts[0].sentence_id,WORD);assert.equal(f.calls.inserts[0].source,'speak_lines');
});
for(const body of [{...BODY,request_id:WORD},{...BODY,expected_revision:1},{...BODY,lang:'constructor'},{...BODY,vocabulary_id:'bad'},
 {...BODY,source:'other'},{...BODY,audio:'x'.repeat(1400000)},{...BODY,text:' '.repeat(301)},{...BODY,audio:'invalid'},{...BODY,user_id:OTHER}])
 test('invalid legacy request '+Object.keys(body).at(-1)+' denies before privileged work',async()=>{const f=setup();await check(await send(f,body),400,'bad_request');noPriv(f.calls);});
test('quota failure or exhaustion never calls Azure',async()=>{
 for(const opts of [{count:100},{count:null},{countError:{code:'XX000'}},{limitError:{code:'XX000'}}]){
  const f=setup(opts);await check(await send(f),opts.count===100?429:503,opts.count===100?'limit':'unconfirmed');
  assert.equal(f.calls.provider.length,0);assert.equal(f.calls.inserts.length,0);
 }
});
test('account changes before service client creation',async()=>{
 const f=setup({onSnapshot(s,c){if(c.rpc.length===2)s.snapshot=managed;}});
 await check(await send(f),403,'not_allowed');noPriv(f.calls);
});
test('transition while loading quota blocks initial provider call',async()=>{
 const f=setup({onQuota(s){s.snapshot=managed;}});await check(await send(f),403,'not_allowed');
 assert.equal(f.calls.provider.length,0);assert.equal(f.calls.inserts.length,0);
});
test('same legacy identity but revision changed blocks dispatch',async()=>{
 const f=setup({onQuota(s){s.snapshot=legacy(2);}});await check(await send(f),409,'reconcile');assert.equal(f.calls.provider.length,0);
});
test('retry rechecks authorization and refuses second paid call',async()=>{
 const f=setup({providerStatus:429,onProvider(s){s.snapshot=managed;}});
 await check(await send(f),403,'not_allowed');assert.equal(f.calls.provider.length,1);assert.equal(f.calls.inserts.length,0);
});
test('provider retry retained only while current legacy authorization remains',async()=>{
 const f=setup({providerStatus:429,onProvider(s,c){if(c.provider.length===2)s.providerStatus=200;}});
 await check(await send(f),200);assert.equal(f.calls.provider.length,2);assert.equal(f.calls.inserts.length,1);
});
test('successful provider result discarded after permission change',async()=>{
 const f=setup({onProvider(s){s.snapshot=managed;}});const b=await check(await send(f),403,'not_allowed');
 assert.equal(b.score,undefined);assert.equal(f.calls.provider.length,1);assert.equal(f.calls.inserts.length,0);
});
test('save denial suppresses score and no retry',async()=>{
 const f=setup({insertError:{code:'42501'}});const b=await check(await send(f),403,'not_allowed');assert.equal(b.score,undefined);assert.equal(f.calls.inserts.length,1);
});
test('save response followed by revoked or replaced identity is not success',async()=>{
 const f=setup({onInsert(s){s.uid=OTHER;}});const b=await check(await send(f),403,'not_allowed');assert.equal(b.score,undefined);assert.equal(f.calls.inserts.length,1);
});
test('no-speech reply only with current verified legacy authorization',async()=>{
 const f=setup({providerBody:{RecognitionStatus:'NoMatch'}});await check(await send(f),200,'no_speech');assert.equal(f.calls.inserts.length,0);
});
test('health and CORS do not authorize or construct clients',async()=>{
 const f=setup();for(const method of ['GET','OPTIONS'])assert.equal((await f.handler(new Request('https://fictional.invalid/',{method}))).status,200);
 assert.equal(f.calls.auth.length,0);noPriv(f.calls);
});
test('actual OL3 Deno entry pins the user bearer and service client separately',async()=>{
 const f=setup(),created=[];let captured;
 const path=new URL('../../supabase/functions/kg-pronounce/ol3-entry.ts',import.meta.url);
 let s=await readFile(path,'utf8');
 assert.match(s,/npm:@supabase\/supabase-js@2\.99\.3/);
 s=s.replace("import { createClient } from 'npm:@supabase/supabase-js@2.99.3';",()=> 'const createClient=globalThis.__ol3CreateClient;')
 .replace("'./ol3-legacy.ts'",()=>JSON.stringify(new URL('../../supabase/functions/kg-pronounce/ol3-legacy.ts',import.meta.url).href));
 const old={Deno:globalThis.Deno,fetch:globalThis.fetch,create:globalThis.__ol3CreateClient};
 try{
  globalThis.__ol3CreateClient=(url,key,options)=>{created.push({url,key,options});assert.equal(url,'https://fictional.invalid');return key==='fake-anon'?f.db:f.admin;};
  globalThis.fetch=f.deps.fetch;
  globalThis.Deno={env:{get:k=>({SUPABASE_URL:'https://fictional.invalid',SUPABASE_ANON_KEY:'fake-anon',SUPABASE_SERVICE_ROLE_KEY:'fake-service'})[k]??f.deps.env(k)},serve:h=>{captured=h;}};
  await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(s)).toString('base64'));
  assert.equal(typeof captured,'function');await check(await send({handler:captured}),200);
  assert.deepEqual(created,[{url:'https://fictional.invalid',key:'fake-anon',options:{global:{headers:{Authorization:TOKEN}},auth:{persistSession:false,autoRefreshToken:false}}},
   {url:'https://fictional.invalid',key:'fake-service',options:{auth:{persistSession:false,autoRefreshToken:false}}}]);
 }finally{
  if(old.Deno===undefined)delete globalThis.Deno;else globalThis.Deno=old.Deno;globalThis.fetch=old.fetch;
  if(old.create===undefined)delete globalThis.__ol3CreateClient;else globalThis.__ol3CreateClient=old.create;
 }
});
