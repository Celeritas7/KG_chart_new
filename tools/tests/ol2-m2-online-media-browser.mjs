// Actual App/AuthProvider/AuthGate, isolated fictional Auth and RPC.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {transform} from 'esbuild';
import {chromium} from 'playwright';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import {historicalReaderSource} from './ol2-historical-reader-presentation.mjs';
import {installOriginalCardsFixture,runOriginalCardsUiTests} from './kg-original-cards-browser.mjs';

const actualReleasedSource=await readFile('index.html','utf8');
const releasedSource=historicalReaderSource(actualReleasedSource);
const releaseGate='const KG_OL2_ONLINE_CHART_ENABLED = true;';
const releaseMediaGate='const KG_OL2_ONLINE_MEDIA_ENABLED = true;';
const releasePathGate='const KG_OL2_ONLINE_PATH_ENABLED = true;';
const releaseAudioPrefGate='const KG_OL2_ONLINE_AUDIO_PREFS_ENABLED = true;';
const releaseFlagGate='const KG_OL2_ONLINE_FLAGS_ENABLED = true;';
const releaseQuizGate='const KG_OL2_ONLINE_QUIZ_ENABLED = true;';
for(const anchor of [releaseGate,releaseMediaGate,releasePathGate,releaseAudioPrefGate,releaseFlagGate,releaseQuizGate])assert.equal(releasedSource.split(anchor).length,2);
// Keep independent gate-off scenarios; the six enabled gates reconstruct the released App.
const source=releasedSource.replace(releaseGate,releaseGate.replace('true','false'))
  .replace(releaseMediaGate,releaseMediaGate.replace('true','false'))
  .replace(releasePathGate,releasePathGate.replace('true','false'))
  .replace(releaseAudioPrefGate,releaseAudioPrefGate.replace('true','false'))
  .replace(releaseFlagGate,releaseFlagGate.replace('true','false'))
  .replace(releaseQuizGate,releaseQuizGate.replace('true','false'));
const script=source.match(/<script type="text\/babel">([\s\S]*?)<\/script>/)?.[1];
const gate='const KG_OL2_ONLINE_CHART_ENABLED = false;';
const mediaGate='const KG_OL2_ONLINE_MEDIA_ENABLED = false;';
const pathGate='const KG_OL2_ONLINE_PATH_ENABLED = false;';
const pathTests=process.env.KG_OL2_PATH_TEST==='1';
const ratingTests=process.env.KG_OL2_RATING_TEST==='1';
const ratingGate='const KG_OL2_ONLINE_RATING_ENABLED = false;';
const audioPrefTests=process.env.KG_OL2_AUDIO_PREF_TEST==='1';
const audioPrefGate='const KG_OL2_ONLINE_AUDIO_PREFS_ENABLED = false;';
const flagTests=process.env.KG_OL2_FLAG_TEST==='1';
const flagGate='const KG_OL2_ONLINE_FLAGS_ENABLED = false;';
const studyControlTests=process.env.KG_RESTRICTED_STUDY_CONTROLS_TEST==='1';
const learnerLayoutTests=process.env.KG_RESTRICTED_LEARNER_LAYOUT_TEST==='1';
const sharedUiTests=process.env.KG_RESTRICTED_SHARED_UI_TEST==='1';
const originalCardsTests=process.env.KG_ORIGINAL_CARDS_TEST==='1';
const restrictedWordQuizTests=process.env.KG_RESTRICTED_WORD_QUIZ_TEST==='1';
const quizTests=process.env.KG_OL2_QUIZ_TEST==='1';
const quizGate='const KG_OL2_ONLINE_QUIZ_ENABLED = false;';
const pictureQuizTests=process.env.KG_OL2_PICTURE_QUIZ_TEST==='1';
const pictureQuizGate='const KG_OL2_ONLINE_PICTURE_QUIZ_ENABLED = false;';
const client='const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);';
for(const anchor of [gate,mediaGate,pathGate,audioPrefGate,flagGate,quizGate,client])assert.equal(script.split(anchor).length,2);
const config=source.match(/<script>\s*(tailwind\.config\s*=[\s\S]*?)<\/script>/)?.[1];
const tailwind={};runInNewContext(config,{tailwind});
const styles=(await postcss([tailwindcss({...tailwind.config,content:[{raw:source,extension:'html'},{raw:actualReleasedSource,extension:'html'}]})])
  .process('@tailwind base; @tailwind components; @tailwind utilities;',{from:undefined})).css+
  [...source.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/g)].map(x=>x[1]).join('\n');
const older=await readFile('tools/tests/u4b2b3d-quiz-ui-browser.mjs','utf8');
const start=older.indexOf('function installFakeClient(){')>=0?older.indexOf('function installFakeClient(){'):older.indexOf('function installFakeClient() {');
const end=older.indexOf('\n\nconst harness =',start);
assert.ok(start>=0&&end>start,'Existing isolated legacy fixture boundary');

