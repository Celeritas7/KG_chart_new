/* F2E2g: verified administrative path controls and exact device recovery.
 * No grant, enrollment, automatic replay or legacy-table fallback lives here.
 * An event acknowledgement is historical. Current state is always a separate
 * verified read. Activation belongs to the false source gate in the admin page.
 */
(function(root) {
  'use strict';
  const PREFIX='kg-chart-admin-path-recovery-v1:';
  const RECEIPT='kg-chart-admin-path-receipt-v1:';
  const DISCARD='kg-chart-admin-path-discard-v1:';
  const ARCHIVE='kg-chart-admin-path-archive-v1:';
  const SNAPSHOT=['actor_id','owner_id','email','mode','permission_revision','language_code',
    'language_allowed','allowed_topics','manual_unlocks','applicable_unlocks','reset_at','level'];
  const FIELDS=['contract','actorId','eventId','operation','changes','baselines','createdAt'];
  const OPS=new Set(['manual_unlock','path_reset','level_override','admin_bypass']);
  const inFlight=new Map();
  const object=x=>x!==null && typeof x==='object' && !Array.isArray(x);
  const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
  const exact=(x,keys)=>object(x) && Object.keys(x).length===keys.length && keys.every(k=>own(x,k));
  const uuid=x=>typeof x==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
  const integer=(x,min=0)=>Number.isSafeInteger(x) && x>=min;
  const language=x=>typeof x==='string' && (x==='*' || /^[a-z]{2,3}$/.test(x));
  const email=x=>typeof x==='string' && x.length<=254 && x===x.trim().toLowerCase() && /^[^\s@]+@[^\s@]+$/.test(x);
  const topic=x=>typeof x==='string' && x.length>0 && x.length<=200 && x===x.trim() && !/[\u0000-\u001f\u007f]/.test(x);
  const topics=x=>Array.isArray(x) && x.length<=10000 && x.every(topic) && new Set(x).size===x.length;
  const clone=x=>JSON.parse(JSON.stringify(x));
  function canonical(x) {
    if(Array.isArray(x))return x.map(canonical);
    if(object(x))return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]));
    return x;
  }
  const text=x=>JSON.stringify(canonical(x));
  const same=(a,b)=>text(a)===text(b);
  function freeze(x) {
    if(x && typeof x==='object') { Object.values(x).forEach(freeze);Object.freeze(x); }
    return x;
  }
  const failure=(message,code='KG_ADMIN_UNCONFIRMED',status='pending')=>Object.assign(Error(message),{code,status});
  const invalid=()=>failure('This original administrative change is invalid. It has not been sent.','KG_ADMIN_INVALID','blocked');
  const storageFailure=()=>failure('Device recovery could not be verified. Keep this page open and download the original change.','KG_ADMIN_STORAGE','storage-error');
  const stale=()=>failure('The administrator or open control changed. The original change remains in its account recovery.','KG_ADMIN_SCOPE','stale');
  const terminalFailure=()=>failure('This change has already been removed from active device recovery.','KG_ADMIN_TERMINAL','discarded');
  const receiptFailure=()=>failure('The server did not return a valid acknowledgement for this exact original change.','KG_ADMIN_RECEIPT');

  // PostgreSQL timestamps retain microseconds, including timezone offsets.
  // Preserve their spelling in recovery; compare instants without rounding.
  function instant(value) {
    if(typeof value!=='string')return null;
    const m=/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|([+-])(\d{2})(?::?(\d{2}))?)$/.exec(value);
    if(!m)return null;
    const [y,mo,d,h,mi,s]=m.slice(1,7).map(Number),oh=Number(m[10]||0),om=Number(m[11]||0);
    if(y<1 || mo<1 || mo>12 || d<1 || h>23 || mi>59 || s>59 || oh>15 || om>59)return null;
    const dt=new Date(0);dt.setUTCFullYear(y,mo-1,d);dt.setUTCHours(h,mi,s,0);
    if(dt.getUTCFullYear()!==y || dt.getUTCMonth()!==mo-1 || dt.getUTCDate()!==d)return null;
    const offset=(oh*60+om)*60000*(m[9]==='-'?-1:1);
    return BigInt(dt.getTime()-offset)*1000n+BigInt((m[7]||'').padEnd(6,'0'));
  }
  const nullableTime=x=>x===null || instant(x)!==null;
  const equalTime=(a,b)=>a===null || b===null ? a===b : instant(a)!==null && instant(a)===instant(b);
  const level=x=>exact(x,['level','unlocked','version','admin_cutoff_at']) &&
    integer(x.level,1) && integer(x.unlocked,1) && x.level<=x.unlocked && x.unlocked<=4 &&
    integer(x.version) && nullableTime(x.admin_cutoff_at);
  const sameLevel=(a,b)=>level(a) && level(b) && a.level===b.level && a.unlocked===b.unlocked &&
    a.version===b.version && equalTime(a.admin_cutoff_at,b.admin_cutoff_at);
  function validateSnapshot(value,actorId,request) {
    if(!exact(value,SNAPSHOT) || !uuid(actorId) || value.actor_id!==actorId || !uuid(value.owner_id) ||
      !email(value.email) || value.mode!=='restricted' || !integer(value.permission_revision,1) ||
      !language(value.language_code) || typeof value.language_allowed!=='boolean' ||
      !topics(value.allowed_topics) || !topics(value.manual_unlocks) || !topics(value.applicable_unlocks) ||
      value.applicable_unlocks.some(t=>!value.allowed_topics.includes(t)) || !nullableTime(value.reset_at) ||
      !(value.level===null || level(value.level)) ||
      (value.language_code==='*' && (!value.language_allowed || value.level!==null)) ||
      (!value.language_allowed && (value.allowed_topics.length || value.applicable_unlocks.length || value.level!==null)) ||
      (request && (value.email!==request.email || value.language_code!==request.languageCode)))throw failure(
        'A verified current learner baseline is unavailable. No legacy write was attempted.','KG_ADMIN_BASELINE','blocked');
    return value;
  }
  function validateBypass(value) {
    if(!exact(value,['enabled','version']) || typeof value.enabled!=='boolean' || !integer(value.version))
      throw failure('A verified administrator bypass baseline is unavailable.','KG_ADMIN_BASELINE','blocked');
    return value;
  }
  function validate(d) {
    if(!exact(d,FIELDS) || d.contract!==1 || !uuid(d.actorId) || !uuid(d.eventId) || !OPS.has(d.operation) ||
      !Array.isArray(d.changes) || d.changes.length<1 || d.changes.length>50 ||
      !Array.isArray(d.baselines) || d.baselines.length!==d.changes.length || instant(d.createdAt)===null ||
      new TextEncoder().encode(JSON.stringify(d.changes,null,1)).length>65536 ||
      new TextEncoder().encode(text(d)).length>1000000)throw invalid();
    if(d.operation==='admin_bypass') {
      const c=d.changes[0],b=d.baselines[0];
      validateBypass(b);
      if(d.changes.length!==1 || !exact(c,['expected_version','enabled']) ||
        c.expected_version!==b.version || typeof c.enabled!=='boolean')throw invalid();
      return d;
    }
    if(new Set(d.changes.map(c=>c?.owner_id)).size!==d.changes.length)throw invalid();
    for(let i=0;i<d.changes.length;++i) {
      const c=d.changes[i],b=d.baselines[i];validateSnapshot(b,d.actorId);
      const keys=['owner_id','expected_revision','language_code'];
      if(d.operation==='manual_unlock')keys.push('topic_id','enabled');
      if(d.operation==='level_override')keys.push('unlocked','expected_level_version');
      if(!exact(c,keys) || c.owner_id!==b.owner_id || c.expected_revision!==b.permission_revision ||
        c.language_code!==b.language_code)throw invalid();
      if(d.operation==='manual_unlock' && (!topic(c.topic_id) || typeof c.enabled!=='boolean' ||
        (c.enabled && !b.allowed_topics.includes(c.topic_id))))throw invalid();
      if(d.operation==='path_reset' && !b.language_allowed)throw invalid();
      if(d.operation==='level_override' && (!b.language_allowed || !b.level || c.language_code==='*' ||
        !integer(c.unlocked,1) || c.unlocked>4 || c.expected_level_version!==b.level.version))throw invalid();
    }
    return d;
  }
  function validateReceipt(r,d) {
    validate(d);
    if(!exact(r,['event_id','operation','results','replayed']) || r.event_id!==d.eventId ||
      r.operation!==d.operation || typeof r.replayed!=='boolean' || !Array.isArray(r.results) ||
      r.results.length!==d.changes.length)throw receiptFailure();
    if(d.operation==='admin_bypass') {
      const v=r.results[0],c=d.changes[0],b=d.baselines[0];
      const changed=b.enabled!==c.enabled;
      if(!exact(v,['changed','before','after']) || v.changed!==changed || !same(v.before,b) ||
        !exact(v.after,['enabled','version']) || v.after.enabled!==c.enabled ||
        !integer(v.after.version) || v.after.version!==b.version+(changed?1:0))throw receiptFailure();
      return r;
    }
    const seen=new Set();
    for(const v of r.results) {
      if(!exact(v,['owner_id','language_code','topic_id','changed','previous_revision','permission_revision','before','after']) ||
        seen.has(v.owner_id))throw receiptFailure();
      seen.add(v.owner_id);
      const i=d.changes.findIndex(c=>c.owner_id===v.owner_id);
      if(i<0)throw receiptFailure();
      const c=d.changes[i],b=d.baselines[i];
      if(v.language_code!==c.language_code || v.topic_id!==(c.topic_id??null) || typeof v.changed!=='boolean' ||
        v.previous_revision!==c.expected_revision || !integer(v.permission_revision,1) ||
        v.permission_revision!==c.expected_revision+(v.changed?1:0))throw receiptFailure();
      if(d.operation==='manual_unlock') {
        const before=b.manual_unlocks.includes(c.topic_id);
        if(!exact(v.before,['enabled']) || !exact(v.after,['enabled']) || v.before.enabled!==before ||
          v.after.enabled!==c.enabled || v.changed!==(before!==c.enabled))throw receiptFailure();
      } else if(d.operation==='path_reset') {
        if(!exact(v.before,['reset_at']) || !exact(v.after,['reset_at']) ||
          !equalTime(v.before.reset_at,b.reset_at) || instant(v.after.reset_at)===null ||
          (b.reset_at!==null && instant(v.after.reset_at)<=instant(b.reset_at)) || !v.changed)throw receiptFailure();
      } else {
        const changed=c.unlocked!==b.level.unlocked,after=v.after;
        if(!level(v.before) || !level(after) || !sameLevel(v.before,b.level) || v.changed!==changed ||
          after.unlocked!==c.unlocked || after.level!==Math.min(b.level.level,c.unlocked) ||
          after.version!==b.level.version+(changed?1:0) ||
          (c.unlocked<b.level.unlocked ? after.admin_cutoff_at===null :
            !equalTime(after.admin_cutoff_at,b.level.admin_cutoff_at)))throw receiptFailure();
      }
    }
    return r;
  }
  const suffix=d=>d.actorId+':'+d.eventId;
  const key=d=>PREFIX+suffix(d),receiptKey=d=>RECEIPT+suffix(d);
  async function digest(value,guard) {
    guard();let result;
    try { result=await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)); }
    catch(_) { guard();throw storageFailure(); }
    guard();return Array.from(new Uint8Array(result),b=>b.toString(16).padStart(2,'0')).join('');
  }
  function createStore({storage,makeId=()=>root.crypto.randomUUID(),now=()=>new Date().toISOString()}={}) {
    const disk=storage || root.localStorage;
    const protect=action=>{
      try { return action(); }
      catch(e) { if(['KG_ADMIN_TERMINAL','KG_ADMIN_SCOPE'].includes(e?.code))throw e;throw storageFailure(); }
    };
    const hasTerminal=d=>disk.getItem(DISCARD+suffix(d))!==null || disk.getItem(ARCHIVE+suffix(d))!==null;
    const stored=d=>protect(()=>{
      validate(d);const raw=disk.getItem(key(d));
      if(raw===null || !same(validate(JSON.parse(raw)),d))throw storageFailure();
      return clone(d);
    });
    const readReceipt=d=>protect(()=>{
      const raw=disk.getItem(receiptKey(d));if(raw===null)return null;
      const v=JSON.parse(raw);
      if(!exact(v,['contract','actorId','eventId','draft','receipt']) || v.contract!==1 ||
        v.actorId!==d.actorId || v.eventId!==d.eventId || !same(v.draft,d))throw storageFailure();
      return clone(validateReceipt(v.receipt,d));
    });
    const marker=(d,state,hash,receiptHash)=>({contract:1,actorId:d.actorId,eventId:d.eventId,
      payloadHash:hash,state,receiptHash});
    const readMarker=(d,prefix,hash)=>protect(()=>{
      const raw=disk.getItem(prefix+suffix(d));if(raw===null)return null;
      const v=JSON.parse(raw),state=prefix===DISCARD?'discarded':'archived';
      if(!exact(v,['contract','actorId','eventId','payloadHash','state','receiptHash']) ||
        !same(v,marker(d,state,hash,v.receiptHash)) ||
        (state==='discarded' ? v.receiptHash!==null : !/^[0-9a-f]{64}$/.test(v.receiptHash)))throw storageFailure();
      return clone(v);
    });
    const terminal=async(d,guard=()=>{})=>{
      validate(d);guard();const hash=await digest(text(d),guard);
      return readMarker(d,DISCARD,hash) || readMarker(d,ARCHIVE,hash);
    };
    const requirePending=d=>protect(()=>{
      if(hasTerminal(d))throw terminalFailure();return stored(d);
    });
    async function finish(d,state,isCurrent=()=>true) {
      const guard=()=>{if(!isCurrent())throw stale();};
      validate(d);guard();const hash=await digest(text(d),guard);
      let m=readMarker(d,DISCARD,hash) || readMarker(d,ARCHIVE,hash);
      if(!m) {
        protect(()=>{
          const raw=disk.getItem(key(d));
          // A draft whose initial persistence failed can still be explicitly
          // discarded once storage is available. Never require sending it.
          // Any surviving original or receipt must bind this exact payload.
          if(raw!==null && !same(validate(JSON.parse(raw)),d))throw storageFailure();
          readReceipt(d);
        });
        let receiptHash=null;
        if(state==='archived') {
          const r=readReceipt(d);if(!r)throw storageFailure();
          receiptHash=await digest(text(r),guard);
        }
        guard();
        // A separate discard marker wins even if an acknowledgement or
        // archive finishes later in another tab. Never rewrite that marker.
        m=readMarker(d,DISCARD,hash) || readMarker(d,ARCHIVE,hash);
        if(!m) {
          const prefix=state==='discarded'?DISCARD:ARCHIVE;
          m=marker(d,state,hash,receiptHash);
          protect(()=>{
            disk.setItem(prefix+suffix(d),text(m));
            if(!same(readMarker(d,prefix,hash),m))throw storageFailure();
          });
        }
      }
      guard();protect(()=>{
        const raw=disk.getItem(key(d));
        if(raw!==null && !same(validate(JSON.parse(raw)),d))throw storageFailure();
        disk.removeItem(key(d));disk.removeItem(receiptKey(d));
        if(disk.getItem(key(d))!==null || disk.getItem(receiptKey(d))!==null)throw storageFailure();
      });
      guard();return m;
    }
    return Object.freeze({
      make(actorId,operation,items) {
        if(!uuid(actorId) || !OPS.has(operation) || !Array.isArray(items))throw invalid();
        const baselines=items.map(x=>clone(x.snapshot));
        const changes=items.map((x,i)=>{
          const b=baselines[i];
          if(operation==='admin_bypass')return {expected_version:b.version,enabled:x.enabled};
          const c={owner_id:b.owner_id,expected_revision:b.permission_revision,language_code:b.language_code};
          if(operation==='manual_unlock')Object.assign(c,{topic_id:x.topicId,enabled:x.enabled});
          if(operation==='level_override')Object.assign(c,{unlocked:x.unlocked,expected_level_version:b.level?.version});
          return c;
        });
        const d={contract:1,actorId,eventId:makeId(),operation,changes,baselines,createdAt:now()};
        return freeze(clone(validate(d)));
      },
      put(d) {
        validate(d);return protect(()=>{
          if(hasTerminal(d))throw terminalFailure();
          const old=disk.getItem(key(d));
          if(old===null)disk.setItem(key(d),text(d));
          stored(d);
          if(hasTerminal(d))throw terminalFailure();
          return freeze(clone(d));
        });
      },
      requirePending,
      receipt:readReceipt,
      acknowledge(d,r) {
        validateReceipt(r,d);return protect(()=>{
          requirePending(d);
          const old=readReceipt(d);
          // A replay has a different replayed bit, but must keep the exact
          // original event results. Retain the first verified acknowledgement.
          if(old) {
            if(!same({...old,replayed:false},{...r,replayed:false}))throw storageFailure();
            return old;
          }
          const v={contract:1,actorId:d.actorId,eventId:d.eventId,draft:clone(d),receipt:clone(r)};
          disk.setItem(receiptKey(d),text(v));
          const saved=readReceipt(d);
          if(!saved || !same(saved,r))throw storageFailure();
          requirePending(d);return saved;
        });
      },
      list(actorId) {
        if(!uuid(actorId))throw invalid();
        return protect(()=>{
          const rows=[],keys=new Set();
          for(let i=0;i<disk.length;++i) {
            const k=disk.key(i);
            if(k?.startsWith(PREFIX+actorId+':'))keys.add(k);
            // A late cross-tab acknowledgement can leave a receipt after a
            // discard removed the draft. Surface that exact cleanup too.
            if(k?.startsWith(RECEIPT+actorId+':'))keys.add(PREFIX+k.slice(RECEIPT.length));
          }
          for(const k of [...keys].sort()) {
            const raw=disk.getItem(k),saved=disk.getItem(RECEIPT+k.slice(PREFIX.length));
            if(raw===null && saved===null)continue;
            try {
              const d=validate(raw===null?JSON.parse(saved).draft:JSON.parse(raw));
              if(d.actorId!==actorId || key(d)!==k)throw invalid();
              let terminalValue=null;
              for(const p of [DISCARD,ARCHIVE]) {
                const m=disk.getItem(p+suffix(d));
                if(m!==null) { terminalValue=JSON.parse(m);break; }
              }
              // Listing never trusts a terminal as permission to delete;
              // discard/archive revalidate its digest before exact cleanup.
              rows.push({draft:freeze(clone(d)),receipt:readReceipt(d),terminal:terminalValue});
            } catch(_) { rows.push({draft:null,receipt:null,terminal:null,storageError:'This device record needs review.',key:k}); }
          }
          return rows;
        });
      },
      terminal,
      discard:(d,isCurrent)=>finish(d,'discarded',isCurrent),
      archive:(d,isCurrent)=>finish(d,'archived',isCurrent),
      export(d) {
        validate(d);let receipt=null,storageError=null;
        try { receipt=readReceipt(d); } catch(_) { storageError='Device receipt could not be read; the exact in-memory draft is included.'; }
        return JSON.stringify({draft:clone(d),receipt,...(storageError?{storageError}:{})},null,2);
      },
      exportAll(actorId) {
        if(!uuid(actorId))throw invalid();return protect(()=>{
          const records={};
          for(let i=0;i<disk.length;++i) {
            const k=disk.key(i);
            if([PREFIX,RECEIPT,DISCARD,ARCHIVE].some(p=>k?.startsWith(p+actorId+':')))records[k]=disk.getItem(k);
          }
          return JSON.stringify({contract:1,actorId,records},null,2);
        });
      },
    });
  }
  function guardFor(options,d) {
    return ()=>{
      if(!options || !uuid(options.actorId) || typeof options.isCurrent!=='function' ||
        options.isCurrent()!==true || (d && options.actorId!==d.actorId))throw stale();
      if(options.offlineClient===true || options.client?.__kgOffline===true || root.navigator?.onLine===false)
        throw failure('Administrative controls need a verified online connection. The original change is retained.','KG_ADMIN_OFFLINE','blocked');
    };
  }
  async function verify(options,guard) {
    guard();let response;
    try { response=await options.client.auth.getUser(); }
    catch(_) { guard();throw failure('The administrator identity could not be verified.','KG_ADMIN_AUTH','blocked'); }
    guard();
    if(response?.error || response?.data?.user?.id!==options.actorId)throw failure(
      'Sign in with the original administrator before continuing this change.','KG_ADMIN_AUTH','blocked');
  }
  async function rpc(options,guard,name,args,beforeSend) {
    await verify(options,guard);guard();
    if(beforeSend) {
      const known=beforeSend();
      if(known)return known;
    }
    let result;
    try { result=await options.client.rpc(name,args); }
    catch(_) { guard();throw failure('The server reply was not received. Retain and retry only the original event.'); }
    guard();await verify(options,guard);guard();
    if(!result || result.error || result.data==null) {
      const code=result?.error?.code;
      if(code==='40001')throw failure('The server baseline changed. Keep this event for exact recovery; review current state before creating a different change.','KG_ADMIN_CONFLICT','blocked');
      if(code==='42501')throw failure('The server denied this administrator or learner scope. No legacy write was attempted.','KG_ADMIN_DENIED','blocked');
      if(code==='23505')throw failure('This event identity conflicts with a different original request. The stored change was not replaced.','KG_ADMIN_IDENTITY','blocked');
      if(code==='22023')throw failure('The server requires review of this control or historical state. The original change is retained.','KG_ADMIN_RECONCILE','blocked');
      throw failure('The server did not confirm this request. The original change is retained.');
    }
    return result.data;
  }
  async function readTarget(options,{email:requestedEmail,languageCode}) {
    const guard=guardFor(options);guard();
    const selected=typeof requestedEmail==='string'?requestedEmail.trim().toLowerCase():requestedEmail;
    if(!email(selected) || !language(languageCode))throw invalid();
    const request={email:selected,languageCode};
    const value=await rpc(options,guard,'kg_chart_f2_admin_path_snapshot',{p_email:selected,p_lang:languageCode});
    guard();return freeze(clone(validateSnapshot(value,options.actorId,request)));
  }
  async function readBypass(options) {
    const guard=guardFor(options);guard();
    const value=await rpc(options,guard,'kg_chart_f2_admin_bypass_state',{});
    guard();return freeze(clone(validateBypass(value)));
  }
  async function readCurrent(options,d) {
    validate(d);const guard=guardFor(options,d);guard();
    if(await options.store.terminal(d,guard))throw terminalFailure();
    const receipt=options.store.receipt(d),current=[];
    if(d.operation==='admin_bypass') {
      const snapshot=await readBypass(options);guard();
      const after=receipt?.results[0].after;
      if(after && (snapshot.version<after.version || (snapshot.version===after.version && snapshot.enabled!==after.enabled)))
        throw failure('The current bypass readback does not establish the acknowledged version.','KG_ADMIN_READBACK');
      current.push({snapshot,matchesReceipt:after ? same(snapshot,after) : null});
    } else {
      for(let i=0;i<d.changes.length;++i) {
        const c=d.changes[i],b=d.baselines[i];
        const snapshot=await readTarget(options,{email:b.email,languageCode:c.language_code});guard();
        if(snapshot.owner_id!==c.owner_id)throw failure('The learner identity no longer matches this original event.','KG_ADMIN_READBACK','blocked');
        const result=receipt?.results.find(v=>v.owner_id===c.owner_id);
        let matchesReceipt=null;
        if(result) {
          if(snapshot.permission_revision<result.permission_revision)throw failure(
            'The current learner readback predates the acknowledgement.','KG_ADMIN_READBACK');
          let matches,versionAdvanced=false;
          if(d.operation==='manual_unlock')matches=snapshot.manual_unlocks.includes(c.topic_id)===result.after.enabled;
          else if(d.operation==='path_reset') {
            if(snapshot.reset_at===null || instant(snapshot.reset_at)<instant(result.after.reset_at))throw failure(
              'The current reset cutoff does not establish this acknowledged reset.','KG_ADMIN_READBACK');
            matches=equalTime(snapshot.reset_at,result.after.reset_at);
          } else {
            if(snapshot.level===null || snapshot.level.version<result.after.version)throw failure(
              'The current level readback does not establish the acknowledged version.','KG_ADMIN_READBACK');
            versionAdvanced=snapshot.level.version>result.after.version;
            matches=sameLevel(snapshot.level,result.after);
            if(!versionAdvanced && !matches)throw failure(
              'The current level conflicts with its acknowledged version.','KG_ADMIN_READBACK');
          }
          // A learner can select/advance difficulty under the same permission
          // revision. Its independent level version proves that newer state.
          if(snapshot.permission_revision===result.permission_revision && !versionAdvanced && !matches)throw failure(
            'The current control conflicts with its acknowledged revision.','KG_ADMIN_READBACK');
          matchesReceipt=snapshot.permission_revision===result.permission_revision && matches;
        }
        current.push({snapshot,matchesReceipt});
      }
    }
    guard();if(await options.store.terminal(d,guard))throw terminalFailure();
    return {status:'current',current,receipt};
  }
  function submit(options,d) {
    let guard;
    try { validate(d);guard=guardFor(options,d);guard(); }
    catch(e) { return Promise.resolve({status:e.status||'blocked',message:e.message,code:e.code}); }
    const id=suffix(d),existing=inFlight.get(id);
    if(existing) {
      if(!same(existing.draft,d))return Promise.resolve({status:'blocked',message:'This event is already in flight with a different original payload.',code:'KG_ADMIN_IDENTITY'});
      return Promise.resolve({status:'pending',message:'The original event is already being checked. No second request was sent.',code:'KG_ADMIN_BUSY'});
    }
    const job=(async()=>{
      let receipt=null;
      try {
        if(await options.store.terminal(d,guard))throw terminalFailure();
        guard();options.store.put(d);options.store.requirePending(d);
        receipt=options.store.receipt(d);
        if(!receipt) {
          // Never substitute a fresh target revision here: exact recovery is
          // accepted before target validation by the verified-admin server.
          const value=await rpc(options,guard,'kg_chart_f2_admin_path_control',{
            p_event_id:d.eventId,p_operation:d.operation,p_changes:clone(d.changes)},()=>{
              guard();options.store.requirePending(d);return options.store.receipt(d);
            });
          guard();options.store.requirePending(d);
          receipt=clone(validateReceipt(value,d));
          options.store.acknowledge(d,receipt);
        }
        const result=await readCurrent(options,d);guard();
        return {...result,status:'confirmed',receipt,message:result.current.every(x=>x.matchesReceipt===true)?
          'The original change is acknowledged and current state matches it.':
          'The original change is acknowledged. Current state has changed since that acknowledgement.'};
      } catch(e) {
        let status=e?.status||'pending';
        if(receipt && !['stale','discarded','storage-error'].includes(status))status='acknowledged';
        return {status,receipt,message:e?.message||'The original change was not confirmed.',code:e?.code||'KG_ADMIN_UNCONFIRMED'};
      }
    })();
    inFlight.set(id,{draft:clone(d),job});
    return job.finally(()=>{if(inFlight.get(id)?.job===job)inFlight.delete(id);});
  }
  root.KGAdminPathControls=Object.freeze({createStore,readTarget,readBypass,submit,readCurrent,
    validate,validateReceipt,validateSnapshot,validateBypass,instant,
    prefixes:Object.freeze({pending:PREFIX,receipt:RECEIPT,discard:DISCARD,archive:ARCHIVE})});
})(typeof window!=='undefined'?window:globalThis);
