// S3 actual restricted App and fictional authenticated OL1B flag POST.
import assert from 'node:assert/strict';
export async function runOnlineFlagTests(h){
  const {scenario,route,lesson,lang,topic,refresh,waitReady,waitBlocked,open,hold,held,release,show,loadAudio,audio,img,urls}=h;
  const form=p=>route(p).locator('[data-ol2-flag-state]');
  const flag=p=>route(p).getByRole('button',{name:'Report a problem',exact:true});
  const reason=p=>form(p).locator('[data-ol2-flag-reason]');
  const notes=p=>form(p).locator('[data-ol2-flag-notes]');
  const suggestion=p=>form(p).locator('[data-ol2-flag-suggestion]');
  const submit=p=>form(p).getByRole('button',{name:'Submit report',exact:true});
  const retry=p=>form(p).getByRole('button',{name:'Retry report',exact:true});
  const state=(p,x)=>p.locator('[data-ol2-flag-state="'+x+'"]').waitFor();
  const rpc=p=>p.evaluate(()=>window.__ol2Flags.calls());
  const rows=p=>p.evaluate(()=>window.__ol2Flags.rows());
  const receipts=p=>p.evaluate(()=>window.__ol2Flags.receiptCount());
  const fault=(p,type)=>p.evaluate(t=>window.__ol2Flags.fault(t),type);
  let count=0;
  async function test(name,fn,opts={}){await scenario('S3 '+name,fn,{flags:true,media:false,...opts});++count;}
  async function enter(p){await waitReady(p);await open(p);await flag(p).click();await state(p,'draft');}
  async function send(p,r='pronunciation',text='Please review'){await reason(p).selectOption(r);await notes(p).fill(text);await submit(p).click();}
  async function confirmed(p){await state(p,'saved');assert.match(await form(p).innerText(),/Report received/);}
  await test('gate OFF preserves Chart without flag controls',async p=>{
    await waitReady(p);await open(p);assert.equal(await flag(p).count(),0);assert.deepEqual(await rpc(p),[]);
  },{flags:false});
  for(const opts of [{enabled:false,legacy:true},{initial:{offlineAdapter:true},legacy:true},{initial:{legacy:true},legacy:true}]){
    await test('legacy/offline/Chart-off exclusion',async p=>{
      await p.waitForFunction(()=>window.__ol2.raw().includes('kg_chart_languages'));
      assert.equal(await route(p).count(),0);assert.deepEqual(await rpc(p),[]);
    },opts);
  }
  await test('no Chart grant or positive lesson means no report',async p=>{
    await waitBlocked(p);assert.equal(await flag(p).count(),0);assert.deepEqual(await rpc(p),[]);
  },{initial:{noChart:true}});
  await test('empty catalog has no reportable content',async p=>{
    await waitReady(p);assert.equal(await flag(p).count(),0);assert.deepEqual(await rpc(p),[]);
  },{initial:{empty:true}});
  await test('one exact current word report, no progress grant required, all fields and older history preserved',async p=>{
    await enter(p);assert.equal(await submit(p).isDisabled(),true);
    assert.deepEqual(await rpc(p),[]);
    const prior=(await rows(p))[0];await reason(p).selectOption('pronunciation');
    assert.match(await form(p).innerText(),/शब्द/);
    await suggestion(p).fill('  संशोधन  ');await notes(p).fill('  Compare pronunciation <b>literally</b>  ');
    await submit(p).click();await confirmed(p);
    const call=(await rpc(p))[0],row=call.args.p_flags[0];
    assert.equal(call.id,'11000000-0000-4000-8000-000000000001');
    assert.equal(call.args.p_expected_revision,17);assert.equal(call.args.p_flags.length,1);
    assert.deepEqual(Object.keys(call.args).sort(),['p_event_id','p_expected_revision','p_flags']);
    assert.deepEqual(row,{id:row.id,language_code:'ja',vocabulary_id:'22000000-0000-4000-8000-000000000001',
      reason:'pronunciation',notes:'Compare pronunciation <b>literally</b>',shown_devanagari:'शब्द',suggestion:'संशोधन'});
    assert.match(row.id,/^[0-9a-f-]{36}$/);assert.notEqual(row.id,call.args.p_event_id);
    assert.equal(call.method,'POST');assert.equal(call.cache,'no-store');assert.equal(call.credentials,'omit');
    assert.equal(call.redirect,'error');assert.equal(call.profile,'public');assert.match(call.url,/\/rest\/v1\/rpc\/kg_chart_ol1b_submit_flags$/);
    assert.equal(await receipts(p),1);assert.deepEqual((await rows(p))[0],prior);
    assert.equal((await rows(p))[1].status,'open');assert.equal(await submit(p).count(),0);
    assert.equal(await form(p).getByRole('button',{name:'Done',exact:true}).count(),1);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile overflow');
  });
  await test('generated Marathi pronunciation is captured when the report opens and retained by exact retry',async p=>{
    await waitReady(p);await open(p);
    const displayed=lesson(p).locator('[data-chart-word-text]').first().locator(':scope > div').nth(1);
    await p.waitForFunction(()=>document.querySelector('[data-chart-word-text]')?.children[1]?.textContent==='shabda');
    assert.equal(await displayed.innerText(),'shabda');
    await flag(p).click();await state(p,'draft');await reason(p).selectOption('pronunciation');
    assert.match(await form(p).innerText(),/Pronunciation shown: shabda/);
    assert.equal(await form(p).getByLabel('Suggested pronunciation (optional)',{exact:true}).count(),1);
    // A later render may display a newer converter result. The report still
    // describes what the learner saw when opening this particular editor.
    await p.evaluate(()=>{window.__ol2HintText='changed-after-opening';});
    await notes(p).fill('Review the pronunciation I saw');
    assert.equal(await displayed.innerText(),'changed-after-opening');
    assert.match(await form(p).innerText(),/Pronunciation shown: shabda/);
    await fault(p,'lost');await submit(p).click();await state(p,'uncertain');
    const first=(await rpc(p))[0];
    assert.equal(first.args.p_flags[0].language_code,'mr');
    assert.equal(first.args.p_flags[0].shown_devanagari,'shabda');
    await p.evaluate(()=>{window.__ol2HintText='changed-before-retry';});
    await retry(p).click();await confirmed(p);
    assert.deepEqual((await rpc(p))[1].args,first.args);
    assert.equal(await receipts(p),1);
    assert.equal((await rows(p)).at(-1).shown_devanagari,'shabda');
  },{initial:{reportHint:'generated'}});
  await test('stored pronunciation suppressed from the card is not invented in its report',async p=>{
    await waitReady(p);await open(p);
    const displayed=lesson(p).locator('[data-chart-word-text]').first().locator(':scope > div').nth(1);
    assert.equal(await displayed.innerText(),'');
    await flag(p).click();await state(p,'draft');await reason(p).selectOption('pronunciation');
    assert.match(await form(p).innerText(),/Pronunciation shown: Not shown/);
    await submit(p).click();await confirmed(p);
    assert.equal((await rpc(p))[0].args.p_flags[0].shown_devanagari,null);
    assert.equal(await receipts(p),1);
  },{initial:{reportHint:'duplicate-hidden'}});
  await test('changing reason clears suggestion, cancel performs no write, next explicit report is independent',async p=>{
    await enter(p);await reason(p).selectOption('pronunciation');await suggestion(p).fill('अन्य');
    await reason(p).selectOption('wrong_word');assert.equal(await suggestion(p).count(),0);
    await form(p).getByRole('button',{name:'Cancel report',exact:true}).click();assert.deepEqual(await rpc(p),[]);
    await flag(p).click();await send(p,'missing_image','');await confirmed(p);
    assert.equal((await rpc(p))[0].args.p_flags[0].suggestion,null);
    assert.equal((await rpc(p))[0].args.p_flags[0].notes,null);
    await form(p).getByRole('button',{name:'Done',exact:true}).click();
    await flag(p).click();await send(p,'needs_review');await confirmed(p);
    const sent=await rpc(p);assert.equal(sent.length,2);assert.notEqual(sent[0].args.p_event_id,sent[1].args.p_event_id);
    assert.notEqual(sent[0].args.p_flags[0].id,sent[1].args.p_flags[0].id);assert.equal(await receipts(p),2);
  });
  for(const type of ['lost','wrong-event','wrong-count','wrong-revision','not-saved','extra']){
    await test('uncertain receipt only retries immutable original: '+type,async p=>{
      await enter(p);await fault(p,type);await send(p);await state(p,'uncertain');
      const first=(await rpc(p))[0];assert.equal(await receipts(p),1);assert.equal(await notes(p).count(),0);
      await retry(p).click();await confirmed(p);assert.deepEqual((await rpc(p))[1].args,first.args);
      assert.equal(await receipts(p),1);assert.equal((await rows(p)).length,2);
    });
  }
  for(const status of ['resolved','dismissed','converter']){
    await test('retry acknowledged report after administrator marks '+status+' does not reopen or duplicate',async p=>{
      await enter(p);await fault(p,'lost');await send(p);await state(p,'uncertain');
      const id=(await rpc(p))[0].args.p_flags[0].id;
      await p.evaluate(([id,s])=>window.__ol2Flags.resolve(id,s),[id,status]);const before=await rows(p);
      await retry(p).click();await confirmed(p);assert.deepEqual(await rows(p),before);assert.equal(await receipts(p),1);
    });
  }
  await test('synchronous double submission sends only one event',async p=>{
    await enter(p);await reason(p).selectOption('wrong_word');await hold(p,'flag-save');
    await submit(p).evaluate(b=>{b.click();b.click();});const row=await held(p,'flag-save');
    assert.equal((await rpc(p)).length,1);await release(p,row);await confirmed(p);assert.equal(await receipts(p),1);
  });
  await test('permission revision changed: no silent reissue',async p=>{
    await enter(p);await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{revision:18}));
    await send(p);await route(p).getByRole('status').filter({hasText:/Report not confirmed\./}).waitFor();
    await lesson(p).waitFor();assert.equal(await form(p).count(),0);assert.equal(await receipts(p),0);
    assert.equal((await rpc(p)).length,1);
  });
  await test('denied after revocation remains blocked without fallback',async p=>{
    await enter(p);await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{mode:'disabled'}));
    await send(p);await waitBlocked(p);assert.equal(await form(p).count(),0);assert.equal(await receipts(p),0);
  });
  await test('silent owner switch before dispatch cannot submit',async p=>{
    await enter(p);await p.evaluate(()=>window.__ol2.silent(window.__ol2.b));await send(p);await waitBlocked(p);
    assert.equal((await rpc(p)).length,0);assert.equal(await receipts(p),0);
  });
  for(const transition of ['topic','language','offline','hidden','A-B-A','sign-out','refresh']){
    await test('late committed receipt after '+transition+' cannot update new frame or replay',async p=>{
      await enter(p);await hold(p,'flag-save');await send(p);const row=await held(p,'flag-save');
      if(transition==='topic')await open(p,'animals');
      if(transition==='language'){await lang(p).selectOption('my');await open(p);}
      if(transition==='offline'){await p.evaluate(()=>window.__ol2.online(false));await waitBlocked(p);}
      if(transition==='hidden'){await p.evaluate(()=>window.__ol2.hidden(true));await waitBlocked(p);}
      if(transition==='A-B-A'){await p.evaluate(()=>{window.__ol2.actor(window.__ol2.b);window.__ol2.actor(window.__ol2.a);});await waitReady(p);}
      if(transition==='sign-out'){await route(p).getByRole('button',{name:'Sign out',exact:true}).click();await route(p).waitFor({state:'detached'});}
      if(transition==='refresh'){await refresh(p).click();await lesson(p).waitFor();}
      await release(p,row);assert.equal(await form(p).count(),0);assert.equal((await rpc(p)).length,1);assert.equal(await receipts(p),1);
    },{initial:{both:true}});
  }
  await test('closing an uncertain report abandons retry without deleting server record',async p=>{
    await enter(p);await fault(p,'lost');await send(p);await state(p,'uncertain');
    const before=await rows(p);await form(p).getByRole('button',{name:'Close (may be saved)',exact:true}).click();
    assert.equal(await form(p).count(),0);assert.deepEqual(await rows(p),before);assert.equal((await rpc(p)).length,1);
  });
  await test('flag editor coexists with all prior controls; adjacent lesson invalidates report and audio',async p=>{
    await enter(p);await p.locator('[data-ol2-audio-prefs-state="ready"]').waitFor();
    await show(p);await loadAudio(p,q=>route(q).locator('[data-ol2-preferred-play]'));
    const old=await audio(p).elementHandle();await reason(p).selectOption('needs_review');await notes(p).fill('unsent');
    await route(p).getByRole('button',{name:'Next lesson',exact:true}).click();
    await p.waitForFunction(()=>document.querySelector('#ol2-chart-topic')?.value==='animals');await lesson(p).waitFor();
    assert.equal(await form(p).count(),0);assert.equal(await old.evaluate(a=>a.paused&&!a.hasAttribute('src')),true);
    assert.equal((await urls(p)).live.length,0);assert.equal((await rpc(p)).length,0);
  },{media:true,initial:{ratingGrant:true}});
  console.log('OL2_S3_FLAG_BROWSER_PASS '+count);
}