function extend(){
  const a='11000000-0000-4000-8000-000000000001',b='11000000-0000-4000-8000-000000000002';
  const base=window.__fakeClient,auth=window.__kgAuth;
  const clone=x=>JSON.parse(JSON.stringify(x));
  const accounts={
    [a]:{mode:'restricted',revision:17,languages:['ja'],topics:[['ja','food'],['ja','animals']],features:['chart','quiz.words']},
    [b]:{mode:'restricted',revision:23,languages:['my'],topics:[['my','food']],features:['chart']}
  };
  if(window.__ol2Initial?.legacy)accounts[a].mode='legacy';
  if(window.__ol2Initial?.both){accounts[a].languages=['ja','my'];accounts[a].topics.push(['my','food']);}
  if(window.__ol2Initial?.colours)accounts[a].topics=[['ja','colours'],['ja','food']];
  if(window.__ol2Initial?.noChart)accounts[a].features=['quiz.words'];
  if(window.__ol2Initial?.noQuiz)accounts[a].features=['chart'];
  if(window.__ol2Initial?.cardsGrant)accounts[a].features.push('cards');
  if(window.__ol2Initial?.empty){accounts[a].languages=[];accounts[a].topics=[];}
  if(window.__ol2Initial?.offlineAdapter)window.KGOffline={};
  if(window.__ol2Initial?.ratingGrant)for(const p of Object.values(accounts))p.features.push('progress');
  if(window.__ol2Initial?.reportHint==='generated'){
    accounts[a].languages=['mr'];accounts[a].topics=[['mr','food'],['mr','animals']];
    window.__ol2HintText='shabda';
  }
  if(window.__ol2Initial?.learnerLayout){
    accounts[a].languages=['mr'];
    accounts[a].topics=['colours','animals','food','vegetables','fruits','family'].map(t=>['mr',t]);
  }
  let online=true,hidden=false,fault=null,serial=0,promptCalls=0;
  const holds=[],waiting=new Map(),calls=[],raw=[],userCalls=[];
  Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>online});
  Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
  function boundary(kind,data){
    const id=++serial,idx=holds.indexOf(kind);
    if(idx<0)return Promise.resolve(data);
    holds.splice(idx,1);
    return new Promise(resolve=>waiting.set(id,{kind,release:()=>{waiting.delete(id);resolve(data);}}));
  }
  const owner=()=>window.__kgF1.snapshot().owner;
  const response=data=>({data,error:null});
  const denied=()=>({data:null,error:{code:'42501',message:'fictional denial'}});
  const languageName=lang=>({ja:'Japanese',my:'Burmese',mr:'Marathi'})[lang];
  const largeQuizWords=(lang,topic)=>Array.from({length:14},(_,index)=>{
    const number=index+1,offset=topic==='food'?0:100;
    return {id:'22000000-0000-4000-8000-'+String(offset+number).padStart(12,'0'),topic_id:topic,language_code:lang,
      english_text:'Fixture meaning '+number+' '+lang+' '+topic,
      native_text:'Fixture word '+number+' '+lang+' '+topic,devanagari:null,pinyin:null};
  });
  const cardWords=(lang,topic)=>Array.from({length:window.__ol2Initial?.singleCard?1:topic==='food'?4:3},(_,index)=>({
    id:'22000000-0000-4000-8000-'+String((topic==='food'?0:100)+index+1).padStart(12,'0'),
    topic_id:topic,language_code:lang,english_text:'Meaning '+lang+' '+topic+' '+(index+1),
    native_text:'Cards '+lang+' '+topic+' '+(index+1),devanagari:null,pinyin:null
  }));
  const layoutTitles={colours:['रंग','rang'],animals:['प्राणी','prani'],food:['खाद्यपदार्थ','khadyapadarth'],
    vegetables:['भाज्या','bhajya'],fruits:['फळे','phale'],family:['कुटुंब','kutumb']};
  const summarize=(lang,id)=>({language_code:lang,topic_id:id,
    title_native:window.__ol2Initial?.learnerLayout?layoutTitles[id][0]:languageName(lang)+' '+id,
    title_devanagari:window.__ol2Initial?.learnerLayout?layoutTitles[id][1]:null,pinyin:null});
  const envelope=(id,p)=>({contract:1,mode:'restricted',server_enforced:true,owner_id:id,permission_revision:p.revision});
  window.__fakeClient={
    ...base,
    auth:{...base.auth,getUser:()=>{
      const id=owner();userCalls.push(id);
      return boundary('user',{data:{user:id?{id}:null},error:null});
    }},
    from(table){raw.push(table);return base.from(table);},
    async rpc(name,args={}){
      if(name==='kg_chart_is_allowed')return base.rpc(name,args);
      const id=owner(),p=accounts[id];
      calls.push({name,args:clone(args),owner:id});
      if(!['kg_chart_u3_my_access_snapshot','kg_chart_ol2_my_chart_catalog','kg_chart_ol2_my_chart_topic'].includes(name))
        return base.rpc(name,args);
      const kind=name.includes('snapshot')?'snapshot':name.endsWith('catalog')?'catalog':'topic';
      const f=fault?.kind===kind?fault.type:null;if(f)fault=null;
      let data;
      if(!p||p.mode==='disabled'||f==='deny')return boundary(kind,denied());
      if(f==='throw')throw Error('fictional transport failure');
      if(kind==='snapshot'){
        data=p.mode==='legacy'?{contract:1,mode:'legacy',revision:0,server_enforced:false,languages:null,topics:null,features:null}:
          {contract:1,mode:'restricted',revision:p.revision,server_enforced:true,languages:clone(p.languages),
            topics:p.topics.map(([language_code,topic_id])=>({language_code,topic_id})),features:clone(p.features)};
        if(f==='unenforced')data.server_enforced=false;
        if(f==='bad-legacy'){data.mode='legacy';data.server_enforced=true;}
      }else if(kind==='catalog'){
        if(p.mode!=='restricted'||!p.features.includes('chart'))return boundary(kind,denied());
        data={...envelope(id,p),languages:p.languages.map(code=>({code,name_english:languageName(code),
          name_native:null,flag_emoji:null})),topics:p.topics.map(([l,t])=>summarize(l,t))};
        if(f==='extra-language')data.languages.push({code:'th',name_english:'Denied language',name_native:null,flag_emoji:null});
        if(f==='extra-topic')data.topics.push(summarize(p.languages[0],'private'));
      }else{
        const lang=args.p_language,topic=args.p_topic;
        if(p.mode!=='restricted'||args.p_expected_revision!==p.revision||
           !p.topics.some(x=>x[0]===lang&&x[1]===topic))return boundary(kind,denied());
        data={...envelope(id,p),language_code:lang,topic:{...summarize(lang,topic),
          question_english:null,question_native:null,question_devanagari:null,question_pinyin:null},
          words:[{id:'22000000-0000-4000-8000-000000000001',topic_id:topic,language_code:lang,
            english_text:topic==='colours'?'Red':'Meaning '+lang+' '+topic,native_text:'Word '+lang+' '+topic,devanagari:'शब्द',pinyin:null}]};
        if(window.__ol2Initial?.reportHint==='generated')Object.assign(data.words[0],{native_text:'शब्द',devanagari:null});
        if(window.__ol2Initial?.reportHint==='duplicate-hidden')data.words[0].devanagari=data.words[0].native_text;
        if(window.__ol2Initial?.quizWords){
          data.words.push({id:'22000000-0000-4000-8000-000000000002',topic_id:topic,language_code:lang,
            english_text:'Second '+lang+' '+topic,native_text:lang==='mr'?'दुसरा शब्द':'Second word '+lang+' '+topic,devanagari:null,pinyin:null});
          if(window.__ol2Initial?.ambiguousQuiz)data.words[1].native_text=data.words[0].native_text;
        }
        if(window.__ol2Initial?.largeQuiz)data.words=largeQuizWords(lang,topic);
        if(window.__ol2Initial?.learnerLayout){
          Object.assign(data.topic,{question_english:'What is this?',question_native:'हे काय आहे?',question_devanagari:'he kay ahe?'});
          data.words=Array.from({length:10},(_,i)=>({...data.words[0],
            id:'22000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
            english_text:'Practice word '+(i+1),native_text:'सराव शब्द '+(i+1),devanagari:'sarav shabda '+(i+1)}));
        }
        if(window.__ol2Initial?.originalCards)data.words=cardWords(lang,topic);
        if(f==='wrong-language')data.words[0].language_code=lang==='ja'?'my':'ja';
        if(f==='raw-media')data.words[0].audio_url='https://example.invalid/forbidden';
        if(f==='empty')data.words=[];
      }
      if(f==='wrong-owner')data.owner_id=id===a?b:a;
      if(f==='wrong-revision')data.permission_revision=p.revision+1;
      return boundary(kind,response(data));
    }
  };
  // Fixture bytes: synthetic PNG and silent MP3, no real vocabulary or external network.
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  const mp3=['/+MYxAAAAANIAAAAAExBTUUzLjEwMF'+'V'.repeat(41)+'MQU1FMy4xMDB'+'V'.repeat(13),
    '/+MYxDsAAANIAAAAAF'+'V'.repeat(53)+'MQU1FMy4xMDB'+'V'.repeat(13),
    ...['HY','LE','MQ','MQ'].map(x=>'/+MYx'+x+'AAANIAAAAAF'+'V'.repeat(78))].join('');
  if(mp3.length!==576)throw Error('Synthetic MP3 fixture length');
  const secondPng='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgaPgPAAIDAYAkYfWXAAAAAElFTkSuQmCC';
  const bytes=(kind,wordId)=>kind==='image' && window.__ol2Initial?.badPicture ? Uint8Array.from([1,2,3,4]) :
    Uint8Array.from(atob(kind==='image'?(window.__ol2Initial?.pictureWords && wordId?.endsWith('2')?secondPng:png):window.__ol2Initial?.originalCards?mp3.repeat(30):mp3),x=>x.charCodeAt(0));
  const asset='33000000-0000-4000-8000-000000000001';
  let mediaFault=null;
  const fetches=[],proofCalls=[],created=[],revoked=[];
  const live=new Set();
  const actualCreate=URL.createObjectURL.bind(URL),actualRevoke=URL.revokeObjectURL.bind(URL);
  URL.createObjectURL=blob=>{const url=actualCreate(blob);created.push(url);live.add(url);return url;};
  URL.revokeObjectURL=url=>{revoked.push(url);live.delete(url);actualRevoke(url);};
  const adapted=window.__fakeClient;
  async function projection(id,b) {
    const p=accounts[id];
    if(!p||p.mode!=='restricted'||!p.features.includes('chart')||p.revision!==b.permission_revision||
       !p.topics.some(([l,t])=>l===b.language_code&&t===b.topic_id)||
       !(window.__ol2Initial?.originalCards?cardWords(b.language_code,b.topic_id).some(w=>w.id===b.word_id):
         b.word_id==='22000000-0000-4000-8000-000000000001' ||
         (window.__ol2Initial?.pictureWords && window.__ol2Initial?.quizWords && b.word_id==='22000000-0000-4000-8000-000000000002')))return null;
    const data=bytes(b.kind,b.word_id);
    const sha256_hex=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
    return {contract:1,owner_id:id,...b,asset_id:window.__ol2Initial?.pictureWords && b.word_id.endsWith('2')?'33000000-0000-4000-8000-000000000002':asset,mime_type:b.kind==='image'?'image/png':'audio/mpeg',byte_size:data.length,sha256_hex};
  }
  window.__fakeClient={...adapted,auth:{...adapted.auth,
    getSession:async()=>{
      const result=await adapted.auth.getSession();
      const session=result?.data?.session;
      return session?{...result,data:{...result.data,session:{...session,access_token:'fictional-'+session.user.id}}}:result;
    },
    getUser:token=>token&&token!=='fictional-'+owner()?Promise.resolve(denied()):adapted.auth.getUser()
  },async rpc(name,args){
    if(name!=='kg_chart_ol2_my_chart_media')return adapted.rpc(name,args);
    const id=owner();
    const b={permission_revision:args.p_expected_revision,language_code:args.p_language,topic_id:args.p_topic,
      word_id:args.p_word,kind:args.p_kind,voice:args.p_voice};
    proofCalls.push({id,args:clone(args)});
    const f=mediaFault?.boundary==='proof'?mediaFault.type:null;if(f)mediaFault=null;
    if(f==='deny')return boundary('proof',denied());
    const p=await projection(id,b);
    if(!p)return boundary('proof',denied());
    if(f==='missing')return boundary('proof',response(null));
    if(f==='wrong-owner')p.owner_id=id===a?'11000000-0000-4000-8000-000000000002':a;
    if(f==='wrong-word')p.word_id=p.word_id.endsWith('2')?'22000000-0000-4000-8000-000000000001':'22000000-0000-4000-8000-000000000002';
    if(f==='wrong-revision')p.permission_revision++;
    return boundary('proof',response(p));
  }};
  // Synthetic OL1B state and receipt model. The token, not the fixture's
  // current mutable account, determines the target of each POST.
  const ratingCalls=[],ratingRows=new Map(),ratingReceipts=new Map();
  let ratingFault=null;
  const rowKey=(id,b)=>[id,b.p_language,b.p_vocabulary].join(':');
  const word='22000000-0000-4000-8000-000000000001';
  ratingRows.set(rowKey(a,{p_language:'ja',p_vocabulary:word}),{version:0,rating:4,count:3});
  const ratingJson=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json; charset=utf-8'}});
  const ratingRow=(id,b)=>ratingRows.get(rowKey(id,b))||{version:0,rating:null,count:0};
  async function ratingFetch(url,init,operation){
    const id=String(init.headers.Authorization).replace(/^Bearer fictional-/,'');
    const p=accounts[id],b=JSON.parse(init.body),key=rowKey(id,b),r=ratingRow(id,b);
    ratingCalls.push({operation,id,args:clone(b),method:init.method,cache:init.cache,credentials:init.credentials,
      redirect:init.redirect,profile:init.headers['Content-Profile'],url});
    const f=ratingFault?.operation===operation?ratingFault.type:null;if(f)ratingFault=null;
    if(!p||p.mode!=='restricted'||!p.features.includes('progress')||!p.topics.some(([l])=>l===b.p_language)||
       b.p_kind!=='rating'||b.p_vocabulary!==word||f==='deny')return ratingJson({code:'42501'},403);
    if(p.revision!==b.p_expected_revision||f==='conflict')return ratingJson({code:'40001'},500);
    if(operation==='state'){
      const v={contract:1,permission_revision:p.revision,record_version:r.version,value:r.rating===null?null:
        {rating:r.rating,review_count:r.count,last_reviewed_at:'2026-12-01T00:00:00Z',next_review_at:null}};
      if(f==='revision')v.permission_revision++;
      if(f==='bad-version')v.record_version=-1;
      if(f==='bad-value')v.value={rating:8,review_count:0,last_reviewed_at:null,next_review_at:null};
      if(f==='network')throw Error('synthetic transport');
      if(f==='extra')v.owner_id=id;
      return boundary('rating-state',ratingJson(v));
    }
    const eventKey=id+':'+b.p_event_id,prior=ratingReceipts.get(eventKey);
    let ack;
    if(prior){
      if(JSON.stringify(prior.args)!==JSON.stringify(b))return ratingJson({code:'40001'},500);
      ack=clone(prior.ack);
    }else{
      if(r.version!==b.p_expected_version)return ratingJson({code:'40001'},500);
      ratingRows.set(key,{version:r.version+1,rating:b.p_value.rating,count:b.p_value.rating===null?0:r.count+1});
      ack={contract:1,event_id:b.p_event_id,permission_revision:p.revision,record_version:r.version+1,saved:true};
      ratingReceipts.set(eventKey,{args:clone(b),ack:clone(ack)});
    }
    if(f==='lost')throw Error('synthetic commit without ACK');
    if(f==='wrong-event')ack.event_id='66000000-0000-4000-8000-000000000001';
    if(f==='wrong-version')ack.record_version++;
    if(f==='wrong-revision')ack.permission_revision++;
    return boundary('rating-save',ratingJson(ack));
  }
  window.__ol2Ratings={
    calls:()=>clone(ratingCalls),receiptCount:()=>ratingReceipts.size,
    record:(id,language)=>clone(ratingRow(id,{p_language:language,p_vocabulary:word})),
    setRecord:(id,language,record)=>ratingRows.set(rowKey(id,{p_language:language,p_vocabulary:word}),clone(record)),
    fault:(operation,type)=>{ratingFault={operation,type};}
  };
  // Account-wide audio state, with an unrelated typing-best canary that
  // survives audio-only updates. Prior word-rating fixture stays separate.
  const audioPrefCalls=[],audioPrefRows=new Map(),audioPrefReceipts=new Map();
  let audioPrefFault=null;
  const audioPrefRow=id=>audioPrefRows.get(id)||{version:0,voice:'f',muted:false,typing_best:{ja:{food:7},my:{animals:4}}};
  if(window.__ol2Initial?.audioPrefSeed)audioPrefRows.set(a,{...audioPrefRow(a),...window.__ol2Initial.audioPrefSeed});
  if(window.__ol2Initial?.audioPrefSeedB)audioPrefRows.set(b,{...audioPrefRow(b),...window.__ol2Initial.audioPrefSeedB});
  async function audioPrefFetch(url,init,operation){
    const id=String(init.headers.Authorization).replace(/^Bearer fictional-/,'');
    const p=accounts[id],b=JSON.parse(init.body),r=audioPrefRow(id);
    audioPrefCalls.push({operation,id,args:clone(b),method:init.method,cache:init.cache,credentials:init.credentials,
      redirect:init.redirect,profile:init.headers['Content-Profile'],url});
    const f=audioPrefFault?.operation===operation?audioPrefFault.type:null;if(f)audioPrefFault=null;
    if(!p||p.mode!=='restricted'||b.p_kind!=='audio'||b.p_language!==null||b.p_vocabulary!==null||f==='deny')return ratingJson({code:'42501'},403);
    if(p.revision!==b.p_expected_revision||f==='conflict')return ratingJson({code:'40001'},500);
    if(operation==='state'){
      const v={contract:1,permission_revision:p.revision,record_version:r.version,value:{audio_voice:r.voice,audio_muted:r.muted}};
      if(f==='revision')v.permission_revision++;
      if(f==='bad-version')v.record_version=-1;
      if(f==='bad-voice')v.value.audio_voice='x';
      if(f==='bad-muted')v.value.audio_muted='false';
      if(f==='extra')v.value.typing_best=r.typing_best;
      if(f==='network')throw Error('synthetic audio preference transport');
      return boundary('audio-pref-state',ratingJson(v));
    }
    if(!b.p_value||Object.keys(b.p_value).sort().join(',')!=='audio_muted,audio_voice'||
       !['m','f'].includes(b.p_value.audio_voice)||typeof b.p_value.audio_muted!=='boolean')return ratingJson({code:'22023'},400);
    const k=id+':'+b.p_event_id,prior=audioPrefReceipts.get(k);
    let ack;
    if(prior){
      if(JSON.stringify(prior.args)!==JSON.stringify(b))return ratingJson({code:'40001'},500);
      ack=clone(prior.ack);
    }else{
      if(r.version!==b.p_expected_version)return ratingJson({code:'40001'},500);
      audioPrefRows.set(id,{...r,version:r.version+1,voice:b.p_value.audio_voice,muted:b.p_value.audio_muted});
      ack={contract:1,event_id:b.p_event_id,permission_revision:p.revision,record_version:r.version+1,saved:true};
      audioPrefReceipts.set(k,{args:clone(b),ack:clone(ack)});
    }
    if(f==='lost')throw Error('synthetic preference commit without ACK');
    if(f==='wrong-event')ack.event_id='66000000-0000-4000-8000-000000000001';
    if(f==='wrong-version')ack.record_version++;
    if(f==='wrong-revision')ack.permission_revision++;
    return boundary('audio-pref-save',ratingJson(ack));
  }
  window.__ol2AudioPrefs={
    calls:()=>clone(audioPrefCalls),receiptCount:()=>audioPrefReceipts.size,
    record:id=>clone(audioPrefRow(id)),setRecord:(id,record)=>audioPrefRows.set(id,{...audioPrefRow(id),...clone(record)}),
    fault:(operation,type)=>{audioPrefFault={operation,type};}
  };
  // S3 fictional flag store: accepted event and row IDs are independent,
  // exact replay never changes an administrator's later status.
  const flagCalls=[],flagRows=new Map(),flagReceipts=new Map();
  let flagFault=null;
  const fixtureOldFlag={id:'77000000-0000-4000-8000-000000000001',language_code:'ja',
    vocabulary_id:'22000000-0000-4000-8000-000000000001',reason:'wrong_word',notes:'old report',
    status:'resolved',resolved_at:'2026-11-30T00:00:00Z'};
  flagRows.set(fixtureOldFlag.id,fixtureOldFlag);
  async function flagFetch(url,init){
    const id=String(init.headers.Authorization).replace(/^Bearer fictional-/,'');
    const p=accounts[id],b=JSON.parse(init.body),f=flagFault;flagFault=null;
    flagCalls.push({id,args:clone(b),method:init.method,cache:init.cache,credentials:init.credentials,
      redirect:init.redirect,profile:init.headers['Content-Profile'],url});
    if(!p||p.mode!=='restricted'||f==='deny')return ratingJson({code:'42501'},403);
    if(p.revision!==b.p_expected_revision||f==='conflict')return ratingJson({code:'40001'},500);
    if(!Array.isArray(b.p_flags)||b.p_flags.length!==1)return ratingJson({code:'22023'},400);
    const row=b.p_flags[0];
    if(Object.keys(row).sort().join(',')!=='id,language_code,notes,reason,shown_devanagari,suggestion,vocabulary_id'||
       !(window.__ol2Initial?.originalCards?p.topics.filter(([l])=>l===row.language_code).some(([,t])=>cardWords(row.language_code,t).some(w=>w.id===row.vocabulary_id)):
         row.vocabulary_id==='22000000-0000-4000-8000-000000000001')||
       !p.topics.some(([l])=>l===row.language_code))return ratingJson({code:'42501'},403);
    const key=id+':'+b.p_event_id,prior=flagReceipts.get(key);
    let ack;
    if(prior){
      if(JSON.stringify(prior.args)!==JSON.stringify(b))return ratingJson({code:'40001'},500);
      ack=clone(prior.ack);
    }else{
      if(flagRows.has(row.id))return ratingJson({code:'40001'},500);
      flagRows.set(row.id,{...clone(row),status:'open',resolved_at:null});
      ack={contract:1,event_id:b.p_event_id,permission_revision:p.revision,flag_count:1,saved:true};
      flagReceipts.set(key,{args:clone(b),ack:clone(ack)});
    }
    if(f==='lost')throw Error('synthetic flag commit without ACK');
    if(f==='wrong-event')ack.event_id='66000000-0000-4000-8000-000000000001';
    if(f==='wrong-count')ack.flag_count=2;
    if(f==='wrong-revision')ack.permission_revision++;
    if(f==='not-saved')ack.saved=false;
    if(f==='extra')ack.owner_id=id;
    return boundary('flag-save',ratingJson(ack));
  }
  window.__ol2Flags={
    calls:()=>clone(flagCalls),rows:()=>clone([...flagRows.values()]),receiptCount:()=>flagReceipts.size,
    resolve:(id,status)=>{const row=flagRows.get(id);if(row){row.status=status;row.resolved_at='2026-12-01T00:00:00Z';}},
    fault:type=>{flagFault=type;}
  };
  // S4A fictional atomic attempt store, bound to the bearer.
  const quizCalls=[],quizReceipts=new Map(),quizAnswerIds=new Set();
  let quizFault=null;
  async function quizFetch(url,init){
    const id=String(init.headers.Authorization).replace(/^Bearer fictional-/,'');
    const p=accounts[id],args=JSON.parse(init.body),f=quizFault;quizFault=null;
    quizCalls.push({id,args:clone(args),method:init.method,cache:init.cache,credentials:init.credentials,
      redirect:init.redirect,profile:init.headers['Content-Profile'],url});
    const s=args.p_payload?.session,answers=args.p_payload?.answers;
    if(!p||p.mode!=='restricted'||!p.features.includes('quiz.words')||f==='deny'||
       !p.topics.some(([l,t])=>l===s?.language_code&&t===s?.topic_id))return ratingJson({code:'42501'},403);
    if(p.revision!==args.p_expected_revision||f==='conflict')return ratingJson({code:'40001'},500);
    const allowed=window.__ol2Initial?.largeQuiz?largeQuizWords(s?.language_code,s?.topic_id).map(w=>w.id):
      ['22000000-0000-4000-8000-000000000001','22000000-0000-4000-8000-000000000002'];
    if(!(s.quiz_type==='english_to_native'||(window.__ol2Initial?.pictureWords&&s.quiz_type==='image_to_native'))||!Array.isArray(answers)||answers.length!==s.total_questions||
       answers.filter(x=>x.is_correct).length!==s.correct_answers||
       answers.some(x=>!allowed.includes(x.vocabulary_id)||!allowed.includes(x.selected_vocabulary_id)||
          x.user_answer_vocabulary_id!==x.selected_vocabulary_id))return ratingJson({code:'22023'},400);
    const key=id+':'+s.id,prior=quizReceipts.get(key);
    let ack;
    if(prior){
      if(JSON.stringify(prior.args)!==JSON.stringify(args))return ratingJson({code:'40001'},500);
      ack=clone(prior.ack);
    }else{
      if(answers.some(x=>quizAnswerIds.has(x.id)))return ratingJson({code:'40001'},500);
      for(const row of answers)quizAnswerIds.add(row.id);
      ack={contract:1,session_id:s.id,permission_revision:p.revision,answer_count:answers.length,saved:true,progression_evidence:false};
      quizReceipts.set(key,{args:clone(args),ack:clone(ack)});
    }
    if(f==='lost')throw Error('synthetic committed quiz without ACK');
    if(f==='wrong-session')ack.session_id='99000000-0000-4000-8000-000000000001';
    if(f==='wrong-count')ack.answer_count++;
    if(f==='wrong-revision')ack.permission_revision++;
    if(f==='not-saved')ack.saved=false;
    if(f==='progression')ack.progression_evidence=true;
    if(f==='extra')ack.owner_id=id;
    return boundary('quiz-save',ratingJson(ack));
  }
  window.__ol2Quiz={calls:()=>clone(quizCalls),rows:()=>clone([...quizReceipts.values()]),fault:t=>{quizFault=t;},
    largeWords:(lang,topic)=>clone(largeQuizWords(lang,topic))};
  const originalFetch=window.fetch.bind(window);
  window.fetch=async(url,init)=>{
    if(window.__ol2Initial?.reportHint==='generated' && String(url)==='https://celeritas7.github.io/language-utils/marathi.js')
      return new Response('export function toRoman(){return window.__ol2HintText;} export function toDev(text){return text;}',{status:200});
    if(String(url).endsWith('/rest/v1/rpc/kg_chart_ol1b_save_quiz'))return quizFetch(url,init);
    if(String(url).endsWith('/rest/v1/rpc/kg_chart_ol1b_submit_flags'))return flagFetch(url,init);
    if(String(url).endsWith('/rest/v1/rpc/kg_chart_ol1b_progress_state')||String(url).endsWith('/rest/v1/rpc/kg_chart_ol1b_save_progress')){
      const operation=String(url).endsWith('progress_state')?'state':'save';
      return JSON.parse(init.body).p_kind==='audio'?audioPrefFetch(url,init,operation):ratingFetch(url,init,operation);
    }
    if(!String(url).endsWith('/functions/v1/kg-ol2-chart-media'))return originalFetch(url,init);
    const b=JSON.parse(init.body),id=owner();
    fetches.push({url,body:b,auth:init.headers.Authorization,method:init.method,cache:init.cache,credentials:init.credentials,
      redirect:init.redirect,referrerPolicy:init.referrerPolicy,hasSignal:init.signal instanceof AbortSignal});
    const f=mediaFault?.boundary==='binary'?mediaFault.type:null;if(f)mediaFault=null;
    const p=await projection(id,b);
    if(!p||f==='deny')return boundary('binary',new Response(null,{status:403}));
    if(f==='missing')return boundary('binary',new Response(null,{status:404}));
    if(f==='offline')throw Error('fictional network unavailable');
    const headers={'Content-Type':p.mime_type,'X-KG-Media-Owner':id,'X-KG-Media-Revision':String(p.permission_revision),'X-KG-Media-Asset':p.asset_id};
    if(f==='wrong-owner')headers['X-KG-Media-Owner']=id===a?'11000000-0000-4000-8000-000000000002':a;
    if(f==='wrong-revision')headers['X-KG-Media-Revision']='999';
    if(f==='wrong-asset')headers['X-KG-Media-Asset']=p.asset_id.endsWith('2')?'33000000-0000-4000-8000-000000000001':'33000000-0000-4000-8000-000000000002';
    if(f==='wrong-type')headers['Content-Type']='text/html';
    const data=bytes(b.kind,b.word_id);
    if(f==='wrong-bytes')data[data.length-1]^=1;
    // Hold the response even when AbortSignal is aborted: stale-generation
    // fencing must work independently of cooperative cancellation.
    return boundary('binary',new Response(data,{status:200,headers}));
  };
  window.__ol2Media={fault:(boundary,type)=>{mediaFault={boundary,type};},
    fetches:()=>clone(fetches),proofs:()=>clone(proofCalls),
    urls:()=>({created:created.slice(),revoked:revoked.slice(),live:[...live]})};
  const installEvent=new Event('beforeinstallprompt',{cancelable:true});
  installEvent.prompt=async()=>{promptCalls++;};installEvent.userChoice=Promise.resolve({outcome:'dismissed'});
  window.__ol2={a,b,calls:()=>clone(calls),raw:()=>raw.slice(),userCalls:()=>userCalls.slice(),
    fault:(kind,type)=>{fault={kind,type};},hold:kind=>holds.push(kind),
    waiting:()=>[...waiting].map(([id,x])=>({id,kind:x.kind})),release:id=>waiting.get(id)?.release(),
    change:(id,patch)=>Object.assign(accounts[id],clone(patch)),
    actor:id=>auth.emit(id),silent:id=>auth.silent(id),
    online:value=>{online=value;window.dispatchEvent(new Event(value?'online':'offline'));},
    hidden:value=>{hidden=value;document.dispatchEvent(new Event('visibilitychange'));},
    install:()=>window.dispatchEvent(installEvent),promptCalls:()=>promptCalls};
  if(window.__ol2Initial?.originalCards)window.__installOriginalCardsFixture({accounts,owner,boundary,cardWords,a,b});
}
const normal=script.replace(client,'const supabase = window.__fakeClient;');
const compiledOff=(await transform(normal,{loader:'jsx',target:'es2022',format:'iife'})).code;
const chartOn=normal.replace(gate,gate.replace('false','true'));
const compiledOn=(await transform(chartOn,{loader:'jsx',target:'es2022',format:'iife'})).code;
const mediaOn=chartOn.replace(mediaGate,mediaGate.replace('false','true'));
const studyControlsOn=mediaOn.replace(pathGate,pathGate.replace('false','true'))
  .replace(audioPrefGate,audioPrefGate.replace('false','true')).replace(flagGate,flagGate.replace('false','true'))
  .replace(quizGate,quizGate.replace('false','true'));
