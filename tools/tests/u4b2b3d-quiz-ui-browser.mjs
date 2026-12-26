// Render the actual learner quiz components against fictional persistent data.
// No hosted API, credentials, service worker, installed PWA or real account is used.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, readdir} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {transform} from 'esbuild';
import {chromium} from 'playwright';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';

// Optional read-only baseline source supports proving a regression against
// a reviewed Git version without modifying the shared working index.html.
const source = await readFile(process.env.KG_UI_SOURCE || 'index.html', 'utf8');
const script = source.match(/<script type="text\/babel">([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, 'Canonical JSX must be found');
const clientSource = 'const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);';
const mountSource = "ReactDOM.createRoot(document.getElementById('root')).render(<App />);";
assert.equal(script.split(clientSource).length, 2, 'Replace only the real client boundary');
assert.equal(script.split(mountSource).length, 2, 'Replace only the final application mount');
const tailwindConfig = source.match(/<script>\s*(tailwind\.config\s*=[\s\S]*?)<\/script>/)?.[1];
assert.ok(tailwindConfig, 'Canonical Tailwind configuration must be found');
const tailwind = {};
runInNewContext(tailwindConfig, {tailwind});
const compiledStyles = await postcss([tailwindcss({...tailwind.config,
  content: [{raw: source, extension: 'html'}],
})]).process('@tailwind base; @tailwind components; @tailwind utilities;', {from: undefined});
// Include the real layout and animation rules as well as real generated
// utilities. Unstyled dialogs do not reproduce their pointer obstruction.
const canonicalStyles = compiledStyles.css + [...source.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/g)]
  .map(match => match[1]).join('\n');

// This code runs in the disposable browser profile. The test database is kept
// under a distinct key so it survives reload without sharing app recovery keys.
function installFakeClient() {
  const KEY = '__kg_u4b2b3d_fictional_database__';
  const owner = '11000000-0000-4000-8000-000000000001';
  const copy = value => JSON.parse(JSON.stringify(value));
  const words = ['🍎', '🥕', '🍌', '🍞'].map((emoji, i) => ({
    id: `22000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    topic_id: 'food', english_text: `Word ${i}`, display_text: `Word ${i}`,
    image_filename: `emoji:${emoji}`, translation: {native_text: `Native ${i}`, devanagari: ''},
  }));
  // Only the flag route uses a selection larger than one server batch. The
  // original four-word quiz fixtures and all their evidence stay unchanged.
  const flagWords = Array.from({length:12},(_,i)=>({
    ...words[i%words.length],id:`22000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`,
    english_text:`Word ${i}`,display_text:`Word ${i}`,
    translation:{native_text:`Native ${i}`,devanagari:`शब्द ${i}`},
  }));
  const sentences = words.map((_, i) => ({
    id: `33000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    language_code: 'my', group_name: 'Fictional group', native_text: `Sentence ${i}`,
    english_text: `Meaning ${i}`, sort_order: i, created_at: '2026-11-26T10:00:00.000Z',
  }));
  const phrases = ['Red','Blue','Green','Yellow'].map((colour,i)=>({
    id:'44000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
    language_code:'my',native_text:'Colour fixture '+i,picture:'🍎',
    colour:{english_text:colour,extra_data:{}},noun:{english_text:'Apple'}
  }));
  let state = JSON.parse(localStorage.getItem(KEY) || 'null') || {
    owner, permitted: true, destination: null, faults: [], requests: [], callbacks: 0,
    levelCalls: 0, ratingCalls: 0, colourReceipts: {}, ratingVersions: {}, ratingReceipts: {}, ratingRequests: [],
    reads: [], levelRequests: [], levelScopes: {}, levelRevisions: {[owner]:17}, mcqReceipts: {},
    preferenceRequests: [], preferenceVersions: {}, preferenceReceipts: {}, typingPermissions: {},
    flagRequests: [], flagReceipts: {}, flagDeniedTargets: [], accessModes: {[owner]:'restricted'},
    pronunciationRequests: [], pronunciationReceipts: {}, pronunciationProviderCalls: 0,
    pronunciationCallbacks: 0, pronunciationEvents: [],
    pathRevision:17,pathReset:null,pathVersion:0,pathComplete:false,pathCompletedAt:null,
    pathEligible:'2026-11-27T12:00:00.123456+00:00',pathReceipts:{},pathRequests:[],
    tables: {
      kg_chart_quiz_sessions: [], kg_chart_quiz_answers: [],
      kg_chart_sentences: sentences,
      kg_chart_colour_phrases: phrases,
      kg_chart_user_ratings: [],
      kg_chart_user_prefs: [{user_id:owner,audio_voice:'f',audio_muted:false,typing_best:{}}],
      kg_chart_user_levels: [{email: 'fixture@example.invalid', language_code: 'my', level: 1, unlocked: 1}],
      kg_chart_flags: [],
      kg_chart_pronunciation_attempts: [],
    },
  };
  const assertFixture = (condition, message) => { if (!condition) throw Error(message); };
  const persist = () => localStorage.setItem(KEY, JSON.stringify(state));
  persist();
  const canonicalFlag=flag=>Object.fromEntries(['id','language_code','vocabulary_id','sentence_id',
    'colour_phrase_id','reason','notes','shown_devanagari','suggestion'].map(key=>[key,flag[key]??null]));
  const jsonbText=value=>Array.isArray(value)?'['+value.map(jsonbText).join(', ')+']':
    value&&typeof value==='object'?'{'+Object.entries(value).map(([key,item])=>JSON.stringify(key)+': '+jsonbText(item)).join(', ')+'}':JSON.stringify(value);
  const flagTargetAllowed=flag=>!state.flagDeniedTargets.includes(flag.vocabulary_id||flag.sentence_id||flag.colour_phrase_id)&&
    ['my','ja'].includes(flag.language_code)&&(flag.vocabulary_id?flagWords.some(word=>word.id===flag.vocabulary_id):
      flag.sentence_id?sentences.some(sentence=>sentence.id===flag.sentence_id&&sentence.language_code===flag.language_code):
      phrases.some(phrase=>phrase.id===flag.colour_phrase_id&&phrase.language_code===flag.language_code));
  const validFlag=flag=>{
    const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    const bytes=value=>new TextEncoder().encode(value||'').length;
    return flag&&typeof flag==='object'&&!Array.isArray(flag)&&uuid.test(flag.id)&&
      Object.keys(flag).every(key=>['id','language_code','vocabulary_id','sentence_id','colour_phrase_id',
        'reason','notes','status','shown_devanagari','suggestion'].includes(key))&&
      Object.values(flag).every(value=>value===null||typeof value==='string')&&
      typeof flag.language_code==='string'&&flag.language_code.trim().length>0&&flag.language_code.length<=32&&
      [flag.vocabulary_id,flag.sentence_id,flag.colour_phrase_id].filter(value=>value!==null&&value!==undefined).length===1&&
      [flag.vocabulary_id,flag.sentence_id,flag.colour_phrase_id].every(value=>value==null||uuid.test(value))&&
      flag.status==='open'&&['pronunciation','wrong_word','missing_image','missing_translation','needs_review'].includes(flag.reason)&&
      !(flag.sentence_id&&flag.reason==='missing_image')&&!(flag.colour_phrase_id&&flag.reason==='missing_translation')&&
      (flag.suggestion==null||flag.reason==='pronunciation')&&bytes(flag.notes)<=16384&&
      bytes(flag.shown_devanagari)<=8192&&bytes(flag.suggestion)<=8192;
  };
  const mcqTypes = ['native_to_image','image_to_native','devanagari_to_image',
    'english_to_native','listen_to_image','listen_to_native'];
  const levelKey = (ownerId,languageCode) => ownerId+'|'+languageCode;
  const currentLevel = (ownerId,languageCode) => state.levelScopes[levelKey(ownerId,languageCode)] ||
    {level:1,unlocked:1,version:0,adminCutoff:null};
  const levelJson = value => ({level:value.level,unlocked:value.unlocked,version:value.version});
  const writeLevel = (patch,{ownerId=state.owner,languageCode='my',revision}={}) => {
    const key=levelKey(ownerId,languageCode);
    state.levelScopes[key]={...currentLevel(ownerId,languageCode),...copy(patch)};
    if(revision!==undefined)state.levelRevisions[ownerId]=revision;
    persist();return copy(state.levelScopes[key]);
  };
  const mcqReceipt = (session,answers,confirmedAt=new Date().toISOString()) => ({
    ownerId:session.user_id,languageCode:session.language_code,difficulty:session.difficulty,
    answerIds:answers.map(answer=>answer.id).sort(),confirmedAt,
  });
  const evaluateLevel = (ownerId,languageCode,level) => {
    let total=0,correct=0;
    if(level.unlocked<4)for(const session of [...state.tables.kg_chart_quiz_sessions]
      .sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id))){
      const receipt=state.mcqReceipts[session.id];
      const answers=state.tables.kg_chart_quiz_answers.filter(answer=>answer.session_id===session.id);
      if(!receipt||session.user_id!==ownerId||session.language_code!==languageCode||
        receipt.ownerId!==ownerId||receipt.languageCode!==languageCode||
        receipt.difficulty!==session.difficulty||session.difficulty!==level.unlocked||
        !mcqTypes.includes(session.quiz_type)||!session.completed_at||
        session.total_questions<1||session.total_questions>500||
        session.total_questions!==answers.length||
        session.correct_answers!==answers.filter(answer=>answer.is_correct).length||
        JSON.stringify(receipt.answerIds)!==JSON.stringify(answers.map(answer=>answer.id).sort())||
        answers.some(answer=>typeof answer.is_correct!=='boolean'||!answer.answered_at||
          !words.some(word=>word.id===answer.vocabulary_id)||answer.sentence_id)||
        (level.adminCutoff&&(!receipt.confirmedAt||receipt.confirmedAt<=level.adminCutoff||
          session.created_at<=level.adminCutoff||session.completed_at<=level.adminCutoff)))continue;
      total+=session.total_questions;correct+=session.correct_answers;
      if(total>=10)break;
    }
    return {evaluated_total:total,evaluated_correct:correct,required_answers:10,required_pct:90};
  };
  const preferenceRow=ownerId=>state.tables.kg_chart_user_prefs.find(row=>row.user_id===ownerId)||
    {user_id:ownerId,audio_voice:'f',audio_muted:false,typing_best:{}};
  const preferenceInstant=value=>{
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value))return null;
    const millis=Date.parse(value);if(!Number.isFinite(millis))return null;
    const fraction=(value.match(/\.(\d+)/)?.[1]||'').padEnd(6,'0');
    return BigInt(millis)*1000n+BigInt(fraction.slice(3,6));
  };
  const validPreferenceBest=value=>value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).sort().join(',')==='at,cpm,last'&&Number.isInteger(value.cpm)&&value.cpm>=0&&value.cpm<=100000&&
    Number.isInteger(value.last)&&value.last>=0&&value.last<=value.cpm&&preferenceInstant(value.at)!==null&&
    preferenceInstant(value.at)<=BigInt(Date.now()+300000)*1000n;
  const preferenceKeyAllowed=(key,ownerId)=>state.typingPermissions[ownerId]!==false&&
    /^(my|ja)\|(copy|recall)\|words(?:\|food)?$/.test(key);
  const preferenceSnapshot=(ownerId,revision)=>{
    const row=preferenceRow(ownerId);
    if(!row.typing_best||typeof row.typing_best!=='object'||Array.isArray(row.typing_best))return null;
    return {owner_id:ownerId,permission_revision:revision,version:state.preferenceVersions[ownerId]||0,
      audio_voice:row.audio_voice,audio_muted:row.audio_muted,typing_best:Object.fromEntries(Object.entries(row.typing_best)
        .filter(([key,value])=>preferenceKeyAllowed(key,ownerId)&&validPreferenceBest(value)))};
  };
  const patchPreferenceRow=(ownerId,patch)=>{
    const old=preferenceRow(ownerId),next=copy(old);
    for(const key of ['audio_voice','audio_muted'])if(Object.hasOwn(patch,key))next[key]=patch[key];
    if(patch.typing_best){
      assertFixture(next.typing_best&&typeof next.typing_best==='object'&&!Array.isArray(next.typing_best),'Invalid historical typing map');
      for(const [key,value] of Object.entries(patch.typing_best)){
        const prior=next.typing_best[key];
        if(!prior)next.typing_best[key]=copy(value);
        else{
          assertFixture(validPreferenceBest(prior),'Touched invalid historical typing value');
          const oldAt=preferenceInstant(prior.at),newAt=preferenceInstant(value.at);
          if(oldAt===newAt&&prior.last!==value.last)return {error:{code:'23505'}};
          next.typing_best[key]={...copy(newAt>oldAt?value:prior),cpm:Math.max(prior.cpm,value.cpm)};
        }
      }
    }
    state.tables.kg_chart_user_prefs=state.tables.kg_chart_user_prefs.filter(row=>row.user_id!==ownerId);
    state.tables.kg_chart_user_prefs.push(next);
    state.preferenceVersions[ownerId]=(state.preferenceVersions[ownerId]||0)+1;persist();
    return {version:state.preferenceVersions[ownerId]};
  };
  const ratingState=id=>{
    const row=state.tables.kg_chart_user_ratings.find(r=>r.vocabulary_id===id);
    return {version:state.ratingVersions[id]||0,state:row?{
      rating:row.rating,last_reviewed_at:row.last_reviewed_at,updated_at:row.updated_at}:null};
  };
  const changeRating=(id,value,reviewed,updated)=>{
    state.ratingVersions[id]=(state.ratingVersions[id]||0)+1;
    state.tables.kg_chart_user_ratings=state.tables.kg_chart_user_ratings.filter(r=>r.vocabulary_id!==id);
    if(value!==null)state.tables.kg_chart_user_ratings.push({user_id:owner,language_code:'my',
      vocabulary_id:id,rating:value,last_reviewed_at:reviewed,updated_at:updated});
    persist();
    return state.ratingVersions[id];
  };
  let release;
  const mediaCalls = [];
  const api = {
    snapshot: () => copy(state),
    mediaCalls: () => copy(mediaCalls),
    fault: (table, mode) => { state.faults.push({table, mode}); persist(); },
    permit: value => { state.permitted = value; persist(); },
    destination: value => { state.destination = value; persist(); },
    release: () => { release?.(); release = null; },
    callback: () => { state.callbacks++; persist(); },
    rate: () => { state.ratingCalls++; persist(); },
    pronunciationResult: () => {state.pronunciationCallbacks++;persist();},
    externalRating: (id,value)=>changeRating(id,value,'2026-11-27T12:00:00Z','2026-11-27T12:00:00Z'),
    setOwner: value => { state.owner=value; persist(); },
    setAccessMode: value => {state.accessModes[state.owner]=value;persist();},
    denyFlagTarget: id => {state.flagDeniedTargets.push(id);persist();},
    moderateFlag: (id,status='resolved')=>{
      const flag=state.tables.kg_chart_flags.find(row=>row.id===id);
      assertFixture(flag,'Only an existing fictional flag can be moderated');
      flag.status=status;flag.resolved_at='2026-11-28T12:00:00Z';persist();
    },
    seedPreferences: (value,{ownerId=state.owner,version=0,revision=17}={})=>{
      const next={...preferenceRow(ownerId),...copy(value),user_id:ownerId};
      state.tables.kg_chart_user_prefs=state.tables.kg_chart_user_prefs.filter(row=>row.user_id!==ownerId);
      state.tables.kg_chart_user_prefs.push(next);state.preferenceVersions[ownerId]=version;
      state.levelRevisions[ownerId]=revision;persist();
    },
    externalPreferences: (patch,ownerId=state.owner)=>patchPreferenceRow(ownerId,patch),
    permitTyping: (value,ownerId=state.owner)=>{state.typingPermissions[ownerId]=value;persist();},
    setLevel: writeLevel,
    levelRevision: value => {state.levelRevisions[state.owner]=value;persist();},
    levelEvidence: ({difficulty=1,count=6,correct=count,confirmed=true,
      ownerId=state.owner,languageCode='my',at='2026-11-26T10:00:00.000Z'}={}) => {
      const id=crypto.randomUUID();
      const session={id,user_id:ownerId,language_code:languageCode,topic_id:'food',
        quiz_type:'native_to_image',difficulty,total_questions:count,correct_answers:correct,
        created_at:at,completed_at:at};
      const answers=Array.from({length:count},(_,i)=>({id:crypto.randomUUID(),session_id:id,
        vocabulary_id:words[i%words.length].id,selected_vocabulary_id:words[i%words.length].id,
        is_correct:i<correct,answered_at:at}));
      state.tables.kg_chart_quiz_sessions.push(session);state.tables.kg_chart_quiz_answers.push(...answers);
      if(confirmed)state.mcqReceipts[id]=mcqReceipt(session,answers,at);
      persist();return id;
    },
    resetPath:(at='2026-11-27T13:00:00.123457+00:00')=>{state.pathRevision++;state.pathReset=at;state.pathComplete=false;state.pathEligible=null;persist();},
    eligiblePath:at=>{state.pathEligible=at;persist();},
    words, flagWords, user: {id: owner, email: 'fixture@example.invalid'},
  };
  window.__kgF1 = api;
  const initial=window.__kgF1Initial;
  let r4cCatalogRequest=null;
  if(initial&&!state.initializedByScenario){
    if(initial.policyState)api.setAccessMode(initial.policyState);
    if(initial.level)api.setLevel(initial.level);
    for(const fault of initial.faults||[])api.fault(fault.table,fault.mode);
    if(initial.legacyLevel){
      state.tables.kg_chart_user_levels[0]={...state.tables.kg_chart_user_levels[0],...initial.legacyLevel};
      localStorage.setItem('kg_chart_level_my',JSON.stringify(initial.legacyLevel));
    }
    if(initial.history)api.levelEvidence(initial.history);
    if(initial.preferences)api.seedPreferences(initial.preferences,initial.preferenceScope);
    if(initial.otherPreferences)api.seedPreferences(initial.otherPreferences,{ownerId:'11000000-0000-4000-8000-000000000099'});
    for(const [key,value] of Object.entries(initial.local||{}))localStorage.setItem(key,JSON.stringify(value));
    if(initial.typingAllowed===false)api.permitTyping(false);
    state.initializedByScenario=true;persist();
  }
  window.__fakeClient = {
    auth: {async getSession() { return {data: {session: state.owner?{user: {id: state.owner}}:null}, error: null}; }},
    async rpc(name, args) {
      if(name==='kg_chart_my_answers')return {data:[],error:null};
      if(name==='kg_chart_f2_submit_flags'){
        const ownerId=state.owner,revision=state.levelRevisions[ownerId]||17;
        state.flagRequests.push({name,args:copy(args),ownerId});persist();
        const i=state.faults.findIndex(fault=>fault.table===name),fault=i<0?null:state.faults.splice(i,1)[0];persist();
        if(!ownerId||args.p_owner_id!==ownerId||!state.permitted||(state.accessModes[ownerId]||'restricted')!=='restricted')
          return {error:{code:'42501',message:'Synthetic reporter or permission denied'}};
        if(args.p_expected_revision!==revision)return {error:{code:'40001',message:'Synthetic permission revision changed'}};
        const flags=args.p_flags;
        if(!Array.isArray(flags)||flags.length<1||flags.length>10||new TextEncoder().encode(jsonbText(flags)).length>262144||flags.some(flag=>!validFlag(flag))||
          new Set(flags.map(flag=>flag.id)).size!==flags.length)return {error:{code:'22023',message:'Synthetic malformed report batch'}};
        // Current target authorization is checked before even an exact replay.
        if(flags.some(flag=>!flagTargetAllowed(flag))||fault?.mode==='deny')
          return {error:{code:'42501',message:'Synthetic flag target denied'}};
        if(fault?.mode==='fail')return {error:{message:'Synthetic flag connection failure'}};
        for(const flag of flags){
          const receipt=state.flagReceipts[flag.id],saved=state.tables.kg_chart_flags.find(row=>row.id===flag.id);
          if(receipt?(receipt.ownerId!==ownerId||JSON.stringify(receipt.payload)!==JSON.stringify(canonicalFlag(flag))||
              !saved||saved.reporter_id!==ownerId||JSON.stringify(canonicalFlag(saved))!==JSON.stringify(receipt.payload)):!!saved)
            return {error:{code:'23505',message:'Synthetic report identity conflict'}};
        }
        // Validate the entire group before changing any row or receipt, just
        // as the native PostgreSQL transaction rolls all rows back together.
        for(const flag of flags)if(!state.flagReceipts[flag.id]){
          state.flagReceipts[flag.id]={ownerId,payload:canonicalFlag(flag)};
          state.tables.kg_chart_flags.push({...copy(flag),reporter_id:ownerId,status:'open'});
        }
        persist();
        const result={flag_ids:flags.map(flag=>flag.id).sort(),count:flags.length,expected_revision:revision};
        if(fault?.mode==='hold')await new Promise(resolve=>{release=resolve;});
        if(fault?.mode==='lost-ack')return {error:{message:'Synthetic flag reply lost after commit'}};
        if(fault?.mode==='wrong-id')result.flag_ids[0]='99000000-0000-4000-8000-000000000001';
        if(fault?.mode==='duplicate-id')result.flag_ids[1]=result.flag_ids[0];
        if(fault?.mode==='extra-id')result.flag_ids.push('99000000-0000-4000-8000-000000000001');
        if(fault?.mode==='wrong-count')result.count++;
        if(fault?.mode==='wrong-revision')result.expected_revision++;
        if(fault?.mode==='reversed')result.flag_ids.reverse();
        return {data:result,error:null};
      }
      if(['kg_chart_f2_my_preferences','kg_chart_f2_patch_preferences'].includes(name)){
        const ownerId=state.owner,revision=state.levelRevisions[ownerId]||17;
        state.preferenceRequests.push({name,args:copy(args),ownerId});persist();
        const i=state.faults.findIndex(fault=>fault.table===name),fault=i<0?null:state.faults.splice(i,1)[0];persist();
        if(!ownerId||ownerId!==args.p_owner_id||!state.permitted)return {error:{code:'42501'}};
        if(args.p_expected_revision!==revision)return {error:{code:'40001'}};
        if(fault?.mode==='fail')return {error:{message:'Synthetic preference reply failure'}};
        if(fault?.mode==='deny')return {error:{code:'42501'}};
        let result;
        if(name==='kg_chart_f2_my_preferences'){
          result=preferenceSnapshot(ownerId,revision);
          if(!result)return {error:{code:'22023'}};
        }else{
          const patch=args.p_patch,keys=patch&&typeof patch==='object'&&!Array.isArray(patch)?Object.keys(patch):[];
          if(!keys.length||keys.some(key=>!['audio_voice','audio_muted','typing_best'].includes(key))||
            (Object.hasOwn(patch,'audio_voice')&&!['m','f'].includes(patch.audio_voice))||
            (Object.hasOwn(patch,'audio_muted')&&typeof patch.audio_muted!=='boolean')||
            (Object.hasOwn(patch,'typing_best')&&(!patch.typing_best||typeof patch.typing_best!=='object'||Array.isArray(patch.typing_best))))
            return {error:{code:'22023'}};
          if(patch.typing_best){
            const entries=Object.entries(patch.typing_best);
            if(entries.length<1||entries.length>50)return {error:{code:'22023'}};
            if(entries.some(([key])=>!preferenceKeyAllowed(key,ownerId)))return {error:{code:'42501'}};
            if(entries.some(([,value])=>!validPreferenceBest(value)))return {error:{code:'22023'}};
          }
          const prior=state.preferenceReceipts[args.p_event_id],version=state.preferenceVersions[ownerId]||0;
          if(prior){
            if(prior.ownerId!==ownerId||JSON.stringify(prior.patch)!==JSON.stringify(patch)||prior.expectedVersion!==args.p_expected_version)
              return {error:{code:'23505'}};
            if(prior.revision!==revision)return {error:{code:'40001'}};
            result={owner_id:ownerId,event_id:args.p_event_id,event_version:prior.eventVersion,
              current_version:version,permission_revision:revision,replayed:true};
          }else{
            if(args.p_expected_version!==version)return {error:{code:'40001'}};
            const next=patchPreferenceRow(ownerId,patch);if(next.error)return next;
            state.preferenceReceipts[args.p_event_id]={ownerId,revision,patch:copy(patch),
              expectedVersion:args.p_expected_version,eventVersion:next.version};persist();
            result={owner_id:ownerId,event_id:args.p_event_id,event_version:next.version,
              current_version:next.version,permission_revision:revision,replayed:false};
          }
        }
        if(fault?.mode==='hold')await new Promise(resolve=>{release=resolve;});
        if(fault?.mode==='lost-ack')return {error:{message:'Synthetic preference receipt lost'}};
        return {data:copy(result),error:null};
      }
      if(['kg_chart_f2_level_state','kg_chart_f2_select_difficulty','kg_chart_f2_check_level_up'].includes(name)){
        const ownerId=state.owner,languageCode=args.p_lang;
        state.levelRequests.push({name,args:copy(args),ownerId});persist();
        const i=state.faults.findIndex(f=>f.table===name),fault=i<0?null:state.faults.splice(i,1)[0];persist();
        if(args.p_expected_revision!==(state.levelRevisions[ownerId]||17))return {error:{code:'40001'}};
        if(!state.permitted||!['my','ja'].includes(languageCode))return {error:{code:'42501'}};
        if(fault?.mode==='fail')return {error:{message:'Synthetic difficulty connection failure'}};
        if(fault?.mode==='deny')return {error:{code:'42501'}};
        const before=currentLevel(ownerId,languageCode);
        let result=levelJson(before);
        if(name!=='kg_chart_f2_level_state'){
          if(fault?.mode==='stale'){
            // A competing current-version selection or successful check won
            // before this call acquired the owned level row.
            writeLevel({...(before.unlocked>1?{level:before.level===1?2:1}:{unlocked:2}),
              version:before.version+1},{ownerId,languageCode});
            return {error:{code:'40001'}};
          }
          if(args.p_expected_version!==before.version)return {error:{code:'40001'}};
          if(name==='kg_chart_f2_select_difficulty'){
            if(!Number.isInteger(args.p_level)||args.p_level<1||args.p_level>before.unlocked)return {error:{code:'42501'}};
            result=levelJson(writeLevel({level:args.p_level,version:before.version+(args.p_level!==before.level?1:0)},
              {ownerId,languageCode}));
          }else{
            const progress=evaluateLevel(ownerId,languageCode,before);
            const advances=before.unlocked<4&&progress.evaluated_total>=progress.required_answers&&
              progress.evaluated_correct*100>=progress.required_pct*progress.evaluated_total;
            result={...levelJson(writeLevel({unlocked:before.unlocked+(advances?1:0),version:before.version+(advances?1:0)},
              {ownerId,languageCode})),...progress};
          }
        }
        // Hold the response after the operation's transaction, as a delayed
        // network reply; a later server state must not masquerade as its ACK.
        if(fault?.mode==='hold')await new Promise(resolve=>{release=resolve;});
        if(fault?.mode==='newer-before-readback')writeLevel({level:result.unlocked,version:result.version+1},
          {ownerId,languageCode});
        if(fault?.mode==='lost-ack-next-evidence'){
          // Another device can finish work at the newly available level
          // before the first reply arrives. An automatic rebased check would
          // wrongly perform a second advancement from this single intent.
          api.levelEvidence({difficulty:result.unlocked,count:10,ownerId,languageCode,
            at:new Date().toISOString()});
        }
        if(['lost-ack','lost-ack-next-evidence'].includes(fault?.mode))return {error:{message:'Synthetic difficulty reply lost'}};
        return {data:result,error:null};
      }
      if(name==='kg_chart_f2_my_completion_path'||name==='kg_chart_f2_complete_topic'){
        state.pathRequests.push({name,args:copy(args)});persist();
        if(args.p_expected_revision!==state.pathRevision)return {error:{code:'40001'}};
        const topic={topic_id:'food',version:state.pathVersion,complete:state.pathComplete,
          completed_at:state.pathCompletedAt,eligible_at:state.pathEligible};
        if(name==='kg_chart_f2_my_completion_path')return {data:{
          owner_id:owner,language_code:'my',permission_revision:state.pathRevision,reset_at:state.pathReset,
          bypass:false,unlocks:[],rules:{min_attempts:1,quiz_types:['native_to_image']},
          topics:[topic,{topic_id:'next',version:0,complete:false,completed_at:null,eligible_at:null}],
          counts:state.pathEligible?words.map(w=>({vocabulary_id:w.id,quiz_type:'native_to_image',count:1})):[]},error:null};
        if(args.p_reset_at!==state.pathReset)return {error:{code:'40001'}};
        const i=state.faults.findIndex(f=>f.table===name),fault=i<0?null:state.faults.splice(i,1)[0];persist();
        const prior=state.pathReceipts[args.p_event_id];
        if(prior){assertFixture(JSON.stringify(prior.args)===JSON.stringify(args),'Changed completion retry');
          return {data:{...prior.ack,current_version:state.pathVersion,replayed:true},error:null};}
        if(args.p_expected_version!==state.pathVersion)return {error:{code:'40001'}};
        if(state.pathComplete||args.p_evidence_at!==state.pathEligible||!state.pathEligible)return {error:{code:'42501'}};
        assertFixture(args.p_topic_id==='food'&&args.p_language_code==='my','Unexpected path scope');
        if(fault?.mode==='hold')await new Promise(resolve=>{release=resolve;});
        if(fault?.mode==='deny')return {error:{code:'42501'}};
        if(fault?.mode==='fail')return {error:{message:'Synthetic uncertain completion reply'}};
        state.pathComplete=true;state.pathCompletedAt=state.pathEligible;state.pathVersion++;
        const ack={event_id:args.p_event_id,owner_id:owner,language_code:'my',topic_id:'food',
          permission_revision:state.pathRevision,reset_at:state.pathReset,completed_at:state.pathEligible,
          event_version:state.pathVersion,current_version:state.pathVersion,replayed:false};
        state.pathReceipts[args.p_event_id]={args:copy(args),ack:copy(ack)};persist();
        if(fault?.mode==='reset-before-reply')api.resetPath('2026-11-27T12:00:00.123900+00:00');
        return fault?.mode==='lost-ack'?{error:{message:'Synthetic lost completion receipt'}}:{data:ack,error:null};
      }
      if(name==='kg_chart_f2_my_progress_state'||name==='kg_chart_f2_save_progress'){
        const id=args.p_vocabulary_id;
        state.ratingRequests.push({name,args:copy(args)});persist();
        assertFixture(args.p_expected_revision===17&&args.p_language_code==='my'&&
          args.p_topic_id===null&&words.some(w=>w.id===id),'Unexpected rating scope');
        if(!state.permitted)return {error:{code:'42501'}};
        const before=ratingState(id);
        if(name==='kg_chart_f2_my_progress_state'){
          assertFixture(args.p_kind==='rating','Wrong baseline kind');
          const i=state.faults.findIndex(f=>f.table===name&&f.mode==='hold');
          if(i>=0){state.faults.splice(i,1);persist();await new Promise(resolve=>{release=resolve;});}
          return {data:{...before,permission_revision:17},error:null};
        }
        const i=state.faults.findIndex(f=>f.table===name),fault=i<0?null:state.faults.splice(i,1)[0];persist();
        if(fault?.mode==='deny')return {error:{code:'42501'}};
        if(fault?.mode==='hold')await new Promise(resolve=>{release=resolve;});
        if(fault?.mode==='fail')return {error:{message:'Synthetic rating failure'}};
        const prior=state.ratingReceipts[args.p_event_id];
        if(prior){
          if(JSON.stringify(prior.args)!==JSON.stringify(args))return {error:{code:'23505'}};
          return {data:{event_id:args.p_event_id,event_version:prior.version,current_version:before.version,replayed:true},error:null};
        }
        if(args.p_expected_version!==before.version)return {error:{code:'40001'}};
        assertFixture(args.p_completed_at===null&&
          (args.p_operation==='rating_delete'?args.p_rating===null&&args.p_updated_at===null&&args.p_last_reviewed_at===null:
            args.p_operation==='rating_upsert'&&args.p_rating>=1&&args.p_rating<=5),'Unexpected rating operation');
        const version=changeRating(id,args.p_rating,args.p_last_reviewed_at,args.p_updated_at);
        state.ratingReceipts[args.p_event_id]={args:copy(args),version};persist();
        if(fault?.mode==='lost-ack')return {error:{message:'Synthetic lost rating receipt'}};
        return {data:{event_id:args.p_event_id,event_version:version,current_version:version,replayed:false},error:null};
      }
      if (name === 'kg_chart_f2_save_colour_quiz') {
        const s=args.p_session,q=args.p_questions;
        state.requests.push({table:name,args:copy(args)});persist();
        assertFixture(s.user_id===state.owner && args.p_expected_revision===17 &&
          s.total_questions===q.length && s.correct_answers===q.filter(row=>row.phrase_id===row.selected_phrase_id).length,
          'Unexpected colour envelope');
        const i=state.faults.findIndex(f=>f.table===name);
        const fault=i<0?null:state.faults.splice(i,1)[0];persist();
        if(fault?.mode==='deny')return {error:{code:'42501'}};
        if(fault?.mode==='fail')return {error:{message:'Synthetic colour failure'}};
        if(state.colourReceipts[s.id])assertFixture(JSON.stringify(state.colourReceipts[s.id])===JSON.stringify(args),'Changed evidence on retry');
        else {state.colourReceipts[s.id]=copy(args);state.tables.kg_chart_quiz_sessions.push(copy(s));persist();}
        if(fault?.mode==='lost-ack')return {error:{message:'Synthetic lost colour receipt'}};
        return {data:{session_id:s.id,question_count:q.length,correct_answers:s.correct_answers,
          expected_revision:17,time_spent_seconds:s.time_spent_seconds},error:null};
      }
      if (name === 'kg_chart_f2_save_timed_quiz') {
        const session = args.p_session, answers = args.p_answers;
        state.requests.push({table:name,args:copy(args)}); persist();
        assertFixture(session.user_id === state.owner && args.p_expected_revision === 17 &&
          session.total_questions === answers.length && answers.every(a=>a.session_id===session.id), 'Unexpected timed payload');
        const i=state.faults.findIndex(f=>f.table===name);
        const fault=i<0?null:state.faults.splice(i,1)[0];persist();
        if(fault?.mode==='deny') return {error:{code:'42501'}};
        if(fault?.mode==='fail') return {error:{message:'synthetic failure'}};
        if(!state.tables.kg_chart_quiz_sessions.some(row=>row.id===session.id)) {
          state.tables.kg_chart_quiz_sessions.push(copy(session));state.tables.kg_chart_quiz_answers.push(...copy(answers));persist();
        }
        if(fault?.mode==='hold')await new Promise(resolve=>{release=resolve;});
        if(fault?.mode==='lost-ack') return {error:{message:'synthetic timed reply lost'}};
        return {data:{session_id:session.id,answer_count:answers.length,expected_revision:17,time_spent_seconds:session.time_spent_seconds},error:null};
      }
      if (name === 'kg_chart_f2_save_recovery_quiz') {
        const d = args.p_draft;
        state.requests.push({table: name, args: copy(args)}); persist();
        assertFixture(d.sealed && args.p_expected_revision === 17 && d.ownerId === state.owner &&
          !Object.hasOwn(d, 'saveContext'), 'Unexpected restricted wire envelope');
        const faultIndex = state.faults.findIndex(fault => fault.table === name);
        const fault = faultIndex >= 0 ? state.faults.splice(faultIndex, 1)[0] : null;
        persist();
        if (fault?.mode === 'deny') return {data: null, error: {code:'42501'}};
        if (fault?.mode === 'fail') return {data: null, error: {message:'Synthetic connection failure'}};
        if(mcqTypes.includes(d.session.quiz_type)){
          assertFixture(Number.isInteger(d.session.difficulty)&&d.session.difficulty>=1&&d.session.difficulty<=4,
            'Restricted MCQ requires an explicit original difficulty');
          if(d.session.difficulty>currentLevel(state.owner,d.session.language_code).unlocked)return {error:{code:'42501'}};
        }else assertFixture(d.session.difficulty==null,'Non-MCQ draft must not acquire a difficulty');
        if (!state.tables.kg_chart_quiz_sessions.some(row => row.id === d.id)) {
          state.tables.kg_chart_quiz_sessions.push(copy(d.session));
          state.tables.kg_chart_quiz_answers.push(...copy(d.answers)); persist();
        }
        if(mcqTypes.includes(d.session.quiz_type)&&!state.mcqReceipts[d.id]){
          state.mcqReceipts[d.id]=mcqReceipt(d.session,d.answers);persist();
        }
        if(fault?.mode==='hold')await new Promise(resolve=>{release=resolve;});
        if (fault?.mode === 'lost-ack') return {data: null, error: {message:'Synthetic atomic reply lost'}};
        return {data:{session_id:d.id, answer_count:d.answers.length, expected_revision:17}, error:null};
      }
      if (name !== 'kg_chart_check_level_up') throw Error('Unexpected fixture RPC: ' + name);
      state.levelCalls++; persist();
      const legacyFaultIndex=state.faults.findIndex(fault=>fault.table===name);
      const legacyFault=legacyFaultIndex<0?null:state.faults.splice(legacyFaultIndex,1)[0];persist();
      if(legacyFault?.mode==='hold'){
        await new Promise(resolve=>{release=resolve;});
        return {data:2,error:null};
      }
      return {data: 1, error: null};
    },
    from(table) {
      if (!Object.hasOwn(state.tables, table)) throw Error('Unexpected fixture table: ' + table);
      const q = {op: 'read', filters: [], rows: [], limit: Infinity, one: false};
      let pending;
      const chain = {
        select(columns) { q.columns=columns;return chain; },
        insert(rows) { q.op = 'insert'; q.rows = copy(Array.isArray(rows) ? rows : [rows]); return chain; },
        upsert(rows) { q.op='upsert';q.rows=copy(Array.isArray(rows)?rows:[rows]);return chain; },
        eq(key, value) { q.filters.push([key, value]); return chain; },
        in(key, value) { q.filters.push([key, value]); return chain; },
        order() { return chain; },
        limit(value) { q.limit = value; return chain; },
        maybeSingle() { q.one = true; return execute(); },
        single() { q.one = true; return execute(); },
        then(resolve, reject) { return execute().then(resolve, reject); },
      };
      function execute() {
        return pending ||= (async () => {
          if (q.op === 'read') {
            state.reads.push({table,filters:copy(q.filters),columns:q.columns});persist();
            const rows = state.tables[table].filter(row => q.filters.every(([key, value]) =>
              Array.isArray(value) ? value.includes(row[key]) : row[key] === value)).slice(0, q.limit);
            const result=copy(q.one?rows[0]??null:rows);
            const i=state.faults.findIndex(fault=>fault.table===table&&(fault.mode==='hold-read'||
              fault.mode==='hold-typing-read'&&q.columns==='typing_best'));
            if(i>=0){state.faults.splice(i,1);persist();await new Promise(resolve=>{release=resolve;});}
            if(r4cCatalogRequest && ['kg_chart_topics','kg_chart_vocabulary'].includes(table))
              return r4cCatalogRequest(table==='kg_chart_topics'?'catalog-topics':'catalog-vocabulary',{data:result,error:null});
            return {data:result,error:null};
          }
          state.requests.push({table, rows: copy(q.rows)}); persist();
          const faultIndex = state.faults.findIndex(fault => fault.table === table);
          const fault = faultIndex >= 0 ? state.faults.splice(faultIndex, 1)[0] : null;
          persist();
          if (fault?.mode === 'hold') await new Promise(resolve => { release = resolve; });
          if (fault?.mode === 'hold-missing-column') {
            await new Promise(resolve=>{release=resolve;});
            return {data:null,error:{code:'PGRST204',message:'Synthetic missing compatibility column'}};
          }
          if (fault?.mode === 'deny') { state.permitted = false; persist(); }
          if (!state.permitted) return {data: null, error: {code: '42501', message: 'Synthetic RLS denial'}};
          if (fault?.mode === 'fail') return {data: null, error: {message: 'Synthetic connection failure'}};
          if(table==='kg_chart_flags'){
            if((state.accessModes[state.owner]||'restricted')!=='legacy')return {error:{code:'42501',message:'Synthetic restricted direct flag write denied'}};
            if(fault?.mode==='missing-column')return {error:{code:'PGRST204',message:'Synthetic missing compatibility column'}};
            const rows=q.rows.map(row=>({...row,id:row.id||crypto.randomUUID(),reporter_id:state.owner}));
            state.tables[table].push(...rows);persist();
            return {data:copy(rows),error:null};
          }
          if(table==='kg_chart_user_prefs'&&q.op==='upsert'){
            if(q.rows.some(row=>row.user_id!==state.owner))return {error:{code:'42501'}};
            for(const row of q.rows){
              const old=preferenceRow(row.user_id);
              state.tables[table]=state.tables[table].filter(saved=>saved.user_id!==row.user_id);
              state.tables[table].push({...old,...copy(row)});
            }
            persist();return {data:copy(q.one?q.rows[0]:q.rows),error:null};
          }
          if (q.rows.some(row => table === 'kg_chart_quiz_sessions' ? row.user_id !== state.owner :
            !state.tables.kg_chart_quiz_sessions.some(session => session.id === row.session_id && session.user_id === state.owner))) {
            return {data: null, error: {code: '42501', message: 'Synthetic owner mismatch'}};
          }
          if (q.rows.some(row => state.tables[table].some(saved => saved.id === row.id))) {
            return {data: null, error: {code: '23505', message: 'Synthetic duplicate key'}};
          }
          state.tables[table].push(...copy(q.rows)); persist();
          if (fault?.mode === 'lost-ack') return {data: null, error: {message: 'Synthetic reply lost after commit'}};
          return {data: copy(q.one ? q.rows[0] : q.rows), error: null,
            ...(state.destination ? {saveDestination: state.destination} : {})};
        })();
      }
      return chain;
    },
  };
  // F2E2f substitutes only the microphone and HTTP boundary. Immutable requests
  // and durable recovery use the actual browser helper and component below.
  const pronunciationScore={score:95,accuracy:95,fluency:95,completeness:95,words:[]};
  const pronunciationReply=(data,status=200)=>status<300?{data:copy(data),error:null}:
    {data:null,error:{message:'Synthetic Edge HTTP '+status,context:{json:async()=>copy(data)}}};
  const savePronunciationRow=receipt=>{
    if(receipt.outcome!=='saved'||state.tables.kg_chart_pronunciation_attempts.some(row=>row.id===receipt.body.request_id))return;
    state.tables.kg_chart_pronunciation_attempts.push({id:receipt.body.request_id,user_id:receipt.ownerId,
      created_at:'2026-11-29T09:00:00.123456Z',language_code:receipt.body.lang,
      vocabulary_id:receipt.body.vocabulary_id,sentence_id:receipt.body.sentence_id,
      reference_text:receipt.body.text,source:receipt.body.source,...copy(pronunciationScore)});
  };
  api.pronunciationOutcome=(id,outcome)=>{
    const receipt=state.pronunciationReceipts[id];
    assertFixture(receipt,'Only an existing fictional assessment may finish');
    receipt.outcome=outcome;savePronunciationRow(receipt);persist();
  };
  window.__fakeClient.functions={async invoke(name,{body}){
    assertFixture(name==='kg-pronounce','Only the fictional pronunciation boundary is allowed');
    const ownerId=state.owner;
    const i=state.faults.findIndex(fault=>fault.table===name),fault=i<0?null:state.faults.splice(i,1)[0];
    state.pronunciationRequests.push({ownerId,body:copy(body)});persist();
    if(!body.request_id){
      // Preserve the activation-off legacy transport contract.
      assertFixture(Object.keys(body).sort().join(',')==='audio,lang,sentence_id,source,text,vocabulary_id',
        'Legacy pronunciation must not silently acquire the restricted receipt protocol');
      state.pronunciationProviderCalls++;persist();
      return pronunciationReply({ok:true,saved:fault?.mode!=='saved-false',...pronunciationScore});
    }
    const draft=window.KGPronunciation.createStore().list(ownerId,body.lang)
      .find(item=>item.requestId===body.request_id);
    assertFixture(draft,'Every restricted HTTP request must already have its original durable recording');
    const original={request_id:draft.requestId,expected_revision:draft.revision,lang:draft.languageCode,
      text:draft.text,audio:draft.audio,vocabulary_id:draft.vocabularyId,sentence_id:draft.sentenceId,source:draft.source};
    assertFixture(Object.keys(body).sort().join(',')===Object.keys(original).sort().join(',')&&
      Object.keys(original).every(key=>body[key]===original[key]),'HTTP must preserve every original recording and scope field');
    if(!ownerId||!state.permitted)return pronunciationReply({ok:false,reason:'not_allowed'},403);
    if(body.expected_revision!==(state.levelRevisions[ownerId]||17))return pronunciationReply({ok:false,reason:'reconcile'},409);
    if(['auth','not_allowed','reconcile','bad_request','unconfirmed','config'].includes(fault?.mode))
      return pronunciationReply({ok:false,reason:fault.mode},fault.mode==='auth'?401:fault.mode==='not_allowed'?403:503);
    if(fault?.mode==='fail')return {data:null,error:{message:'Synthetic pronunciation reply unavailable'}};
    const previous=state.pronunciationReceipts[body.request_id];
    assertFixture(!previous||previous.ownerId===ownerId&&
      Object.keys(body).every(key=>previous.body[key]===body[key]),'A request ID can never identify replacement audio or a new owner');
    if(!previous){
      const outcome=['pending','expired','limit','no_speech','assessment_failed'].includes(fault?.mode)?fault.mode:'saved';
      if(!['limit','expired'].includes(outcome))state.pronunciationProviderCalls++;
      state.pronunciationReceipts[body.request_id]={ownerId,body:copy(body),outcome};
      savePronunciationRow(state.pronunciationReceipts[body.request_id]);persist();
    }
    if(fault?.mode==='hold')await new Promise(resolve=>{release=resolve;});
    if(fault?.mode==='lost-ack')return {data:null,error:{message:'Synthetic reply lost after confirmed pronunciation commit'}};
    const receipt=state.pronunciationReceipts[body.request_id];
    const data=receipt.outcome==='saved'?{ok:true,saved:true,request_id:body.request_id,
      expected_revision:body.expected_revision,...copy(pronunciationScore),used:1,limit:100}:
      {ok:false,reason:receipt.outcome,request_id:body.request_id,expected_revision:body.expected_revision};
    if(fault?.mode==='wrong-id')data.request_id='99000000-0000-4000-8000-000000000001';
    if(fault?.mode==='wrong-revision')data.expected_revision++;
    if(fault?.mode==='missing-id')delete data.request_id;
    if(fault?.mode==='missing-saved')delete data.saved;
    if(fault?.mode==='saved-false')data.saved=false;
    if(fault?.mode==='invalid-score')data.score=101;
    if(fault?.mode==='reason-only')return pronunciationReply({ok:false,reason:'expired'},409);
    return pronunciationReply(data,data.ok||data.reason==='no_speech'?200:data.reason==='limit'?429:409);
  }};
  if(new URLSearchParams(location.search).get('kind')==='pronunciation'){
    const holds=[],waiting=new Map();let starts=0,stoppedTracks=0;
    const boundary=(kind,value)=>{
      const i=holds.indexOf(kind);if(i<0)return Promise.resolve(value);
      holds.splice(i,1);return new Promise(resolve=>waiting.set(kind,()=>{waiting.delete(kind);resolve(value);}));
    };
    api.pronunciationHold=kind=>holds.push(kind);
    api.pronunciationWaiting=()=>[...waiting.keys()];
    api.pronunciationRelease=kind=>{assertFixture(waiting.has(kind),'Expected held pronunciation boundary');waiting.get(kind)();};
    api.pronunciationRecording=()=>({starts,stoppedTracks});
    window.addEventListener('kg-pron-saved',event=>{state.pronunciationEvents.push(copy(event.detail));persist();});
    window.__fakeClient.auth.getSession=()=>boundary('session',{data:{session:state.owner?{user:{id:state.owner}}:null},error:null});
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:()=>{
      let stopped=false;
      return boundary('microphone',{getTracks:()=>[{stop:()=>{if(!stopped){stopped=true;stoppedTracks++;}}}]});
    }}});
    window.MediaRecorder=class {
      constructor(stream){this.stream=stream;this.state='inactive';this.mimeType='audio/webm';}
      start(){this.state='recording';starts++;}
      stop(){if(this.state!=='recording')return;this.state='inactive';
        this.ondataavailable?.({data:new Blob([new Uint8Array([1,2,3])])});this.onstop?.();}
    };
    window.AudioContext=class {
      decodeAudioData(_bytes,resolve,reject){return boundary('decode',{duration:1}).then(value=>{resolve(value);return value;},reject);}
      close(){}
    };
    window.OfflineAudioContext=class {
      createBufferSource(){return {connect(){},start(){}};}
      async startRendering(){return {getChannelData:()=>new Float32Array(16000).fill(0.1)};}
    };
  }
  // Only the whole-App R1/R4A/R4B route uses these controlled auth/session boundaries.
  // Earlier component fixtures retain their original injected test contexts.
  if (new URLSearchParams(location.search).get('kind') === 'auth') {
    const other = '11000000-0000-4000-8000-000000000002';
    const holds = [...(initial?.authHolds || [])], requests = [], waiting = new Map(), rejecting = new Map(), frozen = new Set();
    const callbacks = new Set();
    let serial = 0, signouts = 0;
    const session = id => id ? {user:{id,email:id === owner ? 'a@example.invalid' : 'b@example.invalid'}} : null;
    const event = (id, type = id ? 'SIGNED_IN' : 'SIGNED_OUT') => {
      state.owner = id;
      persist();
      for (const cb of [...callbacks]) cb(type, session(id));
    };
    const request = async (kind, result) => {
      const id = ++serial, hold = holds.indexOf(kind);
      const row = {id,kind,owner:state.owner,held:hold >= 0 || frozen.has(kind),released:false};
      requests.push(row);
      if (!row.held) return result;
      if (hold >= 0) holds.splice(hold,1);
      return new Promise((resolve,reject) => {
        waiting.set(id, override => {
          row.released = true;rejecting.delete(id);
          resolve(override === undefined ? result : override);
        });
        rejecting.set(id,error=>{
          row.released=true;waiting.delete(id);rejecting.delete(id);reject(error);
        });
      });
    };
    if(initial?.r4cChart)r4cCatalogRequest=request;
    window.__kgAuth = {
      a:owner,b:other, emit:event, silent:id=>{state.owner=id;persist();},
      hold:kind=>holds.push(kind),
      freeze:kind=>frozen.add(kind), thaw:kind=>frozen.delete(kind),
      requests:()=>copy(requests), signouts:()=>signouts,
      subscribers:()=>callbacks.size,
      release:(id,override)=>{const fn=waiting.get(id);assertFixture(fn,'Expected held auth request '+id);waiting.delete(id);fn(override);},
      reject:(id,message)=>{const fn=rejecting.get(id);assertFixture(fn,'Expected held auth request '+id);fn(new Error(message));},
      seed:()=>{
        const rating = window.KGRatingSave.createStore().make(
          {ownerId:owner,languageCode:'my',vocabularyId:words[0].id,revision:17},
          {version:0,state:null,permission_revision:17},4);
        window.KGRatingSave.createStore().put(rating);
        const completion={contract:1,ownerId:owner,languageCode:'my',revision:17,
          eventId:crypto.randomUUID(),topicId:'food',expectedVersion:0,resetAt:null,evidenceAt:state.pathEligible};
        window.KGCompletionSave.createStore().put(completion);
        return {rating,completion};
      },
      pending:()=>({
        rating:window.KGRatingSave.createStore().list(owner,'my'),
        completion:window.KGCompletionSave.createStore().list(owner,'my')
      }),
    };
    // R4B recorder probes substitute only browser/Edge boundaries. They use
    // no real microphone, hosted service or component-state access.
    if(initial?.r4bRecorder){
      let starts=0,stoppedTracks=0,published=0;
      window.addEventListener('kg-pron-saved',()=>{published++;});
      window.__kgAuth.recording=()=>({starts,stoppedTracks,published});
      Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:()=>{
        let stopped=false;
        const stream={getTracks:()=>[{stop:()=>{if(!stopped){stopped=true;stoppedTracks++;}}}]};
        return request('microphone',stream);
      }}});
      window.MediaRecorder=class {
        constructor(stream){this.stream=stream;this.state='inactive';this.mimeType='audio/webm';}
        start(){this.state='recording';starts++;}
        stop(){if(this.state!=='recording')return;this.state='inactive';
          this.ondataavailable?.({data:new Blob([new Uint8Array([1,2,3])])});this.onstop?.();}
      };
      window.AudioContext=class {
        decodeAudioData(_bytes,resolve,reject){return request('decode',{duration:1}).then(value=>{resolve(value);return value;},reject);}
        close(){}
      };
      window.OfflineAudioContext=class {
        createBufferSource(){return {connect(){},start(){}};}
        async startRendering(){return {getChannelData:()=>new Float32Array(16000).fill(0.1)};}
      };
    }
    const original = window.__fakeClient;
    state.tables.kg_chart_languages = [{code:'my',name_english:'Burmese',is_active:true,sort_order:1},
      ...(initial?.r4bLanguages?[{code:'ja',name_english:'Japanese',is_active:true,sort_order:2}]:[])];
    state.tables.kg_chart_topics = [{id:'food',sort_order:1,title_english:'Food',
      translations:[{language_code:'my',title_native:'Food',question_native:'Which?',question_english:'Which?'},
        ...(initial?.r4bLanguages?[{language_code:'ja',title_native:'Food JA',question_native:'Which JA?',question_english:'Which?'}]:[])]}];
    state.tables.kg_chart_vocabulary = words.map(w=>({...w,
      ...(initial?.r4aImageAsset?{image_filename:'r4a-protected-fixture.png'}:{}),
      translations:[{language_code:'my',...w.translation},...(initial?.r4bLanguages?[{language_code:'ja',...w.translation}]:[])]}));
    // F4/R4C need a second non-empty learning-path topic, locked by default.
    if(initial?.f4Locked){
      state.tables.kg_chart_topics.push({id:'other',sort_order:2,title_english:'Other',icon:'🔒',
        translations:[{language_code:'my',title_native:'Other',question_native:'Which?',question_english:'Which?'}]});
      state.tables.kg_chart_vocabulary.push({...state.tables.kg_chart_vocabulary[0],
        id:'22000000-0000-4000-8000-000000000099',topic_id:'other',english_text:'Other word',display_text:'Other word'});
    }
    for (const table of ['kg_chart_settings','kg_chart_topic_unlocks','kg_chart_progress_resets','kg_chart_topic_completions']) state.tables[table]=[];
    window.__fakeClient = {...original,
      ...(initial?.r4bRecorder?{functions:{invoke:async(name,args)=>{
        const result=await original.functions.invoke(name,args);
        return request('assessment',result);
      }}}:{}),
      auth:{
        getSession:()=>request('session',{data:{session:session(state.owner)},error:null}),
        onAuthStateChange:cb=>{callbacks.add(cb);return {data:{subscription:{unsubscribe:()=>callbacks.delete(cb)}}};},
        signOut:async()=>{++signouts;event(null);return {error:null};},
      },
      async rpc(name,args) {
        if(name==='kg_chart_is_allowed') return request('approval',{data:true,error:null});
        if(name==='kg_chart_u3_my_access_snapshot') return request('access',{data:{
          contract:1,mode:'restricted',revision:17,server_enforced:true,languages:initial?.r4bLanguages?['my','ja']:['my'],
          topics:[{language_code:'my',topic_id:'food'},
            ...(initial?.r4bMode?[{language_code:'my',topic_id:'other'}]:[]),
            ...(initial?.r4bLanguages?[{language_code:'ja',topic_id:'food'}]:[])],
          features:state.owner===owner?(initial?.f4Features || (initial?.r4bMode?
            [...(initial.r4bSingleView?[]:['chart','quiz.words']),'quiz.'+initial.r4bMode]:
            ['chart',initial?.r4aMode==='typing'?'quiz.typing':'quiz.words'])):['chart'],
        },error:null});
        if(name==='kg_chart_my_private_lesson_visibility')return request('private',{data:{contract:1,topics:[],groups:[]},error:null});
        if(name==='kg_chart_u3c2_my_sentence_groups')return initial?.r4bMode?request('groups',{data:{
          contract:1,mode:'restricted',language_code:args.p_language,server_enforced:true,
          groups:[{group_name:'Fictional group',topic_id:'food'},
            ...(initial.r4bGroupOrder?[{group_name:'Empty verified group',topic_id:'other'}]:[])],
        },error:null}):{data:null,error:{message:'No sentence scope'}};
        if(name==='kg_chart_is_admin')return {data:false,error:null};
        if(name==='kg_chart_f2_my_completion_path')return request('path',{data:{
          owner_id:state.owner,language_code:args?.p_lang||'my',
          permission_revision:initial?.r4cChart?args.p_expected_revision:17,reset_at:null,
          bypass:false,unlocks:initial?.r4cUnlocked&&args?.p_lang==='my'?['other']:[],rules:{min_attempts:1,quiz_types:['native_to_image']},
          topics:[{topic_id:'food',version:0,complete:false,completed_at:null,eligible_at:state.pathEligible},
            ...(initial?.f4Locked?[{topic_id:'other',version:0,complete:false,completed_at:null,eligible_at:null}]:[])],counts:[]
        },error:null});
        if(name==='kg_chart_f2_my_preferences')return request('preferences',await original.rpc(name,args));
        if(name==='kg_chart_f2_level_state')return request('level',await original.rpc(name,args));
        return original.rpc(name,args);
      }
    };
  }
  window.KGAudio = {
    subscribe: () => () => {}, getVersion: () => 0, stop() {}, play(...args) { mediaCalls.push({kind:'play',args:copy(args)});return false; },
    autoPlay(...args) { mediaCalls.push({kind:'autoPlay',args:copy(args)}); }, has: () => false, stateOf: () => '', toast() {},
    canUsePublicMedia: () => true, requireVerifiedMediaPolicy() {},
    setVerifiedMediaPolicy() {}, loadManifest() {}, initPrefs() {},
    setPreferenceScope() {}, applyPreferenceState() {},
    prefs: {voice: 'm', muted: true},
  };
}

const harness = `
    // Expose only the real store for deterministic R3A storage interleavings.
    // The actual preference hook and its archive/terminal state stay private.
    window.__kgF1.preferenceStore = preferenceSaveStore;
    const fixtureUser = window.__kgF1.user;
    const fixtureWords = window.__kgF1.words;
    const fixtureRules = { ...resolveRules(null), loaded: true };
    const fixturePrivate = { topics: new Set(), groups: new Set(), loaded: true };
    const fixtureSentenceAccess = window.KGSentenceAccess.parseGroupSnapshot(null, { state: 'legacy' }, 'my');
    function RatingFixture({policy,cards,chart,languageCode,user}){
      const rating=useUserRatings(languageCode,policy), id=fixtureWords[0].id;
      // R2B queue probe mounts another actual flag consumer; production modal
      // ownership, focus and save hooks are not substituted by the fixture.
      const [queuedFlag,setQueuedFlag]=useState(false);
      useEffect(()=>{
        if(!window.__kgF1Initial?.modalQueueProbe)return;
        window.__kgF1.queueFlag=()=>setQueuedFlag(true);
        return()=>{delete window.__kgF1.queueFlag;};
      },[]);
      const topics=[{id:'food',icon:'🍎',translation:{title_native:'Food'}}];
      return <>
        <RatingRecoveryPanel flow={rating.ratingFlow} vocabulary={fixtureWords}/>
        {queuedFlag&&<FlagModal item={fixtureWords[1]} languageCode={languageCode} onClose={()=>setQueuedFlag(false)}/>}
        <div data-fixture-rating={rating.ratings[id]?.rating??'none'} data-ratings-loaded={rating.ratingsLoaded?'yes':'no'}
          data-fixture-owner={user.id} data-fixture-language={languageCode} data-fixture-revision={policy?.revision}/>
        {cards?<FlashcardView topics={topics} vocabulary={fixtureWords} ratings={rating.ratings}
          ratingsLoaded={rating.ratingsLoaded} onRate={rating.updateRating} onClearRating={rating.clearRating}
          languageCode={languageCode} user={user} restrictedRatings/>:chart?
          <ChartView topic={topics[0]} vocabulary={fixtureWords} ratings={rating.ratings}
            onRate={rating.updateRating} languageCode={languageCode} showEnglish
            onToggleEnglish={()=>{}} meaningName="English"/>:
          <div>
            <button disabled={!rating.ratingsLoaded} onClick={()=>rating.updateRating(id,4)}>Rate fixture word</button>
            <button disabled={!rating.ratingsLoaded} onClick={()=>rating.clearRating(id)}>Clear fixture rating</button>
          </div>}
      </>;
    }
    function PathFixture({policy}){
      const topics=[{id:'food',icon:'🍎',translation:{title_native:'Food'}},{id:'next',icon:'🌱',translation:{title_native:'Next topic'}}];
      const vocab=[...fixtureWords,{...fixtureWords[0],id:'55000000-0000-4000-8000-000000000001',topic_id:'next'}];
      const path=useLearningPath({user:fixtureUser,languageCode:'my',topics,vocabulary:vocab,rules:fixtureRules,policy});
      return <>
        <CompletionRecoveryPanel flow={path.completionFlow} topics={topics}/>
        <div data-path-ready={path.loading?'no':'yes'} data-food-complete={path.status.food?.complete?'yes':'no'}
          data-next-unlocked={path.status.next?.unlocked?'yes':'no'} data-celebrated={path.celebration?'yes':'no'}/>
      </>;
    }
    function PreferenceFixture({policy,user,languageCode,audioOnly}){
      const preferences=usePersonalPreferences(user,policy,true);
      return <KGPreferenceContext.Provider value={preferences}>
        <div className="bg-jade-700 text-white p-4 flex items-center justify-between">
          <span>Fictional learner preferences</span>{user&&<AudioControls/>}
        </div>
        <PreferenceRecoveryPanel flow={preferences}/>
        {!audioOnly&&user&&<TypingView key={user.id+':'+languageCode}
          topics={[{id:'food',translation:{title_native:'Food'}}]} vocabulary={fixtureWords}
          languageCode={languageCode} user={user} meaningName="English" accessPolicy={policy}/>}
      </KGPreferenceContext.Provider>;
    }
    function PronunciationFixture({user,languageCode}){
      const [index,setIndex]=useState(0);
      const sentence=window.__kgF1Initial?.pronunciationSentence;
      const target=sentence?window.__kgF1.snapshot().tables.kg_chart_sentences[index]:fixtureWords[index];
      const rows=usePronunciationHistory(user,languageCode);
      return <section aria-label="Pronunciation fixture">
        <div data-pron-history={rows===null?'loading':JSON.stringify(rows.map(row=>row.id))}/>
        <button onClick={()=>setIndex(value=>(value+1)%fixtureWords.length)}>Change fixture target</button>
        <div data-pron-component>
          <PronounceCheck text={sentence?target.native_text:target.translation.native_text}
            lang={languageCode} fontClass="font-body" vocabularyId={sentence?null:target.id}
            sentenceId={sentence?target.id:null} source={sentence?'speak_lines':'word'}
            resource={sentence?sentenceAudioResource(target,languageCode):wordAudioResource(target,languageCode)}
            label="Check fixture pronunciation" onResult={window.__kgF1.pronunciationResult}/>
        </div>
      </section>;
    }
    function QuizFixture() {
      const [shown, setShown] = useState(true);
      const [identity,setIdentity]=useState({user:fixtureUser,languageCode:'my',revision:17,
        policyState:window.__kgF1Initial?.policyState||'restricted'});
      useEffect(()=>{
        window.__kgF1.changeScope=patch=>{
          if(patch.logout)window.__kgF1.setOwner(null);
          else if(patch.ownerId)window.__kgF1.setOwner(patch.ownerId);
          if(patch.revision!==undefined)window.__kgF1.levelRevision(patch.revision);
          if(patch.policyState)window.__kgF1.setAccessMode(patch.policyState);
          setIdentity(old=>({user:patch.logout?null:patch.ownerId?{...fixtureUser,...old.user,id:patch.ownerId}:old.user,
            languageCode:patch.languageCode||old.languageCode,revision:patch.revision??old.revision,
            policyState:patch.policyState||old.policyState}));
        };
        return()=>{delete window.__kgF1.changeScope;};
      },[]);
      const kind = new URLSearchParams(location.search).get('kind') || 'word';
      const restricted = new URLSearchParams(location.search).get('restricted') === 'yes';
      const scope = restricted ? {ownerId:identity.user?.id, policy:{state:identity.policyState, revision:kind==='path'?window.__kgF1.snapshot().pathRevision:identity.revision}} : null;
      return <AuthContext.Provider value={{ user: identity.user }}>
        <KGMediaScopeContext.Provider value={scope}>
        <RulesContext.Provider value={fixtureRules}>
          <PrivateLessonsContext.Provider value={fixturePrivate}>
            <div aria-label="Fixture navigation" data-fixture-owner={identity.user?.id}
              data-fixture-language={identity.languageCode} data-fixture-revision={identity.revision}>
              <button onClick={() => setShown(false)}>Leave quiz view</button>
              <button onClick={() => setShown(true)}>Reopen quiz view</button>
            </div>
            {(kind.startsWith('flags')||kind==='rating-flags')&&<FlagRecoveryPanel user={identity.user}
              languageCode={identity.languageCode} policy={scope?.policy}/>}
            {kind==='pronunciation'&&<PronunciationRecoveryPanel languageCode={identity.languageCode}/>}
            {shown ? kind === 'word'
              ? <WordQuizView key={identity.user?.id+':'+identity.languageCode} topics={[{ id: 'food', icon: '🍎', translation: { title_native: 'Food' } }]}
                  vocabulary={fixtureWords} poolVocabulary={fixtureWords} ratings={{}}
                  onRate={window.__kgF1.rate} languageCode={identity.languageCode} user={identity.user}
                  onSessionSaved={window.__kgF1.callback} meaningName="English" />
              : kind === 'typing' ? <TypingView topics={[{id:'food',translation:{title_native:'Food'}}]}
                  vocabulary={fixtureWords} languageCode="my" user={fixtureUser} meaningName="English" accessPolicy={scope?.policy} />
              : kind === 'speaking' ? <SpeakView languageCode="my" user={fixtureUser} meaningName="English"
                  sentenceAccess={fixtureSentenceAccess} />
              : kind === 'colour' ? <ColourQuizView languageCode="my" user={fixtureUser} />
              : ['ratings','rating-cards','rating-chart','rating-flags'].includes(kind) ? <RatingFixture policy={scope?.policy}
                  cards={kind==='rating-cards'} chart={kind==='rating-chart'||kind==='rating-flags'} languageCode={identity.languageCode} user={identity.user}/>
              : kind === 'path' ? <PathFixture policy={scope?.policy}/>
              : kind === 'pronunciation' ? <PronunciationFixture user={identity.user} languageCode={identity.languageCode}/>
              : kind.startsWith('preferences') ? <PreferenceFixture policy={scope?.policy} user={identity.user}
                  languageCode={identity.languageCode} audioOnly={kind==='preferences-audio'}/>
              : kind==='flags-chart' ? <ChartView topic={{id:'food',icon:'🍎',translation:{title_native:'Food'}}}
                  vocabulary={window.__kgF1.flagWords} ratings={{}} onRate={window.__kgF1.rate}
                  languageCode={identity.languageCode} showEnglish onToggleEnglish={()=>{}} meaningName="English"/>
              : kind==='flags-colour' ? <ColourQuizView languageCode={identity.languageCode} user={identity.user}/>
              : kind==='flags-sentence' ? <SentenceQuizView languageCode={identity.languageCode} user={identity.user}
                  meaningName="English" sentenceAccess={fixtureSentenceAccess} onSessionSaved={window.__kgF1.callback}/>
              : <SentenceQuizView languageCode="my" user={fixtureUser} meaningName="English"
                  sentenceAccess={fixtureSentenceAccess} onSessionSaved={window.__kgF1.callback} />
              : <p>Outside quiz</p>}
          </PrivateLessonsContext.Provider>
        </RulesContext.Provider>
        </KGMediaScopeContext.Provider>
      </AuthContext.Provider>;
    }
    ReactDOM.createRoot(document.getElementById('root')).render(<QuizFixture />);
`;
const {code} = await transform(script.replace(clientSource, 'const supabase = window.__fakeClient;')
  .replace(mountSource, harness), {loader: 'jsx', target: 'es2022', format: 'iife'});
// Compile the complete canonical App without injecting AuthContext. This
// historical F1/R1 suite exercises the legacy and historical U3C1 routes,
// not the separate OL2 Chart controller (covered by its own browser suites).
// Restore only the Chart source gate in this disposable fixture; retain the
// original auth, recovery, quiz and restricted-route assertions unchanged.
const releasedChartGate = 'const KG_OL2_ONLINE_CHART_ENABLED = true;';
const inactiveChartGate = 'const KG_OL2_ONLINE_CHART_ENABLED = false;';
if (!process.env.KG_UI_SOURCE) {
  assert.equal(script.split(releasedChartGate).length, 2, 'Current source has the reviewed Chart release gate enabled');
}
const authSource = script.replace(releasedChartGate, inactiveChartGate)
  .replace(clientSource, 'const supabase = window.__fakeClient;')
  .replace('const U3C1_SCOPED_UI_ENABLED = false;', "const U3C1_SCOPED_UI_ENABLED = new URLSearchParams(location.search).get('restricted') === 'yes';")
  .replace(mountSource, "const authRoot = ReactDOM.createRoot(document.getElementById('root')); authRoot.render(<App />); window.__kgUnmount = () => authRoot.unmount();");
assert.notEqual(authSource,script);
const {code:authCode} = await transform(authSource,{loader:'jsx',target:'es2022',format:'iife'});
const assets = new Map([
  ['/react.js', await readFile('node_modules/react/umd/react.development.js')],
  ['/react-dom.js', await readFile('node_modules/react-dom/umd/react-dom.development.js')],
  ['/fixture.js', `(${installFakeClient.toString()})();`],
  ['/app.js', code],
  ['/auth-app.js', authCode],
  ['/app.css', canonicalStyles],
]);
for (const filename of ['kg-shared.js', 'kg-learner-access.js', 'kg-sentence-access.js', 'kg-quiz-save.js', 'kg-pronunciation.js']) {
  assets.set('/' + filename, await readFile(filename==='kg-quiz-save.js'&&process.env.KG_UI_HELPER_SOURCE
    ?process.env.KG_UI_HELPER_SOURCE:'js/' + filename));
}
assets.set('/kg-audio.js',await readFile('js/kg-audio.js'));
const html = (actualAudio,authRoute) => '<!doctype html><html><head><meta charset="UTF-8"><title>Isolated F1 UI fixture</title>' +
  '<link rel="stylesheet" href="/app.css"></head><body><div id="root"></div>' +
  [...assets.keys()].filter(path => path.endsWith('.js') && path !== '/app.js' && path !== '/auth-app.js'&&(path!=='/kg-audio.js'||actualAudio)).map(path => `<script src="${path}"></script>`).join('') +
  '<script src="' + (authRoute ? '/auth-app.js' : '/app.js') + '"></script></body></html>';
const server = createServer((req, res) => {
  const url=new URL(req.url,'http://127.0.0.1'),path=url.pathname;
  const content = path === '/' ? html(url.searchParams.get('kind')?.startsWith('preferences'),url.searchParams.get('kind')==='auth') : assets.get(path);
  if (content === undefined) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, {'content-type': path === '/' ? 'text/html; charset=utf-8' : path.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8', 'cache-control': 'no-store'});
  res.end(content);
});

if (process.env.CI) {
  assert.deepEqual((await readdir('/sys/class/net')).sort(), ['lo'], 'CI browser fixture requires Docker --network none');
}
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
let passed = 0;
const sessions = 'kg_chart_quiz_sessions', answers = 'kg_chart_quiz_answers';
async function scenario(name, kind, run, restricted = false, initial = null) {
  if(process.env.KG_UI_SCENARIO&&!name.includes(process.env.KG_UI_SCENARIO))return;
  const context = await browser.newContext({serviceWorkers: 'block'});
  if(initial)await context.addInitScript(value=>{window.__kgF1Initial=value;},initial);
  // Route applies to the whole disposable context. Only this local server may
  // receive requests; canonical converter startup requests are aborted.
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort('blockedbyclient'));
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(`${origin}/?kind=${kind}${restricted ? '&restricted=yes' : ''}`, {waitUntil: 'load'});
    if(kind==='auth') { /* The test controls initial session and approval replies. */ }
    else if (kind==='typing') await page.getByRole('button', {name:'Start',exact:true}).waitFor();
    else if (kind==='speaking') await page.getByRole('button', {name:/Whole paragraph/}).waitFor();
    else if(['ratings','rating-cards','rating-chart','rating-flags'].includes(kind))await page.locator('[data-ratings-loaded="yes"]').waitFor({state:'attached'});
    else if(kind==='path')await page.locator('[data-path-ready="yes"]').waitFor({state:'attached'});
    else if(kind==='pronunciation')await page.getByRole('button',{name:'Check fixture pronunciation',exact:true}).waitFor();
    else if(kind.startsWith('preferences')){
      if(initial?.policyState==='legacy')await page.getByRole('button',{name:'Change audio voice',exact:true}).waitFor();
      else await page.getByRole('region',{name:'Personal preferences'}).waitFor();
    }
    else if(kind==='flags-chart')await page.locator('#chart-card-22000000-0000-4000-8000-000000000001').waitFor();
    else if(kind==='word'&&restricted&&initial?.policyState!=='legacy')await page.getByRole('region',{name:'Difficulty status'}).waitFor();
    else await page.getByRole('button', {name: /^Start Quiz/}).waitFor();
    await run(page);
    if(restricted&&['sentence','typing','speaking','colour'].includes(kind))
      assert.equal((await snapshot(page)).levelRequests.length,0,'Non-MCQ consumers must not read or mutate word difficulty');
    assert.deepEqual(errors, [], 'No uncaught errors in rendered canonical quiz');
    passed++;
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}: ${error.message}`);
    console.error((await page.locator('body').innerText()).slice(0, 2200));
    throw error;
  } finally { await context.close(); }
}
const snapshot = page => page.evaluate(() => window.__kgF1.snapshot());
const pronunciationPanel=page=>page.locator('[data-pron-recovery]');
const pronunciationComponent=page=>page.locator('[data-pron-component]');
const pendingPronunciation=page=>page.evaluate(()=>Object.keys(localStorage)
  .filter(key=>key.startsWith(window.KGPronunciation.storagePrefix))
  .map(key=>JSON.parse(localStorage.getItem(key))));
const pronunciationMarkers=page=>page.evaluate(()=>Object.keys(localStorage)
  .filter(key=>key.startsWith(window.KGPronunciation.completePrefix)||key.startsWith(window.KGPronunciation.discardPrefix))
  .map(key=>JSON.parse(localStorage.getItem(key))));
async function recordPronunciation(page){
  await pronunciationComponent(page).getByRole('button',{name:'Check fixture pronunciation',exact:true}).click();
  await pronunciationComponent(page).getByRole('button',{name:/^Stop ·/}).click();
}
async function pronunciationSettled(page){
  await pronunciationComponent(page).getByRole('button',{name:'Checking…',exact:true}).waitFor({state:'hidden'});
  const panel=pronunciationPanel(page);
  if(await panel.count())await panel.locator('button:disabled').filter({hasText:'Remove local recording'}).waitFor({state:'hidden'});
}
function assertPronunciationOnly(db){
  assert.deepEqual(db.requests,[],'Pronunciation cannot directly write quiz, progress or history rows');
  assert.equal(db.levelRequests.length,0);assert.equal(db.ratingRequests.length,0);
  assert.equal(db.preferenceRequests.length,0);assert.equal(db.flagRequests.length,0);
  assert.equal(db.tables.kg_chart_quiz_sessions.length,0);assert.equal(db.tables.kg_chart_quiz_answers.length,0);
}
const flagRpc='kg_chart_f2_submit_flags';
const flagDialog=(page,batch=false)=>page.getByRole('dialog',{name:batch?'Batch flags for review':'Flag for review',exact:true});
const flagRecovery=page=>page.getByRole('region',{name:'Flag recovery',exact:true});
const pendingFlags=page=>page.evaluate(()=>Object.keys(localStorage)
  .filter(key=>key.startsWith('kg-chart-flag-recovery-v1:'))
  .map(key=>JSON.parse(localStorage.getItem(key))));
async function openWordFlag(page,index=0){
  await page.locator('#chart-card-22000000-0000-4000-8000-'+String(index+1).padStart(12,'0'))
    .locator('img').click();
  await page.getByTitle('Report an issue',{exact:true}).click();
  await flagDialog(page).waitFor();
  return flagDialog(page);
}
async function openBatchFlags(page){
  await page.getByRole('button',{name:'🚩 Flag Mode',exact:true}).click();
  await page.getByRole('button',{name:'Select All',exact:true}).click();
  await page.getByRole('button',{name:'Submit Flags →',exact:true}).click();
  const dialog=flagDialog(page,true);await dialog.waitFor();
  await dialog.getByRole('button',{name:/Needs Review \/ Unsure/}).click();
  await dialog.locator('textarea').fill('Original batch notes — စမ်းသပ်');
  return dialog;
}
async function flagDownload(page,button){
  const downloadReady=page.waitForEvent('download');
  await button.click();
  const download=await downloadReady,path=await download.path();
  assert.ok(path,'The original authored flag work must be exportable');
  return JSON.parse(await readFile(path,'utf8'));
}
function assertFlagOnlyRpc(db){
  assert.equal(db.requests.filter(request=>request.table==='kg_chart_flags').length,0,
    'Restricted reports must never use direct inserts or schema compatibility fallback');
}
const preferenceReadRpc='kg_chart_f2_my_preferences';
const preferencePatchRpc='kg_chart_f2_patch_preferences';
const preferenceRegion=page=>page.getByRole('region',{name:'Personal preferences'});
const audioVoice=page=>page.getByRole('button',{name:'Change audio voice',exact:true});
const audioMute=page=>page.getByRole('button',{name:'Toggle automatic audio',exact:true});
const preferenceCalls=(db,name)=>db.preferenceRequests.filter(request=>request.name===name);
const pendingPreferences=page=>page.evaluate(()=>Object.keys(localStorage)
  .filter(key=>key.startsWith(window.KGPreferenceSave.storagePrefix))
  .map(key=>JSON.parse(localStorage.getItem(key))));
async function preferencesReady(page,voice='f',muted=false){
  await preferenceRegion(page).getByText('Personal preferences verified.',{exact:true}).waitFor();
  assert.equal(await audioVoice(page).getAttribute('title'),`Voice: ${voice==='f'?'female':'male'} (tap to switch)`);
  assert.equal(await audioMute(page).getAttribute('title'),muted?'Auto-play off (🔊 buttons still work)':'Auto-play on');
}
async function finishPreferenceTyping(page,{afterStart,delay=1250}={}){
  await page.getByRole('button',{name:'Start',exact:true}).click();
  await afterStart?.();
  const copyPrompt=page.locator('[aria-label^="Native "]');
  const text=await copyPrompt.count()?await copyPrompt.getAttribute('aria-label'):
    'Native '+(await page.getByText(/^Word [0-3]$/).first().textContent()).trim().slice(-1);
  await page.getByRole('textbox',{name:'Type here'}).fill(text);
  // A real, short elapsed interval keeps CPM finite and exercises the actual
  // run clock; no saved metric is injected into the component.
  await page.waitForTimeout(delay);
  await page.getByRole('button',{name:'← Back',exact:true}).click();
  await page.getByText('✓ Results saved',{exact:true}).waitFor();
}
const levelStateRpc='kg_chart_f2_level_state';
const levelSelectRpc='kg_chart_f2_select_difficulty';
const levelCheckRpc='kg_chart_f2_check_level_up';
const levelRegion=page=>page.getByRole('region',{name:'Difficulty status'});
const levelChoice=(page,name)=>page.getByRole('button',{name:new RegExp(name+'$')});
const wordStart=page=>page.getByRole('button',{name:/^(Start Quiz|Verifying your level|Loading your level|Difficulty unavailable)/});
const levelCalls=(db,name)=>db.levelRequests.filter(request=>request.name===name);
async function verifiedLevel(page,selected='Easy',unlocked=selected){
  await levelRegion(page).getByText(`Current difficulty: ${selected} · available through ${unlocked}.`,{exact:true}).waitFor();
  await levelRegion(page).getByRole('button',{name:'Refresh difficulty',exact:true}).click({trial:true});
}
async function completeCorrectWord(page,afterStart,started=false){
  if(!started)await page.getByRole('button',{name:/^Start Quiz/}).click();
  await afterStart?.();
  for(let index=0;index<4;index++){
    await page.locator('button').filter({has:page.locator('img')}).first().click({trial:true});
    const native=(await page.getByText(/^Native [0-3]$/).first().textContent()).trim();
    await page.getByRole('button',{name:new RegExp('Word '+native.slice(-1)+'$')}).click();
    await page.getByText('✅ Correct!',{exact:true}).waitFor();
    await page.getByRole('button',{name:index===3?/^See Results/:/^Next Question/}).click();
  }
  await page.getByText('Quiz Completed!',{exact:true}).waitFor();
}
async function complete(page, kind, afterAnswer) {
  await page.getByRole('button', {name: /^Start Quiz/}).click();
  for (let index = 0; index < 4; index++) {
    const choice = kind === 'word' ? page.locator('button').filter({has: page.locator('img')}).first()
      : page.getByRole('button', {name: /Meaning [0-3]/}).first();
    await choice.click();
    await afterAnswer?.(page, index);
    await page.getByRole('button', {name: index === 3 ? /^See Results/ : kind === 'word' ? /^Next Question/ : /^Next →/}).click();
  }
  await page.getByText(kind === 'word' ? 'Quiz Completed!' : 'Sentence Quiz Completed!', {exact: true}).waitFor();
}
async function unsaved(page, blocked = false) {
  await page.getByRole('alert').filter({hasText: blocked ? 'Saving is blocked' : 'Not saved yet'}).waitFor();
  assert.equal(await page.getByText('✓ Results saved', {exact: true}).count(), 0);
  const db = await snapshot(page);
  assert.equal(db.callbacks, 0, 'No saved-session progress callback before required writes');
  assert.equal(db.levelCalls, 0, 'No level RPC before required writes');
  assert.equal(db.ratingCalls, 0, 'No automatic rating before required writes');
  return db;
}
async function saved(page, kind, queued = false) {
  await page.getByText(queued ? '✓ Saved on this device. Check Settings for sync status.' : '✓ Results saved', {exact: true}).waitFor();
  await page.waitForFunction(() => window.__kgF1.snapshot().callbacks === 1);
  if (kind === 'word') await page.waitForFunction(() => window.__kgF1.snapshot().levelCalls === 1);
  const db = await snapshot(page);
  assert.equal(db.tables[sessions].length, 1);
  assert.equal(db.tables[answers].length, 4);
  assert.equal(new Set(db.tables[answers].map(row => row.id)).size, 4);
  assert.ok(db.tables[answers].every(row => row.session_id === db.tables[sessions][0].id));
  assert.equal(db.callbacks, 1);
  assert.equal(db.levelCalls, kind === 'word' ? 1 : 0);
  const recovery = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('kg-chart-quiz-recovery-v1:')));
  assert.equal(recovery.length, 0);
  if (queued) assert.equal(await page.getByText('✓ Results saved', {exact: true}).count(), 0);
  return db;
}

try {
  browser = await chromium.launch({headless: true,
    ...(process.env.KG_CHROMIUM_EXECUTABLE ? {executablePath: process.env.KG_CHROMIUM_EXECUTABLE} : {}),
    args: ['--no-sandbox']});

  // R1: wait for specific captured replies rather than substituting an injected
  // AuthContext or racing arbitrary sleeps.
  const held=async(page,kind,ownerId=null,exclude=null)=>{
    const h=await page.waitForFunction(({kind,ownerId,exclude})=>window.__kgAuth.requests().find(r=>
      r.kind===kind&&r.held&&!r.released&&(!ownerId||r.owner===ownerId)&&r.id!==exclude),{kind,ownerId,exclude});
    const row=await h.jsonValue();await h.dispose();return row;
  };
  const emit=(page,id,type)=>page.evaluate(({id,type})=>window.__kgAuth.emit(id,type),{id,type});
  const hold=(page,kind)=>page.evaluate(kind=>window.__kgAuth.hold(kind),kind);
  const releaseAuth=async(page,row,override)=>{
    await page.evaluate(({id,override})=>window.__kgAuth.release(id,override),{id:row.id,override});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  };
  const authA='11000000-0000-4000-8000-000000000001',authB='11000000-0000-4000-8000-000000000002';
  const header=page=>page.getByRole('heading',{name:'KG Vocabulary Chart'});
  const welcome=page=>page.getByRole('heading',{name:'Welcome Back'});
  const ratingDownload=page=>page.getByRole('button',{name:'Download pending rating',exact:true});
  const completionDownload=page=>page.getByRole('button',{name:'Download pending completion',exact:true});
  const noRecovery=async page=>{
    assert.equal(await ratingDownload(page).count(),0);
    assert.equal(await completionDownload(page).count(),0);
    assert.equal(await page.getByText(/original completion pending/).count(),0);
  };
  const ownerIs=async(page,email)=>{
    await header(page).waitFor();
    const menu=page.getByRole('button',{name:'👤',exact:true});
    await menu.click();await page.getByText(email,{exact:true}).waitFor();await menu.click();
  };
  const noSignout=async page=>assert.equal(await page.evaluate(()=>window.__kgAuth.signouts()),0);
  const noMutations=async page=>{
    const db=await snapshot(page);
    assert.equal(db.requests.length,0);
    assert.equal(db.ratingRequests.filter(r=>r.name==='kg_chart_f2_save_progress').length,0);
    assert.equal(db.pathRequests.filter(r=>r.name==='kg_chart_f2_complete_topic').length,0);
    assert.equal(db.preferenceRequests.filter(r=>r.name==='kg_chart_f2_patch_preferences').length,0);
  };
  const retained=async(page,original)=>{
    assert.deepEqual(await page.evaluate(()=>window.__kgAuth.pending()),{rating:[original.rating],completion:[original.completion]});
  };

  await scenario('R1 late approval after sign-out cannot open the real App','auth',async page=>{
    const first=await held(page,'approval',authA);
    await emit(page,null);await welcome(page).waitFor();
    await releaseAuth(page,first);
    await welcome(page).waitFor();assert.equal(await header(page).count(),0);
    await noRecovery(page);await noSignout(page);
  },true,{authHolds:['approval']});

  for(const approved of [true,false])await scenario('R1 stale A '+(approved?'approval':'denial')+' cannot replace or sign out B','auth',async page=>{
    const first=await held(page,'approval',authA);
    const original=await page.evaluate(()=>window.__kgAuth.seed());
    await emit(page,authB);await ownerIs(page,'b@example.invalid');await noRecovery(page);
    await releaseAuth(page,first,{data:approved,error:null});
    await ownerIs(page,'b@example.invalid');await noRecovery(page);await noSignout(page);
    await retained(page,original);await noMutations(page);
  },true,{authHolds:['approval']});

  await scenario('R1 A to B to A requires the newest approval generation','auth',async page=>{
    const old=await held(page,'approval',authA);
    await emit(page,authB);await ownerIs(page,'b@example.invalid');
    await hold(page,'approval');await emit(page,authA);
    const next=await held(page,'approval',authA,old.id);
    await releaseAuth(page,old);assert.equal(await header(page).count(),0);
    await releaseAuth(page,next);await ownerIs(page,'a@example.invalid');await noSignout(page);
  },true,{authHolds:['approval']});

  await scenario('R1 same-owner token event invalidates pending approval','auth',async page=>{
    const old=await held(page,'approval',authA);
    await hold(page,'approval');await emit(page,authA,'TOKEN_REFRESHED');
    const next=await held(page,'approval',authA,old.id);
    await releaseAuth(page,old,{data:false,error:null});await noSignout(page);
    assert.equal(await header(page).count(),0);
    await releaseAuth(page,next);await ownerIs(page,'a@example.invalid');
  },true,{authHolds:['approval']});

  for(const target of [authB,null])await scenario('R1 delayed initial session loses to '+(target?'B login':'sign-out'),'auth',async page=>{
    const initial=await held(page,'session',authA);
    await emit(page,target);
    if(target)await ownerIs(page,'b@example.invalid');else await welcome(page).waitFor();
    await releaseAuth(page,initial);
    if(target)await ownerIs(page,'b@example.invalid');else {
      await welcome(page).waitFor();assert.equal(await header(page).count(),0);
    }
    await noRecovery(page);await noSignout(page);
  },true,{authHolds:['session']});

  await scenario('R1 current denial still signs out its own account','auth',async page=>{
    const first=await held(page,'approval',authA);
    await releaseAuth(page,first,{data:false,error:null});
    await welcome(page).waitFor();await page.getByText(/isn't approved for KG Chart/).waitFor();
    assert.equal(await page.evaluate(()=>window.__kgAuth.signouts()),1);
    assert.equal(await header(page).count(),0);
  },true,{authHolds:['approval']});

  await scenario('R1 access reply after owner change stays isolated; original downloads return with A','auth',async page=>{
    const first=await held(page,'access',authA);
    const original=await page.evaluate(()=>window.__kgAuth.seed());
    await emit(page,authB);await ownerIs(page,'b@example.invalid');await noRecovery(page);
    await releaseAuth(page,first);await ownerIs(page,'b@example.invalid');await noRecovery(page);
    await retained(page,original);
    await emit(page,authA);await ownerIs(page,'a@example.invalid');
    for(const [button,event] of [[ratingDownload(page),original.rating],[completionDownload(page),original.completion]]){
      await button.waitFor();
      const downloaded=page.waitForEvent('download');await button.click();
      assert.deepEqual(JSON.parse(await readFile(await (await downloaded).path(),'utf8')),event);
    }
    await page.getByRole('button',{name:'👤',exact:true}).click();
    await page.getByRole('button',{name:'Sign Out',exact:true}).click();
    await welcome(page).waitFor();await noRecovery(page);await retained(page,original);
    assert.equal(await page.evaluate(()=>window.__kgAuth.signouts()),1);
    await emit(page,authA);await ratingDownload(page).waitFor();await completionDownload(page).waitFor();
    await retained(page,original);await noMutations(page);
  },true,{authHolds:['access']});

  await scenario('R1 current session must match access reply even before auth event arrives','auth',async page=>{
    const first=await held(page,'access',authA);
    const original=await page.evaluate(()=>window.__kgAuth.seed());
    await page.evaluate(id=>window.__kgAuth.silent(id),authB);
    await releaseAuth(page,first);
    await page.getByText('Learning access unavailable',{exact:true}).waitFor();
    await noRecovery(page);assert.equal(await header(page).count(),0);
    await emit(page,authB);await ownerIs(page,'b@example.invalid');
    await noRecovery(page);await retained(page,original);await noMutations(page);
  },true,{authHolds:['access']});

  await scenario('R1 A to B to A cannot adopt an earlier A access snapshot','auth',async page=>{
    const first=await held(page,'access',authA);
    const original=await page.evaluate(()=>window.__kgAuth.seed());
    await emit(page,authB);await ownerIs(page,'b@example.invalid');
    await hold(page,'access');await emit(page,authA);
    const next=await held(page,'access',authA,first.id);
    await releaseAuth(page,first);await noRecovery(page);assert.equal(await header(page).count(),0);
    await releaseAuth(page,next);await ratingDownload(page).waitFor();await completionDownload(page).waitFor();
    await ownerIs(page,'a@example.invalid');await retained(page,original);await noMutations(page);
  },true,{authHolds:['access']});

  await scenario('R1 unmount invalidates deferred callbacks and stale denials','auth',async page=>{
    const first=await held(page,'approval',authA);
    await page.evaluate(()=>{window.__kgAuth.emit(window.__kgAuth.b);window.__kgUnmount();});
    await releaseAuth(page,first,{data:false,error:null});
    await noSignout(page);
    assert.equal(await page.evaluate(()=>window.__kgAuth.subscribers()),0);
    assert.equal(await page.evaluate(()=>window.__kgAuth.requests().filter(r=>r.kind==='approval').length),1);
    assert.equal(await page.locator('#root').innerText(),'');
  },true,{authHolds:['approval']});

  await scenario('R1 activation-off real App keeps legacy route without access snapshot RPC','auth',async page=>{
    await ownerIs(page,'a@example.invalid');
    assert.equal(await page.evaluate(()=>window.__kgAuth.requests().filter(r=>r.kind==='access').length),0);
    await emit(page,authA,'TOKEN_REFRESHED');await ownerIs(page,'a@example.invalid');
    assert.equal(await page.evaluate(()=>window.__kgAuth.requests().filter(r=>r.kind==='approval').length),1);
    await noRecovery(page);
  },false,{authHolds:[]});


  // R4A: actual AuthProvider/AuthGate/AppContent with held access and
  // dependent read replies. No component state or authorization is injected.
  const r4aInitial=mode=>({r4aMode:mode,local:{kg_chart_view:'quiz',kg_chart_quiz_mode:mode,
    ...(mode==='typing'?{kg_chart_typing:{mode:'copy',source:'words',duration:60,topicId:'all',languageCode:'my'}}:{})}});
  const r4aPending=page=>page.evaluate(()=>Object.fromEntries(
    Object.keys(localStorage).filter(k=>/^kg-chart-(quiz|timed-quiz|colour-quiz|rating|completion|preference|flag)-recovery-v1:/.test(k))
      .sort().map(k=>[k,localStorage.getItem(k)])));
  const r4aMedia=page=>page.evaluate(()=>window.__kgF1.mediaCalls());
  const r4aNoMutations=async page=>{
    await noMutations(page);
    const db=await snapshot(page);
    assert.equal(db.flagRequests.length,0,'No flag submission during verification');
    assert.equal(db.levelRequests.filter(r=>r.name!==levelStateRpc).length,0,'No difficulty mutation during verification');
  };
  const r4aRefresh=async(page,trigger,exclude=null)=>{
    await hold(page,'access');
    if(trigger==='token')await emit(page,authA,'TOKEN_REFRESHED');
    else await page.evaluate(type=>window.dispatchEvent(new Event(type)),trigger);
    return held(page,'access',authA,exclude);
  };
  const r4aStart=async(page,mode)=>{
    if(mode==='words'){
      await verifiedLevel(page);
      await page.getByRole('button',{name:/^Start Quiz/}).click();
      const prompt=page.getByText(/^Native [0-3]$/).first();
      await prompt.waitFor();
      const native=(await prompt.textContent()).trim();
      const selected=page.getByRole('button',{name:new RegExp('Word '+native.slice(-1)+'$')});
      await selected.click();
      await page.getByText('✅ Correct!',{exact:true}).waitFor();
      return {mode,native,selectedClass:await selected.getAttribute('class'),original:await r4aPending(page)};
    }
    await page.getByText('Personal preferences verified.',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Start',exact:true}).click();
    const input=page.getByRole('textbox',{name:'Type here'});
    const native=await page.locator('[aria-label^="Native "]').getAttribute('aria-label');
    await input.fill(native);
    await input.fill('Nat');
    assert.equal(await input.inputValue(),'Nat');
    const original=await r4aPending(page);
    assert.equal(Object.keys(original).length,1,'An actual completed word captures the typing session identity');
    return {mode,native,original};
  };
  const r4aHidden=async(page,mode)=>{
    assert.equal(await (mode==='typing'?page.getByRole('textbox',{name:'Type here'}):
      page.getByText('✅ Correct!',{exact:true})).isVisible(),false,'Captured study content stays inaccessible while unverified');
    assert.equal(await page.getByRole('button',{name:'← Back',exact:true}).isVisible(),false);
  };
  const r4aBlocked=async(page,captured)=>{
    await page.getByText('Verifying learning access...',{exact:true}).waitFor();
    await r4aHidden(page,captured.mode);
    const media=await r4aMedia(page);
    await page.keyboard.press('1');await page.keyboard.press('Enter');await page.keyboard.press('r');
    await page.keyboard.type('X');
    assert.deepEqual(await r4aPending(page),captured.original,'Unverified input cannot rewrite, seal or submit original events');
    assert.deepEqual(await r4aMedia(page),media,'Unverified keyboard input cannot start protected media');
    await r4aNoMutations(page);
  };
  const r4aResumed=async(page,captured)=>{
    if(captured.mode==='words'){
      await page.getByText('✅ Correct!',{exact:true}).waitFor();
      assert.equal((await page.getByText(/^Native [0-3]$/).first().textContent()).trim(),captured.native);
      await page.getByText('1 / 4',{exact:true}).waitFor();
      const selected=page.getByRole('button',{name:new RegExp('Word '+captured.native.slice(-1)+'$')});
      assert.equal(await selected.getAttribute('class'),captured.selectedClass,'The same selected answer and feedback remain');
    }else{
      const input=page.getByRole('textbox',{name:'Type here'});
      await input.waitFor();assert.equal(await input.inputValue(),'Nat');
    }
    assert.deepEqual(await r4aPending(page),captured.original,'Equivalent verification preserves IDs, owners, revisions, values and timestamps');
    await r4aNoMutations(page);
  };
  for(const trigger of ['focus','online','token'])for(const mode of ['words','typing']){
    await scenario('R4A real App retains '+(mode==='words'?'answered MCQ':'unfinished typing')+' on equivalent '+trigger+' refresh','auth',async page=>{
      const captured=await r4aStart(page,mode);
      if(mode==='typing'&&trigger==='focus')await page.locator('input[aria-label="Type here"]').evaluate(el=>
        el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:'Nat'})));
      const reply=await r4aRefresh(page,trigger);
      await r4aBlocked(page,captured);
      if(mode==='typing'&&trigger==='focus')await page.locator('input[aria-label="Type here"]').evaluate(el=>
        el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'Nat'})));
      await releaseAuth(page,reply);
      await r4aResumed(page,captured);
      if(mode==='words'){
        await page.getByRole('button',{name:/^Next Question/}).click();
        await page.getByText('2 / 4',{exact:true}).waitFor();
      }else if(trigger==='focus'){
        // Composition can end while the native input is suspended. The next
        // noncomposing key must use ordinary matching, not a stale IME flag.
        await page.getByRole('textbox',{name:'Type here'}).fill('X');
        await page.getByText('88%',{exact:true}).waitFor();
        assert.deepEqual(await r4aPending(page),captured.original);
      }
    },true,r4aInitial(mode));
  }

  await scenario('R4A real App suspends an active flag portal without losing its editor or quiz draft','auth',async page=>{
    const captured=await r4aStart(page,'words');
    const rootBefore=await page.locator('#root').evaluate(el=>({inert:el.getAttribute('inert'),hidden:el.getAttribute('aria-hidden')}));
    await page.getByTitle('Flag wrong Devanagari, word, picture…',{exact:true}).last().click();
    const editor=page.locator('[data-kg-modal][aria-label="Flag for review"]');
    await editor.waitFor();
    await editor.locator('textarea').fill('Retain this composed report 日本語 မြန်မာ');
    await editor.locator('textarea').evaluate(el=>
      el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:'日本語'})));
    const reply=await r4aRefresh(page,'focus');
    await page.getByText('Verifying learning access...',{exact:true}).waitFor();
    assert.equal(await editor.isVisible(),false,'The portal must be hidden with the suspended protected study tree');
    await page.keyboard.press('Escape');await page.keyboard.press('Enter');await page.keyboard.type('X');
    await editor.locator('textarea').evaluate(el=>
      el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'日本語'})));
    assert.deepEqual(await r4aPending(page),captured.original);
    await r4aNoMutations(page);
    await releaseAuth(page,reply);
    await editor.waitFor();
    assert.equal(await editor.locator('textarea').inputValue(),'Retain this composed report 日本語 မြန်မာ');
    assert.equal(await page.locator('#root').evaluate(el=>el.inert&&el.getAttribute('aria-hidden')==='true'),true);
    await page.keyboard.press('Escape');
    await editor.waitFor({state:'hidden'});
    assert.deepEqual(await page.locator('#root').evaluate(el=>({inert:el.getAttribute('inert'),hidden:el.getAttribute('aria-hidden')})),rootBefore);
    await r4aResumed(page,captured);
  },true,r4aInitial('words'));

  await scenario('R4A real App pauses the MCQ clock and replay media through held verification','auth',async page=>{
    const began=Date.now();await page.clock.setFixedTime(began);
    await verifiedLevel(page,'Normal');
    await page.getByRole('button',{name:/Listen → Image/}).click();
    await page.getByRole('button',{name:/^Start Quiz/}).click();
    await page.getByText('20s',{exact:true}).waitFor();
    await page.keyboard.press('r');
    const media=await r4aMedia(page);
    assert.ok(media.some(call=>call.kind==='play'),'Replay uses the actual media boundary before suspension');
    await page.clock.setFixedTime(began+3000);
    await page.getByText('17s',{exact:true}).waitFor();
    const original=await r4aPending(page);
    const reply=await r4aRefresh(page,'focus');
    await page.getByText('Verifying learning access...',{exact:true}).waitFor();
    await page.keyboard.press('1');await page.keyboard.press('r');
    await page.clock.setFixedTime(began+123000);
    // The real interval continues to tick against fixed Date; an unpaused
    // timeout would record a wrong answer during this held network reply.
    await page.waitForTimeout(250);
    assert.deepEqual(await r4aPending(page),original);
    assert.deepEqual(await r4aMedia(page),media);
    await r4aNoMutations(page);
    await releaseAuth(page,reply);
    await page.getByText('17s',{exact:true}).waitFor();
    await page.getByText('1 / 4',{exact:true}).waitFor();
    await page.clock.setFixedTime(began+125000);
    await page.getByText('15s',{exact:true}).waitFor();
    assert.deepEqual(await r4aPending(page),original,'Only active elapsed time can trigger the original question timeout');
    await page.clock.setFixedTime(began+140000);
    await page.getByText(/Time.s up/).waitFor();
    const draft=Object.values(await r4aPending(page)).map(JSON.parse)[0];
    assert.equal(draft.answers.length,1);assert.equal(draft.answers[0].answer_text,'timeout');
    assert.equal(draft.sealed,false);await r4aNoMutations(page);
  },true,{...r4aInitial('words'),level:{level:2,unlocked:2,version:0}});

  await scenario('R4A real App pauses typing time without resetting or inventing saved elapsed time','auth',async page=>{
    const began=Date.now();await page.clock.setFixedTime(began);
    const captured=await r4aStart(page,'typing');
    await page.clock.setFixedTime(began+3000);
    await page.getByText('57s',{exact:true}).waitFor();
    const reply=await r4aRefresh(page,'online');
    await r4aBlocked(page,captured);
    await page.clock.setFixedTime(began+123000);await page.waitForTimeout(250);
    assert.deepEqual(await r4aPending(page),captured.original);
    await r4aNoMutations(page);
    await releaseAuth(page,reply);await r4aResumed(page,captured);
    await page.getByText('57s',{exact:true}).waitFor();
    await page.clock.setFixedTime(began+125000);
    await page.getByText('55s',{exact:true}).waitFor();
    await page.getByRole('button',{name:'← Back',exact:true}).click();
    await page.getByText('✓ Results saved',{exact:true}).waitFor();
    const db=await snapshot(page),wire=db.requests.filter(r=>r.table==='kg_chart_f2_save_timed_quiz');
    assert.equal(wire.length,1,'Only an explicit finish after reverification submits the captured typing run');
    const original=JSON.parse(Object.values(captured.original)[0]);
    assert.equal(wire[0].args.p_session.id,original.id);
    assert.equal(wire[0].args.p_session.time_spent_seconds,5,'Suspended wall time is excluded from saved elapsed time');
    assert.deepEqual(wire[0].args.p_answers,original.answers);
    assert.equal(db.preferenceRequests.filter(r=>r.name==='kg_chart_f2_patch_preferences').length,0,
      'A captured preference baseline from before verification is retained for explicit exact retry');
    const pending=Object.entries(await r4aPending(page)).filter(([key])=>key.startsWith('kg-chart-preference-recovery-v1:'));
    assert.equal(pending.length,1);
    const preference=JSON.parse(pending[0][1]);
    assert.equal(preference.ownerId,authA);assert.equal(preference.revision,17);assert.equal(preference.expectedVersion,0);
    assert.deepEqual(preference.originalState,{audio_voice:'f',audio_muted:false,typing_best:{'my|copy|words':null}});
    const metric=Object.values(preference.patch.typing_best)[0];
    assert.equal(metric.last,84,'Seven typed characters over five active seconds produce 84 CPM');
    await page.getByRole('button',{name:'Retry exact preference change',exact:true}).click();
    await page.getByText('Preference change confirmed.',{exact:true}).waitFor();
    const patches=(await snapshot(page)).preferenceRequests.filter(r=>r.name==='kg_chart_f2_patch_preferences');
    assert.equal(patches.length,1);
    assert.equal(patches[0].args.p_event_id,preference.eventId);
    assert.equal(patches[0].args.p_expected_version,preference.expectedVersion);
    assert.deepEqual(patches[0].args.p_patch,preference.patch,'Explicit retry preserves the original metric, timestamp and baseline');
  },true,r4aInitial('typing'));

  for(const mode of ['words','typing'])await scenario('R4A real App '+mode+' survives dependent reads that finish after main access','auth',async page=>{
    const captured=await r4aStart(page,mode);
    const kinds=['private','path','preferences',...(mode==='words'?['level']:[])];
    for(const dependency of kinds)await hold(page,dependency);
    const reply=await r4aRefresh(page,'focus');
    await r4aBlocked(page,captured);
    await releaseAuth(page,reply);
    // Each outstanding dependency is released separately. A late loading
    // transition must not recreate the active study tree or discard its draft.
    assert.deepEqual(await r4aPending(page),captured.original);
    for(const kind of kinds){
      const dependency=await held(page,kind,authA);
      assert.deepEqual(await r4aPending(page),captured.original);
      await r4aNoMutations(page);
      await releaseAuth(page,dependency);
      assert.deepEqual(await r4aPending(page),captured.original);
    }
    await r4aResumed(page,captured);
  },true,r4aInitial(mode));

  for(const mode of ['words','typing'])for(const change of ['failure','denial','revision','removed grant']){
    await scenario('R4A real App '+mode+' blocks stale study after '+change,'auth',async page=>{
      const captured=await r4aStart(page,mode),reply=await r4aRefresh(page,'focus');
      await r4aBlocked(page,captured);
      const policy={contract:1,mode:'restricted',revision:change==='revision'?18:17,server_enforced:true,
        languages:change==='denial'?[]:['my'],topics:change==='denial'?[]:[{language_code:'my',topic_id:'food'}],
        features:change==='denial'?[]:change==='removed grant'?['chart']:['chart',mode==='typing'?'quiz.typing':'quiz.words']};
      await releaseAuth(page,reply,change==='failure'?{data:null,error:{message:'Synthetic failed verification'}}:{data:policy,error:null});
      await r4aHidden(page,mode);
      const media=await r4aMedia(page);
      await page.keyboard.press('Enter');await page.keyboard.press('1');await page.keyboard.press('r');
      assert.deepEqual(await r4aPending(page),captured.original,'Changed or unverified scope cannot rebase, seal, replay or remove the captured event');
      assert.deepEqual(await r4aMedia(page),media);
      await r4aNoMutations(page);
      if(change==='failure'||change==='denial'){
        await page.getByRole('button',{name:'Sign out',exact:true}).click();
        await welcome(page).waitFor();
        assert.equal(await page.evaluate(()=>window.__kgAuth.signouts()),1,'The failure screen retains a working sign-out action');
        assert.deepEqual(await r4aPending(page),captured.original);
      }
    },true,r4aInitial(mode));
  }

  for(const mode of ['words','typing'])await scenario('R4A real App '+mode+' rejects changed private visibility after an equivalent main reply','auth',async page=>{
    const captured=await r4aStart(page,mode);
    await hold(page,'private');
    const reply=await r4aRefresh(page,'focus');
    await r4aBlocked(page,captured);
    await releaseAuth(page,reply);
    const dependent=await held(page,'private',authA);
    await releaseAuth(page,dependent,{data:{contract:1,topics:['food'],groups:[]},error:null});
    await page.getByRole('heading',{name:'No permitted topics',exact:true}).waitFor();
    await r4aHidden(page,mode);
    await page.keyboard.press('Enter');await page.keyboard.press('1');
    assert.deepEqual(await r4aPending(page),captured.original,'A dependent visibility change cannot adopt the old protected content or rewrite its work');
    await r4aNoMutations(page);
  },true,r4aInitial(mode));

  for(const [mode,dependency] of [['words','preferences'],['typing','preferences'],['words','level']]){
    await scenario('R4A real App '+mode+' fails closed with a usable exit after '+dependency+' verification fails','auth',async page=>{
      const captured=await r4aStart(page,mode),reply=await r4aRefresh(page,'focus');
      await r4aBlocked(page,captured);
      // Install this hold only after the main reply is known pending, so it
      // belongs to the new dependent scope created by main reverification.
      await hold(page,dependency);
      await releaseAuth(page,reply);
      const dependent=await held(page,dependency,authA);
      await releaseAuth(page,dependent,{data:null,error:{message:'Synthetic dependent verification failure'}});
      await page.getByRole('heading',{name:'Study access unavailable',exact:true}).waitFor();
      await r4aHidden(page,mode);
      await page.keyboard.press('Enter');await page.keyboard.press('1');
      assert.deepEqual(await r4aPending(page),captured.original,'A failed dependent verification cannot authorize, seal or rewrite the captured run');
      await r4aNoMutations(page);
      await page.getByRole('button',{name:'Sign out',exact:true}).click();
      await welcome(page).waitFor();
      assert.equal(await page.evaluate(()=>window.__kgAuth.signouts()),1);
      assert.deepEqual(await r4aPending(page),captured.original);
    },true,r4aInitial(mode));
  }

  await scenario('R4A real App still saves the original answered quiz when navigating normally to Chart','auth',async page=>{
    const captured=await r4aStart(page,'words');
    const draft=JSON.parse(Object.values(captured.original)[0]);
    await page.getByRole('button',{name:/📊\s*Chart/}).click();
    await page.locator('#chart-card-22000000-0000-4000-8000-000000000001').waitFor();
    await page.waitForFunction(()=>window.__kgF1.snapshot().requests.some(r=>r.table==='kg_chart_f2_save_recovery_quiz'));
    await page.waitForFunction(()=>!Object.keys(localStorage).some(key=>key.startsWith('kg-chart-quiz-recovery-v1:')));
    const writes=(await snapshot(page)).requests;
    assert.equal(writes.length,1);
    assert.equal(writes[0].table,'kg_chart_f2_save_recovery_quiz');
    const wireDraft={...draft,sealed:true};delete wireDraft.saveContext;
    assert.deepEqual(writes[0].args.p_draft,wireDraft);
    assert.equal(writes[0].args.p_expected_revision,17);
  },true,r4aInitial('words'));

  await scenario('R4A real App typing recall never publishes a public image fallback during main verification','auth',async page=>{
    const imageRequests=[];
    page.on('request',request=>{if(request.url().includes('r4a-protected-fixture.png'))imageRequests.push(request.url());});
    await page.evaluate(()=>{
      window.__r4aImageSources=[];
      const inspect=node=>{
        const images=node.nodeType===1?[...(node.matches('img[src]')?[node]:[]),...node.querySelectorAll('img[src]')]:[];
        for(const image of images)if(image.getAttribute('src').includes('r4a-protected-fixture.png'))
          window.__r4aImageSources.push(image.getAttribute('src'));
      };
      new MutationObserver(records=>records.forEach(record=>{
        inspect(record.target);record.addedNodes.forEach(inspect);
      })).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['src']});
    });
    await page.getByText('Personal preferences verified.',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Start',exact:true}).click();
    const input=page.getByRole('textbox',{name:'Type here'});
    const meaning=(await page.getByText(/^Word [0-3]$/).first().textContent()).trim();
    await input.fill('Native '+meaning.slice(-1));await input.fill('Nat');
    const captured={mode:'typing',original:await r4aPending(page)};
    assert.equal(Object.keys(captured.original).length,1);
    await page.getByRole('img',{name:'Image unavailable',exact:true}).waitFor();
    const reply=await r4aRefresh(page,'focus');await r4aBlocked(page,captured);
    assert.equal(await page.locator('img[src*="r4a-protected-fixture.png"]').count(),0);
    await releaseAuth(page,reply);await r4aResumed(page,captured);
    assert.deepEqual(await page.evaluate(()=>window.__r4aImageSources),[],
      'Even a transient hidden img must not adopt a public URL when the live media policy becomes null');
    assert.deepEqual(imageRequests,[],'The browser must not request the fake protected asset through a public fallback');
  },true,{...r4aInitial('typing'),r4aImageAsset:true,local:{...r4aInitial('typing').local,
    kg_chart_typing:{mode:'recall',source:'words',duration:60,topicId:'all',languageCode:'my'}}});

  await scenario('R4A activation-off real App keeps an authorized legacy save through a same-owner token event','auth',async page=>{
    await page.getByRole('button',{name:/^Start Quiz/}).click();
    await page.locator('button').filter({has:page.locator('img')}).first().click({trial:true});
    const native=(await page.getByText(/^Native [0-3]$/).first().textContent()).trim();
    await page.getByRole('button',{name:new RegExp('Word '+native.slice(-1)+'$')}).click();
    await page.getByText('✅ Correct!',{exact:true}).waitFor();
    await page.evaluate(table=>window.__kgF1.fault(table,'hold'),sessions);
    await page.getByRole('button',{name:'← Back',exact:true}).click();
    await page.waitForFunction(table=>window.__kgF1.snapshot().requests.some(r=>r.table===table),sessions);
    const original=Object.values(await r4aPending(page)).map(JSON.parse)[0];
    assert.equal(original.sealed,true);
    await emit(page,authA,'TOKEN_REFRESHED');await header(page).waitFor();
    await page.evaluate(()=>window.__kgF1.release());
    await page.waitForFunction(()=>!Object.keys(localStorage).some(key=>key.startsWith('kg-chart-quiz-recovery-v1:')));
    const db=await snapshot(page);
    assert.equal(db.requests.filter(r=>r.table===sessions).length,1);
    assert.equal(db.requests.filter(r=>r.table===answers).length,1);
    assert.deepEqual(db.tables[sessions],[original.session]);
    assert.deepEqual(db.tables[answers],original.answers);
    assert.equal(await page.evaluate(()=>window.__kgAuth.requests().filter(r=>r.kind==='access').length),0,
      'Activation-off behavior must not acquire a permission snapshot or new save gate');
  },false,{...r4aInitial('words'),policyState:'legacy'});

  for(const mode of ['words','typing'])for(const transition of ['sign-out','A to B','A to B to A']){
    await scenario('R4A real App '+mode+' fences captured study and late replies across '+transition,'auth',async page=>{
      const captured=await r4aStart(page,mode),old=await r4aRefresh(page,'focus');
      await r4aBlocked(page,captured);
      let latest;
      if(transition==='sign-out'){
        await emit(page,null);await welcome(page).waitFor();
      }else if(transition==='A to B'){
        await emit(page,authB);await ownerIs(page,'b@example.invalid');
      }else{
        await hold(page,'access');
        await page.evaluate(()=>{window.__kgAuth.emit(window.__kgAuth.b);window.__kgAuth.emit(window.__kgAuth.a);});
        latest=await held(page,'access',authA,old.id);
      }
      await releaseAuth(page,old);
      await r4aHidden(page,mode);
      await page.keyboard.press('Enter');await page.keyboard.press('1');
      assert.deepEqual(await r4aPending(page),captured.original);
      await r4aNoMutations(page);await noSignout(page);
      if(latest){
        await releaseAuth(page,latest);
        await page.getByRole('button',{name:mode==='typing'?'Start':/^Start Quiz/,exact:mode==='typing'}).waitFor();
        await r4aHidden(page,mode);
        assert.deepEqual(await r4aPending(page),captured.original,'A new auth epoch cannot adopt or replay an earlier A run');
        await r4aNoMutations(page);
      }
    },true,r4aInitial(mode));
  }

  for(const mode of ['words','typing'])await scenario('R4A real App '+mode+' ignores an older held access reply after a newer refresh','auth',async page=>{
    const captured=await r4aStart(page,mode),old=await r4aRefresh(page,'focus');
    await r4aBlocked(page,captured);
    const latest=await r4aRefresh(page,'online',old.id);
    await releaseAuth(page,old,{data:null,error:{message:'Obsolete denied response'}});
    await r4aBlocked(page,captured);
    await releaseAuth(page,latest);await r4aResumed(page,captured);
  },true,r4aInitial(mode));

  await scenario('R4A real App fences an earlier quiz save reply and its automatic callbacks during verification','auth',async page=>{
    await verifiedLevel(page);
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_f2_save_recovery_quiz','hold'));
    await page.getByRole('button',{name:/^Start Quiz/}).click();
    for(let index=0;index<4;index++){
      await page.getByText((index+1)+' / 4',{exact:true}).waitFor();
      await page.locator('button').filter({has:page.locator('img')}).first().click({trial:true});
      const native=(await page.getByText(/^Native [0-3]$/).first().textContent()).trim();
      const answer=index===0?(Number(native.slice(-1))+1)%4:Number(native.slice(-1));
      await page.getByRole('button',{name:new RegExp('Word '+answer+'$')}).click();
      await page.getByText(index===0?/^❌ Wrong!/:/^✅ Correct!/).waitFor();
      await page.getByRole('button',{name:index===3?/^See Results/:/^Next Question/}).click();
    }
    await page.getByText('Quiz Completed!',{exact:true}).waitFor();
    await page.waitForFunction(()=>window.__kgF1.snapshot().requests.some(r=>r.table==='kg_chart_f2_save_recovery_quiz'));
    const original=await r4aPending(page);
    assert.equal(Object.keys(original).length,1);
    const draft=JSON.parse(Object.values(original)[0]);
    assert.equal(draft.sealed,true);assert.equal(draft.answers.length,4);
    assert.equal(draft.session.correct_answers,3,'A wrong answer would trigger the actual automatic rating callback if unfenced');
    const writes=async()=>{
      const db=await snapshot(page);
      return {quiz:db.requests,ratings:db.ratingRequests.filter(r=>r.name==='kg_chart_f2_save_progress'),
        levels:db.levelRequests.filter(r=>r.name!==levelStateRpc),
        path:db.pathRequests.filter(r=>r.name==='kg_chart_f2_complete_topic'),
        preferences:db.preferenceRequests.filter(r=>r.name==='kg_chart_f2_patch_preferences'),flags:db.flagRequests};
    };
    const before=await writes(),reply=await r4aRefresh(page,'focus');
    await page.getByText('Verifying learning access...',{exact:true}).waitFor();
    await page.evaluate(()=>window.__kgF1.release());
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.deepEqual(await r4aPending(page),original,'The old response cannot clear recovery while authorization is unresolved');
    assert.deepEqual(await writes(),before,'No automatic difficulty, rating, completion or preference mutation from the obsolete callback');
    await releaseAuth(page,reply);
    await page.getByText('Quiz Completed!',{exact:true}).waitFor();
    assert.deepEqual(await r4aPending(page),original,'Equivalent resumption does not revive or automatically replay the old save attempt');
    assert.deepEqual(await writes(),before);
  },true,r4aInitial('words'));

  // R4B uses the same real AuthProvider/AuthGate/AppContent route. Fictional
  // group replies are held at the RPC boundary; component state stays private.
  const r4bInitial=mode=>({r4bMode:mode,local:{kg_chart_view:'quiz',kg_chart_quiz_mode:mode,
    kg_chart_sentence_quiz:{count:0,type:'sentence_to_meaning'},kg_chart_speak:{my:'Fictional group'}}});
  const r4bMapping=(groups=[{group_name:'Fictional group',topic_id:'food'}],patch={})=>({data:{
    contract:1,mode:'restricted',language_code:'my',server_enforced:true,groups,...patch,
  },error:null});
  const r4bChoice=page=>page.evaluate(()=>({view:localStorage.getItem('kg_chart_view'),mode:localStorage.getItem('kg_chart_quiz_mode')}));
  const r4bStart=async(page,mode)=>{
    await page.getByRole('button',{name:mode==='sentences'?/^💬\s*Sentences$/:/^🗣️\s*Speak$/}).click();
    if(mode==='sentences'){
      await page.getByRole('button',{name:'Start Quiz (4 sentences)',exact:true}).click();
      const native=(await page.getByText(/^Sentence [0-3]$/).first().textContent()).trim();
      const selected=page.getByRole('button',{name:new RegExp('Meaning '+native.slice(-1)+'$')});
      await selected.click();await page.getByText('✅ Correct!',{exact:true}).waitFor();
      return {mode,native,selectedClass:await selected.getAttribute('class'),original:await r4aPending(page),choice:await r4bChoice(page)};
    }
    await page.getByRole('button',{name:/Line by line.*See the meaning/}).click();
    await page.getByRole('button',{name:'Show the line',exact:true}).click();
    await page.getByRole('button',{name:'✓ I said it right',exact:true}).click();
    await page.getByText('Line 2 of 4',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Show the line',exact:true}).click();
    const original=await r4aPending(page);
    assert.equal(Object.keys(original).length,1,'An actual first-line judgment captures the speaking session');
    return {mode,native:'Sentence 1',original,choice:await r4bChoice(page)};
  };
  const r4bHidden=async(page,mode)=>assert.equal(await (mode==='sentences'?
    page.getByText('✅ Correct!',{exact:true}):page.getByText('Line 2 of 4',{exact:true})).isVisible(),false,
    'Unverified sentence/speaking content stays inaccessible');
  const r4bBlocked=async(page,captured)=>{
    assert.deepEqual(await r4bChoice(page),captured.choice,'Temporary group verification preserves intended saved mode and view');
    await page.getByText(/Verifying (learning|sentence) access\.\.\./).waitFor();
    await r4bHidden(page,captured.mode);
    const media=await r4aMedia(page);
    await page.keyboard.press('Enter');await page.keyboard.press('1');await page.keyboard.press('r');
    const retainedButton=page.locator('button').filter({hasText:captured.mode==='sentences'?/^Next →/:/^✓ I said it right$/});
    if(await retainedButton.count())await retainedButton.first().evaluate(button=>button.click());
    assert.deepEqual(await r4aPending(page),captured.original,'Held group verification cannot submit, seal, remove or rewrite captured work');
    assert.deepEqual(await r4bChoice(page),captured.choice,'Temporary group verification preserves intended saved mode and view');
    assert.deepEqual(await r4aMedia(page),media,'Held group verification cannot start new study media');
    await r4aNoMutations(page);
  };
  const r4bResumed=async(page,captured)=>{
    if(captured.mode==='sentences'){
      await page.getByText('✅ Correct!',{exact:true}).waitFor();
      await page.getByText('1 / 4',{exact:true}).waitFor();
      assert.equal((await page.getByText(/^Sentence [0-3]$/).first().textContent()).trim(),captured.native);
      assert.equal(await page.getByRole('button',{name:new RegExp('Meaning '+captured.native.slice(-1)+'$')}).getAttribute('class'),captured.selectedClass);
    }else{
      await page.getByText('Line 2 of 4',{exact:true}).waitFor();
      await page.getByText(captured.native,{exact:true}).waitFor();
      await page.getByRole('button',{name:'✓ I said it right',exact:true}).waitFor();
    }
    assert.deepEqual(await r4aPending(page),captured.original,'Equivalent group mapping preserves exact captured session and answer provenance');
    assert.deepEqual(await r4bChoice(page),captured.choice);
    await r4aNoMutations(page);
  };
  const r4bRefresh=async(page,trigger='focus',holdMain=true)=>{
    await page.evaluate(()=>window.__kgAuth.freeze('groups'));
    if(holdMain)await hold(page,'access');
    if(trigger==='token')await emit(page,authA,'TOKEN_REFRESHED');
    else await page.evaluate(type=>window.dispatchEvent(new Event(type)),trigger);
    return holdMain?held(page,'access',authA):null;
  };
  const r4bLatestGroup=async page=>{
    await held(page,'groups',authA);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const pending=await page.evaluate(()=>window.__kgAuth.requests().filter(r=>r.kind==='groups'&&r.held&&!r.released));
    const latest=pending.at(-1);
    for(const older of pending.slice(0,-1))await releaseAuth(page,older,{data:null,error:{message:'Obsolete group reply'}});
    return latest;
  };
  const r4bRelease=async(page,reply,override)=>{
    await page.evaluate(()=>window.__kgAuth.thaw('groups'));
    await releaseAuth(page,reply,override);
  };


  // F4: real Header and LockedTopicPanel, not a substituted navigation
  // predicate. Only the chosen quiz feature and verified group are granted.
  const f4Initial=(mode,options={})=>({...r4bInitial(mode),f4Locked:true,
    f4Features:['chart','quiz.'+mode],
    local:{...r4bInitial(mode).local,kg_chart_view:'chart',kg_chart_topic:'other',kg_chart_quiz_mode:'words'},
    ...options});
  const f4Quiz=page=>page.locator('header').getByRole('button',{name:/Quiz$/});
  const f4Go=page=>page.getByRole('button',{name:'Go to Quiz →',exact:true});
  const f4Locked=page=>page.getByRole('heading',{name:/Other is locked/});
  const f4Mode=(page,mode)=>page.getByRole('button',{name:mode==='sentences'?/^💬\s*Sentences$/:mode==='speak'?/^🗣️\s*Speak$/:/^🔤\s*Words$/});
  const f4AssertEntered=async(page,mode)=>{
    await f4Mode(page,mode).waitFor();
    await page.waitForFunction(mode=>localStorage.getItem('kg_chart_view')==='"quiz"'&&
      localStorage.getItem('kg_chart_quiz_mode')===JSON.stringify(mode),mode);
    for(const other of ['words','sentences','speak'].filter(other=>other!==mode))
      assert.equal(await f4Mode(page,other).count(),0,'Unassigned quiz mode: '+other);
    for(const label of ['Cards','Progress'])
      assert.equal(await page.locator('header').getByRole('button',{name:new RegExp(label+'$')}).count(),0);
    assert.equal(await f4Locked(page).isVisible(),false);
    if(mode==='sentences')await page.getByRole('button',{name:'Start Quiz (4 sentences)',exact:true}).waitFor();
    else if(mode==='speak')await page.getByRole('button',{name:/Line by line.*See the meaning/}).waitFor();
    await r4aNoMutations(page);
  };
  const f4AssertBlocked=async page=>{
    await f4Locked(page).waitFor();
    assert.equal(await f4Quiz(page).count(),0);
    assert.equal(await f4Go(page).count(),0);
    assert.equal((await r4bChoice(page)).view,'"chart"');
    for(const mode of ['words','sentences','speak'])assert.equal(await f4Mode(page,mode).count(),0);
    await r4aNoMutations(page);
  };
  for(const mode of ['sentences','speak'])for(const entry of ['Header','LockedTopicPanel']){
    await scenario('F4 actual '+entry+' enters '+mode+' with no word grant','auth',async page=>{
      await f4Locked(page).waitFor();
      await f4Quiz(page).waitFor();await f4Go(page).waitFor();
      const before=await r4aPending(page);
      await (entry==='Header'?f4Quiz(page):f4Go(page)).click();
      await f4AssertEntered(page,mode);
      assert.deepEqual(await r4aPending(page),before);
      // Ordinary return to Chart remains available, with the same locked topic.
      await page.locator('header').getByRole('button',{name:/Chart$/}).click();
      await f4Locked(page).waitFor();
      assert.equal((await r4bChoice(page)).view,'"chart"');
    },true,f4Initial(mode));
  }
  for(const mode of ['sentences','speak'])for(const kind of ['failure','empty','malformed','unenforced','wrong language']){
    await scenario('F4 '+mode+' hides both entry points before verification and after '+kind,'auth',async page=>{
      const group=await held(page,'groups',authA);
      await f4AssertBlocked(page);
      const reply=kind==='failure'?{data:null,error:{message:'Fictional group failure'}}:
        kind==='empty'?r4bMapping([]):
        kind==='malformed'?r4bMapping([{group_name:'Fictional group',topic_id:'food',inferred:true}]):
        r4bMapping(undefined,kind==='unenforced'?{server_enforced:false}:{language_code:'ja'});
      await releaseAuth(page,group,reply);
      await f4AssertBlocked(page);
    },true,f4Initial(mode,{authHolds:['groups']}));
  }
  await scenario('F4 verified sentence mapping cannot grant Quiz to a Chart/Cards/Progress learner','auth',async page=>{
    const group=await held(page,'groups',authA);
    await f4AssertBlocked(page);
    await releaseAuth(page,group);
    await f4AssertBlocked(page);
    for(const label of ['Cards','Progress'])
      await page.locator('header').getByRole('button',{name:new RegExp(label+'$')}).waitFor();
  },true,f4Initial('sentences',{f4Features:['chart','cards','progress'],authHolds:['groups']}));
  for(const entry of ['Header','LockedTopicPanel'])await scenario('F4 '+entry+' cannot use an obsolete click during synchronous refresh','auth',async page=>{
    await f4Locked(page).waitFor();
    const button=entry==='Header'?f4Quiz(page):f4Go(page);
    await button.waitFor();
    // Dispatch the real refresh and click the old rendered button in the same
    // task, before relying on React to remove it. No component state is set.
    await button.evaluate(el=>{
      window.__kgAuth.freeze('groups');window.__kgAuth.hold('access');
      window.dispatchEvent(new Event('focus'));el.click();
    });
    const main=await held(page,'access',authA);
    await releaseAuth(page,main);
    const group=await r4bLatestGroup(page);
    await r4bRelease(page,group);
    // Topic loaders may reset the selected topic during main verification.
    // The real Chart-only topic navigation proves the stale click did not
    // enter Quiz. Reselect the actual locked topic through the UI afterwards.
    const lockedTopic=page.locator('button[data-active]').filter({hasText:'Other'});
    await lockedTopic.waitFor();
    await page.waitForFunction(()=>localStorage.getItem('kg_chart_view')==='"chart"');
    assert.equal(await f4Mode(page,'sentences').count(),0,'An obsolete click must not navigate when authority resumes');
    await lockedTopic.click();
    await f4Locked(page).waitFor();
    await (entry==='Header'?f4Quiz(page):f4Go(page)).click();
    await f4AssertEntered(page,'sentences');
  },true,f4Initial('sentences'));
  await scenario('F4 word permission remains navigable when sentence groups are pending and fail','auth',async page=>{
    const group=await held(page,'groups',authA);
    await f4Locked(page).waitFor();
    await f4Quiz(page).click();
    await f4Mode(page,'words').waitFor();
    await releaseAuth(page,group,{data:null,error:{message:'Fictional group failure'}});
    await f4AssertEntered(page,'words');
  },true,f4Initial('sentences',{f4Features:['chart','quiz.words','quiz.sentences'],authHolds:['groups']}));
  await scenario('F4 activation-off legacy Header still opens Quiz','auth',async page=>{
    await f4Locked(page).waitFor();
    await f4Quiz(page).click();
    await f4Mode(page,'words').waitFor();
    await page.waitForFunction(()=>localStorage.getItem('kg_chart_view')==='"quiz"');
    await page.locator('header').getByRole('button',{name:/Chart$/}).click();
    await f4Locked(page).waitFor();
    await r4aNoMutations(page);
  },false,f4Initial('sentences'));


  // R4C: hold real catalog, private and learning-path read boundaries. A
  // topic ID is merely a preference until the current verified path includes it.
  const r4cInitial=(unlocked=false,options={})=>f4Initial('sentences',{
    r4cChart:true,r4cUnlocked:unlocked,f4Features:['chart'],
    local:{...f4Initial('sentences').local,kg_chart_topic:'food'},...options});
  const r4cNav=(page,topic)=>page.locator('button[data-active]').filter({hasText:topic});
  const r4cCard=page=>page.locator('#chart-card-22000000-0000-4000-8000-000000000099');
  const r4cSaved=page=>page.evaluate(()=>localStorage.getItem('kg_chart_topic'));
  const r4cAssertSelected=async(page,topic,unlocked=false)=>{
    const nav=r4cNav(page,topic==='other'?'Other':'Food');
    await nav.waitFor();
    await page.waitForFunction(({topic,label})=>localStorage.getItem('kg_chart_topic')===JSON.stringify(topic)&&
      [...document.querySelectorAll('button[data-active="true"]')].some(el=>el.textContent.includes(label)),
      {topic,label:topic==='other'?'Other':'Food'});
    if(topic==='other'){
      await (unlocked?r4cCard(page):f4Locked(page)).waitFor();
      assert.equal(await r4cCard(page).isVisible(),unlocked);
    }else{
      await page.locator('#chart-card-22000000-0000-4000-8000-000000000001').waitFor();
      assert.equal(await r4cCard(page).isVisible(),false);
    }
  };
  const r4cChoose=async(page,unlocked)=>{
    await r4cAssertSelected(page,'food');
    await r4cNav(page,'Other').click();
    await r4cAssertSelected(page,'other',unlocked);
    await page.evaluate(()=>window.__kgAuth.seed());
    return r4aPending(page);
  };
  const r4cHeldSelection=async(page,original)=>{
    assert.equal(await r4cSaved(page),'"other"','Unresolved reads must not overwrite the intended topic');
    assert.equal(await r4cCard(page).isVisible(),false,'No retained protected word during unresolved verification');
    assert.deepEqual(await r4aPending(page),original);
    await r4aNoMutations(page);
  };
  const r4cBeginRefresh=async(page,trigger,dependencies)=>{
    const main=await r4aRefresh(page,trigger);
    await page.getByText('Verifying learning access...',{exact:true}).waitFor();
    // Freeze only after the main scope is unavailable, so a dependent read
    // dispatched by the old focus listener cannot consume a new-scope hold.
    await page.evaluate(kinds=>kinds.forEach(kind=>window.__kgAuth.freeze(kind)),dependencies);
    return main;
  };
  const r4cRelease=async(page,kind,override)=>{
    await held(page,kind,authA);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const pending=await page.evaluate(kind=>window.__kgAuth.requests().filter(r=>r.kind===kind&&r.held&&!r.released),kind);
    await page.evaluate(kind=>window.__kgAuth.thaw(kind),kind);
    for(const older of pending.slice(0,-1))await releaseAuth(page,older,{data:null,error:{message:'Obsolete fictional reply'}});
    await releaseAuth(page,pending.at(-1),override);
  };
  const r4cPolicy=(topics=['food','other'],revision=17)=>({data:{contract:1,mode:'restricted',
    revision,server_enforced:true,languages:['my'],topics:topics.map(topic_id=>({language_code:'my',topic_id})),
    features:['chart']},error:null});
  const r4cPath=(topics=['food','other'],revision=17,unlocked=true)=>({data:{
    owner_id:authA,language_code:'my',permission_revision:revision,reset_at:null,bypass:false,
    unlocks:unlocked&&topics.includes('other')?['other']:[],
    rules:{min_attempts:1,quiz_types:['native_to_image']},counts:[],
    topics:topics.map(topic_id=>({topic_id,version:0,complete:false,completed_at:null,eligible_at:null}))
  },error:null});
  const r4cDependencies=['catalog-topics','catalog-vocabulary','private','path'];
  for(const [trigger,order] of [
    ['focus',['catalog-topics','catalog-vocabulary','private','path']],
    ['online',['path','private','catalog-topics','catalog-vocabulary']],
    ['token',['catalog-vocabulary','path','catalog-topics','private']],
  ])for(const unlocked of [false,true]){
    await scenario('R4C '+(unlocked?'unlocked':'locked')+' selected Chart topic survives equivalent '+trigger+' with staggered dependencies','auth',async page=>{
      const original=await r4cChoose(page,unlocked);
      const main=await r4cBeginRefresh(page,trigger,r4cDependencies);
      await r4cHeldSelection(page,original);
      await releaseAuth(page,main);
      for(const kind of order){
        await held(page,kind,authA);
        await r4cHeldSelection(page,original);
        await r4cRelease(page,kind);
      }
      await r4cAssertSelected(page,'other',unlocked);
      assert.deepEqual(await r4aPending(page),original);
      await r4aNoMutations(page);
    },true,r4cInitial(unlocked));
  }
  await scenario('R4C initial saved topic waits for confirmed path and private visibility','auth',async page=>{
    const original=await r4aPending(page);
    const priv=await held(page,'private',authA);
    const path=await held(page,'path',authA);
    await r4cHeldSelection(page,original);
    await releaseAuth(page,priv);
    await r4cHeldSelection(page,original);
    await releaseAuth(page,path);
    await r4cAssertSelected(page,'other',true);
    await r4aNoMutations(page);
  },true,r4cInitial(true,{local:{...f4Initial('sentences').local,kg_chart_topic:'other'},authHolds:['private','path']}));
  for(const kind of r4cDependencies){
    await scenario('R4C '+kind+' failure preserves the original topic preference until a successful refresh','auth',async page=>{
      const original=await r4cChoose(page,true);
      const main=await r4cBeginRefresh(page,'focus',[kind]);
      await releaseAuth(page,main);
      await r4cRelease(page,kind,{data:null,error:{message:'Fictional '+kind+' unavailable'}});
      await r4cHeldSelection(page,original);
      // The next equivalent refresh revalidates the same intended topic.
      const retry=await r4aRefresh(page,'online');
      await releaseAuth(page,retry);
      await r4cAssertSelected(page,'other',true);
      assert.deepEqual(await r4aPending(page),original);
      await r4aNoMutations(page);
    },true,r4cInitial(true));
  }
  for(const revoked of ['main grant','private visibility','learning path']){
    await scenario('R4C selects a verified fallback only after '+revoked+' removes the selected topic','auth',async page=>{
      const original=await r4cChoose(page,true);
      const main=await r4cBeginRefresh(page,'focus',['private','path']);
      await r4cHeldSelection(page,original);
      await releaseAuth(page,main,revoked==='main grant'?r4cPolicy(['food'],18):undefined);
      await r4cRelease(page,'private',revoked==='private visibility'?{data:{contract:1,topics:['other'],groups:[]},error:null}:undefined);
      await held(page,'path',authA);
      await r4cHeldSelection(page,original);
      await r4cRelease(page,'path',revoked==='learning path'?r4cPath(['food']):
        revoked==='main grant'?r4cPath(['food'],18):undefined);
      await r4cAssertSelected(page,'food');
      assert.equal(await r4cNav(page,'Other').count(),0,'A genuinely revoked topic cannot be opened');
      assert.equal(await r4cCard(page).count(),0);
      assert.deepEqual(await r4aPending(page),original);
      await r4aNoMutations(page);
    },true,r4cInitial(true));
  }
  await scenario('R4C stale topic button cannot replace the preference during synchronous main invalidation','auth',async page=>{
    const original=await r4cChoose(page,true);
    await r4cNav(page,'Food').evaluate(button=>{
      window.__kgAuth.hold('access');
      window.dispatchEvent(new Event('focus'));button.click();
    });
    const main=await held(page,'access',authA);
    await page.getByText('Verifying learning access...',{exact:true}).waitFor();
    await r4cHeldSelection(page,original);
    await releaseAuth(page,main);
    await r4cAssertSelected(page,'other',true);
    await r4cNav(page,'Food').click();
    await r4cAssertSelected(page,'food');
    assert.deepEqual(await r4aPending(page),original);
    await r4aNoMutations(page);
  },true,r4cInitial(true));
  await scenario('R4C real language change validates the preferred topic against the new language','auth',async page=>{
    const original=await r4cChoose(page,true);
    await page.locator('header select').selectOption('ja');
    await page.waitForFunction(()=>localStorage.getItem('kg_chart_language')==='"ja"');
    await r4cAssertSelected(page,'food');
    await page.locator('main .text-2xl.font-japanese').filter({hasText:/^Food JA$/}).waitFor();
    assert.equal(await r4cNav(page,'Other').count(),0);
    assert.deepEqual(await r4aPending(page),original);
    await r4aNoMutations(page);
  },true,r4cInitial(true,{r4bLanguages:true}));
  await scenario('R4C owner change never exposes the previous owner selected topic or consumes their recovery','auth',async page=>{
    const original=await r4cChoose(page,true);
    await hold(page,'access');await emit(page,authB);
    const next=await held(page,'access',authB);
    assert.equal(await r4cCard(page).isVisible(),false);
    await releaseAuth(page,next,r4cPolicy(['food']));
    await r4cAssertSelected(page,'food');
    await ownerIs(page,'b@example.invalid');await noRecovery(page);
    assert.equal(await r4cNav(page,'Other').count(),0);
    assert.deepEqual(await r4aPending(page),original);
    await r4aNoMutations(page);
  },true,r4cInitial(true));
  await scenario('R4C activation-off legacy retains normal Chart topic selection without new access requests','auth',async page=>{
    await r4cAssertSelected(page,'food');
    await r4cNav(page,'Other').click();await r4cAssertSelected(page,'other');
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await r4cAssertSelected(page,'other');
    await r4cNav(page,'Food').click();await r4cAssertSelected(page,'food');
    assert.equal(await page.evaluate(()=>window.__kgAuth.requests().filter(r=>r.kind==='access').length),0);
    await r4aNoMutations(page);
  },false,r4cInitial());

  for(const mode of ['sentences','speak'])for(const trigger of ['focus','online','token']){
    await scenario('R4B real App retains '+mode+' across equivalent '+trigger+' and delayed group verification','auth',async page=>{
      const captured=await r4bStart(page,mode),main=await r4bRefresh(page,trigger);
      await r4bBlocked(page,captured);await releaseAuth(page,main);
      const group=await r4bLatestGroup(page);await r4bBlocked(page,captured);
      await r4bRelease(page,group,mode==='sentences'&&trigger==='focus'?r4bMapping([
        {group_name:'Empty verified group',topic_id:'other'},{group_name:'Fictional group',topic_id:'food'}]):undefined);
      await r4bResumed(page,captured);
    },true,{...r4bInitial(mode),r4bGroupOrder:mode==='sentences'&&trigger==='focus'});
  }

  for(const mode of ['sentences','speak'])await scenario('R4B real App '+mode+' retains state with only group authorization unresolved','auth',async page=>{
    const captured=await r4bStart(page,mode);
    await r4bRefresh(page,'focus',false);const group=await r4bLatestGroup(page);
    assert.equal(await page.evaluate(()=>window.__kgAuth.requests().filter(r=>r.kind==='access'&&r.held&&!r.released).length),0);
    await r4bBlocked(page,captured);await r4bRelease(page,group);await r4bResumed(page,captured);
  },true,r4bInitial(mode));

  for(const mode of ['sentences','speak'])await scenario('R4B single permitted '+mode+' view keeps its saved choice during initial group loading','auth',async page=>{
    const group=await held(page,'groups',authA),choice=await r4bChoice(page);
    assert.deepEqual(choice,{view:'"quiz"',mode:JSON.stringify(mode)});
    await page.keyboard.press('Enter');await page.keyboard.press('1');await r4aNoMutations(page);
    assert.deepEqual(await r4bChoice(page),choice);
    await releaseAuth(page,group);const captured=await r4bStart(page,mode);
    assert.deepEqual(captured.choice,choice);
  },true,{...r4bInitial(mode),r4bSingleView:true,authHolds:['groups']});

  for(const mode of ['sentences','speak'])for(const change of ['failure','removed','changed topic','malformed','unenforced']){
    await scenario('R4B real App '+mode+' rejects '+change+' groups without adopting or saving the old run','auth',async page=>{
      const captured=await r4bStart(page,mode);
      await r4bRefresh(page,'online',false);const group=await r4bLatestGroup(page);await r4bBlocked(page,captured);
      const reply=change==='failure'?{data:null,error:{message:'Synthetic group read failed'}}:
        change==='removed'?r4bMapping([]):change==='changed topic'?r4bMapping([{group_name:'Fictional group',topic_id:'other'}]):
        change==='malformed'?r4bMapping([{group_name:'Fictional group',topic_id:'food',inferred:true}]):r4bMapping(undefined,{server_enforced:false});
      await r4bRelease(page,group,reply);await r4bHidden(page,mode);
      const media=await r4aMedia(page);await page.keyboard.press('Enter');await page.keyboard.press('1');
      assert.deepEqual(await r4aPending(page),captured.original,'Rejected group scope preserves original pending event bytes');
      assert.deepEqual(await r4aMedia(page),media);await r4aNoMutations(page);
      if(['failure','malformed','unenforced'].includes(change)){
        await page.getByRole('heading',{name:'Study access unavailable',exact:true}).waitFor();
        await page.getByRole('button',{name:'Sign out',exact:true}).click();await welcome(page).waitFor();
        assert.deepEqual(await r4aPending(page),captured.original);
      }
    },true,r4bInitial(mode));
  }

  for(const mode of ['sentences','speak'])await scenario('R4B real App '+mode+' rejects an older group success after a newer failure','auth',async page=>{
    const captured=await r4bStart(page,mode);
    await r4bRefresh(page,'focus',false);const older=await r4bLatestGroup(page);await r4bBlocked(page,captured);
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await held(page,'groups',authA,older.id);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const pending=await page.evaluate(()=>window.__kgAuth.requests().filter(r=>r.kind==='groups'&&r.held&&!r.released));
    const latest=pending.at(-1);
    await r4bRelease(page,latest,{data:null,error:{message:'Newest group verification failed'}});
    await page.getByRole('heading',{name:'Study access unavailable',exact:true}).waitFor();
    for(const old of pending.filter(row=>row.id!==latest.id))await releaseAuth(page,old,r4bMapping());
    await page.getByRole('heading',{name:'Study access unavailable',exact:true}).waitFor();
    await r4bHidden(page,mode);assert.deepEqual(await r4aPending(page),captured.original);await r4aNoMutations(page);
  },true,r4bInitial(mode));

  for(const mode of ['sentences','speak'])for(const transition of ['sign-out','A to B','A to B to A']){
    await scenario('R4B real App '+mode+' fences held groups across '+transition,'auth',async page=>{
      const captured=await r4bStart(page,mode);
      await r4bRefresh(page,'focus',false);const old=await r4bLatestGroup(page);await r4bBlocked(page,captured);
      if(transition==='sign-out'){
        await emit(page,null);await welcome(page).waitFor();
      }else if(transition==='A to B'){
        await emit(page,authB);
        await page.waitForFunction(owner=>window.__kgAuth.requests().some(r=>r.kind==='access'&&r.owner===owner),authB);
      }else{
        await page.evaluate(()=>{window.__kgAuth.emit(window.__kgAuth.b);window.__kgAuth.emit(window.__kgAuth.a);});
        await held(page,'groups',authA,old.id);
      }
      await releaseAuth(page,old,r4bMapping());await r4bHidden(page,mode);
      assert.deepEqual(await r4aPending(page),captured.original,'Obsolete account epoch cannot adopt, submit or remove the original study event');
      await r4aNoMutations(page);await noSignout(page);
      if(transition==='A to B to A'){
        const latest=await r4bLatestGroup(page);await r4bRelease(page,latest);
        await page.getByRole('button',{name:mode==='sentences'?'Start Quiz (4 sentences)':/Line by line.*See the meaning/,exact:mode==='sentences'}).waitFor();
        await r4bHidden(page,mode);assert.deepEqual(await r4aPending(page),captured.original);await r4aNoMutations(page);
      }
    },true,r4bInitial(mode));
  }

  for(const mode of ['sentences','speak'])await scenario('R4B real App '+mode+' rejects an earlier language mapping after a real language change','auth',async page=>{
    const captured=await r4bStart(page,mode);
    await page.evaluate(()=>window.__kgAuth.freeze('groups'));
    await page.locator('select').filter({has:page.locator('option[value="ja"]')}).selectOption('ja');
    const group=await r4bLatestGroup(page);await r4bHidden(page,mode);
    assert.deepEqual(await r4aPending(page),captured.original,'Language change cannot rewrite or submit the former language run');
    await r4bRelease(page,group,r4bMapping());
    await page.getByRole('heading',{name:'Study access unavailable',exact:true}).waitFor();
    await r4bHidden(page,mode);await page.keyboard.press('Enter');await page.keyboard.press('1');
    assert.deepEqual(await r4aPending(page),captured.original);await r4aNoMutations(page);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('kg_chart_language'))),'ja');
  },true,{...r4bInitial(mode),r4bLanguages:true});

  for(const mode of ['sentences','speak'])await scenario('R4B real App '+mode+' cannot resume an old run under a changed policy revision','auth',async page=>{
    const captured=await r4bStart(page,mode),main=await r4bRefresh(page,'focus');await r4bBlocked(page,captured);
    await releaseAuth(page,main,{data:{contract:1,mode:'restricted',revision:18,server_enforced:true,languages:['my'],
      topics:[{language_code:'my',topic_id:'food'},{language_code:'my',topic_id:'other'}],
      features:['chart','quiz.words','quiz.'+mode]},error:null});
    const group=await r4bLatestGroup(page);await r4bRelease(page,group,r4bMapping());
    await r4bHidden(page,mode);await page.keyboard.press('Enter');await page.keyboard.press('1');
    assert.deepEqual(await r4aPending(page),captured.original,'New policy revision cannot rebase an original study event');
    await r4aNoMutations(page);
  },true,r4bInitial(mode));

  await scenario('R4B real App speaking elapsed time excludes held verification and keeps the same session','auth',async page=>{
    const began=Date.now();await page.clock.setFixedTime(began);
    const captured=await r4bStart(page,'speak');await page.clock.setFixedTime(began+3000);
    const main=await r4bRefresh(page,'focus');await r4bBlocked(page,captured);
    await releaseAuth(page,main);const group=await r4bLatestGroup(page);await r4bBlocked(page,captured);
    await page.clock.setFixedTime(began+123000);await page.waitForTimeout(250);
    assert.deepEqual(await r4aPending(page),captured.original);await r4aNoMutations(page);
    await r4bRelease(page,group);await r4bResumed(page,captured);
    await page.clock.setFixedTime(began+125000);
    await page.getByRole('button',{name:'✓ I said it right',exact:true}).click();
    for(const line of [3,4]){
      await page.getByText('Line '+line+' of 4',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Show the line',exact:true}).click();
      await page.getByRole('button',{name:'✓ I said it right',exact:true}).click();
    }
    await page.getByText('✓ Results saved',{exact:true}).waitFor();
    const writes=(await snapshot(page)).requests.filter(r=>r.table==='kg_chart_f2_save_timed_quiz');
    assert.equal(writes.length,1);
    const original=JSON.parse(Object.values(captured.original)[0]);
    assert.equal(writes[0].args.p_session.id,original.id);
    assert.equal(writes[0].args.p_session.time_spent_seconds,5,'Three active seconds plus two active seconds excludes 120 suspended wall seconds');
    assert.deepEqual(writes[0].args.p_answers[0],original.answers[0],'Previously judged first line retains its exact answer ID and timestamp');
    assert.equal(new Set(writes[0].args.p_answers.map(row=>row.id)).size,4);
  },true,r4bInitial('speak'));

  await scenario('R4B real App retains a partially built sentence through group verification','auth',async page=>{
    await page.getByRole('button',{name:/^💬\s*Sentences$/}).click();
    await page.getByRole('button',{name:/Build the Sentence/}).click();
    await page.getByRole('button',{name:'Start Quiz (4 sentences)',exact:true}).click();
    const meaning=(await page.getByText(/^Meaning [0-3]$/).first().textContent()).trim();
    const tiles=page.locator('button.opacity-25');
    await page.getByRole('button',{name:'Sentence',exact:true}).click();
    assert.equal(await tiles.count(),1);
    const original=await r4aPending(page),choice=await r4bChoice(page);
    await r4bRefresh(page,'online',false);const group=await r4bLatestGroup(page);
    await page.getByText(/Verifying (learning|sentence) access\.\.\./).waitFor();
    await page.keyboard.press('Enter');assert.deepEqual(await r4aPending(page),original);await r4aNoMutations(page);
    await r4bRelease(page,group);
    await page.getByText('Build this sentence:',{exact:true}).waitFor();
    assert.equal((await page.getByText(/^Meaning [0-3]$/).first().textContent()).trim(),meaning);
    assert.equal(await tiles.count(),1,'The same placed tile remains selected');
    assert.equal(await page.getByRole('button',{name:'Clear',exact:true}).isEnabled(),true);
    assert.deepEqual(await r4aPending(page),original);assert.deepEqual(await r4bChoice(page),choice);await r4aNoMutations(page);
  },true,r4bInitial('sentences'));

  await scenario('R4B real App retains whole-paragraph peeks through group verification','auth',async page=>{
    await page.getByRole('button',{name:/^🗣️\s*Speak$/}).click();
    await page.getByRole('button',{name:/Whole paragraph/}).click();
    await page.getByTitle('Peek at this line',{exact:true}).nth(1).click();
    await page.getByText('Sentence 1',{exact:true}).waitFor();
    const choice=await r4bChoice(page),original=await r4aPending(page);
    await r4bRefresh(page,'focus',false);const group=await r4bLatestGroup(page);
    await page.getByText(/Verifying (learning|sentence) access\.\.\./).waitFor();
    assert.equal(await page.getByText('Sentence 1',{exact:true}).isVisible(),false);
    await page.keyboard.press('Enter');await r4aNoMutations(page);
    await r4bRelease(page,group);
    await page.getByText('Sentence 1',{exact:true}).waitFor();
    assert.equal(await page.getByTitle('Peek at this line',{exact:true}).count(),3);
    await page.getByRole('button',{name:'Reveal all and check (3 of 4 without peeking)',exact:true}).waitFor();
    assert.deepEqual(await r4aPending(page),original);assert.deepEqual(await r4bChoice(page),choice);await r4aNoMutations(page);
  },true,r4bInitial('speak'));

  await scenario('R4B real App listen keeps the highlighted line and remaining fallback delay through verification','auth',async page=>{
    await page.clock.install();
    await page.getByRole('button',{name:/^🗣️\s*Speak$/}).click();
    await page.getByRole('button',{name:/Listen.*Hear every line/}).click();
    await page.getByRole('button',{name:'▶ Play all',exact:true}).click();
    const highlighted=page.locator('.border-jade-400.bg-jade-50').filter({hasText:'Meaning'});
    await highlighted.filter({hasText:'Sentence 0'}).waitFor();
    await page.clock.runFor(500);
    await r4bRefresh(page,'online',false);const group=await r4bLatestGroup(page);
    await page.getByText(/Verifying (learning|sentence) access\.\.\./).waitFor();
    const media=await r4aMedia(page);await page.clock.runFor(10000);
    assert.deepEqual(await r4aMedia(page),media,'Suspended listen timers cannot play or skip another line');
    await r4aNoMutations(page);await r4bRelease(page,group);
    await highlighted.filter({hasText:'Sentence 0'}).waitFor();
    // The fake clip is absent: 800 + 90*10 = 1700 ms per line. After
    // 500 active ms, the first line must remain for another 1200 ms.
    await page.clock.runFor(1000);await highlighted.filter({hasText:'Sentence 0'}).waitFor();
    await page.clock.runFor(300);await highlighted.filter({hasText:'Sentence 1'}).waitFor();
    assert.equal((await r4aMedia(page)).filter(call=>call.kind==='play'&&call.args[0]==='Sentence 1').length,1);
  },true,r4bInitial('speak'));

  for(const mode of ['sentences','speak'])await scenario('R4B real App '+mode+' fences an earlier save reply until an explicit later retry','auth',async page=>{
    const rpc=mode==='sentences'?'kg_chart_f2_save_recovery_quiz':'kg_chart_f2_save_timed_quiz';
    await page.evaluate(rpc=>window.__kgF1.fault(rpc,'hold'),rpc);
    await r4bStart(page,mode);
    if(mode==='sentences'){
      for(let i=1;i<4;i++){
        await page.getByRole('button',{name:/^Next →/}).click();await page.getByText((i+1)+' / 4',{exact:true}).waitFor();
        const native=(await page.getByText(/^Sentence [0-3]$/).first().textContent()).trim();
        await page.getByRole('button',{name:new RegExp('Meaning '+native.slice(-1)+'$')}).click();
      }
      await page.getByRole('button',{name:/^See Results/}).click();
    }else{
      await page.getByRole('button',{name:'✓ I said it right',exact:true}).click();
      for(const line of [3,4]){
        await page.getByText('Line '+line+' of 4',{exact:true}).waitFor();
        await page.getByRole('button',{name:'Show the line',exact:true}).click();
        await page.getByRole('button',{name:'✓ I said it right',exact:true}).click();
      }
    }
    await page.waitForFunction(rpc=>window.__kgF1.snapshot().requests.some(row=>row.table===rpc),rpc);
    const original=await r4aPending(page),writes=(await snapshot(page)).requests,choice=await r4bChoice(page);
    assert.equal(Object.keys(original).length,1);
    await r4bRefresh(page,'focus',false);const group=await r4bLatestGroup(page);
    await page.getByText(/Verifying (learning|sentence) access\.\.\./).waitFor();
    await page.evaluate(()=>window.__kgF1.release());
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.deepEqual(await r4aPending(page),original,'A late save acknowledgment cannot clear original work during group verification');
    assert.deepEqual((await snapshot(page)).requests,writes,'No automatic retry or replacement session is sent');
    await r4bRelease(page,group);
    await page.getByText(mode==='sentences'?'Sentence Quiz Completed!':'Line by line done',{exact:true}).waitFor();
    assert.deepEqual(await r4aPending(page),original);assert.deepEqual((await snapshot(page)).requests,writes);
    assert.deepEqual(await r4bChoice(page),choice);
    await page.getByRole('button',{name:'Retry save',exact:true}).click();
    await page.getByText('✓ Results saved',{exact:true}).waitFor();
    const confirmed=await snapshot(page);
    assert.equal(confirmed.requests.length,2);assert.deepEqual(confirmed.requests[1],confirmed.requests[0],
      'Explicit retry submits the original payload and identifiers without rebasing');
    assert.equal(confirmed.tables[sessions].length,1);assert.equal(confirmed.tables[answers].length,4);
    assert.deepEqual(await r4aPending(page),{});
  },true,r4bInitial(mode));

  for(const recorder of ['pronunciation','voice'])await scenario('R4B real App releases a late '+recorder+' microphone without recording in a suspended scope','auth',async page=>{
    await page.getByRole('button',{name:/^🗣️\s*Speak$/}).click();
    await page.getByRole('button',{name:/Line by line.*See the meaning/}).click();
    await hold(page,'microphone');
    await page.getByRole('button',{name:recorder==='pronunciation'?'🎙️ Check me':'🎙️ Record yourself',exact:true}).click();
    const microphone=await held(page,'microphone',authA);
    await r4bRefresh(page,'focus',false);const group=await r4bLatestGroup(page);
    await page.getByText(/Verifying (learning|sentence) access\.\.\./).waitFor();
    await releaseAuth(page,microphone);
    assert.deepEqual(await page.evaluate(()=>window.__kgAuth.recording()),{starts:0,stoppedTracks:1,published:0});
    assert.equal(await page.evaluate(()=>window.__kgAuth.requests().filter(r=>r.kind==='assessment').length),0);
    await r4bRelease(page,group);
    await page.getByRole('button',{name:'Show the line',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:/Stop.*recording|Stop ·/}).count(),0);
    assert.equal(await page.locator('[data-pron-result]').count(),0);await r4aNoMutations(page);
    await page.getByRole('button',{name:recorder==='pronunciation'?'🎙️ Check me':'🎙️ Record yourself',exact:true}).click();
    await page.getByRole('button',{name:recorder==='pronunciation'?/^Stop ·/:'⏹ Stop recording',exact:recorder!=='pronunciation'}).waitFor();
    await r4bRefresh(page,'online',false);const activeGroup=await r4bLatestGroup(page);
    await page.getByText(/Verifying (learning|sentence) access\.\.\./).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.__kgAuth.recording()),{starts:1,stoppedTracks:2,published:0},
      'Suspension stops the active microphone while retaining its captured bytes');
    assert.equal(await page.evaluate(()=>window.__kgAuth.requests().filter(r=>r.kind==='assessment').length),0);
    await r4bRelease(page,activeGroup);
    await page.getByRole('button',{name:recorder==='pronunciation'?'Check recording':'▶ My voice',exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.__kgAuth.requests().filter(r=>r.kind==='assessment').length),0,
      'Resumed recording remains local until the learner explicitly acts');
    await r4aNoMutations(page);
  },true,{...r4bInitial('speak'),r4bRecorder:true});

  for(const boundary of ['decode','assessment'])await scenario('R4B real App fences a late '+boundary+' result and preserves the recording for explicit use','auth',async page=>{
    await page.getByRole('button',{name:/^🗣️\s*Speak$/}).click();
    await page.getByRole('button',{name:/Line by line.*See the meaning/}).click();
    await hold(page,boundary);
    await page.getByRole('button',{name:'🎙️ Check me',exact:true}).click();
    await page.getByRole('button',{name:/^Stop ·/}).click();
    const pending=await held(page,boundary,authA);
    await r4bRefresh(page,'online',false);const group=await r4bLatestGroup(page);
    await page.getByText(/Verifying (learning|sentence) access\.\.\./).waitFor();
    await releaseAuth(page,pending);
    assert.equal(await page.evaluate(()=>window.__kgAuth.requests().filter(r=>r.kind==='assessment').length),boundary==='assessment'?1:0,
      'A late decode cannot initiate an assessment under unresolved group authority');
    assert.equal((await page.evaluate(()=>window.__kgAuth.recording())).published,0,'A stale assessment cannot publish history or reveal the answer');
    assert.equal(await page.locator('[data-pron-result]').count(),0);
    assert.equal(await page.evaluate(()=>localStorage.getItem('kg_chart_pron_notice_seen')),null);
    await r4bRelease(page,group);
    await page.getByRole('button',{name:'Show the line',exact:true}).waitFor();
    if(boundary==='decode')await page.getByRole('button',{name:'Check recording',exact:true}).waitFor();
    else assert.equal(await page.getByRole('button',{name:'Check recording',exact:true}).count(),0,
      'An already submitted recording cannot acquire an automatic or implicit replay action');
    assert.equal(await page.evaluate(()=>window.__kgAuth.requests().filter(r=>r.kind==='assessment').length),boundary==='assessment'?1:0,
      'Equivalent reverification must not automatically resubmit the retained recording');
    if(boundary==='decode'){
      await page.getByRole('button',{name:'Check recording',exact:true}).click();
      await page.locator('[data-pron-result]').waitFor();
      assert.equal((await page.evaluate(()=>window.__kgAuth.recording())).published,1);
      assert.equal(await page.evaluate(()=>window.__kgAuth.requests().filter(r=>r.kind==='assessment').length),1);
    }
    await r4aNoMutations(page);
  },true,{...r4bInitial('speak'),r4bRecorder:true});

  for(const stage of ['recording','assessment','settled'])await scenario(
    'F2E2f real App same-owner token refresh retains '+stage+' while fencing old continuations','auth',async page=>{
      await page.getByRole('button',{name:/^🗣️\s*Speak$/}).click();
      await page.getByRole('button',{name:/Line by line.*See the meaning/}).click();
      if(stage==='assessment')await hold(page,'assessment');
      await page.getByRole('button',{name:'🎙️ Check me',exact:true}).click();
      await page.getByRole('button',{name:/^Stop ·/}).waitFor();
      if(stage!=='recording')await page.getByRole('button',{name:/^Stop ·/}).click();
      const assessment=stage==='assessment'?await held(page,'assessment',authA):null;
      if(stage==='settled')await page.locator('[data-pron-result]').waitFor();
      const captured=stage==='settled'?await page.locator('[data-pron-result]').textContent():null;
      const before=await snapshot(page),raw=await pendingPronunciation(page);
      const access=await r4bRefresh(page,'token');
      await page.getByText(/Verifying (learning|sentence) access\.\.\./).waitFor();
      assert.equal(await page.locator('[data-pron-result]').isVisible(),false,
        'An unresolved new auth generation cannot expose the settled card');
      if(assessment)await releaseAuth(page,assessment);
      assert.equal((await page.evaluate(()=>window.__kgAuth.recording())).published,stage==='settled'?1:0,
        'Only an already confirmed result may have published before the auth refresh');
      assert.deepEqual(await pendingPronunciation(page),raw,
        'An old assessment reply cannot clear the original recording under a newer auth generation');
      await releaseAuth(page,access);
      const group=await r4bLatestGroup(page);await r4bRelease(page,group);
      await page.getByText('Line 1 of 4',{exact:true}).waitFor();
      assert.deepEqual((await snapshot(page)).pronunciationRequests,before.pronunciationRequests,
        'Equivalent owner and permission verification never resubmits a recording');
      if(stage==='recording'){
        await page.getByRole('button',{name:'Check recording',exact:true}).waitFor();
        assert.equal((await page.evaluate(()=>window.__kgAuth.recording())).stoppedTracks,1);
        assert.equal(before.pronunciationRequests.length,0);
        await page.getByRole('button',{name:'Check recording',exact:true}).click();
        await page.locator('[data-pron-result]').waitFor();
        assert.equal((await snapshot(page)).pronunciationRequests.length,1);
        assert.equal((await page.evaluate(()=>window.__kgAuth.recording())).published,1);
      }else if(stage==='assessment'){
        await page.getByRole('button',{name:'Show the line',exact:true}).waitFor();
        assert.equal(await page.locator('[data-pron-result]').count(),0);
        await pronunciationPanel(page).getByRole('button',{name:'Check original result',exact:true}).click();
        await pronunciationPanel(page).getByText('Pronunciation score saved. Score: 95/100.',{exact:true}).waitFor();
        const recovered=await snapshot(page);
        assert.equal(recovered.pronunciationRequests.length,2);
        assert.deepEqual(recovered.pronunciationRequests[1],recovered.pronunciationRequests[0]);
        assert.equal(recovered.pronunciationProviderCalls,1);
        assert.equal(await page.locator('[data-pron-result]').count(),0);
        await page.getByRole('button',{name:'Show the line',exact:true}).waitFor();
      }else{
        await page.locator('[data-pron-result]').waitFor();
        assert.equal(await page.locator('[data-pron-result]').textContent(),captured,
          'Equivalent same-owner auth refresh keeps the settled pronunciation presentation');
        assert.equal((await page.evaluate(()=>window.__kgAuth.recording())).published,1);
      }
      await r4aNoMutations(page);
    },true,{...r4bInitial('speak'),r4bRecorder:true});

  await scenario('F2E2f real App rejects a late microphone denial without trapping an equivalent resumed scope','auth',async page=>{
    await page.getByRole('button',{name:/^🗣️\s*Speak$/}).click();
    await page.getByRole('button',{name:/Line by line.*See the meaning/}).click();
    await hold(page,'microphone');
    await page.getByRole('button',{name:'🎙️ Check me',exact:true}).click();
    const microphone=await held(page,'microphone',authA);
    const access=await r4bRefresh(page,'token');
    await releaseAuth(page,access);const group=await r4bLatestGroup(page);await r4bRelease(page,group);
    await page.getByText('Line 1 of 4',{exact:true}).waitFor();
    await page.evaluate(id=>window.__kgAuth.reject(id,'Synthetic microphone permission denied'),microphone.id);
    await page.getByRole('button',{name:'🎙️ Check me',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Allow microphone…',exact:true}).count(),0);
    assert.equal(await page.getByText(/Microphone not allowed/).count(),0,'An obsolete permission failure cannot publish an error');
    assert.deepEqual(await page.evaluate(()=>window.__kgAuth.recording()),{starts:0,stoppedTracks:0,published:0});
    assert.equal((await snapshot(page)).pronunciationRequests.length,0);
    await page.getByRole('button',{name:'🎙️ Check me',exact:true}).click();
    await page.getByRole('button',{name:/^Stop ·/}).click();await page.locator('[data-pron-result]').waitFor();
    assert.equal((await snapshot(page)).pronunciationRequests.length,1);await r4aNoMutations(page);
  },true,{...r4bInitial('speak'),r4bRecorder:true});

  // F2E2f exercises the real recorder UI, WAV conversion, recovery store and
  // history hook. The microphone and Edge service use only invented data.
  for(const sentence of [false,true])await scenario('F2E2f actual '+(sentence?'sentence':'word')+' pronunciation publishes only an exact saved receipt','pronunciation',async page=>{
    await recordPronunciation(page);
    await pronunciationComponent(page).locator('[data-pron-result]').waitFor();
    const db=await snapshot(page),[request]=db.pronunciationRequests;
    assert.equal(db.pronunciationRequests.length,1);assert.equal(db.pronunciationProviderCalls,1);
    assert.equal(db.pronunciationCallbacks,1);assert.equal(db.pronunciationEvents.length,1);
    assert.equal(request.body.expected_revision,17);assert.equal(request.body.lang,'my');
    assert.equal(request.body.source,sentence?'speak_lines':'word');
    assert.equal(request.body.text,sentence?'Sentence 0':'Native 0');
    assert.equal(request.body.vocabulary_id,sentence?null:'22000000-0000-4000-8000-000000000001');
    assert.equal(request.body.sentence_id,sentence?'33000000-0000-4000-8000-000000000001':null);
    assert.equal(Buffer.from(request.body.audio,'base64').subarray(0,4).toString(),'RIFF');
    assert.deepEqual(await pendingPronunciation(page),[]);
    const [marker]=await pronunciationMarkers(page);
    assert.equal(marker.requestId,request.body.request_id);assert.equal(marker.status,'saved');
    assert.ok(!Object.keys(marker).some(key=>['audio','text','score','words','result'].includes(key)),
      'A completed browser receipt must not retain the raw recording or provider feedback');
    assert.equal(db.pronunciationEvents[0].id,request.body.request_id);
    assert.equal(db.pronunciationEvents[0].owner_id,db.owner);
    assert.equal(db.pronunciationEvents[0].created_at,undefined,'The browser must not invent a server history timestamp');
    await page.waitForFunction(id=>document.querySelector('[data-pron-history]')?.getAttribute('data-pron-history')===JSON.stringify([id]),request.body.request_id);
    assertPronunciationOnly(db);
  },true,{pronunciationSentence:sentence});

  await scenario('F2E2f lost pronunciation reply survives reload and exact explicit recovery without another provider assessment','pronunciation',async page=>{
    await page.evaluate(()=>window.__kgF1.fault('kg-pronounce','lost-ack'));
    await recordPronunciation(page);
    await pronunciationPanel(page).getByRole('button',{name:'Check original result',exact:true}).waitFor();
    await pronunciationSettled(page);
    const [draft]=await pendingPronunciation(page);let db=await snapshot(page);
    assert.equal(db.pronunciationProviderCalls,1);assert.equal(db.pronunciationCallbacks,0);
    assert.equal(db.pronunciationEvents.length,0);assert.equal(await page.locator('[data-pron-result]').count(),0);
    await page.reload({waitUntil:'load'});
    const card=pronunciationPanel(page).locator('[data-pron-request="'+draft.requestId+'"]');
    await card.getByText('Native 0',{exact:true}).waitFor();
    assert.deepEqual(await pendingPronunciation(page),[draft]);
    assert.equal((await snapshot(page)).pronunciationRequests.length,1,'Reload must only offer recovery, never invoke Edge');
    await card.getByRole('button',{name:'Check original result',exact:true}).click();
    await pronunciationPanel(page).getByText('Pronunciation score saved. Score: 95/100.',{exact:true}).waitFor();
    db=await snapshot(page);
    assert.equal(db.pronunciationRequests.length,2);assert.deepEqual(db.pronunciationRequests[1],db.pronunciationRequests[0]);
    assert.equal(db.pronunciationProviderCalls,1);assert.equal(db.tables.kg_chart_pronunciation_attempts.length,1);
    assert.equal(db.pronunciationCallbacks,0,'Global recovery cannot complete a later speaking quiz prompt');
    assert.equal(db.pronunciationEvents.length,1);assert.deepEqual(await pendingPronunciation(page),[]);
    assert.equal(await pronunciationComponent(page).locator('[data-pron-result]').count(),0);
    assertPronunciationOnly(db);
  },true);

  await scenario('F2E2f malformed pronunciation receipts never publish a score or replace the original request','pronunciation',async page=>{
    const faults=['wrong-id','wrong-revision','missing-id','missing-saved','saved-false','invalid-score','reason-only'];
    await page.evaluate(mode=>window.__kgF1.fault('kg-pronounce',mode),faults[0]);
    await recordPronunciation(page);await pronunciationSettled(page);
    const [draft]=await pendingPronunciation(page);
    for(const mode of faults.slice(1)){
      await page.evaluate(mode=>window.__kgF1.fault('kg-pronounce',mode),mode);
      await pronunciationPanel(page).getByRole('button',{name:'Check original result',exact:true}).click();
      await pronunciationSettled(page);
      assert.deepEqual(await pendingPronunciation(page),[draft]);
      assert.equal(await page.locator('[data-pron-result]').count(),0);
      assert.deepEqual(await pronunciationMarkers(page),[]);
    }
    let db=await snapshot(page);
    assert.equal(db.pronunciationRequests.length,faults.length);
    assert.ok(db.pronunciationRequests.every(request=>JSON.stringify(request)===JSON.stringify(db.pronunciationRequests[0])));
    assert.equal(db.pronunciationProviderCalls,1);assert.equal(db.pronunciationCallbacks,0);assert.equal(db.pronunciationEvents.length,0);
    await pronunciationPanel(page).getByRole('button',{name:'Check original result',exact:true}).click();
    await pronunciationPanel(page).getByText('Pronunciation score saved. Score: 95/100.',{exact:true}).waitFor();
    db=await snapshot(page);assert.equal(db.pronunciationProviderCalls,1);assert.equal(db.pronunciationCallbacks,0);
    assert.deepEqual(await pendingPronunciation(page),[]);assertPronunciationOnly(db);
  },true);

  for(const [reason,message] of [['auth',/Sign in with the original account/],
    ['not_allowed',/not currently permitted/],['reconcile',/permission revision needs review/],
    ['bad_request',/could not accept this original recording/],['unconfirmed',/did not confirm the outcome/],
    ['config',/temporarily unavailable/]])await scenario('F2E2f reason-only HTTP '+reason+' retains the original without saved feedback','pronunciation',async page=>{
    await page.evaluate(reason=>window.__kgF1.fault('kg-pronounce',reason),reason);
    await recordPronunciation(page);
    await pronunciationPanel(page).getByText(message).waitFor();await pronunciationSettled(page);
    const [draft]=await pendingPronunciation(page),db=await snapshot(page);
    assert.ok(draft);assert.equal(db.pronunciationRequests.length,1);assert.equal(db.pronunciationProviderCalls,0);
    assert.equal(db.pronunciationCallbacks,0);assert.equal(db.pronunciationEvents.length,0);
    assert.equal(await page.locator('[data-pron-result]').count(),0);assert.deepEqual(await pronunciationMarkers(page),[]);
    const exported=await flagDownload(page,pronunciationPanel(page).getByRole('button',{name:'Download original check',exact:true}));
    assert.equal(exported.contract,'kg-pronunciation-recovery-v1');assert.deepEqual(exported.draft,draft);
    assertPronunciationOnly(db);
  },true);

  await scenario('F2E2f pending assessment remains exact through repeated explicit checks until its original provider finishes','pronunciation',async page=>{
    await page.evaluate(()=>window.__kgF1.fault('kg-pronounce','pending'));
    await recordPronunciation(page);await pronunciationSettled(page);
    const [draft]=await pendingPronunciation(page);
    await pronunciationPanel(page).getByRole('button',{name:'Check original result',exact:true}).click();
    await pronunciationSettled(page);
    assert.deepEqual(await pendingPronunciation(page),[draft]);
    let db=await snapshot(page);assert.equal(db.pronunciationProviderCalls,1);assert.equal(db.pronunciationRequests.length,2);
    assert.equal(db.pronunciationCallbacks,0);assert.equal(db.pronunciationEvents.length,0);
    await page.evaluate(id=>window.__kgF1.pronunciationOutcome(id,'saved'),draft.requestId);
    await pronunciationPanel(page).getByRole('button',{name:'Check original result',exact:true}).click();
    await pronunciationPanel(page).getByText('Pronunciation score saved. Score: 95/100.',{exact:true}).waitFor();
    db=await snapshot(page);assert.equal(db.pronunciationProviderCalls,1);assert.equal(db.pronunciationRequests.length,3);
    assert.ok(db.pronunciationRequests.every(request=>JSON.stringify(request)===JSON.stringify(db.pronunciationRequests[0])));
    assert.equal(db.pronunciationCallbacks,0);assert.deepEqual(await pendingPronunciation(page),[]);assertPronunciationOnly(db);
  },true);

  for(const [reason,message] of [['no_speech',/No speech was detected/],
    ['assessment_failed',/The assessment failed/],['expired',/original check expired/]])await scenario(
    'F2E2f identified '+reason+' is terminal without a score and a new recording gets a distinct request','pronunciation',async page=>{
      await page.evaluate(reason=>window.__kgF1.fault('kg-pronounce',reason),reason);
      await recordPronunciation(page);
      await pronunciationComponent(page).getByText(message).waitFor();await pronunciationSettled(page);
      const db=await snapshot(page),[request]=db.pronunciationRequests;
      assert.equal(db.pronunciationCallbacks,0);assert.equal(db.pronunciationEvents.length,0);
      assert.equal(await page.locator('[data-pron-result]').count(),0);assert.deepEqual(await pendingPronunciation(page),[]);
      const [marker]=await pronunciationMarkers(page);assert.equal(marker.status,reason);assert.equal(marker.requestId,request.body.request_id);
      assert.ok(!JSON.stringify(marker).includes(request.body.audio));assert.ok(!Object.hasOwn(marker,'text'));
      await page.reload({waitUntil:'load'});
      assert.equal((await snapshot(page)).pronunciationRequests.length,1);
      await recordPronunciation(page);await pronunciationComponent(page).locator('[data-pron-result]').waitFor();
      const next=await snapshot(page);
      assert.equal(next.pronunciationRequests.length,2);assert.notEqual(next.pronunciationRequests[1].body.request_id,request.body.request_id);
      assert.equal(next.pronunciationProviderCalls,reason==='expired'?1:2);assertPronunciationOnly(next);
    },true);

  await scenario('F2E2f quota response keeps original audio and never turns reload into another assessment','pronunciation',async page=>{
    await page.evaluate(()=>window.__kgF1.fault('kg-pronounce','limit'));
    await recordPronunciation(page);
    await pronunciationPanel(page).getByText(/daily assessment limit was reached/).waitFor();await pronunciationSettled(page);
    const [draft]=await pendingPronunciation(page);
    assert.deepEqual(await pronunciationMarkers(page),[]);
    await page.reload({waitUntil:'load'});
    await pronunciationPanel(page).getByRole('button',{name:'Check original result',exact:true}).waitFor();
    assert.deepEqual(await pendingPronunciation(page),[draft]);
    const db=await snapshot(page);assert.equal(db.pronunciationRequests.length,1);assert.equal(db.pronunciationProviderCalls,0);
    assert.equal(db.pronunciationCallbacks,0);assert.equal(db.pronunciationEvents.length,0);assertPronunciationOnly(db);
  },true);

  for(const checkpoint of [false,true])await scenario('F2E2f '+(checkpoint?'receipt checkpoint':'initial recording')+' storage failure remains explicit and recoverable','pronunciation',async page=>{
    await page.evaluate(checkpoint=>{
      const original=Storage.prototype.setItem;
      const prefix=checkpoint?window.KGPronunciation.completePrefix:window.KGPronunciation.storagePrefix;
      window.__restorePronunciationStorage=()=>{Storage.prototype.setItem=original;};
      Storage.prototype.setItem=function(key,value){
        if(String(key).startsWith(prefix))throw new DOMException('Synthetic pronunciation quota','QuotaExceededError');
        return original.call(this,key,value);
      };
    },checkpoint);
    await recordPronunciation(page);
    await pronunciationPanel(page).getByText(checkpoint?/Recording recovery could not be verified/:/Nothing was sent/).waitFor();
    await pronunciationSettled(page);
    let db=await snapshot(page);assert.equal(db.pronunciationRequests.length,checkpoint?1:0);
    assert.equal(db.pronunciationCallbacks,0);assert.equal(db.pronunciationEvents.length,0);
    assert.equal(await page.locator('[data-pron-result]').count(),0);
    const exported=await flagDownload(page,pronunciationPanel(page).getByRole('button',{name:'Download original check',exact:true}));
    const draft=exported.draft;
    assert.deepEqual(await pendingPronunciation(page),checkpoint?[draft]:[]);
    if(!checkpoint){
      await page.evaluate(()=>window.dispatchEvent(new StorageEvent('storage',{
        key:window.KGPronunciation.storagePrefix+'unrelated-record',newValue:null,storageArea:localStorage,
      })));
      await pronunciationPanel(page).locator('[data-pron-request="'+draft.requestId+'"]').waitFor();
      assert.deepEqual((await flagDownload(page,pronunciationPanel(page).getByRole('button',{
        name:'Download original check',exact:true}))).draft,draft,
      'An unrelated storage refresh cannot erase a recording whose first durable write failed');
    }
    await page.evaluate(()=>window.__restorePronunciationStorage());
    await pronunciationPanel(page).getByRole('button',{name:'Check original result',exact:true}).click();
    await pronunciationPanel(page).getByText('Pronunciation score saved. Score: 95/100.',{exact:true}).waitFor();
    db=await snapshot(page);assert.equal(db.pronunciationRequests.length,checkpoint?2:1);
    assert.equal(db.pronunciationProviderCalls,1);assert.equal(db.pronunciationCallbacks,0);
    assert.ok(db.pronunciationRequests.every(request=>request.body.request_id===draft.requestId&&request.body.audio===draft.audio));
    assert.deepEqual(await pendingPronunciation(page),[]);assertPronunciationOnly(db);
  },true);

  await scenario('F2E2f confirmed marker survives cleanup failure without reconstructing a score after reload','pronunciation',async page=>{
    await page.evaluate(()=>{
      const original=Storage.prototype.removeItem;
      Storage.prototype.removeItem=function(key){
        if(String(key).startsWith(window.KGPronunciation.storagePrefix))
          throw new DOMException('Synthetic recording removal failure','QuotaExceededError');
        return original.call(this,key);
      };
    });
    await recordPronunciation(page);
    await pronunciationPanel(page).getByText(/Recording recovery could not be verified/).waitFor();
    await pronunciationSettled(page);
    const [draft]=await pendingPronunciation(page),[marker]=await pronunciationMarkers(page);
    assert.equal(marker.requestId,draft.requestId);assert.equal(marker.status,'saved');
    assert.equal(await page.locator('[data-pron-result]').count(),0);
    let db=await snapshot(page);assert.equal(db.pronunciationCallbacks,0);assert.equal(db.pronunciationEvents.length,0);
    await page.reload({waitUntil:'load'});
    await pronunciationPanel(page).getByRole('button',{name:'Check original result',exact:true}).waitFor();
    assert.deepEqual(await pendingPronunciation(page),[draft]);
    assert.equal((await snapshot(page)).pronunciationRequests.length,1,'Listing a saved marker must not replay or remove the original');
    await pronunciationPanel(page).getByRole('button',{name:'Check original result',exact:true}).click();
    await pronunciationPanel(page).locator(':scope > [role="status"]',{hasText:/^Saved earlier\. Your pronunciation history has the confirmed result\.$/}).waitFor();
    db=await snapshot(page);
    assert.equal(db.pronunciationRequests.length,1);assert.equal(db.pronunciationProviderCalls,1);
    assert.equal(db.pronunciationCallbacks,0);assert.equal(db.pronunciationEvents.length,1);
    assert.equal(await page.locator('[data-pron-result]').count(),0);
    assert.equal(await pronunciationPanel(page).getByText(/Score:/).count(),0,
      'A compact local marker cannot reconstruct the provider feedback that was already discarded');
    assert.deepEqual(await pendingPronunciation(page),[]);assertPronunciationOnly(db);
  },true);

  for(const [kind,patch] of [['owner',{ownerId:'11000000-0000-4000-8000-000000000099'}],
    ['language',{languageCode:'ja'}],['revision',{revision:18}],['target',null]])await scenario(
    'F2E2f late assessment after '+kind+' change retains its original request without applying a score','pronunciation',async page=>{
      await page.evaluate(()=>window.__kgF1.fault('kg-pronounce','hold'));
      await recordPronunciation(page);
      await page.waitForFunction(()=>window.__kgF1.snapshot().pronunciationRequests.length===1);
      const [draft]=await pendingPronunciation(page);
      if(patch)await page.evaluate(patch=>window.__kgF1.changeScope(patch),patch);
      else await page.getByRole('button',{name:'Change fixture target',exact:true}).click();
      await page.evaluate(()=>window.__kgF1.release());await pronunciationSettled(page);
      const db=await snapshot(page);
      assert.equal(db.pronunciationRequests.length,1);assert.equal(db.pronunciationProviderCalls,1);
      assert.equal(db.pronunciationCallbacks,0);assert.equal(db.pronunciationEvents.length,0);
      assert.equal(await page.locator('[data-pron-result]').count(),0);assert.deepEqual(await pendingPronunciation(page),[draft]);
      if(kind==='owner'||kind==='language')assert.equal(await pronunciationPanel(page).count(),0,
        'Another account or language cannot reveal the original reference text or recording');
      if(kind==='revision'){
        await pronunciationPanel(page).getByText(/Permissions changed/).waitFor();
        assert.equal(await pronunciationPanel(page).getByRole('button',{name:'Check original result',exact:true}).isDisabled(),true);
      }
      if(kind==='owner'){
        await page.evaluate(()=>window.__kgF1.changeScope({ownerId:'11000000-0000-4000-8000-000000000001'}));
        await pronunciationPanel(page).getByRole('button',{name:'Check original result',exact:true}).click();
        await pronunciationPanel(page).getByText('Pronunciation score saved. Score: 95/100.',{exact:true}).waitFor();
        const recovered=await snapshot(page);
        assert.deepEqual(recovered.pronunciationRequests[1],recovered.pronunciationRequests[0]);
        assert.equal(recovered.pronunciationProviderCalls,1);assert.equal(recovered.pronunciationCallbacks,0);
      }
      assertPronunciationOnly(db);
    },true);

  for(const boundary of ['microphone','decode','session'])await scenario(
    'F2E2f late '+boundary+' cannot send an earlier owner recording','pronunciation',async page=>{
      await page.evaluate(kind=>window.__kgF1.pronunciationHold(kind),boundary);
      await pronunciationComponent(page).getByRole('button',{name:'Check fixture pronunciation',exact:true}).click();
      if(boundary!=='microphone')await pronunciationComponent(page).getByRole('button',{name:/^Stop ·/}).click();
      await page.waitForFunction(kind=>window.__kgF1.pronunciationWaiting().includes(kind),boundary);
      const original=await pendingPronunciation(page);
      await page.evaluate(()=>window.__kgF1.changeScope({ownerId:'11000000-0000-4000-8000-000000000099'}));
      await page.evaluate(kind=>window.__kgF1.pronunciationRelease(kind),boundary);
      await pronunciationSettled(page);
      await page.waitForFunction(()=>window.__kgF1.pronunciationRecording().stoppedTracks===1);
      const db=await snapshot(page);
      assert.equal(db.pronunciationRequests.length,0);assert.equal(db.pronunciationProviderCalls,0);
      assert.equal(db.pronunciationCallbacks,0);assert.equal(db.pronunciationEvents.length,0);
      assert.equal(await page.locator('[data-pron-result]').count(),0);assert.deepEqual(await pendingPronunciation(page),original);
      assert.equal(await pronunciationPanel(page).count(),0);assertPronunciationOnly(db);
    },true);

  await scenario('F2E2f explicit local discard survives reload and never resubmits a removed recording','pronunciation',async page=>{
    await page.evaluate(()=>window.__kgF1.fault('kg-pronounce','lost-ack'));
    await recordPronunciation(page);await pronunciationSettled(page);
    const [draft]=await pendingPronunciation(page);
    await pronunciationPanel(page).getByRole('button',{name:'Remove local recording',exact:true}).click();
    await pronunciationPanel(page).getByText(/local recording was removed/).first().waitFor();
    assert.deepEqual(await pendingPronunciation(page),[]);
    const [marker]=await pronunciationMarkers(page);assert.equal(marker.status,'discarded');assert.equal(marker.requestId,draft.requestId);
    assert.ok(!Object.hasOwn(marker,'audio'));assert.ok(!Object.hasOwn(marker,'text'));
    await page.reload({waitUntil:'load'});
    assert.equal(await pronunciationPanel(page).count(),0);
    const db=await snapshot(page);assert.equal(db.pronunciationRequests.length,1);assert.equal(db.pronunciationProviderCalls,1);
    assert.equal(db.pronunciationCallbacks,0);assert.equal(db.pronunciationEvents.length,0);
    assert.equal(db.tables.kg_chart_pronunciation_attempts.length,1,'Removing local bytes does not claim to undo an already saved server assessment');
    assertPronunciationOnly(db);
  },true);

  for(const outcome of ['saved','discarded'])await scenario(
    'F2E2f another tab '+outcome+' removes phantom recovery without reviving a prior pronunciation callback','pronunciation',async page=>{
      await page.evaluate(()=>window.__kgF1.fault('kg-pronounce','lost-ack'));
      await recordPronunciation(page);await pronunciationSettled(page);
      const [draft]=await pendingPronunciation(page);
      const other=await page.context().newPage(),errors=[];
      other.on('pageerror',error=>errors.push(error.message));
      try{
        await other.goto(page.url(),{waitUntil:'load'});
        const card=pronunciationPanel(other).locator('[data-pron-request="'+draft.requestId+'"]');
        await card.getByText('Native 0',{exact:true}).waitFor();
        assert.equal((await snapshot(other)).pronunciationRequests.length,1,'Opening another tab only lists the pending original');
        await card.getByRole('button',{name:outcome==='saved'?'Check original result':'Remove local recording',exact:true}).click();
        await pronunciationPanel(other).getByText(outcome==='saved'?/Pronunciation score saved\./:/local recording was removed/).first().waitFor();
        await pronunciationPanel(page).locator('[data-pron-request="'+draft.requestId+'"]').waitFor({state:'hidden'});
        await pronunciationComponent(page).getByRole('button',{name:'Check original result',exact:true}).waitFor({state:'hidden'});
        assert.equal(await page.locator('[data-pron-result]').count(),0,'A second tab cannot suggest a score for the original component');
        const first=await snapshot(page),second=await snapshot(other);
        assert.equal(first.pronunciationRequests.length,1);assert.equal(first.pronunciationCallbacks,0);
        assert.equal(first.pronunciationEvents.length,0,'Storage reconciliation alone cannot publish a saved-score event');
        assert.equal(second.pronunciationRequests.length,outcome==='saved'?2:1);
        assert.equal(second.pronunciationProviderCalls,1);assert.equal(second.pronunciationCallbacks,0);
        assert.deepEqual(await pendingPronunciation(page),[]);
        const [marker]=await pronunciationMarkers(page);assert.equal(marker.requestId,draft.requestId);assert.equal(marker.status,outcome);
        assert.ok(!Object.hasOwn(marker,'audio'));assert.ok(!Object.hasOwn(marker,'text'));
        assertPronunciationOnly(first);assertPronunciationOnly(second);assert.deepEqual(errors,[]);
      }finally{await other.close();}
    },true);

  await scenario('F2E2f offline facade and unknown authority cannot assess or queue a restricted recording','pronunciation',async page=>{
    await page.evaluate(()=>{window.KGOffline={client:window.__fakeClient};});
    await recordPronunciation(page);
    await pronunciationPanel(page).getByText(/requires verified online assessment/).waitFor();await pronunciationSettled(page);
    const [draft]=await pendingPronunciation(page);
    assert.equal((await snapshot(page)).pronunciationRequests.length,0);
    await page.evaluate(()=>{delete window.KGOffline;window.__kgF1.changeScope({policyState:'unknown'});});
    assert.equal(await pronunciationPanel(page).count(),0);
    assert.equal(await page.locator('[data-pron-result]').count(),0);
    await page.evaluate(()=>window.__kgF1.changeScope({policyState:'restricted'}));
    await pronunciationPanel(page).getByRole('button',{name:'Check original result',exact:true}).click();
    await pronunciationPanel(page).getByText('Pronunciation score saved. Score: 95/100.',{exact:true}).waitFor();
    const db=await snapshot(page);assert.equal(db.pronunciationRequests.length,1);
    assert.equal(db.pronunciationRequests[0].body.request_id,draft.requestId);assert.equal(db.pronunciationCallbacks,0);
    assertPronunciationOnly(db);
  },true);

  await scenario('F2E2f activation-off legacy pronunciation retains its original transport and feedback','pronunciation',async page=>{
    await recordPronunciation(page);await pronunciationComponent(page).locator('[data-pron-result]').waitFor();
    const db=await snapshot(page),[request]=db.pronunciationRequests;
    assert.equal(db.pronunciationRequests.length,1);assert.equal(db.pronunciationProviderCalls,1);
    assert.equal(request.body.request_id,undefined);assert.equal(request.body.expected_revision,undefined);
    assert.equal(db.pronunciationCallbacks,1);assert.deepEqual(await pendingPronunciation(page),[]);
    assert.deepEqual(await pronunciationMarkers(page),[]);assert.equal(await pronunciationPanel(page).count(),0);
    assertPronunciationOnly(db);
  },false,{policyState:'legacy'});

  for (const kind of ['word', 'sentence']) {
    await scenario(`${kind}: failed session, visible unsaved state, repeated retry clicks`, kind, async page => {
      await page.evaluate(table => window.__kgF1.fault(table, 'fail'), sessions);
      await complete(page, kind);
      const db = await unsaved(page);
      assert.equal(db.tables[sessions].length, 0);
      assert.equal(db.tables[answers].length, 0);
      await page.getByRole('button', {name: 'Retry save', exact: true}).evaluate(button => { button.click(); button.click(); });
      await saved(page, kind);
    });
    await scenario(`${kind}: failed answers survive full page reload and explicit retry`, kind, async page => {
      await page.evaluate(table => window.__kgF1.fault(table, 'fail'), answers);
      await complete(page, kind);
      const db = await unsaved(page);
      assert.equal(db.tables[sessions].length, 1);
      assert.equal(db.tables[answers].length, 0);
      const id = db.tables[sessions][0].id;
      await page.reload({waitUntil: 'load'});
      await page.getByRole('region', {name: 'Quiz save recovery'}).waitFor();
      await unsaved(page);
      await page.getByRole('button', {name: 'Retry save', exact: true}).click();
      assert.equal((await saved(page, kind)).tables[sessions][0].id, id);
    });
    await scenario(`${kind}: committed answers with lost response recover without duplicate rows`, kind, async page => {
      await page.evaluate(table => window.__kgF1.fault(table, 'lost-ack'), answers);
      await complete(page, kind);
      const db = await unsaved(page);
      assert.equal(db.tables[sessions].length, 1);
      assert.equal(db.tables[answers].length, 4);
      const ids = db.tables[answers].map(row => row.id).sort();
      await page.getByRole('button', {name: 'Retry save', exact: true}).click();
      assert.deepEqual((await saved(page, kind)).tables[answers].map(row => row.id).sort(), ids);
    });
    await scenario(`${kind}: permission denial is retained and replay requires regrant`, kind, async page => {
      await page.evaluate(table => window.__kgF1.fault(table, 'deny'), answers);
      await complete(page, kind);
      const first = await unsaved(page, true);
      assert.equal(first.tables[sessions].length, 1);
      assert.equal(first.tables[answers].length, 0);
      await page.getByRole('button', {name: 'Retry save', exact: true}).click();
      await unsaved(page, true);
      assert.equal((await snapshot(page)).tables[answers].length, 0);
      await page.evaluate(() => window.__kgF1.permit(true));
      await page.getByRole('button', {name: 'Retry save', exact: true}).click();
      await saved(page, kind);
    });
    await scenario(`${kind}: durable device receipt uses honest queued wording`, kind, async page => {
      await page.evaluate(() => window.__kgF1.destination('device'));
      await complete(page, kind);
      await saved(page, kind, true);
    });
  }
  await scenario('word: committed session with lost acknowledgment reuses the same session', 'word', async page => {
    await page.evaluate(table => window.__kgF1.fault(table, 'lost-ack'), sessions);
    await complete(page, 'word');
    const first = await unsaved(page);
    assert.equal(first.tables[sessions].length, 1);
    assert.equal(first.tables[answers].length, 0);
    assert.equal(first.requests.filter(request => request.table === sessions).length, 1, 'A network failure is not a schema fallback');
    await page.getByRole('button', {name: 'Retry save', exact: true}).click();
    assert.equal((await saved(page, 'word')).tables[sessions][0].id, first.tables[sessions][0].id);
  });
  await scenario('word: leaving and reopening during saving receives completion without stale recovery UI', 'word', async page => {
    await page.evaluate(table => window.__kgF1.fault(table, 'hold'), answers);
    await complete(page, 'word');
    await page.getByRole('status').filter({hasText: 'Saving…'}).waitFor();
    await page.getByRole('button', {name: 'Leave quiz view', exact: true}).click();
    await page.getByText('Outside quiz', {exact: true}).waitFor();
    await page.getByRole('button', {name: 'Reopen quiz view', exact: true}).click();
    await page.getByRole('region', {name: 'Quiz save recovery'}).waitFor();
    await page.evaluate(() => window.__kgF1.release());
    await page.getByRole('region', {name: 'Quiz save recovery'}).waitFor({state: 'detached'});
    assert.equal(await page.getByText('Saving…', {exact: true}).count(), 0);
    const db = await snapshot(page);
    assert.equal(db.tables[sessions].length, 1);
    assert.equal(db.tables[answers].length, 4);
  });
  await scenario('word: recovery-storage failure is visible during the quiz and saves after storage recovers', 'word', async page => {
    await page.evaluate(() => {
      window.__kgOriginalStorageSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (String(key).startsWith('kg-chart-quiz-recovery-v1:')) throw new DOMException('Synthetic quota failure', 'QuotaExceededError');
        return window.__kgOriginalStorageSet.call(this, key, value);
      };
    });
    await complete(page, 'word', async (current, index) => {
      if (index !== 0) return;
      await current.getByRole('alert').filter({hasText: 'A recovery copy could not be saved'}).waitFor();
      assert.equal(await current.getByRole('button', {name: 'Download answers', exact: true}).count(), 1);
      const db = await snapshot(current);
      assert.equal(db.tables[sessions].length, 0);
      assert.equal(db.tables[answers].length, 0);
      assert.equal(db.callbacks, 0);
    });
    await page.getByRole('alert').filter({hasText: 'A recovery copy could not be saved'}).waitFor();
    const db = await snapshot(page);
    assert.equal(db.requests.length, 0, 'No remote INSERT before the entire draft is durable');
    assert.equal(db.callbacks, 0);
    assert.equal(db.levelCalls, 0);
    await page.evaluate(() => { Storage.prototype.setItem = window.__kgOriginalStorageSet; });
    await page.getByRole('button', {name: 'Retry save', exact: true}).click();
    await saved(page, 'word');
  });
  for (const kind of ['word', 'sentence']) {
    await scenario('F2E1a ' + kind + ': actual quiz uses atomic RPC and recovers a lost reply after reload', kind, async page => {
      const rpc = 'kg_chart_f2_save_recovery_quiz';
      await page.evaluate(name => window.__kgF1.fault(name, 'lost-ack'), rpc);
      await complete(page, kind);
      const pending = await unsaved(page);
      assert.equal(pending.requests.length, 1);
      assert.equal(pending.requests[0].table, rpc);
      assert.equal(pending.tables[sessions].length, 1);
      assert.equal(pending.tables[answers].length, 4);
      await page.reload({waitUntil:'load'});
      await page.getByRole('button', {name: /Retry save/}).first().click();
      await page.getByText('✓ Results saved', {exact:true}).waitFor();
      if(kind==='word')await page.waitForFunction(name=>window.__kgF1.snapshot().levelRequests.some(request=>request.name===name),levelCheckRpc);
      const db = await snapshot(page);
      assert.equal(db.requests.length, 2);
      assert.deepEqual(db.requests[0], db.requests[1]);
      assert.equal(db.tables[sessions].length, 1);
      assert.equal(db.tables[answers].length, 4);
      assert.equal(db.callbacks, 0, 'Restricted confirmation must not enter legacy saved-session callbacks');
      assert.equal(db.ratingCalls, 0);
      assert.equal(db.levelCalls, 0);
      assert.equal(levelCalls(db,levelCheckRpc).length,kind==='word'?1:0,
        'Only a confirmed MCQ recovery may trigger the new restricted advancement contract');
      assert.equal(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('kg-chart-quiz-recovery-v1:')).length), 0);
    }, true);
  }
  await scenario('F2E1b actual typing copy: corrected mistake is completed, original timed draft retries after reload', 'typing', async page => {
    const rpc='kg_chart_f2_save_timed_quiz';
    await page.evaluate(name=>window.__kgF1.fault(name,'lost-ack'),rpc);
    await page.getByRole('button',{name:'Start',exact:true}).click();
    const target=await page.locator('[aria-label^="Native "]').getAttribute('aria-label');
    await page.getByRole('textbox',{name:'Type here'}).fill('wrong');
    await page.getByRole('textbox',{name:'Type here'}).fill(target);
    await page.getByRole('button',{name:'← Back',exact:true}).click();
    await unsaved(page);
    let db=await snapshot(page);
    assert.equal(db.requests.length,1);
    const first=db.requests[0];
    assert.equal(first.table,rpc);
    assert.equal(first.args.p_session.correct_answers,1);
    assert.equal(first.args.p_answers[0].is_correct,false);
    assert.equal(first.args.p_answers[0].answer_text,'wrong');
    await page.reload({waitUntil:'load'});
    await page.getByRole('region',{name:'Quiz save recovery'}).getByRole('button',{name:'Retry save',exact:true}).click();
    await page.getByText('✓ Results saved',{exact:true}).waitFor();
    db=await snapshot(page);
    assert.deepEqual(db.requests[0],db.requests[1]);
    assert.equal(db.tables[sessions].length,1);
    assert.equal(db.tables[answers].length,1);
  },true);
  await scenario('F2E1b actual speaking paragraph: denied receipt retained; retry preserves duration and evidence', 'speaking', async page => {
    const rpc='kg_chart_f2_save_timed_quiz';
    await page.evaluate(name=>window.__kgF1.fault(name,'deny'),rpc);
    await page.getByRole('button',{name:/Whole paragraph/}).click();
    await page.getByTitle('Peek at this line').first().click();
    await page.getByRole('button',{name:/Reveal all and check/}).click();
    await page.getByRole('button',{name:/I said it all/}).click();
    await unsaved(page,true);
    let db=await snapshot(page);
    assert.equal(db.requests.length,1);
    assert.equal(db.requests[0].args.p_session.correct_answers,3);
    assert.equal(db.requests[0].args.p_session.total_questions,4);
    assert.equal(db.tables[sessions].length,0);
    await page.getByRole('button',{name:'Retry save',exact:true}).click();
    await page.getByText('✓ Results saved',{exact:true}).waitFor();
    db=await snapshot(page);
    assert.deepEqual(db.requests[0],db.requests[1]);
    assert.equal(db.tables[answers].length,4);
  },true);
  for(const [mode,label] of [['phrase_to_picture','Phrase → Picture'],['listen_to_picture','Listen → Picture'],['picture_to_phrase','Picture → Phrase']]) {
    await scenario('F2E1c actual '+mode+': ordered visible options survive lost acknowledgement and reload', 'colour', async page => {
      const rpc='kg_chart_f2_save_colour_quiz';
      await page.evaluate(name=>window.__kgF1.fault(name,'lost-ack'),rpc);
      await page.getByRole('button',{name:new RegExp(label)}).click();
      await page.getByRole('button',{name:/^Start Quiz/}).click();
      const evidence=[];
      for(let i=0;i<4;i++){
        const target=await page.locator('[data-colour-target]').getAttribute('data-colour-target');
        const opts=await page.locator('[data-colour-option]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-colour-option')));
        const selected=opts[i%opts.length];
        evidence.push({phrase_id:target,selected_phrase_id:selected,option_ids:opts});
        await page.locator('[data-colour-option]').nth(i%opts.length).click();
        await page.getByRole('button',{name:i===3?/See Results/:/Next →/}).click();
      }
      await unsaved(page);
      let db=await snapshot(page);
      assert.equal(db.requests.length,1);
      const original=db.requests[0];
      assert.equal(original.table,rpc);
      assert.equal(original.args.p_mode,mode);
      assert.deepEqual(original.args.p_questions.map(({answered_at,...q})=>q),evidence);
      assert.equal(original.args.p_session.correct_answers,evidence.filter(q=>q.phrase_id===q.selected_phrase_id).length);
      assert.equal(db.tables[answers].length,0);
      await page.reload({waitUntil:'load'});
      await page.getByRole('region',{name:'Quiz save recovery'}).getByRole('button',{name:'Retry save',exact:true}).click();
      await page.getByText('✓ Results saved',{exact:true}).waitFor();
      db=await snapshot(page);
      assert.deepEqual(db.requests[0],db.requests[1]);
      assert.equal(db.tables[sessions].length,1);
      assert.equal(db.tables[answers].length,0);
      assert.equal(Object.keys(db.colourReceipts).length,1);
    },true);
  }
  await scenario('F2E1c actual colour: partial evidence is recoverable after leaving, without invented questions', 'colour', async page => {
    await page.getByRole('button',{name:/^Start Quiz/}).click();
    const target=await page.locator('[data-colour-target]').getAttribute('data-colour-target');
    await page.locator('[data-colour-option]').first().click();
    await page.getByRole('button',{name:'← Back',exact:true}).click();
    await page.getByRole('region',{name:'Quiz save recovery'}).waitFor();
    await page.reload({waitUntil:'load'});
    await page.getByRole('region',{name:'Quiz save recovery'}).getByRole('button',{name:'Retry save',exact:true}).click();
    await page.getByText('✓ Results saved',{exact:true}).waitFor();
    const db=await snapshot(page);
    assert.equal(db.requests.length,1);
    assert.equal(db.requests[0].args.p_questions.length,1);
    assert.equal(db.requests[0].args.p_questions[0].phrase_id,target);
    assert.equal(db.tables[answers].length,0);
  },true);
  const ratingWrites=db=>db.ratingRequests.filter(r=>r.name==='kg_chart_f2_save_progress');
  const ratingRegion=page=>page.getByRole('region',{name:'Rating recovery'});
  const dialog=page=>page.getByRole('dialog',{name:'Confirm rating change'});
  await scenario('F2E2a actual rating hook: baseline conflict is retained, reviewed and archived explicitly', 'ratings', async page=>{
    await page.getByRole('button',{name:'Rate fixture word'}).click();
    await dialog(page).getByText(/Current server rating: Not rated · version 0/).waitFor();
    assert.equal(ratingWrites(await snapshot(page)).length,0,'No mutation before confirmation');
    await page.evaluate(()=>window.__kgF1.externalRating(window.__kgF1.words[0].id,2));
    await dialog(page).getByRole('button',{name:'Confirm rating',exact:true}).click();
    await ratingRegion(page).getByText(/original rating or permission version conflicts/i).waitFor();
    assert.equal(ratingWrites(await snapshot(page))[0].args.p_expected_version,0);
    await ratingRegion(page).getByRole('button',{name:'Review current rating'}).click();
    await ratingRegion(page).getByText(/Current server rating: Can't use in conversation · version 1/).waitFor();
    await ratingRegion(page).getByRole('button',{name:'Keep server rating and archive change'}).click();
    await ratingRegion(page).getByText(/Original change archived/).waitFor();
    assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('kg-chart-rating-archive-v1:')).length),1);
    await page.getByRole('button',{name:'Rate fixture word'}).click();
    await dialog(page).getByText(/version 1/).waitFor();
    await dialog(page).getByRole('button',{name:'Confirm rating',exact:true}).click();
    await ratingRegion(page).getByText('Rating confirmed.',{exact:true}).waitFor();
    const db=await snapshot(page),writes=ratingWrites(db);
    assert.equal(writes.length,2);
    assert.equal(writes[1].args.p_expected_version,1);
    assert.notEqual(writes[0].args.p_event_id,writes[1].args.p_event_id);
    assert.equal(db.tables.kg_chart_user_ratings[0].rating,4);
    assert.equal(db.requests.length,0,'No raw rating mutation');
  },true);
  await scenario('F2E2a actual rating hook: lost response, reload and historical acknowledgement never restore old state', 'ratings', async page=>{
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_f2_save_progress','lost-ack'));
    await page.getByRole('button',{name:'Rate fixture word'}).click();
    await dialog(page).getByRole('button',{name:'Confirm rating',exact:true}).click();
    await ratingRegion(page).getByText(/rating server did not confirm/i).waitFor();
    await page.evaluate(()=>window.__kgF1.externalRating(window.__kgF1.words[0].id,1));
    await page.reload({waitUntil:'load'});
    await ratingRegion(page).getByRole('button',{name:'Retry original rating'}).click();
    await ratingRegion(page).getByText(/newer server rating is shown/).waitFor();
    const db=await snapshot(page),writes=ratingWrites(db);
    assert.deepEqual(writes[0],writes[1]);
    assert.equal(db.tables.kg_chart_user_ratings[0].rating,1);
    assert.equal(await page.locator('[data-fixture-rating]').getAttribute('data-fixture-rating'),'1');
    assert.equal(Object.keys(db.ratingReceipts).length,1);
  },true);
  await scenario('F2E2a actual Cards: no optimistic sort, confirmed rating and versioned Undo deletion', 'rating-cards', async page=>{
    await page.locator('.flip-card').first().waitFor();
    await page.keyboard.press('Space');await page.keyboard.press('5');
    await dialog(page).getByText(/version 0/).waitFor();
    assert.equal(await page.getByRole('button',{name:/To sort \(4\)/,includeHidden:true}).count(),1);
    await dialog(page).getByRole('button',{name:'Confirm rating',exact:true}).click();
    await page.getByRole('button',{name:/To sort \(3\)/}).waitFor();
    await page.getByRole('button',{name:/Undo/}).click();
    await dialog(page).getByText(/version 1/).waitFor();
    await dialog(page).getByText('New rating: Not rated',{exact:true}).waitFor();
    await dialog(page).getByRole('button',{name:'Confirm rating',exact:true}).click();
    await page.getByRole('button',{name:/To sort \(4\)/}).waitFor();
    const db=await snapshot(page),writes=ratingWrites(db);
    assert.equal(writes.length,2);assert.equal(writes[1].args.p_operation,'rating_delete');
    assert.equal(writes[1].args.p_expected_version,1);
    assert.equal(db.tables.kg_chart_user_ratings.length,0);
    assert.equal(db.ratingVersions[writes[1].args.p_vocabulary_id],2);
  },true);
  const chartCard=page=>page.locator('#chart-card-22000000-0000-4000-8000-000000000001');
  const wordDetail=page=>page.locator('.fixed.inset-0').filter({has:page.locator('h2').filter({hasText:/^Native 0$/})});
  const detailRating=page=>wordDetail(page).getByRole('button',{name:/Understand but can't use/,includeHidden:true});
  const pendingRatings=page=>page.evaluate(()=>Object.keys(localStorage)
    .filter(key=>key.startsWith('kg-chart-rating-recovery-v1:')).map(key=>JSON.parse(localStorage.getItem(key))));
  const expectFocus=async locator=>{
    const element=await locator.elementHandle();
    await locator.page().waitForFunction(el=>document.activeElement===el,element);
  };
  async function openWordDetail(page){
    await chartCard(page).getByText('Native 0',{exact:true}).click();
    await wordDetail(page).getByRole('button',{name:'Close',exact:true}).waitFor();
    assert.deepEqual(await wordDetail(page).evaluate(el=>({position:getComputedStyle(el).position,z:getComputedStyle(el).zIndex})),
      {position:'fixed',z:'50'},'Use the actual positioned word-detail layer');
  }

  // R2: use the real styled rating and flag consumers in the same Chart.
  // No synthetic modal implementation and no forced user clicks.
  const queuedRating=page=>page.locator('[role="dialog"][aria-label="Confirm rating change"]');
  const startHeldRating=async(page,batch=false)=>{
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_f2_my_progress_state','hold'));
    if(batch){
      await chartCard(page).hover();
      await chartCard(page).getByTitle("Don't know",{exact:true}).click();
    }else{
      await openWordDetail(page);
      await detailRating(page).click();
    }
    await page.waitForFunction(()=>window.__kgF1.snapshot().ratingRequests.some(r=>r.name==='kg_chart_f2_my_progress_state'));
    assert.equal(ratingWrites(await snapshot(page)).length,0);
    assert.equal(await queuedRating(page).count(),0,'Baseline is genuinely still pending');
  };
  const rootAttributes=page=>page.locator('#root').evaluate(el=>({inert:el.getAttribute('inert'),hidden:el.getAttribute('aria-hidden')}));
  const assertIsolated=async page=>{
    assert.deepEqual(await rootAttributes(page),{inert:'',hidden:'true'});
    assert.equal(await page.getByRole('dialog').count(),1,'Exactly one accessible dialog owns the surface');
  };
  const observeIsolation=page=>page.evaluate(()=>{
    const root=document.getElementById('root');window.__r2Isolation=[];
    new MutationObserver(records=>{for(const rec of records)window.__r2Isolation.push({
      attribute:rec.attributeName,old:rec.oldValue,inert:root.getAttribute('inert'),hidden:root.getAttribute('aria-hidden')});
    }).observe(root,{attributes:true,attributeOldValue:true,attributeFilter:['inert','aria-hidden']});
  });
  const assertUnbrokenIsolation=async page=>{
    const records=await page.evaluate(()=>window.__r2Isolation);
    assert.deepEqual(records,[],'Root isolation attributes must not be touched between dialogs');
  };
  const openFlagWhileHeld=async(page,batch=false)=>{
    if(batch)return openBatchFlags(page);
    await wordDetail(page).getByTitle('Report an issue',{exact:true}).click();
    const f=flagDialog(page);await f.waitFor();return f;
  };
  const releaseIntoQueue=async(page,flag)=>{
    await page.evaluate(()=>window.__kgF1.release());
    await queuedRating(page).waitFor({state:'attached'});
    assert.equal(await queuedRating(page).isVisible(),false);
    assert.equal(await queuedRating(page).evaluate(el=>el.parentElement.inert&&el.parentElement.getAttribute('aria-hidden')==='true'),true);
    await assertIsolated(page);
    assert.equal(await flag.evaluate(el=>el.contains(document.activeElement)),true);
    assert.equal(await dialog(page).count(),0);
    // Even a direct synthetic activation of a waiting button is ignored.
    await queuedRating(page).locator('button').last().evaluate(el=>el.click());
    assert.equal(ratingWrites(await snapshot(page)).length,0);
  };
  const assertCompositionEscape=async(page,flag,notes)=>{
    const input=flag.locator('textarea');
    await input.focus();
    await input.evaluate(el=>{
      el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:'あ'}));
      el.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
      el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'あ'}));
    });
    assert.equal(await flag.isVisible(),true,'Composition-tracked Escape must not dismiss the editor');
    await input.evaluate(el=>{
      el.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true,isComposing:true}));
    });
    assert.equal(await flag.isVisible(),true,'Native composing Escape must not dismiss the editor');
    assert.equal(await input.inputValue(),notes);
    await expectFocus(input);
  };

  await scenario('R2 styled detail: late rating queues behind single report; pointer close and explicit confirm retain original flag', 'rating-flags', async page=>{
    await page.locator('#root').evaluate(el=>el.setAttribute('aria-hidden','false'));
    await startHeldRating(page);
    const flag=await openFlagWhileHeld(page);
    const notes='Original overlapping report — စမ်းသပ်',suggestion='सुधार';
    await flag.locator('input').fill(suggestion);await flag.locator('textarea').fill(notes);
    await flag.locator('textarea').focus();
    await observeIsolation(page);
    await releaseIntoQueue(page,flag);
    await expectFocus(flag.locator('textarea'));
    await assertCompositionEscape(page,flag,notes);
    await page.evaluate(()=>document.querySelector('#root button').focus());
    assert.equal(await flag.evaluate(el=>el.contains(document.activeElement)),true);
    await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
    await expectFocus(flag.locator('textarea'));
    await page.evaluate(name=>window.__kgF1.fault(name,'fail'),flagRpc);
    await flag.getByRole('button',{name:'Submit Flag',exact:true}).click();
    await flag.getByText('0 of 1 flags confirmed.',{exact:true}).waitFor();
    await flag.getByRole('button',{name:'Retry exact flags',exact:true}).click({trial:true});
    const [original]=await pendingFlags(page);assert.ok(original);
    assert.equal(original.flags[0].notes,notes);assert.equal(original.flags[0].suggestion,suggestion);
    const exported=await flagDownload(page,flag.getByRole('button',{name:'Download pending flags',exact:true}));
    assert.deepEqual(exported.draft,original);
    await flag.getByRole('button',{name:'Close and keep pending flags',exact:true}).click();
    await flag.waitFor({state:'hidden'});await dialog(page).waitFor();
    await assertIsolated(page);await assertUnbrokenIsolation(page);
    await expectFocus(dialog(page).getByRole('button',{name:'Cancel',exact:true}));
    await page.keyboard.press('Shift+Tab');await expectFocus(dialog(page).getByRole('button',{name:'Confirm rating',exact:true}));
    assert.equal(ratingWrites(await snapshot(page)).length,0);
    await dialog(page).getByRole('button',{name:'Confirm rating',exact:true}).click();
    await queuedRating(page).waitFor({state:'detached'});
    await page.locator('[data-fixture-rating="4"]').waitFor({state:'attached'});
    assert.deepEqual(await rootAttributes(page),{inert:null,hidden:'false'});
    await page.waitForFunction(()=>{
      const el=document.activeElement;
      return el?.isConnected&&el!==document.body&&document.getElementById('root').contains(el)&&!el.closest('[inert],[aria-hidden="true"]');
    });
    assert.deepEqual(await pendingFlags(page),[original]);
    assert.equal((await snapshot(page)).flagRequests.length,1);
    assert.equal(ratingWrites(await snapshot(page)).length,1);
    await flagRecovery(page).getByRole('button',{name:'Retry exact flags',exact:true}).click();
    await page.waitForFunction(()=>window.__kgF1.snapshot().flagRequests.length===2&&
      !Object.keys(localStorage).some(k=>k.startsWith('kg-chart-flag-recovery-v1:')));
    const db=await snapshot(page);
    assert.deepEqual(db.flagRequests[1].args,db.flagRequests[0].args);
    assert.equal(db.tables.kg_chart_flags.length,1);
    assertFlagOnlyRpc(db);
  },true);

  await scenario('R2 styled batch: keyboard dismissal serializes late review; composition and lost-ack draft stay intact','rating-flags',async page=>{
    await page.setViewportSize({width:390,height:844});
    await startHeldRating(page,true);
    const flag=await openFlagWhileHeld(page,true);
    const notes='Original batch overlap — 日本語';
    await flag.locator('textarea').fill(notes);await flag.locator('textarea').focus();
    await observeIsolation(page);await releaseIntoQueue(page,flag);
    await assertCompositionEscape(page,flag,notes);
    await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
    await expectFocus(flag.locator('textarea'));
    await page.evaluate(name=>window.__kgF1.fault(name,'lost-ack'),flagRpc);
    await flag.getByRole('button',{name:'Flag 4 Items',exact:true}).click();
    await flag.getByRole('button',{name:'Retry exact flags',exact:true}).click({trial:true});
    const [original]=await pendingFlags(page);assert.equal(original.flags.length,4);
    assert.ok(original.flags.every(f=>f.notes===notes));
    await page.keyboard.press('Escape');
    await flag.waitFor({state:'hidden'});await dialog(page).waitFor();
    await assertIsolated(page);await assertUnbrokenIsolation(page);
    await expectFocus(dialog(page).getByRole('button',{name:'Cancel',exact:true}));
    await page.keyboard.press('Tab');await expectFocus(dialog(page).getByRole('button',{name:'Confirm rating',exact:true}));
    await page.keyboard.press('Escape');await queuedRating(page).waitFor({state:'detached'});
    assert.deepEqual(await rootAttributes(page),{inert:null,hidden:null});
    assert.equal(ratingWrites(await snapshot(page)).length,0);
    assert.deepEqual(await pendingFlags(page),[original]);
    await flagRecovery(page).getByRole('button',{name:'Retry exact flags',exact:true}).click();
    await page.waitForFunction(()=>window.__kgF1.snapshot().flagRequests.length===2&&
      !Object.keys(localStorage).some(k=>k.startsWith('kg-chart-flag-recovery-v1:')));
    const db=await snapshot(page);
    assert.deepEqual(db.flagRequests[1].args,db.flagRequests[0].args);
    assert.equal(db.tables.kg_chart_flags.length,4);
    assertFlagOnlyRpc(db);
  },true);

  await scenario('R2 flag closes before rating reply; exact preexisting root attributes restored after rating cancel','rating-flags',async page=>{
    await startHeldRating(page);
    const flag=await openFlagWhileHeld(page);
    await flag.getByRole('button',{name:'Cancel',exact:true}).click();
    await flag.waitFor({state:'hidden'});
    assert.deepEqual(await rootAttributes(page),{inert:null,hidden:null});
    await page.locator('#root').evaluate(el=>{el.setAttribute('inert','preexisting');el.setAttribute('aria-hidden','false');});
    await page.evaluate(()=>window.__kgF1.release());
    await dialog(page).waitFor();await assertIsolated(page);
    await dialog(page).getByRole('button',{name:'Cancel',exact:true}).click();
    await queuedRating(page).waitFor({state:'detached'});
    assert.deepEqual(await rootAttributes(page),{inert:'preexisting',hidden:'false'});
    assert.equal(ratingWrites(await snapshot(page)).length,0);
    assert.equal((await snapshot(page)).flagRequests.length,0);
  },true);

  for(const [kind,patch] of [
    ['owner',{ownerId:'11000000-0000-4000-8000-000000000002'}],
    ['language',{languageCode:'ja'}],['revision',{revision:18}]
  ])await scenario('R2 queued rating removed on '+kind+' change without stealing focus or unlocking flag editor','rating-flags',async page=>{
    await startHeldRating(page,true);
    // Flag Mode replaces the inline rating controls; keep the actual original
    // element before changing modes. Also retain the live batch opener, which
    // is still connected under the root's inert layer.
    const origin=await chartCard(page).getByTitle("Don't know",{exact:true}).elementHandle();
    const flag=await openFlagWhileHeld(page,true);
    const flagOrigin=await page.getByText('Submit Flags →',{exact:true}).elementHandle();
    await releaseIntoQueue(page,flag);
    await observeIsolation(page);
    await page.evaluate(patch=>window.__kgF1.changeScope(patch),patch);
    await queuedRating(page).waitFor({state:'detached'});
    await flag.getByRole('heading',{name:'Report context changed',exact:true}).waitFor();
    await assertIsolated(page);await assertUnbrokenIsolation(page);
    await expectFocus(flag.getByRole('button',{name:'Close',exact:true}));
    await page.keyboard.press('Escape');
    await flag.waitFor({state:'hidden'});
    assert.deepEqual(await rootAttributes(page),{inert:null,hidden:null});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await origin.evaluate(el=>document.activeElement===el),false,'No focus restore to obsolete rating scope');
    assert.equal(await flagOrigin.evaluate(el=>document.activeElement===el),false,'No focus restore to the old flag opener');
    assert.equal(ratingWrites(await snapshot(page)).length,0);
    assert.equal((await snapshot(page)).flagRequests.length,0);
  },true);

  await scenario('R2 late baseline from obsolete scope never opens after flag editor context change','rating-flags',async page=>{
    await startHeldRating(page);
    const flag=await openFlagWhileHeld(page);
    await page.evaluate(()=>window.__kgF1.changeScope({revision:18}));
    await flag.getByRole('heading',{name:'Report context changed',exact:true}).waitFor();
    await page.evaluate(()=>window.__kgF1.release());
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await queuedRating(page).count(),0);
    await assertIsolated(page);
    await flag.getByRole('button',{name:'Close',exact:true}).click();
    await flag.waitFor({state:'hidden'});
    assert.deepEqual(await rootAttributes(page),{inert:null,hidden:null});
    assert.equal(ratingWrites(await snapshot(page)).length,0);
  },true);

  // R2A: exercise the actual shared portals with a viewport shortened like a
  // mobile keyboard. No artificial controls, scroll spacers or CSS overrides.
  // getClientRects alone is insufficient: the target can be clipped by the
  // real overflow-y-auto card even while its DOM rect exists.
  const r2aSelector='button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])';
  const focusGeometry=portal=>portal.evaluate((el,selector)=>{
    const panel=el.firstElementChild;
    const controls=[...el.querySelectorAll(selector)].filter(node=>!node.disabled&&node.getClientRects().length>0&&!node.closest('[inert],[aria-hidden="true"]'));
    const clip=panel.getBoundingClientRect(),top=Math.max(0,clip.top+panel.clientTop),bottom=Math.min(innerHeight,clip.top+panel.clientTop+panel.clientHeight);
    const visible=node=>{
      const r=node.getBoundingClientRect();
      return r.top>=top-2&&r.bottom<=bottom+2&&r.left>=-2&&r.right<=innerWidth+2;
    };
    const active=controls.indexOf(document.activeElement);
    return {count:controls.length,active,visible:active>=0&&visible(controls[active]),lastVisible:visible(controls.at(-1)),
      overflow:panel.scrollHeight-panel.clientHeight,scrollTop:panel.scrollTop,background:[scrollX,scrollY]};
  },r2aSelector);
  const resetFocusScroll=portal=>portal.evaluate((el,selector)=>{
    const controls=[...el.querySelectorAll(selector)].filter(node=>!node.disabled&&node.getClientRects().length>0&&!node.closest('[inert],[aria-hidden="true"]'));
    controls[0].focus({preventScroll:true});
    el.firstElementChild.scrollTop=0;
  },r2aSelector);
  const assertScrollFocus=async(page,portal)=>{
    await portal.evaluate(async el=>{
      await Promise.all(el.firstElementChild.getAnimations().map(animation=>animation.finished.catch(()=>{})));
    });
    await resetFocusScroll(portal);
    const start=await focusGeometry(portal);
    assert(start.count>=2&&start.overflow>0,'The real dialog must have scrollable overflow and multiple enabled controls');
    assert.equal(start.active,0);
    assert.equal(start.lastVisible,false,'Last enabled control must actually be clipped before keyboard traversal');
    for(let i=1;i<=start.count;i++){
      await page.keyboard.press('Tab');
      const geometry=await focusGeometry(portal);
      assert.equal(geometry.active,i%start.count,'Forward Tab follows enabled control order and wraps inside the portal');
      assert.equal(geometry.visible,true,'Forward Tab must reveal the focused enabled control: '+JSON.stringify(geometry));
      assert.deepEqual(geometry.background,start.background,'Tab must not scroll the underlying page');
    }
    await resetFocusScroll(portal);
    const reverse=await focusGeometry(portal);
    assert.equal(reverse.lastVisible,false);
    for(let i=1;i<=start.count;i++){
      await page.keyboard.press('Shift+Tab');
      const geometry=await focusGeometry(portal);
      assert.equal(geometry.active,(start.count-i)%start.count,'Reverse Tab follows enabled control order and wraps inside the portal');
      assert.equal(geometry.visible,true,'Reverse Tab must reveal the focused enabled control: '+JSON.stringify(geometry));
      assert.deepEqual(geometry.background,reverse.background,'Shift+Tab must not scroll the underlying page');
    }
    await assertIsolated(page);
  };
  for(const kind of ['single','batch','rating'])await scenario('R2A real '+kind+' portal keeps Tab and Shift+Tab focus visible at narrow viewport','rating-flags',async page=>{
    await page.setViewportSize({width:390,height:844});
    await page.locator('#root').evaluate(el=>el.setAttribute('aria-hidden','false'));
    let portal;
    if(kind==='rating'){
      await openWordDetail(page);
      await detailRating(page).click();
      portal=dialog(page);
      await portal.waitFor();
    }else if(kind==='batch')portal=await openBatchFlags(page);
    else portal=await openWordFlag(page);
    await assertIsolated(page);
    // Shorten only the viewport; the real modal max-height and overflow rules
    // determine clipping. The rating dialog is shorter than the flag editor.
    await page.setViewportSize({width:390,height:kind==='rating'?180:280});
    await assertScrollFocus(page,portal);
    if(kind!=='rating'){
      const notes='Keep composed text 日本語';
      await portal.locator('textarea').fill(notes);
      await assertCompositionEscape(page,portal,notes);
    }
    await page.keyboard.press('Escape');
    await portal.waitFor({state:'hidden'});
    assert.deepEqual(await rootAttributes(page),{inert:null,hidden:'false'});
    assert.equal(ratingWrites(await snapshot(page)).length,0);
    assert.equal((await snapshot(page)).flagRequests.length,0);
  },true);

  // R2B: measure untouched entry focus with the viewport already short. Do
  // not use openBatchFlags here: it edits fields before returning the portal.
  const pendingModalBytes=page=>page.evaluate(()=>Object.keys(localStorage).sort()
    .filter(key=>/^kg-chart-(?:flag|rating)-recovery-v1:/.test(key))
    .map(key=>[key,localStorage.getItem(key)]));
  const modalWrites=async page=>{
    const db=await snapshot(page);
    return {ratings:ratingWrites(db),flags:db.flagRequests,tables:db.tables};
  };
  const assertEntryFocus=async(page,portal,background)=>{
    await portal.evaluate(async el=>{
      await Promise.all(el.firstElementChild.getAnimations().map(animation=>animation.finished.catch(()=>{})));
    });
    const target=portal.getByRole('button',{name:'Cancel',exact:true});
    await expectFocus(target);
    const geometry=await focusGeometry(portal);
    assert(geometry.overflow>0,'Entry fixture must overflow the actual scrollable panel');
    assert.equal(geometry.visible,true,'Entry focus must be visible before Tab: '+JSON.stringify(geometry));
    assert(geometry.scrollTop>0,'Entry must reveal the initially clipped focus target');
    assert.deepEqual(geometry.background,background,'Entry must not scroll the underlying page');
    await assertIsolated(page);
  };
  const assertVisibleRedirect=async(page,portal,background)=>{
    // Clip the real default target, then cause an actual outside focus event.
    // An inert root button cannot be focused and would not test containment.
    await portal.evaluate(el=>{
      const target=el.querySelector('[data-flag-close]:not(:disabled)')||el.querySelector('button:not(:disabled)');
      target.focus({preventScroll:true});
      el.firstElementChild.scrollTop=0;
    });
    assert.equal((await focusGeometry(portal)).visible,false,'Redirect starts with a genuinely clipped target');
    const escaped=await page.evaluate(()=>{
      const body=document.body,old=body.getAttribute('tabindex');
      let observed=false;
      const observe=event=>{if(event.target===body)observed=true;};
      document.addEventListener('focusin',observe,true);
      try{body.setAttribute('tabindex','-1');body.focus({preventScroll:true});}
      finally{
        document.removeEventListener('focusin',observe,true);
        if(old===null)body.removeAttribute('tabindex');else body.setAttribute('tabindex',old);
      }
      return observed;
    });
    assert.equal(escaped,true,'The containment listener must receive a real outside focus event');
    const geometry=await focusGeometry(portal);
    assert.equal(geometry.visible,true,'Redirect must reveal the focused enabled control: '+JSON.stringify(geometry));
    assert.deepEqual(geometry.background,background,'Redirect must not scroll the underlying page');
    await assertIsolated(page);
  };
  for(const kind of ['rating','single','batch'])await scenario('R2B real '+kind+' entry and redirect reveal focus before Tab','rating-flags',async page=>{
    await page.setViewportSize({width:390,height:kind==='rating'?180:280});
    await page.locator('#root').evaluate(el=>el.setAttribute('aria-hidden','false'));
    let opener,portal;
    if(kind==='batch'){
      await page.getByRole('button',{name:'🚩 Flag Mode',exact:true}).click();
      await page.getByRole('button',{name:'Select All',exact:true}).click();
      opener=page.getByRole('button',{name:'Submit Flags →',exact:true});portal=flagDialog(page,true);
    }else{
      await openWordDetail(page);
      opener=kind==='rating'?detailRating(page):wordDetail(page).getByTitle('Report an issue',{exact:true});
      portal=kind==='rating'?dialog(page):flagDialog(page);
    }
    await opener.scrollIntoViewIfNeeded();
    const background=await page.evaluate(()=>[scrollX,scrollY]);
    const pending=await pendingModalBytes(page),writes=await modalWrites(page);
    await opener.click();await portal.waitFor();
    await assertEntryFocus(page,portal,background);
    if(kind!=='rating'){
      await portal.locator('textarea').fill('Retain composed draft 日本語');
      await assertCompositionEscape(page,portal,'Retain composed draft 日本語');
    }
    await assertVisibleRedirect(page,portal,background);
    if(kind!=='rating')assert.equal(await portal.locator('textarea').inputValue(),'Retain composed draft 日本語');
    assert.deepEqual(await pendingModalBytes(page),pending);
    assert.deepEqual(await modalWrites(page),writes);
    await page.keyboard.press('Escape');await portal.waitFor({state:'hidden'});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
    assert.deepEqual(await rootAttributes(page),{inert:null,hidden:'false'});
    assert.deepEqual(await page.evaluate(()=>[scrollX,scrollY]),background,'Closing must preserve background scroll');
    assert.deepEqual(await pendingModalBytes(page),pending);
    assert.deepEqual(await modalWrites(page),writes);
  },true);

  for(const batch of [false,true])await scenario('R2B '+(batch?'batch':'single')+' pending editor promotes visible rating while another actual flag waits','rating-flags',async page=>{
    await startHeldRating(page,batch);
    await page.setViewportSize({width:390,height:180});
    const flag=await openFlagWhileHeld(page,batch);
    await flag.locator('textarea').fill('Exact pending work — မြန်မာ 日本語');
    await page.evaluate(({name,mode})=>window.__kgF1.fault(name,mode),{name:flagRpc,mode:batch?'lost-ack':'fail'});
    await flag.getByRole('button',{name:batch?'Flag 4 Items':'Submit Flag',exact:true}).click();
    await flag.getByRole('button',{name:'Retry exact flags',exact:true}).waitFor();
    const pending=await pendingModalBytes(page),writes=await modalWrites(page);
    assert.equal(pending.length,1,'Use an actual retained failed-submission record');
    const background=await page.evaluate(()=>[scrollX,scrollY]);
    await observeIsolation(page);await releaseIntoQueue(page,flag);
    await page.evaluate(()=>window.__kgF1.queueFlag());
    const waiting=page.locator('[data-kg-modal][aria-label="Flag for review"]').filter({hasText:'Native 1'});
    await waiting.waitFor({state:'attached'});
    const assertWaiting=async()=>{
      assert.equal(await waiting.isVisible(),false);
      assert.equal(await waiting.evaluate(el=>el.parentElement.hidden&&el.parentElement.inert&&
        el.parentElement.getAttribute('aria-hidden')==='true'&&!el.contains(document.activeElement)),true);
    };
    await assertWaiting();await assertIsolated(page);
    await page.keyboard.press('Escape');await flag.waitFor({state:'hidden'});
    const rating=dialog(page);await rating.waitFor();
    await assertEntryFocus(page,rating,background);await assertWaiting();await assertUnbrokenIsolation(page);
    assert.deepEqual(await pendingModalBytes(page),pending);
    assert.deepEqual(await modalWrites(page),writes);
    await assertVisibleRedirect(page,rating,background);await assertWaiting();
    assert.deepEqual(await pendingModalBytes(page),pending);
    assert.deepEqual(await modalWrites(page),writes);
    await assertScrollFocus(page,rating);await assertWaiting();
    await page.keyboard.press('Escape');await rating.waitFor({state:'hidden'});
    await waiting.waitFor();await assertEntryFocus(page,waiting,background);await assertUnbrokenIsolation(page);
    await page.keyboard.press('Escape');await waiting.waitFor({state:'detached'});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
    assert.deepEqual(await rootAttributes(page),{inert:null,hidden:null});
    assert.deepEqual(await page.evaluate(()=>[scrollX,scrollY]),background);
    assert.deepEqual(await pendingModalBytes(page),pending,'Original owner, IDs, revisions, values and timestamps must be byte-identical');
    assert.deepEqual(await modalWrites(page),writes,'Promotion, refocus and closing must never resubmit work');
  },true,{modalQueueProbe:true});

  await scenario('R2B visible entry and redirect preserve exact preexisting root attributes','rating-flags',async page=>{
    await page.setViewportSize({width:390,height:180});
    await startHeldRating(page);
    await page.locator('#root').evaluate(el=>{el.setAttribute('inert','preexisting');el.setAttribute('aria-hidden','false');});
    const background=await page.evaluate(()=>[scrollX,scrollY]);
    await page.evaluate(()=>window.__kgF1.release());
    const rating=dialog(page);await rating.waitFor();
    await assertEntryFocus(page,rating,background);
    await assertVisibleRedirect(page,rating,background);
    await page.keyboard.press('Escape');await rating.waitFor({state:'hidden'});
    assert.deepEqual(await rootAttributes(page),{inert:'preexisting',hidden:'false'});
    assert.deepEqual(await page.evaluate(()=>[scrollX,scrollY]),background);
    assert.deepEqual(await pendingModalBytes(page),[]);
    assert.equal(ratingWrites(await snapshot(page)).length,0);
    assert.equal((await snapshot(page)).flagRequests.length,0);
  },true);

  for(const mobile of [false,true])await scenario(`F2E2a-R1 styled Chart detail: pointer Cancel and Confirm ${mobile?'mobile':'desktop'}`, 'rating-chart', async page=>{
    if(mobile)await page.setViewportSize({width:390,height:844});
    await openWordDetail(page);
    const trigger=detailRating(page);
    await trigger.click();
    await dialog(page).getByText(/version 0/).waitFor();
    if(mobile&&process.env.KG_UI_SCREENSHOT)await page.screenshot({path:process.env.KG_UI_SCREENSHOT});
    assert.equal(ratingWrites(await snapshot(page)).length,0);
    // Ordinary pointer clicks, with no force or close-detail workaround:
    // the old z-50 confirmation is physically covered at this exact point.
    await dialog(page).getByRole('button',{name:'Cancel',exact:true}).click();
    await dialog(page).waitFor({state:'hidden'});
    assert.equal(await wordDetail(page).isVisible(),true);
    await expectFocus(trigger);
    assert.equal(ratingWrites(await snapshot(page)).length,0);
    assert.deepEqual(await pendingRatings(page),[]);
    await trigger.click();
    await dialog(page).getByRole('button',{name:'Confirm rating',exact:true}).click();
    await dialog(page).waitFor({state:'hidden'});
    await page.locator('[data-fixture-rating="4"]').waitFor({state:'attached'});
    await expectFocus(trigger);
    assert.equal(await trigger.evaluate(el=>el.classList.contains('bg-orange-500')),true);
    assert.equal(ratingWrites(await snapshot(page)).length,1);
    assert.deepEqual(await pendingRatings(page),[]);
    await wordDetail(page).getByRole('button',{name:'Close',exact:true}).click();
    // The original Chart hover rating controls still enter the same flow.
    await chartCard(page).hover();
    const inline=chartCard(page).getByTitle("Don't know",{exact:true});
    await inline.click();
    await dialog(page).waitFor();
    await page.mouse.move(1,1);
    await page.keyboard.press('Escape');
    await dialog(page).waitFor({state:'hidden'});
    await expectFocus(inline);
    await page.waitForFunction(el=>getComputedStyle(el.parentElement.parentElement).opacity==='1',await inline.elementHandle());
    await inline.press('Enter');
    await dialog(page).getByRole('button',{name:'Confirm rating',exact:true}).click();
    await page.locator('[data-fixture-rating="5"]').waitFor({state:'attached'});
    assert.equal(ratingWrites(await snapshot(page)).length,2);
  },true);
  await scenario('F2E2a-R1 styled Chart detail: keyboard focus trap Escape and pointer focus return', 'rating-chart', async page=>{
    await openWordDetail(page);
    const trigger=detailRating(page);
    await wordDetail(page).getByRole('button',{name:'Close',exact:true}).focus();
    // Model a tap that does not natively focus its button (Safari behavior).
    // The canonical rating call receives the actual initiating control.
    await trigger.evaluate(el=>el.addEventListener('pointerdown',event=>event.preventDefault(),{once:true}));
    await trigger.click();
    const cancel=dialog(page).getByRole('button',{name:'Cancel',exact:true});
    const confirm=dialog(page).getByRole('button',{name:'Confirm rating',exact:true});
    await cancel.waitFor();await expectFocus(cancel);
    await page.keyboard.press('Shift+Tab');await expectFocus(confirm);
    await page.keyboard.press('Tab');await expectFocus(cancel);
    await page.keyboard.press('Tab');await expectFocus(confirm);
    await page.keyboard.press('Escape');
    await dialog(page).waitFor({state:'hidden'});
    await expectFocus(trigger);
    assert.equal(await wordDetail(page).isVisible(),true);
    assert.equal(ratingWrites(await snapshot(page)).length,0);
    await trigger.press('Enter');
    await cancel.waitFor();await expectFocus(cancel);
    await page.keyboard.press('Tab');await page.keyboard.press('Enter');
    await dialog(page).waitFor({state:'hidden'});
    await page.locator('[data-fixture-rating="4"]').waitFor({state:'attached'});
    await expectFocus(trigger);
  },true);
  await scenario('F2E2a-R1 styled Chart detail: double click and busy keyboard keep one original mutation', 'rating-chart', async page=>{
    await openWordDetail(page);
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_f2_save_progress','hold'));
    await detailRating(page).click();
    await dialog(page).getByRole('button',{name:'Confirm rating',exact:true}).dblclick();
    await page.waitForFunction(()=>window.__kgF1.snapshot().ratingRequests.filter(r=>r.name==='kg_chart_f2_save_progress').length===1);
    assert.equal(await dialog(page).getByRole('button',{name:'Saving…',exact:true}).isDisabled(),true);
    assert.equal(await dialog(page).getByRole('button',{name:'Cancel',exact:true}).isDisabled(),true);
    for(const key of ['Tab','Shift+Tab','Escape']){
      await page.keyboard.press(key);
      assert.equal(await dialog(page).evaluate(el=>el.contains(document.activeElement)),true,'Saving focus remains in the active dialog');
    }
    assert.equal(await page.locator('[data-fixture-rating]').getAttribute('data-fixture-rating'),'none');
    assert.equal(Object.keys((await snapshot(page)).ratingReceipts).length,0);
    const original=(await pendingRatings(page))[0];assert.ok(original?.eventId);
    await page.evaluate(()=>window.__kgF1.release());
    await dialog(page).waitFor({state:'hidden'});
    await page.locator('[data-fixture-rating="4"]').waitFor({state:'attached'});
    const db=await snapshot(page);
    assert.equal(ratingWrites(db).length,1);assert.equal(Object.keys(db.ratingReceipts).length,1);
    assert.equal(ratingWrites(db)[0].args.p_event_id,original.eventId);
    await expectFocus(detailRating(page));
  },true);
  for(const fault of ['fail','lost-ack'])await scenario(`F2E2a-R1 styled Chart detail: ${fault} retains exact event and retries current state`, 'rating-chart', async page=>{
    await openWordDetail(page);
    await page.evaluate(mode=>window.__kgF1.fault('kg_chart_f2_save_progress',mode),fault);
    await detailRating(page).click();
    await dialog(page).getByRole('button',{name:'Confirm rating',exact:true}).click();
    await dialog(page).waitFor({state:'hidden'});
    await ratingRegion(page).getByText(/rating server did not confirm/i).waitFor();
    assert.equal(await wordDetail(page).isVisible(),true);
    const original=(await pendingRatings(page))[0];assert.ok(original?.eventId);
    const first=ratingWrites(await snapshot(page))[0];
    assert.equal(first.args.p_event_id,original.eventId);
    assert.equal(await page.locator('[data-fixture-rating]').getAttribute('data-fixture-rating'),'none');
    if(fault==='lost-ack')await page.evaluate(()=>window.__kgF1.externalRating(window.__kgF1.words[0].id,1));
    await wordDetail(page).getByRole('button',{name:'Close',exact:true}).click();
    await ratingRegion(page).getByRole('button',{name:'Retry original rating',exact:true}).click();
    await ratingRegion(page).getByText(fault==='lost-ack'?/newer server rating is shown/:/^Rating confirmed\.$/).waitFor();
    const db=await snapshot(page),writes=ratingWrites(db);
    assert.equal(writes.length,2);assert.deepEqual(writes[0],writes[1]);
    assert.equal(Object.keys(db.ratingReceipts).length,1);
    assert.equal(await page.locator('[data-fixture-rating]').getAttribute('data-fixture-rating'),fault==='lost-ack'?'1':'4');
    assert.deepEqual(await pendingRatings(page),[]);
  },true);
  for(const [kind,patch,attribute,wanted] of [
    ['owner',{ownerId:'11000000-0000-4000-8000-000000000002'},'data-fixture-owner','11000000-0000-4000-8000-000000000002'],
    ['language',{languageCode:'ja'},'data-fixture-language','ja'],
    ['revision',{revision:18},'data-fixture-revision','18'],
  ])await scenario(`F2E2a-R1 styled Chart detail: ${kind} change invalidates saving dialog without stale focus or result`, 'rating-chart', async page=>{
    await openWordDetail(page);
    const trigger=detailRating(page);
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_f2_save_progress','hold'));
    await trigger.click();
    await dialog(page).getByRole('button',{name:'Confirm rating',exact:true}).click();
    await page.waitForFunction(()=>window.__kgF1.snapshot().ratingRequests.some(r=>r.name==='kg_chart_f2_save_progress'));
    const original=(await pendingRatings(page))[0];assert.ok(original?.eventId);
    // A real provider transition, not a forced click through the modal.
    await page.evaluate(value=>window.__kgF1.changeScope(value),patch);
    await page.locator(`[${attribute}="${wanted}"][data-ratings-loaded="yes"]`).waitFor({state:'attached'});
    await dialog(page).waitFor({state:'hidden'});
    assert.equal(await trigger.evaluate(el=>document.activeElement===el),false,'Do not return focus to an old-scope initiator');
    assert.equal(await page.locator('#root').evaluate(el=>el.inert),false,'Restore the application surface after scope change');
    await page.evaluate(()=>window.__kgF1.release());
    await page.waitForFunction(()=>Object.keys(window.__kgF1.snapshot().ratingReceipts).length===1);
    assert.equal(await page.locator('[data-fixture-rating]').getAttribute('data-fixture-rating'),'none');
    assert.equal(await page.getByText('Rating confirmed.',{exact:true}).count(),0);
    assert.deepEqual(await pendingRatings(page),[original]);
    assert.equal(ratingWrites(await snapshot(page)).length,1);
  },true);
  await scenario('F2E2b actual path: no local completion, unlock or celebration until server readback', 'path', async page=>{
    const region=page.getByRole('region',{name:'Topic completion recovery'});
    const state=page.locator('[data-path-ready]');
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_f2_complete_topic','hold'));
    await region.getByRole('button',{name:'Confirm completion',exact:true}).click();
    await page.waitForFunction(()=>window.__kgF1.snapshot().pathRequests.some(r=>r.name==='kg_chart_f2_complete_topic'));
    assert.equal(await state.getAttribute('data-food-complete'),'no');
    assert.equal(await state.getAttribute('data-next-unlocked'),'no');
    assert.equal(await state.getAttribute('data-celebrated'),'no');
    await page.evaluate(()=>window.__kgF1.release());
    await region.getByText('Topic completion confirmed by the server.',{exact:true}).waitFor();
    await page.locator('[data-food-complete="yes"][data-next-unlocked="yes"][data-celebrated="yes"]').waitFor({state:'attached'});
    assert.equal((await snapshot(page)).pathVersion,1);
  },true);
  await scenario('F2E2b actual path: lost response then reset keeps pending original without automatic rebasing', 'path', async page=>{
    const region=page.getByRole('region',{name:'Topic completion recovery'});
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_f2_complete_topic','lost-ack'));
    await region.getByRole('button',{name:'Confirm completion',exact:true}).click();
    await region.getByText(/original completion pending/).waitFor();
    await region.getByText(/server did not confirm completion/i).waitFor();
    await page.evaluate(()=>window.__kgF1.resetPath());
    await page.reload({waitUntil:'load'});
    await page.locator('[data-path-ready="yes"][data-food-complete="no"][data-next-unlocked="no"]').waitFor({state:'attached'});
    await region.getByRole('button',{name:'Retry original completion'}).click();
    await region.getByText(/permission revision changed/i).waitFor();
    const db=await snapshot(page);
    assert.equal(db.pathRequests.filter(r=>r.name==='kg_chart_f2_complete_topic').length,1);
    await region.getByRole('button',{name:'Review current progress'}).click();
    await region.getByRole('button',{name:'Archive obsolete completion'}).click();
    await region.getByText(/Obsolete request archived/).waitFor();
    assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('kg-chart-completion-archive-v1:')).length),1);
    assert.equal(await region.getByRole('button',{name:'Confirm completion',exact:true}).count(),0);
  },true);
  for(const [label,resetAt,obsolete] of [
    ['earlier','2026-11-27T12:00:00.123455+00:00',false],
    ['equal','2026-11-27T21:00:00.123456+09:00',true],
    ['later','2026-11-27T12:00:00.123457+00:00',true],
  ])await scenario(`F2E2b-R1 actual recovery: ${label} microsecond reset boundary`, 'path', async page=>{
    const region=page.getByRole('region',{name:'Topic completion recovery'});
    const localEvents=prefix=>page.evaluate(p=>Object.keys(localStorage).filter(k=>k.startsWith(p))
      .map(k=>JSON.parse(localStorage.getItem(k))),prefix);
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_f2_complete_topic','fail'));
    await region.getByRole('button',{name:'Confirm completion',exact:true}).click();
    await region.getByText(/server did not confirm completion/i).waitFor();
    const [original]=await localEvents('kg-chart-completion-recovery-v1:');
    assert.equal((await snapshot(page)).pathVersion,0,'No newer version may mask a timestamp comparison failure');
    await page.evaluate(at=>window.__kgF1.resetPath(at),resetAt);
    await page.reload({waitUntil:'load'});
    await page.locator('[data-path-ready="yes"][data-food-complete="no"][data-next-unlocked="no"][data-celebrated="no"]').waitFor({state:'attached'});
    await region.getByRole('button',{name:'Review current progress'}).click();
    await region.getByText(/Current state: not confirmed/).waitFor();
    const archive=region.getByRole('button',{name:'Archive obsolete completion'});
    assert.equal(await archive.count(),obsolete?1:0);
    assert.deepEqual(await localEvents('kg-chart-completion-recovery-v1:'),[original]);
    if(!obsolete){
      assert.equal((await localEvents('kg-chart-completion-archive-v1:')).length,0);
      assert.equal((await snapshot(page)).pathRequests.filter(r=>r.name==='kg_chart_f2_complete_topic').length,1);
      return;
    }
    await archive.click();
    await region.getByText(/Obsolete request archived/).waitFor();
    const [archived]=await localEvents('kg-chart-completion-archive-v1:');
    assert.deepEqual(archived.event,original);
    assert.equal(archived.observed.reset_at,resetAt);
    assert.equal((await localEvents('kg-chart-completion-recovery-v1:')).length,0);
    await page.evaluate(()=>window.__kgF1.eligiblePath('2026-11-27T12:00:00.123901+00:00'));
    await region.getByRole('button',{name:'Refresh confirmed progress'}).click();
    await region.getByRole('button',{name:'Confirm completion',exact:true}).click();
    await region.getByText('Topic completion confirmed by the server.',{exact:true}).waitFor();
    await page.locator('[data-food-complete="yes"][data-next-unlocked="yes"][data-celebrated="yes"]').waitFor({state:'attached'});
    const writes=(await snapshot(page)).pathRequests.filter(r=>r.name==='kg_chart_f2_complete_topic');
    assert.equal(writes.length,2);assert.notEqual(writes[1].args.p_event_id,original.eventId);
    assert.equal(writes[1].args.p_reset_at,resetAt);assert.equal(writes[1].args.p_expected_revision,18);
    assert.equal(writes[1].args.p_expected_version,0);
    assert.equal(writes[1].args.p_evidence_at,'2026-11-27T12:00:00.123901+00:00');
    assert.deepEqual((await localEvents('kg-chart-completion-archive-v1:'))[0].event,original);
  },true);
  await scenario('F2E2b-R1 actual recovery: no-reset lost reply remains pending and retries unchanged', 'path', async page=>{
    const region=page.getByRole('region',{name:'Topic completion recovery'});
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_f2_complete_topic','fail'));
    await region.getByRole('button',{name:'Confirm completion',exact:true}).click();
    await region.getByText(/server did not confirm completion/i).waitFor();
    await page.reload({waitUntil:'load'});
    await page.locator('[data-path-ready="yes"]').waitFor({state:'attached'});
    await region.getByRole('button',{name:'Review current progress'}).click();
    await region.getByText(/Current state: not confirmed/).waitFor();
    assert.equal(await region.getByRole('button',{name:'Archive obsolete completion'}).count(),0);
    assert.equal(await region.getByRole('button',{name:'Confirm completion',exact:true}).count(),0);
    await region.getByRole('button',{name:'Retry original completion'}).click();
    await region.getByText('Topic completion confirmed by the server.',{exact:true}).waitFor();
    const writes=(await snapshot(page)).pathRequests.filter(r=>r.name==='kg_chart_f2_complete_topic');
    assert.equal(writes.length,2);assert.deepEqual(writes[0],writes[1]);
  },true);
  await scenario('F2E2b-R1 actual path: a receipt overtaken by reset cannot unlock or celebrate', 'path', async page=>{
    const region=page.getByRole('region',{name:'Topic completion recovery'});
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_f2_complete_topic','reset-before-reply'));
    await region.getByRole('button',{name:'Confirm completion',exact:true}).click();
    await region.getByText(/original completion pending/).waitFor();
    await region.getByText(/Learning path unavailable:/).waitFor();
    await page.locator('[data-food-complete="no"][data-next-unlocked="no"][data-celebrated="no"]').waitFor({state:'attached'});
    assert.equal(await region.getByText('Topic completion confirmed by the server.',{exact:true}).count(),0);
    await page.reload({waitUntil:'load'});
    await page.locator('[data-path-ready="yes"][data-food-complete="no"][data-next-unlocked="no"][data-celebrated="no"]').waitFor({state:'attached'});
    const db=await snapshot(page);
    assert.equal(db.pathVersion,1);assert.equal(db.pathCompletedAt,'2026-11-27T12:00:00.123456+00:00');
    assert.equal(db.pathReset,'2026-11-27T12:00:00.123900+00:00');
    assert.equal(db.pathRequests.filter(r=>r.name==='kg_chart_f2_complete_topic').length,1);
    assert.equal(await region.getByRole('button',{name:'Confirm completion',exact:true}).count(),0);
  },true);

  await scenario('F2E2c actual difficulty: failed initial read never trusts local levels or historical summaries; retry and reload read current state', 'word', async page=>{
    const region=levelRegion(page);
    await region.getByRole('alert').filter({hasText:'Difficulty could not be verified.'}).waitFor();
    assert.equal(await wordStart(page).isDisabled(),true);
    assert.equal(await levelChoice(page,'Expert').isDisabled(),true);
    assert.equal(await region.getByText(/^Confirmed .* answers:/).count(),0);
    let db=await snapshot(page);
    assert.equal(db.reads.some(read=>read.table==='kg_chart_user_levels'),false,'Restricted state must not query the legacy level table');
    assert.equal(levelCalls(db,levelStateRpc).length,1);
    assert.equal(levelCalls(db,levelCheckRpc).length,0);
    await region.getByRole('button',{name:'Refresh difficulty',exact:true}).click();
    await verifiedLevel(page);
    assert.equal(await levelChoice(page,'Easy').getAttribute('aria-pressed'),'true');
    assert.equal(await levelChoice(page,'Normal').isDisabled(),true);
    await wordStart(page).click({trial:true});
    await region.getByRole('button',{name:'Check advancement',exact:true}).click();
    await region.getByText('Confirmed Easy answers: 0/10 · 0% correct (need 90%).',{exact:true}).waitFor();
    db=await snapshot(page);
    assert.equal(levelCalls(db,levelCheckRpc).length,1);
    assert.equal(Object.keys(db.mcqReceipts).length,0,'Historical complete-looking rows have no confirmed MCQ receipt');
    await page.reload({waitUntil:'load'});
    await verifiedLevel(page);
    assert.equal(await region.getByText(/^Confirmed .* answers:/).count(),0,'A fresh state read cannot fabricate an evaluation');
    db=await snapshot(page);
    assert.equal(levelCalls(db,levelCheckRpc).length,1,'Reload must not automatically perform an advancement check');
    assert.equal(levelCalls(db,levelSelectRpc).length,0);
    assert.equal(db.levelCalls,0);
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('kg_chart_level_my'))),{level:4,unlocked:4},
      'Restricted reads must not rewrite the unrelated legacy local mirror');
  },true,{legacyLevel:{level:4,unlocked:4},history:{count:100,correct:100,confirmed:false},
    faults:[{table:levelStateRpc,mode:'fail'}]});

  await scenario('F2E2c actual difficulty: pending selection blocks optimistic start and freezes the confirmed quiz difficulty', 'word', async page=>{
    await verifiedLevel(page,'Easy','Normal');
    await page.setViewportSize({width:390,height:844});
    if(process.env.KG_LEVEL_SCREENSHOT){
      await levelRegion(page).scrollIntoViewIfNeeded();
      await page.screenshot({path:process.env.KG_LEVEL_SCREENSHOT});
    }
    await page.evaluate(name=>window.__kgF1.fault(name,'hold'),levelSelectRpc);
    await levelChoice(page,'Normal').click();
    await levelRegion(page).getByText('Confirming difficulty…',{exact:true}).waitFor();
    assert.equal(await levelChoice(page,'Easy').getAttribute('aria-pressed'),'true');
    assert.equal(await levelChoice(page,'Normal').getAttribute('aria-pressed'),'false');
    assert.equal(await levelChoice(page,'Normal').isDisabled(),true);
    assert.equal(await wordStart(page).isDisabled(),true);
    let db=await snapshot(page);
    assert.equal(levelCalls(db,levelSelectRpc).length,1);
    assert.deepEqual(levelCalls(db,levelSelectRpc)[0].args,
      {p_expected_revision:17,p_lang:'my',p_expected_version:4,p_level:2});
    await page.evaluate(()=>window.__kgF1.release());
    await levelRegion(page).getByText('Difficulty confirmed.',{exact:true}).waitFor();
    await verifiedLevel(page,'Normal','Normal');
    assert.equal(await levelChoice(page,'Normal').getAttribute('aria-pressed'),'true');
    await completeCorrectWord(page,()=>page.evaluate(()=>window.__kgF1.setLevel({level:1,version:6})));
    await page.getByText('✓ Results saved',{exact:true}).waitFor();
    await verifiedLevel(page,'Easy','Normal');
    db=await snapshot(page);
    const draft=db.requests.find(request=>request.table==='kg_chart_f2_save_recovery_quiz').args.p_draft;
    assert.equal(draft.session.difficulty,2,'An in-progress quiz retains its original confirmed level');
    assert.equal(db.tables[sessions].find(session=>session.id===draft.id).difficulty,2,
      'A still-unlocked difficulty is valid even when another device selected a lower level');
    assert.equal(levelCalls(db,levelSelectRpc).length,1);
    assert.equal(levelCalls(db,levelCheckRpc).length,1,'A stale check is reconciled once, never rebased');
    assert.equal(db.levelCalls,0);assert.equal(db.ratingCalls,0);
    await page.getByRole('button',{name:'Try Again',exact:true}).click();
    await completeCorrectWord(page,undefined,true);
    await page.getByText('✓ Results saved',{exact:true}).waitFor();
    await levelRegion(page).getByRole('status').filter({hasText:'Automatic advancement checks are paused.'}).waitFor();
    db=await snapshot(page);
    const second=db.requests.filter(request=>request.table==='kg_chart_f2_save_recovery_quiz')[1].args.p_draft;
    assert.notEqual(second.id,draft.id);
    assert.equal(second.session.difficulty,1,'Try Again uses the latest verified Easy selection, not the prior frozen Normal');
    assert.equal(levelCalls(db,levelCheckRpc).length,1,'Try Again must not silently retry the previous stale check');
  },true,{level:{level:1,unlocked:2,version:4}});

  for(const fault of ['fail','lost-ack'])await scenario(`F2E2c actual difficulty: ${fault} selection reconciles by read without repeating the mutation`, 'word', async page=>{
    await verifiedLevel(page,'Easy','Normal');
    await page.evaluate(({name,mode})=>window.__kgF1.fault(name,mode),{name:levelSelectRpc,mode:fault});
    await levelChoice(page,'Normal').click();
    await levelRegion(page).getByText(/The difficulty request was not confirmed/).waitFor();
    await verifiedLevel(page,fault==='fail'?'Easy':'Normal','Normal');
    assert.equal(await levelRegion(page).getByText('Difficulty confirmed.',{exact:true}).count(),0);
    let db=await snapshot(page);
    assert.equal(levelCalls(db,levelSelectRpc).length,1);
    assert.equal(levelCalls(db,levelStateRpc).length,2);
    await levelRegion(page).getByRole('button',{name:'Refresh difficulty',exact:true}).click();
    await verifiedLevel(page,fault==='fail'?'Easy':'Normal','Normal');
    await page.reload({waitUntil:'load'});
    await verifiedLevel(page,fault==='fail'?'Easy':'Normal','Normal');
    db=await snapshot(page);
    assert.equal(levelCalls(db,levelSelectRpc).length,1,'Explicit read and reload cannot repeat an uncertain selection');
    assert.equal(levelCalls(db,levelCheckRpc).length,0);
  },true,{level:{level:1,unlocked:2,version:0}});

  await scenario('F2E2c actual difficulty: confirmed MCQ save checks once and waits for exact current readback before unlock or Switch', 'word', async page=>{
    await verifiedLevel(page);
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_f2_save_recovery_quiz','hold'));
    await completeCorrectWord(page);
    await page.getByRole('status').filter({hasText:'Saving…'}).waitFor();
    assert.equal(levelCalls(await snapshot(page),levelCheckRpc).length,0,'A committed quiz with no ACK must not advance the UI');
    assert.equal(await page.getByText(/Normal unlocked!/).count(),0);
    await page.evaluate(name=>window.__kgF1.fault(name,'hold'),levelStateRpc);
    await page.evaluate(()=>window.__kgF1.release());
    await page.waitForFunction(name=>window.__kgF1.snapshot().levelRequests.filter(request=>request.name===name).length===2,levelStateRpc);
    await levelRegion(page).getByText('Checking advancement…',{exact:true}).waitFor();
    assert.equal(await page.getByText(/Normal unlocked!/).count(),0,'Mutation ACK alone cannot celebrate an unlock');
    assert.equal(await page.getByRole('button',{name:'Try Again',exact:true}).isDisabled(),true);
    assert.equal(levelCalls(await snapshot(page),levelCheckRpc).length,1);
    await page.evaluate(()=>window.__kgF1.release());
    await page.getByText(/Normal unlocked!/).waitFor();
    await verifiedLevel(page,'Easy','Normal');
    assert.equal(await levelRegion(page).getByText(/^Confirmed .* answers:/).count(),0,
      'The successful check counted Easy evidence, not progress toward Hard');
    let db=await snapshot(page);
    assert.equal(levelCalls(db,levelCheckRpc).length,1);
    assert.equal(db.levelScopes[db.owner+'|my'].level,1,'Unlocking does not implicitly select the next difficulty');
    await page.evaluate(name=>window.__kgF1.fault(name,'hold'),levelSelectRpc);
    await page.getByRole('button',{name:'Switch to Normal',exact:true}).click();
    await levelRegion(page).getByText('Confirming difficulty…',{exact:true}).waitFor();
    await page.getByText('Quiz Completed!',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Try Again',exact:true}).isDisabled(),true);
    await page.evaluate(()=>window.__kgF1.release());
    await verifiedLevel(page,'Normal','Normal');
    await wordStart(page).click({trial:true});
    assert.equal(await page.getByText('Quiz Completed!',{exact:true}).count(),0);
    db=await snapshot(page);
    assert.equal(levelCalls(db,levelSelectRpc).length,1);
    assert.equal(levelCalls(db,levelCheckRpc).length,1);
  },true,{history:{count:6,correct:6,confirmed:true}});

  await scenario('F2E2c actual difficulty: failed and lost quiz replies retain the original draft and do not check until exact confirmation', 'word', async page=>{
    await verifiedLevel(page);
    await page.evaluate(()=>{
      window.__kgF1.fault('kg_chart_f2_save_recovery_quiz','fail');
      window.__kgF1.fault('kg_chart_f2_save_recovery_quiz','lost-ack');
    });
    await completeCorrectWord(page);
    await unsaved(page);
    assert.equal(levelCalls(await snapshot(page),levelCheckRpc).length,0);
    await page.getByRole('button',{name:'Retry save',exact:true}).click();
    await page.waitForFunction(()=>window.__kgF1.snapshot().requests.length===2);
    await unsaved(page);
    assert.equal(levelCalls(await snapshot(page),levelCheckRpc).length,0);
    assert.equal(await levelRegion(page).getByRole('button',{name:'Check advancement',exact:true}).isDisabled(),true);
    await page.getByRole('button',{name:'Retry save',exact:true}).click();
    await page.getByText('✓ Results saved',{exact:true}).waitFor();
    await levelRegion(page).getByText('Advancement checked.',{exact:true}).waitFor();
    const db=await snapshot(page),writes=db.requests.filter(request=>request.table==='kg_chart_f2_save_recovery_quiz');
    assert.equal(writes.length,3);
    assert.deepEqual(writes[0],writes[1]);assert.deepEqual(writes[1],writes[2]);
    assert.equal(levelCalls(db,levelCheckRpc).length,1);
    assert.equal(db.callbacks,0);assert.equal(db.ratingCalls,0);assert.equal(db.levelCalls,0);
    assert.equal(Object.keys(db.mcqReceipts).length,2,'Only the seeded evidence and one confirmed original session exist');
  },true,{history:{count:6,correct:6,confirmed:true}});

  for(const fault of ['lost-ack-next-evidence','stale','newer-before-readback'])await scenario(`F2E2c actual difficulty: ${fault} check shows current server state without stale celebration or automatic rebase`, 'word', async page=>{
    await verifiedLevel(page);
    await page.evaluate(({name,mode})=>window.__kgF1.fault(name,mode),{name:levelCheckRpc,mode:fault});
    await completeCorrectWord(page);
    await page.getByText('✓ Results saved',{exact:true}).waitFor();
    await verifiedLevel(page,fault==='newer-before-readback'?'Normal':'Easy','Normal');
    await levelRegion(page).getByText('Automatic advancement checks are paused. Refresh difficulty or check advancement to continue.',{exact:true}).waitFor();
    assert.equal(await page.getByText(/Normal unlocked!/).count(),0);
    assert.equal(await levelRegion(page).getByText(/^Confirmed .* answers:/).count(),0);
    let db=await snapshot(page);
    assert.equal(levelCalls(db,levelCheckRpc).length,1);
    assert.equal(db.levelScopes[db.owner+'|my'].unlocked,2);
    if(fault==='lost-ack-next-evidence'){
      const reads=levelCalls(db,levelStateRpc).length;
      await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await page.waitForFunction(({name,count})=>window.__kgF1.snapshot().levelRequests.filter(request=>request.name===name).length===count,
        {name:levelStateRpc,count:reads+1});
      await verifiedLevel(page,'Easy','Normal');
      await levelRegion(page).getByText('Automatic advancement checks are paused. Refresh difficulty or check advancement to continue.',{exact:true}).waitFor();
      await page.getByRole('button',{name:'← Back to Setup',exact:true}).click();
      await completeCorrectWord(page);
      await page.getByText('✓ Results saved',{exact:true}).waitFor();
      await levelRegion(page).getByRole('status').filter({hasText:'Automatic advancement checks are paused.'}).waitFor();
      assert.equal(levelCalls(await snapshot(page),levelCheckRpc).length,1,
        'A newer confirmed quiz must not silently repeat an earlier uncertain check');
      await levelRegion(page).getByRole('button',{name:'Check advancement',exact:true}).click();
      await verifiedLevel(page,'Easy','Hard');
      assert.equal(levelCalls(await snapshot(page),levelCheckRpc).length,2,'Only the explicit new check may evaluate the next level');
    }
    const beforeReload=levelCalls(await snapshot(page),levelCheckRpc).length;
    await page.reload({waitUntil:'load'});
    await verifiedLevel(page,fault==='newer-before-readback'?'Normal':'Easy',fault==='lost-ack-next-evidence'?'Hard':'Normal');
    db=await snapshot(page);
    assert.equal(levelCalls(db,levelCheckRpc).length,beforeReload);
    assert.equal(await page.getByText(/unlocked!/).count(),0);
  },true,{history:{count:6,correct:6,confirmed:true}});

  for(const [kind,patch] of [
    ['owner',{ownerId:'11000000-0000-4000-8000-000000000099'}],
    ['language',{languageCode:'ja'}],
    ['revision',{revision:18}],
  ])await scenario(`F2E2c actual difficulty: ${kind} transition invalidates an in-flight check and its celebration`, 'word', async page=>{
    await verifiedLevel(page);
    await page.evaluate(name=>window.__kgF1.fault(name,'hold'),levelCheckRpc);
    await completeCorrectWord(page);
    await page.waitForFunction(name=>window.__kgF1.snapshot().levelRequests.some(request=>request.name===name),levelCheckRpc);
    await page.evaluate(({kind,patch})=>{
      if(kind==='revision')window.__kgF1.setLevel({level:1,unlocked:1,version:2,adminCutoff:new Date().toISOString()},{revision:18});
      window.__kgF1.changeScope(patch);
    },{kind,patch});
    await verifiedLevel(page);
    await page.evaluate(()=>window.__kgF1.release());
    await verifiedLevel(page);
    assert.equal(await page.getByText(/unlocked!/).count(),0);
    assert.equal(await levelRegion(page).getByText('Advancement checked.',{exact:true}).count(),0);
    assert.equal(await levelRegion(page).getByText(/^Confirmed .* answers:/).count(),0);
    const db=await snapshot(page);
    assert.equal(levelCalls(db,levelCheckRpc).length,1);
    const reads=levelCalls(db,levelStateRpc);
    assert.equal(reads.length,2,'Obsolete completion cannot issue another read in its former scope');
    assert.equal(reads[1].ownerId,patch.ownerId||db.owner);
    assert.equal(reads[1].args.p_lang,patch.languageCode||'my');
    assert.equal(reads[1].args.p_expected_revision,patch.revision||17);
  },true,{history:{count:6,correct:6,confirmed:true}});

  await scenario('F2E2c actual difficulty: offline facade and unknown policy remain unavailable without a legacy fallback', 'word', async page=>{
    await verifiedLevel(page,'Normal','Normal');
    const before=await snapshot(page);
    await page.evaluate(()=>{window.KGOffline={client:window.__fakeClient};});
    await levelRegion(page).getByRole('button',{name:'Refresh difficulty',exact:true}).click();
    await levelRegion(page).getByRole('alert').filter({hasText:'online server connection'}).waitFor();
    assert.equal(await wordStart(page).isDisabled(),true);
    assert.equal((await snapshot(page)).levelRequests.length,before.levelRequests.length);
    await page.evaluate(()=>{delete window.KGOffline;window.__kgF1.changeScope({policyState:'unknown'});});
    await levelRegion(page).getByRole('alert').filter({hasText:'learning access must be verified'}).waitFor();
    assert.equal(await wordStart(page).isDisabled(),true);
    assert.equal(await levelChoice(page,'Normal').isDisabled(),true);
    const db=await snapshot(page);
    assert.equal(db.levelRequests.length,before.levelRequests.length);
    assert.equal(db.reads.some(read=>read.table==='kg_chart_user_levels'),false);
    assert.equal(db.levelCalls,0);
  },true,{level:{level:2,unlocked:2,version:1},legacyLevel:{level:4,unlocked:4}});

  await scenario('F2E2c actual difficulty: typed word save is excluded even when confirmed MCQ evidence could advance', 'word', async page=>{
    await verifiedLevel(page);
    await page.getByRole('button',{name:/Type the Word/}).click();
    await page.getByRole('button',{name:/^Start Quiz/}).click();
    for(let index=0;index<4;index++){
      await page.getByRole('button',{name:'Show word',exact:true}).click();
      await page.getByRole('button',{name:index===3?/^See Results/:/^Next Word/}).click();
    }
    await page.getByText('✓ Results saved',{exact:true}).waitFor();
    await page.getByRole('button',{name:'← Back to Setup',exact:true}).click();
    const db=await snapshot(page),draft=db.requests.find(request=>request.table==='kg_chart_f2_save_recovery_quiz').args.p_draft;
    assert.equal(draft.session.quiz_type,'type_word');assert.equal(draft.session.difficulty??null,null);
    assert.equal(db.mcqReceipts[draft.id],undefined);
    assert.equal(levelCalls(db,levelCheckRpc).length,0);
    assert.equal(db.ratingCalls,0);assert.equal(db.levelCalls,0);
  },true,{history:{count:10,correct:10,confirmed:true}});

  await scenario('F2E2c actual difficulty: unavailable refresh retains its verified version floor until a consistent state arrives', 'word', async page=>{
    await verifiedLevel(page,'Normal','Normal');
    for(const response of [{level:1,unlocked:1,version:2},{level:1,unlocked:2,version:3}]){
      await page.evaluate(value=>window.__kgF1.setLevel(value),response);
      await levelRegion(page).getByRole('button',{name:'Refresh difficulty',exact:true}).click();
      await levelRegion(page).getByRole('alert').filter({hasText:'Difficulty could not be verified.'}).waitFor();
      assert.equal(await wordStart(page).isDisabled(),true);
      assert.equal(await levelChoice(page,'Normal').getAttribute('aria-pressed'),'false');
    }
    await page.evaluate(()=>window.__kgF1.setLevel({level:1,unlocked:2,version:4}));
    await levelRegion(page).getByRole('button',{name:'Refresh difficulty',exact:true}).click();
    await verifiedLevel(page,'Easy','Normal');
    await wordStart(page).click({trial:true});
    const db=await snapshot(page);
    assert.equal(levelCalls(db,levelSelectRpc).length,0);assert.equal(levelCalls(db,levelCheckRpc).length,0);
  },true,{level:{level:2,unlocked:2,version:3}});

  await scenario('F2E2c actual difficulty: original quiz-save reply cannot trigger a check after permission revision changes', 'word', async page=>{
    await verifiedLevel(page);
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_f2_save_recovery_quiz','hold'));
    await completeCorrectWord(page);
    await page.getByRole('status').filter({hasText:'Saving…'}).waitFor();
    await page.evaluate(()=>window.__kgF1.changeScope({revision:18}));
    await verifiedLevel(page);
    await page.evaluate(()=>window.__kgF1.release());
    await page.getByRole('status').filter({hasText:'Saving…'}).waitFor({state:'detached'});
    const db=await snapshot(page);
    assert.equal(levelCalls(db,levelCheckRpc).length,0);
    assert.equal(db.requests.length,1);assert.equal(db.tables[sessions].length,2,'The completed original history remains retained');
    assert.equal(await page.getByText(/unlocked!/).count(),0);
  },true,{history:{count:6,correct:6,confirmed:true}});

  await scenario('F2E2c actual difficulty: an old legacy level-up reply cannot overwrite newly restricted state or local history', 'word', async page=>{
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_check_level_up','hold'));
    await completeCorrectWord(page);
    await page.waitForFunction(()=>window.__kgF1.snapshot().levelCalls===1);
    await page.evaluate(()=>window.__kgF1.changeScope({policyState:'restricted'}));
    await verifiedLevel(page);
    await page.evaluate(()=>window.__kgF1.release());
    await verifiedLevel(page);
    assert.equal(await page.getByText(/Normal unlocked!/).count(),0);
    assert.equal(await page.evaluate(()=>localStorage.getItem('kg_chart_level_my')),null,
      'The obsolete legacy continuation must not write an unlock into local storage');
    const db=await snapshot(page);
    assert.equal(db.levelCalls,1);assert.equal(levelCalls(db,levelCheckRpc).length,0);
  },true,{policyState:'legacy'});

  await scenario('F2E2d actual preferences: failed read preserves unowned local history and never guesses an account baseline', 'preferences', async page=>{
    await preferenceRegion(page).getByText(/server did not confirm this preference change/i).waitFor();
    assert.equal(await audioVoice(page).isDisabled(),true);assert.equal(await audioMute(page).isDisabled(),true);
    assert.equal(await page.getByRole('button',{name:'Start',exact:true}).isDisabled(),true);
    await page.getByText(/Verify personal preferences before starting/).waitFor();
    assert.equal((await pendingPreferences(page)).length,0);
    let db=await snapshot(page);
    assert.equal(preferenceCalls(db,preferencePatchRpc).length,0);
    assert.equal(db.reads.some(read=>read.table==='kg_chart_user_prefs'),false);
    assert.equal(db.requests.some(request=>request.table==='kg_chart_user_prefs'),false);
    assert.equal(await page.getByText('New personal best!',{exact:true}).count(),0);
    await preferenceRegion(page).getByRole('button',{name:'Refresh preferences',exact:true}).click();
    await preferencesReady(page);
    db=await snapshot(page);
    assert.equal(preferenceCalls(db,preferencePatchRpc).length,0,'Initial account read must not upload either old local mirror');
    const local=await page.evaluate(()=>({audio:JSON.parse(localStorage.getItem('kg_chart_audio_prefs')),
      bests:JSON.parse(localStorage.getItem('kg_chart_typing_best'))}));
    assert.deepEqual(local,{audio:{voice:'m',muted:true},bests:{'my|copy|words':{cpm:99999,last:99999,at:'2026-01-01T10:00:00Z'}}});
  },true,{faults:[{table:preferenceReadRpc,mode:'fail'}],local:{
    kg_chart_audio_prefs:{voice:'m',muted:true},
    kg_chart_typing_best:{'my|copy|words':{cpm:99999,last:99999,at:'2026-01-01T10:00:00Z'}}}});

  await scenario('F2E2d actual audio controls: field-only voice and mute wait for receipt and current readback', 'preferences-audio', async page=>{
    await preferencesReady(page);
    await page.evaluate(name=>window.__kgF1.fault(name,'hold'),preferencePatchRpc);
    await audioVoice(page).dblclick();
    await page.waitForFunction(name=>window.__kgF1.snapshot().preferenceRequests.some(request=>request.name===name),preferencePatchRpc);
    assert.equal(await audioVoice(page).getAttribute('title'),'Voice: female (tap to switch)');
    assert.equal(await audioVoice(page).isDisabled(),true);assert.equal(await audioMute(page).isDisabled(),true);
    assert.equal(await page.evaluate(()=>window.KGAudio.prefs.voice),'f');
    const [event]=await pendingPreferences(page);
    assert.deepEqual(event.patch,{audio_voice:'m'});assert.equal(event.expectedVersion,0);assert.equal(event.revision,17);
    await page.evaluate(name=>window.__kgF1.fault(name,'hold'),preferenceReadRpc);
    await page.evaluate(()=>window.__kgF1.release());
    await page.waitForFunction(name=>window.__kgF1.snapshot().preferenceRequests.filter(request=>request.name===name).length===2,preferenceReadRpc);
    assert.equal(await page.evaluate(()=>window.KGAudio.prefs.voice),'f','Receipt alone must not apply an account audio preference');
    assert.equal(await preferenceRegion(page).getByText('Preference change confirmed.',{exact:true}).count(),0);
    await page.evaluate(()=>window.__kgF1.release());
    await preferenceRegion(page).getByText('Preference change confirmed.',{exact:true}).waitFor();
    assert.equal(await audioVoice(page).getAttribute('title'),'Voice: male (tap to switch)');
    assert.equal(await page.evaluate(()=>window.KGAudio.prefs.voice),'m');
    assert.equal((await pendingPreferences(page)).length,0);
    await audioMute(page).click();
    await page.waitForFunction(name=>window.__kgF1.snapshot().preferenceRequests.filter(request=>request.name===name).length===2,preferencePatchRpc);
    await preferenceRegion(page).getByText('Preference change confirmed.',{exact:true}).waitFor();
    const db=await snapshot(page),writes=preferenceCalls(db,preferencePatchRpc),row=db.tables.kg_chart_user_prefs.find(row=>row.user_id===db.owner);
    assert.deepEqual(writes.map(request=>request.args.p_patch),[{audio_voice:'m'},{audio_muted:true}]);
    assert.equal(row.audio_voice,'m');assert.equal(row.audio_muted,true);assert.equal(db.preferenceVersions[db.owner],2);
    assert.equal(db.reads.some(read=>read.table==='kg_chart_user_prefs'),false);
    assert.equal(db.requests.some(request=>request.table==='kg_chart_user_prefs'),false);
  },true);

  await scenario('F2E2d actual audio controls: lost reply reloads without replay and exact retry preserves newer account preferences', 'preferences-audio', async page=>{
    await preferencesReady(page);
    await page.evaluate(name=>window.__kgF1.fault(name,'lost-ack'),preferencePatchRpc);
    await audioVoice(page).click();
    await preferenceRegion(page).getByText('Audio voice change is not confirmed',{exact:true}).waitFor();
    const [original]=await pendingPreferences(page);
    await page.evaluate(()=>window.__kgF1.externalPreferences({audio_voice:'f',audio_muted:true,
      typing_best:{'my|copy|words':{cpm:120,last:100,at:'2026-01-03T10:00:00Z'}}}));
    await page.reload({waitUntil:'load'});
    await preferencesReady(page,'f',true);
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,1,'Reload reads; it never replays a preference mutation');
    assert.deepEqual((await pendingPreferences(page))[0],original);
    assert.equal(await audioVoice(page).isDisabled(),true);
    await preferenceRegion(page).getByRole('button',{name:'Retry exact preference change',exact:true}).click();
    await preferenceRegion(page).getByText('The original change was accepted. Newer account preferences are now shown.',{exact:true}).waitFor();
    const db=await snapshot(page),writes=preferenceCalls(db,preferencePatchRpc),row=db.tables.kg_chart_user_prefs.find(row=>row.user_id===db.owner);
    assert.equal(writes.length,2);assert.deepEqual(writes[0],writes[1]);
    assert.equal(row.audio_voice,'f');assert.equal(row.audio_muted,true);assert.equal(row.typing_best['my|copy|words'].cpm,120);
    assert.equal(db.preferenceVersions[db.owner],2);assert.equal((await pendingPreferences(page)).length,0);
    assert.deepEqual(await page.evaluate(()=>window.KGAudio.prefs),{voice:'f',muted:true});
  },true);

  await scenario('F2E2d actual audio controls: stale baseline stays exact until explicit current-state review and archive', 'preferences-audio', async page=>{
    await preferencesReady(page);
    await page.evaluate(()=>window.__kgF1.externalPreferences({audio_muted:true}));
    await audioVoice(page).click();
    await preferenceRegion(page).getByText(/original preference version or event conflicts/i).first().waitFor();
    const [original]=await pendingPreferences(page);
    assert.equal(original.expectedVersion,0);
    await preferenceRegion(page).getByRole('button',{name:'Refresh preferences',exact:true}).click();
    await preferencesReady(page,'f',true);
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,1);
    await preferenceRegion(page).getByRole('button',{name:'Archive outdated preference change',exact:true}).click();
    await preferenceRegion(page).getByText('Outdated preference change archived. You can now make a new change.',{exact:true}).waitFor();
    const archives=await page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith(window.KGPreferenceSave.archivePrefix))
      .map(key=>JSON.parse(localStorage.getItem(key))));
    assert.equal(archives.length,1);assert.deepEqual(archives[0].event,original);
    await audioVoice(page).click();
    await preferenceRegion(page).getByText('Preference change confirmed.',{exact:true}).waitFor();
    const writes=preferenceCalls(await snapshot(page),preferencePatchRpc);
    assert.equal(writes.length,2);assert.equal(writes[1].args.p_expected_version,1);
    assert.notEqual(writes[0].args.p_event_id,writes[1].args.p_event_id);
    assert.deepEqual(writes[1].args.p_patch,{audio_voice:'m'});
  },true);

  // R3 exercises the real preference hook. A held former-scope reply
  // can arrive after the current scope has explicitly archived its event.
  const r3ArchiveButton=page=>preferenceRegion(page).getByRole('button',{name:'Archive outdated preference change',exact:true});
  const r3Retry=page=>preferenceRegion(page).getByRole('button',{name:'Retry exact preference change',exact:true});
  const r3ObserveSave=page=>page.evaluate(()=>{
    const original=window.KGPreferenceSave.save;
    window.__r3Settled=[];
    window.KGPreferenceSave.save=(...args)=>original(...args).then(result=>{
      window.__r3Settled.push({status:result.status,eventId:args[1].eventId});
      return result;
    });
  });
  const r3ArchiveRecords=page=>page.evaluate(()=>Object.keys(localStorage)
    .filter(key=>key.startsWith(window.KGPreferenceSave.archivePrefix))
    .map(key=>JSON.parse(localStorage.getItem(key))));
  const r3ReturnToOwner=async page=>{
    await page.evaluate(()=>window.__kgF1.changeScope({ownerId:'11000000-0000-4000-8000-000000000099'}));
    await preferencesReady(page,'f',true);
    await page.evaluate(()=>window.__kgF1.changeScope({ownerId:'11000000-0000-4000-8000-000000000001'}));
    await preferencesReady(page,'m',false);
  };
  const r3Release=async(page,eventId)=>{
    await page.evaluate(()=>window.__kgF1.release());
    await page.waitForFunction(id=>window.__r3Settled.some(result=>result.eventId===id),eventId);
    // Let the real React continuation and synchronous recovery event finish.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  };
  for(const stage of ['patch','readback'])await scenario('R3 archived event stays terminal after held '+stage+' reply and A to B to A','preferences-audio',async page=>{
    await preferencesReady(page);await r3ObserveSave(page);
    await page.evaluate(name=>window.__kgF1.fault(name,'hold'),preferencePatchRpc);
    await audioVoice(page).click();
    await page.waitForFunction(name=>window.__kgF1.snapshot().preferenceRequests.some(request=>request.name===name),preferencePatchRpc);
    const [original]=await pendingPreferences(page);assert.ok(original);
    if(stage==='readback'){
      await page.evaluate(name=>window.__kgF1.fault(name,'hold'),preferenceReadRpc);
      await page.evaluate(()=>window.__kgF1.release());
      await page.waitForFunction(name=>window.__kgF1.snapshot().preferenceRequests.filter(request=>request.name===name).length===2,preferenceReadRpc);
    }
    await r3ReturnToOwner(page);
    await r3ArchiveButton(page).click();
    await preferenceRegion(page).getByText('Outdated preference change archived. You can now make a new change.',{exact:true}).waitFor();
    const archives=await r3ArchiveRecords(page);
    assert.equal(archives.length,1);assert.deepEqual(archives[0].event,original);
    assert.deepEqual(await pendingPreferences(page),[]);
    if(stage==='patch')await page.evaluate(()=>{
      // A successfully verified archive must remain terminal even while
      // storage temporarily becomes unreadable to the old callback.
      const get=Storage.prototype.getItem;
      window.__r3RestoreRead=()=>{Storage.prototype.getItem=get;};
      Storage.prototype.getItem=function(key){
        if(String(key).startsWith(window.KGPreferenceSave.archivePrefix))throw Error('Synthetic archive read failure');
        return get.call(this,key);
      };
    });
    await r3Release(page,original.eventId);
    if(stage==='patch')await page.evaluate(()=>window.__r3RestoreRead());
    assert.deepEqual(await pendingPreferences(page),[]);
    assert.deepEqual(await r3ArchiveRecords(page),archives);
    assert.equal(await r3Retry(page).count(),0,'No ghost recovery record may return from the old scope');
    assert.equal(await audioVoice(page).isDisabled(),false);
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,1);
    await audioMute(page).click();
    await preferenceRegion(page).getByText('Preference change confirmed.',{exact:true}).waitFor();
    const writes=preferenceCalls(await snapshot(page),preferencePatchRpc);
    assert.equal(writes.length,2);assert.notEqual(writes[1].args.p_event_id,original.eventId);
    assert.equal(writes[1].args.p_expected_version,1);assert.deepEqual(writes[1].args.p_patch,{audio_muted:true});
  },true,{otherPreferences:{audio_voice:'f',audio_muted:true}});

  for(const failure of ['write','cleanup'])await scenario('R3 failed archive '+failure+' retains the original and remains recoverable after stale reply','preferences-audio',async page=>{
    await preferencesReady(page);await r3ObserveSave(page);
    await page.evaluate(name=>window.__kgF1.fault(name,'hold'),preferencePatchRpc);
    await audioVoice(page).click();
    await page.waitForFunction(name=>window.__kgF1.snapshot().preferenceRequests.some(request=>request.name===name),preferencePatchRpc);
    const [original]=await pendingPreferences(page);assert.ok(original);
    await r3ReturnToOwner(page);
    await page.evaluate(failure=>{
      const method=failure==='write'?'setItem':'removeItem',original=Storage.prototype[method];
      const prefix=failure==='write'?window.KGPreferenceSave.archivePrefix:window.KGPreferenceSave.storagePrefix;
      window.__r3RestoreArchive=()=>{Storage.prototype[method]=original;};
      Storage.prototype[method]=function(key,...args){
        if(String(key).startsWith(prefix))throw Error('Synthetic archive '+failure+' failure');
        return original.call(this,key,...args);
      };
    },failure);
    await r3ArchiveButton(page).click();
    await preferenceRegion(page).getByText('Synthetic archive '+failure+' failure',{exact:true}).waitFor();
    await page.evaluate(()=>window.__r3RestoreArchive());
    assert.deepEqual(await pendingPreferences(page),[original]);
    const archive=await r3ArchiveRecords(page);
    assert.equal(archive.length,failure==='cleanup'?1:0);
    await r3Release(page,original.eventId);
    assert.deepEqual(await pendingPreferences(page),[original]);
    await r3Retry(page).waitFor();
    assert.equal(await audioVoice(page).isDisabled(),true);
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,1);
    if(failure==='cleanup'){
      await r3Retry(page).click();
      await preferenceRegion(page).getByText(/Finish archiving the original change/).first().waitFor();
      assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,1,'An incomplete archive cannot be replayed');
    }
    await r3ArchiveButton(page).click();
    await preferenceRegion(page).getByText('Outdated preference change archived. You can now make a new change.',{exact:true}).waitFor();
    assert.equal(await r3Retry(page).count(),0);assert.deepEqual(await pendingPreferences(page),[]);
    const complete=await r3ArchiveRecords(page);
    assert.equal(complete.length,1);assert.deepEqual(complete[0].event,original);
    if(failure==='cleanup')assert.deepEqual(complete,archive);
    assert.equal(await audioVoice(page).isDisabled(),false);
  },true,{otherPreferences:{audio_voice:'f',audio_muted:true}});

  await scenario('R3 another storage view archives an in-flight event without ghost recovery or stale state adoption','preferences-audio',async page=>{
    await preferencesReady(page);await r3ObserveSave(page);
    await page.evaluate(name=>window.__kgF1.fault(name,'hold'),preferencePatchRpc);
    await audioVoice(page).click();
    await page.waitForFunction(name=>window.__kgF1.snapshot().preferenceRequests.some(request=>request.name===name),preferencePatchRpc);
    const [event]=await pendingPreferences(page);
    await page.evaluate(event=>{
      const independent=window.KGPreferenceSave.createStore(),db=window.__kgF1.snapshot();
      const row=db.tables.kg_chart_user_prefs.find(row=>row.user_id===event.ownerId);
      independent.archive(event,{owner_id:event.ownerId,permission_revision:event.revision,version:db.preferenceVersions[event.ownerId],
        audio_voice:row.audio_voice,audio_muted:row.audio_muted,typing_best:row.typing_best});
      window.dispatchEvent(new StorageEvent('storage',{key:window.KGPreferenceSave.archivePrefix+event.ownerId+':'+event.eventId}));
    },event);
    await r3Retry(page).waitFor({state:'detached'});
    await r3Release(page,event.eventId);
    assert.deepEqual(await pendingPreferences(page),[]);
    assert.equal(await r3Retry(page).count(),0);
    assert.equal(await preferenceRegion(page).getByText('Preference change confirmed.',{exact:true}).count(),0);
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,1);
    await preferenceRegion(page).getByRole('button',{name:'Refresh preferences',exact:true}).click();
    await preferencesReady(page,'m',false);
    assert.equal(await audioVoice(page).isDisabled(),false);
  },true);

  // R3A uses independent adapters over the same storage, with a deterministic
  // operation schedule. This is not a naturally timed physical two-tab test.
  const r3aSettle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const r3aDownload=async page=>{
    const ready=page.waitForEvent('download');
    await preferenceRegion(page).getByRole('button',{name:'Download preference change',exact:true}).click();
    const download=await ready;
    return JSON.parse(await readFile(await download.path(),'utf8')).event;
  };
  const r3aBytes=(page,event)=>page.evaluate(event=>{
    const id=event.ownerId+':'+event.eventId;
    return {pending:localStorage.getItem(window.KGPreferenceSave.storagePrefix+id),
      archive:localStorage.getItem(window.KGPreferenceSave.archivePrefix+id),
      complete:localStorage.getItem('kg-chart-preference-archive-complete-v1:'+id)};
  },event);
  for(const stage of ['archive-read','pending-read','pending-write'])await scenario('R3A real preference retry stays terminal across '+stage+', storage notification and reload','preferences-audio',async page=>{
    await preferencesReady(page);
    if(stage==='pending-write')await page.evaluate(()=>{
      const set=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){
        if(String(key).startsWith(window.KGPreferenceSave.storagePrefix)){
          Storage.prototype.setItem=set;throw Error('Synthetic original persistence failure');
        }
        return set.call(this,key,value);
      };
    });
    else await page.evaluate(()=>window.__kgF1.externalPreferences({audio_muted:true}));
    await audioVoice(page).click();
    if(stage==='pending-write')await preferenceRegion(page).getByText('Synthetic original persistence failure',{exact:true}).first().waitFor();
    else await preferenceRegion(page).getByText(/original preference version or event conflicts/i).first().waitFor();
    const event=stage==='pending-write'?await r3aDownload(page):(await pendingPreferences(page))[0];
    assert.equal(event.expectedVersion,0);assert.deepEqual(event.patch,{audio_voice:'m'});
    if(stage==='pending-write')await page.evaluate(()=>window.__kgF1.externalPreferences({audio_muted:true}));
    await preferenceRegion(page).getByRole('button',{name:'Refresh preferences',exact:true}).click();
    await preferencesReady(page,'f',true);
    const writesBefore=preferenceCalls(await snapshot(page),preferencePatchRpc);
    assert.equal(writesBefore.length,stage==='pending-write'?0:1);
    await page.evaluate(({stage,event})=>{
      const api=window.KGPreferenceSave,store=window.__kgF1.preferenceStore,put=store.put;
      const id=event.ownerId+':'+event.eventId,pendingKey=api.storagePrefix+id,archiveKey=api.archivePrefix+id;
      const completeKey='kg-chart-preference-archive-complete-v1:'+id;
      window.__r3aInterleaving={fired:false,returned:false};
      // Install the boundary hook only when the real retry reaches put(),
      // after the real hook's earlier terminal checks have already run.
      store.put=input=>{
        store.put=put;
        const get=Storage.prototype.getItem,set=Storage.prototype.setItem,remove=Storage.prototype.removeItem,key=Storage.prototype.key;
        const storage={get length(){return localStorage.length;},key:i=>key.call(localStorage,i),
          getItem:k=>get.call(localStorage,k),setItem:(k,v)=>set.call(localStorage,k,v),removeItem:k=>remove.call(localStorage,k)};
        const independent=api.createStore({storage});
        const archiveOther=()=>{
          const trace=window.__r3aInterleaving;
          if(trace.fired)return;trace.fired=true;
          // In the missing-original scenario B first durably retains the
          // same exported event while A is about to perform its own put.
          if(stage==='pending-write')independent.put(event);
          const db=window.__kgF1.snapshot(),row=db.tables.kg_chart_user_prefs.find(row=>row.user_id===event.ownerId);
          independent.archive(event,{owner_id:event.ownerId,permission_revision:event.revision,
            version:db.preferenceVersions[event.ownerId],audio_voice:row.audio_voice,audio_muted:row.audio_muted,typing_best:row.typing_best});
          trace.archive=storage.getItem(archiveKey);trace.complete=storage.getItem(completeKey);
          trace.status=independent.archiveStatus(event);trace.pendingAfterArchive=storage.getItem(pendingKey);
        };
        Storage.prototype.getItem=function(k){
          const value=get.call(this,k);
          if(this===localStorage&&((stage==='archive-read'&&k===archiveKey&&value===null)||
              (stage==='pending-read'&&k===pendingKey&&value!==null)))archiveOther();
          return value;
        };
        Storage.prototype.setItem=function(k,value){
          if(this===localStorage&&stage==='pending-write'&&k===pendingKey)archiveOther();
          return set.call(this,k,value);
        };
        try{return put(input);}
        finally{Storage.prototype.getItem=get;Storage.prototype.setItem=set;window.__r3aInterleaving.returned=true;}
      };
    },{stage,event});
    await r3Retry(page).click();await r3aSettle(page);
    const trace=await page.evaluate(()=>window.__r3aInterleaving);
    assert.equal(trace.fired,true,'The selected storage boundary must actually be crossed');
    assert.equal(trace.returned,true);assert.equal(trace.status,'archived');assert.equal(trace.pendingAfterArchive,null);
    assert.equal(await r3Retry(page).count(),0,'The losing page must not resurrect a completed archive as a recovery item');
    assert.deepEqual(preferenceCalls(await snapshot(page),preferencePatchRpc),writesBefore,'No old event may be sent again');
    const retained=await r3aBytes(page,event);
    assert.ok(retained.archive);assert.equal(retained.complete,retained.archive,'Completion evidence must bind the exact archive bytes');
    assert.equal(retained.archive,trace.archive);assert.deepEqual(JSON.parse(retained.archive).event,event);
    if(stage==='pending-write')assert.equal(retained.pending,JSON.stringify(event),'The forced final write must leave an exact redundant original');
    if(retained.pending!==null)assert.equal(retained.pending,JSON.stringify(event),'A redundant pending record must remain the unchanged original');
    await page.evaluate(event=>window.dispatchEvent(new StorageEvent('storage',{
      key:window.KGPreferenceSave.storagePrefix+event.ownerId+':'+event.eventId})),event);
    await r3aSettle(page);assert.equal(await r3Retry(page).count(),0);
    assert.deepEqual(await r3aBytes(page,event),retained);
    await preferenceRegion(page).getByRole('button',{name:'Refresh preferences',exact:true}).click();
    await preferencesReady(page,'f',true);assert.equal(await audioMute(page).isDisabled(),false);
    await page.reload({waitUntil:'load'});await preferencesReady(page,'f',true);
    assert.equal(await r3Retry(page).count(),0,'Reload must retain terminal archive evidence without the former page-local set');
    assert.deepEqual(await r3aBytes(page,event),retained);
    assert.deepEqual(preferenceCalls(await snapshot(page),preferencePatchRpc),writesBefore);
    await preferenceRegion(page).getByRole('button',{name:'Refresh preferences',exact:true}).click();
    await preferencesReady(page,'f',true);await audioMute(page).click();
    await preferenceRegion(page).getByText('Preference change confirmed.',{exact:true}).waitFor();
    const db=await snapshot(page),writes=preferenceCalls(db,preferencePatchRpc),fresh=writes.at(-1).args;
    assert.equal(writes.length,writesBefore.length+1);assert.notEqual(fresh.p_event_id,event.eventId);
    assert.equal(fresh.p_expected_version,1);assert.deepEqual(fresh.p_patch,{audio_muted:false});
    const row=db.tables.kg_chart_user_prefs.find(row=>row.user_id===event.ownerId);
    assert.equal(row.audio_voice,'f');assert.equal(row.audio_muted,false);assert.equal(db.preferenceVersions[event.ownerId],2);
    assert.deepEqual(await r3aBytes(page,event),retained,'New authored work cannot rewrite the archived original or its evidence');
  },true);

  await scenario('R3A completion receipt write failure keeps archive-only work exportable across reload and explicit completion','preferences-audio',async page=>{
    await preferencesReady(page);
    await page.evaluate(()=>window.__kgF1.externalPreferences({audio_muted:true}));
    await audioVoice(page).click();
    await preferenceRegion(page).getByText(/original preference version or event conflicts/i).first().waitFor();
    const [event]=await pendingPreferences(page);
    await preferenceRegion(page).getByRole('button',{name:'Refresh preferences',exact:true}).click();
    await preferencesReady(page,'f',true);
    const failCompletion=()=>{
      const set=Storage.prototype.setItem;
      window.__r3aRestoreCompletion=()=>{Storage.prototype.setItem=set;};
      Storage.prototype.setItem=function(key,value){
        if(String(key).startsWith('kg-chart-preference-archive-complete-v1:'))throw Error('Synthetic completion receipt write failure');
        return set.call(this,key,value);
      };
    };
    await page.evaluate(failCompletion);
    await r3ArchiveButton(page).click();await r3aSettle(page);
    const bytes=await r3aBytes(page,event);
    assert.equal(bytes.pending,null);assert.ok(bytes.archive);assert.equal(bytes.complete,null);
    assert.equal(await audioVoice(page).isDisabled(),true);
    assert.deepEqual(await r3aDownload(page),event,'The original must remain exportable after its pending key was removed');
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,1);
    await page.addInitScript(failCompletion);
    await page.reload({waitUntil:'load'});await preferencesReady(page,'f',true);
    await r3Retry(page).waitFor();assert.equal(await audioVoice(page).isDisabled(),true);
    assert.deepEqual(await r3aDownload(page),event,'Reload must discover the incomplete archive-only original');
    assert.deepEqual(await r3aBytes(page,event),bytes);
    await r3Retry(page).click();await r3aSettle(page);
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,1,'Incomplete terminal evidence cannot authorize replay');
    await preferenceRegion(page).getByRole('button',{name:'Refresh preferences',exact:true}).click();
    await preferencesReady(page,'f',true);
    await page.evaluate(()=>window.__r3aRestoreCompletion());
    await r3ArchiveButton(page).click();await r3aSettle(page);
    assert.equal(await r3Retry(page).count(),0);
    const completed=await r3aBytes(page,event);
    assert.equal(completed.archive,bytes.archive);assert.equal(completed.complete,bytes.archive);assert.equal(completed.pending,null);
    assert.equal(await audioVoice(page).isDisabled(),false);
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,1);
  },true);

  for(const kind of ['newer-slower','older-higher','older-lower-noop']){
    const at=kind==='newer-slower'?'2026-01-01T10:00:00.000Z':new Date(Date.now()+120000).toISOString();
    const before={cpm:kind==='older-higher'?1:9000,last:kind==='older-higher'?1:700,at};
    await scenario(`F2E2d actual typing best: ${kind} keeps maximum CPM separate from latest run`, 'preferences', async page=>{
      await preferencesReady(page);
      assert.equal(await page.getByRole('button',{name:/Sentences/}).count(),0,'A legacy source setting cannot introduce restricted sentence provenance');
      if(kind==='older-higher'){
        await page.setViewportSize({width:390,height:844});
        await page.evaluate(name=>window.__kgF1.fault(name,'hold'),preferenceReadRpc);
      }
      await finishPreferenceTyping(page);
      if(kind==='older-higher'){
        await page.waitForFunction(name=>window.__kgF1.snapshot().preferenceRequests.filter(request=>request.name===name).length===2,preferenceReadRpc);
        await page.getByText('This run is not confirmed as an account personal best. Your current-run score is shown above.',{exact:true}).waitFor();
        assert.equal(await page.getByText('New personal best!',{exact:true}).count(),0);
        assert.equal(await page.getByText('Typing best confirmed.',{exact:true}).count(),0);
        if(process.env.KG_PREF_SCREENSHOT)await page.screenshot({path:process.env.KG_PREF_SCREENSHOT,fullPage:true});
        await page.evaluate(()=>window.__kgF1.release());
      }
      await page.getByText('Typing best confirmed.',{exact:true}).waitFor();
      const db=await snapshot(page),writes=preferenceCalls(db,preferencePatchRpc);
      assert.equal(writes.length,1);assert.deepEqual(Object.keys(writes[0].args.p_patch),['typing_best']);
      const entries=Object.entries(writes[0].args.p_patch.typing_best);
      assert.equal(entries.length,1);assert.equal(entries[0][0],'my|copy|words|food');
      const run=entries[0][1],actual=db.tables.kg_chart_user_prefs.find(row=>row.user_id===db.owner).typing_best[entries[0][0]];
      assert.equal(run.cpm,run.last,'Only this run is authored; the previous account best is not copied into its patch');
      assert.ok(run.cpm>1&&run.cpm<9000,'The real short typing run has a finite bounded CPM');
      assert.equal(actual.cpm,Math.max(before.cpm,run.cpm));
      assert.equal(actual.last,kind==='newer-slower'?run.last:before.last);
      assert.equal(actual.at,kind==='newer-slower'?run.at:before.at);
      assert.equal(db.preferenceVersions[db.owner],1,'Even an accepted value-preserving new event advances the account version once');
      if(kind==='older-lower-noop')assert.deepEqual(actual,before);
      assert.equal(await page.getByText('New personal best!',{exact:true}).count(),kind==='older-higher'?1:0);
      assert.equal(db.reads.some(read=>read.table==='kg_chart_user_prefs'||read.table==='kg_chart_sentences'),false);
      assert.equal((await pendingPreferences(page)).length,0);
    },true,{preferences:{typing_best:{'my|copy|words|food':before}},
      local:{kg_chart_typing:{languageCode:'my',mode:'copy',source:'sentences',topicId:'food',duration:60}}});
  }

  await scenario('F2E2d actual typing recovery: original mode and topic survive a failed preference save and later setup changes', 'preferences', async page=>{
    await preferencesReady(page);
    await page.evaluate(name=>window.__kgF1.fault(name,'fail'),preferencePatchRpc);
    await finishPreferenceTyping(page);
    await preferenceRegion(page).getByText('Typing best change is not confirmed',{exact:true}).waitFor();
    await page.getByText('This run is not confirmed as an account personal best. Your current-run score is shown above.',{exact:true}).waitFor();
    const [original]=await pendingPreferences(page);
    assert.deepEqual(Object.keys(original.patch.typing_best),['my|recall|words|food']);
    assert.equal((await snapshot(page)).tables[sessions].length,1,'Quiz confirmation remains independent of the failed preference event');
    await page.getByRole('button',{name:'← Back to Setup',exact:true}).click();
    await page.getByRole('button',{name:'👀 Copy the word',exact:true}).click();
    await page.getByLabel('Topic',{exact:true}).selectOption('all');
    await preferenceRegion(page).getByRole('button',{name:'Refresh preferences',exact:true}).click();
    await preferencesReady(page);
    assert.deepEqual((await pendingPreferences(page))[0],original);
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,1);
    await preferenceRegion(page).getByRole('button',{name:'Retry exact preference change',exact:true}).click();
    await preferenceRegion(page).getByText('Preference change confirmed.',{exact:true}).waitFor();
    let db=await snapshot(page),writes=preferenceCalls(db,preferencePatchRpc);
    assert.deepEqual(writes[0],writes[1]);
    assert.equal(await page.getByText(/^Your best:/).count(),0,'An earlier recall/topic result must not become a copy/all best');
    await finishPreferenceTyping(page);
    await page.getByText('Typing best confirmed.',{exact:true}).waitFor();
    db=await snapshot(page);writes=preferenceCalls(db,preferencePatchRpc);
    assert.equal(writes.length,3);assert.deepEqual(Object.keys(writes[2].args.p_patch.typing_best),['my|copy|words']);
    assert.notEqual(writes[2].args.p_event_id,writes[0].args.p_event_id);
    assert.equal(writes[2].args.p_expected_version,1);
    assert.deepEqual(Object.keys(db.tables.kg_chart_user_prefs.find(row=>row.user_id===db.owner).typing_best).sort(),
      ['my|copy|words','my|recall|words|food']);
  },true,{local:{kg_chart_typing:{languageCode:'my',mode:'recall',source:'words',topicId:'food',duration:60}}});

  await scenario('F2E2d actual shared preferences: typing finished during held audio save keeps a separate original event without automatic rebasing', 'preferences', async page=>{
    await preferencesReady(page);
    await page.evaluate(name=>window.__kgF1.fault(name,'hold'),preferencePatchRpc);
    await audioVoice(page).click();
    await page.waitForFunction(name=>window.__kgF1.snapshot().preferenceRequests.some(request=>request.name===name),preferencePatchRpc);
    await finishPreferenceTyping(page);
    await preferenceRegion(page).getByText('Typing best change is not confirmed',{exact:true}).waitFor();
    const events=await pendingPreferences(page),typing=events.find(event=>event.patch.typing_best),voice=events.find(event=>event.patch.audio_voice);
    assert.equal(events.length,2);assert.equal(typing.expectedVersion,0);assert.equal(voice.expectedVersion,0);
    assert.notEqual(typing.eventId,voice.eventId);
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,1,'The second event is retained without another in-flight owner RPC');
    await page.evaluate(()=>window.__kgF1.release());
    await preferenceRegion(page).getByText('Preference change confirmed.',{exact:true}).waitFor();
    assert.deepEqual(await pendingPreferences(page),[typing]);
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,1,'Clearing the first event cannot automatically replay the next');
    await preferenceRegion(page).getByRole('button',{name:'Retry exact preference change',exact:true}).click();
    await preferenceRegion(page).getByText(/original preference version or event conflicts/i).first().waitFor();
    assert.deepEqual(await pendingPreferences(page),[typing]);
    const db=await snapshot(page),writes=preferenceCalls(db,preferencePatchRpc);
    assert.equal(writes.length,2);assert.equal(writes[1].args.p_event_id,typing.eventId);assert.equal(writes[1].args.p_expected_version,0);
    assert.deepEqual(writes[1].args.p_patch,typing.patch);
    assert.deepEqual(db.tables.kg_chart_user_prefs.find(row=>row.user_id===db.owner).typing_best,{});
  },true);

  await scenario('F2E2d actual audio lifecycle: old account read cannot replace the newly verified owner', 'preferences-audio', async page=>{
    await page.waitForFunction(name=>window.__kgF1.snapshot().preferenceRequests.length===1,preferenceReadRpc);
    await page.evaluate(()=>window.__kgF1.changeScope({ownerId:'11000000-0000-4000-8000-000000000099'}));
    await preferencesReady(page,'f',true);
    await page.evaluate(()=>window.__kgF1.release());
    await preferencesReady(page,'f',true);
    assert.deepEqual(await page.evaluate(()=>window.KGAudio.prefs),{voice:'f',muted:true});
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,0);
  },true,{preferences:{audio_voice:'m',audio_muted:false},otherPreferences:{audio_voice:'f',audio_muted:true},
    faults:[{table:preferenceReadRpc,mode:'hold'}]});

  for(const [kind,patch] of [
    ['owner',{ownerId:'11000000-0000-4000-8000-000000000099'}],
    ['revision',{revision:18}],
    ['logout',{logout:true}],
  ])await scenario(`F2E2d actual preference lifecycle: ${kind} change holds the original event and prevents a stale audio result`, 'preferences-audio', async page=>{
    await preferencesReady(page);
    await page.evaluate(name=>window.__kgF1.fault(name,'hold'),preferencePatchRpc);
    await audioVoice(page).click();
    await page.waitForFunction(name=>window.__kgF1.snapshot().preferenceRequests.some(request=>request.name===name),preferencePatchRpc);
    const [original]=await pendingPreferences(page);
    await page.evaluate(value=>window.__kgF1.changeScope(value),patch);
    if(kind==='owner')await preferencesReady(page,'f',true);
    else if(kind==='revision')await preferencesReady(page,'m',false);
    else await audioVoice(page).waitFor({state:'detached'});
    await page.evaluate(()=>window.__kgF1.release());
    assert.deepEqual((await pendingPreferences(page))[0],original);
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,1);
    assert.equal(await preferenceRegion(page).getByText('Preference change confirmed.',{exact:true}).count(),0);
    if(kind==='owner')assert.deepEqual(await page.evaluate(()=>window.KGAudio.prefs),{voice:'f',muted:true});
    if(kind==='revision'){
      await preferenceRegion(page).getByText('This change belongs to an earlier permission revision and is held for review.',{exact:true}).waitFor();
      assert.equal(await preferenceRegion(page).getByRole('button',{name:'Retry exact preference change',exact:true}).isDisabled(),true);
      assert.equal(await preferenceRegion(page).getByRole('button',{name:'Archive outdated preference change',exact:true}).count(),0);
    }
    if(kind==='logout')assert.equal(await page.evaluate(()=>window.KGAudio.prefs.muted),true);
  },true,{otherPreferences:{audio_voice:'f',audio_muted:true}});

  await scenario('F2E2d actual audio lifecycle: a same-owner legacy initialization reply cannot undo a later voice choice', 'preferences-audio', async page=>{
    await page.waitForFunction(()=>window.__kgF1.snapshot().reads.some(read=>read.table==='kg_chart_user_prefs'));
    await audioVoice(page).click();
    await page.waitForFunction(()=>window.__kgF1.snapshot().requests.some(request=>request.table==='kg_chart_user_prefs'));
    assert.equal(await audioVoice(page).getAttribute('title'),'Voice: male (tap to switch)');
    await page.evaluate(()=>window.__kgF1.release());
    await audioVoice(page).click({trial:true});
    assert.equal(await audioVoice(page).getAttribute('title'),'Voice: male (tap to switch)');
    assert.equal(await page.evaluate(()=>window.KGAudio.prefs.voice),'m');
    const db=await snapshot(page);
    assert.equal(db.tables.kg_chart_user_prefs.find(row=>row.user_id===db.owner).audio_voice,'m');
    assert.equal(db.preferenceRequests.length,0);
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_user_prefs','hold-read'));
    await page.evaluate(()=>window.__kgF1.changeScope({ownerId:'11000000-0000-4000-8000-000000000099'}));
    await page.waitForFunction(()=>window.__kgF1.snapshot().reads.filter(read=>read.table==='kg_chart_user_prefs').length===2);
    await page.evaluate(()=>window.__kgF1.changeScope({ownerId:'11000000-0000-4000-8000-000000000001',policyState:'restricted'}));
    await preferencesReady(page,'m',false);
    await page.evaluate(()=>window.__kgF1.release());
    await audioVoice(page).click({trial:true});
    assert.deepEqual(await page.evaluate(()=>window.KGAudio.prefs),{voice:'m',muted:false},
      'A different former legacy owner cannot replace the current restricted audio snapshot');
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,0);
  },true,{policyState:'legacy',faults:[{table:'kg_chart_user_prefs',mode:'hold-read'}]});

  await scenario('F2E2d actual preferences: offline facade keeps an exact pending event and revoked typing history is not uploaded or erased', 'preferences-audio', async page=>{
    await preferencesReady(page);
    await page.evaluate(()=>{window.KGOffline={client:window.__fakeClient};});
    await audioVoice(page).click();
    await preferenceRegion(page).getByText(/Restricted preferences require the online server/).first().waitFor();
    const [original]=await pendingPreferences(page);
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,0);
    await page.evaluate(()=>{delete window.KGOffline;});
    await preferenceRegion(page).getByRole('button',{name:'Retry exact preference change',exact:true}).click();
    await preferenceRegion(page).getByText('Preference change confirmed.',{exact:true}).waitFor();
    const db=await snapshot(page),writes=preferenceCalls(db,preferencePatchRpc),row=db.tables.kg_chart_user_prefs.find(row=>row.user_id===db.owner);
    assert.equal(writes.length,1);assert.equal(writes[0].args.p_event_id,original.eventId);
    assert.deepEqual(writes[0].args.p_patch,{audio_voice:'m'});
    assert.deepEqual(row.typing_best,{'my|copy|words|food':{cpm:95,last:80,at:'2026-01-01T10:00:00Z'}});
    assert.equal(row.audio_voice,'m');assert.equal((await pendingPreferences(page)).length,0);
  },true,{typingAllowed:false,preferences:{typing_best:{'my|copy|words|food':{cpm:95,last:80,at:'2026-01-01T10:00:00Z'}}}});

  await scenario('F2E2d actual typing attribution: current authored baseline and exact current key determine confirmation, not run-start best', 'preferences', async page=>{
    await preferencesReady(page);
    const began=Date.now();
    await page.clock.setFixedTime(began);
    await page.getByRole('button',{name:'Start',exact:true}).click();
    const word=await page.locator('[aria-label^="Native "]').getAttribute('aria-label');
    await page.getByRole('textbox',{name:'Type here'}).fill(word);
    await page.evaluate(at=>window.__kgF1.externalPreferences({typing_best:{
      'my|copy|words':{cpm:180,last:180,at}}}),new Date(began-1000).toISOString());
    await preferenceRegion(page).getByRole('button',{name:'Refresh preferences',exact:true}).click();
    await preferencesReady(page);
    // Seven non-space characters over 2.333 seconds round to 180 CPM. This
    // uses the actual run clock/input path with Playwright's supported Date
    // control; no preference or metric is injected into the component.
    await page.clock.setFixedTime(began+2333);
    await page.getByRole('button',{name:'← Back',exact:true}).click();
    await page.getByText('Typing best confirmed.',{exact:true}).waitFor();
    assert.equal(await page.getByText('New personal best!',{exact:true}).count(),0);
    let db=await snapshot(page),write=preferenceCalls(db,preferencePatchRpc)[0];
    assert.equal(write.args.p_expected_version,1);assert.equal(write.args.p_patch.typing_best['my|copy|words'].cpm,180);
    assert.equal(db.preferenceVersions[db.owner],2);
    await page.evaluate(()=>{
      const db=window.__kgF1.snapshot(),row=db.tables.kg_chart_user_prefs.find(row=>row.user_id===db.owner);
      window.__kgF1.seedPreferences({typing_best:{...row.typing_best,
        'my|recall|words':{cpm:50,last:50,at:'2026-01-01T10:00:00Z'}}},{version:2});
    });
    await preferenceRegion(page).getByRole('button',{name:'Refresh preferences',exact:true}).click();
    await preferencesReady(page);
    await page.getByText('Typing best confirmed.',{exact:true}).waitFor();
    await page.evaluate(()=>{
      const db=window.__kgF1.snapshot(),row=db.tables.kg_chart_user_prefs.find(row=>row.user_id===db.owner);
      window.__kgF1.seedPreferences({typing_best:{...row.typing_best,
        'my|copy|words':{...row.typing_best['my|copy|words'],cpm:181}}},{version:2});
    });
    await preferenceRegion(page).getByRole('button',{name:'Refresh preferences',exact:true}).click();
    await preferencesReady(page);
    await page.getByText('This run is not confirmed as an account personal best. Your current-run score is shown above.',{exact:true}).waitFor();
    assert.equal(await page.getByText('Typing best confirmed.',{exact:true}).count(),0);
    assert.equal(await page.getByText('New personal best!',{exact:true}).count(),0);
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,1);
  },true,{preferences:{typing_best:{'my|copy|words':{cpm:100,last:100,at:'2026-01-01T10:00:00Z'}}}});

  await scenario('F2E2d actual typing lifecycle: language switch retains original quiz history without relabelling an unfinished run as a new best', 'preferences', async page=>{
    await preferencesReady(page);
    await page.getByRole('button',{name:'Start',exact:true}).click();
    const word=await page.locator('[aria-label^="Native "]').getAttribute('aria-label');
    await page.getByRole('textbox',{name:'Type here'}).fill(word);
    await page.evaluate(()=>window.__kgF1.changeScope({languageCode:'ja'}));
    await page.getByRole('button',{name:'Start',exact:true}).waitFor();
    assert.equal(preferenceCalls(await snapshot(page),preferencePatchRpc).length,0);
    assert.equal((await pendingPreferences(page)).length,0);
    const drafts=await page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith(window.KGQuizSave.timedStoragePrefix))
      .map(key=>JSON.parse(localStorage.getItem(key))));
    assert.equal(drafts.length,1);assert.equal(drafts[0].languageCode,'my');assert.equal(drafts[0].session.quiz_type,'typing_copy');
    assert.equal(drafts[0].answers.length,1);
    assert.equal(await page.getByText('New personal best!',{exact:true}).count(),0);
  },true);

  await scenario('F2E2d actual legacy typing: late reads cannot overwrite a newer run or continue after owner and access changes', 'preferences', async page=>{
    const ownerA='11000000-0000-4000-8000-000000000001',ownerB='11000000-0000-4000-8000-000000000099';
    const keyA='kg_chart_typing_best:owner:'+ownerA,keyB='kg_chart_typing_best:owner:'+ownerB;
    await page.waitForFunction(()=>window.__kgF1.snapshot().reads.some(read=>
      read.table==='kg_chart_user_prefs'&&read.columns==='typing_best'));
    await finishPreferenceTyping(page);
    await page.waitForFunction(()=>window.__kgF1.snapshot().requests.filter(request=>request.table==='kg_chart_user_prefs').length===1);
    const fresh=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),keyA);
    assert.ok(fresh['my|copy|words'].cpm>1);
    assert.equal(fresh['my|copy|words'].last,fresh['my|copy|words'].cpm);
    await page.evaluate(()=>window.__kgF1.release());
    await audioVoice(page).click({trial:true});
    assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),keyA),fresh,
      'A late initialization read must not restore the older owner-scoped best after a fresh run');
    let db=await snapshot(page);
    assert.equal(db.requests.filter(request=>request.table==='kg_chart_user_prefs').length,1);
    assert.deepEqual(db.tables.kg_chart_user_prefs.find(row=>row.user_id===ownerA).typing_best,fresh);

    const withPendingMerge={...fresh,'my|recall|words':{cpm:333,last:333,at:'2026-01-03T10:00:00Z'}};
    await page.evaluate(({key,value})=>localStorage.setItem(key,JSON.stringify(value)),{key:keyA,value:withPendingMerge});
    const reads=db.reads.filter(read=>read.table==='kg_chart_user_prefs'&&read.columns==='typing_best').length;
    await page.getByRole('button',{name:'Leave quiz view',exact:true}).click();
    await page.getByText('Outside quiz',{exact:true}).waitFor();
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_user_prefs','hold-typing-read'));
    await page.getByRole('button',{name:'Reopen quiz view',exact:true}).click();
    await page.waitForFunction(count=>window.__kgF1.snapshot().reads.filter(read=>
      read.table==='kg_chart_user_prefs'&&read.columns==='typing_best').length===count,reads+1);
    await page.evaluate(ownerId=>window.__kgF1.changeScope({ownerId,revision:18,policyState:'restricted'}),ownerB);
    await preferencesReady(page);
    await page.evaluate(()=>window.__kgF1.release());
    await audioVoice(page).click({trial:true});
    db=await snapshot(page);
    assert.equal(db.requests.filter(request=>request.table==='kg_chart_user_prefs').length,1,
      'The obsolete legacy merge must stop before any raw upsert after owner/revision/mode changed');
    assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),keyA),withPendingMerge);
    assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),keyB),
      {'my|copy|words':{cpm:777,last:777,at:'2026-01-02T10:00:00Z'}});
    assert.deepEqual(db.tables.kg_chart_user_prefs.find(row=>row.user_id===ownerA).typing_best,fresh);
    assert.equal(await page.getByText(/^Your best:/).count(),0,'The new restricted owner must not adopt even its old legacy local mirror');
    assert.equal(preferenceCalls(db,preferencePatchRpc).length,0);
  },true,{policyState:'legacy',preferences:{typing_best:{'my|copy|words':{cpm:0,last:0,at:'2026-01-01T10:00:00Z'}}},
    otherPreferences:{typing_best:{}},faults:[{table:'kg_chart_user_prefs',mode:'hold-typing-read'}],local:{
      'kg_chart_typing_best:owner:11000000-0000-4000-8000-000000000001':{'my|copy|words':{cpm:1,last:1,at:'2026-01-02T10:00:00Z'}},
      'kg_chart_typing_best:owner:11000000-0000-4000-8000-000000000099':{'my|copy|words':{cpm:777,last:777,at:'2026-01-02T10:00:00Z'}}}});

  await scenario('F2E2e actual word flags: styled detail form keeps one immutable intent and permits a distinct later report', 'flags-chart', async page=>{
    let dialog=await openWordFlag(page);
    assert.equal(await dialog.getByRole('button',{name:'Cancel',exact:true}).evaluate(button=>button===document.activeElement),true);
    await page.keyboard.press('Tab');
    assert.equal(await dialog.evaluate(node=>node.contains(document.activeElement)),true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await dialog.getByRole('button',{name:'Cancel',exact:true}).evaluate(button=>button===document.activeElement),true);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.equal((await snapshot(page)).flagRequests.length,0);
    dialog=await openWordFlag(page);
    const notes='Original note — စမ်းသပ် · do not replace',suggestion='सुधार';
    await dialog.locator('input').fill(suggestion);
    await dialog.locator('textarea').fill(notes);
    await page.evaluate(name=>window.__kgF1.fault(name,'hold'),flagRpc);
    await dialog.getByRole('button',{name:'Submit Flag',exact:true}).dblclick();
    await page.waitForFunction(()=>window.__kgF1.snapshot().flagRequests.length===1);
    const [draft]=await pendingFlags(page),first=(await snapshot(page)).flagRequests[0];
    assert.equal(draft.ownerId,'11000000-0000-4000-8000-000000000001');
    assert.equal(draft.languageCode,'my');assert.equal(draft.revision,17);
    assert.equal(draft.flags.length,1);assert.deepEqual(draft.batches,[[draft.flags[0].id]]);
    assert.deepEqual(first.args,{p_expected_revision:17,p_owner_id:draft.ownerId,p_flags:draft.flags});
    assert.deepEqual(draft.flags[0],{id:draft.flags[0].id,language_code:'my',
      vocabulary_id:'22000000-0000-4000-8000-000000000001',sentence_id:null,colour_phrase_id:null,
      reason:'pronunciation',notes,status:'open',shown_devanagari:'शब्द 0',suggestion});
    await dialog.getByText('0 of 1 flags confirmed.',{exact:true}).waitFor();
    assert.equal(await dialog.getByRole('button',{name:'Done',exact:true}).count(),0);
    assert.equal(await dialog.locator('textarea').isDisabled(),true);
    assert.equal(await dialog.locator('input').isDisabled(),true);
    await page.keyboard.press('Tab');
    assert.equal(await dialog.evaluate(node=>node.contains(document.activeElement)),true);
    await page.evaluate(()=>window.__kgF1.release());
    await dialog.getByRole('button',{name:'Done',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    assert.equal((await pendingFlags(page)).length,0);
    assert.equal(await page.locator('#root').getAttribute('inert'),null);
    dialog=await openWordFlag(page);
    await dialog.locator('input').fill(suggestion);await dialog.locator('textarea').fill(notes);
    await dialog.getByRole('button',{name:'Submit Flag',exact:true}).click();
    await dialog.getByRole('button',{name:'Done',exact:true}).waitFor();
    const db=await snapshot(page);
    assert.equal(db.flagRequests.length,2);assert.equal(db.tables.kg_chart_flags.length,2);
    assert.notEqual(db.flagRequests[1].args.p_flags[0].id,draft.flags[0].id);
    assert.deepEqual({...db.flagRequests[1].args.p_flags[0],id:draft.flags[0].id},draft.flags[0]);
    assertFlagOnlyRpc(db);
  },true);

  await scenario('F2E2e actual sentence flag: the displayed sentence ID and allowed reason survive submission', 'flags-sentence', async page=>{
    await page.getByRole('button',{name:/^Start Quiz/}).click();
    const native=(await page.getByText(/^Sentence [0-3]$/).first().textContent()).trim();
    await page.getByRole('button',{name:/Meaning [0-3]/}).first().click();
    const origin=page.getByTitle('Flag wrong Devanagari, word, picture…',{exact:true}).last();
    await origin.click();
    const dialog=flagDialog(page);await dialog.waitFor();
    assert.equal(await dialog.getByRole('button',{name:/Missing Image/}).count(),0);
    await dialog.getByRole('button',{name:/Missing Translation/}).click();
    await dialog.locator('textarea').fill('Original sentence translation report');
    await dialog.getByRole('button',{name:'Submit Flag',exact:true}).click();
    await dialog.getByRole('button',{name:'Done',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    await origin.click({trial:true});
    assert.equal(await origin.evaluate(button=>button===document.activeElement),true);
    const db=await snapshot(page),flag=db.flagRequests[0].args.p_flags[0];
    assert.equal(flag.sentence_id,db.tables.kg_chart_sentences.find(row=>row.native_text===native).id);
    assert.equal(flag.vocabulary_id,null);assert.equal(flag.colour_phrase_id,null);
    assert.equal(flag.reason,'missing_translation');assert.equal(flag.suggestion,null);
    assert.equal(flag.notes,'Original sentence translation report');assert.equal(flag.language_code,'my');
    assert.equal(db.callbacks,0);assert.equal(db.levelRequests.length,0);assertFlagOnlyRpc(db);
  },true);

  await scenario('F2E2e actual colour flag: the original phrase ID is retained without invented vocabulary identity', 'flags-colour', async page=>{
    await page.getByRole('button',{name:/^Start Quiz/}).click();
    const target=await page.locator('[data-colour-target]').getAttribute('data-colour-target');
    await page.locator('[data-colour-option]').first().click();
    await page.getByTitle('Flag wrong Devanagari, word, picture…',{exact:true}).last().click();
    const dialog=flagDialog(page);await dialog.waitFor();
    assert.equal(await dialog.getByRole('button',{name:/Missing Translation/}).count(),0);
    await dialog.getByRole('button',{name:/Picture or colour looks wrong/}).click();
    await dialog.locator('textarea').fill('Original colour picture report');
    await dialog.getByRole('button',{name:'Submit Flag',exact:true}).click();
    await dialog.getByRole('button',{name:'Done',exact:true}).waitFor();
    const db=await snapshot(page),flag=db.flagRequests[0].args.p_flags[0];
    assert.equal(flag.colour_phrase_id,target);assert.equal(flag.vocabulary_id,null);assert.equal(flag.sentence_id,null);
    assert.equal(flag.reason,'missing_image');assert.equal(flag.suggestion,null);assert.equal(flag.language_code,'my');
    assert.equal(flag.notes,'Original colour picture report');assert.equal(db.levelRequests.length,0);assertFlagOnlyRpc(db);
  },true);

  await scenario('F2E2e actual mobile batch: ten confirmed reports and a lost final reply survive reload and exact remaining retry', 'flags-chart', async page=>{
    await page.setViewportSize({width:390,height:844});
    const dialog=await openBatchFlags(page);
    await page.evaluate(name=>{window.__kgF1.fault(name,'pass');window.__kgF1.fault(name,'lost-ack');},flagRpc);
    await dialog.getByRole('button',{name:'Flag 12 Items',exact:true}).click();
    await dialog.getByText('10 of 12 flags confirmed.',{exact:true}).waitFor();
    const [draft]=await pendingFlags(page);let db=await snapshot(page);
    assert.equal(draft.flags.length,12);assert.deepEqual(draft.batches.map(batch=>batch.length),[10,2]);
    assert.equal(new Set(draft.flags.map(flag=>flag.id)).size,12);
    assert.equal(db.flagRequests.length,2);assert.equal(db.tables.kg_chart_flags.length,12);
    assert.equal(await dialog.getByRole('button',{name:'Done',exact:true}).count(),0);
    assert.equal(await page.locator('button').filter({hasText:'Exit Flag Mode'}).count(),1,'Chart must not receive onDone for a partial acknowledgement');
    if(process.env.KG_FLAG_SCREENSHOT)await page.screenshot({path:process.env.KG_FLAG_SCREENSHOT,fullPage:true});
    const close=dialog.getByRole('button',{name:'Close and keep pending flags',exact:true});
    await close.scrollIntoViewIfNeeded();
    for(const control of [close,dialog.getByRole('button',{name:'Retry exact flags',exact:true}),
      dialog.getByRole('button',{name:'Download pending flags',exact:true})]){
      await control.click({trial:true});
      const bounds=await control.boundingBox();
      assert.ok(bounds&&bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=390&&bounds.y+bounds.height<=844,
        'Every original recovery action must remain reachable inside the phone viewport');
    }
    assert.equal(await page.locator('#root').getAttribute('inert'),'');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    if(process.env.KG_FLAG_SCREENSHOT)await page.screenshot({path:process.env.KG_FLAG_SCREENSHOT.replace(/\.png$/,'-controls.png')});
    await page.reload({waitUntil:'load'});
    await flagRecovery(page).getByText('10 of 12 flags confirmed.',{exact:true}).waitFor();
    assert.deepEqual(await pendingFlags(page),[draft]);
    assert.equal((await snapshot(page)).flagRequests.length,2,'Reload must only display original recovery work');
    await page.evaluate(({id,name})=>{window.__kgF1.moderateFlag(id);window.__kgF1.fault(name,'reversed');},
      {id:draft.batches[1][0],name:flagRpc});
    await flagRecovery(page).getByRole('button',{name:'Retry exact flags',exact:true}).click();
    await flagRecovery(page).getByText('12 flags confirmed for review.',{exact:true}).waitFor();
    db=await snapshot(page);
    assert.equal(db.flagRequests.length,3);assert.deepEqual(db.flagRequests[2].args,db.flagRequests[1].args);
    assert.equal(db.tables.kg_chart_flags.length,12);assert.equal((await pendingFlags(page)).length,0);
    assert.equal(db.tables.kg_chart_flags.find(flag=>flag.id===draft.batches[1][0]).status,'resolved');
    assert.equal(db.tables.kg_chart_flags.find(flag=>flag.id===draft.batches[1][0]).resolved_at,'2026-11-28T12:00:00Z');
    assert.equal(await page.getByRole('heading',{name:/approved|resolved/i}).count(),0);
    assertFlagOnlyRpc(db);
  },true);

  await scenario('F2E2e actual batch: malformed receipt IDs counts and revision never advance or rewrite the original selection', 'flags-chart', async page=>{
    const dialog=await openBatchFlags(page);
    const faults=['wrong-id','duplicate-id','extra-id','wrong-count','wrong-revision'];
    await page.evaluate(({name,mode})=>window.__kgF1.fault(name,mode),{name:flagRpc,mode:faults[0]});
    await dialog.getByRole('button',{name:'Flag 12 Items',exact:true}).click();
    await dialog.getByText('The server did not confirm exactly this original batch of reports.',{exact:true}).waitFor();
    const [draft]=await pendingFlags(page),original=(await snapshot(page)).flagRequests[0].args;
    for(const mode of faults.slice(1)){
      await page.evaluate(({name,mode})=>window.__kgF1.fault(name,mode),{name:flagRpc,mode});
      await dialog.getByRole('button',{name:'Retry exact flags',exact:true}).click();
      await dialog.getByText('The server did not confirm exactly this original batch of reports.',{exact:true}).waitFor();
      await dialog.getByRole('button',{name:'Retry exact flags',exact:true}).click({trial:true});
      assert.deepEqual(await pendingFlags(page),[draft]);
      await dialog.getByText('0 of 12 flags confirmed.',{exact:true}).waitFor();
    }
    let db=await snapshot(page);
    assert.equal(db.flagRequests.length,5);assert.equal(db.tables.kg_chart_flags.length,10);
    assert.ok(db.flagRequests.every(request=>JSON.stringify(request.args)===JSON.stringify(original)));
    assert.equal(await dialog.getByRole('button',{name:'Done',exact:true}).count(),0);
    await page.evaluate(name=>window.__kgF1.fault(name,'reversed'),flagRpc);
    await dialog.getByRole('button',{name:'Retry exact flags',exact:true}).click();
    await dialog.getByRole('button',{name:'Done',exact:true}).waitFor();
    db=await snapshot(page);assert.equal(db.flagRequests.length,7);assert.equal(db.tables.kg_chart_flags.length,12);
    assert.deepEqual(db.flagRequests[5].args,original);assert.equal((await pendingFlags(page)).length,0);assertFlagOnlyRpc(db);
  },true);

  await scenario('F2E2e actual batch: closing a busy dialog stops later batches until explicit original recovery', 'flags-chart', async page=>{
    const dialog=await openBatchFlags(page);
    await page.evaluate(name=>window.__kgF1.fault(name,'hold'),flagRpc);
    await dialog.getByRole('button',{name:'Flag 12 Items',exact:true}).click();
    await page.waitForFunction(()=>window.__kgF1.snapshot().flagRequests.length===1);
    const [draft]=await pendingFlags(page);
    await dialog.getByRole('button',{name:'Close and keep pending flags',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    await page.evaluate(()=>window.__kgF1.release());
    await flagRecovery(page).getByRole('button',{name:'Retry exact flags',exact:true}).click({trial:true});
    assert.equal((await snapshot(page)).flagRequests.length,1);
    assert.deepEqual(await pendingFlags(page),[draft]);
    await flagRecovery(page).getByRole('button',{name:'Retry exact flags',exact:true}).click();
    await flagRecovery(page).getByText('12 flags confirmed for review.',{exact:true}).waitFor();
    const db=await snapshot(page);
    assert.equal(db.tables.kg_chart_flags.length,12);
    assert.deepEqual(db.flagRequests.at(-1).args.p_flags,draft.flags.filter(flag=>draft.batches[1].includes(flag.id)));
    for(const request of db.flagRequests)for(const flag of request.args.p_flags)
      assert.deepEqual(flag,draft.flags.find(original=>original.id===flag.id));
    assert.equal((await pendingFlags(page)).length,0);assertFlagOnlyRpc(db);
  },true);

  for(const [kind,patch] of [['owner',{ownerId:'11000000-0000-4000-8000-000000000099'}],
    ['language',{languageCode:'ja'}],['revision',{revision:18}]])await scenario(
    `F2E2e actual batch: ${kind} change rejects stale completion and stops continuation under the original IDs`, 'flags-chart', async page=>{
      const dialog=await openBatchFlags(page);
      await page.evaluate(name=>window.__kgF1.fault(name,'hold'),flagRpc);
      await dialog.getByRole('button',{name:'Flag 12 Items',exact:true}).click();
      await page.waitForFunction(()=>window.__kgF1.snapshot().flagRequests.length===1);
      const [draft]=await pendingFlags(page);
      await page.evaluate(patch=>window.__kgF1.changeScope(patch),patch);
      await page.evaluate(()=>window.__kgF1.release());
      await page.waitForFunction(()=>document.querySelector('[role="dialog"]')===null||
        document.querySelector('[role="dialog"]').textContent.includes('Report context changed'));
      // Scope invalidation must become visible before inspecting the stopped
      // task; the panel exposes changed-revision work but never another owner.
      if(await dialog.count())await dialog.getByRole('button',{name:/Close|Cancel/}).click();
      await dialog.waitFor({state:'hidden'});
      assert.equal((await snapshot(page)).flagRequests.length,1);
      assert.deepEqual(await pendingFlags(page),[draft]);
      assert.equal(draft.ownerId,'11000000-0000-4000-8000-000000000001');
      assert.equal(draft.languageCode,'my');assert.equal(draft.revision,17);
      if(kind==='revision'){
        await flagRecovery(page).getByText('These flags belong to an earlier permission revision and are held for review.',{exact:true}).waitFor();
        assert.equal(await flagRecovery(page).getByRole('button',{name:'Retry exact flags',exact:true}).isDisabled(),true);
      }else assert.equal(await flagRecovery(page).count(),0,'Another owner or language must not expose the original report text');
      assert.equal(await page.getByRole('button',{name:'Done',exact:true}).count(),0);
      assertFlagOnlyRpc(await snapshot(page));
    },true);

  await scenario('F2E2e actual editor: changed language cannot submit typed notes against replacement props', 'flags-chart', async page=>{
    const dialog=await openWordFlag(page);
    await dialog.locator('textarea').fill('Unsubmitted original Burmese report');
    await page.evaluate(()=>window.__kgF1.changeScope({languageCode:'ja'}));
    await page.waitForFunction(()=>document.querySelector('[role="dialog"]')===null||
      document.querySelector('[role="dialog"]').textContent.includes('Report context changed'));
    if(await dialog.count()){
      const submit=dialog.getByRole('button',{name:'Submit Flag',exact:true});
      assert.ok(await submit.count()===0||await submit.isDisabled());
      assert.equal(await dialog.evaluate(node=>node.contains(document.activeElement)),true,
        'Replacing an idle editor must keep focus within its context-changed dialog');
      await page.keyboard.press('Escape');
    }
    await dialog.waitFor({state:'hidden'});
    assert.equal((await snapshot(page)).flagRequests.length,0);assert.equal((await pendingFlags(page)).length,0);
    const current=await openWordFlag(page);
    assert.equal(await current.locator('textarea').inputValue(),'');
    await current.locator('textarea').fill('Intentional current Japanese report');
    await current.getByRole('button',{name:'Submit Flag',exact:true}).click();
    await current.getByRole('button',{name:'Done',exact:true}).waitFor();
    const [request]=(await snapshot(page)).flagRequests;
    assert.equal(request.args.p_flags[0].language_code,'ja');
    assert.equal(request.args.p_flags[0].notes,'Intentional current Japanese report');
  },true);

  await scenario('F2E2e actual flag replay: revoked targets remain pending even when the original report already exists', 'flags-chart', async page=>{
    let dialog=await openWordFlag(page);
    await dialog.locator('textarea').fill('Report pending current permission');
    await dialog.locator('input').fill('Original pronunciation suggestion');
    await page.evaluate(name=>window.__kgF1.fault(name,'lost-ack'),flagRpc);
    await dialog.getByRole('button',{name:'Submit Flag',exact:true}).click();
    await dialog.getByText('This batch was not confirmed. Retry the original reports.',{exact:true}).waitFor();
    const [draft]=await pendingFlags(page);
    await dialog.getByRole('button',{name:'Close and keep pending flags',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    dialog=await openWordFlag(page);
    await dialog.getByRole('heading',{name:'Original reports are waiting',exact:true}).waitFor();
    await dialog.getByText('Report pending current permission',{exact:true}).waitFor();
    await dialog.getByText('Suggestion: Original pronunciation suggestion',{exact:true}).waitFor();
    assert.equal(await dialog.getByRole('button',{name:'Submit Flag',exact:true}).count(),0);
    assert.equal((await snapshot(page)).flagRequests.length,1,'Reopening must not resend or create replacement report IDs');
    const retained=await flagDownload(page,dialog.getByRole('button',{name:'Download pending flags',exact:true}));
    assert.deepEqual(retained.draft,draft);
    await dialog.getByRole('button',{name:'Create another report',exact:true}).click();
    assert.equal(await dialog.locator('textarea').inputValue(),'');
    await dialog.locator('textarea').fill('A deliberate separate report while the original is pending');
    await dialog.getByRole('button',{name:'Submit Flag',exact:true}).click();
    await dialog.getByRole('button',{name:'Done',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    let db=await snapshot(page);
    assert.equal(db.flagRequests.length,2);assert.equal(db.tables.kg_chart_flags.length,2);
    assert.notEqual(db.flagRequests[1].args.p_flags[0].id,draft.flags[0].id);
    assert.equal(db.flagRequests[1].args.p_flags[0].notes,'A deliberate separate report while the original is pending');
    assert.deepEqual(await pendingFlags(page),[draft]);
    dialog=await openWordFlag(page);
    await dialog.getByRole('heading',{name:'Original reports are waiting',exact:true}).waitFor();
    await page.evaluate(id=>window.__kgF1.denyFlagTarget(id),draft.flags[0].vocabulary_id);
    await dialog.getByRole('button',{name:'Retry exact flags',exact:true}).click();
    await dialog.getByText('These reports are not currently permitted. Their original IDs and scope are retained.',{exact:true}).waitFor();
    db=await snapshot(page);
    assert.equal(db.flagRequests.length,3);assert.deepEqual(db.flagRequests[2].args,db.flagRequests[0].args);
    assert.equal(db.tables.kg_chart_flags.length,2);assert.deepEqual(await pendingFlags(page),[draft]);
    assert.equal(await dialog.getByRole('button',{name:'Done',exact:true}).count(),0);assertFlagOnlyRpc(db);
  },true);

  await scenario('F2E2e actual offline flag: device facade cannot acknowledge and explicit retry preserves the exported original', 'flags-chart', async page=>{
    const dialog=await openWordFlag(page);
    await dialog.locator('textarea').fill('Offline original report');
    await page.evaluate(()=>{window.KGOffline={client:window.__fakeClient};});
    await dialog.getByRole('button',{name:'Submit Flag',exact:true}).click();
    await dialog.getByText('Restricted reports require the online server. The original selection is retained.',{exact:true}).waitFor();
    const [draft]=await pendingFlags(page);
    assert.equal((await snapshot(page)).flagRequests.length,0);
    const exported=await flagDownload(page,dialog.getByRole('button',{name:'Download pending flags',exact:true}));
    assert.equal(exported.contract,'kg-flag-recovery-v1');assert.deepEqual(exported.draft,draft);
    await page.evaluate(()=>{delete window.KGOffline;});
    await dialog.getByRole('button',{name:'Retry exact flags',exact:true}).click();
    await dialog.getByRole('button',{name:'Done',exact:true}).waitFor();
    const db=await snapshot(page);
    assert.equal(db.flagRequests.length,1);assert.deepEqual(db.flagRequests[0].args.p_flags,draft.flags);
    assert.equal((await pendingFlags(page)).length,0);assertFlagOnlyRpc(db);
    await dialog.getByRole('button',{name:'Done',exact:true}).click();
    await page.evaluate(()=>window.__kgF1.changeScope({policyState:'unknown'}));
    const unavailable=await openWordFlag(page);
    await unavailable.getByText('Report permissions have not been verified. Close and reopen after reconnecting.',{exact:true}).waitFor();
    assert.equal(await unavailable.getByRole('button',{name:'Submit Flag',exact:true}).isDisabled(),true);
    assert.equal((await snapshot(page)).flagRequests.length,1);assert.equal((await pendingFlags(page)).length,0);
  },true);

  for(const checkpoint of [false,true])await scenario(`F2E2e actual flag storage: ${checkpoint?'failed receipt checkpoint stops later batches':'failed original persistence sends nothing'} and exact exported work remains recoverable`, 'flags-chart', async page=>{
    const dialog=checkpoint?await openBatchFlags(page):await openWordFlag(page);
    if(!checkpoint)await dialog.locator('textarea').fill('Memory-only original report');
    await page.evaluate(checkpoint=>{
      const original=Storage.prototype.setItem,prefix=checkpoint?window.KGFlagSave.receiptPrefix:window.KGFlagSave.storagePrefix;
      window.__restoreFlagStorage=()=>{Storage.prototype.setItem=original;};
      Storage.prototype.setItem=function(key,value){
        if(String(key).startsWith(prefix))throw new DOMException('Synthetic flag quota failure','QuotaExceededError');
        return original.call(this,key,value);
      };
    },checkpoint);
    await dialog.getByRole('button',{name:checkpoint?'Flag 12 Items':'Submit Flag',exact:true}).click();
    await dialog.getByText('Recovery storage is unavailable. Download the original flags before leaving this page.',{exact:true}).waitFor();
    assert.equal((await snapshot(page)).flagRequests.length,checkpoint?1:0);
    await dialog.getByText(`0 of ${checkpoint?12:1} flags confirmed.`,{exact:true}).waitFor();
    assert.equal(await dialog.getByRole('button',{name:'Done',exact:true}).count(),0);
    const exported=await flagDownload(page,dialog.getByRole('button',{name:'Download pending flags',exact:true}));
    const draft=exported.draft;
    assert.equal(draft.flags.length,checkpoint?12:1);
    assert.equal(draft.flags[0].notes,checkpoint?'Original batch notes — စမ်းသပ်':'Memory-only original report');
    if(checkpoint)assert.deepEqual(await pendingFlags(page),[draft]);else assert.equal((await pendingFlags(page)).length,0);
    await page.evaluate(()=>window.__restoreFlagStorage());
    await dialog.getByRole('button',{name:'Retry exact flags',exact:true}).click();
    await dialog.getByRole('button',{name:'Done',exact:true}).waitFor();
    const db=await snapshot(page);
    assert.equal(db.flagRequests.length,checkpoint?3:1);assert.equal(db.tables.kg_chart_flags.length,draft.flags.length);
    for(const request of db.flagRequests)for(const flag of request.args.p_flags)
      assert.deepEqual(flag,draft.flags.find(original=>original.id===flag.id));
    assert.equal((await pendingFlags(page)).length,0);assertFlagOnlyRpc(db);
  },true);

  await scenario('F2E2e actual legacy flags: compatibility remains legacy-only and a late reply cannot continue after access changes', 'flags-chart', async page=>{
    let dialog=await openWordFlag(page);
    await dialog.locator('textarea').fill('Legacy report compatibility');
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_flags','missing-column'));
    await dialog.getByRole('button',{name:'Submit Flag',exact:true}).click();
    await dialog.getByRole('button',{name:'Done',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    let db=await snapshot(page);
    assert.equal(db.flagRequests.length,0);assert.equal(db.requests.filter(request=>request.table==='kg_chart_flags').length,2);
    assert.equal(db.tables.kg_chart_flags.length,1);assert.equal(db.tables.kg_chart_flags[0].reporter_id,db.owner);
    assert.equal((await pendingFlags(page)).length,0);
    dialog=await openWordFlag(page,1);
    await dialog.locator('textarea').fill('Old legacy report must not follow a new account');
    await page.evaluate(()=>window.__kgF1.fault('kg_chart_flags','hold-missing-column'));
    await dialog.getByRole('button',{name:'Submit Flag',exact:true}).click();
    await page.waitForFunction(()=>window.__kgF1.snapshot().requests.filter(request=>request.table==='kg_chart_flags').length===3);
    await page.evaluate(()=>window.__kgF1.changeScope({ownerId:'11000000-0000-4000-8000-000000000099',revision:18,policyState:'restricted'}));
    await page.evaluate(()=>window.__kgF1.release());
    if(await dialog.count())await dialog.getByRole('button',{name:/Close|Cancel/}).click();
    await dialog.waitFor({state:'hidden'});
    db=await snapshot(page);
    assert.equal(db.requests.filter(request=>request.table==='kg_chart_flags').length,3,'An obsolete legacy reply must stop before the compatibility fallback');
    assert.equal(db.flagRequests.length,0);assert.equal(db.tables.kg_chart_flags.length,1);
    assert.equal(await page.getByRole('button',{name:'Done',exact:true}).count(),0);
  },true,{policyState:'legacy'});

  assert.ok(passed>0,'The scenario filter must select at least one real scenario');
  console.log(`U4B2B3D_RENDERED_QUIZ_UI_PASS: ${passed} scenarios; isolated fictional clients; physical devices not tested`);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
