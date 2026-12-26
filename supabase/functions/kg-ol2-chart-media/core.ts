// OL-2-M1 review-only authenticated binary delivery. No public or signed URL.
export const BUCKET='kg-chart-online-media';
export const MAX_BYTES=5242880;
const UUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const HASH=/^[0-9a-f]{64}$/;
const EXT:Record<string,string>=Object.freeze({'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','audio/mpeg':'.mp3'});
type Config={env:(key:string)=>string|undefined,userClient:(auth:string)=>any,adminClient:()=>any};
const exact=(v:any,keys:string[])=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const requestKeys=['permission_revision','language_code','topic_id','word_id','kind','voice'];
function validRequest(b:any){
 return exact(b,requestKeys)&&Number.isSafeInteger(b.permission_revision)&&b.permission_revision>=1&&b.permission_revision<=9007199254740990&&
 typeof b.language_code==='string'&&/^[a-z]{2,3}$/.test(b.language_code)&&typeof b.topic_id==='string'&&
 b.topic_id.length>=1&&b.topic_id.length<=50&&b.topic_id.trim()===b.topic_id&&
 typeof b.word_id==='string'&&UUID.test(b.word_id)&&
 ((b.kind==='image'&&b.voice===null)||(b.kind==='audio'&&['m','f'].includes(b.voice)));
}
function projection(a:any,b:any,owner:string){
 return exact(a,['contract','owner_id',...requestKeys,'asset_id','mime_type','byte_size','sha256_hex'])&&
 a.contract===1&&a.owner_id===owner&&requestKeys.every(k=>a[k]===b[k])&&
 typeof a.asset_id==='string'&&UUID.test(a.asset_id)&&typeof a.mime_type==='string'&&Object.hasOwn(EXT,a.mime_type)&&
 (b.kind==='audio'?a.mime_type==='audio/mpeg':a.mime_type.startsWith('image/'))&&
 Number.isSafeInteger(a.byte_size)&&a.byte_size>=1&&a.byte_size<=MAX_BYTES&&typeof a.sha256_hex==='string'&&HASH.test(a.sha256_hex);
}
const same=(a:any,b:any)=>Object.keys(a).every(k=>a[k]===b[k]);
// Cheap signature guard in addition to exact SHA-256 and staged verification.
// This is not a full codec/decoder validation.
function magic(bytes:Uint8Array,mime:string){
 const starts=(v:number[],offset=0)=>bytes.length>=offset+v.length&&v.every((x,i)=>bytes[offset+i]===x);
 if(mime==='image/jpeg')return starts([255,216,255]);
 if(mime==='image/png')return starts([137,80,78,71,13,10,26,10]);
 if(mime==='image/webp')return starts([82,73,70,70])&&starts([87,69,66,80],8);
 if(mime==='audio/mpeg')return starts([73,68,51])||(bytes.length>=3&&bytes[0]===255&&(bytes[1]&224)===224);
 return false;
}
async function boundedJson(req:Request){
 const stream=req.body;if(!stream)throw Error('missing body');
 const reader=stream.getReader();const decoder=new TextDecoder('utf-8',{fatal:true});let total=0,body='';
 try{
  while(true){const {value,done}=await reader.read();if(done)break;
   total+=value.byteLength;if(total>4096){await reader.cancel();throw Error('too large');}
   body+=decoder.decode(value,{stream:true});
  }
  body+=decoder.decode();return JSON.parse(body);
 }finally{reader.releaseLock();}
}
function allowedOrigins(raw:string|undefined){
 return new Set((raw||'').split(',').map(x=>x.trim()).filter(x=>{
  try{const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password&&u.origin===x;}catch{return false;}
 }));
}
export function makeHandler(deps:Config){
 return async(req:Request):Promise<Response>=>{
  const origin=req.headers.get('Origin'),allow=allowedOrigins(deps.env('KG_OL2_MEDIA_ALLOWED_ORIGINS'));
  const headers:Record<string,string>={'Cache-Control':'no-store, private, max-age=0','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization'};
  if(origin&&allow.has(origin)){
   headers['Access-Control-Allow-Origin']=origin;
   headers['Access-Control-Allow-Methods']='POST, OPTIONS';
   headers['Access-Control-Allow-Headers']='authorization, apikey, x-client-info, content-type';
   headers['Access-Control-Expose-Headers']='X-KG-Media-Owner, X-KG-Media-Revision, X-KG-Media-Asset';
  }
  const fail=(status:number,reason:string)=>new Response(JSON.stringify({ok:false,reason}),{status,headers:{...headers,'Content-Type':'application/json'}});
  if(deps.env('KG_OL2_MEDIA_ENABLED')!=='true'||!allow.size)return fail(503,'media_disabled');
  if(!origin||!allow.has(origin))return fail(403,'origin_not_allowed');
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return fail(405,'method_not_allowed');
  const auth=req.headers.get('Authorization')||'';
  if(!/^Bearer \S+$/.test(auth))return fail(401,'authentication_required');
  if(!(req.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return fail(400,'invalid_request');
  let b:any;try{b=await boundedJson(req);}catch{return fail(400,'invalid_request');}
  if(!validRequest(b))return fail(400,'invalid_request');
  try{
   const user=deps.userClient(auth);
   const verify=async()=>{
    const {data,error}=await user.auth.getUser(auth.slice(7));
    const uid=data?.user?.id;
    return !error&&typeof uid==='string'&&UUID.test(uid)?uid:null;
   };
   const owner=await verify();if(!owner)return fail(401,'authentication_required');
   const args={p_expected_revision:b.permission_revision,p_language:b.language_code,p_topic:b.topic_id,p_word:b.word_id,p_kind:b.kind,p_voice:b.voice};
   const authorize=()=>user.rpc('kg_chart_ol2_my_chart_media',args);
   const first=await authorize();
   if(first.error)return fail(403,'media_not_authorized');
   if(first.data===null)return fail(404,'media_unavailable');
   if(!projection(first.data,b,owner))return fail(503,'media_unavailable');
   const proof=first.data;
   // No service credential or storage request until current authorization.
   // This bucket is a future dedicated private copy; never the public bucket.
   const admin=deps.adminClient();
   const path='protected/'+proof.asset_id+EXT[proof.mime_type];
   const downloaded=await admin.storage.from(BUCKET).download(path);
   if(downloaded.error||!(downloaded.data instanceof Blob)||downloaded.data.size!==proof.byte_size||
     downloaded.data.size>MAX_BYTES||downloaded.data.type!==proof.mime_type)return fail(503,'media_unavailable');
   const bytes=await downloaded.data.arrayBuffer();
   if(bytes.byteLength!==proof.byte_size||!magic(new Uint8Array(bytes),proof.mime_type))return fail(503,'media_unavailable');
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
   if(digest!==proof.sha256_hex)return fail(503,'media_unavailable');
   // Reverify after the potentially slow object download/hash. No signed
   // URL survives revocation; a response already delivered cannot be recalled.
   if(await verify()!==owner)return fail(403,'media_not_authorized');
   const last=await authorize();
   if(last.error||!projection(last.data,b,owner)||!same(proof,last.data))return fail(403,'media_not_authorized');
   return new Response(bytes,{status:200,headers:{...headers,'Content-Type':proof.mime_type,
    'Content-Security-Policy':"default-src 'none'; sandbox",'X-KG-Media-Owner':owner,
    'X-KG-Media-Revision':String(b.permission_revision),'X-KG-Media-Asset':proof.asset_id}});
  }catch{return fail(503,'media_unavailable');}
 };
}