assert.equal(studyControlsOn,releasedSource.match(/<script type="text\/babel">([\s\S]*?)<\/script>/)?.[1]
  .replace(client,'const supabase = window.__fakeClient;'),'Historical study and word-quiz fixture uses the prior render with the current controller and fictional transport');
const compiledMedia=(await transform(mediaOn,{loader:'jsx',target:'es2022',format:'iife'})).code;
const compilePath=async s=>(await transform(s.replace(pathGate,pathGate.replace('false','true')),{loader:'jsx',target:'es2022',format:'iife'})).code;
const assets=new Map([
  ['/react.js',await readFile('node_modules/react/umd/react.development.js')],
  ['/react-dom.js',await readFile('node_modules/react-dom/umd/react-dom.development.js')],
  ['/fixture.js',older.slice(start,end)+'\ninstallFakeClient();\nwindow.__installOriginalCardsFixture=('+installOriginalCardsFixture.toString()+');\n('+extend.toString()+')();'],
  ['/app-off.js',compiledOff],['/app-on.js',compiledOn],['/app-media.js',compiledMedia],['/app.css',styles],
  ['/js/install.js',await readFile('js/install.js')]
]);
if(quizTests||pictureQuizTests){
  assert.equal(script.split(quizGate).length,2);
  const compileQuiz=async s=>(await transform(s.replace(quizGate,quizGate.replace('false','true')),{loader:'jsx',target:'es2022',format:'iife'})).code;
  assets.set('/app-quiz.js',await compileQuiz(chartOn));
  assets.set('/app-quiz-chart-off.js',await compileQuiz(normal));
  assets.set('/app-quiz-all.js',await compileQuiz(mediaOn.replace(pathGate,pathGate.replace('false','true'))
    .replace(ratingGate,ratingGate.replace('false','true')).replace(audioPrefGate,audioPrefGate.replace('false','true'))
    .replace(flagGate,flagGate.replace('false','true'))));
}
if(pictureQuizTests){
  assert.equal(script.split(pictureQuizGate).length,2);
  const compilePicture=async s=>(await transform(s.replace(pictureQuizGate,pictureQuizGate.replace('false','true')),{loader:'jsx',target:'es2022',format:'iife'})).code;
  const quizOn=s=>s.replace(quizGate,quizGate.replace('false','true'));
  assets.set('/app-picture-quiz.js',await compilePicture(quizOn(mediaOn)));
  assets.set('/app-picture-media-off.js',await compilePicture(quizOn(chartOn)));
  assets.set('/app-picture-quiz-off.js',await compilePicture(mediaOn));
  assets.set('/app-picture-chart-off.js',await compilePicture(quizOn(normal.replace(mediaGate,mediaGate.replace('false','true')))));
}
if(flagTests){
  assert.equal(script.split(flagGate).length,2);
  const compileFlag=async s=>(await transform(s.replace(flagGate,flagGate.replace('false','true')),{loader:'jsx',target:'es2022',format:'iife'})).code;
  assets.set('/app-flags.js',await compileFlag(chartOn));
  assets.set('/app-flags-chart-off.js',await compileFlag(normal));
  assets.set('/app-flags-all.js',await compileFlag(mediaOn.replace(pathGate,pathGate.replace('false','true'))
    .replace(ratingGate,ratingGate.replace('false','true')).replace(audioPrefGate,audioPrefGate.replace('false','true'))));
}
if(audioPrefTests){
  assert.equal(script.split(audioPrefGate).length,2);
  const compileAudioPrefs=async s=>(await transform(s.replace(audioPrefGate,audioPrefGate.replace('false','true')),{loader:'jsx',target:'es2022',format:'iife'})).code;
  assets.set('/app-audio-pref.js',await compileAudioPrefs(mediaOn));
  assets.set('/app-audio-pref-media-off.js',await compileAudioPrefs(chartOn));
  assets.set('/app-audio-pref-chart-off.js',await compileAudioPrefs(normal));
  assets.set('/app-audio-pref-all.js',await compileAudioPrefs(mediaOn.replace(pathGate,pathGate.replace('false','true')).replace(ratingGate,ratingGate.replace('false','true'))));
}
if(ratingTests){
  assert.equal(script.split(ratingGate).length,2);
  const compileRating=async s=>(await transform(s.replace(ratingGate,ratingGate.replace('false','true')),{loader:'jsx',target:'es2022',format:'iife'})).code;
  assets.set('/app-rating.js',await compileRating(chartOn));
  assets.set('/app-rating-all.js',await compileRating(mediaOn.replace(pathGate,pathGate.replace('false','true'))));
  assets.set('/app-rating-chart-off.js',await compileRating(normal));
}
if(pathTests){
  assert.equal(script.split(pathGate).length,2);
  assets.set('/app-path.js',await compilePath(chartOn));
  assets.set('/app-path-media.js',await compilePath(mediaOn));
  assets.set('/app-path-chart-off.js',await compilePath(normal));
}
if(studyControlTests||restrictedWordQuizTests||learnerLayoutTests)assets.set('/app-study-controls.js',(await transform(studyControlsOn,{loader:'jsx',target:'es2022',format:'iife'})).code);
if(sharedUiTests||originalCardsTests){
  const actualScript=actualReleasedSource.match(/<script type="text\/babel">([\s\S]*?)<\/script>/)?.[1];
  assert.equal(actualScript.split(client).length,2);
  assert.ok(!actualScript.includes('Your language lessons'),'Actual production source no longer contains the separate learner header');
  assert.ok(actualScript.includes('<Header currentLanguage={selected?.language')&&actualScript.includes('<VocabCard item={item} topicId={selected.topic}'));
  const sharedScript=actualScript.replace(client,'const supabase = window.__fakeClient;');
  const cardsGate='const KG_OL2_ONLINE_CARDS_ENABLED = true;';
  assert.equal(sharedScript.split(cardsGate).length,2);
  // Actual enabled release for both Cards and ordinary shared UI. Explicit gate-off fixture remains separate.
  assets.set('/app-shared-ui.js',(await transform(sharedScript,{loader:'jsx',target:'es2022',format:'iife'})).code);
  assets.set('/app-cards-ui.js',assets.get('/app-shared-ui.js'));
  assets.set('/app-cards-off.js',(await transform(sharedScript.replace(cardsGate,cardsGate.replace('true','false')),{loader:'jsx',target:'es2022',format:'iife'})).code);
  assets.set('/js/kg-ol2-card-practice.mjs',await readFile('js/kg-ol2-card-practice.mjs'));
}
for(const name of ['kg-shared.js','kg-learner-access.js','kg-sentence-access.js','kg-quiz-save.js','kg-pronunciation.js'])
  assets.set('/'+name,await readFile('js/'+name));
