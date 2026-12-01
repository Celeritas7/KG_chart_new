/* OL-2: review preparation for explicit existing-operator adoption.
 * The original review RPC is read-only; the separately gated initial-publication
 * callback requires explicit confirmation. No storage/offline/fallback path.
 * The containing admin entry is source-disabled; server authority is required.
 */
(function(root){
  'use strict';
  const MAX=9007199254740990;
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const HASH=/^[0-9a-f]{64}$/;
  const EMAIL=/^[^\s@]+@[^\s@]+$/;
  const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const id=v=>typeof v==='string'&&UUID.test(v);
  const hash=v=>typeof v==='string'&&HASH.test(v);
  const safe=v=>Number.isSafeInteger(v)&&v>=0;
  const email=v=>typeof v==='string'&&v.length<=254&&v===v.trim().toLowerCase()&&EMAIL.test(v);
  const activeLanguages=c=>(c.languages||[]).filter(l=>l.is_active===true&&typeof l.code==='string');
  const operators=c=>(c.users||[]).filter(u=>u.role==='operator'&&email(u.email));
  function topicOptions(c,lang){
    const visible=new Set((c.topics||[]).filter(t=>t.is_hidden===false).map(t=>t.id));
    return (c.topicTranslations||[]).filter(t=>t.language_code===lang&&visible.has(t.topic_id));
  }
  function intent(raw,catalog){
    if(!record(raw)||!id(raw.uid)||!email(raw.email)||!operators(catalog).some(u=>u.email===raw.email))
      throw Error('Choose an existing operator and enter the exact confirmed Auth UID.');
    if(typeof raw.reference!=='string'||!raw.reference.trim()||raw.reference.trim().length>500)
      throw Error('Enter a separate ownership-review reference (1–500 characters).');
    if(!Array.isArray(raw.languages)||raw.languages.length<1||raw.languages.length>100||
       new Set(raw.languages).size!==raw.languages.length||
       !raw.languages.every(l=>activeLanguages(catalog).some(x=>x.code===l)))
      throw Error('Choose at least one active language.');
    if(!Array.isArray(raw.topics)||raw.topics.length<1||raw.topics.length>2000||
       raw.topics.some(t=>!record(t)||!raw.languages.includes(t.language_code)||
         !topicOptions(catalog,t.language_code).some(x=>x.topic_id===t.topic_id)))
      throw Error('Choose visible translated topics within the selected languages.');
    const seen=new Set();
    for(const t of raw.topics){
      const key=JSON.stringify([t.language_code,t.topic_id]);
      if(seen.has(key))throw Error('Duplicate topic selection.');
      seen.add(key);
    }
    if(raw.languages.some(l=>!raw.topics.some(t=>t.language_code===l)))
      throw Error('Choose at least one topic for every selected language.');
    return {p_uid:raw.uid,p_email:raw.email,p_review_reference:raw.reference.trim(),
      p_languages:[...raw.languages].sort(),p_topics:raw.topics.map(t=>({language_code:t.language_code,topic_id:t.topic_id}))
        .sort((a,b)=>a.language_code.localeCompare(b.language_code)||a.topic_id.localeCompare(b.topic_id)),
      p_features:['chart']};
  }
  function verifiedReview(data,proposal){
    // The digest is an opaque consistency token, not evidence of ownership.
    if(!record(data)||!record(data.identity)||data.identity.uid!==proposal.p_uid||
       typeof data.identity.email!=='string'||data.identity.email.toLowerCase()!==proposal.p_email||
       typeof data.identity.confirmed!=='string'||!Number.isFinite(Date.parse(data.identity.confirmed))||
       !safe(data.revision)||!safe(data.revision_floor)||data.revision_floor<data.revision||
       data.revision_floor>=MAX||!hash(data.digest)||!record(data.sources)||
       Object.keys(data.sources).length===0||
       Object.values(data.sources).some(s=>!record(s)||!safe(s.count)||!hash(s.digest)))
      throw Error('Invalid, mismatched or exhausted history review. Nothing has been published.');
    return {...proposal,p_review_digest:data.digest,p_expected_revision:data.revision,
      revision_floor:data.revision_floor};
  }
  function mount(container,{sb,actorId,catalog,current,onClose,publishInitial=null}){
    const canPublish=typeof publishInitial==='function';
    container.innerHTML='<section data-ol2-review><h2>Prepare online learner review</h2>'+
      (canPublish?'<p>Review and explicitly publish an initial Chart-only grant. Preparing a proposal does not change permissions. This does not enable a production release. Quiz, ratings, pronunciation, progress changes and offline tools are held.</p>':'<p>Review only. No learner permission or account will be changed. Chart is a provisional proposal, not a released feature. Quiz, ratings, pronunciation, progress changes and offline tools are not offered here.</p>')+
      '<form data-ol2-form style="display:grid;gap:12px;margin-top:16px">'+
      '<div><label for="ol2-learner-email">Learner</label><select id="ol2-learner-email" required data-ol2-email style="display:block;width:100%"></select></div>'+
      '<div><label for="ol2-learner-uid">Confirmed Auth UID</label><input id="ol2-learner-uid" required data-ol2-uid type="text" autocomplete="off" spellcheck="false" style="display:block;width:100%;min-width:0"></div>'+
      '<div><label for="ol2-review-reference">External ownership-review reference</label><input id="ol2-review-reference" required data-ol2-reference maxlength="500" autocomplete="off" type="text" style="display:block;width:100%;min-width:0"></div>'+
      '<p style="font-size:12px">Obtain the UID and ownership-review reference separately. The history digest checks consistency only; it does not establish ownership.</p>'+
      '<fieldset style="min-width:0"><legend>Selected languages</legend><div data-ol2-languages style="display:grid;gap:8px"></div></fieldset>'+
      '<fieldset style="min-width:0"><legend>Globally available translated topics</legend><div data-ol2-topics style="display:grid;gap:8px"></div></fieldset>'+
      '<p>Proposed feature: Chart only. No automatic all-language or all-topic grants. Private lesson exclusions and effective access still require server enforcement.</p>'+
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-accent" type="submit">Read history and prepare proposal</button>'+
      '<button class="btn" type="button" data-ol2-close>Close</button></div></form>'+
      '<p role="status" data-ol2-status style="margin-top:12px" aria-live="polite"></p>'+
      '<section data-ol2-result hidden style="margin-top:12px;overflow-wrap:anywhere"></section></section>';
    const q=s=>container.querySelector(s),form=q('[data-ol2-form]'),select=q('[data-ol2-email]'),
      uid=q('[data-ol2-uid]'),reference=q('[data-ol2-reference]'),langs=q('[data-ol2-languages]'),
      topics=q('[data-ol2-topics]'),status=q('[data-ol2-status]'),result=q('[data-ol2-result]'),
      submit=form.querySelector('[type=submit]');
    let generation=0,disposed=false,locked=false,ready=false,publicationStarted=false,subscription;
    const isCurrent=()=>!disposed&&!locked&&container.isConnected&&current();
    const live=g=>isCurrent()&&generation===g&&navigator.onLine!==false;
    const clear=message=>{generation++;result.replaceChildren();result.hidden=true;status.textContent=message;submit.disabled=locked||!ready||publicationStarted;};
    function lock(message){
      locked=true;clear(message);
      // Sensitive review inputs are not left visible after an account change.
      select.replaceChildren();uid.value='';reference.value='';langs.replaceChildren();topics.replaceChildren();
      for(const el of form.querySelectorAll('input,select,button[type=submit]'))el.disabled=true;
    }
    function close(){
      disposed=true;generation++;result.replaceChildren();result.hidden=true;
      subscription?.unsubscribe();window.removeEventListener('offline',offline);
    }
    function offline(){if(isCurrent()){if(publicationStarted)lock('Connection lost after a publication attempt. The server outcome may be unknown. Do not resend; inspect the authoritative record after reconnecting.');else if(!ready)lock('Offline before administrator verification. Close and reopen after reconnecting.');else clear('Offline. Review discarded; reconnect and request a fresh review.');}}
    window.addEventListener('offline',offline);
    const first=document.createElement('option');first.value='';first.textContent='Choose an existing learner';select.append(first);
    const checkbox=(parent,label,value)=>{
      const row=document.createElement('label'),input=document.createElement('input');
      input.type='checkbox';input.value=value;row.append(input,document.createTextNode(' '+label));parent.append(row);return input;
    };
    // Authenticate before projecting the existing admin page's loaded catalog.
    // Backend verified-admin authority is additionally checked by the review RPC.
    for(const el of form.querySelectorAll('input,select,button[type=submit]'))el.disabled=true;
    async function initialise(){
      const g=generation;
      status.textContent='Verifying the current administrator…';
      try{
        const response=await sb.auth.getUser();
        if(!isCurrent()||generation!==g)return;
        if(!live(g)||response?.error||response?.data?.user?.id!==actorId){
          lock('Current administrator could not be verified. Close and reopen after signing in.');return;
        }
        for(const u of operators(catalog)){
          const option=document.createElement('option');option.value=u.email;option.textContent=u.email;select.append(option);
        }
        for(const l of activeLanguages(catalog))checkbox(langs,l.name_english||l.code,l.code);
        ready=true;
        for(const el of form.querySelectorAll('input,select,button[type=submit]'))el.disabled=false;
        status.textContent='Select the exact learner and proposed online scope.';
      }catch{
        if(isCurrent()&&generation===g)lock('Current administrator could not be verified. Close and reopen after signing in.');
      }
    }
    const checked=el=>[...el.querySelectorAll('input:checked')].map(x=>x.value);
    function updateTopics(){
      const keep=new Set(checked(topics));topics.replaceChildren();
      for(const lang of checked(langs))for(const t of topicOptions(catalog,lang)){
        const key=JSON.stringify([lang,t.topic_id]);
        checkbox(topics,lang+' — '+(t.title_native||t.topic_id),key).checked=keep.has(key);
      }
    }
    function readIntent(){
      return intent({uid:uid.value.trim(),email:select.value,reference:reference.value,
        languages:checked(langs),topics:checked(topics).map(v=>{const [language_code,topic_id]=JSON.parse(v);return {language_code,topic_id};})},catalog);
    }
    function renderProposal(plan){
      result.replaceChildren();const heading=document.createElement('h3');heading.textContent='Review prepared — NOT published';result.append(heading);
      for(const [label,value] of [
        ['Existing learner',plan.p_email],['Confirmed UID',plan.p_uid],['Selected languages',plan.p_languages.join(', ')],
        ['Translated topics',plan.p_topics.map(t=>t.language_code+' / '+t.topic_id).join(', ')],
        ['Proposed feature','chart'],['External review reference (entered, not verified)',plan.p_review_reference],
        ['Current revision',plan.p_expected_revision],['Revision floor',plan.revision_floor],['History digest',plan.p_review_digest]
      ]){
        const line=document.createElement('p');line.textContent=label+': '+value;result.append(line);
      }
      const warning=document.createElement('p');
      warning.textContent=canPublish?'This proposal is temporary. The server must recheck the digest and revision. Closing this dialog after dispatch cannot cancel the server request. Do not retry an uncertain publication.':'This proposal is temporary. Any source or learner-history change may stale the digest. Publication, feature integration and actual hosted authorization remain separate.';
      result.append(warning);
      if(canPublish){
        const confirmation=checkbox(result,'I confirm the exact learner, external ownership review, and complete Chart-only selection.','confirmed');
        const button=document.createElement('button');
        button.type='button';button.className='btn btn-accent';button.textContent='Publish reviewed initial permissions';
        button.disabled=true;
        const g=generation;
        confirmation.addEventListener('change',()=>{button.disabled=!confirmation.checked||!live(g)||publicationStarted;});
        button.addEventListener('click',async()=>{
          if(publicationStarted||!confirmation.checked||button.disabled||!live(g))return;
          // Recompare all editable intent with the displayed review, even if an
          // input was changed without its normal input event.
          let fresh;
          try{fresh=readIntent();}catch{clear('Inputs changed. Request a fresh history review.');return;}
          if(Object.keys(fresh).some(key=>JSON.stringify(fresh[key])!==JSON.stringify(plan[key]))){
            clear('Inputs changed. Request a fresh history review.');return;
          }
          publicationStarted=true;
          for(const el of form.querySelectorAll('input,select,button[type=submit]'))el.disabled=true;
          confirmation.disabled=true;button.disabled=true;
          heading.textContent='Publication attempt — checking evidence';
          status.textContent='Submitting reviewed initial permissions. Closing does not cancel a dispatched request.';
          let outcome;
          try{outcome=await publishInitial(plan,()=>live(g));}catch{outcome={kind:'unknown',auditMatches:false};}
          if(!live(g))return;
          if(outcome?.kind==='actor-unverified'){
            lock(outcome.dispatched?'Current administrator could not be verified after dispatch. Outcome may be unknown. Do not resend; inspect the authoritative record after verifying the administrator.':'Current administrator could not be verified before dispatch. No publication was sent. Close and reopen after signing in.');return;
          }
          if(outcome?.kind==='confirmed'){
            heading.textContent='Initial publication confirmed';
            status.textContent='Initial publication confirmed at revision '+outcome.revision+'. Matching historical grant audit verified. This is not a current-access or release guarantee.';
          }else{
            heading.textContent='Publication not confirmed';
            status.textContent=outcome?.kind==='not-sent'?'Publication was not sent. Close and request a fresh review.':
              outcome?.kind==='rejected'?'Server rejected this request. No publication confirmed. Close and obtain a fresh review if appropriate.':
              outcome?.auditMatches?'Matching historical grant audit found, but the exact publication acknowledgement is unconfirmed. Do not resend; inspect the authoritative identity and lifecycle record.':
              'Publication outcome unconfirmed. Do not resend; inspect the authoritative record. Close this dialog when finished.';
          }
        });
        result.append(button);
      }
      result.hidden=false;
    }
    async function read(e){
      e.preventDefault();
      if(!isCurrent()||!ready||submit.disabled||publicationStarted)return;
      clear('');
      if(navigator.onLine===false){status.textContent='Offline. No review requested.';return;}
      let proposal;try{proposal=readIntent();}catch(error){status.textContent=error.message;return;}
      const g=generation;submit.disabled=true;status.textContent='Checking current administrator and learner history…';
      try{
        const a=await sb.auth.getUser();
        if(!live(g))return;
        if(a?.error||a?.data?.user?.id!==actorId){lock('Current administrator could not be verified. Close and reopen after signing in.');return;}
        const reply=await sb.rpc('kg_chart_ol1b_review_learner',{p_uid:proposal.p_uid,p_email:proposal.p_email});
        if(!live(g))return;
        if(reply?.error)throw Error('review');
        const b=await sb.auth.getUser();
        if(!live(g))return;
        if(b?.error||b?.data?.user?.id!==actorId){lock('Current administrator could not be verified. Close and reopen after signing in.');return;}
        const plan=verifiedReview(reply?.data,proposal);
        renderProposal(plan);
        status.textContent='History review received. No publication or permission change was requested.';
      }catch(error){
        if(live(g))status.textContent='Review unavailable or refused. Verify the exact account and administrator, then request a fresh review. Nothing has been published.';
      }finally{
        if(live(g))submit.disabled=false;
        else if(isCurrent()&&generation===g)clear('Review interrupted. Request a fresh review when online.');
      }
    }
    form.addEventListener('input',e=>{
      if(!isCurrent()||!ready||publicationStarted)return;
      if(e.target===select){uid.value='';reference.value='';for(const el of langs.querySelectorAll('input'))el.checked=false;updateTopics();}
      else if(langs.contains(e.target))updateTopics();
      clear('Inputs changed. Request a fresh history review.');
    });
    form.addEventListener('submit',read);
    q('[data-ol2-close]').addEventListener('click',onClose);
    try{
      const sub=sb.auth.onAuthStateChange((event,session)=>{
        if(disposed)return;
        if(event==='INITIAL_SESSION'&&session?.user?.id===actorId)return;
        lock(publicationStarted?'Authentication changed after a publication attempt. The server outcome may be unknown. Do not resend; inspect the authoritative record after verifying the administrator.':'Authentication changed. Review discarded. Close and reopen after verifying the administrator.');
      });
      subscription=sub?.data?.subscription;
      if(!subscription||typeof subscription.unsubscribe!=='function')lock('Authentication monitoring unavailable. Close and reopen.');
    }catch{lock('Authentication monitoring unavailable. Close and reopen.');}
    if(!locked)initialise();
    return {close};
  }
  root.KGOL2PublicationReview={intent,verifiedReview,mount};
})(typeof window!=='undefined'?window:globalThis);
