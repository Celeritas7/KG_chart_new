import assert from 'node:assert/strict';

// Actual App with isolated media responses, no hosted users or objects.
export async function runLessonGalleryTests(h){
  const {scenario,route,lesson,waitReady,waitBlocked,open,hold,held,release,urls,proofs,fetches,fault,refresh}=h;
  const toggle=p=>lesson(p).locator('[data-ol2-gallery-toggle]');
  const pictures=p=>lesson(p).locator('[data-ol2-word-media] img');
  const status=p=>lesson(p).locator('[data-ol2-gallery-status]');
  const card=(p,i)=>lesson(p).locator('[data-ol2-word-media]').nth(i);
  const ready=async(p,n)=>p.waitForFunction(expected=>
    [...document.querySelectorAll('[data-ol2-chart-lesson] [data-ol2-word-media] img')]
      .filter(img=>img.complete&&img.naturalWidth===1).length===expected,n);
  for(const viewport of [{width:390,height:844},{width:1360,height:900}]){
    await scenario('Gallery one tap, three verified pictures and independent voice '+viewport.width,async p=>{
      await waitReady(p);await open(p);
      assert.deepEqual(await fetches(p),[]);assert.deepEqual(await proofs(p),[]);
      await toggle(p).click();await ready(p,3);
      assert.equal(await toggle(p).getAttribute('aria-pressed'),'true');
      assert.match(await status(p).innerText(),/3\/3 pictures shown/);
      assert.equal((await urls(p)).live.length,3);
      assert.equal((await fetches(p)).length,3);
      assert.equal(new Set((await fetches(p)).map(f=>f.body.word_id)).size,3);
      assert.ok((await fetches(p)).every(f=>f.body.kind==='image'&&f.body.topic_id==='food'&&f.body.permission_revision===17&&f.hasSignal));
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      const buttonBox=await toggle(p).boundingBox();assert.ok(buttonBox.height>=44&&buttonBox.width>=44);
      await card(p,0).getByRole('button',{name:'Male audio',exact:true}).click();
      await card(p,0).locator('audio').waitFor();
      assert.equal(await pictures(p).count(),3);
      await toggle(p).click();
      assert.equal(await pictures(p).count(),0);assert.equal((await urls(p)).live.length,1);
      await card(p,0).getByRole('button',{name:'Stop audio',exact:true}).click();
      assert.equal((await urls(p)).live.length,0);
    },{initial:{galleryWords:3},viewport});
  }
  await scenario('Gallery bounds parallel requests and cancels late responses',async p=>{
    await waitReady(p);await open(p);await hold(p,'binary');await hold(p,'binary');
    await toggle(p).click();
    await p.waitForFunction(()=>window.__ol2.waiting().filter(x=>x.kind==='binary').length===2);
    const rows=await p.evaluate(()=>window.__ol2.waiting().filter(x=>x.kind==='binary'));
    assert.equal((await fetches(p)).length,2,'At most two picture requests before either completes');
    await toggle(p).click();
    for(const row of rows)await release(p,row);
    assert.equal(await pictures(p).count(),0);assert.equal((await urls(p)).created.length,0);
    assert.equal((await fetches(p)).length,2,'Hide cancels the queued third picture');
  },{initial:{galleryWords:3}});
  await scenario('Gallery unavailable picture can be retried without dropping the other words',async p=>{
    await waitReady(p);await open(p);await fault(p,'proof','missing');await toggle(p).click();await ready(p,2);
    const failed=lesson(p).locator('[data-ol2-media-state="unavailable"]');
    await failed.waitFor();assert.equal(await failed.count(),1);
    await failed.getByRole('button',{name:'Retry picture',exact:true}).click();await ready(p,3);
    assert.equal((await urls(p)).live.length,3);
    await card(p,0).getByRole('button',{name:'Close picture',exact:true}).click();
    assert.equal(await pictures(p).count(),2);assert.equal((await urls(p)).live.length,2);
    await card(p,0).getByRole('button',{name:'Show picture',exact:true}).click();await ready(p,3);
  },{initial:{galleryWords:3}});
  for(const transition of ['topic','refresh','offline','sign-out']){
    await scenario('Gallery releases all pictures and fences queued responses on '+transition,async p=>{
      await waitReady(p);await open(p);await hold(p,'binary');await hold(p,'binary');await toggle(p).click();
      await p.waitForFunction(()=>window.__ol2.waiting().filter(x=>x.kind==='binary').length===2);
      const rows=await p.evaluate(()=>window.__ol2.waiting().filter(x=>x.kind==='binary'));
      await hold(p,'binary'); // Hold the third request before allowing a worker to advance.
      await release(p,rows[0]);await ready(p,1);
      await p.waitForFunction(()=>window.__ol2.waiting().filter(x=>x.kind==='binary').length===2 && window.__ol2Media.fetches().length===3);
      const remaining=await p.evaluate(()=>window.__ol2.waiting().filter(x=>x.kind==='binary'));
      if(transition==='topic')await open(p,'animals');
      if(transition==='refresh'){await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{revision:18}));await refresh(p).click();await lesson(p).waitFor();}
      if(transition==='offline'){await p.evaluate(()=>window.__ol2.online(false));await waitBlocked(p);}
      if(transition==='sign-out'){await route(p).getByRole('button',{name:'Sign out',exact:true}).click();await route(p).waitFor({state:'detached'});}
      for(const row of remaining)await release(p,row);
      assert.equal(await pictures(p).count(),0);assert.equal((await urls(p)).live.length,0);
    },{initial:{galleryWords:3}});
  }
  await scenario('Gallery denial closes the view and releases previously displayed media',async p=>{
    await waitReady(p);await open(p);await hold(p,'binary');await hold(p,'binary');await toggle(p).click();
    await p.waitForFunction(()=>window.__ol2.waiting().filter(x=>x.kind==='binary').length===2);
    const rows=await p.evaluate(()=>window.__ol2.waiting().filter(x=>x.kind==='binary'));
    await hold(p,'binary');await release(p,rows[0]);await ready(p,1);
    await p.waitForFunction(()=>window.__ol2.waiting().filter(x=>x.kind==='binary').length===2);
    const remaining=await p.evaluate(()=>window.__ol2.waiting().filter(x=>x.kind==='binary'));
    await p.evaluate(()=>window.__ol2.change(window.__ol2.a,{mode:'disabled'}));
    await release(p,remaining[0]);await waitBlocked(p);
    await release(p,remaining[1]);
    assert.equal(await pictures(p).count(),0);assert.equal((await urls(p)).live.length,0);
  },{initial:{galleryWords:3}});
  await scenario('Gallery hides local colour swatches and does not request them',async p=>{
    await waitReady(p);await open(p,'colours');
    assert.equal(await toggle(p).count(),0);assert.deepEqual(await fetches(p),[]);
    assert.equal(await lesson(p).locator('[data-ol2-colour-swatch]').count(),1);
  },{initial:{colours:true}});
  await scenario('Long lessons retain individual picture access without an unbounded batch',async p=>{
    await waitReady(p);await open(p);
    assert.equal(await toggle(p).count(),0);assert.equal(await lesson(p).getByRole('button',{name:'Show picture',exact:true}).count(),25);
    await card(p,0).getByRole('button',{name:'Show picture',exact:true}).click();await ready(p,1);
    assert.equal((await fetches(p)).length,1);
  },{initial:{galleryWords:25}});
  console.log('KG_RESTRICTED_LESSON_GALLERY_BROWSER_PASS');
}
