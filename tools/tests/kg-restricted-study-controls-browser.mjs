// The released Chart-only combination, with fictional owned preferences/reports.
import assert from 'node:assert/strict';

export async function runRestrictedStudyControlsTests(h){
  const {scenario,route,lesson,refresh,waitReady,open,show,loadAudio,audio,img,urls,fetches}=h;
  const panel=p=>route(p).getByRole('region',{name:'Audio preferences',exact:true});
  const prefsReady=p=>route(p).locator('[data-ol2-audio-prefs-state="ready"]').waitFor();
  async function expandPrefs(p){
    const disclosure=route(p).locator('[data-ol2-audio-settings]');
    if(!await disclosure.evaluate(el=>el.open))await route(p).locator('[data-ol2-audio-summary]').click();
    await panel(p).locator('[data-ol2-preferred-voice]').waitFor();
  }
  const voice=p=>panel(p).getByRole('combobox',{name:/^Preferred voice/});
  const mute=p=>panel(p).getByRole('checkbox',{name:'Mute pronunciation',exact:true});
  const save=p=>panel(p).getByRole('button',{name:'Save audio preferences',exact:true});
  const preferred=p=>route(p).locator('[data-ol2-preferred-play]');
  const other=p=>route(p).locator('[data-ol2-other-play]');
  const reportButton=p=>route(p).getByRole('button',{name:'Report a problem',exact:true});
  const report=p=>route(p).getByRole('region',{name:'Word report',exact:true});
  const record=p=>p.evaluate(()=>window.__ol2AudioPrefs.record(window.__ol2.a));
  const reportCalls=p=>p.evaluate(()=>window.__ol2Flags.calls());
  const audioFetches=async p=>(await fetches(p)).filter(x=>x.body.kind==='audio');
  async function saved(p){
    await panel(p).getByRole('status').filter({hasText:/Audio preferences saved|Save confirmed/}).waitFor();
    await prefsReady(p);
  }
  async function target(locator,label){
    const box=await locator.boundingBox();
    assert.ok(box && box.width>=44 && box.height>=44,label+' has a usable touch target');
  }
  let count=0;
  for(const viewport of [{width:390,height:844},{width:1360,height:900}]){
    await scenario('released study controls work together at '+viewport.width+'px',async p=>{
      await waitReady(p);await prefsReady(p);await open(p);await prefsReady(p);await expandPrefs(p);
      assert.equal(await route(p).getByRole('navigation',{name:'Lesson navigation',exact:true}).count(),1);
      assert.equal(await route(p).getByRole('button',{name:'Open rating',exact:true}).count(),0);
      assert.equal(await route(p).locator('[data-ol2-word-quiz]').count(),0);
      assert.equal(await route(p).getByRole('button',{name:'Start word quiz',exact:true}).count(),0);
      assert.deepEqual(await audioFetches(p),[],'Preference reads do not play recordings');
      const original=await record(p);
      await target(voice(p),'Preferred voice');await target(save(p),'Save preferences');
      await target(mute(p).locator('..'),'Mute label');await target(reportButton(p),'Report action');

      // Both personal settings become effective only after the explicit save.
      await voice(p).selectOption('m');await mute(p).check();await save(p).click();await saved(p);
      assert.deepEqual(await record(p),{...original,version:1,voice:'m',muted:true});
      // The original application's mute preference controls automatic audio only.
      assert.equal(await preferred(p).isDisabled(),false,'Manual preferred voice remains available');
      assert.equal(await other(p).isDisabled(),false,'Manual alternate voice remains available');
      assert.deepEqual(await audioFetches(p),[],'Saving muted preferences does not play a recording');
      await show(p);assert.equal(await img(p).count(),1,'Pictures remain available while automatic audio is off');
      await loadAudio(p,preferred);
      assert.deepEqual((await audioFetches(p)).map(x=>x.body.voice),['m'],'Explicit playback still uses the verified preferred voice');
      const mutedAudio=await audio(p).elementHandle();
      await mute(p).uncheck();await save(p).click();await saved(p);
      assert.equal((await record(p)).version,2);
      assert.equal(await mutedAudio.evaluate(el=>el.paused&&!el.hasAttribute('src')),true,'Changing preferences stops the previous audio');
      assert.deepEqual((await audioFetches(p)).map(x=>x.body.voice),['m'],'Unmute does not autoplay');
      await loadAudio(p,preferred);await loadAudio(p,other);
      assert.deepEqual((await audioFetches(p)).map(x=>x.body.voice),['m','m','f']);

      await reportButton(p).click();await report(p).waitFor();
      const editor=report(p),card=editor.locator('xpath=ancestor::article');
      const editorBox=await editor.boundingBox(),cardBox=await card.boundingBox();
      assert.ok(editorBox && editorBox.width>=300,'Report editor has room for its fields');
      if(viewport.width===390)assert.ok(cardBox.width>=viewport.width-40,'Active report uses the mobile row');
      const reason=editor.getByRole('combobox',{name:/^Reason/}),notes=editor.getByLabel('Notes (optional)',{exact:true});
      const submit=editor.getByRole('button',{name:'Submit report',exact:true});
      await target(reason,'Report reason');await target(notes,'Report notes');
      await target(submit,'Submit report');await target(editor.getByRole('button',{name:'Cancel report',exact:true}),'Cancel report');
      await reason.selectOption('wrong_word');await reason.focus();await p.keyboard.press('Tab');
      assert.equal(await notes.evaluate(el=>el===document.activeElement),true,'Report fields follow keyboard order');
      await notes.fill('Please check this assigned word');await p.keyboard.press('Tab');
      assert.equal(await submit.evaluate(el=>el===document.activeElement),true);
      await p.keyboard.press('Enter');await editor.getByRole('status').filter({hasText:'Report received'}).waitFor();
      const sent=await reportCalls(p);assert.equal(sent.length,1);
      assert.equal(sent[0].args.p_flags[0].vocabulary_id,'22000000-0000-4000-8000-000000000001');
      assert.equal(sent[0].args.p_flags[0].language_code,'ja');
      assert.equal(sent[0].args.p_flags[0].notes,'Please check this assigned word');
      assert.equal(await p.evaluate(()=>window.__ol2Flags.receiptCount()),1);
      await editor.getByRole('button',{name:'Done',exact:true}).click();

      await reportButton(p).click();await report(p).getByLabel('Notes (optional)',{exact:true}).fill('Unsent second report');
      const oldAudio=await audio(p).elementHandle();
      await route(p).getByRole('button',{name:'Next lesson',exact:true}).click();
      await p.waitForFunction(()=>document.querySelector('#ol2-chart-topic')?.value==='animals');
      await lesson(p).waitFor();await prefsReady(p);
      assert.equal(await report(p).count(),0);
      assert.equal(await oldAudio.evaluate(el=>el.paused&&!el.hasAttribute('src')),true);
      assert.equal(await audio(p).count(),0);assert.equal(await img(p).count(),0);assert.equal((await urls(p)).live.length,0);
      assert.equal((await reportCalls(p)).length,1,'Leaving an unsent report creates no record');
      await refresh(p).click();await lesson(p).waitFor();await prefsReady(p);await expandPrefs(p);
      assert.deepEqual(await record(p),{...original,version:2,voice:'m',muted:false});
      assert.equal(await voice(p).inputValue(),'m');assert.equal(await mute(p).isChecked(),false);
      assert.equal(await p.evaluate(()=>window.__ol2Ratings.receiptCount()),0);
      assert.equal(await route(p).locator('[data-ol2-word-quiz]').count(),0);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Study controls fit the viewport');
    },{studyControls:true,initial:{noQuiz:true},viewport});
    ++count;
  }
  console.log('KG_RESTRICTED_STUDY_CONTROLS_BROWSER_PASS '+count);
}
