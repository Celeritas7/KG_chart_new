// The actual released HTML, not the historical interaction fixture.
import assert from 'node:assert/strict';

export async function runSharedChartUiTests(h){
  const {scenario,route,lesson,lang,topic,waitReady,waitBlocked,open,hold,held,release,urls,proofs,fetches,fault}=h;
  const settings=p=>route(p).getByRole('button',{name:'Settings',exact:true});
  const dialog=p=>route(p).locator('dialog[aria-label="Settings"]');
  const cards=p=>lesson(p).locator('article[data-ol2-word-media]');
  const pictures=p=>cards(p).locator('img');
  const speaker=p=>cards(p).first().locator('[data-ol2-preferred-play]');
  const audio=p=>cards(p).first().locator('audio');
  const flags=p=>route(p).getByRole('button',{name:/^🚩 Flag Mode$/});
  const showSettings=async p=>{await settings(p).click();await dialog(p).waitFor({state:'visible'});};
  const hideSettings=async p=>{await dialog(p).getByRole('button',{name:'Close settings',exact:true}).click();await dialog(p).waitFor({state:'hidden'});};
  const readyPictures=async(p,n)=>{
    await cards(p).last().scrollIntoViewIfNeeded();
    await p.waitForFunction(count=>[...document.querySelectorAll('[data-ol2-chart-lesson] article[data-ol2-word-media] img')]
      .filter(i=>i.complete&&i.naturalWidth===1).length===count,n);
  };
  const initial={noQuiz:true,quizWords:true,pictureWords:true};
  for(const viewport of [{width:390,height:844},{width:1360,height:900}]){
    await scenario('actual shared Chart, settings and automatic pictures at '+viewport.width+'px',async p=>{
      await waitReady(p);await open(p);await readyPictures(p,2);
      const head=route(p).locator('header');
      assert.match(await head.getAttribute('class'),/bg-gradient-to-r from-jade-700 to-jade-800/);
      assert.equal(await head.locator('img.w-20.h-20').count(),1);
      assert.equal(await head.getByText('Multi-language learning',{exact:true}).count(),1);
      assert.equal(await head.getByRole('button',{name:'Chart',exact:true}).count(),1);
      assert.equal(await head.getByRole('button',{name:'Quiz',exact:true}).count(),0);
      assert.equal(await head.getByRole('button',{name:'Cards',exact:true}).count(),0);
      assert.equal(await head.getByRole('button',{name:'Progress',exact:true}).count(),0);
      assert.equal(await route(p).locator('a[href="./kg-chart-admin.html"]').count(),0);
      assert.deepEqual(await lang(p).locator('option').evaluateAll(xs=>xs.map(x=>x.value)),['ja']);
      assert.deepEqual(await topic(p).locator('option').evaluateAll(xs=>xs.map(x=>x.value)),['','food','animals']);
      assert.equal(await lesson(p).locator('.grid.md\\:grid-cols-4').count()>0,true,'Original four-part topic banner');
      assert.equal(await dialog(p).isVisible(),false);
      assert.equal(await route(p).locator('main [data-ol2-audio-prefs]').count(),0);
      assert.equal(await route(p).locator('main [data-ol2-learning-path]').count(),0);
      assert.equal(await cards(p).count(),2);
      assert.equal(await cards(p).locator('[data-chart-word-visual]').count(),2);
      assert.equal(await cards(p).locator('[data-chart-word-text]').count(),2);
      assert.equal(await cards(p).locator('[data-ol2-preferred-play]').count(),2);
      assert.equal(await cards(p).getByRole('button',{name:'Report a problem',exact:true}).count(),0);
      assert.equal(await cards(p).getByRole('button',{name:'Other voice',exact:true}).count(),0);
      assert.equal((await fetches(p)).filter(f=>f.body.kind==='image').length,2);
      assert.equal((await fetches(p)).filter(f=>f.body.kind==='audio').length,0);
      assert.ok((await fetches(p)).every(f=>f.body.permission_revision===17&&f.body.language_code==='ja'&&f.body.topic_id==='food'&&f.hasSignal));
      assert.equal((await urls(p)).live.length,2);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await showSettings(p);
      await dialog(p).locator('[data-ol2-audio-prefs-state="ready"]').waitFor();
      await dialog(p).locator('[data-ol2-preferred-voice]').selectOption('m');
      await dialog(p).getByRole('button',{name:'Save audio preferences',exact:true}).click();
      await dialog(p).getByText('Saved: Male voice · Sound on',{exact:true}).waitFor();
      assert.equal(await p.evaluate(()=>window.__ol2AudioPrefs.record(window.__ol2.a).voice),'m');
      await hideSettings(p);
      assert.equal(await dialog(p).isVisible(),false);
      assert.equal((await fetches(p)).filter(f=>f.body.kind==='audio').length,0);
      await speaker(p).click();
      await audio(p).waitFor({state:'attached'});
      assert.equal((await fetches(p)).filter(f=>f.body.kind==='audio').at(-1).body.voice,'m');
      assert.equal(await pictures(p).count(),2);
      await flags(p).click();
      assert.equal(await pictures(p).count(),2,'Flag mode does not discard verified pictures');
      assert.equal(await audio(p).count(),0,'Flag mode stops playback');
      await cards(p).first().click();
      const form=route(p).getByRole('region',{name:'Word report',exact:true});
      await form.waitFor();
      await form.locator('[data-ol2-flag-reason]').selectOption('wrong_word');
      await form.locator('[data-ol2-flag-notes]').fill('Synthetic shared UI report');
      await form.getByRole('button',{name:'Submit report',exact:true}).click();
      await form.getByText('Report received. Thank you.',{exact:true}).waitFor();
      assert.equal(await p.evaluate(()=>window.__ol2Flags.receiptCount()),1);
      await form.getByRole('button',{name:'Done',exact:true}).click();
      await route(p).getByRole('button',{name:/Exit Flag Mode/}).click();
      await cards(p).first().locator('[data-chart-word-text]').click();
      const detail=route(p).getByRole('dialog',{name:'Word details',exact:true});
      await detail.waitFor();
      assert.equal(await detail.locator('img').count(),1);
      assert.equal(await detail.getByRole('button',{name:/Edit|Save|Add/}).count(),0);
      await detail.getByRole('button',{name:'Close',exact:true}).click();
      await detail.waitFor({state:'detached'});
    },{sharedUi:true,initial,viewport});
  }

  await scenario('actual shared Chart colour cards need no image request',async p=>{
    await waitReady(p);await open(p,'colours');
    assert.equal(await lesson(p).locator('[data-ol2-colour-swatch]').count(),1);
    assert.equal(await pictures(p).count(),0);
    assert.deepEqual(await fetches(p),[]);
    assert.deepEqual(await proofs(p),[]);
  },{sharedUi:true,initial:{noQuiz:true,colours:true}});

  await scenario('actual shared Chart shows quiz only in its granted original tab',async p=>{
    await waitReady(p);await open(p);await readyPictures(p,2);
    assert.equal(await route(p).locator('[data-ol2-word-quiz]').count(),0);
    await route(p).getByRole('button',{name:'Quiz',exact:true}).click();
    const q=route(p).locator('[data-ol2-word-quiz]');
    await q.waitFor();assert.equal(await lesson(p).count(),0);
    assert.equal((await urls(p)).live.length,0);
    await q.getByRole('button',{name:'All',exact:true}).click();
    assert.match(await q.innerText(),/All words/);
    await q.getByRole('heading',{name:'Quiz Mode',exact:true}).waitFor();
    const english=q.getByRole('button',{name:/English → Native/});
    const picture=q.getByRole('button',{name:/Image → Native/});
    assert.equal(await english.getAttribute('aria-pressed'),'true');
    assert.equal(await picture.count(),0,'The released picture gate is closed');
    await q.getByRole('button',{name:'Start Quiz (2 words)',exact:true}).click();
    assert.equal(await q.getByText('1 / 2',{exact:true}).count(),1);
    for(let i=0;i<2;i++){
      await q.locator('[data-ol2-quiz-choice]').first().click();
      await q.getByText(/✅ Correct!|❌ Wrong!/).waitFor();
      const next=q.getByRole('button',{name:i===0?/Next Question/:/See Results/});
      assert.equal(await next.evaluate(button=>button===document.activeElement),true);
      await next.press('Enter');
    }
    const summary=q.locator('[data-ol2-quiz-score]');
    await summary.getByText('Quiz Completed!',{exact:true}).waitFor();
    const scoreText=await summary.getByText(/^\d+\/2$/).innerText();
    const correct=Number(scoreText.split('/')[0]);
    assert.equal(await summary.getByText((correct*50)+'% Correct',{exact:true}).count(),1);
    await q.getByRole('button',{name:'Save attempt',exact:true}).click();
    await q.getByText('Attempt saved. Each new attempt is saved separately.',{exact:true}).waitFor();
    assert.equal(await p.evaluate(()=>window.__ol2Quiz.rows().length),1);
    await q.getByRole('button',{name:'Done',exact:true}).click();
    await route(p).getByRole('button',{name:'Chart',exact:true}).click();
    await lesson(p).waitFor();await readyPictures(p,2);
  },{sharedUi:true,initial:{quizWords:true,pictureWords:true},viewport:{width:1360,height:900}});

  await scenario('actual shared Chart missing picture is a simple retry placeholder',async p=>{
    await waitReady(p);await fault(p,'proof','missing');await open(p);
    await cards(p).first().locator('[data-ol2-media-state="unavailable"]').waitFor();
    assert.equal(await cards(p).first().locator('img').count(),0);
    assert.equal(await cards(p).first().locator('[data-chart-word-text]').count(),1);
    await cards(p).first().getByRole('button',{name:'Retry picture',exact:true}).click();
    await readyPictures(p,1);
  },{sharedUi:true,initial:{noQuiz:true}});

  for(const transition of ['offline','revocation','account']){
    await scenario('actual shared Chart fences automatic picture responses on '+transition,async p=>{
      await waitReady(p);await hold(p,'binary');await hold(p,'binary');await open(p);
      await p.waitForFunction(()=>window.__ol2.waiting().filter(x=>x.kind==='binary').length===2);
      const rows=await p.evaluate(()=>window.__ol2.waiting().filter(x=>x.kind==='binary'));
      assert.equal((await fetches(p)).length,2);
      if(transition==='offline'){await p.evaluate(()=>window.__ol2.online(false));await waitBlocked(p);}
      if(transition==='revocation')await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{mode:'disabled'}));
      if(transition==='account'){
        await p.evaluate(()=>window.__ol2.actor(window.__ol2.b));
        await p.waitForFunction(()=>document.querySelector('#ol2-chart-language')?.value==='my');
      }
      for(const row of rows)await release(p,row);
      if(transition==='revocation')await waitBlocked(p);
      assert.equal(await pictures(p).count(),0);
      assert.equal((await urls(p)).live.length,0);
      assert.equal((await urls(p)).created.length,0);
    },{sharedUi:true,initial,viewport:{width:1360,height:900}});
  }
  await scenario('original autoplay controls use verified audio and reuse the same clip for repetitions',async p=>{
    await waitReady(p);await open(p);await readyPictures(p,2);
    assert.equal((await fetches(p)).filter(f=>f.body.kind==='audio').length,0);
    await lesson(p).getByRole('button',{name:/Auto-play/}).click();
    await route(p).getByRole('button',{name:/Slow/}).click();
    await p.waitForFunction(()=>window.__ol2AutoPlayed.length>=3);
    const played=await p.evaluate(()=>window.__ol2AutoPlayed.slice(0,3));
    assert.match(played[0].src,/^blob:/);
    assert.equal(played[0].src,played[1].src,'Repeat reuses the verified clip');
    assert.notEqual(played[1].src,played[2].src,'Next word has its own verified clip');
    assert.equal(played[2].rate,0.7);
    const requests=(await fetches(p)).filter(f=>f.body.kind==='audio');
    assert.equal(requests.length,2);
    assert.ok(requests.every(f=>f.body.permission_revision===17&&f.body.language_code==='ja'&&f.body.topic_id==='food'&&f.hasSignal));
    await route(p).getByTitle('Stop auto-play',{exact:true}).click();
    await p.waitForFunction(()=>window.__ol2AutoNodes.every(el=>el.paused&&!el.hasAttribute('src')));
    const stopped=await p.evaluate(()=>window.__ol2AutoPlayed.length);
    await p.waitForTimeout(1400);
    assert.equal(await p.evaluate(()=>window.__ol2AutoPlayed.length),stopped);
    assert.equal((await urls(p)).live.length,2,'Only verified pictures remain');
  },{sharedUi:true,initial:{...initial,observeAutoplay:true}});
  await scenario('original explicit play remains available when automatic audio is off',async p=>{
    await waitReady(p);await open(p);await readyPictures(p,2);
    assert.equal((await fetches(p)).filter(f=>f.body.kind==='audio').length,0);
    await cards(p).first().locator('[data-chart-word-text]').click();
    const detail=route(p).getByRole('dialog',{name:'Word details',exact:true});
    await detail.waitFor();
    await detail.locator('[data-ol2-slow-play]').click();
    await p.waitForFunction(()=>document.querySelector('article[data-ol2-word-media] audio')?.playbackRate===0.7);
    assert.equal((await fetches(p)).filter(f=>f.body.kind==='audio').at(-1).body.voice,'m');
    await detail.getByRole('button',{name:'Close',exact:true}).click();
  },{sharedUi:true,initial:{...initial,audioPrefSeed:{voice:'m',muted:true}}});
  await scenario('autoplay binary completion after going offline cannot play',async p=>{
    await waitReady(p);await open(p);await readyPictures(p,2);
    await hold(p,'binary');await lesson(p).getByRole('button',{name:/Auto-play/}).click();
    const row=await held(p,'binary');
    await p.evaluate(()=>window.__ol2.online(false));await waitBlocked(p);
    await release(p,row);
    assert.equal((await urls(p)).live.length,0);
    assert.equal(await p.evaluate(()=>window.__ol2AutoPlayed.length),0);
  },{sharedUi:true,initial:{...initial,observeAutoplay:true}});
  console.log('KG_RESTRICTED_SHARED_UI_BROWSER_PASS');
}
