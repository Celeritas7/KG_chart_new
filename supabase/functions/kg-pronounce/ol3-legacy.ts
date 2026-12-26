// OL-3A2A: legacy-only pronunciation for the actual OL1B online backend.
// The historical U/F/RV router is NOT part of this entrypoint.
// Every paid attempt and privileged operation requires positive current legacy
// authorization. No missing-RPC fallback or client/environment override.
import { CORS, LOCALES, MAX_TEXT, MAX_WAV, DEFAULT_LIMIT, base64ToBytes,
  checkWav, referenceFor, parseAzure, callAzure, PronunciationAuthorizationError } from './core.ts';
import type { Deps } from './core.ts';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id=(v:unknown):v is string=>typeof v==='string'&&UUID.test(v);
const object=(v:any)=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:any,keys:string[])=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const MAX_B64=Math.ceil(MAX_WAV/3)*4+4;
const MAX_JSON=MAX_B64+16384;
const headers={...CORS,'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
const fail=(status:number,reason:string,message:string)=>json(status,{ok:false,reason,message});
const authFailure=(error:unknown)=>{
 const code=error instanceof PronunciationAuthorizationError?error.code:'unconfirmed';
 if(code==='42501')return fail(403,'not_allowed','Pronunciation is not available for this account.');
 if(code==='40001')return fail(409,'reconcile','Access changed. Check your current permissions.');
 return fail(503,'unconfirmed','Pronunciation authorization or result could not be confirmed.');
};
export function legacyRevision(snapshot:any):number|null{
 return exact(snapshot,['contract','mode','revision','server_enforced','languages','topics','features'])&&
  snapshot.contract===1&&snapshot.mode==='legacy'&&snapshot.server_enforced===false&&
  Number.isSafeInteger(snapshot.revision)&&snapshot.revision>=0&&snapshot.revision<=9007199254740990&&
  snapshot.languages===null&&snapshot.topics===null&&snapshot.features===null?snapshot.revision:null;
}
async function readBody(req:Request){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('Content-Type')||'')||!req.body)throw Error('json required');
 const reader=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let n=0,s='';
 try{
  while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;
   if(n>MAX_JSON)throw Error('body too large');s+=decoder.decode(value,{stream:true});}
  return JSON.parse(s+decoder.decode());
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export function makeOL3LegacyHandler(deps:Deps){
 return async(req:Request):Promise<Response>=>{
  if(req.method==='OPTIONS')return new Response('ok',{headers:{...CORS,'Cache-Control':'no-store'}});
  const configured=!!(deps.env('AZURE_SPEECH_KEY')&&deps.env('AZURE_SPEECH_REGION'));
  if(req.method==='GET')return json(200,{ok:true,configured});
  if(req.method!=='POST')return fail(405,'bad_request','POST only.');
  if(!configured)return fail(500,'config','Pronunciation is temporarily unavailable.');
  const auth=req.headers.get('Authorization')||'';
  if(!/^Bearer \S+$/.test(auth))return fail(401,'auth','Please sign in.');
  const bearer=auth.slice(7);
  let db:any,owner:string;
  try{
   db=deps.userClient(auth);
   const {data,error}=await db.auth.getUser(bearer);
   if(error||!id(data?.user?.id))return fail(401,'auth','Please sign in again.');
   owner=data.user.id;
  }catch{return fail(401,'auth','Please sign in again.');}
  let revision:number|null=null;
  const verify=async()=>{
   try{
    // Same pinned caller bearer for both Auth and the existing snapshot.
    // The OL1B snapshot derives identity from current Auth, not request data.
    const u=await db.auth.getUser(bearer);
    if(u.error||u.data?.user?.id!==owner)throw new PronunciationAuthorizationError('42501');
    const {data,error}=await db.rpc('kg_chart_u3_my_access_snapshot');
    if(error)throw new PronunciationAuthorizationError(error.code);
    if(data?.mode==='restricted')throw new PronunciationAuthorizationError('42501');
    const v=legacyRevision(data);
    if(v===null)throw new PronunciationAuthorizationError();
    if(revision!==null&&v!==revision)throw new PronunciationAuthorizationError('40001');
    revision=v;
   }catch(e){
    if(e instanceof PronunciationAuthorizationError)throw e;
    throw new PronunciationAuthorizationError();
   }
  };
  // Classify before consuming an assessment body or constructing a service client.
  try{await verify();}catch(e){return authFailure(e);}
  let body:any,wav:Uint8Array;
  try{
   body=await readBody(req);
   if(!object(body)||Object.keys(body).some(k=>!['lang','text','audio','vocabulary_id','sentence_id','source'].includes(k))||
      typeof body.lang!=='string'||!Object.hasOwn(LOCALES,body.lang)||typeof body.text!=='string'||
      typeof body.audio!=='string'||body.audio.length>MAX_B64||
      (body.vocabulary_id!=null&&!id(body.vocabulary_id))||(body.sentence_id!=null&&!id(body.sentence_id))||
      (body.source!=null&&!['word','speak_lines'].includes(body.source)))throw Error('invalid');
   body.text=body.text.normalize('NFC').trim();
   if(!body.text||body.text.length>MAX_TEXT)throw Error('text');
   wav=base64ToBytes(body.audio);
   if(checkWav(wav))throw Error('wav');
  }catch{return fail(400,'bad_request','Invalid or oversized pronunciation request.');}
  const vocabulary_id=body.vocabulary_id??null,sentence_id=vocabulary_id?null:body.sentence_id??null;
  const source=body.source==='speak_lines'?'speak_lines':'word';
  let admin:any,limit:number,used:number;
  try{
   await verify();
   admin=deps.adminClient();
   const lim=await admin.from('kg_chart_settings').select('value').eq('key','pronunciation_daily_limit').maybeSingle();
   if(lim?.error)throw new PronunciationAuthorizationError();
   limit=Number.isSafeInteger(lim?.data?.value)&&lim.data.value>0?lim.data.value:DEFAULT_LIMIT;
   const now=deps.now?deps.now():new Date();
   const day=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())).toISOString();
   const counts=await admin.from('kg_chart_pronunciation_attempts').select('id',{count:'exact',head:true})
    .eq('user_id',owner).gte('created_at',day);
   if(counts?.error||!Number.isSafeInteger(counts?.count)||counts.count<0)throw new PronunciationAuthorizationError();
   used=counts.count;
   await verify();
  }catch(e){return authFailure(e);}
  if(used>=limit)return fail(429,'limit','The pronunciation daily limit has been reached.');
  let assessed:Awaited<ReturnType<typeof callAzure>>;
  try{
   // callAzure calls verify immediately before EACH provider dispatch,
   // outside its retry catch. Authorization denial cannot become a retry.
   assessed=await callAzure(deps,wav,LOCALES[body.lang],referenceFor(body.lang,body.text),verify);
   await verify();
  }catch(e){return authFailure(e);}
  if('error' in assessed)return fail(assessed.error==='azure_slow'?503:502,assessed.error!,'Pronunciation provider is unavailable.');
  let parsed:ReturnType<typeof parseAzure>;
  try{parsed=parseAzure(assessed.data);}catch{return fail(502,'azure','Pronunciation result was invalid.');}
  if(parsed.status!=='Success')return json(200,{ok:false,reason:'no_speech',message:'No speech was recognized. Try again.'});
  const row={user_id:owner,language_code:body.lang,vocabulary_id,sentence_id,source,reference_text:body.text,
   score:parsed.score,accuracy:parsed.accuracy,fluency:parsed.fluency,completeness:parsed.completeness,words:parsed.words};
  try{
   await verify();
   // Existing OL1B managed-history trigger also refuses service-role inserts
   // for any managed target, even if it changes after the last Edge check.
   const saved=await admin.from('kg_chart_pronunciation_attempts').insert(row);
   if(!saved||saved.error)throw new PronunciationAuthorizationError(saved?.error?.code);
   await verify();
  }catch(e){return authFailure(e);}
  return json(200,{ok:true,score:parsed.score,accuracy:parsed.accuracy,fluency:parsed.fluency,
   completeness:parsed.completeness,words:parsed.words,used:used+1,limit,saved:true});
 };
}
