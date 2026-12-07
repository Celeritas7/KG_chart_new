/* OL-R3 lifecycle: explicit retained identity, legal transition,
 * complete Chart + optional Word quiz restoration, exact state + audit readback.
 * No adoption, retry, account deletion, raw writes or offline fallback.
 */
(function(root){
 'use strict';
 const MAX=9007199254740990,TERMINAL=9007199254740991;
 const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const exact=(v,ks)=>obj(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const email=v=>typeof v==='string'&&v.length<=254&&v===v.trim().toLowerCase()&&/^[^\s@]+@[^\s@]+$/.test(v);
 const token=(v,n)=>typeof v==='string'&&v.length>0&&v.length<=n&&v===v.trim();
 const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
 const key=t=>JSON.stringify([t.language_code,t.topic_id]);
 const seteq=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&new Set(a).size===a.length&&new Set(b).size===b.length&&a.every(v=>b.includes(v));
 const topic=t=>exact(t,['language_code','topic_id'])&&token(t.language_code,10)&&token(t.topic_id,50);
 const list=(a,n,pred,keyFn=x=>x)=>Array.isArray(a)&&a.length<=n&&a.every(pred)&&new Set(a.map(keyFn)).size===a.length;
 const groups=(l,t)=>list(l,100,v=>token(v,10))&&list(t,2000,topic,key)&&t.every(x=>l.includes(x.language_code));
 const same=(a,b)=>seteq(a.languages,b.languages)&&seteq(a.topics.map(key),b.topics.map(key))&&seteq(a.features,b.features);
 // Source-disabled pending the separately reviewed backend Cards grant release.
 const KG_OL2_ADMIN_CARDS_ENABLED = false;
 const selectableFeatures=KG_OL2_ADMIN_CARDS_ENABLED?['chart','quiz.words','cards']:['chart','quiz.words'];
 const supportedFeatures=f=>seteq(f,['chart'])||seteq(f,['chart','quiz.words'])||
   (KG_OL2_ADMIN_CARDS_ENABLED&&(seteq(f,['chart','cards'])||seteq(f,['chart','cards','quiz.words'])));
 const availableSelection=(features,available)=>supportedFeatures(features)&&Array.isArray(available)&&features.every(f=>available.includes(f));
 const availability=(b,available)=>available===null&&b.restore_available?['chart']:available;
 async function featureCatalog(sb){
  let timer;
  try{
   const query=sb.from('kg_chart_access_feature_catalog').select('feature_key,is_active').in('feature_key',selectableFeatures).limit(selectableFeatures.length+1);
   const reply=await Promise.race([Promise.resolve(query),new Promise(resolve=>{timer=root.setTimeout(()=>resolve(null),3000);})]);
   if(reply?.error||!list(reply?.data,selectableFeatures.length,r=>exact(r,['feature_key','is_active'])&&selectableFeatures.includes(r.feature_key)&&typeof r.is_active==='boolean',r=>r.feature_key))return null;
   return selectableFeatures.filter(f=>reply.data.some(r=>r.feature_key===f&&r.is_active));
  }catch{return null;}finally{root.clearTimeout(timer);}
 }
 const states=['active','disabled','revoked'];
 const legal=(from,to)=>(from==='active'&&['disabled','revoked'].includes(to))||(from==='disabled'&&['active','revoked'].includes(to))||(from==='revoked'&&to==='active');
 function auditValid(a,state,revision){
  return exact(a,['actor_id','revision','previous_revision','from_state','to_state'])&&uuid(a.actor_id)&&
   integer(a.revision,1,revision)&&integer(a.previous_revision,0,MAX)&&a.previous_revision<a.revision&&a.to_state===state&&
   ((a.from_state==='unbound'&&state==='active')||(legal(a.from_state,state)&&a.revision===a.previous_revision+1))&&
   (revision!==TERMINAL||a.revision===TERMINAL);
 }
 function snapshot(data,target,actorId){
  const ks=['contract','actor_id','uid','email','mode','state','revision','languages','topics','features','available_languages','available_topics','identity_verified','restore_available','last_transition'];
  if(!exact(data,ks)||!uuid(actorId)||!uuid(target.p_uid)||!email(target.p_email)||
    data.contract!==1||data.actor_id!==actorId||data.uid!==target.p_uid||data.email!==target.p_email||
    data.mode!=='restricted'||!states.includes(data.state)||!integer(data.revision,1,TERMINAL)||
    (data.revision===TERMINAL&&data.state==='active')||!auditValid(data.last_transition,data.state,data.revision)||
    !groups(data.languages,data.topics)||!groups(data.available_languages,data.available_topics)||
    !list(data.features,100,v=>token(v,128))||typeof data.identity_verified!=='boolean'||typeof data.restore_available!=='boolean')
   throw Error('Invalid or mismatched retained lifecycle response.');
  if(data.restore_available){
   if(data.state==='active'||!data.identity_verified||data.revision>=MAX||!supportedFeatures(data.features)||!data.available_languages.length||!data.available_topics.length)
    throw Error('Invalid restoration eligibility.');
  }else if(data.available_languages.length||data.available_topics.length)throw Error('Unexpected restoration catalog.');
  return JSON.parse(JSON.stringify(data));
 }
 function actions(b,availableFeatures=['chart']){
  if(b.revision>=TERMINAL)return [];
  const out=b.state==='active'?['disabled','revoked']:b.state==='disabled'?['revoked']:[];
  if(b.state!=='active'&&b.restore_available&&b.identity_verified&&b.revision<MAX&&supportedFeatures(b.features)&&availableSelection(['chart'],availability(b,availableFeatures)))out.push('active');
  return out;
 }
 function plan(b,to,languages=null,topics=null,features=to==='active'?b.features:null,availableFeatures=['chart']){
  if(!legal(b.state,to)||!actions(b,availableFeatures).includes(to))throw Error('This lifecycle transition is not available.');
  if(to==='active'){
   if(!availableSelection(features,availability(b,availableFeatures)))throw Error(KG_OL2_ADMIN_CARDS_ENABLED?'Choose Chart and only currently available optional Word quiz and Cards access.':'Choose Chart and only currently available optional Word quiz access.');
   if(!groups(languages,topics)||!languages.length||!topics.length||
    !languages.every(l=>b.available_languages.includes(l)&&topics.some(t=>t.language_code===l))||
    !topics.every(t=>b.available_topics.some(x=>key(x)===key(t))))
    throw Error('Select at least one available translated lesson per selected language.');
   languages=[...languages].sort();
   topics=topics.map(t=>({...t})).sort((a,b)=>key(a).localeCompare(key(b)));
   features=[...features].sort();
  }else if(languages!==null||topics!==null||features!==null)throw Error('Closing access must not replace grants.');
  return {p_uid:b.uid,p_email:b.email,p_expected_revision:b.revision,p_to_state:to,
   p_languages:languages,p_topics:topics,p_features:features};
 }
 const ackMatches=(a,args)=>exact(a,['uid','revision','mode','state'])&&a.uid===args.p_uid&&
  a.revision===args.p_expected_revision+1&&a.mode==='restricted'&&a.state===args.p_to_state;
 function readbackMatches(after,b,args,actorId){
  if(after.uid!==args.p_uid||after.email!==args.p_email||after.actor_id!==actorId||
    after.mode!=='restricted'||after.state!==args.p_to_state||after.revision!==args.p_expected_revision+1)return false;
  const t=after.last_transition;
  if(!auditValid(t,after.state,after.revision)||t.actor_id!==actorId||t.revision!==after.revision||
   t.previous_revision!==args.p_expected_revision||t.from_state!==b.state)return false;
  return args.p_to_state==='active'?after.identity_verified&&same(after,{languages:args.p_languages,topics:args.p_topics,features:args.p_features}):same(after,b);
 }
 async function verified({sb,actorId,current}){
  if(!current()||root.navigator?.onLine===false)return false;
  try{const a=await sb.auth.getUser();return current()&&root.navigator?.onLine!==false&&!a?.error&&a?.data?.user?.id===actorId&&uuid(actorId);}
  catch{return false;}
 }
 async function read({sb,actorId,current,target,includeFeatureCatalog=true}){
  if(!uuid(target.p_uid)||!email(target.p_email))return {kind:'invalid'};
  const ctx={sb,actorId,current};
  if(!await verified(ctx)||!current())return {kind:'actor-unverified'};
  let data,availableFeatures=null;
  try{
   const reply=await sb.rpc('kg_chart_ol2_admin_lifecycle_state',target);
   if(!reply?.error)data=snapshot(reply?.data,target,actorId);
   if(data?.restore_available&&includeFeatureCatalog&&current()&&root.navigator?.onLine!==false)availableFeatures=await featureCatalog(sb);
  }catch{/* unverified */}
  if(!await verified(ctx)||!current())return {kind:'actor-unverified'};
  return data?{kind:'read',data,availableFeatures}:{kind:'unavailable'};
 }
 async function apply({sb,actorId,current,baseline,args,availableFeatures=null}){
  let b,expected;
  try{
   b=snapshot(baseline,{p_uid:baseline.uid,p_email:baseline.email},actorId);
   expected=plan(b,args.p_to_state,args.p_languages,args.p_topics,args.p_features,availableFeatures);
   if(!exact(args,Object.keys(expected))||JSON.stringify(args)!==JSON.stringify(expected))return {kind:'not-sent'};
  }catch{return {kind:'not-sent'};}
  const ctx={sb,actorId,current};
  if(!await verified(ctx)||!current())return {kind:'actor-unverified',dispatched:false};
  let reply;
  try{reply=await sb.rpc('kg_chart_ol1b_learner_lifecycle',expected);}catch{/* uncertain; no resend */}
  if(!current())return {kind:'actor-unverified',dispatched:true};
  const after=await read({...ctx,target:{p_uid:expected.p_uid,p_email:expected.p_email},includeFeatureCatalog:false});
  if(after.kind==='actor-unverified'||!current())return {kind:'actor-unverified',dispatched:true};
  const match=after.kind==='read'&&readbackMatches(after.data,b,expected,actorId);
  if(!reply?.error&&ackMatches(reply?.data,expected)&&match)return {kind:'confirmed',data:after.data};
  if(reply?.data===null&&['40001','PT409','42501','22023','22003','23514'].includes(reply?.error?.code)&&!match)return {kind:'rejected'};
  return {kind:'unknown',matchingCurrent:match,newer:after.kind==='read'&&after.data.revision>expected.p_expected_revision+1};
 }
 function mount(container,{sb,actorId,languages,topicTranslations,current,onClose}){
  container.innerHTML='<section data-ol2-lifecycle><h2>Manage learner access</h2>'+
   '<p>Enter the exact retained email and Auth UID, even for revoked learners no longer in the allowlist. This does not delete accounts or learning history. Restore reviewed Chart permissions with optional Word quiz access.</p>'+
   '<form data-life-target style="display:grid;gap:12px"><label>Retained learner email<input data-life-email type="email" required autocomplete="off" style="display:block;width:100%"></label>'+
   '<label>Retained Auth UID<input data-life-uid required autocomplete="off" spellcheck="false" style="display:block;width:100%"></label>'+
   '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="submit" class="btn btn-accent">Read retained learner state</button>'+
   '<button type="button" class="btn" data-life-close>Close</button></div></form>'+
   '<p role="status" data-life-status aria-live="polite"></p><section data-life-result hidden style="overflow-wrap:anywhere"></section></section>';
  const q=s=>container.querySelector(s),form=q('[data-life-target]'),emailInput=q('[data-life-email]'),uid=q('[data-life-uid]'),
   submit=form.querySelector('[type=submit]'),status=q('[data-life-status]'),result=q('[data-life-result]');
  let disposed=false,locked=false,ready=false,started=false,generation=0,subscription;
  const isCurrent=()=>!disposed&&!locked&&container.isConnected&&current();
  const live=g=>isCurrent()&&generation===g&&root.navigator.onLine!==false;
  const disableTarget=v=>{emailInput.disabled=v;uid.disabled=v;submit.disabled=v;};
  const clear=msg=>{generation++;result.replaceChildren();result.hidden=true;status.textContent=msg;disableTarget(locked||!ready||started);};
  function lock(msg){locked=true;clear(msg);emailInput.value='';uid.value='';}
  function close(){disposed=true;generation++;result.replaceChildren();result.hidden=true;emailInput.value='';uid.value='';subscription?.unsubscribe();root.removeEventListener('offline',offline);}
  function offline(){if(!isCurrent())return;if(started)lock('Connection lost after lifecycle attempt. Outcome may be unknown; do not resend.');else if(!ready)lock('Offline before administrator verification. Close and reopen.');else clear('Offline. Read discarded; reconnect and request a fresh read.');}
  root.addEventListener('offline',offline);q('[data-life-close]').addEventListener('click',onClose);disableTarget(true);
  const target=()=>({p_uid:uid.value.trim(),p_email:emailInput.value.trim()});
  function line(parent,label,value){const p=document.createElement('p');p.textContent=label+': '+value;parent.append(p);}
  function checkbox(parent,label,value,selected){const l=document.createElement('label'),i=document.createElement('input');i.type='checkbox';i.value=value;i.checked=selected;l.append(i,document.createTextNode(' '+label));parent.append(l);return i;}
  function button(parent,label,fn){const b=document.createElement('button');b.type='button';b.className='btn';b.textContent=label;b.addEventListener('click',fn);parent.append(b);return b;}
  const checked=p=>[...p.querySelectorAll('input:checked')].map(i=>i.value);
  const langLabel=l=>((languages||[]).find(x=>x.code===l)?.name_english||l)+' ('+l+')';
  const topicLabel=t=>{const name=(topicTranslations||[]).find(x=>x.language_code===t.language_code&&x.topic_id===t.topic_id)?.title_native;return t.language_code+' / '+t.topic_id+(name?' — '+name:'');};
  const labels={disabled:'Disable access',revoked:'Revoke access',active:'Restore access'};
  function render(b,g,availableFeatures,readOnly=false){
   result.replaceChildren();result.hidden=false;
   const title=document.createElement('h3');title.textContent='Retained learner state';result.append(title);
   line(result,'Learner',b.email);line(result,'Auth UID',b.uid);line(result,'State',b.state);line(result,'Revision',b.revision);
   line(result,'Current Auth identity verified',b.identity_verified?'Yes':'No');
   line(result,'Stored languages',b.languages.join(', ')||'(none)');
   line(result,'Stored topics',b.topics.map(t=>t.language_code+' / '+t.topic_id).join(', ')||'(none)');
   line(result,'Stored features',b.features.join(', ')||'(none)');
   line(result,'Last lifecycle transition',b.last_transition.from_state+' → '+b.last_transition.to_state+' at revision '+b.last_transition.revision);
   if(readOnly)return;
   const allowed=actions(b,availableFeatures);
   const eligibleFeatures=availability(b,availableFeatures);
   if(b.restore_available&&availableFeatures===null)line(result,KG_OL2_ADMIN_CARDS_ENABLED?'Optional feature availability':'Word quiz availability','Could not be verified. You can review a Chart-only restoration.');
   else if(b.restore_available&&!availableSelection(['chart'],eligibleFeatures))line(result,'Feature catalog','Chart is unavailable. Restoration is withheld; available disable/revoke actions retain all stored grants and history.');
   if(!allowed.length){status.textContent='Retained state verified. No further lifecycle action available.';return;}
   const warning=document.createElement('p');
   warning.textContent='Stored grants are not effective private-lesson access. Disable/revoke preserve grants and history. Restore requires an explicit complete selection of Chart and optional Word quiz'+(KG_OL2_ADMIN_CARDS_ENABLED?' and Cards':'')+' access. Previously downloaded bytes cannot be recalled.';result.append(warning);
   if(b.state!=='active'&&!allowed.includes('active'))line(result,'Restoration','Unavailable for current identity, features, catalog or revision');
   const selectLabel=document.createElement('label'),select=document.createElement('select');selectLabel.textContent='Lifecycle action';select.style.display='block';select.style.width='100%';selectLabel.append(select);result.append(selectLabel);
   for(const [value,label] of [['','Choose an action'],...allowed.map(v=>[v,labels[v]])]){
    const option=document.createElement('option');option.value=value;option.textContent=label;select.append(option);
   }
   const restoreBox=document.createElement('section'),reviewBox=document.createElement('section');result.append(restoreBox);
   let langBox,topicBox,featureBox,reviewed=null;
   function invalidate(){reviewed=null;reviewBox.replaceChildren();status.textContent='Selection changed. Review the exact lifecycle action before submitting.';}
   function updateTopics(keep){topicBox.querySelectorAll('label').forEach(l=>l.remove());for(const t of b.available_topics.filter(t=>checked(langBox).includes(t.language_code)))checkbox(topicBox,topicLabel(t),key(t),keep.has(key(t)));}
   function renderRestore(){
    restoreBox.replaceChildren();langBox=null;topicBox=null;featureBox=null;
    if(select.value!=='active')return;
    const p=document.createElement('p');p.textContent='Choose the complete restored selection. Eligible prior grants are preselected; unavailable stored grants remain listed above and will not carry forward.';restoreBox.append(p);
    langBox=document.createElement('fieldset');topicBox=document.createElement('fieldset');featureBox=document.createElement('fieldset');
    for(const [box,text] of [[langBox,'Restored languages'],[topicBox,'Restored lessons'],[featureBox,'Restored features']]){
     const legend=document.createElement('legend');legend.textContent=text;box.append(legend);box.style.display='grid';box.style.gap='6px';box.style.minWidth='0';restoreBox.append(box);
    }
    for(const l of b.available_languages)checkbox(langBox,langLabel(l),l,b.languages.includes(l));
    checkbox(featureBox,'Chart (required)','chart',true).disabled=true;
    if(eligibleFeatures.includes('quiz.words'))checkbox(featureBox,'Word quiz (English → Native)','quiz.words',b.features.includes('quiz.words'));
    else if(b.features.includes('quiz.words'))line(featureBox,'Unavailable stored feature',KG_OL2_ADMIN_CARDS_ENABLED?
     'quiz.words. This reviewed restoration will remove Word quiz access. Other explicitly selected features may remain.':
     'quiz.words. This reviewed restoration will remove Word quiz access and retain Chart only.');
   if(KG_OL2_ADMIN_CARDS_ENABLED){
    if(eligibleFeatures.includes('cards'))checkbox(featureBox,'Cards (session-only practice)','cards',b.features.includes('cards'));
    else if(b.features.includes('cards'))line(featureBox,'Unavailable stored feature','cards. This reviewed restoration will remove Cards access. Other explicitly selected features may remain.');
   }
    updateTopics(new Set(b.topics.map(key)));
    langBox.addEventListener('change',()=>{if(!live(g)||started)return;updateTopics(new Set(checked(topicBox)));invalidate();});
    topicBox.addEventListener('change',()=>{if(live(g)&&!started)invalidate();});
    featureBox.addEventListener('change',()=>{if(live(g)&&!started)invalidate();});
   }
   select.addEventListener('change',()=>{if(!live(g)||started)return;invalidate();renderRestore();});
   const planNow=()=>select.value==='active'?plan(b,'active',checked(langBox),checked(topicBox).map(v=>{const [language_code,topic_id]=JSON.parse(v);return {language_code,topic_id};}),checked(featureBox),availableFeatures):plan(b,select.value);
   const reviewButton=button(result,'Review lifecycle action',()=>{
    if(!live(g)||started)return;invalidate();
    let args;try{args=planNow();}catch(e){status.textContent=e.message;return;}reviewed=args;
    line(reviewBox,'Learner',args.p_email);line(reviewBox,'Transition',b.state+' → '+args.p_to_state);
    line(reviewBox,'Expected current revision',args.p_expected_revision);
    if(args.p_to_state==='active'){line(reviewBox,'Restore languages',args.p_languages.join(', '));line(reviewBox,'Restore lessons',args.p_topics.map(t=>t.language_code+' / '+t.topic_id).join(', '));line(reviewBox,'Restore features',args.p_features.join(', '));}
    else line(reviewBox,'Stored grants and learner history','Retain; no replacement');
    const confirm=checkbox(reviewBox,'I confirm this exact learner lifecycle action.','confirmed',false);
    const publish=button(reviewBox,'Apply reviewed lifecycle action',async()=>{
     if(!live(g)||started||reviewed!==args||!confirm.checked||publish.disabled||!publish.isConnected)return;
     try{if(JSON.stringify(planNow())!==JSON.stringify(args)||JSON.stringify(target())!==JSON.stringify({p_uid:args.p_uid,p_email:args.p_email}))throw Error('changed');}
     catch{invalidate();status.textContent='Selection or target changed. Read and review again.';return;}
     started=true;disableTarget(true);reviewButton.disabled=true;publish.disabled=true;
     for(const el of result.querySelectorAll('input,select'))el.disabled=true;
     status.textContent='Submitting once and checking current state and lifecycle audit. Closing cannot cancel a dispatched request.';
     let out;try{out=await apply({sb,actorId,current:()=>live(g),baseline:b,args,availableFeatures});}catch{out={kind:'unknown'};}
     if(!live(g))return;
     if(out.kind==='actor-unverified'){lock(out.dispatched?'Administrator verification failed after dispatch. Outcome may be unknown; do not resend.':'Administrator verification failed before dispatch. No action sent.');return;}
     if(out.kind==='confirmed'){render(out.data,g,null,true);status.textContent='Lifecycle transition confirmed: '+out.data.state+' at revision '+out.data.revision+'. Current state and audit matched. Close and read again for another action.';return;}
     status.textContent=out.kind==='rejected'?'Server rejected the lifecycle action. No success confirmed; close and obtain a fresh read.':
      out.kind==='not-sent'?'Action was not sent. Close and read again.':
      out.newer?'Lifecycle outcome or current state is unconfirmed: a newer revision exists. Do not resend.':
      out.matchingCurrent?'Current state and audit match, but exact acknowledgement is unconfirmed. Do not resend.':
      'Lifecycle outcome unconfirmed. Do not resend; close and read the retained learner state.';
    });
    publish.disabled=true;confirm.addEventListener('change',()=>{publish.disabled=!confirm.checked||!live(g)||started||reviewed!==args;});
    status.textContent='Lifecycle action reviewed. Confirm explicitly to submit once.';
   });result.append(reviewBox);
  }
  form.addEventListener('input',()=>{if(isCurrent()&&ready&&!started)clear('Target changed. Read retained learner state.');});
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(!isCurrent()||!ready||started||submit.disabled)return;
   clear('Reading retained learner state…');const g=generation,t=target();
   if(!uuid(t.p_uid)||!email(t.p_email)){status.textContent='Enter the exact canonical retained email and Auth UID.';return;}
   if(root.navigator.onLine===false){status.textContent='Offline. No read requested.';return;}
   submit.disabled=true;const out=await read({sb,actorId,current:()=>live(g),target:t});
   if(!live(g))return;
   if(out.kind==='actor-unverified'){lock('Current administrator could not be verified. Close and reopen.');return;}
   submit.disabled=false;
   if(out.kind!=='read'){status.textContent='Retained learner state unavailable or refused. No lifecycle action enabled.';return;}
   if(JSON.stringify(target())!==JSON.stringify(t)){clear('Target changed. Read retained learner state.');return;}
   status.textContent='Retained identity and lifecycle state verified.';render(out.data,g,out.availableFeatures);
  });
  try{
   subscription=sb.auth.onAuthStateChange((event,session)=>{
    if(disposed)return;if(event==='INITIAL_SESSION'&&session?.user?.id===actorId)return;
    lock(started?'Authentication changed after lifecycle attempt. Outcome may be unknown; do not resend.':'Authentication changed. Retained state read discarded.');
   })?.data?.subscription;
   if(!subscription||typeof subscription.unsubscribe!=='function')lock('Authentication monitoring unavailable. Close and reopen.');
  }catch{lock('Authentication monitoring unavailable. Close and reopen.');}
  (async()=>{
   const g=generation;
   if(!await verified({sb,actorId,current:()=>live(g)})){if(isCurrent())lock('Current administrator could not be verified. Close and reopen.');return;}
   if(!live(g))return;ready=true;disableTarget(false);status.textContent='Enter the exact retained learner identity.';
  })();
  return {close};
 }
 root.KGOL2Lifecycle={snapshot,actions,plan,ackMatches,readbackMatches,read,apply,mount};
})(typeof window!=='undefined'?window:globalThis);
