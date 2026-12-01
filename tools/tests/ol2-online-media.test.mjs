import assert from 'node:assert/strict';
import test from 'node:test';
import {makeHandler,BUCKET,MAX_BYTES} from '../../supabase/functions/kg-ol2-chart-media/core.ts';
const OWNER='10000000-0000-0000-0000-000000000002',OTHER='10000000-0000-0000-0000-000000000003';
const WORD='20000000-0000-0000-0000-000000000001',ASSET='40000000-0000-4000-8000-000000000001';
const ORIGIN='https://kg-chart.example.invalid';
const image={permission_revision:7,language_code:'ja',topic_id:'food',word_id:WORD,kind:'image',voice:null};
const audio={...image,kind:'audio',voice:'f'};
const png=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3]),mp3=new Uint8Array([73,68,51,4,0,0,0,0,0,0,1]);
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
async function fixture(opts={}){
 const body=opts.body??image,bytes=opts.bytes??(body.kind==='audio'?mp3:png),mime=body.kind==='audio'?'audio/mpeg':'image/png';
 const proof={contract:1,owner_id:OWNER,...body,asset_id:ASSET,mime_type:mime,byte_size:bytes.length,sha256_hex:await hash(bytes),...opts.proof};
 const events=[];let calls=0,auth=0;
 const handler=makeHandler({
  env:k=>k==='KG_OL2_MEDIA_ENABLED'?(opts.enabled??'true'):k==='KG_OL2_MEDIA_ALLOWED_ORIGINS'?(opts.origins??ORIGIN):undefined,
  userClient:header=>{events.push(['user',header]);return {
   auth:{getUser:async token=>{events.push(['auth',token]);auth++;return opts.authError===auth?{error:{message:'secret auth'}}:{data:{user:{id:auth===2&&opts.changedOwner?OTHER:OWNER}},error:null};}},
   rpc:async(name,args)=>{events.push(['rpc',name,args]);calls++;if(opts.rpcThrows===calls)throw Error('secret rpc failure');
    if(opts.denied===calls)return {error:{code:'42501',message:'secret text'},data:null};
    if(opts.missing===calls)return {data:null,error:null};
    return {data:calls===2?{...proof,...opts.last}:proof,error:null};}
  };},
  adminClient:()=>{events.push(['service']);return {storage:{from(bucket){events.push(['bucket',bucket]);return {async download(path){
   events.push(['download',path]);if(opts.storageThrows)throw Error('secret storage error');
   if(opts.storageError)return {data:null,error:{message:'secret path'}};
   return {data:new Blob([opts.actualBytes??bytes],{type:opts.actualMime??mime}),error:null};
  }}}}};}
 });
 return {handler,events,proof,bytes,body};
}
function request(body=image,{origin=ORIGIN,method='POST',token='fixture-token',type='application/json',raw=false}={}){
 const headers={};if(origin!==null)headers.Origin=origin;if(token!==null)headers.Authorization='Bearer '+token;
 if(type!==null)headers['Content-Type']=type;
 return new Request('https://edge.example.invalid/functions/v1/kg-ol2-chart-media',{method,headers,...(['GET','OPTIONS'].includes(method)?{}:{body:raw?body:JSON.stringify(body)})});
}
const noService=events=>assert.ok(!events.some(x=>x[0]==='service'||x[0]==='download'));
async function denied(res,status){assert.equal(res.status,status);assert.match(res.headers.get('Cache-Control'),/no-store/);const text=await res.text();assert.equal(JSON.parse(text).ok,false);assert.ok(!text.includes('secret')&&!text.includes(ASSET)&&!text.includes(WORD));}
test('default/off and exact origin allowlist fail before auth and storage',async()=>{
 for(const opts of [{enabled:''},{enabled:'false'},{origins:'*'},{origins:'https://example.invalid/path'}]){
  const x=await fixture(opts);await denied(await x.handler(request()),503);assert.deepEqual(x.events,[]);
 }
 const x=await fixture();await denied(await x.handler(request(image,{origin:'https://evil.invalid'})),403);
 await denied(await x.handler(request(image,{origin:null})),403);assert.deepEqual(x.events,[]);
});
test('OPTIONS only for configured origin, no auth; GET denied',async()=>{
 const x=await fixture();const res=await x.handler(request(image,{method:'OPTIONS',token:null}));assert.equal(res.status,204);
 assert.equal(res.headers.get('Access-Control-Allow-Origin'),ORIGIN);assert.deepEqual(x.events,[]);
 await denied(await x.handler(request(image,{method:'GET'})),405);
});
for(const [label,body] of [
 ['forged path',{...image,path:'../public/secret'}],['forged owner',{...image,owner_id:OWNER}],['forged asset',{...image,asset_id:ASSET}],
 ['invalid revision',{...image,permission_revision:0}],['terminal revision',{...image,permission_revision:9007199254740991}],
 ['string revision',{...image,permission_revision:'7'}],['wrong word',{...image,word_id:'../file'}],
 ['invalid language',{...image,language_code:'JA'}],['invalid topic',{...image,topic_id:''}],
 ['image voice',{...image,voice:'f'}],['missing audio voice',{...audio,voice:null}],['wrong type',{...image,kind:'video'}],
 ['missing field',Object.fromEntries(Object.entries(image).filter(([k])=>k!=='voice'))],['array',[]]
])test('reject '+label+' before creating clients',async()=>{
 const x=await fixture();await denied(await x.handler(request(body)),400);assert.deepEqual(x.events,[]);
});
test('reject missing auth, non-JSON, malformed and oversized bodies',async()=>{
 const x=await fixture();await denied(await x.handler(request(image,{token:null})),401);
 await denied(await x.handler(request(image,{type:'text/plain'})),400);
 await denied(await x.handler(request('{',{raw:true})),400);
 await denied(await x.handler(request(' '.repeat(4097),{raw:true})),400);assert.deepEqual(x.events,[]);
});
for(const [label,opts,status] of [
 ['Auth denial',{authError:1},401],['scope denial',{denied:1},403],['missing verified copy',{missing:1},404],
 ['SQL transport throw',{rpcThrows:1},503],['foreign owner proof',{proof:{owner_id:OTHER}},503],
 ['wrong language proof',{proof:{language_code:'my'}},503],['wrong revision proof',{proof:{permission_revision:8}},503],
 ['wrong resource proof',{proof:{word_id:ASSET}},503],['wrong voice proof',{proof:{voice:'f'}},503],
 ['extra raw source proof',{proof:{source:'secret native text'}},503],['path injection',{proof:{asset_id:'../private'}},503],
 ['mime mismatch',{proof:{mime_type:'audio/mpeg'}},503],['unknown MIME',{proof:{mime_type:'image/svg+xml'}},503],
 ['unsafe size',{proof:{byte_size:MAX_BYTES+1}},503],['invalid hash',{proof:{sha256_hex:'x'}},503]
])test(label+' never creates service client',async()=>{const x=await fixture(opts);await denied(await x.handler(request()),status);noService(x.events);});
for(const body of [image,audio,{...audio,voice:'m'}])test('verified binary delivery '+body.kind+'/'+body.voice,async()=>{
 const x=await fixture({body});const res=await x.handler(request(body));assert.equal(res.status,200);
 assert.deepEqual(new Uint8Array(await res.arrayBuffer()),x.bytes);
 assert.equal(res.headers.get('Content-Type'),x.proof.mime_type);
 assert.equal(res.headers.get('X-KG-Media-Owner'),OWNER);assert.equal(res.headers.get('X-KG-Media-Revision'),'7');
 assert.equal(res.headers.get('X-KG-Media-Asset'),ASSET);assert.match(res.headers.get('Cache-Control'),/no-store/);
 assert.equal(res.headers.get('X-Content-Type-Options'),'nosniff');assert.equal(res.headers.get('Access-Control-Allow-Origin'),ORIGIN);
 const args={p_expected_revision:7,p_language:'ja',p_topic:'food',p_word:WORD,p_kind:body.kind,p_voice:body.voice};
 assert.deepEqual(x.events,[['user','Bearer fixture-token'],['auth','fixture-token'],['rpc','kg_chart_ol2_my_chart_media',args],
 ['service'],['bucket',BUCKET],['download','protected/'+ASSET+(body.kind==='image'?'.png':'.mp3')],
 ['auth','fixture-token'],['rpc','kg_chart_ol2_my_chart_media',args]]);
});
for(const [label,opts,status] of [
 ['storage denied',{storageError:true},503],['storage throws',{storageThrows:true},503],
 ['wrong length',{actualBytes:new Uint8Array([1,2,3])},503],['MIME corrupted',{actualMime:'image/svg+xml'},503],
 ['hash mismatch',{actualBytes:new Uint8Array([137,80,78,71,13,10,26,10,1,2,4])},503],
 ['bad signature despite matching digest',{bytes:new Uint8Array([1,2,3])},503],
 ['revoked during download',{denied:2},403],['asset disabled during download',{missing:2},403],
 ['asset replaced during download',{last:{asset_id:WORD}},403],['source revision changed during download',{last:{permission_revision:8}},403],
 ['identity changed during download',{changedOwner:true},403],['identity verification lost',{authError:2},403],
 ['final SQL transport throws',{rpcThrows:2},503],['digest proof changed',{last:{sha256_hex:'f'.repeat(64)}},403]
])test(label+' withholds all bytes',async()=>{const x=await fixture(opts);await denied(await x.handler(request()),status);
 assert.equal(x.events.filter(x=>x[0]==='download').length,1);});
