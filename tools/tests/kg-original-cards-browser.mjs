// Actual original FlashcardView mounted through the restricted application route.
// All people, vocabulary, media and server records here are fictional. This is
// isolated browser evidence; it is not hosted or physical-device acceptance.
import assert from 'node:assert/strict';

export function installOriginalCardsFixture({accounts,owner,boundary,cardWords,a,b}) {
  const clone=value=>JSON.parse(JSON.stringify(value));
  const stateName='kg_chart_ol2_cards_rating_state',saveName='kg_chart_ol2_save_card_rating',topicName='kg_chart_ol2_my_chart_topic';
  const calls=[],records=new Map(),receipts=new Map();
  let fault=null;
  const key=(id,language,word)=>[id,language,word].join(':');
  const blank=()=>({record_version:0,value:null});
  const row=(id,language,word)=>records.get(key(id,language,word))||blank();
  const permitted=(id,language)=>accounts[id]?.topics.filter(([lang])=>lang===language)
    .flatMap(([,topic])=>cardWords(language,topic))||[];
  for(const id of [a,b])for(const language of accounts[id].languages){
    const words=permitted(id,language);
    for(let i=0;i<words.length;i++)if(window.__ol2Initial?.cardsSeedAll||i===2){
      records.set(key(id,language,words[i].id),{record_version:7,value:{rating:window.__ol2Initial?.cardsSeedAll?(i%5)+1:2,
        review_count:4,last_reviewed_at:'2026-12-01T00:00:00Z',next_review_at:null}});
    }
  }
  if(window.__ol2Initial?.secondCardsGrant)accounts[b].features.push('cards');
  function failure(code){return {data:null,error:{code,message:'fictional Cards contract rejection'}};}
  async function handle(id,operation,args,transport,init={}){
    calls.push({id,operation,args:clone(args),transport,method:init.method,cache:init.cache,
      credentials:init.credentials,redirect:init.redirect,profile:init.headers?.['Content-Profile']});
    const f=fault?.operation===operation?fault.type:null;if(f)fault=null;
    if(operation==='save')await boundary('cards-save-before',null);
    const p=accounts[id],allowed=new Set(permitted(id,args.p_language).map(word=>word.id));
    if(!p||p.mode!=='restricted'||!p.features.includes('cards')||!p.languages.includes(args.p_language)||f==='deny')
      return failure('42501');
    if(args.p_expected_revision!==p.revision||f==='conflict')return failure('PT409');
    if(f==='missing-contract')return failure('PGRST202');
    let data;
    if(operation==='state'){
      const words=args.p_words;
      if(!Array.isArray(words)||!words.length||words.length>200||new Set(words).size!==words.length)return failure('22023');
      if(words.some(word=>!allowed.has(word)))return failure('42501');
      data={contract:1,scope:'cards',owner_id:id,permission_revision:p.revision,language_code:args.p_language,
        ratings:words.map(word=>({vocabulary_id:word,...clone(row(id,args.p_language,word))}))};
      if(f==='missing-word')data.ratings.pop();
      if(f==='extra-word')data.ratings.push({vocabulary_id:'22000000-0000-4000-8000-999999999999',...blank()});
      if(f==='duplicate-word')data.ratings.push(clone(data.ratings[0]));
      if(f==='bad-value')data.ratings[0].value={rating:9,review_count:0,last_reviewed_at:null,next_review_at:null};
      if(f==='network')throw Error('fictional Cards state transport failure');
    }else{
      if(!allowed.has(args.p_vocabulary))return failure('42501');
      if(!(args.p_rating===null||Number.isInteger(args.p_rating)&&args.p_rating>=1&&args.p_rating<=5)||
        !Number.isSafeInteger(args.p_expected_version)||args.p_expected_version<0||typeof args.p_event_id!=='string')return failure('22023');
      const receiptKey=id+':'+args.p_event_id,prior=receipts.get(receiptKey);
      if(prior){
        if(JSON.stringify(prior.args)!==JSON.stringify(args))return failure('PT409');
        data=clone(prior.data);
      }else{
        const old=row(id,args.p_language,args.p_vocabulary);
        if(old.record_version!==args.p_expected_version)return failure('PT409');
        const next={record_version:old.record_version+1,value:args.p_rating===null?null:{rating:args.p_rating,
          review_count:old.value?old.value.review_count:0,last_reviewed_at:'2026-12-08T12:00:00Z',next_review_at:old.value?.next_review_at||null}};
        records.set(key(id,args.p_language,args.p_vocabulary),next);
        data={contract:1,scope:'cards',owner_id:id,permission_revision:p.revision,event_id:args.p_event_id,
          vocabulary_id:args.p_vocabulary,language_code:args.p_language,record_version:next.record_version,saved:true};
        receipts.set(receiptKey,{args:clone(args),data:clone(data)});
      }
      if(f==='lost')throw Error('fictional Cards commit without acknowledgement');
      if(f==='wrong-event')data.event_id='66000000-0000-4000-8000-000000000099';
      if(f==='wrong-version')data.record_version++;
    }
    if(f==='wrong-owner')data.owner_id=id===a?b:a;
    if(f==='wrong-revision')data.permission_revision++;
    if(f==='extra-field')data.unexpected='must reject';
    return boundary('cards-'+operation,{data,error:null});
  }
  const original=window.__fakeClient;
  window.__fakeClient={...original,async rpc(name,args){
    if(name!==stateName&&name!==saveName)return original.rpc(name,args);
    return handle(owner(),name===stateName?'state':'save',args,'rpc');
  }};
  const fetchOriginal=window.fetch.bind(window);
  window.fetch=async(url,init)=>{
    const name=String(url).split('/').pop();
    if(name!==stateName&&name!==saveName&&name!==topicName)return fetchOriginal(url,init);
    const id=String(init.headers.Authorization).replace(/^Bearer fictional-/,'');
    const args=JSON.parse(init.body);
    // Hosted database without the Cards rating functions: PostgREST's 404.
    if(window.__ol2Initial?.cardsNotInstalled&&name!==topicName){
      calls.push({id,operation:'not-installed',args:clone(args),transport:'fetch'});
      return new Response(JSON.stringify({code:'PGRST202',message:'fictional missing function'}),
        {status:404,headers:{'Content-Type':'application/json; charset=utf-8'}});
    }
    const result=name===topicName?(id===owner()?await original.rpc(name,args):failure('42501')):
      await handle(id,name===stateName?'state':'save',args,'fetch',init);
    return new Response(JSON.stringify(result.error||result.data),{status:result.error?(result.error.code==='PT409'?409:result.error.code==='PGRST202'?404:403):200,
      headers:{'Content-Type':'application/json; charset=utf-8'}});
  };
  window.__ol2Cards={calls:()=>clone(calls),receiptCount:()=>receipts.size,
    record:(id,language,word)=>clone(row(id,language,word)),
    setRecord:(id,language,word,value)=>records.set(key(id,language,word),clone(value)),
    fault:(operation,type)=>{fault={operation,type};},words:(language,topic)=>clone(cardWords(language,topic))};
}

