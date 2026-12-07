// Real restricted App presentation with fictional lessons and isolated transports.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';

export async function runRestrictedLearnerLayoutTests(h){
  const {scenario,route,lesson,lang,refresh,waitReady,open,hold,held,release,fetches}=h;
  const panel=p=>route(p).getByRole('region',{name:'Audio preferences',exact:true});
  const disclosure=p=>route(p).locator('[data-ol2-audio-settings]');
  const summary=p=>route(p).locator('[data-ol2-audio-summary]');
  const voice=p=>panel(p).getByRole('combobox',{name:/^Preferred voice/});
  const mute=p=>panel(p).getByRole('checkbox',{name:'Mute pronunciation',exact:true});
  const save=p=>panel(p).getByRole('button',{name:'Save audio preferences',exact:true});
  const state=(p,value)=>route(p).locator('[data-ol2-audio-prefs-state="'+value+'"]').waitFor();
  const calls=p=>p.evaluate(()=>window.__ol2AudioPrefs.calls());
  const saves=async p=>(await calls(p)).filter(c=>c.operation==='save');
  const record=p=>p.evaluate(()=>window.__ol2AudioPrefs.record(window.__ol2.a));
  const fault=(p,operation,type)=>p.evaluate(([op,value])=>window.__ol2AudioPrefs.fault(op,value),[operation,type]);
  async function ready(p){await waitReady(p);await open(p);await state(p,'ready');}
  async function expanded(p,value){
    await p.waitForFunction(open=>document.querySelector('[data-ol2-audio-settings]')?.open===open,value);
  }
  async function target(locator,label){
    const box=await locator.boundingBox();
    assert.ok(box&&box.width>=44&&box.height>=44,label+' is at least 44px in both dimensions');
  }
  async function fits(p){
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'The learner page fits the viewport');
    assert.ok(await lesson(p).locator('article').evaluateAll(cards=>cards.every(card=>card.scrollWidth<=card.clientWidth+1)),
      'Word cards contain their text and controls');
  }
  let count=0;
  async function test(name,run,options={}){
    await scenario('learner layout '+name,run,{studyControls:true,...options,
      initial:{learnerLayout:true,noQuiz:true,...options.initial}});
    ++count;
  }

  for(const viewport of [{width:390,height:844},{width:1360,height:900}]){
    await test('content first and keyboard audio settings at '+viewport.width+'px',async p=>{
      await ready(p);await p.evaluate(()=>scrollTo(0,0));
      assert.equal(await disclosure(p).evaluate(el=>el.open),false,'Saved audio settings start collapsed');
      assert.equal(await voice(p).isVisible(),false,'The settings form does not push words down the page');
      assert.match(await summary(p).innerText(),/Female.*Sound on/,'Saved sound settings remain visible');
      assert.equal(await route(p).locator('[data-ol2-lesson-prompt]').isVisible(),true,'Bilingual lesson prompt is included in the layout check');
      assert.equal(await route(p).getByRole('navigation',{name:'Assigned lessons',exact:true}).getByRole('button').count(),6);
      assert.equal(await lesson(p).locator('article').count(),10);
      assert.equal(await route(p).getByRole('button',{name:'Start word quiz',exact:true}).count(),0);
      const firstWord=lesson(p).locator('[data-chart-word-text]').first();
      const firstWordBox=await firstWord.boundingBox(),gridBox=await lesson(p).locator('[data-ol2-chart-grid]').boundingBox();
      if(process.env.KG_LAYOUT_SCREENSHOT_DIR){
        await mkdir(process.env.KG_LAYOUT_SCREENSHOT_DIR,{recursive:true});
        await p.screenshot({path:join(process.env.KG_LAYOUT_SCREENSHOT_DIR,'learner-layout-'+viewport.width+'.png')});
      }
      console.log('LEARNER_LAYOUT_BOUNDS '+JSON.stringify({viewport,grid:gridBox,firstWord:firstWordBox}));
      assert.ok(firstWordBox&&firstWordBox.y>=0&&firstWordBox.y+firstWordBox.height<=viewport.height,
        'The first word and its reading hint are visible without scrolling at '+viewport.width+'px');
      for(const [control,label] of [[summary(p),'Audio settings'],[lang(p),'Assigned language'],
        [refresh(p),'Refresh access'],[route(p).getByRole('button',{name:'Sign out',exact:true}),'Sign out'],
        [route(p).getByRole('button',{name:'Previous lesson',exact:true}),'Previous lesson'],
        [route(p).getByRole('button',{name:'Next lesson',exact:true}),'Next lesson']])await target(control,label);
      await fits(p);assert.deepEqual(await saves(p),[]);assert.deepEqual(await fetches(p),[]);

      await summary(p).focus();await p.keyboard.press('Enter');await expanded(p,true);await voice(p).waitFor();
      assert.equal(await summary(p).evaluate(el=>el===document.activeElement),true,'Opening settings retains keyboard focus');
      await p.keyboard.press('Tab');
      assert.equal(await voice(p).evaluate(el=>el===document.activeElement),true,'The voice picker follows the disclosure in keyboard order');
      await voice(p).selectOption('m');await p.keyboard.press('Tab');
      assert.equal(await mute(p).evaluate(el=>el===document.activeElement),true,'Mute follows the voice picker');
      await p.keyboard.press('Space');await p.keyboard.press('Tab');
      assert.equal(await save(p).evaluate(el=>el===document.activeElement),true,'Save follows the changed preferences');
      for(const [control,label] of [[voice(p),'Preferred voice'],[mute(p).locator('..'),'Mute label'],[save(p),'Save preferences']])await target(control,label);
      await summary(p).focus();await p.keyboard.press('Space');await expanded(p,false);
      assert.match(await summary(p).innerText(),/Female.*Sound on/,'An unsaved draft never masquerades as the effective setting');
      assert.deepEqual(await saves(p),[],'Opening, closing and editing settings creates no save');
      assert.deepEqual(await fetches(p),[],'Disclosure and draft edits never play or fetch media');
      await p.keyboard.press('Enter');await expanded(p,true);await voice(p).waitFor();
      assert.equal(await voice(p).inputValue(),'m');assert.equal(await mute(p).isChecked(),true,'Closing settings preserves the unsaved draft');
      await save(p).click();await panel(p).getByRole('status').filter({hasText:'Audio preferences saved'}).waitFor();await state(p,'ready');
      assert.equal(await disclosure(p).evaluate(el=>el.open),true,'Saving does not close the control the learner is using');
      assert.equal((await saves(p)).length,1);assert.equal((await record(p)).voice,'m');assert.equal((await record(p)).muted,true);
      await summary(p).click();await expanded(p,false);assert.match(await summary(p).innerText(),/Male.*Muted/);
      await fits(p);assert.deepEqual(await fetches(p),[],'Saving mute and voice never autoplays media');
    },{viewport});
  }

  await test('read failure exposes recovery from collapsed settings',async p=>{
    await ready(p);assert.equal(await disclosure(p).evaluate(el=>el.open),false);
    await fault(p,'state','network');await open(p,'animals');await state(p,'error');await expanded(p,true);
    assert.equal(await panel(p).getByRole('alert').isVisible(),true);
    const reload=panel(p).getByRole('button',{name:'Reload saved settings',exact:true});
    assert.equal(await reload.isVisible(),true,'Audio failure recovery is never hidden in a collapsed panel');
    assert.equal(await lesson(p).locator('article').first().isVisible(),true,'Words remain available while audio is paused');
    await reload.click();await state(p,'ready');
    assert.deepEqual(await saves(p),[]);assert.deepEqual(await fetches(p),[]);
  });

  await test('unconfirmed save reopens recovery and retains the exact retry',async p=>{
    await ready(p);await summary(p).click();await expanded(p,true);await voice(p).selectOption('m');
    await fault(p,'save','wrong-event');await hold(p,'audio-pref-save');await save(p).click();
    const pending=await held(p,'audio-pref-save');await state(p,'saving');
    await summary(p).click();await expanded(p,false);
    assert.match(await summary(p).innerText(),/saving|confirm/i,'Pending save is still apparent with the editor closed');
    await release(p,pending);await state(p,'uncertain');await expanded(p,true);
    const retry=panel(p).getByRole('button',{name:'Retry audio preference save',exact:true});
    assert.equal(await retry.isVisible(),true,'Unconfirmed save recovery is brought back into view');
    const first=(await saves(p))[0];assert.equal(await panel(p).getByRole('alert').isVisible(),true);
    await retry.click();await panel(p).getByRole('status').filter({hasText:'Audio preferences saved'}).waitFor();await state(p,'ready');
    assert.deepEqual((await saves(p))[1].args,first.args,'Layout changes preserve the original immutable save retry');
    assert.equal(await p.evaluate(()=>window.__ol2AudioPrefs.receiptCount()),1);
    assert.deepEqual(await fetches(p),[]);
  });
  console.log('KG_RESTRICTED_LEARNER_LAYOUT_BROWSER_PASS '+count);
}