assets.set('/icons/kg-brand.svg',await readFile('icons/kg-brand.svg'));
const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const html='<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div>'+
    ['/react.js','/react-dom.js','/fixture.js','/kg-shared.js','/kg-learner-access.js','/kg-sentence-access.js','/kg-quiz-save.js','/kg-pronunciation.js',url.searchParams.has('cardsOffUi')?'/app-cards-off.js':url.searchParams.has('cardsUi')?'/app-cards-ui.js':url.searchParams.has('sharedUi')?'/app-shared-ui.js':url.searchParams.has('studyControls')?'/app-study-controls.js':url.searchParams.has('pictureQuiz')?(url.searchParams.has('enabled')?(url.searchParams.has('quiz')?(url.searchParams.has('media')?'/app-picture-quiz.js':'/app-picture-media-off.js'):'/app-picture-quiz-off.js'):'/app-picture-chart-off.js'):url.searchParams.has('quiz')?(url.searchParams.has('enabled')?(url.searchParams.has('media')?'/app-quiz-all.js':'/app-quiz.js'):'/app-quiz-chart-off.js'):url.searchParams.has('flags')?(url.searchParams.has('enabled')?(url.searchParams.has('media')?'/app-flags-all.js':'/app-flags.js'):'/app-flags-chart-off.js'):url.searchParams.has('audioPrefs')?(url.searchParams.has('enabled')?(url.searchParams.has('media')?(url.searchParams.has('rating')?'/app-audio-pref-all.js':'/app-audio-pref.js'):'/app-audio-pref-media-off.js'):'/app-audio-pref-chart-off.js'):url.searchParams.has('rating')?(url.searchParams.has('enabled')?(url.searchParams.has('media')?'/app-rating-all.js':'/app-rating.js'):'/app-rating-chart-off.js'):url.searchParams.has('path')?(url.searchParams.has('enabled')?(url.searchParams.has('media')?'/app-path-media.js':'/app-path.js'):'/app-path-chart-off.js'):url.searchParams.has('media')?'/app-media.js':url.searchParams.has('enabled')?'/app-on.js':'/app-off.js','/js/install.js']
      .map(path=>'<script src="'+path+'"></script>').join('')+'</body></html>';
  const body=url.pathname==='/'?html:assets.get(url.pathname);
  if(body===undefined){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'content-type':url.pathname==='/'?'text/html; charset=utf-8':url.pathname.endsWith('.css')?'text/css; charset=utf-8':url.pathname.endsWith('.svg')?'image/svg+xml':'text/javascript; charset=utf-8','cache-control':'no-store'});res.end(body);
});
if(process.env.CI)assert.deepEqual((await readdir('/sys/class/net')).sort(),['lo']);
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,args:['--no-sandbox'],
  ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH}:{})});
