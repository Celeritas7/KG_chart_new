// S4A actual managed App; all Auth, content and POST responses are fictional.
import assert from 'node:assert/strict';
export async function runOnlineQuizTests(h){
  const {scenario,route,lesson,lang,refresh,waitReady,waitBlocked,open,hold,held,release}=h;
  const quiz=p=>route(p).locator('[data-ol2-word-quiz]');
  const start=p=>quiz(p).getByRole('button',{name:'Start word quiz',exact:true});
  const state=(p,s)=>p.locator('[data-ol2-quiz-state="'+s+'"]').waitFor();
  const choices=p=>quiz(p).locator('[data-ol2-quiz-choice]');
  const save=p=>quiz(p).getByRole('button',{name:'Save attempt',exact:true});
  const retry=p=>quiz(p).getByRole('button',{name:'Retry exact attempt',exact:true});
  const calls=p=>p.evaluate(()=>window.__ol2Quiz.calls());
  const rows=p=>p.evaluate(()=>window.__ol2Quiz.rows());
  const fault=(p,t)=>p.evaluate(t=>window.__ol2Quiz.fault(t),t);
  let count=0;
  async function test(name,fn,opts={}){
    await scenario('S4A '+name,fn,{quiz:true,media:false,...opts,initial:{quizWords:true,...opts.initial}});++count;
  }
  async function enter(p){await waitReady(p);await open(p);await start(p).click();await state(p,'answering');}
  async function answer(p,correct=true){
    const prompt=await quiz(p).locator('[data-ol2-quiz-prompt]').innerText();
    const id=prompt.startsWith('Meaning ')?'22000000-0000-4000-8000-000000000001':'22000000-0000-4000-8000-000000000002';
    const chosen=correct?id:id.endsWith('1')?'22000000-0000-4000-8000-000000000002':'22000000-0000-4000-8000-000000000001';
    await quiz(p).locator('[data-ol2-quiz-choice="'+chosen+'"]').click();
  }
  async function complete(p){await answer(p);await answer(p,false);await state(p,'review');}
  await test('gate OFF and absent quiz grant expose no quiz',async p=>{
    await waitReady(p);await open(p);assert.equal(await quiz(p).count(),0);assert.deepEqual(await calls(p),[]);
  },{quiz:false});
  await test('no quiz feature',async p=>{
    await waitReady(p);await open(p);assert.equal(await quiz(p).count(),0);assert.deepEqual(await calls(p),[]);
  },{initial:{noQuiz:true}});
  await test('legacy/offline route excluded',async p=>{
    await p.waitForFunction(()=>window.__ol2.raw().includes('kg_chart_languages'));assert.equal(await quiz(p).count(),0);
  },{enabled:false,legacy:true});
  await test('no positive Chart access',async p=>{await waitBlocked(p);assert.equal(await quiz(p).count(),0);},{initial:{noChart:true}});
  for(const initial of [{quizWords:false},{ambiguousQuiz:true}]){
    await test('insufficient distinct choices',async p=>{
      await waitReady(p);await open(p);assert.equal(await start(p).isDisabled(),true);
      assert.equal(await quiz(p).getByRole('status').filter({hasText:'This lesson needs at least two distinct words for a quiz.'}).count(),1);
      assert.deepEqual(await calls(p),[]);
    },{initial});
  }
  await test('current lesson only; explicit atomic save and separate attempts',async p=>{
    await waitReady(p);await open(p);
    const target=quiz(p).getByRole('button',{name:'All',exact:true});
    await target.click();
    assert.match(await quiz(p).innerText(),/All words/);
    await start(p).click();await state(p,'answering');
    assert.equal(await lesson(p).count(),0);assert.equal(await choices(p).count(),2);
    assert.equal(await quiz(p).getByRole('heading',{name:'Word quiz · English → Japanese',exact:true}).count(),1);
    assert.ok((await choices(p).allTextContents()).every(t=>t.endsWith('ja food')));
    await complete(p);assert.deepEqual(await calls(p),[]);assert.match(await quiz(p).innerText(),/Result: 1 \/ 2/);
    await save(p).click();await state(p,'saved');
    const first=(await calls(p))[0],s=first.args.p_payload.session,a=first.args.p_payload.answers;
    assert.equal(first.id,'11000000-0000-4000-8000-000000000001');
    assert.equal(first.args.p_expected_revision,17);
    assert.deepEqual(Object.keys(first.args).sort(),['p_expected_revision','p_payload']);
    assert.equal(s.quiz_type,'english_to_native');assert.equal(s.language_code,'ja');assert.equal(s.topic_id,'food');
    assert.equal(s.total_questions,2);assert.equal(s.correct_answers,1);assert.equal('user_id' in s,false);
    assert.equal('difficulty' in s,false);assert.equal('time_spent_seconds' in s,false);
    assert.equal(new Set(a.map(x=>x.id)).size,2);assert.equal(new Set(a.map(x=>x.vocabulary_id)).size,2);
    assert.ok(a.every(x=>x.user_answer_vocabulary_id===x.selected_vocabulary_id && x.is_correct===(x.vocabulary_id===x.selected_vocabulary_id)));
    assert.ok(a.every(x=>x.answered_at>=s.created_at&&x.answered_at<=s.completed_at));
    assert.equal(first.method,'POST');assert.equal(first.cache,'no-store');assert.equal(first.credentials,'omit');assert.equal(first.redirect,'error');assert.equal(first.profile,'public');
    assert.match(first.url,/\/rest\/v1\/rpc\/kg_chart_ol1b_save_quiz$/);
    await quiz(p).getByRole('button',{name:'Done',exact:true}).click();await start(p).click();await complete(p);await save(p).click();await state(p,'saved');
    const saved=await rows(p);assert.equal(saved.length,2);assert.notEqual(saved[0].args.p_payload.session.id,saved[1].args.p_payload.session.id);
    assert.equal(new Set(saved.flatMap(x=>x.args.p_payload.answers.map(y=>y.id))).size,4);
    assert.deepEqual(saved[0].args,first.args);
  });
  for(const type of ['lost','wrong-session','wrong-count','wrong-revision','not-saved','progression','extra']){
    await test('strict receipt and exact retry: '+type,async p=>{
      await enter(p);await complete(p);await fault(p,type);await save(p).click();await state(p,'uncertain');
      assert.equal((await rows(p)).length,1);const first=(await calls(p))[0];
      await retry(p).click();await state(p,'saved');assert.deepEqual((await calls(p))[1].args,first.args);assert.equal((await rows(p)).length,1);
    });
  }
  await test('double click cannot capture duplicate answer or POST',async p=>{
    await enter(p);await choices(p).first().evaluate(b=>{b.click();b.click();});
    assert.match(await quiz(p).locator('[data-ol2-quiz-position]').innerText(),/Question 2 of 2/);
    await answer(p);await state(p,'review');await hold(p,'quiz-save');await save(p).evaluate(b=>{b.click();b.click();});
    const r=await held(p,'quiz-save');assert.equal((await calls(p)).length,1);await release(p,r);await state(p,'saved');
  });
  await test('fresh exact access refresh preserves unfinished attempt',async p=>{
    await enter(p);await answer(p);await refresh(p).click();await p.locator('[data-ol2-quiz-position]').filter({hasText:'Question 2 of 2'}).waitFor();
    assert.equal(await refresh(p).evaluate(el=>el===document.activeElement),true,'Revalidation does not steal focus back into the quiz');
    await answer(p,false);await state(p,'review');await save(p).click();await state(p,'saved');assert.equal((await rows(p)).length,1);
  });
  await test('refresh after committed lost response retains exact capture',async p=>{
    await enter(p);await complete(p);await fault(p,'lost');await save(p).click();await state(p,'uncertain');
    const first=(await calls(p))[0];await refresh(p).click();await state(p,'uncertain');await retry(p).click();await state(p,'saved');
    assert.deepEqual((await calls(p))[1].args,first.args);assert.equal((await rows(p)).length,1);
    await quiz(p).getByRole('button',{name:'Done',exact:true}).click();
    assert.equal(await route(p).getByText('Quiz save was not confirmed; it may already have been saved.',{exact:true}).count(),0);
  });
  await test('overlapping access refreshes retain only exact original capture',async p=>{
    await enter(p);await answer(p);await hold(p,'snapshot');await refresh(p).click();const r=await held(p,'snapshot');
    await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await p.locator('[data-ol2-quiz-position]').filter({hasText:'Question 2 of 2'}).waitFor();
    await release(p,r);await answer(p,false);await state(p,'review');await save(p).click();await state(p,'saved');
    assert.equal((await rows(p)).length,1);
  });
  await test('revision changes cannot rebase capture',async p=>{
    await enter(p);await complete(p);await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{revision:18}));
    await save(p).click();await route(p).getByRole('status').filter({hasText:'Quiz save not confirmed.'}).waitFor();await lesson(p).waitFor();
    assert.equal((await rows(p)).length,0);assert.equal((await calls(p)).length,1);assert.equal(await retry(p).count(),0);
  });
  await test('changed revision on refresh drops capture',async p=>{
    await enter(p);await complete(p);await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{revision:18}));
    await refresh(p).click();await lesson(p).waitFor();assert.equal(await save(p).count(),0);assert.deepEqual(await calls(p),[]);
  });
  await test('revocation blocks save',async p=>{
    await enter(p);await complete(p);await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{mode:'disabled'}));
    await save(p).click();await waitBlocked(p);assert.equal(await quiz(p).count(),0);assert.equal((await rows(p)).length,0);
  });
  await test('silent owner switch before dispatch cannot save',async p=>{
    await enter(p);await complete(p);await p.evaluate(()=>window.__ol2.silent(window.__ol2.b));
    await save(p).click();await waitBlocked(p);assert.equal((await calls(p)).length,0);
  });
  for(const transition of ['topic','language','offline','hidden','A-B-A','sign-out']){
    await test('late committed response fenced after '+transition,async p=>{
      await enter(p);await complete(p);await hold(p,'quiz-save');await save(p).click();const r=await held(p,'quiz-save');
      if(transition==='topic')await open(p,'animals');
      if(transition==='language'){await lang(p).selectOption('my');await open(p);}
      if(transition==='offline'){await p.evaluate(()=>window.__ol2.online(false));await waitBlocked(p);}
      if(transition==='hidden'){await p.evaluate(()=>window.__ol2.hidden(true));await waitBlocked(p);}
      if(transition==='A-B-A'){await p.evaluate(()=>{window.__ol2.actor(window.__ol2.b);window.__ol2.actor(window.__ol2.a);});await waitReady(p);}
      if(transition==='sign-out'){await route(p).getByRole('button',{name:'Sign out',exact:true}).click();await route(p).waitFor({state:'detached'});}
      await release(p,r);assert.equal(await quiz(p).getByText('Attempt saved.',{exact:false}).count(),0);
      assert.equal((await calls(p)).length,1);assert.equal((await rows(p)).length,1);
    },{initial:{both:true}});
  }
  await test('cancel incomplete attempt performs no write',async p=>{
    await enter(p);await answer(p);await quiz(p).getByRole('button',{name:'Cancel attempt',exact:true}).click();
    await lesson(p).waitFor();assert.deepEqual(await calls(p),[]);
  });
  await test('all prior gates coexist with quiz',async p=>{
    await enter(p);await complete(p);await save(p).click();await state(p,'saved');
    await quiz(p).getByRole('button',{name:'Done',exact:true}).click();await lesson(p).waitFor();
    assert.ok(await route(p).getByRole('button',{name:'Report a problem',exact:true}).count()>0);
    assert.ok(await route(p).getByRole('button',{name:'Show picture',exact:true}).count()>0);
  },{media:true,initial:{ratingGrant:true}});
  console.log('OL2_S4A_QUIZ_BROWSER_PASS '+count);
}
