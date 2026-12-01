/* OL-2 reviewed initial publication. Only mounted behind BOTH source gates.
 * Existing atomic RPC + immutable audit SELECT. No grant replacement, retry,
 * draft fallback, direct writes, storage, SQL installation or activation.
 */
(function(root){
  'use strict';
  const MAX=9007199254740990;
  const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
  const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const safe=v=>Number.isSafeInteger(v)&&v>=0;
  const token=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max;
  const keys=(v,names)=>record(v)&&Object.keys(v).length===names.length&&names.every(k=>Object.prototype.hasOwnProperty.call(v,k));
  const topic=t=>keys(t,['language_code','topic_id'])&&token(t.language_code,10)&&token(t.topic_id,50);
  const topicKey=t=>JSON.stringify([t.language_code,t.topic_id]);
  const unique=xs=>new Set(xs).size===xs.length;
  const sameSet=(a,b)=>Array.isArray(a)&&a.length===b.length&&unique(a)&&a.every(v=>b.includes(v));
  function payload(plan){
    if(!record(plan)||!uuid(plan.p_uid)||typeof plan.p_email!=='string'||
       plan.p_email.length>254||plan.p_email!==plan.p_email.trim().toLowerCase()||!/^[^\s@]+@[^\s@]+$/.test(plan.p_email)||
       !token(plan.p_review_reference,500)||plan.p_review_reference!==plan.p_review_reference.trim()||
       typeof plan.p_review_digest!=='string'||!/^[0-9a-f]{64}$/.test(plan.p_review_digest)||
       !safe(plan.p_expected_revision)||!safe(plan.revision_floor)||plan.revision_floor<plan.p_expected_revision||plan.revision_floor>=MAX||
       !Array.isArray(plan.p_languages)||!plan.p_languages.length||plan.p_languages.length>100||
       !plan.p_languages.every(v=>token(v,10))||!unique(plan.p_languages)||
       !Array.isArray(plan.p_topics)||!plan.p_topics.length||plan.p_topics.length>2000||
       !plan.p_topics.every(t=>topic(t)&&plan.p_languages.includes(t.language_code))||
       !unique(plan.p_topics.map(topicKey))||!plan.p_languages.every(l=>plan.p_topics.some(t=>t.language_code===l))||
       !sameSet(plan.p_features,['chart']))
      throw Error('Invalid reviewed initial permission proposal');
    return {p_uid:plan.p_uid,p_email:plan.p_email,p_review_digest:plan.p_review_digest,
      p_review_reference:plan.p_review_reference,p_expected_revision:plan.p_expected_revision,
      p_languages:[...plan.p_languages],p_topics:plan.p_topics.map(t=>({language_code:t.language_code,topic_id:t.topic_id})),p_features:['chart']};
  }
  function ackMatches(data,args,revision){
    return keys(data,['uid','mode','state','revision'])&&data.uid===args.p_uid&&
      data.mode==='restricted'&&data.state==='active'&&data.revision===revision;
  }
  function auditMatches(rows,args,revision,actorId){
    if(!Array.isArray(rows)||rows.length!==1)return false;
    const row=rows[0],s=row?.snapshot;
    return keys(row,['email','revision','changed_by','snapshot'])&&row.email===args.p_email&&
      row.revision===revision&&row.changed_by===actorId&&
      keys(s,['mode','publication','languages','topics','features'])&&s.mode==='restricted'&&s.publication==='reviewed_adoption'&&
      sameSet(s.languages,args.p_languages)&&sameSet(s.features,args.p_features)&&
      Array.isArray(s.topics)&&s.topics.every(topic)&&sameSet(s.topics.map(topicKey),args.p_topics.map(topicKey));
  }
  async function publish({sb,actorId,plan,current}){
    let args,revision;
    try{args=payload(plan);revision=plan.revision_floor+1;}catch{return {kind:'not-sent'};}
    const live=()=>current()&&globalThis.navigator?.onLine!==false;
    const verify=async()=>{
      if(!live())return false;
      try{
        const a=await sb.auth.getUser();
        return live()&&!a?.error&&a?.data?.user?.id===actorId&&uuid(actorId);
      }catch{return false;}
    };
    if(!await verify()||!live())return {kind:'not-sent'};
    let reply,ack=false,rejected=false;
    try{
      // The existing backend revalidates digest, exact unbound UID/email,
      // current administrator, revision and complete selection atomically.
      reply=await sb.rpc('kg_chart_ol1b_publish_learner',args);
      ack=!reply?.error&&ackMatches(reply?.data,args,revision);
      rejected=reply?.data===null&&['40001','42501','22023','22003','23514'].includes(reply?.error?.code);
    }catch{/* Unknown transport outcome; never retry. */}
    if(!live()||!await verify()||!live())return {kind:'unknown',auditMatches:false};
    let matched=false;
    try{
      const audit=await sb.from('kg_chart_access_draft_audit')
        .select('email,revision,changed_by,snapshot').eq('email',args.p_email).eq('revision',revision).limit(2);
      if(!live()||!await verify()||!live())return {kind:'unknown',auditMatches:false};
      matched=!audit?.error&&auditMatches(audit?.data,args,revision,actorId);
    }catch{/* No authoritative evidence, even if the RPC replied. */}
    if(!live())return {kind:'unknown',auditMatches:false};
    if(ack&&matched)return {kind:'confirmed',revision};
    if(rejected&&!matched)return {kind:'rejected'};
    // Audit alone does not expose the reviewed Auth UID or ownership reference.
    // Do not turn a lost/malformed acknowledgement into a fabricated success.
    return {kind:'unknown',auditMatches:matched};
  }
  root.KGOL2InitialPublication={payload,ackMatches,auditMatches,publish};
})(typeof window!=='undefined'?window:globalThis);
