// RV3-4: actual source router, synthetic clients and provider only.
// The exact reviewed-base source is also exercised by the existing full-history
// offline-account-policy job. No remote service, Azure or real audio involved.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const BASE='0d7a1dcbe78b141e4647878fcbd99ef5a705facf';
const baseline=process.env.RV34_BASELINE;
let routeModule;
if (baseline) {
  assert.equal(baseline,BASE,'Reproduce only exact reviewed main');
  const dir=mkdtempSync(join(tmpdir(),'kg-rv34-baseline-'));
  after(()=>rmSync(dir,{recursive:true,force:true}));
  for (const name of ['core.ts','router.ts','protocol.mjs']) {
    writeFileSync(join(dir,name),execFileSync('git',['show',BASE+':supabase/functions/kg-pronounce/'+name]));
  }
  routeModule=await import(pathToFileURL(join(dir,'router.ts')).href);
} else {
  routeModule=await import('../../supabase/functions/kg-pronounce/router.ts');
}
const { makeRoutedHandler, KG_PRONUNCIATION_SCOPED_ROUTING_ENABLED }=routeModule;
const UID='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ID='99946000-0000-4000-8000-000000000001';
const WORD='10000000-0000-4000-8000-000000000001';
const TOKEN='Bearer fictional-token';
const wav=Buffer.alloc(44+16000);
wav.write('RIFF',0);wav.write('WAVE',8);wav.write('fmt ',12);
wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt16LE(16,34);
const BODY={request_id:ID,expected_revision:7,lang:'my',text:'my-food',
  source:'word',vocabulary_id:WORD,sentence_id:null,audio:wav.toString('base64')};
const LEGACY=Object.fromEntries(Object.entries(BODY).filter(([k])=>!['request_id','expected_revision'].includes(k)));
const SCORE={score:89,accuracy:92,fluency:86,completeness:95,words:[]};
const AZ={RecognitionStatus:'Success',NBest:[{PronunciationAssessment:{
  PronScore:89,AccuracyScore:92,FluencyScore:86,CompletenessScore:95},Words:[]}]};
const snapshots={
  legacy:{contract:1,mode:'legacy',revision:0,server_enforced:false,languages:null,topics:null,features:null},
  restricted:{contract:1,mode:'restricted',revision:7,server_enforced:true,languages:['my'],
    topics:[{language_code:'my',topic_id:'food'}],features:['quiz.say']},
};
const success=data=>({data,error:null});
const failure=code=>({data:null,error:{code}});
const ack=(status,result=null)=>({request_id:ID,status,result,used:status==='saved'?1:0,
  reserved:['start','pending'].includes(status)?1:0,limit:100});

