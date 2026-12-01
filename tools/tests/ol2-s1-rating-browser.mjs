// S1: actual restricted App/Auth/controller, with isolated OL1B RPC transport.
import assert from 'node:assert/strict';
export async function runOnlineRatingTests(h){
  const {scenario,route,lesson,lang,topic,refresh,waitReady,waitBlocked,waitChecking,open,hold,held,release,show,loadAudio,audio,urls}=h;
  const editor=p=>route(p).locator('[data-ol2-rating-state]');
  const control=p=>route(p).getByRole('button',{name:'Open rating',exact:true});
  const current=p=>editor(p).locator('[data-ol2-rating-current]');
  const choice=p=>editor(p).locator('[data-ol2-rating-select]');
  const save=p=>editor(p).getByRole('button',{name:'Save rating',exact:true});
  const retry=p=>editor(p).getByRole('button',{name:'Retry exact save',exact:true});
  const state=(p,x)=>p.locator('[data-ol2-rating-state="'+x+'"]').waitFor();
  const rpc=p=>p.evaluate(()=>window.__ol2Ratings.calls());
  const saves=async p=>(await rpc(p)).filter(x=>x.operation==='save');
  const record=(p,lang='ja',actor='a')=>p.evaluate(([l,a])=>window.__ol2Ratings.record(window.__ol2[a],l),[lang,actor]);
  const receipts=p=>p.evaluate(()=>window.__ol2Ratings.receiptCount());
  const fault=(p,op,type)=>p.evaluate(([o,t])=>window.__ol2Ratings.fault(o,t),[op,type]);
  const grant={ratingGrant:true};
  const run=(name,fn,opts={})=>scenario('S1 '+name,fn,{rating:true,media:false,...opts,initial:{...grant,...opts.initial}});
  let count=0;
  async function test(...a){await run(...a);++count;}
  async function enter(p){await waitReady(p);await open(p);await control(p).click();await state(p,'ready');}
  async function choose(p,v){await choice(p).selectOption(v);await save(p).click();}
  async function waitSaved(p){await editor(p).getByRole('status').filter({hasText:/Rating saved|Save confirmed/}).waitFor();await state(p,'ready');}
  await test('gate OFF leaves the text-only reader unchanged',async p=>{
    await waitReady(p);await open(p);assert.equal(await control(p).count(),0);assert.deepEqual(await rpc(p),[]);
  },{rating:false});
  await scenario('S1 no progress grant yields no editor and no rating POST',async p=>{
    await waitReady(p);await open(p);assert.equal(await control(p).count(),0);assert.deepEqual(await rpc(p),[]);
  },{rating:true,media:false});++count;
  await test('Chart OFF cannot open restricted ratings',async p=>{
    await p.waitForFunction(()=>window.__ol2.raw().includes('kg_chart_languages'));
    assert.equal(await route(p).count(),0);assert.deepEqual(await rpc(p),[]);
  },{enabled:false,legacy:true});
  await test('legacy and offline route remain separate',async p=>{
    await p.waitForFunction(()=>window.__ol2.raw().includes('kg_chart_languages'));
    assert.equal(await route(p).count(),0);assert.deepEqual(await rpc(p),[]);
  },{initial:{offlineAdapter:true},legacy:true});
  await test('existing verified legacy account remains unchanged',async p=>{
    await p.waitForFunction(()=>window.__ol2.raw().includes('kg_chart_languages'));
    assert.equal(await route(p).count(),0);assert.deepEqual(await rpc(p),[]);
  },{initial:{legacy:true},legacy:true});
  await test('read historical baseline, explicitly save, remove and preserve tombstone version',async p=>{
    await enter(p);assert.match(await current(p).innerText(),/Understand but can't use/);
    assert.equal(await save(p).isDisabled(),true);assert.equal((await saves(p)).length,0);
    await choose(p,'2');await waitSaved(p);
    assert.match(await current(p).innerText(),/Can't use in conversation/);
    assert.equal(await save(p).isDisabled(),true);
    assert.deepEqual(await record(p),{version:1,rating:2,count:4});
    await choose(p,'clear');await waitSaved(p);
    assert.match(await current(p).innerText(),/Not rated/);
    assert.deepEqual(await record(p),{version:2,rating:null,count:0});
    assert.equal(await choice(p).locator('option[value="clear"]').evaluate(option=>option.disabled),true);
    await choose(p,'1');await waitSaved(p);
    assert.deepEqual(await record(p),{version:3,rating:1,count:1});
    const posted=await saves(p);
    assert.deepEqual(posted.map(x=>x.args.p_expected_version),[0,1,2]);
    assert.equal(new Set(posted.map(x=>x.args.p_event_id)).size,3);
    for(const x of await rpc(p)){
      assert.equal(x.method,'POST');assert.equal(x.cache,'no-store');assert.equal(x.credentials,'omit');
      assert.equal(x.redirect,'error');assert.equal(x.profile,'public');
      assert.equal(x.id,'11000000-0000-4000-8000-000000000001');
      assert.equal(x.args.p_expected_revision,17);assert.equal(x.args.p_kind,'rating');
      assert.equal(x.args.p_language,'ja');assert.equal(x.args.p_vocabulary,'22000000-0000-4000-8000-000000000001');
      assert.equal(Object.hasOwn(x.args,'owner_id'),false);
      assert.match(x.url,/\/rest\/v1\/rpc\/kg_chart_ol1b_(progress_state|save_progress)$/);
    }
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile overflow');
  });
  for(const type of ['revision','bad-version','bad-value','network','extra']){
    await test('reject malformed or unavailable baseline: '+type,async p=>{
      await waitReady(p);await open(p);await fault(p,'state',type);await control(p).click();await state(p,'error');
      assert.equal(await save(p).count(),0);assert.equal((await saves(p)).length,0);
    });
  }
  await test('a historical version at the safe ceiling is read-only',async p=>{
    await p.evaluate(()=>window.__ol2Ratings.setRecord(window.__ol2.a,'ja',{version:9007199254740990,rating:3,count:8}));
    await enter(p);assert.match(await editor(p).innerText(),/version limit reached/);assert.equal(await save(p).count(),0);
  });
  for(const type of ['lost','wrong-event','wrong-version','wrong-revision']){
    await test('uncertain or malformed ACK retries only the original event: '+type,async p=>{
      await enter(p);await fault(p,'save',type);await choose(p,'2');await state(p,'uncertain');
      const original=(await saves(p))[0];assert.equal(await receipts(p),1);
      assert.equal(await choice(p).count(),0);
      await retry(p).click();await waitSaved(p);
      assert.deepEqual((await saves(p))[1].args,original.args);
      assert.deepEqual(await record(p),{version:1,rating:2,count:4});
      assert.equal(await receipts(p),1);
    });
  }
  await test('after lost ACK, show newer server rating without overwriting it',async p=>{
    await enter(p);await fault(p,'save','lost');await choose(p,'2');await state(p,'uncertain');
    await p.evaluate(()=>window.__ol2Ratings.setRecord(window.__ol2.a,'ja',{version:2,rating:5,count:5}));
    await retry(p).click();await waitSaved(p);
    assert.match(await current(p).innerText(),/Don't know/);
    assert.match(await editor(p).innerText(),/newer server rating/);
    assert.equal(await receipts(p),1);
  });
  await test('record conflict refreshes without silent rebase or write',async p=>{
    await enter(p);
    await p.evaluate(()=>window.__ol2Ratings.setRecord(window.__ol2.a,'ja',{version:1,rating:3,count:4}));
    await choose(p,'1');
    await route(p).getByRole('status').filter({hasText:'Rating not confirmed.'}).waitFor();
    await lesson(p).waitFor();assert.equal(await editor(p).count(),0);assert.equal((await saves(p)).length,1);assert.equal(await receipts(p),0);
    await control(p).click();await state(p,'ready');assert.match(await current(p).innerText(),/Can't write/);
    assert.equal(await save(p).isDisabled(),true);
  });
  await test('permission revision changed before save; never reissue with new revision',async p=>{
    await enter(p);
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{revision:18,features:['chart']}));
    await choose(p,'1');await route(p).getByRole('status').filter({hasText:'Rating not confirmed.'}).waitFor();
    await lesson(p).waitFor();assert.equal(await control(p).count(),0);
    assert.equal((await saves(p)).length,1);assert.equal(await receipts(p),0);
  });
  await test('revocation during baseline read cannot show a stale rating',async p=>{
    await waitReady(p);await open(p);await hold(p,'rating-state');await control(p).click();const row=await held(p,'rating-state');
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{mode:'disabled'}));
    await refresh(p).click();await waitBlocked(p);await release(p,row);
    assert.equal(await editor(p).count(),0);assert.equal((await saves(p)).length,0);
  });
  await test('one synchronous confirmation despite double click',async p=>{
    await enter(p);await hold(p,'rating-save');await choice(p).selectOption('2');
    await save(p).evaluate(b=>{b.click();b.click();});
    const row=await held(p,'rating-save');assert.equal((await saves(p)).length,1);
    await release(p,row);await waitSaved(p);assert.equal(await receipts(p),1);
  });
  for(const transition of ['language','topic','offline','A-B-A','sign-out']){
    await test('late committed ACK after '+transition+' never updates a new frame or replays',async p=>{
      await enter(p);await hold(p,'rating-save');await choose(p,'2');const row=await held(p,'rating-save');
      if(transition==='language'){await lang(p).selectOption('my');await open(p);}
      if(transition==='topic')await open(p,'animals');
      if(transition==='offline'){await p.evaluate(()=>window.__ol2.online(false));await waitBlocked(p);}
      if(transition==='A-B-A'){await p.evaluate(()=>{window.__ol2.actor(window.__ol2.b);window.__ol2.actor(window.__ol2.a);});await waitReady(p);}
      if(transition==='sign-out'){await route(p).getByRole('button',{name:'Sign out',exact:true}).click();await route(p).waitFor({state:'detached'});}
      await release(p,row);
      assert.equal(await editor(p).count(),0);assert.equal((await saves(p)).length,1);assert.equal(await receipts(p),1);
      assert.deepEqual(await record(p),{version:1,rating:2,count:4});
    },{initial:{both:true}});
  }
  await test('silent session change before dispatch cannot write to another account',async p=>{
    await enter(p);
    await p.evaluate(()=>window.__ol2.silent(window.__ol2.b));
    await choose(p,'2');await waitBlocked(p);
    assert.equal((await saves(p)).length,0);assert.equal(await receipts(p),0);
  });
  await test('closing editor during commit abandons retry, reopening reads server baseline',async p=>{
    await enter(p);await hold(p,'rating-save');await choose(p,'2');const row=await held(p,'rating-save');
    await editor(p).getByRole('button',{name:'Close and check later',exact:true}).click();
    await control(p).click();await state(p,'ready');assert.match(await current(p).innerText(),/Can't use in conversation/);
    await release(p,row);assert.equal((await saves(p)).length,1);assert.equal(await receipts(p),1);assert.equal(await save(p).isDisabled(),true);
  });
  await test('rating editor and protected media coexist; adjacent lesson clears both',async p=>{
    await enter(p);await show(p);await loadAudio(p);
    const old=await audio(p).elementHandle();
    await route(p).getByRole('button',{name:'Next lesson',exact:true}).click();
    await p.waitForFunction(()=>document.querySelector('#ol2-chart-topic')?.value==='animals');await lesson(p).waitFor();
    assert.equal(await editor(p).count(),0);assert.equal(await old.evaluate(a=>a.paused&&!a.hasAttribute('src')),true);
    assert.equal((await urls(p)).live.length,0);assert.equal((await saves(p)).length,0);
  },{media:true});
  console.log('OL2_S1_RATING_BROWSER_PASS '+count);
}
