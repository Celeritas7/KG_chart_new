/* OL-R1B: source-disabled atomic first-admission administrator UI.
 * No Auth creation, legacy allowlist write, feature expansion, or blind resend.
 * Fixed RPCs only, verified pinned bearer; no persisted enrollment intent.
 */
(function(root){
 'use strict';
 const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const exact=(v,ks)=>obj(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const email=v=>typeof v==='string'&&v.length<=254&&v===v.trim().toLowerCase()&&/^[^\s@]+@[^\s@]+$/.test(v);
 const hash=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
 const lang=v=>typeof v==='string'&&/^[a-z]{2,3}$/.test(v);
 const token=(v,n)=>typeof v==='string'&&v.length>0&&v.length<=n&&v===v.trim()&&!v.includes('\u0000');
 const key=t=>JSON.stringify([t.language_code,t.topic_id]);
 const topic=t=>exact(t,['language_code','topic_id'])&&lang(t.language_code)&&token(t.topic_id,50);
 const list=(v,n,pred,id=x=>x)=>Array.isArray(v)&&v.length>0&&v.length<=n&&v.every(pred)&&new Set(v.map(id)).size===v.length;
 const sameSet=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&new Set(a).size===a.length&&new Set(b).size===b.length&&a.every(v=>b.includes(v));
 const names=Object.freeze({review:'kg_chart_olr1a_review_new_learner',enroll:'kg_chart_olr1a_enroll_new_learner',state:'kg_chart_ol2_admin_lifecycle_state'});
 const definite=new Set(['40001','PT409','42501','22023','22003','23514','23505']);
 const MAX_BYTES=2097152;
 const clone=v=>JSON.parse(JSON.stringify(v));
 function catalogOptions(c){
  if(!obj(c)||!Array.isArray(c.languages)||!Array.isArray(c.topics)||!Array.isArray(c.topicTranslations))throw Error('Catalog unavailable.');
  const langs=c.languages.filter(x=>x?.is_active===true&&lang(x.code)).map(x=>({code:x.code,label:typeof x.name_english==='string'?x.name_english:x.code}));
  if(langs.length>100||new Set(langs.map(x=>x.code)).size!==langs.length)throw Error('Catalog languages could not be verified.');
  const visible=new Set(c.topics.filter(x=>x?.is_hidden===false&&token(x.id,50)).map(x=>x.id));
  const topics=c.topicTranslations.filter(x=>x&&langs.some(l=>l.code===x.language_code)&&visible.has(x.topic_id))
   .map(x=>({language_code:x.language_code,topic_id:x.topic_id,label:typeof x.title_native==='string'?x.title_native:x.topic_id}));
  if(topics.length>20000||new Set(topics.map(key)).size!==topics.length)throw Error('Catalog topics could not be verified.');
  return {languages:langs,topics};
 }
 function validScope(l,t){
  return list(l,100,lang)&&list(t,2000,topic,key)&&t.every(x=>l.includes(x.language_code))&&l.every(x=>t.some(y=>y.language_code===x));
 }
 function intent(raw,c){
  if(!exact(raw,['uid','email','reference','languages','topics'])||!uuid(raw.uid)||!email(raw.email))
   throw Error('Enter the exact confirmed Auth UID and canonical lowercase email.');
  if(typeof raw.reference!=='string'||!token(raw.reference.trim(),500))throw Error('Enter an independent identity and ownership-review reference (1–500 characters).');
  if(!validScope(raw.languages,raw.topics)||!raw.languages.every(l=>c.languages.some(x=>x.code===l))||
    !raw.topics.every(t=>c.topics.some(x=>key(x)===key(t))))
   throw Error('Select at least one available translated lesson for each selected language.');
  return {p_uid:raw.uid,p_email:raw.email,p_review_reference:raw.reference.trim(),
   p_languages:[...raw.languages].sort(),p_topics:raw.topics.map(t=>({language_code:t.language_code,topic_id:t.topic_id})).sort((a,b)=>key(a).localeCompare(key(b)))};
 }
 function payload(plan){
  if(!exact(plan,['p_uid','p_email','p_review_reference','p_languages','p_topics','p_review_digest','p_expected_revision'])||
   !uuid(plan.p_uid)||!email(plan.p_email)||!token(plan.p_review_reference,500)||!validScope(plan.p_languages,plan.p_topics)||
   !hash(plan.p_review_digest)||plan.p_expected_revision!==0)throw Error('Invalid reviewed first enrollment.');
  return clone(plan);
 }
 function verifiedReview(data,proposed,actorId){
  if(!exact(data,['contract','actor_id','uid','email','expected_revision','review_digest','feature'])||
   data.contract!==1||!uuid(actorId)||data.actor_id!==actorId||data.uid!==proposed.p_uid||data.email!==proposed.p_email||
   data.expected_revision!==0||data.feature!=='chart'||!hash(data.review_digest))throw Error('Invalid or mismatched new learner review.');
  return payload({...proposed,p_review_digest:data.review_digest,p_expected_revision:0});
 }
 function ackMatches(data,args,actorId){
  return exact(data,['contract','actor_id','uid','email','mode','state','revision','review_digest'])&&
   data.contract===1&&data.actor_id===actorId&&data.uid===args.p_uid&&data.email===args.p_email&&
   data.mode==='restricted'&&data.state==='active'&&data.revision===1&&data.review_digest===args.p_review_digest;
 }
 function parseState(data,target,actorId){
  if(!root.KGOL2Lifecycle||typeof root.KGOL2Lifecycle.snapshot!=='function')throw Error('Verified lifecycle parser unavailable.');
  return root.KGOL2Lifecycle.snapshot(data,target,actorId);
 }
 function readbackMatches(data,args,actorId){
  try{
   const b=parseState(data,{p_uid:args.p_uid,p_email:args.p_email},actorId),a=b.last_transition;
   return b.revision===1&&b.state==='active'&&b.identity_verified===true&&
    sameSet(b.languages,args.p_languages)&&sameSet(b.topics.map(key),args.p_topics.map(key))&&sameSet(b.features,['chart'])&&
    a.actor_id===actorId&&a.from_state==='unbound'&&a.to_state==='active'&&a.previous_revision===0&&a.revision===1;
  }catch{return false;}
 }
 const live=ctx=>ctx.current()&&!ctx.signal?.aborted&&root.navigator?.onLine!==false&&root.document?.hidden!==true;
 async function pinned(ctx,expected){
  if(!uuid(ctx.actorId)||!live(ctx))return null;
  try{
   const a=await ctx.sb.auth.getSession();if(!live(ctx)||a?.error)return null;
   const s=a?.data?.session,t=s?.access_token;
   if(s?.user?.id!==ctx.actorId||typeof t!=='string'||!t||/\s/.test(t)||(expected!==undefined&&expected!==t))return null;
   const u=await ctx.sb.auth.getUser(t);
   if(!live(ctx)||u?.error||u?.data?.user?.id!==ctx.actorId)return null;
   const b=await ctx.sb.auth.getSession();
   if(!live(ctx)||b?.error||b?.data?.session?.user?.id!==ctx.actorId||b.data.session.access_token!==t)return null;
   return t;
  }catch{return null;}
 }
 async function boundedJson(response,check){
  if(!/^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type')||'')||!response.body)throw Error('Invalid response.');
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let n=0,text='';
  try{
   while(true){if(!check())throw Error('Interrupted.');const {value,done}=await reader.read();if(!check())throw Error('Interrupted.');if(done)break;
    n+=value.byteLength;if(n>MAX_BYTES)throw Error('Oversize response.');text+=decoder.decode(value,{stream:true});}
   return JSON.parse(text+decoder.decode());
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 }
 async function post(ctx,operation,args,t,onDispatch=()=>{}){
  if(!Object.hasOwn(names,operation)||!await pinned(ctx,t)||!live(ctx))return {kind:'actor-unverified',dispatched:false};
  let url;
  try{const u=new URL(ctx.projectUrl);if(u.protocol!=='https:'||u.origin!==ctx.projectUrl||u.username||u.password||typeof ctx.anonKey!=='string'||!ctx.anonKey)throw Error('origin');url=u.origin+'/rest/v1/rpc/'+names[operation];}
  catch{return {kind:'not-sent',dispatched:false};}
  const abort=new AbortController(),cancel=()=>abort.abort();
  ctx.signal?.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(cancel,20000);
  let result={kind:'unknown',dispatched:true};
  try{
   if(!live(ctx))return {kind:'actor-unverified',dispatched:false};
   onDispatch();
   const response=await root.fetch(url,{method:'POST',headers:{Authorization:'Bearer '+t,apikey:ctx.anonKey,
     'Content-Type':'application/json','Content-Profile':'public','Accept':'application/json'},
     body:JSON.stringify(args),cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:abort.signal});
   if(!live(ctx)||abort.signal.aborted){await response.body?.cancel().catch(()=>{});throw Error('Interrupted.');}
   const data=await boundedJson(response,()=>live(ctx)&&!abort.signal.aborted);
   if(response.status===200)result={kind:'reply',data,dispatched:true};
   else if(response.status>=400&&response.status<600&&obj(data)&&definite.has(data.code))result={kind:'rejected',dispatched:true};
  }catch{/* Uncertain transport or malformed reply. No retry. */}
  finally{clearTimeout(timer);ctx.signal?.removeEventListener('abort',cancel);}
  if(!await pinned(ctx,t)||!live(ctx))return {kind:'actor-unverified',dispatched:true};
  return result;
 }
 async function prepare(ctx,proposed){
  if(!uuid(proposed?.p_uid)||!email(proposed?.p_email))return {kind:'invalid'};
  const t=await pinned(ctx);if(!t)return {kind:'actor-unverified'};
  const r=await post(ctx,'review',{p_uid:proposed.p_uid,p_email:proposed.p_email},t);
  if(r.kind==='actor-unverified')return r;
  try{if(r.kind==='reply')return {kind:'reviewed',plan:verifiedReview(r.data,proposed,ctx.actorId)};}catch{/* no verified review */}
  return {kind:'unavailable'};
 }
 async function readState(ctx,target,t){
  if(!exact(target,['p_uid','p_email'])||!uuid(target.p_uid)||!email(target.p_email))return {kind:'invalid'};
  if(t===undefined)t=await pinned(ctx);
  if(!t)return {kind:'actor-unverified'};
  const r=await post(ctx,'state',target,t);
  if(r.kind==='actor-unverified')return r;
  try{if(r.kind==='reply')return {kind:'read',data:parseState(r.data,target,ctx.actorId)};}catch{/* invalid projection */}
  return {kind:'unavailable'};
 }
 async function enroll(ctx,plan,onDispatch){
  let args;try{args=payload(plan);}catch{return {kind:'not-sent'};}
  const t=await pinned(ctx);if(!t)return {kind:'actor-unverified',dispatched:false};
  const r=await post(ctx,'enroll',args,t,onDispatch);
  if(r.kind==='actor-unverified'||r.kind==='not-sent')return r;
  const after=await readState(ctx,{p_uid:args.p_uid,p_email:args.p_email},t);
  if(after.kind==='actor-unverified'||!live(ctx))return {kind:'actor-unverified',dispatched:true};
  const match=after.kind==='read'&&readbackMatches(after.data,args,ctx.actorId);
  if(r.kind==='reply'&&ackMatches(r.data,args,ctx.actorId)&&match)return {kind:'confirmed',data:after.data};
  if(r.kind==='rejected'&&after.kind!=='read')return {kind:'rejected'};
  return {kind:'unknown',matchingCurrent:match,data:after.kind==='read'?after.data:null};
 }
 function mount(container,{sb,projectUrl,anonKey,actorId,catalog,current,onClose}){
  container.innerHTML='<section data-olr1b-enrollment><h2>Enroll new restricted learner</h2>'+
   '<p>For a confirmed Auth account that has never been admitted to KG Chart. Do not add this friend through the ordinary Users allowlist first. Existing approved learners require the separate reviewed adoption process.</p>'+
   '<p>Chart only: selected languages and lessons. Quizzes, progress and downloads are not included. This screen does not create or invite an Auth account.</p>'+
   '<form data-enroll-form style="display:grid;gap:10px;margin-top:12px">'+
   '<label>Confirmed learner email<input data-enroll-email type="email" maxlength="254" required autocomplete="off" style="display:block;width:100%;min-width:0"></label>'+
   '<label>Confirmed Auth UID<input data-enroll-uid maxlength="36" required autocomplete="off" spellcheck="false" style="display:block;width:100%;min-width:0"></label>'+
   '<label>Independent identity and ownership-review reference<input data-enroll-reference maxlength="500" required autocomplete="off" style="display:block;width:100%;min-width:0"></label>'+
   '<p style="font-size:12px">Obtain the exact UID/email independently and record a non-secret reference to your identity/history review. A server digest is not ownership proof.</p>'+
   '<fieldset style="min-width:0"><legend>Assigned languages</legend><div data-enroll-langs style="display:grid;gap:6px"></div></fieldset>'+
   '<fieldset style="min-width:0"><legend>Assigned translated lessons</legend><div data-enroll-topics style="display:grid;gap:6px"></div></fieldset>'+
   '<p style="font-size:12px">Only globally visible translated lessons are offered. The backend rechecks this learner’s private-lesson eligibility. No automatic all-language or all-lesson assignment.</p>'+
   '<div style="display:flex;flex-wrap:wrap;gap:8px"><button type="submit" class="btn btn-accent">Prepare enrollment review</button>'+
   '<button type="button" class="btn" data-enroll-recover>Read current learner state</button><button type="button" class="btn" data-enroll-close>Close</button></div></form>'+
   '<p role="status" aria-live="polite" data-enroll-status style="overflow-wrap:anywhere;margin-top:10px"></p>'+
   '<section data-enroll-result hidden style="overflow-wrap:anywhere;margin-top:12px"></section></section>';
  const q=s=>container.querySelector(s),form=q('[data-enroll-form]'),em=q('[data-enroll-email]'),uid=q('[data-enroll-uid]'),
   ref=q('[data-enroll-reference]'),langs=q('[data-enroll-langs]'),topics=q('[data-enroll-topics]'),
   submit=form.querySelector('[type=submit]'),recover=q('[data-enroll-recover]'),status=q('[data-enroll-status]'),result=q('[data-enroll-result]');
  let generation=0,disposed=false,locked=false,ready=false,busy=false,started=false,dispatched=false,subscription,operation,options,reviewed=null;
  const here=()=>!disposed&&!locked&&container.isConnected&&current();
  const currentGen=g=>here()&&generation===g&&root.navigator.onLine!==false&&!root.document.hidden;
  const ctx=(g,signal,extra=()=>true)=>({sb,projectUrl,anonKey,actorId,current:()=>currentGen(g)&&extra(),signal});
  const target=()=>({p_uid:uid.value,p_email:em.value});
  const checked=el=>[...el.querySelectorAll('input:checked')].map(x=>x.value);
  const sync=()=>{
   for(const el of form.querySelectorAll('input'))el.disabled=!ready||locked||started||busy;
   submit.disabled=!ready||locked||started||busy;
   recover.disabled=!ready||locked||busy;
  };
  const clearResult=()=>{reviewed=null;result.replaceChildren();result.hidden=true;};
  const invalidate=message=>{generation++;operation?.abort();operation=null;busy=false;clearResult();status.textContent=message;sync();};
  function lock(message){locked=true;invalidate(message);em.value='';uid.value='';ref.value='';langs.replaceChildren();topics.replaceChildren();sync();}
  const interrupted=reason=>{if(here())lock(dispatched?reason+' after enrollment dispatch. Outcome may be unknown. Do not resend; reopen and read current learner state.':reason+'. Review discarded. Close and reopen.');};
  const offline=()=>interrupted('Connection lost');
  const hidden=()=>{if(root.document.hidden)interrupted('Page hidden');};
  const pagehide=()=>interrupted('Page left');
  function close(){disposed=true;generation++;operation?.abort();operation=null;clearResult();em.value='';uid.value='';ref.value='';langs.replaceChildren();topics.replaceChildren();
   subscription?.unsubscribe();root.removeEventListener('offline',offline);root.removeEventListener('pagehide',pagehide);root.document.removeEventListener('visibilitychange',hidden);}
  function line(parent,label,value){const p=root.document.createElement('p');p.textContent=label+': '+value;parent.append(p);}
  function heading(parent,title){const h=root.document.createElement('h3');h.textContent=title;parent.append(h);}
  function checkbox(parent,label,value,selected=false){const l=root.document.createElement('label'),i=root.document.createElement('input');i.type='checkbox';i.value=value;i.checked=selected;
   l.style.overflowWrap='anywhere';l.append(i,root.document.createTextNode(' '+label));parent.append(l);return i;}
  function button(parent,label,fn){const b=root.document.createElement('button');b.type='button';b.className='btn btn-accent';b.textContent=label;b.addEventListener('click',fn);parent.append(b);return b;}
  function updateTopics(){
   const keep=new Set(checked(topics));topics.replaceChildren();
   for(const t of options.topics.filter(t=>checked(langs).includes(t.language_code)))checkbox(topics,t.language_code+' / '+t.topic_id+' — '+t.label,key(t),keep.has(key(t)));
  }
  function readIntent(){return intent({uid:uid.value,email:em.value,reference:ref.value,languages:checked(langs),
   topics:checked(topics).map(v=>{const [language_code,topic_id]=JSON.parse(v);return {language_code,topic_id};})},options);}
  function begin(message){invalidate(message);busy=true;operation=new AbortController();sync();return {g:generation,signal:operation.signal};}
  function finish(g){if(currentGen(g)){busy=false;operation=null;sync();}}
  function showState(b,title){
   clearResult();heading(result,title);line(result,'Learner email',b.email);line(result,'Auth UID',b.uid);
   line(result,'Current state',b.state);line(result,'Permission revision',b.revision);line(result,'Identity verified',b.identity_verified?'Yes':'No');
   line(result,'Stored languages',b.languages.join(', ')||'None');line(result,'Stored lessons',b.topics.map(t=>t.language_code+' / '+t.topic_id).join(', ')||'None');
   line(result,'Stored features',b.features.join(', ')||'None');
   line(result,'Last lifecycle transition',b.last_transition.from_state+' → '+b.last_transition.to_state+' at revision '+b.last_transition.revision);
   line(result,'Last transition actor UID',b.last_transition.actor_id);result.hidden=false;
  }
  function showReview(plan,proposed,g){
   clearResult();reviewed=plan;heading(result,'Enrollment reviewed — not submitted');
   line(result,'Confirmed account',plan.p_email);line(result,'Auth UID',plan.p_uid);line(result,'Selected languages',plan.p_languages.join(', '));
   line(result,'Selected lessons',plan.p_topics.map(t=>t.language_code+' / '+t.topic_id).join(', '));line(result,'Feature','Chart only');
   line(result,'Review reference (administrator supplied)',plan.p_review_reference);line(result,'Expected revision',0);line(result,'Review digest',plan.p_review_digest);
   const warning=root.document.createElement('p');warning.textContent='The server will revalidate the exact account and permissions. Closing after dispatch cannot cancel the server transaction. If the result is uncertain, read the current learner state; do not resend.';result.append(warning);
   const confirm=checkbox(result,'I confirm this exact new learner, independent identity review, and complete Chart-only selection.','confirmed');
   const apply=button(result,'Enroll reviewed learner',async()=>{
    if(!currentGen(g)||busy||started||reviewed!==plan||!confirm.checked||apply.disabled||!apply.isConnected)return;
    const matches=()=>{try{return JSON.stringify(readIntent())===JSON.stringify(proposed)&&confirm.checked;}catch{return false;}};
    if(!matches()){invalidate('Inputs changed. Prepare a fresh enrollment review.');return;}
    started=true;busy=true;operation=new AbortController();sync();confirm.disabled=true;apply.disabled=true;
    status.textContent='Submitting once and checking the exact receipt and current restricted state. Closing does not cancel dispatch.';
    let out;
    try{out=await enroll(ctx(g,operation.signal,matches),plan,()=>{dispatched=true;});}catch{out={kind:'unknown'};}
    if(!currentGen(g))return;
    if(out.kind==='actor-unverified'){lock(dispatched?'Administrator or reviewed inputs changed after dispatch. Outcome may be unknown. Do not resend; read current learner state.':'Administrator or reviewed inputs could not be verified before dispatch. No enrollment sent.');return;}
    finish(g);
    if(out.kind==='confirmed'){showState(out.data,'Enrollment confirmed');status.textContent='Enrollment confirmed: restricted, active, revision 1. Exact receipt and current scope matched. Production release and learner-device acceptance are separate.';return;}
    if(out.data)showState(out.data,'Current retained state observed — original enrollment not confirmed');
    status.textContent=out.kind==='not-sent'?'Enrollment was not sent. Close and review again.':
     out.kind==='rejected'?'Server rejected enrollment; no enrollment confirmed. Read current learner state before any further action. Do not resend.':
     out.matchingCurrent?'Current restricted state matches, but exact enrollment receipt is unconfirmed. Do not resend; use read-only recovery.':
     'Enrollment outcome or current scope unconfirmed. Do not resend. Read current learner state.';
   });
   apply.disabled=true;confirm.addEventListener('change',()=>{apply.disabled=!confirm.checked||!currentGen(g)||busy||started||reviewed!==plan;});
   result.hidden=false;
  }
  form.addEventListener('input',e=>{if(!here()||!ready||started||busy)return;if(langs.contains(e.target))updateTopics();invalidate('Inputs changed. Prepare a fresh enrollment review.');});
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(!here()||!ready||busy||started||submit.disabled)return;
   let proposed;try{proposed=readIntent();}catch(error){invalidate(error.message);return;}
   const {g,signal}=begin('Verifying the confirmed new identity and review digest…');
   const out=await prepare(ctx(g,signal),proposed);
   if(!currentGen(g))return;
   if(out.kind==='actor-unverified'){lock('Current administrator could not be verified. Close and reopen.');return;}
   finish(g);
   if(out.kind!=='reviewed'){status.textContent='New learner review unavailable or refused. No enrollment sent. Check exact identity, prior admission/history, and server readiness.';return;}
   try{if(JSON.stringify(readIntent())!==JSON.stringify(proposed))throw Error('changed');}catch{invalidate('Inputs changed. Prepare a fresh enrollment review.');return;}
   showReview(out.plan,proposed,g);status.textContent='Review prepared. Confirm the exact selection before enrolling.';
  });
  recover.addEventListener('click',async()=>{
   if(!here()||!ready||busy||recover.disabled)return;
   const t=target();if(!uuid(t.p_uid)||!email(t.p_email)){invalidate('Enter the exact confirmed Auth UID and canonical email for the retained state read.');return;}
   const {g,signal}=begin('Reading current retained learner state…');
   const out=await readState(ctx(g,signal),t);
   if(!currentGen(g))return;
   if(out.kind==='actor-unverified'){lock(dispatched?'Administrator could not be verified after dispatch. Outcome remains unknown; do not resend.':'Administrator could not be verified. Close and reopen.');return;}
   finish(g);
   if(JSON.stringify(target())!==JSON.stringify(t)){invalidate('Target changed. Read again.');return;}
   if(out.kind!=='read'){status.textContent='Retained state unavailable or refused. This does not prove that no enrollment was committed. Do not resend an uncertain request.';return;}
   started=true;sync();showState(out.data,'Current retained learner state — read only');
   status.textContent='Authoritative current state observed. This read does not confirm an earlier enrollment receipt or authorize another enrollment.';
  });
  q('[data-enroll-close]').addEventListener('click',onClose);
  root.addEventListener('offline',offline);root.addEventListener('pagehide',pagehide);root.document.addEventListener('visibilitychange',hidden);
  sync();
  try{subscription=sb.auth.onAuthStateChange((event,s)=>{if(disposed)return;if(event==='INITIAL_SESSION'&&s?.user?.id===actorId)return;interrupted('Authentication changed');})?.data?.subscription;
   if(!subscription||typeof subscription.unsubscribe!=='function')lock('Authentication monitoring unavailable. Close and reopen.');}
  catch{lock('Authentication monitoring unavailable. Close and reopen.');}
  (async()=>{
   const g=generation;status.textContent='Verifying the current administrator…';
   if(!await pinned(ctx(g,undefined))){if(here())lock('Current administrator could not be verified. Close and reopen.');return;}
   if(!currentGen(g))return;
   try{options=catalogOptions(catalog);if(!options.languages.length)throw Error('No active languages.');}
   catch{lock('Available lesson catalog could not be verified. Close and reopen after refreshing.');return;}
   for(const l of options.languages)checkbox(langs,l.label+' ('+l.code+')',l.code);
   ready=true;sync();status.textContent='Enter the exact confirmed new learner identity and selected lessons.';
  })();
  return {close};
 }
 root.KGOLR1BEnrollment={catalogOptions,intent,payload,verifiedReview,ackMatches,readbackMatches,prepare,enroll,readState,mount};
})(typeof window!=='undefined'?window:globalThis);
