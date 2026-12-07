// OL-2-P1: reuse the actual-App M2 browser fixture, not a standalone mock component.
import assert from 'node:assert/strict';
export async function runAssignedPathTests(h){
  const {scenario,route,lesson,lang,topic,refresh,calls,waitReady,waitBlocked,waitChecking,
    open,hold,held,release,show,loadAudio,audio,img,urls,proofs,fetches}=h;
  const path=p=>route(p).getByRole('navigation',{name:'Lesson navigation',exact:true});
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
    assert.equal(await path(p).getByRole('heading',{name:'Lesson navigation',exact:true}).count(),1);
    assert.match(await path(p).innerText(),/Choose any assigned lesson or use Previous and Next\./);
    assert.equal(await path(p).locator('progress,[role="progressbar"]').count(),0);
    assert.deepEqual(await proofs(p),[]);assert.deepEqual(await fetches(p),[]);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile overflow');
  });
  for(const viewport of [{width:390,height:844},{width:1360,height:900}]){
    await test('released media and navigation remain keyboard-accessible at '+viewport.width+'px',async p=>{
      await waitReady(p);
      const checkLayout=async()=>{
        for(const button of await path(p).getByRole('button').all()){
          const box=await button.boundingBox();
          assert.ok(box && box.height>=44 && box.width>=44,'Usable navigation target');
          assert.ok(box.x>=0 && box.x+box.width<=viewport.width+1,'Navigation fits the viewport');
        }
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal overflow');
      };
      await checkLayout();
      // Start from the accessible direct picker: Tab must skip the disabled
      // Previous button and reach the only available adjacent-lesson action.
      await topic(p).focus();await p.keyboard.press('Tab');
      assert.equal(await start(p).evaluate(el=>el===document.activeElement && el.matches(':focus-visible')),true);
      assert.notEqual(await start(p).evaluate(el=>getComputedStyle(el).boxShadow),'none','Visible keyboard focus');
      await hold(p,'topic');await p.keyboard.press('Space');const firstRead=await held(p,'topic');
      assert.equal(await next(p).isDisabled(),true);
      assert.equal(await next(p).evaluate(el=>el===document.activeElement),true,'Pending read retains keyboard focus');
      await p.keyboard.press('Enter');
      assert.equal((await calls(p)).filter(x=>x.name.endsWith('_topic')).length,1,'Pending navigation cannot submit another read');
      await release(p,firstRead);await select(p,'food');
      assert.equal(await next(p).evaluate(el=>el===document.activeElement),true,'Keyboard focus survives the pending lesson read');
      assert.equal(await pos(p).innerText(),'Selected lesson 1 of 2');
      await topic(p).focus();await p.keyboard.press('Tab');
      assert.equal(await next(p).evaluate(el=>el===document.activeElement),true);
      await p.keyboard.press('Enter');await select(p,'animals');
      assert.equal(await pos(p).innerText(),'Selected lesson 2 of 2');
      assert.equal(await next(p).isDisabled(),true);
      assert.equal(await next(p).evaluate(el=>el===document.activeElement),true,'Last-lesson boundary retains keyboard focus');
      await p.keyboard.press('Enter');
      assert.equal((await calls(p)).filter(x=>x.name.endsWith('_topic')).length,2,'Last-lesson boundary cannot request another lesson');
      await checkLayout();
      await topic(p).focus();await p.keyboard.press('Tab');
      assert.equal(await prev(p).evaluate(el=>el===document.activeElement),true);
      await p.keyboard.press('Space');await select(p,'food');
      assert.equal(await pos(p).innerText(),'Selected lesson 1 of 2');
      assert.equal(await prev(p).isDisabled(),true);
      assert.equal(await prev(p).evaluate(el=>el===document.activeElement),true,'First-lesson boundary retains keyboard focus');
      await p.keyboard.press('Enter');
      assert.deepEqual((await calls(p)).filter(x=>x.name.endsWith('_topic')).map(x=>x.args.p_topic),
        ['food','animals','food'],'Keyboard actions request only the selected assigned lessons');
      assert.deepEqual(await proofs(p),[]);assert.deepEqual(await fetches(p),[]);
    },{media:true,viewport});
  }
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
    await hold(p,'topic');await next(p).click();const row=await held(p,'topic');
    // Clean up before a slow next-lesson response can finish, so the old
    // lesson's sound and picture cannot remain active during navigation.
    assert.equal(await lesson(p).count(),0);
    assert.equal(await prev(p).isDisabled(),true);assert.equal(await next(p).isDisabled(),true);
    assert.equal(await old.evaluate(a=>a.paused&&!a.hasAttribute('src')),true);
    assert.equal(await audio(p).count(),0);assert.equal(await img(p).count(),0);assert.equal((await urls(p)).live.length,0);
    await release(p,row);await select(p,'animals');
    assert.equal(await audio(p).count(),0);assert.equal(await img(p).count(),0);assert.equal((await urls(p)).live.length,0);
  },{media:true});
  console.log('OL2_P1_ASSIGNED_PATH_BROWSER_PASS '+count);
}
