import assert from 'node:assert/strict';

export async function runRestrictedCardsUiTests(h){
  const {scenario,route,lesson,lang,topic,waitReady,waitBlocked,urls,fetches}=h;
  const tab=p=>route(p).getByRole('button',{name:'Cards',exact:true});
  const deck=p=>route(p).locator('[data-ol2-lesson-cards]');
  const face=p=>deck(p).locator('[data-ol2-card-face]');
  const choose=async(p,id='food')=>{
    await topic(p).selectOption(id);
    await face(p).waitFor();
  };
  const opts={cardsUi:true,initial:{noQuiz:true,cardsGrant:true,quizWords:true}};
  for(const [label,options] of [
    ['source gate off with grant',{cardsOffUi:true,initial:{noQuiz:true,cardsGrant:true}}],
    ['gate on without grant',{cardsUi:true,initial:{noQuiz:true}}]
  ])await scenario('Cards absent: '+label,async p=>{
    await waitReady(p);
    assert.equal(await tab(p).count(),0);
    assert.equal(await deck(p).count(),0);
    assert.equal(await p.evaluate(()=>performance.getEntriesByType('resource').some(e=>e.name.includes('/js/kg-ol2-card-practice.mjs'))),false);
  },options);
  for(const viewport of [{width:390,height:844},{width:1360,height:900}]){
    await scenario('original Cards tab, directions and assigned navigation '+viewport.width,async p=>{
      await waitReady(p);await tab(p).click();await choose(p);
      assert.equal(await lesson(p).count(),0);
      assert.equal(await route(p).getByRole('button',{name:'Progress',exact:true}).count(),0);
      assert.deepEqual(await topic(p).locator('option').evaluateAll(xs=>xs.map(x=>x.value)),['','food','animals']);
      assert.match(await face(p).innerText(),/Word ja food/);
      assert.doesNotMatch(await face(p).innerText(),/Meaning ja food/);
      await face(p).click();assert.match(await face(p).innerText(),/Meaning ja food/);
      assert.doesNotMatch(await face(p).innerText(),/Word ja food/);
      await deck(p).getByRole('button',{name:'Next card',exact:true}).click();
      assert.match(await face(p).innerText(),/Second word ja food/);
      assert.equal(await deck(p).getByRole('button',{name:'Next card',exact:true}).isDisabled(),true);
      await deck(p).getByRole('button',{name:'Previous card',exact:true}).click();
      assert.match(await face(p).innerText(),/Word ja food/);
      await deck(p).getByRole('combobox',{name:'Practice direction'}).selectOption('english-to-native');
      await deck(p).getByRole('button',{name:'Reveal answer',exact:true}).waitFor();
      await p.waitForFunction(()=>document.querySelector('[data-ol2-card-face]')?.textContent.includes('Meaning ja food'));
      await face(p).click();assert.match(await face(p).innerText(),/Word ja food/);
      await deck(p).getByRole('button',{name:'Restart cards',exact:true}).click();
      assert.match(await face(p).innerText(),/Meaning ja food/);
      await choose(p,'animals');
      assert.match(await face(p).innerText(),/Word ja animals/);
      assert.doesNotMatch(await face(p).innerText(),/food/);
      assert.equal((await fetches(p)).length,0,'Cards do not request protected media');
      assert.equal((await urls(p)).live.length,0);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await route(p).getByRole('button',{name:'Chart',exact:true}).click();
      await lesson(p).waitFor();assert.equal(await deck(p).count(),0);
    },{...opts,viewport});
  }
  await scenario('released Cards and Word quiz grants coexist without retained card state',async p=>{
    await waitReady(p);
    await tab(p).click();await choose(p);await face(p).click();
    assert.match(await face(p).innerText(),/Meaning ja food/);
    await route(p).getByRole('button',{name:'Quiz',exact:true}).click();
    assert.equal(await deck(p).count(),0);
    await tab(p).click();await face(p).waitFor();
    assert.match(await face(p).innerText(),/Word ja food/);
    assert.doesNotMatch(await face(p).innerText(),/Meaning ja food/);
  },{cardsUi:true,initial:{cardsGrant:true,quizWords:true}});
  await scenario('Cards denied after revised grant',async p=>{
    await waitReady(p);await tab(p).click();await choose(p);
    await face(p).click();
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{revision:18,features:['chart']}));
    await route(p).getByRole('button',{name:'Account',exact:true}).click();
    await route(p).getByRole('button',{name:'Refresh access',exact:true}).filter({visible:true}).click();
    await tab(p).waitFor({state:'detached'});
    await waitReady(p);assert.equal(await deck(p).count(),0);
  },opts);
  await scenario('Cards discarded on offline and freshly verified reconnect',async p=>{
    await waitReady(p);await tab(p).click();await choose(p);await face(p).click();
    await p.evaluate(()=>window.__ol2.online(false));await waitBlocked(p);
    assert.equal(await deck(p).count(),0);assert.equal(await tab(p).count(),0);
    await p.evaluate(()=>window.__ol2.online(true));await waitReady(p);
    await tab(p).click();await face(p).waitFor();
    assert.match(await face(p).innerText(),/Word ja food/);
    assert.doesNotMatch(await face(p).innerText(),/Meaning ja food/);
  },opts);
  await scenario('Cards discarded on account change',async p=>{
    await waitReady(p);await tab(p).click();await choose(p);await face(p).click();
    await p.evaluate(()=>window.__ol2.actor(window.__ol2.b));
    await p.waitForFunction(()=>document.querySelector('#ol2-chart-language')?.value==='my');
    assert.equal(await deck(p).count(),0);assert.equal(await tab(p).count(),0);
  },opts);
  console.log('KG_RESTRICTED_CARDS_UI_BROWSER_PASS');
}
