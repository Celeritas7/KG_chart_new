// S2: actual restricted App, shared pinned OL1B POST transport, protected media.
import assert from 'node:assert/strict';
export async function runAudioPrefTests(h){
  const {scenario,route,lesson,lang,topic,refresh,waitReady,waitBlocked,waitChecking,open,hold,held,release,
    show,loadAudio,audio,img,urls,proofs,fetches}=h;
  const panel=p=>route(p).locator('[data-ol2-audio-prefs]');
  const current=p=>panel(p).locator('[data-ol2-audio-summary-current]');
  const voice=p=>panel(p).locator('[data-ol2-preferred-voice]');
  const muted=p=>panel(p).locator('[data-ol2-audio-muted]');
  const save=p=>panel(p).getByRole('button',{name:'Save audio preferences',exact:true});
  const retry=p=>panel(p).getByRole('button',{name:'Retry audio preference save',exact:true});
  const reread=p=>panel(p).getByRole('button',{name:'Reload saved settings',exact:true});
  const play=p=>route(p).locator('[data-ol2-preferred-play]');
  const other=p=>route(p).locator('[data-ol2-other-play]');
  const state=(p,x)=>p.locator('[data-ol2-audio-prefs-state="'+x+'"]').waitFor();
  const rpc=p=>p.evaluate(()=>window.__ol2AudioPrefs.calls());
  const saves=async p=>(await rpc(p)).filter(x=>x.operation==='save');
  const rec=(p,actor='a')=>p.evaluate(a=>window.__ol2AudioPrefs.record(window.__ol2[a]),actor);
  const receipts=p=>p.evaluate(()=>window.__ol2AudioPrefs.receiptCount());
  const fault=(p,op,type)=>p.evaluate(([o,t])=>window.__ol2AudioPrefs.fault(o,t),[op,type]);
  const typing={ja:{food:7},my:{animals:4}};
  let count=0;
  async function test(name,fn,opts={}){await scenario('S2 '+name,fn,{audioPrefs:true,...opts});++count;}
  async function expandPrefs(p){
    const disclosure=route(p).locator('[data-ol2-audio-settings]');
    if(!await disclosure.evaluate(el=>el.open))await route(p).locator('[data-ol2-audio-summary]').click();
    await p.waitForFunction(()=>document.querySelector('[data-ol2-audio-settings]')?.open===true);
  }
  async function enter(p){await waitReady(p);await state(p,'ready');await open(p);await state(p,'ready');await expandPrefs(p);}
  async function saved(p){await panel(p).getByRole('status').filter({hasText:/Audio preferences saved|Save confirmed/}).waitFor();await state(p,'ready');}
  async function change(p,v,m){await expandPrefs(p);await voice(p).selectOption(v);await muted(p).setChecked(m);await save(p).click();}
  async function audioReady(p,button=play){await loadAudio(p,button);}
  const audioFetches=async p=>(await fetches(p)).filter(x=>x.body.kind==='audio');
  await test('S2 gate OFF retains the two original voice buttons and no preference requests',async p=>{
    await waitReady(p);await open(p);assert.equal(await panel(p).count(),0);assert.deepEqual(await rpc(p),[]);
    await loadAudio(p);assert.equal((await audioFetches(p))[0].body.voice,'m');
  },{audioPrefs:false});
  await test('media gate OFF does not read preferences or expose playback',async p=>{
    await waitReady(p);await open(p);assert.equal(await panel(p).count(),0);assert.equal(await play(p).count(),0);
    assert.deepEqual(await rpc(p),[]);
  },{media:false});
  for(const opts of [{enabled:false,legacy:true},{initial:{offlineAdapter:true},legacy:true},{initial:{legacy:true},legacy:true}]){
    await test('managed preferences excluded from '+(opts.enabled===false?'Chart-off':opts.initial.offlineAdapter?'offline':'legacy'),async p=>{
      await p.waitForFunction(()=>window.__ol2.raw().includes('kg_chart_languages'));
      assert.equal(await route(p).count(),0);assert.deepEqual(await rpc(p),[]);
    },opts);
  }
  await test('account default without progress grant, preferred and other voice, no automatic audio',async p=>{
    await enter(p);assert.match(await current(p).innerText(),/Female voice · Sound on/);
    assert.equal(await voice(p).inputValue(),'f');assert.equal(await muted(p).isChecked(),false);
    assert.equal(await save(p).isDisabled(),true);assert.deepEqual(await audioFetches(p),[]);
    await audioReady(p);await audioReady(p,other);
    assert.deepEqual((await audioFetches(p)).map(x=>x.body.voice),['f','m']);
    assert.equal((await saves(p)).length,0);
    for(const x of await rpc(p)){
      assert.equal(x.id,'11000000-0000-4000-8000-000000000001');
      assert.deepEqual(x.args,{p_expected_revision:17,p_kind:'audio',p_language:null,p_vocabulary:null});
      assert.equal(x.method,'POST');assert.equal(x.cache,'no-store');assert.equal(x.credentials,'omit');
      assert.equal(x.redirect,'error');assert.equal(x.profile,'public');
    }
  });
  await test('historical muted account: explicit audio remains available without unsolicited playback',async p=>{
    await enter(p);assert.match(await current(p).innerText(),/Male voice · Muted/);
    assert.equal(await play(p).isDisabled(),false);assert.equal(await other(p).isDisabled(),false);
    assert.deepEqual(await audioFetches(p),[]);
    await audioReady(p);assert.equal((await audioFetches(p))[0].body.voice,'m');
    await show(p);assert.equal(await img(p).count(),1);
    await change(p,'m',false);await saved(p);
    assert.deepEqual(await rec(p),{version:1,voice:'m',muted:false,typing_best:typing});
    assert.equal(await img(p).count(),1);assert.equal((await audioFetches(p)).length,1);
    await audioReady(p);assert.equal((await audioFetches(p)).at(-1).body.voice,'m');assert.equal((await audioFetches(p)).length,2);
  },{initial:{audioPrefSeed:{voice:'m',muted:true}}});
  await test('mute stops active audio immediately on save; no autoplay on unmute or refresh',async p=>{
    await enter(p);await show(p);await audioReady(p);
    const old=await audio(p).elementHandle();await hold(p,'audio-pref-save');
    await change(p,'m',true);const row=await held(p,'audio-pref-save');
    await state(p,'saving');assert.equal(await play(p).isDisabled(),true);assert.equal(await other(p).isDisabled(),true);
    assert.equal(await old.evaluate(a=>a.paused&&!a.hasAttribute('src')),true);
    assert.equal((await urls(p)).live.length,1);assert.equal(await img(p).count(),1);
    await release(p,row);await saved(p);assert.match(await current(p).innerText(),/Male voice · Muted/);
    assert.equal(await play(p).isDisabled(),false);
    await change(p,'m',false);await saved(p);
    assert.equal(await audio(p).count(),0);assert.equal((await audioFetches(p)).length,1);
    await refresh(p).click();await lesson(p).waitFor();await state(p,'ready');
    assert.match(await current(p).innerText(),/Male voice · Sound on/);assert.equal(await audio(p).count(),0);
    const sent=await saves(p);assert.deepEqual(sent.map(x=>x.args.p_expected_version),[0,1]);
    assert.deepEqual(sent.map(x=>x.args.p_value),[{audio_voice:'m',audio_muted:true},{audio_voice:'m',audio_muted:false}]);
    assert.equal(new Set(sent.map(x=>x.args.p_event_id)).size,2);
    for(const x of sent){assert.equal(x.args.p_kind,'audio');assert.equal(x.args.p_language,null);assert.equal(x.args.p_vocabulary,null);}
    assert.deepEqual((await rec(p)).typing_best,typing);
  });
  await test('save aborts pending binary, late response cannot restart muted audio',async p=>{
    await enter(p);await hold(p,'binary');await play(p).click();const row=await held(p,'binary');
    await change(p,'f',true);await saved(p);await release(p,row);
    assert.equal(await audio(p).count(),0);assert.equal((await urls(p)).created.length,0);
    assert.equal(await play(p).isDisabled(),false);
  });
  for(const type of ['revision','bad-version','bad-voice','bad-muted','extra','network','deny']){
    await test('unverified preferences hold audio but not pictures/text: '+type,async p=>{
      await waitReady(p);await state(p,'ready');await fault(p,'state',type);await open(p);await state(p,'error');
      assert.equal(await play(p).isDisabled(),true);assert.equal(await other(p).isDisabled(),true);
      assert.equal(await save(p).count(),0);assert.deepEqual(await audioFetches(p),[]);
      await show(p);await reread(p).click();await state(p,'ready');assert.equal(await play(p).isDisabled(),false);
      assert.equal(await img(p).count(),1);
    });
  }
  await test('safe ceiling permits verified playback but not changing settings',async p=>{
    await enter(p);assert.match(await panel(p).innerText(),/version limit reached/);
    assert.equal(await save(p).count(),0);await audioReady(p);
  },{initial:{audioPrefSeed:{version:9007199254740990}}});
  for(const type of ['lost','wrong-event','wrong-version','wrong-revision']){
    await test('uncertain ACK holds playback and exact retry uses frozen event: '+type,async p=>{
      await enter(p);await fault(p,'save',type);await change(p,'m',true);await state(p,'uncertain');
      const original=(await saves(p))[0];assert.equal(await receipts(p),1);
      assert.equal(await play(p).isDisabled(),true);assert.equal(await other(p).isDisabled(),true);
      await retry(p).click();await saved(p);
      assert.deepEqual((await saves(p))[1].args,original.args);
      assert.equal(await receipts(p),1);assert.deepEqual(await rec(p),{version:1,voice:'m',muted:true,typing_best:typing});
    });
  }
  await test('replayed ACK then newer server state uses newer confirmed mute/voice',async p=>{
    await enter(p);await fault(p,'save','lost');await change(p,'m',true);await state(p,'uncertain');
    await p.evaluate(()=>window.__ol2AudioPrefs.setRecord(window.__ol2.a,{version:2,voice:'f',muted:false}));
    await retry(p).click();await saved(p);
    assert.match(await current(p).innerText(),/Female voice · Sound on/);
    assert.match(await panel(p).innerText(),/newer server preferences/);assert.equal(await receipts(p),1);
    await audioReady(p);assert.equal((await audioFetches(p))[0].body.voice,'f');
  });
  await test('abandon uncertain event and read current state; no automatic retry',async p=>{
    await enter(p);await fault(p,'save','lost');await change(p,'m',true);await state(p,'uncertain');
    await reread(p).click();await state(p,'ready');
    assert.match(await current(p).innerText(),/Male voice · Muted/);assert.equal((await saves(p)).length,1);
    assert.equal(await receipts(p),1);assert.equal(await save(p).isDisabled(),true);
  });
  await test('record CAS conflict rechecks, no silent rebase',async p=>{
    await enter(p);await p.evaluate(()=>window.__ol2AudioPrefs.setRecord(window.__ol2.a,{version:1,voice:'m',muted:true}));
    await change(p,'m',false);await panel(p).getByRole('status').filter({hasText:/save not confirmed/}).waitFor();
    await state(p,'ready');assert.match(await current(p).innerText(),/Male voice · Muted/);
    assert.equal((await saves(p)).length,1);assert.equal(await receipts(p),0);assert.equal(await save(p).isDisabled(),true);
  });
  await test('permission revision conflict rechecks fresh revision without resending',async p=>{
    await enter(p);await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{revision:18}));
    await change(p,'m',false);await panel(p).getByRole('status').filter({hasText:/save not confirmed/}).waitFor();await state(p,'ready');
    assert.equal((await saves(p)).length,1);assert.equal(await receipts(p),0);
    assert.equal((await rpc(p)).at(-1).args.p_expected_revision,18);
  });
  await test('account-wide preference follows language but never follows another account',async p=>{
    await enter(p);await change(p,'m',true);await saved(p);
    await lang(p).selectOption('my');await open(p);await state(p,'ready');
    assert.match(await current(p).innerText(),/Male voice · Muted/);
    await p.evaluate(()=>window.__ol2.actor(window.__ol2.b));
    await p.waitForFunction(()=>document.querySelector('#ol2-chart-language')?.value==='my');
    await open(p);await state(p,'ready');
    assert.match(await current(p).innerText(),/Female voice · Sound on/);
    assert.equal((await rec(p,'b')).version,0);
    assert.equal(await receipts(p),1);
  },{initial:{both:true}});
  await test('stale held baseline across A-B-A cannot restore former value',async p=>{
    await waitReady(p);await state(p,'ready');await hold(p,'audio-pref-state');await open(p);const row=await held(p,'audio-pref-state');
    await p.evaluate(()=>{window.__ol2AudioPrefs.setRecord(window.__ol2.a,{version:1,voice:'m',muted:true});window.__ol2.actor(window.__ol2.b);window.__ol2.actor(window.__ol2.a);});
    await waitReady(p);await state(p,'ready');await release(p,row);
    assert.match(await current(p).innerText(),/Male voice · Muted/);
  });
  for(const transition of ['topic','offline','sign-out']){
    await test('late committed save after '+transition+' is never replayed',async p=>{
      await enter(p);await hold(p,'audio-pref-save');await change(p,'m',true);const row=await held(p,'audio-pref-save');
      if(transition==='topic'){await open(p,'animals');await state(p,'ready');}
      if(transition==='offline'){await p.evaluate(()=>window.__ol2.online(false));await waitBlocked(p);}
      if(transition==='sign-out'){await route(p).getByRole('button',{name:'Sign out',exact:true}).click();await route(p).waitFor({state:'detached'});}
      await release(p,row);assert.equal((await saves(p)).length,1);assert.equal(await receipts(p),1);
      if(transition==='topic'){assert.match(await current(p).innerText(),/Male voice · Muted/);assert.equal(await play(p).isDisabled(),false);}
      else assert.equal(await panel(p).count(),0);
    });
  }
  await test('silent account switch prevents preference write to either wrong owner',async p=>{
    await enter(p);await p.evaluate(()=>window.__ol2.silent(window.__ol2.b));
    await change(p,'m',true);await waitBlocked(p);
    assert.equal((await saves(p)).length,0);assert.equal(await receipts(p),0);
  });
  await test('preferences coexist with rating and assigned path without cross-record writes',async p=>{
    await enter(p);await route(p).getByRole('button',{name:'Open rating',exact:true}).click();
    await p.locator('[data-ol2-rating-state="ready"]').waitFor();
    await change(p,'m',true);await saved(p);
    assert.equal(await p.locator('[data-ol2-rating-state="ready"]').count(),1);
    assert.equal(await p.evaluate(()=>window.__ol2Ratings.receiptCount()),0);
    assert.equal((await rec(p)).voice,'m');
    await route(p).getByRole('button',{name:'Next lesson',exact:true}).click();
    await p.waitForFunction(()=>document.querySelector('#ol2-chart-topic')?.value==='animals');await lesson(p).waitFor();await state(p,'ready');
    assert.match(await current(p).innerText(),/Male voice · Muted/);
    assert.equal(await p.locator('[data-ol2-rating-state]').count(),0);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile overflow');
  },{rating:true,initial:{ratingGrant:true}});
  console.log('OL2_S2_AUDIO_PREF_BROWSER_PASS '+count);
}