function setup(options={}) {
  let mode=options.mode??'legacy', ticket=null;
  const calls={provider:0,raw:0,begin:0,dispatch:0,stamp:0,legacyCommit:0,finish:0,score:0};
  const userDb={
    auth:{async getUser(){return success({user:{id:UID}});}},
    async rpc(name,args) {
      if(name==='kg_chart_u3_my_access_snapshot'){
        const snapshot=snapshots[mode];
        if(options.afterSnapshot)mode=options.afterSnapshot;
        return snapshot?success(snapshot):failure('42501');
      }
      // Deliberately still true after legacy -> permitted restricted.
      if(name==='kg_chart_is_allowed'||name==='kg_chart_u3b2_can_pronounce')return success(mode!=='disabled');
      if(name==='kg_chart_rv34_legacy_pronunciation_stamp'){
        calls.stamp++;
        if(mode!=='legacy')return failure('42501');
        if(options.stampError)return failure(options.stampError);
        assert.equal(args.p_owner,UID);assert.equal(args.p_expected_revision,0);
        assert.match(args.p_audio_sha256,/^[0-9a-f]{64}$/);
        return success(options.changeStamp&&calls.stamp>1?'b'.repeat(64):'a'.repeat(64));
      }
      if(name==='kg_chart_f2_begin_pronunciation'){
        calls.begin++;
        if(ticket)return success(ack(ticket.state,ticket.result));
        if(mode!=='restricted')return failure('42501');
        ticket={state:'pending',result:null,args:structuredClone(args)};
        if(options.afterBegin)mode=options.afterBegin;
        return success(ack('start'));
      }
      assert.equal(name,'kg_chart_rv34_dispatch_pronunciation');
      calls.dispatch++;
      if(options.dispatchError)return failure(options.dispatchError);
      if(mode!=='restricted')return failure('42501');
      assert.deepEqual(args,ticket.args);
      return success(options.dispatchAck??true);
    }
  };
  const admin={
    from(name){
      if(name==='kg_chart_settings')return {select(){return this;},eq(){return this;},
        async maybeSingle(){return success({value:100});}};
      assert.equal(name,'kg_chart_pronunciation_attempts');
      return {select(){return this;},eq(){return this;},async gte(){return {count:0,error:null};},
        async insert(){calls.raw++;calls.score++;return {error:null};}};
    },
    async rpc(name,args){
      if(name==='kg_chart_rv34_finish_legacy_pronunciation'){
        calls.legacyCommit++;
        if(options.beforeCommit)mode=options.beforeCommit;
        if(mode!=='legacy')return failure('42501');
        if(options.commitError)return failure(options.commitError);
        assert.equal(args.p_stamp,'a'.repeat(64));assert.deepEqual(args.p_result,SCORE);
        if(options.commitAck)return success(options.commitAck);
        calls.score++;return success({saved:true,used:1,limit:100});
      }
      assert.equal(name,'kg_chart_f2_finish_pronunciation');
      calls.finish++;
      if(mode!=='restricted')return failure('42501');
      assert.equal(args.p_owner,UID);
      ticket.state=args.p_state;ticket.result=args.p_result;
      if(ticket.state==='saved')calls.score++;
      return success(ack(ticket.state,ticket.result));
    }
  };
  const handler=makeRoutedHandler({
    scopedRoutingEnabledForTests:true,env:()=> 'fictional',userClient:()=>userDb,adminClient:()=>admin,
    async fetch(){
      calls.provider++;
      if(options.duringProvider)mode=options.duringProvider;
      if(options.retry&&calls.provider===1)return new Response('{}',{status:503});
      return new Response(JSON.stringify(AZ),{status:200});
    }
  });
  return {handler,calls,ticket:()=>ticket};
}
async function send(handler,body){
  const response=await handler(new Request('https://synthetic.invalid/kg-pronounce',{
    method:'POST',headers:{Authorization:TOKEN,'Content-Type':'application/json'},body:JSON.stringify(body)}));
  return {status:response.status,body:await response.json()};
}
function denied(result,status,reason){
  assert.equal(result.status,status);assert.equal(result.body.ok,false);assert.equal(result.body.reason,reason);
  assert.ok(!Object.hasOwn(result.body,'score'));assert.ok(!Object.hasOwn(result.body,'saved'));
  assert.ok(!Object.hasOwn(result.body,'request_id'));
}

