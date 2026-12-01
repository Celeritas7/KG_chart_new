// OL-2-P1: reuse the actual-App M2 browser fixture, not a standalone mock component.
import assert from 'node:assert/strict';
export async function runAssignedPathTests(h){
  const {scenario,route,lesson,lang,topic,refresh,calls,waitReady,waitBlocked,waitChecking,
    open,hold,held,release,show,loadAudio,audio,img,urls,proofs,fetches}=h;
  const path=p=>route(p).locator('[data-ol2-learning-path]');
  const pos=p=>path(p).locator('[data-ol2-path-position]');
  const prev=p=>path(p).getByRole('button',{name:'Previous lesson',exact:true});
  const next=p=>path(p).getByRole('button',{name:'Next lesson',exact:true});
  const start=p=>path(p).getByRole('button',{name:'Start first lesson',exact:true});
  const run=(name,fn,options={})=>scenario('P1 '+name,fn,{path:true,media:false,...options});
  let count=0;
  async function test(...args){await run(...args);++count;}
  const select=async(p,id)=>{
    await p.waitForFunction(expected=>document.querySelector('#ol2-chart-topic')?.value===expected,id);
    await lesson(p).waitFor();
  };
  const scope=async(p,expected)=>{
    const rows=(await calls(p)).filter(x=>x.name.endsWith('_topic'));
    assert.deepEqual(rows.at(-1)?.args,expected);
  };
  await test('gate OFF preserves text-only reader with no navigation controls',async p=>{
    await waitReady(p);await open(p);assert.equal(await path(p).count(),0);
    assert.deepEqual(await proofs(p),[]);assert.deepEqual(await fetches(p),[]);
  },{path:false});
  await test('path gate ON cannot open Chart when Chart gate is OFF',async p=>{
    await p.waitForFunction(()=>window.__ol2.raw().includes('kg_chart_languages'));
    assert.equal(await route(p).count(),0);
  },{enabled:false,legacy:true});
  await test('path gate ON cannot mount in offline runtime',async p=>{
    await p.waitForFunction(()=>window.__ol2.raw().includes('kg_chart_languages'));
    assert.equal(await route(p).count(),0);
  },{initial:{offlineAdapter:true},legacy:true});
  await test('verified legacy user never gets the managed path',async p=>{
    await p.waitForFunction(()=>window.__ol2.raw().includes('kg_chart_languages'));
    assert.equal(await route(p).count(),0);
  },{initial:{legacy:true},legacy:true});
  await test('catalog order, boundaries, direct selection, and exact topic reads',async p=>{
    await waitReady(p);
    assert.equal(await pos(p).innerText(),'2 assigned lessons');
    assert.equal(await prev(p).isDisabled(),true);
    assert.equal(await lesson(p).count(),0);
    await start(p).click();await select(p,'food');
    assert.equal(await pos(p).innerText(),'Selected lesson 1 of 2');
    assert.equal(await prev(p).isDisabled(),true);
    await scope(p,{p_expected_revision:17,p_language:'ja',p_topic:'food'});
    await next(p).click();await select(p,'animals');
    assert.equal(await pos(p).innerText(),'Selected lesson 2 of 2');
    assert.equal(await next(p).isDisabled(),true);
    await scope(p,{p_expected_revision:17,p_language:'ja',p_topic:'animals'});
    await prev(p).click();await select(p,'food');
    await open(p,'animals');assert.equal(await pos(p).innerText(),'Selected lesson 2 of 2');
    assert.match(await path(p).innerText(),/Position is not saved progress/);
    assert.equal(await path(p).locator('progress,[role="progressbar"]').count(),0);
    assert.deepEqual(await proofs(p),[]);assert.deepEqual(await fetches(p),[]);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile overflow');
  });
  await test('one topic in second language, no cross-language adjacent lesson',async p=>{
    await waitReady(p);await start(p).click();await select(p,'food');
    await lang(p).selectOption('my');assert.equal(await lesson(p).count(),0);
    assert.equal(await pos(p).innerText(),'1 assigned lesson');
    await start(p).click();await select(p,'food');
    assert.equal(await pos(p).innerText(),'Selected lesson 1 of 1');
    assert.equal(await prev(p).isDisabled(),true);assert.equal(await next(p).isDisabled(),true);
    await scope(p,{p_expected_revision:17,p_language:'my',p_topic:'food'});
  },{initial:{both:true}});
  await test('empty catalog has no synthetic first topic or path',async p=>{
    await waitReady(p);assert.equal(await path(p).count(),0);assert.equal(await lesson(p).count(),0);
    assert.equal((await calls(p)).filter(x=>x.name.endsWith('_topic')).length,0);
  },{initial:{empty:true}});
  await test('language without Chart grant exposes no path',async p=>{
    await waitBlocked(p);assert.equal(await path(p).count(),0);
  },{initial:{noChart:true}});
  await test('held next read is superseded by language switch',async p=>{
    await waitReady(p);await start(p).click();await select(p,'food');
    await hold(p,'topic');await next(p).click();const pending=await held(p,'topic');
    assert.equal(await lesson(p).count(),0);assert.equal(await prev(p).isDisabled(),true);
    await lang(p).selectOption('my');await release(p,pending);assert.equal(await lesson(p).count(),0);
    await start(p).click();await select(p,'food');
    assert.match(await lesson(p).innerText(),/Word my food/);
    assert.equal(await pos(p).innerText(),'Selected lesson 1 of 1');
  },{initial:{both:true}});
  await test('revision refresh uses newly authorized order and removes denied topic',async p=>{
    await waitReady(p);await start(p).click();await select(p,'food');
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{revision:18,topics:[['ja','animals']]}));
    await hold(p,'catalog');await refresh(p).click();const row=await held(p,'catalog');await waitChecking(p);
    assert.equal(await path(p).count(),0);assert.equal(await lesson(p).count(),0);
    await release(p,row);await waitReady(p);
    assert.equal(await pos(p).innerText(),'1 assigned lesson');
    await start(p).click();await select(p,'animals');
    await scope(p,{p_expected_revision:18,p_language:'ja',p_topic:'animals'});
    assert.equal(await prev(p).isDisabled(),true);assert.equal(await next(p).isDisabled(),true);
  });
  await test('revision refresh preserves still-authorized selection but updates position',async p=>{
    await waitReady(p);await open(p,'food');
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{revision:18,topics:[['ja','animals'],['ja','food']]}));
    await refresh(p).click();await select(p,'food');
    await p.waitForFunction(()=>document.querySelector('[data-ol2-path-position]')?.textContent.includes('Selected lesson 2 of 2'));
    await prev(p).click();await select(p,'animals');
    await scope(p,{p_expected_revision:18,p_language:'ja',p_topic:'animals'});
  });
  await test('revocation and late next result cannot restore lesson or path',async p=>{
    await waitReady(p);await start(p).click();await select(p,'food');
    await hold(p,'topic');await next(p).click();const row=await held(p,'topic');
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{mode:'disabled'}));
    await refresh(p).click();await waitBlocked(p);await release(p,row);
    assert.equal(await path(p).count(),0);assert.equal(await lesson(p).count(),0);
  });
  await test('A to B to A fences stale next response and original selection',async p=>{
    await waitReady(p);await start(p).click();await select(p,'food');
    await hold(p,'topic');await next(p).click();const row=await held(p,'topic');
    await p.evaluate(()=>{window.__ol2.actor(window.__ol2.b);window.__ol2.actor(window.__ol2.a);});
    await waitReady(p);await release(p,row);
    assert.equal(await lesson(p).count(),0);
    assert.equal(await pos(p).innerText(),'2 assigned lessons');
    await start(p).click();await select(p,'food');
  });
  await test('offline hides path and held lesson until fresh verification',async p=>{
    await waitReady(p);await start(p).click();await select(p,'food');
    await hold(p,'topic');await next(p).click();const row=await held(p,'topic');
    await p.evaluate(()=>window.__ol2.online(false));await waitBlocked(p);await release(p,row);
    assert.equal(await path(p).count(),0);assert.equal(await lesson(p).count(),0);
    await p.evaluate(()=>window.__ol2.online(true));await select(p,'animals');
    assert.equal(await pos(p).innerText(),'Selected lesson 2 of 2');
  });
  await test('adjacent lesson navigation stops active audio and releases picture',async p=>{
    await waitReady(p);await start(p).click();await select(p,'food');await show(p);await loadAudio(p);
    const old=await audio(p).elementHandle();
    await next(p).click();await select(p,'animals');
    assert.equal(await old.evaluate(a=>a.paused&&!a.hasAttribute('src')),true);
    assert.equal(await audio(p).count(),0);assert.equal(await img(p).count(),0);assert.equal((await urls(p)).live.length,0);
  },{media:true});
  console.log('OL2_P1_ASSIGNED_PATH_BROWSER_PASS '+count);
}
