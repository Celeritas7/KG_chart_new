/* F2E2g: explicit administrative path changes and exact local recovery.
 * The host page owns the immutable source gate. This module never enables it,
 * publishes permissions, or falls back to a raw table mutation.
 */
(function(root){
  'use strict';
  const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const titles={manual_unlock:'Manual topic access',path_reset:'Reset a learner’s path',level_override:'Override learner level',admin_bypass:'Administrator path bypass'};
  const copy=value=>JSON.parse(JSON.stringify(value));
  const language=value=>value==='*'?'All languages':value;
  const stateText=s=>s?.enabled===true?'On':'Off';
  const styles='<style>[data-admin-path]{min-width:0;overflow-wrap:anywhere}[data-admin-path] dl{display:grid;grid-template-columns:minmax(0,max-content) minmax(0,1fr);gap:5px 12px;font-size:13px}[data-admin-path] dd{min-width:0;margin:0;overflow-wrap:anywhere}[data-admin-path] .form-group{min-width:0}[data-admin-path] .form-actions{flex-wrap:wrap}[data-admin-path] .btn{max-width:100%;white-space:normal}@media(max-width:600px){[data-admin-path] .form-row{flex-direction:column;gap:0}}</style>';

  function create({sb,actorId,storage,getCatalog=()=>({}),onClose}={}){
    const core=root.KGAdminPathControls;
    if(!core||!sb?.auth?.getUser||!sb?.auth?.onAuthStateChange)throw Error('Verified administrator controls are unavailable.');
    const safeStorage=storage||{get length(){return root.localStorage.length;},key:i=>root.localStorage.key(i),
      getItem:key=>root.localStorage.getItem(key),setItem:(key,value)=>root.localStorage.setItem(key,value),removeItem:key=>root.localStorage.removeItem(key)};
    const store=core.createStore({storage:safeStorage});
    const memory=new Map(),outcomes=new Map();
    let authGeneration=0,viewGeneration=0,refreshGeneration=0,container=null,state=null,verified=false,previousFocus=null,initialAuth=false;
    const token=()=>({auth:authGeneration,view:viewGeneration,container});
    const current=t=>!!t&&verified&&t.auth===authGeneration&&t.view===viewGeneration&&t.container===container&&!!container?.isConnected;
    const sameView=t=>!!t&&t.auth===authGeneration&&t.view===viewGeneration&&t.container===container&&!!container?.isConnected;
    const options=t=>({client:sb,store,actorId,isCurrent:()=>current(t),offlineClient:!!root.KGOffline});
    const close=()=>{
      ++viewGeneration;verified=false;
      if(container){container.removeEventListener('click',onClick);container.removeEventListener('change',onChange);container.removeEventListener('keydown',onKey);}
      container=null;state=null;outcomes.clear();
      if(previousFocus?.isConnected)previousFocus.focus();previousFocus=null;
    };
    const requestClose=()=>{if(onClose)onClose();else close();};
    function freshForm(input={}){
      return {email:input.email||'',languageCode:input.languageCode||(input.operation==='level_override'?'':'*'),
        topicId:input.topicId||'',enabled:'true',unlocked:String(input.unlocked||1)};
    }
    function records(){
      if(!verified)return [];
      let listed;
      try{listed=store.list(actorId);state.storageError='';}
      catch(error){state.storageError='Local recovery could not be read. Keep this page open and download any retained change.';return [...memory.values()].map(draft=>({draft}));}
      const corrupt=listed.filter(row=>!row.draft);
      const rows=new Map(listed.filter(row=>row.draft).map(row=>[row.draft.eventId,row]));
      state.listedIds=new Set(rows.keys());
      if(state.draft&&rows.has(state.draft.eventId))state.persisted=true;
      for(const [id,draft] of memory){if(rows.has(id))memory.delete(id);else rows.set(id,{draft});}
      return [...rows.values(),...corrupt];
    }
    async function refresh(){
      if(!verified||!container?.isConnected)return;
      const t=token(),serial=++refreshGeneration;let rows=records();
      // A second tab can finish an original whose first local readback failed.
      // Only an exact verified terminal marker can release a memory-only copy.
      if(!state.storageError){
        for(const [id,draft] of [...memory]){
          if(state.listedIds?.has(id))continue;
          try{
            const marker=await store.terminal(draft,()=>{if(!current(t)||serial!==refreshGeneration)throw Error('Scope changed.');});
            if(!current(t)||serial!==refreshGeneration)return;
            if(marker){memory.delete(id);if(state.draft?.eventId===id){state.draft=null;state.snapshot=null;}}
          }catch(error){if(!current(t)||serial!==refreshGeneration)return;}
        }
        rows=records();
      }
      if(!current(t)||serial!==refreshGeneration)return;
      if(state.draft&&state.persisted&&!state.busy&&!state.storageError&&!rows.some(row=>row.draft?.eventId===state.draft.eventId||!row.draft)){
        state.draft=null;state.snapshot=null;state.message='The local record is no longer available. Read current state before planning another change.';
      }
      state.rows=rows;paint();
    }
    function snapshotHtml(snapshot){
      if(!snapshot)return '';
      if(Object.hasOwn(snapshot,'enabled'))return `<p>Administrator bypass: <strong>${stateText(snapshot)}</strong> · Version ${esc(snapshot.version)}</p>`;
      return `<dl>
        <dt>Learner</dt><dd>${esc(snapshot.email)}</dd><dt>Language</dt><dd>${esc(language(snapshot.language_code))}</dd>
        <dt>Permission revision</dt><dd>${esc(snapshot.permission_revision)}</dd>
        <dt>Manual access</dt><dd>${esc((snapshot.manual_unlocks||[]).join(', ')||'None in this language scope')}</dd>
        <dt>Latest reset</dt><dd>${esc(snapshot.reset_at||'No reset')}</dd>
        ${snapshot.level?`<dt>Current level</dt><dd>${esc(snapshot.level.level)} · Highest unlocked ${esc(snapshot.level.unlocked)} · Version ${esc(snapshot.level.version)}</dd>`:''}
        ${!snapshot.language_allowed?'<dt>Current access</dt><dd>This language is not currently granted. Existing manual access can still be removed.</dd>':''}</dl>`;
    }
    function draftHtml(draft){
      return draft.changes.map((change,index)=>{
        const baseline=draft.baselines[index];
        const action=draft.operation==='manual_unlock'?`${change.enabled?'Add':'Remove'} manual access to ${change.topic_id}`:
          draft.operation==='path_reset'?'Start a new path reset cutoff; preserve history and manual access':
          draft.operation==='level_override'?`Set highest unlocked level to ${change.unlocked}`:
          `${change.enabled?'Enable':'Disable'} the administrator-only path bypass`;
        return `<div style="padding:10px 0"><strong>${esc(action)}</strong>${snapshotHtml(baseline)}</div>`;
      }).join('');
    }
    function resultHtml(outcome){
      if(!outcome?.current)return '';
      return `<div data-admin-current style="margin-top:10px">${outcome.current.map(item=>
        `<div style="margin-top:8px">${snapshotHtml(item.snapshot)}${item.matchesReceipt===false?'<p>The current state differs from this earlier event.</p>':''}</div>`).join('')}</div>`;
    }
    function outcomeMessage(outcome){
      if(outcome.status==='confirmed')return outcome.current?.some(item=>item.matchesReceipt===false)
        ?'The original change was saved earlier. Current state has changed since that event.'
        :'The original change is confirmed and current state was verified.';
      if(outcome.status==='acknowledged')return 'The original change was acknowledged. Current state could not be verified. Refresh this acknowledged change to read current state.';
      if(outcome.status==='current')return outcome.receipt?'Current state was read for the recorded event.':'Current state was read. This does not confirm that the original change was applied.';
      if(outcome.status==='discarded')return 'The local record was discarded. This does not undo any change already sent.';
      return outcome.message||'The outcome is not confirmed. Keep the original record for an explicit retry.';
    }
    function paint(focusField){
      if(!container?.isConnected||!state)return;
      const active=container.contains(document.activeElement)?document.activeElement:null;
      const previous=active?{field:active.dataset.adminField,action:active.dataset.adminAction,event:active.dataset.event}:null;
      const restoreFocus=()=>{
        let next;
        if(focusField||previous?.field)next=[...container.querySelectorAll('[data-admin-field]')].find(node=>node.dataset.adminField===(focusField||previous.field)&&!node.disabled);
        if(!next&&previous?.action)next=[...container.querySelectorAll('[data-admin-action]')].find(node=>node.dataset.adminAction===previous.action&&node.dataset.event===previous.event&&!node.disabled);
        if(!next&&active)next=container.querySelector('#kg-admin-path-title');
        next?.focus();
      };
      const heading=styles+`<h3 id="kg-admin-path-title" tabindex="-1">${esc(titles[state.operation])}</h3>`;
      const dismiss='<button type="button" class="btn" data-admin-action="close">Close</button>';
      if(!verified){
        container.innerHTML=heading+`<p role="status" aria-live="polite">${esc(state.message||'Verifying administrator…')}</p>
          <div class="form-actions"><button type="button" class="btn btn-accent" data-admin-action="verify" ${state.busy?'disabled':''}>Verify administrator</button>${dismiss}</div>`;restoreFocus();return;
      }
      const catalog=getCatalog()||{},form=state.form,busy=state.busy?'disabled':'',frozen=state.draft?'disabled':busy;
      const users=(catalog.users||[]).filter(user=>user.role==='operator');
      const langs=[...(catalog.languages||[])],languageCodes=new Set(langs.map(item=>item.code));
      // Catalog and historical rows are selector hints; only the RPC snapshot
      // determines the target, revision and whether the action is permitted.
      for(const row of catalog.unlocks||[]){
        if(String(row.email||'').toLowerCase()!==form.email||!row.language_code||row.language_code==='*'||languageCodes.has(row.language_code))continue;
        languageCodes.add(row.language_code);langs.push({code:row.language_code,name_english:row.language_code+' (historical scope)'});
      }
      const topics=[...new Set([...(catalog.topics||[]).map(topic=>topic.id),...(state.snapshot?.manual_unlocks||[])])];
      const fields=state.operation==='admin_bypass'?`<div class="form-group"><label for="ap-enabled">Administrator bypass</label><select id="ap-enabled" data-admin-field="enabled" ${frozen}>
          <option value="true" ${form.enabled==='true'?'selected':''}>On — administrators only</option><option value="false" ${form.enabled==='false'?'selected':''}>Off</option></select></div>`:
        `<div class="form-row"><div class="form-group"><label for="ap-email">Learner</label><select id="ap-email" data-admin-field="email" ${frozen}>
          <option value="">Choose a learner</option>${users.map(user=>`<option value="${esc(user.email.toLowerCase())}" ${form.email===user.email.toLowerCase()?'selected':''}>${esc(user.name||user.email)} · ${esc(user.email)}</option>`).join('')}</select></div>
        <div class="form-group"><label for="ap-language">Language</label><select id="ap-language" data-admin-field="languageCode" ${frozen}>
          <option value="">Choose a language</option>${state.operation!=='level_override'?`<option value="*" ${form.languageCode==='*'?'selected':''}>All languages</option>`:''}
          ${langs.map(item=>`<option value="${esc(item.code)}" ${form.languageCode===item.code?'selected':''}>${esc(item.name_english||item.code)}${item.is_active===false?' (inactive)':''}</option>`).join('')}</select></div></div>`+
        (state.operation==='manual_unlock'?`<div class="form-row"><div class="form-group"><label for="ap-topic">Topic</label><select id="ap-topic" data-admin-field="topicId" ${frozen}>
          <option value="">Choose a topic</option>${topics.map(id=>`<option value="${esc(id)}" ${form.topicId===id?'selected':''}>${esc(id)}</option>`).join('')}</select></div>
          <div class="form-group"><label for="ap-enabled">Manual access</label><select id="ap-enabled" data-admin-field="enabled" ${frozen}><option value="true" ${form.enabled==='true'?'selected':''}>Add</option><option value="false" ${form.enabled==='false'?'selected':''}>Remove</option></select></div></div>`:
          state.operation==='level_override'?`<div class="form-group"><label for="ap-level">Highest unlocked level</label><select id="ap-level" data-admin-field="unlocked" ${frozen}>${[1,2,3,4].map(level=>`<option value="${level}" ${form.unlocked===String(level)?'selected':''}>${level}</option>`).join('')}</select></div>`:'<p>Resetting changes which later answers count toward the path. Quiz history, ratings, completed events and manual access are preserved.</p>');
      const review=state.draft?`<section data-admin-review style="margin:15px 0;padding:14px;border:1px solid var(--border);border-radius:12px">
        <h4>Review the original change</h4>${draftHtml(state.draft)}<p class="mono" style="font-size:11px">Event ${esc(state.draft.eventId)}</p>
        <p>This target and its recorded versions are fixed. Apply sends this exact change.</p>
        <div class="form-actions"><button type="button" class="btn btn-accent" data-admin-action="apply" ${busy}>Apply change</button>
          <button type="button" class="btn" data-admin-action="download">Download original change</button>
          <button type="button" class="btn" data-admin-action="another" ${busy}>Start another change</button></div></section>`:
        `<div class="form-actions" style="justify-content:flex-start"><button type="button" class="btn" data-admin-action="read" ${busy}>Read current state</button>
          <button type="button" class="btn btn-accent" data-admin-action="review" ${!state.snapshot||state.busy?'disabled':''}>Review change</button></div>
          ${state.snapshot?`<section data-admin-baseline style="margin:12px 0;padding:12px;border:1px solid var(--border);border-radius:10px"><h4>Verified current state</h4>${snapshotHtml(state.snapshot)}</section>`:''}`;
      const recovery=(state.rows||[]).map(row=>{
        if(!row.draft)return '<article data-admin-corrupt role="alert" style="padding:14px;margin-top:12px;border:1px solid var(--border)">A local record needs review. Download the administrator’s recovery records before repairing it. It has not been retried or removed.</article>';
        const draft=row.draft,outcome=outcomes.get(draft.eventId),terminal=!!row.terminal;
        return `<article data-admin-event="${esc(draft.eventId)}" style="padding:14px;margin-top:12px;border:1px solid var(--border);border-radius:10px">
          <h4>${esc(titles[draft.operation])}</h4>${draftHtml(draft)}<p class="mono" style="font-size:11px">Event ${esc(draft.eventId)}</p>
          <p role="status">${esc(outcome?outcomeMessage(outcome):terminal?'The local record is terminal; cleanup can be retried.':row.receipt?'A server receipt is retained. Read current state to verify what is effective now.':'The original change is retained; its outcome is not confirmed.')}</p>${resultHtml(outcome)}
          <div class="form-actions" style="justify-content:flex-start;flex-wrap:wrap">
            <button type="button" class="btn btn-accent" data-admin-action="retry" data-event="${esc(draft.eventId)}" ${busy||terminal?'disabled':''}>${row.receipt?'Refresh acknowledged change':'Retry original change'}</button>
            <button type="button" class="btn" data-admin-action="current" data-event="${esc(draft.eventId)}" ${busy||terminal?'disabled':''}>Read current state</button>
            <button type="button" class="btn" data-admin-action="download" data-event="${esc(draft.eventId)}">Download original change</button>
            <button type="button" class="btn" data-admin-action="discard" data-event="${esc(draft.eventId)}" ${busy}>${terminal?'Finish device cleanup':'Discard local record'}</button>
          </div></article>`;
      }).join('');
      container.innerHTML=heading+'<p>Choose one explicit target, verify its current state, then review the change before applying it.</p>'+fields+review+
        `<p role="status" aria-live="polite" data-admin-message>${esc(state.message)}</p>${state.storageError?`<p role="alert">${esc(state.storageError)}</p>`:''}`+
        `<section aria-label="Administrative change recovery" data-admin-recovery><h4 style="margin-top:20px">Original changes on this device</h4>
          <p>Recovery uses the original event and target. Discarding a local record does not undo a server change.</p>${recovery||'<p>No retained changes for this administrator.</p>'}
          <button type="button" class="btn" data-admin-action="download-all">Download all recovery records</button></section>`+
        `<div class="form-actions">${dismiss}</div>`;
      restoreFocus();
    }
    async function verify(){
      if(!container?.isConnected||!state)return;
      const t=token();state.busy=true;state.message='Verifying administrator…';paint();
      try{
        const response=await sb.auth.getUser();
        if(!sameView(t))return;
        if(response.error||response.data?.user?.id!==actorId)throw Error('Sign in as the original administrator to use these controls.');
        // Server authorization is required before painting even local recovery.
        // Use the captured view guard without exposing a temporarily verified UI.
        await core.readBypass({...options(t),isCurrent:()=>sameView(t)});
        if(!sameView(t))return;
        verified=true;state.busy=false;state.message='';state.rows=records();paint();container.querySelector('[data-admin-field]')?.focus();
      }catch(error){if(!sameView(t))return;verified=false;state.busy=false;state.message=error.message||'Administrator verification is unavailable.';paint();}
    }
    function validateForm(requireTopic=true){
      if(state.operation==='admin_bypass')return;
      const catalog=getCatalog()||{},form=state.form;
      if(!(catalog.users||[]).some(user=>user.role==='operator'&&user.email.toLowerCase()===form.email))throw Error('Choose one learner from the current list.');
      if(!form.languageCode||form.languageCode==='*'&&state.operation==='level_override'||container.querySelector('[data-admin-field="languageCode"]')?.value!==form.languageCode)throw Error('Choose a language for this change.');
      if(requireTopic&&state.operation==='manual_unlock'&&(!form.topicId||container.querySelector('[data-admin-field="topicId"]')?.value!==form.topicId))throw Error('Choose a topic for manual access.');
    }
    async function readBaseline(){
      const t=token();if(!current(t)||state.busy||state.draft)return;
      try{validateForm(false);}catch(error){state.message=error.message;paint();return;}
      state.busy=true;state.message='Reading verified current state…';state.snapshot=null;paint();
      try{
        const snapshot=state.operation==='admin_bypass'?await core.readBypass(options(t)):
          await core.readTarget(options(t),{email:state.form.email,languageCode:state.form.languageCode});
        if(!current(t))return;state.snapshot=snapshot;state.message='Current state verified. Review the requested change before applying it.';
      }catch(error){if(!current(t))return;state.message=error.message||'Current state could not be verified.';}
      if(current(t)){state.busy=false;paint();}
    }
    function review(){
      if(!current(token())||state.busy||!state.snapshot||state.draft)return;
      try{
        validateForm();const form=state.form,item={snapshot:copy(state.snapshot)};
        if(state.operation==='manual_unlock'){item.topicId=form.topicId;item.enabled=form.enabled==='true';}
        if(state.operation==='level_override')item.unlocked=Number(form.unlocked);
        if(state.operation==='admin_bypass')item.enabled=form.enabled==='true';
        const draft=store.make(actorId,state.operation,[item]);core.validate(draft);
        state.draft=draft;state.persisted=false;
        try{store.put(draft);state.persisted=true;state.message='Review this fixed change. Nothing has been sent.';}
        catch(error){memory.set(draft.eventId,draft);state.message='This original change is kept only on this page because local storage failed. Nothing has been sent. Download it or explicitly retry.';}
        state.rows=records();paint();container.querySelector('[data-admin-action="apply"]')?.focus();
      }catch(error){state.message=error.message||'The requested change could not be prepared.';paint();}
    }
    async function act(action,draft){
      const t=token();if(!current(t)||state.busy||!draft)return;
      state.busy=true;state.message=action==='current'?'Reading current state…':action==='discard'?'Removing the local record…':'Checking the original change…';paint();
      try{
        let result;
        if(action==='discard'){
          const row=(state.rows||[]).find(item=>item.draft?.eventId===draft.eventId);
          if(row?.receipt)await store.archive(draft,()=>current(t));else await store.discard(draft,()=>current(t));
          result={status:'discarded'};
        }else result=action==='current'?await core.readCurrent(options(t),draft):await core.submit(options(t),draft);
        if(!current(t))return;
        outcomes.set(draft.eventId,result);state.message=outcomeMessage(result);
        if(result.status==='discarded'){memory.delete(draft.eventId);if(state.draft?.eventId===draft.eventId){state.draft=null;state.snapshot=null;}}
        else if(['confirmed','acknowledged'].includes(result.status)){
          memory.delete(draft.eventId);state.persisted=true;
          if(state.draft?.eventId===draft.eventId){state.draft=null;state.snapshot=null;}
        }
      }catch(error){if(!current(t))return;state.message=error.message||'The original change could not be confirmed. Its local record is retained.';}
      if(current(t)){state.busy=false;state.rows=records();paint();}
    }
    function download(draft){
      try{
        const url=URL.createObjectURL(new Blob([draft?store.export(draft):store.exportAll(actorId)],{type:'application/json'})),link=document.createElement('a');
        link.href=url;link.download=draft?'kg-admin-change-'+draft.eventId+'.json':'kg-admin-recovery.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),0);
      }catch(error){state.message='The original change could not be downloaded. Keep this page open.';paint();}
    }
    function onClick(event){
      const button=event.target.closest('[data-admin-action]');if(!button||!container?.contains(button)||button.disabled)return;
      const action=button.dataset.adminAction;
      if(action==='close'){requestClose();return;}if(action==='verify'){verify();return;}
      if(!current(token()))return;
      const draft=button.dataset.event?(state.rows||[]).find(row=>row.draft?.eventId===button.dataset.event)?.draft:state.draft;
      if(action==='download-all'){download(null);return;}
      if(action==='download'){if(draft)download(draft);return;}
      if(state.busy)return;
      if(action==='read')readBaseline();else if(action==='review')review();else if(action==='apply'||action==='retry')act('submit',draft);
      else if(action==='current'||action==='discard')act(action,draft);
      else if(action==='another'){state.draft=null;state.snapshot=null;state.message='';state.persisted=false;paint();}
    }
    function onChange(event){
      const field=event.target.dataset.adminField;if(!field||!current(token())||state.busy||state.draft)return;
      state.form[field]=event.target.value;
      if(field==='email'||field==='languageCode'){
        state.snapshot=null;
        const catalog=getCatalog()||{},form=state.form;
        if(!(catalog.topics||[]).some(topic=>topic.id===form.topicId))form.topicId='';
        if(field==='email'&&form.languageCode!=='*'&&!(catalog.languages||[]).some(item=>item.code===form.languageCode)&&
          !(catalog.unlocks||[]).some(row=>String(row.email||'').toLowerCase()===form.email&&row.language_code===form.languageCode))form.languageCode='';
      }
      state.message='';paint(field);
    }
    function onKey(event){
      if(event.key==='Escape'){event.preventDefault();requestClose();return;}
      if(event.key!=='Tab')return;
      const nodes=[...container.querySelectorAll('button:not(:disabled),select:not(:disabled),input:not(:disabled),a[href]')];
      if(!nodes.length)return;const first=nodes[0],last=nodes.at(-1);
      if(!nodes.includes(document.activeElement)){event.preventDefault();(event.shiftKey?last:first).focus();}
      else if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    }
    const subscription=sb.auth.onAuthStateChange((event)=>{
      ++authGeneration;verified=false;outcomes.clear();
      const first=!initialAuth;initialAuth=true;
      if(!container?.isConnected||!state)return;
      state.form=freshForm({operation:state.operation});state.snapshot=null;state.draft=null;state.rows=[];state.busy=false;state.storageError='';
      state.message='The session changed. Verify the original administrator before continuing.';paint();
      if(first&&event==='INITIAL_SESSION')setTimeout(()=>{if(container?.isConnected&&!verified)verify();},0);
    })?.data?.subscription;
    root.addEventListener('storage',refresh);
    function open(input,nextContainer){
      if(!titles[input?.operation])throw Error('Unknown administrative operation.');
      close();container=nextContainer;previousFocus=document.activeElement;state={operation:input.operation,form:freshForm(input),snapshot:null,draft:null,persisted:false,rows:[],busy:false,message:'',storageError:''};
      container.setAttribute('data-admin-path','');container.addEventListener('click',onClick);container.addEventListener('change',onChange);container.addEventListener('keydown',onKey);
      const modal=container.closest('.modal');if(modal){modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-labelledby','kg-admin-path-title');}
      paint();container.querySelector('#kg-admin-path-title')?.focus();verify();
    }
    return {open,close,invalidate:close,destroy(){close();subscription?.unsubscribe();root.removeEventListener('storage',refresh);}};
  }
  root.KGAdminPathUI={create};
})(window);