if(baseline){
  test('reviewed main reproduces stale legacy route after real route selection',async()=>{
    const {handler,calls}=setup({afterSnapshot:'restricted'});
    const result=await send(handler,LEGACY);
    assert.equal(result.body.saved,true);assert.equal(calls.provider,1);assert.equal(calls.raw,1);
  });
  test('reviewed main reaches provider after restriction changes after acknowledged begin',async()=>{
    const {handler,calls}=setup({mode:'restricted',afterBegin:'disabled'});
    denied(await send(handler,BODY),403,'not_allowed');
    assert.equal(calls.provider,1);assert.equal(calls.finish,1);
  });
}else{
  test('activation stays false; enabled legacy route never inserts directly',async()=>{
    assert.equal(KG_PRONUNCIATION_SCOPED_ROUTING_ENABLED,false);
    const {handler,calls}=setup();
    const result=await send(handler,LEGACY);
    assert.equal(result.body.saved,true);assert.equal(result.body.score,SCORE.score);
    assert.equal(calls.stamp,3);assert.equal(calls.provider,1);
    assert.equal(calls.raw,0);assert.equal(calls.legacyCommit,1);assert.equal(calls.score,1);
  });
  test('legacy route selection or stamp change cannot dispatch or silently switch protocol',async()=>{
    for(const [opts,status,reason] of [
      [{afterSnapshot:'restricted'},403,'not_allowed'],[{afterSnapshot:'disabled'},403,'not_allowed'],
      [{changeStamp:true},409,'reconcile'],[{stampError:'unavailable'},503,'unconfirmed']
    ]){
      const {handler,calls}=setup(opts);
      denied(await send(handler,LEGACY),status,reason);
      assert.equal(calls.provider,0);assert.equal(calls.raw,0);assert.equal(calls.begin,0);
      assert.equal(calls.legacyCommit,0);assert.equal(calls.score,0);
    }
  });
  test('legacy provider interval, retry, and final commit race never report a score',async()=>{
    for(const opts of [
      {duringProvider:'restricted'},{duringProvider:'disabled'},
      {duringProvider:'restricted',retry:true},{beforeCommit:'restricted'}
    ]){
      const {handler,calls}=setup(opts);
      denied(await send(handler,LEGACY),403,'not_allowed');
      assert.equal(calls.provider,1);assert.equal(calls.raw,0);assert.equal(calls.score,0);
      assert.equal(calls.legacyCommit,opts.beforeCommit?1:0);
    }
    const unknown=setup({commitAck:{saved:true,used:0,limit:100}});
    denied(await send(unknown.handler,LEGACY),503,'unconfirmed');
    assert.equal(unknown.calls.raw,0);
    const limited=setup({commitAck:{saved:false,used:100,limit:100}});
    denied(await send(limited.handler,LEGACY),429,'limit');
    assert.equal(limited.calls.raw,0);
  });
  test('restricted begin-to-dispatch denial and unknown confirmation retain pending ticket',async()=>{
    for(const [opts,status,reason] of [
      [{afterBegin:'disabled'},403,'not_allowed'],[{dispatchError:'40001'},409,'reconcile'],
      [{dispatchError:'network'},503,'unconfirmed'],[{dispatchAck:false},503,'unconfirmed']
    ]){
      const {handler,calls,ticket}=setup({mode:'restricted',...opts});
      denied(await send(handler,BODY),status,reason);
      assert.equal(calls.provider,0);assert.equal(calls.finish,0);assert.equal(ticket().state,'pending');
      if(!opts.afterBegin){
        const replay=await send(handler,BODY);
        assert.equal(replay.body.reason,'pending');assert.equal(calls.provider,0);
      }
    }
  });
  test('restricted revocation during provider prevents finalize and another retry',async()=>{
    const one=setup({mode:'restricted',duringProvider:'disabled'});
    denied(await send(one.handler,BODY),403,'not_allowed');
    assert.equal(one.calls.provider,1);assert.equal(one.calls.finish,1);assert.equal(one.calls.score,0);
    const retry=setup({mode:'restricted',duringProvider:'disabled',retry:true});
    denied(await send(retry.handler,BODY),403,'not_allowed');
    assert.equal(retry.calls.provider,1);assert.equal(retry.calls.dispatch,2);
    assert.equal(retry.calls.finish,0);assert.equal(retry.ticket().state,'pending');
  });
  test('active restricted retry and replay retain the original ticket and receipt',async()=>{
    const {handler,calls}=setup({mode:'restricted',retry:true});
    const result=await send(handler,BODY);
    assert.equal(result.body.saved,true);assert.equal(result.body.request_id,ID);
    assert.deepEqual(await send(handler,BODY),result);
    assert.equal(calls.provider,2);assert.equal(calls.dispatch,2);assert.equal(calls.finish,1);
    assert.equal(calls.score,1);assert.equal(calls.raw,0);
  });
}
