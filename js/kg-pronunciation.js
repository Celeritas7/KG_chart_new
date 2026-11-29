/* F2E2f: exact restricted pronunciation requests and device recovery.
 * This store is separate from installed lessons and the offline outbox.
 * Only the Edge service can assess and confirm a saved score. The browser
 * retains the original WAV until a verified terminal receipt or an explicit
 * local discard has been checkpointed. Neither reload nor listing sends it.
 */
(function(root) {
  'use strict';
  const PREFIX = 'kg-chart-pronunciation-recovery-v1:';
  const COMPLETE = 'kg-chart-pronunciation-complete-v1:';
  const DISCARD = 'kg-chart-pronunciation-discard-v1:';
  const MAX_WAV = 1000000, MIN_WAV = 44 + 16000;
  const LANGUAGES = new Set(['my','ja','zh','si','ko','ta','th','ms','mr','kn','te']);
  const FIELDS = ['contract','ownerId','languageCode','revision','requestId','text',
    'vocabularyId','sentenceId','source','audio','createdAt'];
  const TERMINAL = new Set(['saved','no_speech','assessment_failed','expired']);
  const IDENTIFIED = new Set(['pending','limit','no_speech','assessment_failed','expired']);
  const inFlight = new Map();
  const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const own = (x,k) => Object.prototype.hasOwnProperty.call(x,k);
  const exact = (x,keys) => obj(x) && Object.keys(x).length === keys.length && keys.every(k=>own(x,k));
  const uuid = x => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
  const lower = x => typeof x === 'string' ? x.toLowerCase() : x;
  const version = x => Number.isSafeInteger(x) && x > 0;
  const copy = x => JSON.parse(JSON.stringify(x));
  const err = (message,code,status='pending') => Object.assign(new Error(message),{code,status});
  const invalid = () => err('This recording recovery record is invalid. It has not been sent.', 'KG_PRON_INVALID', 'blocked');
  const storageError = () => err('Recording recovery could not be verified on this device. Keep this page open and retry the original recording.', 'KG_PRON_STORAGE', 'storage-error');
  const terminalChanged = () => err('This recording already has a terminal recovery marker.', 'KG_PRON_TERMINAL');
  const detail = e => ({code:e?.code || 'KG_PRON_UNCONFIRMED',message:e?.message || 'The recording was not confirmed.'});
  const target = x => obj(x) && uuid(x.ownerId) && LANGUAGES.has(x.languageCode) && version(x.revision);
  const canonical = d => Object.fromEntries(FIELDS.map(k=>[k,d[k]]));
  const same = (a,b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
  const suffix = d => d.ownerId+':'+d.languageCode+':'+d.requestId;
  const key = d => PREFIX+suffix(d), completeKey = d => COMPLETE+suffix(d), discardKey = d => DISCARD+suffix(d);

  function validAudio(audio) {
    if(typeof audio !== 'string' || audio.length % 4 || audio.length > Math.ceil(MAX_WAV/3)*4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(audio)) return false;
    const padding = audio.endsWith('==') ? 2 : audio.endsWith('=') ? 1 : 0;
    const length = audio.length/4*3-padding;
    if(length < MIN_WAV || length > MAX_WAV) return false;
    // Canonical base64 has zero unused bits, so exact retry has one spelling.
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const last = alphabet.indexOf(audio[audio.length-padding-1]);
    if(padding === 2 && last % 16 || padding === 1 && last % 4) return false;
    try {
      const header = root.atob(audio.slice(0,64));
      const u16 = i => header.charCodeAt(i) + header.charCodeAt(i+1)*256;
      const u32 = i => u16(i) + u16(i+2)*65536;
      return header.slice(0,4)==='RIFF' && header.slice(8,12)==='WAVE' && header.slice(12,16)==='fmt ' &&
        u16(20)===1 && u16(22)===1 && u32(24)===16000 && u16(34)===16;
    } catch(_) { return false; }
  }
  function validate(d) {
    if(!exact(d,FIELDS) || d.contract!==1 || !target(d) || !uuid(d.requestId) ||
      typeof d.text!=='string' || !d.text || d.text.length>300 || d.text!==d.text.normalize('NFC').trim() ||
      !((d.source==='word' && uuid(d.vocabularyId) && d.sentenceId===null) ||
        (d.source==='speak_lines' && uuid(d.sentenceId) && d.vocabularyId===null)) ||
      !validAudio(d.audio) || typeof d.createdAt!=='string' || !Number.isFinite(Date.parse(d.createdAt))) throw invalid();
    return d;
  }
  const score = x => Number.isInteger(x) && x>=0 && x<=100;
  function receipt(value,d) {
    if(!obj(value) || value.request_id!==d.requestId || value.expected_revision!==d.revision) throw err(
      'The checker did not confirm this original recording and permission revision.', 'KG_PRON_RECEIPT');
    if(value.ok===true) {
      if(!exact(value,['ok','saved','request_id','expected_revision','score','accuracy','fluency','completeness','words','used','limit']) ||
        value.saved!==true || !score(value.score) ||
        !['accuracy','fluency','completeness'].every(k=>value[k]===null || score(value[k])) ||
        !Array.isArray(value.words) || value.words.length>1000 || !value.words.every(w=>
          exact(w,['w','accuracy','error']) && typeof w.w==='string' && w.w.length<=300 &&
          typeof w.error==='string' && w.error.length<=64 &&
          (w.accuracy===null || score(w.accuracy))) || !Number.isSafeInteger(value.used) || value.used<0 ||
        !version(value.limit)) throw err('The checker returned an invalid saved-score receipt.', 'KG_PRON_RECEIPT');
      return {status:'saved',value:copy(value)};
    }
    if(!exact(value,['ok','reason','request_id','expected_revision']) || value.ok!==false || !IDENTIFIED.has(value.reason))
      throw err('The checker returned an invalid recording acknowledgement.', 'KG_PRON_RECEIPT');
    return {status:value.reason,value:copy(value)};
  }
  async function digest(value,guard) {
    guard();
    let result;
    try {
      if(!root.crypto?.subtle) throw storageError();
      result = await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
    } catch(_) { guard(); throw storageError(); }
    guard();
    return Array.from(new Uint8Array(result),b=>b.toString(16).padStart(2,'0')).join('');
  }
  const hashDraft = (d,guard) => digest(JSON.stringify(canonical(d)),guard);

  function createStore({storage,makeId=()=>root.crypto.randomUUID(),now=()=>new Date().toISOString()}={}) {
    const disk = storage || root.localStorage;
    const protect = action => {
      try { return action(); }
      catch(e) {
        if(['KG_PRON_TERMINAL','KG_PRON_SCOPE','KG_PRON_OFFLINE'].includes(e?.code)) throw e;
        throw storageError();
      }
    };
    const load = k => {
      const raw = disk.getItem(k);
      if(raw===null) return null;
      const d = validate(JSON.parse(raw));
      if(key(d)!==k) throw storageError();
      return canonical(d);
    };
    const sameStored = d => protect(()=>{
      validate(d);const old=load(key(d));
      if(!old || !same(old,d)) throw storageError();
      return copy(old);
    });
    const markerBase = (d,hash,status) => ({contract:1,ownerId:d.ownerId,languageCode:d.languageCode,
      revision:d.revision,requestId:d.requestId,payloadHash:hash,status});
    const readMarker = (d,hash,discard) => {
      const raw=disk.getItem(discard ? discardKey(d) : completeKey(d));
      if(raw===null) return null;
      const m=JSON.parse(raw),fields=['contract','ownerId','languageCode','revision','requestId','payloadHash','status'];
      if(!discard) fields.push('receiptHash');
      if(!exact(m,fields) || !/^[0-9a-f]{64}$/.test(hash) ||
        Object.entries(markerBase(d,hash,m.status)).some(([k,v])=>m[k]!==v) ||
        (discard ? m.status!=='discarded' : !TERMINAL.has(m.status) || !/^[0-9a-f]{64}$/.test(m.receiptHash))) throw storageError();
      return copy(m);
    };
    // Separate immutable discard markers win over completion even when two
    // tabs settle in the opposite order. A late reply cannot undo a discard.
    const terminal = (d,hash) => protect(()=>readMarker(d,hash,true) || readMarker(d,hash,false));
    const hasTerminal = d => disk.getItem(discardKey(d))!==null || disk.getItem(completeKey(d))!==null;
    const requirePending = d => protect(()=>{
      validate(d);
      if(hasTerminal(d)) throw terminalChanged();
      return sameStored(d);
    });
    const completed = async (d,guard=()=>{}) => {
      validate(d);guard();const hash=await hashDraft(d,guard);guard();
      return terminal(d,hash);
    };
    const finish = async (d,guard=()=>{}) => {
      const m=await completed(d,guard);guard();
      if(!m) throw storageError();
      return protect(()=>{
        const old=load(key(d));
        if(old) {
          if(!same(old,d)) throw storageError();
          disk.removeItem(key(d));
          if(disk.getItem(key(d))!==null) throw storageError();
        }
        guard();
        const current=terminal(d,m.payloadHash);
        if(!current) throw storageError();
        return current;
      });
    };
    return {
      make(scope,fields) {
        if(!obj(scope) || !obj(fields) || Object.keys(fields).some(k=>
          !['text','vocabularyId','sentenceId','source','audio'].includes(k))) throw invalid();
        const revision=scope.revision ?? scope.policy?.revision;
        if(scope.policy && (scope.policy.state!=='restricted' || scope.policy.revision!==revision)) throw invalid();
        const d={contract:1,ownerId:lower(scope.ownerId),languageCode:scope.languageCode,revision,
          requestId:lower(makeId()),text:typeof fields.text==='string' ? fields.text.normalize('NFC').trim() : fields.text,
          vocabularyId:fields.vocabularyId==null ? null : lower(fields.vocabularyId),
          sentenceId:fields.sentenceId==null ? null : lower(fields.sentenceId),
          source:fields.source,audio:fields.audio,createdAt:now()};
        return Object.freeze(copy(validate(d)));
      },
      put(d) {
        validate(d);return protect(()=>{
          const old=load(key(d));
          if(old && !same(old,d)) throw storageError();
          // Presence is enough to stop resurrection; async completed() binds
          // the exact original before a caller may claim any terminal result.
          if(hasTerminal(d)) return copy(canonical(d));
          if(!old) disk.setItem(key(d),JSON.stringify(canonical(d)));
          sameStored(d);
          // A concurrent terminal marker stops all later dispatch. Listing
          // still exposes any raw copy whose deliberate cleanup is pending.
          return copy(canonical(d));
        });
      },
      sameStored,requirePending,completed,terminal,finish,
      list(ownerId,languageCode) {
        if(!uuid(ownerId) || !LANGUAGES.has(languageCode)) return [];
        return protect(()=>{
          const out=[],prefix=PREFIX+ownerId+':'+languageCode+':';
          for(let i=0;i<disk.length;i++) {
            const k=disk.key(i);
            if(typeof k==='string' && k.startsWith(prefix)) {
              const d=load(k);
              if(!d || d.ownerId!==ownerId || d.languageCode!==languageCode) throw storageError();
              out.push(copy(d));
            }
          }
          return out.sort((a,b)=>a.createdAt.localeCompare(b.createdAt) || a.requestId.localeCompare(b.requestId));
        });
      },
      async checkpoint(d,value,guard=()=>{}) {
        validate(d);const ack=receipt(value,d);
        if(!TERMINAL.has(ack.status)) throw storageError();
        guard();requirePending(d);
        const hash=await hashDraft(d,guard);guard();requirePending(d);
        const receiptHash=await digest(JSON.stringify(ack.value),guard);guard();requirePending(d);
        return protect(()=>{
          const m={...markerBase(d,hash,ack.status),receiptHash};
          // Never overwrite a different terminal result; concurrent exact
          // replies recover through the already checkpointed marker instead.
          if(hasTerminal(d)) throw terminalChanged();
          sameStored(d);
          disk.setItem(completeKey(d),JSON.stringify(m));
          const current=terminal(d,hash);
          if(!current || current.status!=='discarded' &&
            (current.status!==m.status || current.receiptHash!==m.receiptHash)) throw storageError();
          guard();return current;
        });
      },
      async discard(d,guard=()=>{}) {
        validate(d);guard();const hash=await hashDraft(d,guard);guard();
        protect(()=>{
          const old=load(key(d));if(old && !same(old,d)) throw storageError();
          const prior=terminal(d,hash);
          if(prior?.status!=='discarded') {
            disk.setItem(discardKey(d),JSON.stringify(markerBase(d,hash,'discarded')));
          }
          if(terminal(d,hash)?.status!=='discarded') throw storageError();
        });
        guard();return finish(d,guard);
      },
    };
  }
  function checkScope(o,d) {
    let live;
    try { live=o.getScope?.(); } catch(_) { live=null; }
    if(live?.ownerId!==d.ownerId || live.languageCode!==d.languageCode ||
      live.policy?.state!=='restricted' || live.policy.revision!==d.revision)
      throw err('The account, language or permission scope changed. The original recording is retained.', 'KG_PRON_SCOPE', 'blocked');
    if(o.offlineClient) throw err('This recording requires verified online assessment. It is retained without entering the device queue.', 'KG_PRON_OFFLINE', 'blocked');
  }
  async function owner(o,d,guard) {
    guard();let auth,failed=false;
    try { auth=await o.client.auth.getSession(); } catch(_) { failed=true; }
    guard();
    if(failed || auth?.error) throw err('The recording owner could not be verified. The original recording is retained.', 'KG_PRON_AUTH', 'blocked');
    if(auth?.data?.session?.user?.id!==d.ownerId) throw err('The signed-in account does not match this recording.', 'KG_PRON_OWNER', 'blocked');
  }
  const wire = d => ({request_id:d.requestId,expected_revision:d.revision,lang:d.languageCode,text:d.text,
    audio:d.audio,vocabulary_id:d.vocabularyId,sentence_id:d.sentenceId,source:d.source});
  const errorForReason = reason => {
    const descriptions={
      pending:'The original assessment is still pending. An explicit retry checks the same recording.',
      limit:'The daily assessment limit was reached. The original recording is retained.',
      auth:'Sign in with the original account before retrying this recording.',
      not_allowed:'This recording is not currently permitted. Its original scope is retained.',
      reconcile:'The original recording or permission revision needs review. It has not been changed.',
      bad_request:'The checker could not accept this original recording. It is retained for review.',
      config:'The pronunciation checker is temporarily unavailable. The original recording is retained.',
      unconfirmed:'The checker did not confirm the outcome. Retry only the original recording.',
    };
    const known=own(descriptions,reason) ? reason : 'unconfirmed';
    return Object.assign(err(descriptions[known],'KG_PRON_'+known.toUpperCase(),
      ['auth','not_allowed','reconcile','bad_request'].includes(known) ? 'blocked' : known==='limit' ? 'limit' : 'pending'),{reason:known});
  };
  async function perform(o,d) {
    const response=(status,extra={})=>({status,draft:copy(d),...extra});
    const scope=()=>checkScope(o,d);
    const pending=()=>{scope();o.store.requirePending(d);};
    const local=async()=>{
      scope();const m=await o.store.finish(d,scope);scope();
      return m;
    };
    const recovered=m=>{
      scope();
      const current=o.store.terminal(d,m.payloadHash);
      if(!current) throw storageError();
      return response(current.status,{recovered:true,...(current.status==='saved'||current.status==='discarded' ? {} : {reason:current.status})});
    };
    try {
      validate(d);scope();
      const prior=await o.store.completed(d,scope);scope();
      if(prior) return recovered(await local());
      o.store.put(d);pending();
      await owner(o,d,pending);pending();
      let reply,thrown;
      try { reply=await o.client.functions.invoke('kg-pronounce',{body:wire(d)}); } catch(e) { thrown=e; }
      pending();
      let body=reply?.data;
      if(reply?.error?.context && typeof reply.error.context.json==='function') {
        try { body=await reply.error.context.json(); } catch(_) { body=null; }
        pending();
      }
      await owner(o,d,pending);pending();
      if(reply?.saveDestination==='device' || body?.saveDestination==='device')
        throw err('A device queue cannot confirm a pronunciation assessment.', 'KG_PRON_DEVICE', 'blocked');
      if(thrown || reply?.error && !body) throw errorForReason('unconfirmed');
      if(body?.ok===false && !IDENTIFIED.has(body.reason)) throw errorForReason(body.reason);
      const ack=receipt(body,d);
      if(!TERMINAL.has(ack.status)) return response(ack.status,{reason:ack.status,error:detail(errorForReason(ack.status))});
      await o.store.checkpoint(d,ack.value,scope);scope();
      const m=await o.store.finish(d,scope);scope();
      const current=o.store.terminal(d,m.payloadHash);
      if(!current) throw storageError();
      if(current.status==='discarded') return response('discarded',{recovered:true});
      if(current.status!==ack.status) throw storageError();
      return response(ack.status,ack.status==='saved' ? {result:ack.value} : {reason:ack.status});
    } catch(error) {
      if(error?.code==='KG_PRON_TERMINAL') {
        try { return recovered(await local()); }
        catch(e) { error=e; }
      }
      return response(error?.status || 'pending',{error:detail(error),...(error?.reason ? {reason:error.reason} : {})});
    }
  }
  function save(o,d) {
    try { validate(d);checkScope(o,d); }
    catch(error) { return Promise.resolve({status:error?.status || 'blocked',...(obj(d) ? {draft:copy(d)} : {}),error:detail(error)}); }
    const k=key(d),previous=inFlight.get(k);
    if(previous) {
      // Only callers carrying the same captured scope predicate may share an
      // operation. A later generation gets a held response, never old success.
      if(previous.client===o.client && previous.store===o.store && previous.getScope===o.getScope && same(previous.draft,d))
        return previous.task;
      return Promise.resolve({status:'blocked',draft:copy(d),error:detail(err(
        'This original recording is already being checked. Wait for it before retrying.', 'KG_PRON_BUSY', 'blocked'))});
    }
    const original=copy(canonical(d));
    const task=perform(o,original).finally(()=>{if(inFlight.get(k)?.task===task) inFlight.delete(k);});
    inFlight.set(k,{client:o.client,store:o.store,getScope:o.getScope,draft:original,task});
    return task;
  }
  root.KGPronunciation={createStore,validate,save,storagePrefix:PREFIX,completePrefix:COMPLETE,
    discardPrefix:DISCARD,maxWavBytes:MAX_WAV};
})(typeof window!=='undefined' ? window : globalThis);
