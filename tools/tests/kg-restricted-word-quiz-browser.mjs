// Exact released six-gate App, with fictional accounts, records and media only.
import assert from 'node:assert/strict';

export async function runRestrictedWordQuizTests(h){
  const {scenario,route,lesson,refresh,waitReady,waitBlocked,open,hold,held,release,loadAudio,audio,img,urls,fetches}=h;
  const quiz=p=>route(p).locator('[data-ol2-word-quiz]');
  const state=(p,value)=>route(p).locator('[data-ol2-quiz-state="'+value+'"]').waitFor();
  const start=p=>quiz(p).getByRole('button',{name:'Start word quiz',exact:true});
  const question=p=>quiz(p).locator('[data-ol2-quiz-question-heading]');
  const result=p=>quiz(p).locator('[data-ol2-quiz-score]');
  const choices=p=>quiz(p).locator('[data-ol2-quiz-choice]');
  const save=p=>quiz(p).getByRole('button',{name:'Save attempt',exact:true});
  const retry=p=>quiz(p).getByRole('button',{name:'Retry exact attempt',exact:true});
  const prefs=p=>route(p).getByRole('region',{name:'Audio preferences',exact:true});
  const voice=p=>prefs(p).getByRole('combobox',{name:/^Preferred voice/});
  const report=p=>route(p).getByRole('region',{name:'Word report',exact:true});
  const reportButton=p=>route(p).getByRole('button',{name:'Report a problem',exact:true}).first();
  const calls=p=>p.evaluate(()=>window.__ol2Quiz.calls());
  const rows=p=>p.evaluate(()=>window.__ol2Quiz.rows());
  const preferenceRecord=p=>p.evaluate(()=>window.__ol2AudioPrefs.record(window.__ol2.a));
  const focused=async locator=>assert.equal(await locator.evaluate(el=>el===document.activeElement),true,'Focus stays in the deliberate quiz flow');
  async function target(locator,label){
    const box=await locator.boundingBox();
    assert.ok(box&&box.width>=44&&box.height>=44,label+' has a 44px touch target');
  }
  async function forbidden(p){
    assert.equal(await route(p).getByRole('button',{name:'Open rating',exact:true}).count(),0);
    assert.equal(await route(p).getByRole('button',{name:'Start picture quiz',exact:true}).count(),0);
    assert.equal(await route(p).locator('[data-ol2-quiz-picture]').count(),0);
    assert.deepEqual(await p.evaluate(()=>window.__ol2Ratings.calls()),[],'No rating read or write');
    assert.deepEqual(await p.evaluate(()=>window.__ol2Flags.calls()),[],'Quiz actions do not submit a report');
    assert.ok((await p.evaluate(()=>window.__ol2AudioPrefs.calls())).every(c=>c.args.p_kind==='audio'&&
      c.args.p_language===null&&c.args.p_vocabulary===null),'Only the existing audio preference projection is used');
    assert.ok((await calls(p)).every(c=>c.args.p_payload.session.quiz_type==='english_to_native'&&
      !('difficulty' in c.args.p_payload.session)&&!('time_spent_seconds' in c.args.p_payload.session)),
      'Only non-timed English-to-target-language practice is saved');
    assert.ok((await rows(p)).every(r=>r.ack.progression_evidence===false),'Saved attempts confer no progression evidence');
  }
  const prefsReady=p=>route(p).locator('[data-ol2-audio-prefs-state="ready"]').waitFor();
  async function expandPrefs(p){
    const disclosure=route(p).locator('[data-ol2-audio-settings]');
    if(!await disclosure.evaluate(el=>el.open))await route(p).locator('[data-ol2-audio-summary]').click();
    await voice(p).waitFor();
  }
  async function ready(p){await waitReady(p);await open(p);await prefsReady(p);}
  async function enter(p){await ready(p);await start(p).click();await state(p,'answering');}
  async function complete(p){
    for(let i=0;i<2;++i){await choices(p).first().click();}
    await state(p,'review');
  }
  let count=0;
  async function test(name,run,options={}){
    await scenario('released word quiz '+name,run,{studyControls:true,...options,
      initial:{quizWords:true,reportHint:'generated',...options.initial}});
    ++count;
  }

  for(const viewport of [{width:390,height:844},{width:1360,height:900}]){
    await test('keyboard, touch and study controls at '+viewport.width+'px',async p=>{
      await ready(p);
      assert.equal(await quiz(p).getByRole('heading',{name:'Word quiz · English → Marathi',exact:true}).count(),1);
      await target(start(p),'Start quiz');
      await expandPrefs(p);await voice(p).selectOption('m');
      await prefs(p).getByRole('button',{name:'Save audio preferences',exact:true}).click();
      await prefs(p).getByRole('status').filter({hasText:'Audio preferences saved'}).waitFor();
      const savedPreferences=await preferenceRecord(p);
      await route(p).getByRole('button',{name:'Show picture',exact:true}).first().click();
      await img(p).waitFor();
      await loadAudio(p,p=>route(p).locator('[data-ol2-preferred-play]').first());
      const priorAudio=await audio(p).elementHandle(),mediaCount=(await fetches(p)).length;
      await reportButton(p).click();
      await report(p).getByLabel('Notes (optional)',{exact:true}).fill('Retain this unsent report while practising');

      await start(p).focus();await p.keyboard.press('Enter');await state(p,'answering');
      await focused(question(p));
      assert.equal(await lesson(p).count(),0,'Study answers and report editor are hidden during the quiz');
      assert.equal(await report(p).count(),0);
      assert.equal(await audio(p).count(),0);assert.equal(await img(p).count(),0);
      assert.equal(await priorAudio.evaluate(el=>el.paused&&!el.hasAttribute('src')),true);
      assert.equal((await urls(p)).live.length,0);
      assert.equal(await quiz(p).locator('[data-ol2-quiz-position]').getAttribute('aria-live'),'polite');
      for(let i=0;i<2;++i){
        assert.equal(await choices(p).count(),2);
        for(const choice of await choices(p).all())await target(choice,'Answer choice');
        await p.keyboard.press('Tab');await focused(choices(p).first());
        assert.notEqual(await choices(p).first().evaluate(el=>getComputedStyle(el).boxShadow),'none','Keyboard focus is visible');
        await p.keyboard.press(i===0?'Enter':'Space');
        if(i===0){
          await p.locator('[data-ol2-quiz-position]').filter({hasText:'Question 2 of 2'}).waitFor();
          await focused(question(p));
        }
      }
      await state(p,'review');await focused(result(p));await target(save(p),'Save attempt');
      await p.keyboard.press('Tab');await focused(save(p));await p.keyboard.press('Enter');await state(p,'saved');
      await focused(result(p));
      const done=quiz(p).getByRole('button',{name:'Done',exact:true});await target(done,'Done');
      await p.keyboard.press('Tab');await focused(done);await p.keyboard.press('Enter');await state(p,'idle');
      await focused(start(p));
      const saved=(await rows(p));assert.equal(saved.length,1);assert.equal((await calls(p)).length,1);
      assert.equal(saved[0].args.p_payload.session.language_code,'mr');
      assert.equal(saved[0].args.p_payload.session.topic_id,'food');
      assert.equal(saved[0].args.p_payload.session.total_questions,2);
      assert.equal(new Set(saved[0].args.p_payload.answers.map(a=>a.vocabulary_id)).size,2);
      assert.deepEqual(await preferenceRecord(p),savedPreferences);assert.equal(await voice(p).inputValue(),'m');
      assert.equal(await report(p).locator('[data-ol2-flag-notes]').inputValue(),'Retain this unsent report while practising');
      assert.equal((await fetches(p)).length,mediaCount,'Finishing a quiz does not restart media');
      await report(p).getByRole('button',{name:'Cancel report',exact:true}).click();
      await start(p).click();await state(p,'answering');
      const cancel=quiz(p).getByRole('button',{name:'Cancel attempt',exact:true});await target(cancel,'Cancel attempt');
      await cancel.click();await state(p,'idle');await focused(start(p));
      assert.equal((await calls(p)).length,1,'Cancelling another attempt sends no new save');
      await forbidden(p);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Released quiz fits the viewport');
    },{viewport});
  }

  await test('Chart-only profile retains study controls without quiz access',async p=>{
    await ready(p);assert.equal(await quiz(p).count(),0);assert.equal(await start(p).count(),0);
    assert.ok(await reportButton(p).isVisible());
    assert.ok(await route(p).locator('[data-ol2-audio-summary]').isVisible());
    await expandPrefs(p);assert.ok(await voice(p).isVisible());
    assert.equal(await route(p).getByRole('navigation',{name:'Lesson navigation',exact:true}).count(),1);
    assert.deepEqual(await calls(p),[]);await forbidden(p);
  },{initial:{noQuiz:true}});

  await test('lost acknowledgement survives exact refresh and retries one capture',async p=>{
    await enter(p);await complete(p);
    await p.evaluate(()=>window.__ol2Quiz.fault('lost'));await save(p).click();await state(p,'uncertain');
    assert.equal((await rows(p)).length,1);const first=(await calls(p))[0];
    await refresh(p).focus();await refresh(p).click();await state(p,'uncertain');
    await focused(refresh(p));
    assert.equal((await calls(p)).length,1,'An access refresh does not resubmit the capture');
    await target(retry(p),'Retry exact attempt');await retry(p).focus();await p.keyboard.press('Enter');await state(p,'saved');
    assert.deepEqual((await calls(p))[1].args,first.args);assert.equal((await rows(p)).length,1);
    await quiz(p).getByRole('button',{name:'Done',exact:true}).click();await focused(start(p));
    await forbidden(p);
  });

  for(const transition of ['next lesson','hidden','offline']){
    await test('late saved response cannot reopen an attempt after '+transition,async p=>{
      await enter(p);await complete(p);await hold(p,'quiz-save');await save(p).click();
      const pending=await held(p,'quiz-save');
      if(transition==='next lesson'){
        await route(p).getByRole('button',{name:'Next lesson',exact:true}).click();
        await p.waitForFunction(()=>document.querySelector('#ol2-chart-topic')?.value==='animals');await lesson(p).waitFor();
      }else{
        await p.evaluate(t=>t==='hidden'?window.__ol2.hidden(true):window.__ol2.online(false),transition);await waitBlocked(p);
      }
      await release(p,pending);
      assert.equal(await quiz(p).getByText('Attempt saved.',{exact:false}).count(),0);
      assert.equal((await calls(p)).length,1);assert.equal((await rows(p)).length,1);
      if(transition!=='next lesson'){
        await p.evaluate(t=>t==='hidden'?window.__ol2.hidden(false):window.__ol2.online(true),transition);
        await waitReady(p);await lesson(p).waitFor();
      }
      await state(p,'idle');assert.equal(await retry(p).count(),0);
      assert.equal((await calls(p)).length,1,'Returning to the lesson cannot replay an abandoned save');
      assert.equal((await urls(p)).live.length,0);await forbidden(p);
    });
  }

  await test('withdrawing quiz.words preserves Chart and drops the unsaved attempt',async p=>{
    await enter(p);await choices(p).first().click();
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{features:['chart'],revision:18}));
    await refresh(p).click();await lesson(p).waitFor();await prefsReady(p);
    assert.equal(await quiz(p).count(),0);assert.equal(await save(p).count(),0);
    assert.ok(await reportButton(p).isVisible());assert.deepEqual(await calls(p),[]);await forbidden(p);
  });

  await test('larger lesson samples ten distinct questions with four scoped choices',async p=>{
    await ready(p);
    const expected=await p.evaluate(()=>window.__ol2Quiz.largeWords('mr','food'));
    const foreign=new Set((await p.evaluate(()=>window.__ol2Quiz.largeWords('mr','animals'))).map(w=>w.id));
    const allowed=new Map(expected.map(w=>[w.id,w])),seen=[];
    await start(p).click();await state(p,'answering');
    for(let i=0;i<10;++i){
      const prompt=await quiz(p).locator('[data-ol2-quiz-prompt]').innerText();
      const word=expected.find(w=>w.english_text===prompt);assert.ok(word,'Question belongs to the exact current lesson');seen.push(word.id);
      assert.match(await quiz(p).locator('[data-ol2-quiz-position]').innerText(),new RegExp('Question '+(i+1)+' of 10'));
      const choiceRows=await choices(p).evaluateAll(elements=>elements.map(el=>({id:el.dataset.ol2QuizChoice,text:el.textContent})));
      assert.equal(choiceRows.length,4);assert.equal(new Set(choiceRows.map(c=>c.id)).size,4);
      assert.equal(choiceRows.filter(c=>c.id===word.id).length,1);
      assert.ok(choiceRows.every(c=>allowed.has(c.id)&&allowed.get(c.id).native_text===c.text&&!foreign.has(c.id)),
        'Each distractor is a distinct current-lesson word');
      await quiz(p).locator('[data-ol2-quiz-choice="'+word.id+'"]').click();
    }
    await state(p,'review');assert.equal(new Set(seen).size,10);assert.deepEqual(await calls(p),[]);
    assert.match(await result(p).innerText(),/Result: 10 \/ 10/);await save(p).click();await state(p,'saved');
    const saved=(await rows(p))[0];assert.equal(saved.args.p_payload.session.total_questions,10);
    assert.equal(new Set(saved.args.p_payload.answers.map(a=>a.vocabulary_id)).size,10);
    assert.ok(saved.args.p_payload.answers.every(a=>allowed.has(a.vocabulary_id)&&a.is_correct));
    await forbidden(p);
  },{initial:{largeQuiz:true}});
  console.log('KG_RESTRICTED_WORD_QUIZ_BROWSER_PASS '+count);
}