let passed=0;
const route=p=>p.locator('[data-ol2-online-chart]');
const lesson=p=>p.locator('[data-ol2-chart-lesson]');
const lang=p=>p.locator('#ol2-chart-language'),topic=p=>p.locator('#ol2-chart-topic');
const refresh=p=>route(p).getByRole('button',{name:'Refresh access',exact:true});
const calls=p=>p.evaluate(()=>window.__ol2.calls());
const waitReady=p=>p.locator('[data-ol2-state="ready"]').waitFor();
const waitBlocked=p=>p.locator('[data-ol2-state="blocked"]').waitFor();
const waitChecking=p=>p.locator('[data-ol2-state="checking"]').waitFor();
async function hold(p,kind){await p.evaluate(k=>window.__ol2.hold(k),kind);}
async function held(p,kind){const v=await p.waitForFunction(k=>window.__ol2.waiting().find(x=>x.kind===k),kind);return v.jsonValue();}
async function release(p,row){await p.evaluate(id=>window.__ol2.release(id),row.id);await p.evaluate(()=>new Promise(resolve=>setTimeout(resolve,0)));}
async function open(p,id='food'){await topic(p).selectOption(id);await lesson(p).waitFor();}
async function scenario(name,run,{enabled=true,media=true,path=false,rating=false,audioPrefs=false,flags=false,quiz=false,pictureQuiz=false,studyControls=false,sharedUi=false,cardsUi=false,cardsOffUi=false,initial={},legacy=false,viewport={width:390,height:844}}={}){
  const context=await browser.newContext({serviceWorkers:'block',viewport});
  await context.addInitScript(value=>{
    window.__ol2Initial=value;
    if(value.originalCards)localStorage.setItem('kg_chart_cards',JSON.stringify({topic:'owner-private-canary'}));
    if(value.observeAutoplay){
      const NativeAudio=window.Audio;
      window.__ol2AutoPlayed=[];window.__ol2AutoNodes=[];
      window.Audio=function(...args){
        const el=new NativeAudio(...args);
        window.__ol2AutoNodes.push(el);
        el.addEventListener('play',()=>window.__ol2AutoPlayed.push({rate:el.playbackRate,src:el.src}));
        return el;
      };
      window.Audio.prototype=NativeAudio.prototype;
    }
    window.__kgF1Initial={r4bLanguages:true,local:{kg_chart_language:'my',kg_chart_view:'quiz'}};
    // Preserve original unrelated device records, including a saved language
    // and a pending-owner canary; the restricted reader never writes them.
    localStorage.setItem('ol2-device-canary','unchanged');
  },initial);
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort('blockedbyclient'));
  const p=await context.newPage(),errors=[];p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.message));
  try{
    await p.goto(origin+'/?kind=auth'+(enabled?'&enabled=1':'')+(enabled&&media?'&media=1':'')+(path?'&path=1':'')+(rating?'&rating=1':'')+(audioPrefs?'&audioPrefs=1':'')+(flags?'&flags=1':'')+(quiz?'&quiz=1':'')+(pictureQuiz?'&pictureQuiz=1':'')+(studyControls?'&studyControls=1':'')+(sharedUi?'&sharedUi=1':'')+(cardsUi?'&cardsUi=1':'')+(cardsOffUi?'&cardsOffUi=1':''));
    await run(p);
    assert.deepEqual(errors,[],'No uncaught actual App errors');
    if(!legacy){
      assert.deepEqual(await p.evaluate(()=>window.__ol2.raw()),[],'Restricted reader must not mount legacy table loaders');
      assert.ok((await calls(p)).every(x=>['kg_chart_u3_my_access_snapshot','kg_chart_ol2_my_chart_catalog','kg_chart_ol2_my_chart_topic'].includes(x.name)),
        'No legacy/private/media/save RPC in managed route');
      assert.equal(await p.evaluate(()=>localStorage.getItem('ol2-device-canary')),'unchanged');
      const db=await p.evaluate(()=>window.__kgF1.snapshot());
      assert.deepEqual(db.requests,[]);assert.deepEqual(db.tables.kg_chart_quiz_sessions,[]);
      assert.deepEqual(db.ratingRequests,[]);assert.deepEqual(db.flagRequests,[]);
      assert.deepEqual(await p.evaluate(()=>window.__kgF1.mediaCalls()),[]);
    }
    ++passed;console.log('PASS '+name);
  }catch(e){console.error('FAIL '+name+': '+e.message);console.error((await p.locator('body').innerText()).slice(0,3000));console.error('Page errors: '+JSON.stringify(errors));console.error('Media diagnostics: '+JSON.stringify(await p.evaluate(()=>({media:window.__ol2Media?.urls(),fetches:window.__ol2Media?.fetches(),mp3:document.createElement('audio').canPlayType('audio/mpeg')}))));if(initial.originalCards)console.error('Cards diagnostics: '+JSON.stringify(await p.evaluate(()=>({calls:window.__ol2Cards?.calls().slice(-12),receipts:window.__ol2Cards?.receiptCount(),phase:document.querySelector('[data-ol2-original-cards]')?.getAttribute('data-cards-phase')}))));throw e;}
  finally{await context.close();}
}
const picture=p=>route(p).getByRole('button',{name:'Show picture',exact:true});
const male=p=>route(p).getByRole('button',{name:'Male audio',exact:true});
const female=p=>route(p).getByRole('button',{name:'Female audio',exact:true});
const img=p=>lesson(p).locator('[data-ol2-word-media] img');
const audio=p=>route(p).locator('audio');
const urls=p=>p.evaluate(()=>window.__ol2Media.urls());
const fetches=p=>p.evaluate(()=>window.__ol2Media.fetches());
const proofs=p=>p.evaluate(()=>window.__ol2Media.proofs());
const fault=(p,boundary,type)=>p.evaluate(([b,t])=>window.__ol2Media.fault(b,t),[boundary,type]);
const unavailable=p=>route(p).locator('[data-ol2-media-state="unavailable"]');
async function show(p) {
  await picture(p).click();await img(p).waitFor();
  // Decode the authorized word picture; the shared header also contains a logo.
  await p.waitForFunction(()=>{const i=document.querySelector('[data-ol2-chart-lesson] [data-ol2-word-media] img');return i?.complete&&i.naturalWidth===1;});
}
async function loadAudio(p,button=male) {
  await button(p).click();await audio(p).waitFor();
  await p.waitForFunction(()=>{const a=document.querySelector('[data-ol2-online-chart] audio');return a?.readyState>=2;});
}
try {
  await scenario('media source OFF remains exact text-only reader',async p=>{
    await waitReady(p);await open(p);
    assert.equal(await picture(p).count(),0);
    assert.equal(await audio(p).count(),0);
    assert.deepEqual(await fetches(p),[]);
    assert.deepEqual(await proofs(p),[]);
  },{media:false});
  await scenario('chart source OFF remains legacy',async p=>{
    await p.waitForFunction(()=>window.__ol2.raw().includes('kg_chart_languages'));
    assert.equal(await route(p).count(),0);assert.deepEqual(await fetches(p),[]);
  },{enabled:false,legacy:true});
  await scenario('media gate excludes offline adapter',async p=>{
    await p.waitForFunction(()=>window.__ol2.raw().includes('kg_chart_languages'));
    assert.equal(await route(p).count(),0);assert.deepEqual(await fetches(p),[]);
  },{initial:{offlineAdapter:true},legacy:true});
  await scenario('authorized picture and both voice controls; real browser decode/play, stop and release',async p=>{
    await waitReady(p);await open(p);
    assert.deepEqual(await fetches(p),[]);
    await show(p);await loadAudio(p);
    const before=await urls(p);
    assert.equal(before.live.length,2);
    assert.match(await img(p).getAttribute('src'),/^blob:/);
    assert.match(await audio(p).getAttribute('src'),/^blob:/);
    // Use the actual native HTMLMediaElement. Playback can complete quickly for this short fixture.
    assert.equal(await audio(p).evaluate(async a=>{a.currentTime=0;await a.play();return !a.paused||a.ended;}),true);
    await loadAudio(p,female);
    const next=await urls(p);assert.equal(next.live.length,2);assert.ok(next.revoked.includes(before.live[1]));
    const fs=await fetches(p);
    assert.deepEqual(fs.map(x=>x.body),['image','audio','audio'].map((kind,i)=>({
      permission_revision:17,language_code:'ja',topic_id:'food',word_id:'22000000-0000-4000-8000-000000000001',
      kind,voice:[null,'m','f'][i]})));
    for(const f of fs){
      assert.equal(f.url,'https://ulgrfumbwjovbjzjiems.supabase.co/functions/v1/kg-ol2-chart-media');
      assert.equal(f.auth,'Bearer fictional-11000000-0000-4000-8000-000000000001');
      assert.equal(f.method,'POST');assert.equal(f.cache,'no-store');assert.equal(f.credentials,'omit');
      assert.equal(f.redirect,'error');assert.equal(f.referrerPolicy,'no-referrer');assert.equal(f.hasSignal,true);
    }
    assert.equal((await proofs(p)).length,6);
    await route(p).getByRole('button',{name:'Stop audio',exact:true}).click();
    await route(p).getByRole('button',{name:'Close picture',exact:true}).click();
    assert.equal(await audio(p).count(),0);assert.equal(await img(p).count(),0);
    assert.equal((await urls(p)).live.length,0);
  });
  for(const [boundary,type] of [['proof','missing'],['proof','wrong-owner'],['proof','wrong-word'],['proof','wrong-revision'],
      ['binary','missing'],['binary','wrong-owner'],['binary','wrong-revision'],['binary','wrong-asset'],
      ['binary','wrong-type'],['binary','wrong-bytes'],['binary','offline']]){
    await scenario('fails closed '+boundary+' '+type,async p=>{
      await waitReady(p);await open(p);await fault(p,boundary,type);await picture(p).click();
      await unavailable(p).waitFor();assert.equal(await img(p).count(),0);assert.equal((await urls(p)).created.length,0);
      assert.equal((await fetches(p)).length,boundary==='proof'?0:1);
      assert.match(await lesson(p).innerText(),/Word ja food/);
    });
  }
  await scenario('denial refreshes access and removes already displayed picture on revoke',async p=>{
    await waitReady(p);await open(p);await show(p);
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{mode:'disabled'}));
    await male(p).click();await waitBlocked(p);
    assert.equal(await lesson(p).count(),0);assert.equal((await urls(p)).live.length,0);
  });
  await scenario('revocation after binary response, before publication: final proof recheck refuses bytes',async p=>{
    await waitReady(p);await open(p);await hold(p,'binary');await picture(p).click();const row=await held(p,'binary');
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{mode:'disabled'}));
    await release(p,row);await waitBlocked(p);assert.equal((await urls(p)).created.length,0);
  });
  for(const transition of ['topic','language','account','A-B-A','offline','hidden','refresh','sign-out','pagehide']){
    await scenario('stale binary fenced on '+transition,async p=>{
      await waitReady(p);await open(p);await show(p);await hold(p,'binary');await male(p).click();const row=await held(p,'binary');
      if(transition==='topic')await open(p,'animals');
      if(transition==='language'){await lang(p).selectOption('my');await open(p);}
      if(transition==='account'){await p.evaluate(()=>window.__ol2.actor(window.__ol2.b));await p.waitForFunction(()=>document.querySelector('#ol2-chart-language')?.value==='my');}
      if(transition==='A-B-A'){await p.evaluate(()=>{window.__ol2.actor(window.__ol2.b);window.__ol2.actor(window.__ol2.a);});await waitReady(p);}
      if(transition==='offline'){await p.evaluate(()=>window.__ol2.online(false));await waitBlocked(p);}
      if(transition==='hidden'){await p.evaluate(()=>window.__ol2.hidden(true));await waitBlocked(p);}
      if(transition==='pagehide'){await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await waitBlocked(p);}
      if(transition==='refresh'){
        await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{revision:18}));
        await refresh(p).click();await lesson(p).waitFor();
      }
      if(transition==='sign-out'){await route(p).getByRole('button',{name:'Sign out',exact:true}).click();await route(p).waitFor({state:'detached'});}
      await release(p,row);
      assert.equal(await audio(p).count(),0);
      assert.equal(await img(p).count(),0);
      const result=await urls(p);assert.equal(result.created.length,1);assert.equal(result.live.length,0);
    },{initial:{both:true}});
  }
  await scenario('later voice supersedes held former voice',async p=>{
    await waitReady(p);await open(p);await hold(p,'binary');await male(p).click();const row=await held(p,'binary');
    await loadAudio(p,female);await release(p,row);
    assert.match(await route(p).innerText(),/Female pronunciation/);
    assert.equal((await urls(p)).created.length,1);
    assert.equal((await urls(p)).live.length,1);
  });
  await scenario('active audio and picture released on lesson change',async p=>{
    await waitReady(p);await open(p);await show(p);await loadAudio(p);
    const old=await audio(p).elementHandle();
    await open(p,'animals');
    assert.equal(await old.evaluate(a=>a.paused&&!a.hasAttribute('src')),true);
    assert.equal((await urls(p)).live.length,0);
  });
  await scenario('active audio detached by sign-out is stopped and released',async p=>{
    await waitReady(p);await open(p);await show(p);await loadAudio(p);
    const old=await audio(p).elementHandle();
    await route(p).getByRole('button',{name:'Sign out',exact:true}).click();
    await route(p).waitFor({state:'detached'});
    assert.equal(await old.evaluate(a=>a.paused&&!a.hasAttribute('src')),true);
    assert.equal((await urls(p)).live.length,0);
  });
  await scenario('held projection superseded before binary dispatch',async p=>{
    await waitReady(p);await open(p);await hold(p,'proof');await picture(p).click();const row=await held(p,'proof');
    await open(p,'animals');await release(p,row);
    assert.equal((await fetches(p)).length,0);assert.equal((await urls(p)).created.length,0);
  });
  console.log('OL2_ONLINE_MEDIA_PLAYER_BROWSER_PASS '+passed);
  const {runRestrictedChartMediaUITests}=await import('./kg-restricted-chart-media-ui-browser.mjs');
  await runRestrictedChartMediaUITests({scenario,route,lesson,waitReady,open,hold,held,release,urls,proofs,fetches,fault});
  if(sharedUiTests){
    const {runSharedChartUiTests}=await import('./kg-restricted-shared-ui-browser.mjs');
    await runSharedChartUiTests({scenario,route,lesson,lang,topic,waitReady,waitBlocked,waitChecking,open,hold,held,release,urls,proofs,fetches,fault});
  }
  if(sharedUiTests||originalCardsTests){
    await runOriginalCardsUiTests({scenario,route,lesson,lang,topic,refresh,waitReady,waitBlocked,waitChecking,open,hold,held,release,urls,proofs,fetches,fault});
  }
  if(pictureQuizTests){
    const {runPictureQuizTests}=await import('./ol2-s4b-picture-quiz-browser.mjs');
    await runPictureQuizTests({scenario,route,lesson,lang,topic,refresh,waitReady,waitBlocked,open,hold,held,release,urls,proofs,fetches,fault});
  }
  if(quizTests){
    const {runOnlineQuizTests}=await import('./ol2-s4a-quiz-browser.mjs');
    await runOnlineQuizTests({scenario,route,lesson,lang,topic,refresh,waitReady,waitBlocked,open,hold,held,release});
  }
  if(flagTests){
    const {runOnlineFlagTests}=await import('./ol2-s3-flags-browser.mjs');
    await runOnlineFlagTests({scenario,route,lesson,lang,topic,refresh,calls,waitReady,waitBlocked,waitChecking,
      open,hold,held,release,show,loadAudio,audio,img,urls,proofs,fetches});
  }
  if(audioPrefTests){
    const {runAudioPrefTests}=await import('./ol2-s2-audio-preferences-browser.mjs');
    await runAudioPrefTests({scenario,route,lesson,lang,topic,refresh,calls,waitReady,waitBlocked,waitChecking,
      open,hold,held,release,show,loadAudio,audio,img,urls,proofs,fetches});
  }
  if(ratingTests){
    const {runOnlineRatingTests}=await import('./ol2-s1-rating-browser.mjs');
    await runOnlineRatingTests({scenario,route,lesson,lang,topic,refresh,calls,waitReady,waitBlocked,waitChecking,
      open,hold,held,release,show,loadAudio,audio,img,urls,proofs,fetches});
  }
  if(pathTests){
    const {runAssignedPathTests}=await import('./ol2-p1-assigned-path-browser.mjs');
    await runAssignedPathTests({scenario,route,lesson,lang,topic,refresh,calls,waitReady,waitBlocked,waitChecking,
      open,hold,held,release,show,loadAudio,audio,img,urls,proofs,fetches});
  }
  if(studyControlTests){
    const {runRestrictedStudyControlsTests}=await import('./kg-restricted-study-controls-browser.mjs');
    await runRestrictedStudyControlsTests({scenario,route,lesson,lang,topic,refresh,calls,waitReady,waitBlocked,waitChecking,
      open,hold,held,release,show,loadAudio,audio,img,urls,proofs,fetches});
  }
  if(learnerLayoutTests){
    const {runRestrictedLearnerLayoutTests}=await import('./kg-restricted-learner-layout-browser.mjs');
    await runRestrictedLearnerLayoutTests({scenario,route,lesson,lang,topic,refresh,waitReady,open,hold,held,release,fetches});
  }
  if(restrictedWordQuizTests){
    const {runRestrictedWordQuizTests}=await import('./kg-restricted-word-quiz-browser.mjs');
    await runRestrictedWordQuizTests({scenario,route,lesson,lang,topic,refresh,calls,waitReady,waitBlocked,waitChecking,
      open,hold,held,release,show,loadAudio,audio,img,urls,proofs,fetches});
  }
} finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
