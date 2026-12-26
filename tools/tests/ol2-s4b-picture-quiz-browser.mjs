// S4B actual managed App; no hosted or real learner content.
import assert from 'node:assert/strict';
export async function runPictureQuizTests(h){
  const {scenario,route,lesson,lang,refresh,waitReady,waitBlocked,open,hold,held,release,urls,proofs,fetches,fault}=h;
  const quiz=p=>route(p).locator('[data-ol2-word-quiz]');
  const start=p=>quiz(p).getByRole('button',{name:'Start picture quiz',exact:true});
  const textStart=p=>quiz(p).getByRole('button',{name:'Start word quiz',exact:true});
  const state=(p,s)=>p.locator('[data-ol2-quiz-state="'+s+'"]').waitFor();
  const pictureState=(p,s)=>p.locator('[data-ol2-quiz-picture-state="'+s+'"]').waitFor();
  const image=p=>quiz(p).locator('[data-ol2-quiz-picture]');
  const choices=p=>quiz(p).locator('[data-ol2-quiz-choice]');
  const save=p=>quiz(p).getByRole('button',{name:'Save attempt',exact:true});
  const retry=p=>quiz(p).getByRole('button',{name:'Retry exact attempt',exact:true});
  const retryImage=p=>quiz(p).getByRole('button',{name:'Retry question picture',exact:true});
  const calls=p=>p.evaluate(()=>window.__ol2Quiz.calls());
  const rows=p=>p.evaluate(()=>window.__ol2Quiz.rows());
  const quizFault=(p,t)=>p.evaluate(t=>window.__ol2Quiz.fault(t),t);
  const word1='22000000-0000-4000-8000-000000000001',word2='22000000-0000-4000-8000-000000000002';
  let count=0;
  async function test(name,fn,opts={}){
    await scenario('S4B '+name,fn,{quiz:true,media:true,pictureQuiz:true,...opts,
      initial:{quizWords:true,pictureWords:true,...opts.initial}});++count;
  }
  async function enter(p){await waitReady(p);await open(p);await start(p).click();}
  async function readyPicture(p){
    await pictureState(p,'ready');
    assert.equal(await choices(p).count(),2);
    assert.equal(await image(p).evaluate(i=>i.complete&&i.naturalWidth>0),true);
  }
  async function answer(p,correct=true){
    await readyPicture(p);
    const q=(await fetches(p)).at(-1).body.word_id;
    const choice=correct?q:q===word1?word2:word1;
    await quiz(p).locator('[data-ol2-quiz-choice="'+choice+'"]').click();
    return {q,choice};
  }
  async function complete(p){const a=await answer(p),b=await answer(p,false);await state(p,'review');return [a,b];}
  for(const opts of [{pictureQuiz:false},{media:false},{quiz:false},{initial:{noQuiz:true}}]){
    await test('independent source gates and word-quiz grant',async p=>{
      await waitReady(p);await open(p);assert.equal(await start(p).count(),0);
      assert.deepEqual(await fetches(p),[]);assert.deepEqual(await calls(p),[]);
    },opts);
  }
  for(const opts of [{enabled:false,legacy:true},{initial:{offlineAdapter:true},legacy:true},{initial:{legacy:true},legacy:true}]){
    await test('legacy/offline exclusion',async p=>{
      await p.waitForFunction(()=>window.__ol2.raw().includes('kg_chart_languages'));
      assert.equal(await route(p).count(),0);assert.deepEqual(await fetches(p),[]);
    },opts);
  }
  await test('no positive Chart grant',async p=>{
    await waitBlocked(p);assert.equal(await start(p).count(),0);assert.deepEqual(await fetches(p),[]);
  },{initial:{noChart:true}});
  for(const initial of [{quizWords:false},{ambiguousQuiz:true}]){
    await test('requires distinct authorized native choices',async p=>{
      await waitReady(p);await open(p);assert.equal(await start(p).isDisabled(),true);
      assert.deepEqual(await fetches(p),[]);
    },{initial});
  }
  await test('one exact decoded picture per question, protected transport, cleanup and distinct history',async p=>{
    await waitReady(p);await open(p);
    assert.deepEqual(await fetches(p),[]);await hold(p,'binary');await start(p).click();const heldImage=await held(p,'binary');
    assert.equal(await choices(p).count(),0);assert.equal(await image(p).count(),0);assert.equal(await lesson(p).count(),0);
    await release(p,heldImage);await readyPicture(p);
    assert.equal(await quiz(p).locator('[data-ol2-quiz-prompt]').count(),0);
    assert.equal(await image(p).getAttribute('alt'),'Quiz picture');assert.match(await image(p).getAttribute('src'),/^blob:/);
    const first=await image(p).elementHandle(),firstUrl=await image(p).getAttribute('src');
    const a=await answer(p);await readyPicture(p);
    assert.equal(await first.evaluate(i=>!i.hasAttribute('src')),true);assert.ok((await urls(p)).revoked.includes(firstUrl));
    assert.equal((await urls(p)).live.length,1);
    const b=await answer(p,false);await state(p,'review');
    assert.notEqual(a.q,b.q);assert.equal((await urls(p)).live.length,0);assert.equal(await image(p).count(),0);
    assert.match(await quiz(p).innerText(),/Result: 1 \/ 2/);assert.deepEqual(await calls(p),[]);
    const fs=await fetches(p);assert.equal(fs.length,2);
    assert.deepEqual(fs.map(f=>f.body),[a.q,b.q].map(word_id=>({permission_revision:17,language_code:'ja',topic_id:'food',word_id,kind:'image',voice:null})));
    assert.ok(fs.every(f=>f.auth==='Bearer fictional-11000000-0000-4000-8000-000000000001'&&f.method==='POST'&&f.cache==='no-store'&&f.credentials==='omit'&&f.redirect==='error'&&f.hasSignal));
    assert.equal((await proofs(p)).length,4);
    await save(p).click();await state(p,'saved');
    const firstSave=(await calls(p))[0],s=firstSave.args.p_payload.session,answers=firstSave.args.p_payload.answers;
    assert.equal(s.quiz_type,'image_to_native');assert.equal(s.correct_answers,1);assert.equal(s.total_questions,2);assert.equal(s.topic_id,'food');
    assert.deepEqual(answers.map(x=>[x.vocabulary_id,x.selected_vocabulary_id,x.is_correct]),[[a.q,a.choice,true],[b.q,b.choice,false]]);
    assert.ok(answers.every(x=>x.user_answer_vocabulary_id===x.selected_vocabulary_id));
    await quiz(p).getByRole('button',{name:'Done',exact:true}).click();
    await textStart(p).click();await state(p,'answering');assert.equal(await image(p).count(),0);
    await choices(p).first().click();await choices(p).first().click();await state(p,'review');await save(p).click();await state(p,'saved');
    assert.equal((await calls(p))[1].args.p_payload.session.quiz_type,'english_to_native');
    await quiz(p).getByRole('button',{name:'Done',exact:true}).click();
    await start(p).click();await complete(p);await save(p).click();await state(p,'saved');
    const history=await rows(p);assert.equal(history.length,3);
    assert.equal(new Set(history.map(r=>r.args.p_payload.session.id)).size,3);
    assert.equal(new Set(history.flatMap(r=>r.args.p_payload.answers.map(x=>x.id))).size,6);
    assert.deepEqual(history[0].args,firstSave.args);
  });
  for(const [boundary,type] of [['proof','missing'],['proof','wrong-owner'],['proof','wrong-word'],['proof','wrong-revision'],
    ['binary','missing'],['binary','wrong-owner'],['binary','wrong-revision'],['binary','wrong-asset'],['binary','wrong-type'],['binary','wrong-bytes'],['binary','offline']]){
    await test('fail closed and retry same question: '+boundary+' '+type,async p=>{
      await waitReady(p);await open(p);await fault(p,boundary,type);await start(p).click();await pictureState(p,'unavailable');
      assert.equal(await choices(p).count(),0);assert.equal(await image(p).count(),0);assert.equal((await urls(p)).created.length,0);
      assert.deepEqual(await calls(p),[]);const first=(await proofs(p))[0].args.p_word;
      await retryImage(p).click();await readyPicture(p);assert.equal((await fetches(p)).at(-1).body.word_id,first);
      await quiz(p).getByRole('button',{name:'Cancel attempt',exact:true}).click();await lesson(p).waitFor();
      assert.equal((await urls(p)).live.length,0);assert.deepEqual(await calls(p),[]);
    });
  }
  await test('valid hash but undecodable image cannot create an answer',async p=>{
    await enter(p);await pictureState(p,'unavailable');
    assert.equal(await choices(p).count(),0);assert.equal((await urls(p)).live.length,0);
    assert.equal((await urls(p)).created.length,1);assert.deepEqual(await calls(p),[]);
  },{initial:{badPicture:true}});
  await test('bounded picture timeout fences a noncooperative response',async p=>{
    await waitReady(p);await open(p);await p.clock.install();await hold(p,'binary');await start(p).click();const r=await held(p,'binary');
    await p.clock.fastForward(16000);await pictureState(p,'unavailable');await release(p,r);
    assert.equal((await urls(p)).created.length,0);assert.equal(await choices(p).count(),0);
    await retryImage(p).click();await readyPicture(p);
  });
  await test('second question missing cannot save a partial attempt',async p=>{
    await enter(p);await readyPicture(p);await fault(p,'proof','missing');await answer(p);
    await pictureState(p,'unavailable');assert.equal(await save(p).count(),0);assert.deepEqual(await calls(p),[]);
    assert.match(await quiz(p).locator('[data-ol2-quiz-position]').innerText(),/Question 2 of 2/);
    await retryImage(p).click();await answer(p);await state(p,'review');await save(p).click();await state(p,'saved');
    assert.equal((await calls(p))[0].args.p_payload.answers.length,2);
  });
  await test('revocation after bytes before final authorization cannot display a picture',async p=>{
    await waitReady(p);await open(p);await hold(p,'binary');await start(p).click();const r=await held(p,'binary');
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{mode:'disabled'}));await release(p,r);await waitBlocked(p);
    assert.equal((await urls(p)).created.length,0);assert.equal(await choices(p).count(),0);assert.deepEqual(await calls(p),[]);
  });
  for(const type of ['lost','wrong-session','wrong-count','wrong-revision','not-saved','progression','extra']){
    await test('exact picture attempt replay: '+type,async p=>{
      await enter(p);await complete(p);const n=(await fetches(p)).length;await quizFault(p,type);await save(p).click();await state(p,'uncertain');
      const first=(await calls(p))[0];assert.equal((await rows(p)).length,1);
      await retry(p).click();await state(p,'saved');assert.deepEqual((await calls(p))[1].args,first.args);
      assert.equal((await rows(p)).length,1);assert.equal((await fetches(p)).length,n);assert.equal((await urls(p)).live.length,0);
    });
  }
  await test('exact positive refresh retains answers but reacquires current image',async p=>{
    await enter(p);await answer(p);await readyPicture(p);const last=(await fetches(p)).at(-1).body.word_id;
    const old=await image(p).elementHandle(),url=await image(p).getAttribute('src');const n=(await fetches(p)).length;
    await refresh(p).click();await p.waitForFunction(n=>window.__ol2Media.fetches().length>n,n);await readyPicture(p);
    assert.equal((await fetches(p)).at(-1).body.word_id,last);assert.ok((await urls(p)).revoked.includes(url));
    assert.equal(await old.evaluate(i=>!i.hasAttribute('src')),true);
    assert.match(await quiz(p).locator('[data-ol2-quiz-position]').innerText(),/Question 2 of 2/);
    await answer(p);await state(p,'review');await save(p).click();await state(p,'saved');
    assert.equal((await calls(p))[0].args.p_payload.session.correct_answers,2);
  });
  await test('revision change while showing picture discards attempt',async p=>{
    await enter(p);await readyPicture(p);const old=await image(p).elementHandle();
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{revision:18}));await refresh(p).click();await lesson(p).waitFor();
    assert.equal((await urls(p)).live.length,0);assert.equal(await old.evaluate(i=>!i.hasAttribute('src')),true);assert.deepEqual(await calls(p),[]);
  });
  for(const transition of ['cancel','topic','language','offline','hidden','A-B-A','sign-out','pagehide']){
    await test('late picture cannot publish after '+transition,async p=>{
      await waitReady(p);await open(p);await hold(p,'binary');await start(p).click();const r=await held(p,'binary');
      if(transition==='cancel'){await quiz(p).getByRole('button',{name:'Cancel attempt',exact:true}).click();await lesson(p).waitFor();}
      if(transition==='topic')await open(p,'animals');
      if(transition==='language'){await lang(p).selectOption('my');await open(p);}
      if(transition==='offline'){await p.evaluate(()=>window.__ol2.online(false));await waitBlocked(p);}
      if(transition==='hidden'){await p.evaluate(()=>window.__ol2.hidden(true));await waitBlocked(p);}
      if(transition==='A-B-A'){await p.evaluate(()=>{window.__ol2.actor(window.__ol2.b);window.__ol2.actor(window.__ol2.a);});await waitReady(p);}
      if(transition==='sign-out'){await route(p).getByRole('button',{name:'Sign out',exact:true}).click();await route(p).waitFor({state:'detached'});}
      if(transition==='pagehide'){await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await waitBlocked(p);}
      await release(p,r);assert.equal(await image(p).count(),0);assert.equal(await choices(p).count(),0);
      assert.equal((await urls(p)).created.length,0);assert.deepEqual(await calls(p),[]);
    },{initial:{both:true}});
  }
  await test('closing decoded picture removes retained element and URL',async p=>{
    await enter(p);await readyPicture(p);const old=await image(p).elementHandle();await quiz(p).getByRole('button',{name:'Cancel attempt',exact:true}).click();
    await lesson(p).waitFor();assert.equal(await old.evaluate(i=>!i.hasAttribute('src')),true);assert.equal((await urls(p)).live.length,0);assert.deepEqual(await calls(p),[]);
  });
  console.log('OL2_S4B_PICTURE_QUIZ_BROWSER_PASS '+count);
}