export async function runOriginalCardsUiTests(h){
  const {scenario:executeScenario,route,lesson,waitReady,waitBlocked,waitChecking,hold,held,release,urls,fetches}=h;
  const failures=[];
  // Every scenario has a separate browser context. Collect failures so one
  // broken case cannot hide independent regressions until another CI run.
  const scenario=async(name,run,options)=>{
    try{await executeScenario(name,run,options);}
    catch(error){failures.push({name,message:error.message});}
  };
  const cards=p=>route(p).getByRole('button',{name:'Cards',exact:true});
  const face=p=>route(p).locator('.flip-card:visible');
  const selector=p=>route(p).getByRole('combobox',{name:'Card topic',exact:true});
  const front=p=>face(p).locator('.flip-card-front');
  const back=p=>face(p).locator('.flip-card-back');
  const skip=p=>route(p).getByRole('button',{name:/^Skip →/});
  const undo=p=>route(p).getByRole('button',{name:'↶ Undo',exact:true});
  const bucketNames=['Monthly Review',"Can't use in conversation","Can't write","Understand but can't use","Don't know"];
  const bucket=(p,rating)=>route(p).getByTitle(bucketNames[rating-1]+': tap to study these cards',{exact:true});
  const id=n=>'22000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const record=(p,word,actor='a',language='ja')=>p.evaluate(([word,actor,language])=>
    window.__ol2Cards.record(window.__ol2[actor],language,word),[word,actor,language]);
  const calls=p=>p.evaluate(()=>window.__ol2Cards.calls());
  const saves=async p=>(await calls(p)).filter(call=>call.operation==='save');
  const receiptCount=p=>p.evaluate(()=>window.__ol2Cards.receiptCount());
  const keyboard=async(p,key)=>{await p.evaluate(()=>document.activeElement?.blur());await p.keyboard.press(key);};
  const choose=async(p,topic)=>{
    await selector(p).selectOption(topic);await face(p).waitFor();
    if(topic!=='all')await p.waitForFunction(topic=>{
      const word=document.querySelector('[data-ol2-original-cards] .flip-card')?.getAttribute('data-card-id');
      return window.__ol2Cards.words('ja',topic).some(row=>row.id===word);
    },topic);
  };
  const open=async p=>{await waitReady(p);await cards(p).click();await face(p).waitFor();};
  const waitRecord=async(p,word,rating,version)=>p.waitForFunction(([word,rating,version])=>{
    const row=window.__ol2Cards.record(window.__ol2.a,'ja',word);
    return row.record_version===version&&(row.value?.rating??null)===rating;
  },[word,rating,version]);
  const opts={cardsUi:true,initial:{noQuiz:true,cardsGrant:true,originalCards:true}};
  async function sort(p,rating){
    if(!await face(p).evaluate(el=>el.classList.contains('flipped')))await keyboard(p,'Space');
    await keyboard(p,String(rating));
  }
  async function pointerSort(p,rating,touch){
    const current=face(p);await current.scrollIntoViewIfNeeded();
    if(!await current.evaluate(el=>el.classList.contains('flipped')))await current.click();
    const a=await current.boundingBox(),b=await bucket(p,rating).boundingBox();
    assert.ok(a&&b,'Original card and original bucket are rendered');
    const start={x:a.x+a.width/2,y:a.y+a.height/2},end={x:b.x+b.width/2,y:b.y+b.height/2};
    if(touch){
      const pointer={pointerId:11,pointerType:'touch',isPrimary:true,button:0,buttons:1};
      await current.dispatchEvent('pointerdown',{...pointer,clientX:start.x,clientY:start.y});
      await current.dispatchEvent('pointermove',{...pointer,clientX:end.x,clientY:end.y});
      await current.dispatchEvent('pointerup',{...pointer,buttons:0,clientX:end.x,clientY:end.y});
    }else{
      await p.mouse.move(start.x,start.y);await p.mouse.down();await p.mouse.move(end.x,end.y,{steps:12});await p.mouse.up();
    }
  }
  for(const viewport of [{width:1360,height:900},{width:390,height:844}]){
    await scenario('C2 original Cards decks, flip, sorting, saved undo and continuity '+viewport.width,async p=>{
      await open(p);
      assert.equal(await lesson(p).count(),0);
      assert.equal(await route(p).locator('[data-ol2-lesson-cards]').count(),0,'Reduced Cards implementation is no longer mounted');
      assert.deepEqual(await selector(p).locator('option').evaluateAll(xs=>xs.map(x=>x.value)),['all','food','animals']);
      assert.match(await selector(p).locator('option').first().innerText(),/All topics \(7 words\)/);
      assert.match(await front(p).innerText(),/Cards ja food 1/);
      assert.equal(await route(p).getByRole('button',{name:'Progress',exact:true}).count(),0,'Cards does not grant Progress');
      for(let r=1;r<=5;r++)assert.equal(await bucket(p,r).count(),1);
      if(process.env.KG_CARDS_SCREENSHOT_DIR)await p.screenshot({
        path:process.env.KG_CARDS_SCREENSHOT_DIR+'/cards-'+viewport.width+'-front.png',fullPage:true,animations:'disabled'});
      await face(p).click();assert.equal(await face(p).evaluate(el=>el.classList.contains('flipped')),true);
      assert.match(await back(p).innerText(),/Meaning ja food 1/);
      if(process.env.KG_CARDS_SCREENSHOT_DIR){
        await back(p).locator('img').waitFor();
        await p.waitForFunction(()=>document.querySelector('.flip-card-back img')?.naturalWidth===1);
        await p.screenshot({path:process.env.KG_CARDS_SCREENSHOT_DIR+'/cards-'+viewport.width+'-back.png',fullPage:true,animations:'disabled'});
      }
      await skip(p).click();assert.match(await front(p).innerText(),/Cards ja food 2/);
      assert.equal(await receiptCount(p),0,'Flip and skip never write ratings');
      await choose(p,'animals');assert.match(await front(p).innerText(),/Cards ja animals 1/);
      await choose(p,'food');assert.match(await front(p).innerText(),/Cards ja food 1/);
      const prior=await record(p,id(3));
      await pointerSort(p,5,viewport.width===390);
      await waitRecord(p,id(1),5,1);await undo(p).waitFor();
      assert.match(await front(p).innerText(),/Cards ja food 2/);
      assert.equal((await record(p,id(1))).value.review_count,0);
      await keyboard(p,'u');await waitRecord(p,id(1),null,2);await undo(p).waitFor({state:'detached'});
      assert.match(await front(p).innerText(),/Cards ja food 1/);
      assert.equal(await undo(p).count(),0,'Confirmed undo is consumed once');
      await sort(p,4);await waitRecord(p,id(1),4,3);await undo(p).waitFor();
      await route(p).getByRole('button',{name:'Chart',exact:true}).click();
      await cards(p).click();await face(p).waitFor();
      assert.match(await front(p).innerText(),/Cards ja food 2/,'Reopening uses saved ratings to find unsorted cards');
      assert.deepEqual(await record(p,id(3)),prior,'Existing rating and review count are preserved');
      const state=(await calls(p)).filter(call=>call.operation==='state');
      assert.ok(state.some(call=>call.args.p_words.length===7),'All assigned topics share one bounded rating projection');
      assert.ok(state.every(call=>call.args.p_expected_revision===17&&call.args.p_language==='ja'));
      assert.ok((await saves(p)).every(call=>!('p_owner' in call.args)&&!('p_user' in call.args)));
      assert.equal(await p.evaluate(()=>localStorage.getItem('kg_chart_cards')),JSON.stringify({topic:'owner-private-canary'}),'Original owner Cards preferences are preserved');
      assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('kg_chart_cards:'+window.__ol2.a+':ja')).topic),'food');
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Original Cards fits the viewport');
    },{...opts,viewport});
  }
  await scenario('C2 all five rating buckets, original Mix and unsorted selection',async p=>{
    await open(p);
    for(let rating=1;rating<=5;rating++){
      await bucket(p,rating).click();
      await route(p).getByText(new RegExp('^Studying .*'+['Know well','Recognition only','Speaking only','Passive','Need to learn'][rating-1])).waitFor();
      // The original mode effect selects its first card after the mode label
      // renders. Await that behavior rather than sampling the prior Mix card.
      await p.waitForFunction(rating=>{
        const word=document.querySelector('[data-ol2-original-cards] .flip-card')?.getAttribute('data-card-id');
        return word&&window.__ol2Cards.record(window.__ol2.a,'ja',word).value?.rating===rating;
      },rating);
      const word=await face(p).getAttribute('data-card-id');
      assert.equal((await record(p,word)).value.rating,rating);
    }
    await route(p).getByRole('button',{name:'🎲 Mix',exact:true}).click();
    const allowed=new Set([1,2,3,4,101,102,103].map(id));
    for(let i=0;i<10;i++){
      assert.ok(allowed.has(await face(p).getAttribute('data-card-id')),'Mix never selects an unauthorized word');
      await skip(p).click();
    }
    await route(p).getByRole('button',{name:/^📥 To sort/}).click();
    await route(p).getByText(/Everything here is sorted/).waitFor();
    assert.equal(await receiptCount(p),0,'Practice mode selection and Mix never overwrite prior ratings');
  },{...opts,initial:{...opts.initial,cardsSeedAll:true}});
  await scenario('C2 real protected pictures, normal and slow audio, original report dialog',async p=>{
    await open(p);await face(p).click();
    await back(p).locator('img').waitFor();
    await p.waitForFunction(()=>document.querySelector('.flip-card-back img')?.naturalWidth===1);
    const normal=route(p).locator('[data-ol2-preferred-play]'),slow=route(p).locator('[data-ol2-slow-play]');
    await normal.click();await route(p).locator('audio').waitFor({state:'attached'});
    await p.waitForFunction(()=>{const el=document.querySelector('[data-ol2-original-cards] audio');return el&&!el.paused&&el.readyState>=2;});
    assert.equal(await route(p).locator('audio').evaluate(el=>el.playbackRate),1);
    await slow.click();
    await p.waitForFunction(()=>{const el=document.querySelector('[data-ol2-original-cards] audio');return el&&!el.paused&&el.readyState>=2&&el.playbackRate===0.7;});
    const requests=await fetches(p);
    assert.ok(requests.some(r=>r.body.kind==='image'&&r.body.word_id===id(1)));
    assert.ok(requests.some(r=>r.body.kind==='audio'&&r.body.word_id===id(1)));
    assert.equal(requests.filter(r=>r.body.kind==='audio').length,1,'Normal and slow playback reuse the same verified clip');
    assert.ok(requests.every(r=>r.body.permission_revision===17&&r.body.language_code==='ja'));
    await route(p).getByRole('button',{name:'🚩 Flag',exact:true}).click();
    const report=p.getByRole('dialog',{name:'Flag for review',exact:true});await report.waitFor();
    await report.getByRole('button',{name:/Wrong\/Incorrect Word/}).click();
    await report.locator('textarea').fill('Please check this original Cards word');
    await p.keyboard.press('1');
    assert.equal(await receiptCount(p),0,'Cards keyboard shortcuts stay silent in the original report dialog');
    await report.getByRole('button',{name:'Submit Flag',exact:true}).click();
    await report.getByText('Flag Submitted',{exact:true}).waitFor();
    const flags=await p.evaluate(()=>window.__ol2Flags.calls());
    assert.equal(flags.length,1);assert.equal(flags[0].args.p_flags[0].vocabulary_id,id(1));
    assert.equal(flags[0].args.p_flags[0].reason,'wrong_word');
    await report.getByRole('button',{name:'Done',exact:true}).click();
    await choose(p,'animals');await face(p).waitFor();
    assert.equal(await route(p).locator('audio').count(),0,'Changing card releases old audio');
    await route(p).getByRole('button',{name:'Chart',exact:true}).click();
    assert.equal((await urls(p)).live.length,0,'Leaving Cards releases every protected object URL');
  },opts);
  await scenario('C2 original speaker Stop loading and Stop audio cancel the verified player',async p=>{
    await open(p);await face(p).click();await back(p).locator('img').waitFor();
    const normal=route(p).locator('[data-ol2-preferred-play]');
    await hold(p,'binary');await normal.click();const pending=await held(p,'binary');
    await route(p).getByRole('button',{name:'Stop loading audio',exact:true}).click();
    await release(p,pending);
    assert.equal(await route(p).locator('audio').count(),0,'Cancelled fetch cannot publish an audio element');
    await normal.click();await route(p).locator('audio').waitFor({state:'attached'});
    await p.waitForFunction(()=>{const el=document.querySelector('[data-ol2-original-cards] audio');return el&&!el.paused&&el.readyState>=2;});
    const playing=await route(p).locator('audio').elementHandle();
    await route(p).getByRole('button',{name:'Stop audio',exact:true}).click();
    assert.equal(await playing.evaluate(el=>el.paused),true,'Original Stop audio pauses playback');
  },opts);
  await scenario('C2 one-word Skip stops audio and rebinds its original picture',async p=>{
    await open(p);await choose(p,'food');await face(p).click();await back(p).locator('img').waitFor();
    await route(p).locator('[data-ol2-preferred-play]').click();await route(p).locator('audio').waitFor({state:'attached'});
    await p.waitForFunction(()=>{const el=document.querySelector('[data-ol2-original-cards] audio');return el&&!el.paused&&el.readyState>=2;});
    const previous=await route(p).locator('audio').elementHandle();
    await skip(p).click();
    assert.equal(await face(p).getAttribute('data-card-id'),id(1));
    assert.equal(await face(p).evaluate(el=>el.classList.contains('flipped')),false);
    assert.equal(await previous.evaluate(el=>el.paused&&!el.hasAttribute('src')),true);
    await face(p).click();await back(p).locator('img').waitFor();
    await p.waitForFunction(()=>document.querySelector('[data-ol2-original-cards] .flip-card-back img')?.naturalWidth===1);
    assert.equal(await back(p).locator('img').evaluate(el=>el.naturalWidth),1);
    assert.equal(await receiptCount(p),0);
  },{...opts,initial:{...opts.initial,singleCard:true}});
  await scenario('C2 original unsent report draft survives verified authorization renewal',async p=>{
    await open(p);await route(p).getByRole('button',{name:'🚩 Flag',exact:true}).click();
    const report=p.getByRole('dialog',{name:'Flag for review',exact:true});
    await report.getByRole('button',{name:/Wrong\/Incorrect Word/}).click();
    await report.locator('textarea').fill('Keep this unsent Cards report');
    await hold(p,'snapshot');await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
    const pending=await held(p,'snapshot');await waitChecking(p);await release(p,pending);await waitReady(p);
    await route(p).locator('[data-ol2-original-cards][data-cards-phase="ready"]').waitFor();
    assert.equal(await report.locator('textarea').inputValue(),'Keep this unsent Cards report');
    assert.equal(await p.evaluate(()=>window.__ol2Flags.receiptCount()),0);
    await report.getByRole('button',{name:'Cancel',exact:true}).click();
  },opts);
  await scenario('C2 submitted report becomes retryable after authorization renewal during ACK',async p=>{
    await open(p);await route(p).getByRole('button',{name:'🚩 Flag',exact:true}).click();
    const report=p.getByRole('dialog',{name:'Flag for review',exact:true});
    await report.getByRole('button',{name:/Wrong\/Incorrect Word/}).click();
    await report.locator('textarea').fill('Keep this exact Cards report');
    await hold(p,'flag-save');await report.getByRole('button',{name:'Submit Flag',exact:true}).click();
    const pending=await held(p,'flag-save');
    await hold(p,'snapshot');await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
    const renewal=await held(p,'snapshot');await waitChecking(p);await release(p,renewal);await waitReady(p);
    await route(p).locator('[data-ol2-original-cards][data-cards-phase="ready"]').waitFor();
    await release(p,pending);
    const retry=report.getByRole('button',{name:'Retry exact flags',exact:true});await retry.waitFor();
    assert.equal(await retry.isDisabled(),false);
    await retry.click();await report.getByText('Flag Submitted',{exact:true}).waitFor();
    const sent=await p.evaluate(()=>window.__ol2Flags.calls());
    assert.equal(sent.length,2);assert.deepEqual(sent[1].args,sent[0].args);
    assert.equal(await p.evaluate(()=>window.__ol2Flags.receiptCount()),1);
  },opts);
  await scenario('C2 pending rating blocks duplicate keys, skip, mode and undo until ACK',async p=>{
    await open(p);await hold(p,'cards-save');await sort(p,5);const pending=await held(p,'cards-save');
    await keyboard(p,'4');await keyboard(p,'ArrowRight');await skip(p).click();await bucket(p,1).click();
    assert.match(await front(p).innerText(),/Cards ja food 1/);
    assert.equal((await saves(p)).length,1);assert.equal(await receiptCount(p),1);
    await release(p,pending);await undo(p).waitFor();
    assert.match(await front(p).innerText(),/Cards ja food 2/);
  },opts);
  await scenario('C2 lost rating ACK retries immutable event without duplicating records',async p=>{
    await open(p);await p.evaluate(()=>window.__ol2Cards.fault('save','lost'));await sort(p,5);
    await route(p).getByRole('status').filter({hasText:'Rating not confirmed; it may already be saved.'}).waitFor();
    assert.equal(await receiptCount(p),1);const first=(await saves(p))[0];
    await sort(p,5);await undo(p).waitFor();
    assert.equal(await receiptCount(p),1);assert.equal((await record(p,id(1))).value.review_count,0);
    const sent=await saves(p);assert.equal(sent.length,2);assert.deepEqual(sent[1].args,first.args);
  },opts);
  await scenario('C2 lost rating ACK stays exactly retryable after authorization renewal',async p=>{
    await open(p);await p.evaluate(()=>window.__ol2Cards.fault('save','lost'));await sort(p,5);
    await route(p).getByRole('button',{name:'Retry original rating',exact:true}).waitFor();
    const first=(await saves(p))[0];
    await hold(p,'snapshot');await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
    const renewal=await held(p,'snapshot');await waitChecking(p);await release(p,renewal);await waitReady(p);
    await route(p).locator('[data-ol2-original-cards][data-cards-phase="ready"]').waitFor();
    assert.equal(await face(p).getAttribute('data-card-id'),id(1),'Unconfirmed original card remains available for retry');
    await route(p).getByRole('button',{name:'Retry original rating',exact:true}).click();await undo(p).waitFor();
    const sent=await saves(p);assert.equal(sent.length,2);assert.deepEqual(sent[1].args,first.args);
    assert.equal(await receiptCount(p),1);assert.equal((await record(p,id(1))).value.review_count,0);
  },opts);
  await scenario('C2 superseded rating ACK holds the deck until latest state is explicitly reloaded',async p=>{
    await open(p);await hold(p,'cards-save');await sort(p,5);const pending=await held(p,'cards-save');
    await p.evaluate(word=>window.__ol2Cards.setRecord(window.__ol2.a,'ja',word,{record_version:2,
      value:{rating:1,review_count:4,last_reviewed_at:'2026-12-08T12:01:00Z',next_review_at:null}}),id(1));
    await release(p,pending);
    await route(p).locator('[data-ol2-original-cards][data-cards-phase="error"]').waitFor();
    assert.equal(await face(p).count(),0,'A superseded ACK cannot silently advance the current card');
    assert.equal(await undo(p).count(),0,'An earlier receipt cannot authorize undo of the newer row');
    assert.equal((await record(p,id(1))).value.rating,1);
    assert.equal((await record(p,id(1))).record_version,2);assert.equal(await receiptCount(p),1);
    await route(p).getByRole('button',{name:'Refresh Cards',exact:true}).click();await face(p).waitFor();
    await p.waitForFunction(word=>document.querySelector('[data-ol2-original-cards] .flip-card')?.getAttribute('data-card-id')===word,id(2));
    assert.equal(await face(p).getAttribute('data-card-id'),id(2));
    assert.equal(await undo(p).count(),0);assert.equal((await saves(p)).length,1);
  },opts);
  await scenario('C2 stale undo cannot erase another confirmed rating',async p=>{
    await open(p);await sort(p,5);await undo(p).waitFor();
    await p.evaluate(word=>window.__ol2Cards.setRecord(window.__ol2.a,'ja',word,{record_version:2,
      value:{rating:1,review_count:2,last_reviewed_at:'2026-12-08T12:01:00Z',next_review_at:null}}),id(1));
    await undo(p).click();
    await p.waitForFunction(()=>window.__ol2Cards.calls().filter(x=>x.operation==='save').length===2);
    assert.equal((await record(p,id(1))).value.rating,1);assert.equal((await record(p,id(1))).record_version,2);
    assert.equal(await receiptCount(p),1,'Rejected undo creates no receipt');
  },opts);
  for(const mutation of ['missing-word','extra-word','wrong-owner','wrong-revision','bad-value','missing-contract']){
    await scenario('C2 rejects invalid or unavailable Cards rating projection: '+mutation,async p=>{
      await waitReady(p);await p.evaluate(type=>window.__ol2Cards.fault('state',type),mutation);await cards(p).click();
      await p.waitForFunction(()=>window.__ol2Cards.calls().some(x=>x.operation==='state'));
      await route(p).getByRole('alert').waitFor();
      assert.equal(await face(p).count(),0);assert.equal(await receiptCount(p),0);
    },opts);
  }
  await scenario('C2 successful access renewal preserves the original Cards practice position',async p=>{
    await open(p);await choose(p,'animals');await skip(p).click();await face(p).click();
    const current=await face(p).getAttribute('data-card-id');
    await hold(p,'snapshot');
    await route(p).getByRole('button',{name:'Account',exact:true}).click();
    await route(p).getByRole('button',{name:'Refresh access',exact:true}).filter({visible:true}).click();
    const pending=await held(p,'snapshot');await waitChecking(p);
    assert.equal(await face(p).count(),0,'Authorization recheck hides retained Cards');
    await keyboard(p,'5');assert.equal(await receiptCount(p),0,'Rechecking blocks keyboard writes');
    await release(p,pending);await waitReady(p);await face(p).waitFor();
    assert.equal(await selector(p).inputValue(),'animals');
    assert.equal(await face(p).getAttribute('data-card-id'),current);
    assert.equal(await face(p).evaluate(el=>el.classList.contains('flipped')),true);
  },opts);
  await scenario('C2 account switch fences delayed old-owner rating confirmation',async p=>{
    await open(p);await hold(p,'cards-save');await sort(p,5);const pending=await held(p,'cards-save');
    await p.evaluate(()=>window.__ol2.actor(window.__ol2.b));await waitReady(p);
    await release(p,pending);assert.equal(await cards(p).count(),0);assert.equal(await face(p).count(),0);
    assert.equal((await record(p,id(1),'b','my')).value,null);
    await p.evaluate(()=>window.__ol2.actor(window.__ol2.a));await waitReady(p);await cards(p).click();await face(p).waitFor();
    assert.match(await front(p).innerText(),/Cards ja food 2/,'Original account resumes only its own saved ratings');
    assert.equal(await undo(p).count(),0,'Undo does not cross authentication generations');
  },opts);
  await scenario('C2 permission revision invalidates a delayed deck and saved action',async p=>{
    await open(p);await hold(p,'cards-save-before');await sort(p,5);const pending=await held(p,'cards-save-before');
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{revision:18,features:['chart']}));
    await route(p).getByRole('button',{name:'Account',exact:true}).click();
    await route(p).getByRole('button',{name:'Refresh access',exact:true}).filter({visible:true}).click();
    await waitReady(p);await release(p,pending);
    assert.equal(await cards(p).count(),0);assert.equal(await face(p).count(),0);assert.equal(await receiptCount(p),0);
  },opts);
  await scenario('C2 disconnection discards active card transports and blocks rating',async p=>{
    await open(p);await p.evaluate(()=>window.__ol2.online(false));await waitBlocked(p);
    assert.equal(await face(p).count(),0);assert.equal(await cards(p).count(),0);assert.equal((await urls(p)).live.length,0);
    await keyboard(p,'5');assert.equal(await receiptCount(p),0);
    await p.evaluate(()=>window.__ol2.online(true));await waitReady(p);await cards(p).click();await face(p).waitFor();
    assert.match(await front(p).innerText(),/Cards ja food 1/);
  },opts);
  await scenario('Cards hidden while the server lacks its rating functions',async p=>{
    await waitReady(p);
    assert.equal(await cards(p).count(),0,'A grant without the server functions shows no Cards tab');
    assert.equal(await face(p).count(),0);
    const sent=await calls(p);
    assert.equal(sent.length,1,'Exactly one existence check, no rating read or save');
    assert.equal(sent[0].operation,'not-installed');assert.deepEqual(sent[0].args.p_words,[]);
    assert.equal(await receiptCount(p),0);
    assert.ok((await route(p).innerText()).length>0,'Chart still renders');
  },{...opts,initial:{...opts.initial,cardsNotInstalled:true}});
  await scenario('Cards existence check reads no ratings and is not repeated on refresh',async p=>{
    await waitReady(p);await cards(p).waitFor();
    let state=(await calls(p)).filter(call=>call.operation==='state');
    assert.equal(state.length,1,'One check before the tab is offered');
    assert.deepEqual(state[0].args.p_words,[],'The check asks for zero words');
    await route(p).getByRole('button',{name:'Account',exact:true}).click();
    await route(p).getByRole('button',{name:'Refresh access',exact:true}).filter({visible:true}).click();
    await waitReady(p);await cards(p).waitFor();
    state=(await calls(p)).filter(call=>call.operation==='state');
    assert.equal(state.length,1,'Same permission revision reuses the confirmed answer');
  },opts);
  for(const [label,options] of [
    ['source gate off with grant',{cardsOffUi:true,initial:{noQuiz:true,cardsGrant:true,originalCards:true}}],
    ['source gate on without grant',{cardsUi:true,initial:{noQuiz:true,originalCards:true}}]
  ])await scenario('C2 Cards unavailable: '+label,async p=>{
    await waitReady(p);assert.equal(await cards(p).count(),0);assert.equal(await face(p).count(),0);assert.equal((await calls(p)).length,0);
  },options);
  assert.equal(failures.length,0,'Original Cards browser failures: '+JSON.stringify(failures,null,2));
  console.log('KG_ORIGINAL_CARDS_BROWSER_PASS');
}
