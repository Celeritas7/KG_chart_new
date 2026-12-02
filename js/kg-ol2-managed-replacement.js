/* OL-2 source-disabled complete Chart-only grant replacement.
 * Exact active identity/revision read, existing atomic replacement, readback.
 * No adoption, lifecycle, retry, storage or fallback writes.
 */
(function(root){
 'use strict';
 const MAX=9007199254740990;
 const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const exact=(v,ks)=>obj(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const email=v=>typeof v==='string'&&v.length<=254&&v===v.trim().toLowerCase()&&/^[^\s@]+@[^\s@]+$/.test(v);
 const token=(v,n)=>typeof v==='string'&&v.length>0&&v.length<=n&&v===v.trim();
 const key=t=>JSON.stringify([t.language_code,t.topic_id]);
 const seteq=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&new Set(a).size===a.length&&new Set(b).size===b.length&&a.every(x=>b.includes(x));
 const topic=t=>exact(t,['language_code','topic_id'])&&token(t.language_code,10)&&token(t.topic_id,50);
 const list=(a,n,pred,keyFn=x=>x)=>Array.isArray(a)&&a.length<=n&&a.every(pred)&&new Set(a.map(keyFn)).size===a.length;
 const groups=(l,t)=>list(l,100,v=>token(v,10))&&list(t,2000,topic,key)&&t.every(x=>l.includes(x.language_code));
 const same=(a,b)=>seteq(a.languages,b.languages)&&seteq(a.topics.map(key),b.topics.map(key))&&seteq(a.features,b.features);
 function snapshot(data,target,actorId){
  const ks=['contract','actor_id','uid','email','mode','state','revision','languages','topics','features','available_languages','available_topics','chart_available'];
  if(!exact(data,ks)||!uuid(actorId)||!uuid(target.p_uid)||!email(target.p_email)||
    data.contract!==1||data.actor_id!==actorId||data.uid!==target.p_uid||data.email!==target.p_email||
    data.mode!=='restricted'||data.state!=='active'||!Number.isSafeInteger(data.revision)||data.revision<1||data.revision>MAX||
    !groups(data.languages,data.topics)||!groups(data.available_languages,data.available_topics)||
    !list(data.features,100,v=>token(v,128))||typeof data.chart_available!=='boolean')
   throw Error('Invalid or mismatched managed learner response.');
  return JSON.parse(JSON.stringify(data));
 }
 function selection(b,languages,topics){
  if(!b.chart_available||!seteq(b.features,['chart']))throw Error('Existing features are outside this Chart-only replacement phase.');
  if(b.revision>=MAX)throw Error('Permission revision exhausted.');
  if(!groups(languages,topics)||!languages.length||!topics.length||
    !languages.every(l=>b.available_languages.includes(l)&&topics.some(t=>t.language_code===l))||
    !topics.every(t=>b.available_topics.some(x=>key(x)===key(t))))
   throw Error('Choose at least one available translated topic for every selected language.');
  const desired={languages:[...languages].sort(),topics:topics.map(t=>({...t})).sort((a,b)=>key(a).localeCompare(key(b))),features:['chart']};
  if(same(b,desired))throw Error('No permission selection change.');
  return {p_uid:b.uid,p_email:b.email,p_expected_revision:b.revision,p_languages:desired.languages,p_topics:desired.topics,p_features:desired.features};
 }
 const ackMatches=(ack,args)=>exact(ack,['uid','mode','state','revision'])&&ack.uid===args.p_uid&&
   ack.mode==='restricted'&&ack.state==='active'&&ack.revision===args.p_expected_revision+1;
 const readbackMatches=(data,args)=>data.uid===args.p_uid&&data.email===args.p_email&&data.revision===args.p_expected_revision+1&&
   same(data,{languages:args.p_languages,topics:args.p_topics,features:args.p_features});
 async function verified({sb,actorId,current}){
  if(!current()||root.navigator?.onLine===false)return false;
  try{const a=await sb.auth.getUser();return current()&&root.navigator?.onLine!==false&&!a?.error&&a?.data?.user?.id===actorId&&uuid(actorId);}
  catch{return false;}
 }
 async function read({sb,actorId,current,target}){
  if(!uuid(target.p_uid)||!email(target.p_email))return {kind:'invalid'};
  const ctx={sb,actorId,current};
  if(!await verified(ctx)||!current())return {kind:'actor-unverified'};
  let reply;
  try{reply=await sb.rpc('kg_chart_ol2_admin_managed_grants',target);}catch{/* no verified result */}
  if(!await verified(ctx)||!current())return {kind:'actor-unverified'};
  try{if(!reply?.error)return {kind:'read',data:snapshot(reply?.data,target,actorId)};}catch{/* invalid result */}
  return {kind:'unavailable'};
 }
 async function replace({sb,actorId,current,baseline,args}){
  let exactArgs;
  try{
   const b=snapshot(baseline,{p_uid:baseline.uid,p_email:baseline.email},actorId);
   exactArgs=selection(b,args.p_languages,args.p_topics);
   if(!exact(args,Object.keys(exactArgs))||JSON.stringify(exactArgs)!==JSON.stringify(args))return {kind:'not-sent'};
  }catch{return {kind:'not-sent'};}
  const ctx={sb,actorId,current};
  if(!await verified(ctx)||!current())return {kind:'actor-unverified',dispatched:false};
  let reply;
  try{reply=await sb.rpc('kg_chart_ol1b_replace_grants',exactArgs);}catch{/* uncertain; no resend */}
  if(!current())return {kind:'actor-unverified',dispatched:true};
  const after=await read({...ctx,target:{p_uid:exactArgs.p_uid,p_email:exactArgs.p_email}});
  if(after.kind==='actor-unverified'||!current())return {kind:'actor-unverified',dispatched:true};
  const match=after.kind==='read'&&readbackMatches(after.data,exactArgs);
  if(!reply?.error&&ackMatches(reply?.data,exactArgs)&&match)return {kind:'confirmed',revision:after.data.revision};
  if(reply?.data===null&&['40001','PT409','42501','22023','22003','23514'].includes(reply?.error?.code)&&!match)return {kind:'rejected'};
  return {kind:'unknown',matchingCurrent:match,newer:after.kind==='read'&&after.data.revision>exactArgs.p_expected_revision+1};
 }
 function mount(container,{sb,actorId,users,languages,topicTranslations,current,onClose}){
  container.innerHTML='<section data-ol2-replace><h2>Replace managed learner grants</h2>'+
   '<p>Active managed learners only. Read the exact current identity and stored grants before editing. Chart-only replacements; no adoption or lifecycle changes.</p>'+
   '<form data-replace-target style="display:grid;gap:12px"><label>Existing learner<select data-replace-email required style="display:block;width:100%"></select></label>'+
   '<label>Confirmed Auth UID<input data-replace-uid required autocomplete="off" spellcheck="false" style="display:block;width:100%"></label>'+
   '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="submit" class="btn btn-accent">Read current managed grants</button>'+
   '<button type="button" class="btn" data-replace-close>Close</button></div></form>'+
   '<p role="status" data-replace-status aria-live="polite"></p><section data-replace-result hidden style="overflow-wrap:anywhere"></section></section>';
  const q=s=>container.querySelector(s),form=q('[data-replace-target]'),select=q('[data-replace-email]'),uid=q('[data-replace-uid]'),
   submit=form.querySelector('[type=submit]'),status=q('[data-replace-status]'),result=q('[data-replace-result]');
  let disposed=false,locked=false,ready=false,started=false,generation=0,subscription;
  const isCurrent=()=>!disposed&&!locked&&container.isConnected&&current();
  const live=g=>isCurrent()&&generation===g&&root.navigator.onLine!==false;
  const disableTarget=v=>{select.disabled=v;uid.disabled=v;submit.disabled=v;};
  const clear=msg=>{generation++;result.replaceChildren();result.hidden=true;status.textContent=msg;disableTarget(locked||!ready||started);};
  function lock(msg){locked=true;clear(msg);select.replaceChildren();uid.value='';}
  function close(){disposed=true;generation++;result.replaceChildren();result.hidden=true;subscription?.unsubscribe();root.removeEventListener('offline',offline);}
  function offline(){if(!isCurrent())return;if(started)lock('Connection lost after replacement attempt. Outcome may be unknown; do not resend.');else if(!ready)lock('Offline before administrator verification. Close and reopen.');else clear('Offline. Read discarded; reconnect and request a fresh read.');}
  root.addEventListener('offline',offline);q('[data-replace-close]').addEventListener('click',onClose);disableTarget(true);
  const option=(value,label)=>{const o=document.createElement('option');o.value=value;o.textContent=label;select.append(o);};
  option('','Choose an existing learner');
  function line(parent,label,value){const p=document.createElement('p');p.textContent=label+': '+value;parent.append(p);}
  function checkbox(parent,label,value,checked){const l=document.createElement('label'),i=document.createElement('input');i.type='checkbox';i.value=value;i.checked=checked;l.append(i,document.createTextNode(' '+label));parent.append(l);return i;}
  function button(parent,label,fn){const b=document.createElement('button');b.type='button';b.className='btn';b.textContent=label;b.addEventListener('click',fn);parent.append(b);return b;}
  const target=()=>({p_uid:uid.value.trim(),p_email:select.value});
  const checked=p=>[...p.querySelectorAll('input:checked')].map(i=>i.value);
  const langLabel=l=>((languages||[]).find(x=>x.code===l)?.name_english||l)+' ('+l+')';
  const topicLabel=t=>{const name=(topicTranslations||[]).find(x=>x.language_code===t.language_code&&x.topic_id===t.topic_id)?.title_native;return t.language_code+' / '+t.topic_id+(name?' — '+name:'');};
  function render(b,g){
   result.replaceChildren();result.hidden=false;
   const title=document.createElement('h3');title.textContent='Current stored grants';result.append(title);
   line(result,'Learner',b.email);line(result,'Confirmed UID',b.uid);line(result,'Revision',b.revision);
   line(result,'Stored languages',b.languages.join(', ')||'(none)');
   line(result,'Stored topics',b.topics.map(t=>t.language_code+' / '+t.topic_id).join(', ')||'(none)');
   line(result,'Stored features',b.features.join(', ')||'(none)');
   if(!b.chart_available||!seteq(b.features,['chart'])||b.revision>=MAX){status.textContent='Read verified; replacement unavailable for this feature selection or revision. No changes made.';return;}
   const explanation=document.createElement('p');explanation.textContent='Choose the entire replacement. Unavailable stored grants are listed above and will not carry forward if you confirm. Private exclusions still apply; these are stored grants, not effective lesson access.';result.append(explanation);
   const langBox=document.createElement('fieldset'),topicBox=document.createElement('fieldset'),reviewBox=document.createElement('section');
   for(const [box,text] of [[langBox,'Replacement languages'],[topicBox,'Replacement topics']]){
    const legend=document.createElement('legend');legend.textContent=text;box.append(legend);box.style.display='grid';box.style.gap='6px';box.style.minWidth='0';result.append(box);
   }
   for(const l of b.available_languages)checkbox(langBox,langLabel(l),l,b.languages.includes(l));
   let reviewed=null;
   function invalidate(){reviewed=null;reviewBox.replaceChildren();status.textContent='Selection changed. Review the entire replacement before submitting.';}
   function updateTopics(keep){topicBox.querySelectorAll('label').forEach(l=>l.remove());for(const t of b.available_topics.filter(t=>checked(langBox).includes(t.language_code)))checkbox(topicBox,topicLabel(t),key(t),keep.has(key(t)));}
   updateTopics(new Set(b.topics.map(key)));
   langBox.addEventListener('change',()=>{if(!live(g)||started)return;updateTopics(new Set(checked(topicBox)));invalidate();});
   topicBox.addEventListener('change',()=>{if(live(g)&&!started)invalidate();});
   const planNow=()=>selection(b,checked(langBox),checked(topicBox).map(v=>{const [language_code,topic_id]=JSON.parse(v);return {language_code,topic_id};}));
   const reviewButton=button(result,'Review replacement',()=>{
    if(!live(g)||started)return;invalidate();
    let plan;try{plan=planNow();}catch(e){status.textContent=e.message;return;}reviewed=plan;
    line(reviewBox,'Replace languages with',plan.p_languages.join(', '));line(reviewBox,'Replace topics with',plan.p_topics.map(t=>t.language_code+' / '+t.topic_id).join(', '));
    line(reviewBox,'Feature','chart');line(reviewBox,'Expected current revision',plan.p_expected_revision);
    const confirm=checkbox(reviewBox,'I confirm this complete replacement for the exact learner.','confirmed',false);
    const apply=button(reviewBox,'Publish replacement',async()=>{
     if(!live(g)||started||reviewed!==plan||!confirm.checked||apply.disabled||!apply.isConnected)return;
     try{if(JSON.stringify(planNow())!==JSON.stringify(plan)||JSON.stringify(target())!==JSON.stringify({p_uid:plan.p_uid,p_email:plan.p_email}))throw Error('changed');}
     catch{invalidate();status.textContent='Selection or target changed. Read and review again.';return;}
     started=true;disableTarget(true);reviewButton.disabled=true;apply.disabled=true;confirm.disabled=true;
     for(const el of result.querySelectorAll('input'))el.disabled=true;
     status.textContent='Submitting once and checking authoritative current grants. Closing cannot cancel a dispatched request.';
     let out;try{out=await replace({sb,actorId,current:()=>live(g),baseline:b,args:plan});}catch{out={kind:'unknown'};}
     if(!live(g))return;
     if(out.kind==='actor-unverified'){lock(out.dispatched?'Administrator verification failed after dispatch. Outcome may be unknown; do not resend.':'Administrator verification failed before dispatch. No replacement sent.');return;}
     status.textContent=out.kind==='confirmed'?'Replacement confirmed at revision '+out.revision+'. Current stored grants matched at readback.':
      out.kind==='rejected'?'Server rejected the replacement. No success confirmed; close and obtain a fresh read.':
      out.kind==='not-sent'?'Replacement was not sent. Close and read again.':
      out.newer?'Replacement outcome or current state is unconfirmed: a newer revision exists. Do not resend.':
      out.matchingCurrent?'Current grants match, but exact acknowledgement is unconfirmed. Do not resend.':
      'Replacement outcome unconfirmed. Do not resend; inspect the authoritative record.';
    });
    apply.disabled=true;confirm.addEventListener('change',()=>{apply.disabled=!confirm.checked||!live(g)||started||reviewed!==plan;});
    status.textContent='Replacement reviewed. Confirm explicitly to submit once.';
   });result.append(reviewBox);
  }
  form.addEventListener('input',e=>{if(!isCurrent()||!ready||started)return;if(e.target===select)uid.value='';clear('Target changed. Read current managed grants.');});
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(!isCurrent()||!ready||started||submit.disabled)return;
   clear('Reading current managed grants…');const g=generation,t=target();
   if(!uuid(t.p_uid)||!email(t.p_email)){status.textContent='Choose the learner and enter their exact confirmed UID.';return;}
   if(root.navigator.onLine===false){status.textContent='Offline. No read requested.';return;}
   submit.disabled=true;const out=await read({sb,actorId,current:()=>live(g),target:t});
   if(!live(g))return;
   if(out.kind==='actor-unverified'){lock('Current administrator could not be verified. Close and reopen.');return;}
   submit.disabled=false;
   if(out.kind!=='read'){status.textContent='Current managed grants unavailable or refused. No replacement enabled.';return;}
   if(JSON.stringify(target())!==JSON.stringify(t)){clear('Target changed. Read current managed grants.');return;}
   status.textContent='Current managed identity and stored grants verified.';render(out.data,g);
  });
  try{
   subscription=sb.auth.onAuthStateChange((event,session)=>{
    if(disposed)return;if(event==='INITIAL_SESSION'&&session?.user?.id===actorId)return;
    lock(started?'Authentication changed after replacement attempt. Outcome may be unknown; do not resend.':'Authentication changed. Current grant read discarded.');
   })?.data?.subscription;
   if(!subscription||typeof subscription.unsubscribe!=='function')lock('Authentication monitoring unavailable. Close and reopen.');
  }catch{lock('Authentication monitoring unavailable. Close and reopen.');}
  (async()=>{
   const g=generation;
   if(!await verified({sb,actorId,current:()=>live(g)})){if(isCurrent())lock('Current administrator could not be verified. Close and reopen.');return;}
   if(!live(g))return;
   for(const u of (users||[]).filter(x=>x.role==='operator'&&email(x.email)))option(u.email,u.email);
   ready=true;disableTarget(false);status.textContent='Choose the exact learner and read current managed grants.';
  })();
  return {close};
 }
 root.KGOL2ManagedReplacement={snapshot,selection,ackMatches,readbackMatches,read,replace,mount};
})(typeof window!=='undefined'?window:globalThis);
