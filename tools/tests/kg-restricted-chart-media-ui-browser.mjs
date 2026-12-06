import assert from 'node:assert/strict';

// Shared actual-App harness, fictional word/media bytes, no hosted calls.
export async function runRestrictedChartMediaUITests(h){
  const {scenario,route,lesson,waitReady,open,hold,held,release,urls,proofs,fetches,fault}=h;
  const first='22000000-0000-4000-8000-000000000001';
  const second='22000000-0000-4000-8000-000000000002';
  const media=(p,id=first)=>lesson(p).locator('[data-ol2-word-media="'+id+'"]');
  const button=(p,name,id=first)=>media(p,id).getByRole('button',{name,exact:true});
  const picture=(p,id=first)=>media(p,id).locator('[data-ol2-media-kind="image"] img');
  const player=(p,id=first)=>media(p,id).locator('audio');
  async function decoded(p,id=first){
    await picture(p,id).waitFor();
    await p.waitForFunction(word=>{
      const image=document.querySelector('[data-ol2-word-media="'+word+'"] [data-ol2-media-kind="image"] img');
      return image?.complete&&image.naturalWidth===1;
    },id);
  }
  async function audioReady(p,id=first){
    await player(p,id).waitFor();
    await p.waitForFunction(word=>document.querySelector('[data-ol2-word-media="'+word+'"] audio')?.readyState>=2,id);
  }
  async function touchTarget(control){
    const box=await control.boundingBox();
    assert.ok(box&&box.width>=44&&box.height>=44,'Media actions have at least 44px touch targets');
  }
  async function noOverflow(p){
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,
      'The media card must not widen the page');
    assert.equal(await lesson(p).locator('article').evaluateAll(cards=>cards.every(card=>card.scrollWidth<=card.clientWidth+1)),true,
      'The picture, labels and native audio controls must fit their cards');
  }
  let passed=0;
  async function check(name,run,options){await scenario('Chart media UI '+name,run,options);++passed;}

  for(const viewport of [{width:390,height:844},{width:1360,height:900}]){
    await check('original card layout and keyboard controls at '+viewport.width+'px',async p=>{
      await waitReady(p);await open(p);
      assert.equal(await route(p).locator('img[src="./icons/kg-brand.svg?v=2"]').count(),1);
      const visual=media(p).locator('[data-chart-word-visual]');
      const text=media(p).locator('[data-chart-word-text]');
      const controls=media(p).locator('[data-ol2-audio-controls]');
      const v=await visual.boundingBox(),t=await text.boundingBox(),a=await controls.boundingBox();
      assert.ok(v&&t&&a);
      assert.ok(Math.abs(v.width-v.height)<=1,'The original picture area remains square');
      assert.ok(v.y+v.height<=t.y+1,'Picture area precedes the word and hint');
      assert.ok(t.y+t.height<=a.y+1,'Pronunciation controls follow the word text');
      assert.deepEqual(await proofs(p),[],'Opening the lesson does not authorize media prefetch');
      assert.deepEqual(await fetches(p),[],'Opening the lesson does not download media');
      for(const name of ['Show picture','Male audio','Female audio'])await touchTarget(button(p,name));

      await button(p,'Show picture').focus();await button(p,'Show picture').press('Enter');
      await decoded(p);
      assert.equal(await button(p,'Close picture').evaluate(e=>e===document.activeElement),true,'Keyboard focus stays with the picture action');
      assert.equal(await visual.locator('img').count(),1,'Verified picture appears in the original image area');
      assert.match(await picture(p).getAttribute('src'),/^blob:/);
      assert.equal(await button(p,'Show picture').count(),0,'Ready picture does not retain a misleading load control');
      await touchTarget(button(p,'Close picture'));
      await button(p,'Male audio').focus();await button(p,'Male audio').press('Space');
      await audioReady(p);await touchTarget(button(p,'Stop audio'));
      const pictureBox=await picture(p).boundingBox(),playerBox=await player(p).boundingBox(),cardBox=await media(p).boundingBox();
      assert.ok(pictureBox&&playerBox&&cardBox&&playerBox.width<=cardBox.width+1);
      assert.deepEqual((await fetches(p)).map(x=>[x.body.word_id,x.body.kind,x.body.voice]),[
        [first,'image',null],[first,'audio','m']
      ]);
      assert.equal((await urls(p)).live.length,2);
      await noOverflow(p);
      await button(p,'Close picture').click();await button(p,'Stop audio').click();
      assert.equal(await button(p,'Show picture').count(),1);
      assert.equal((await urls(p)).live.length,0);
    },{viewport});
  }

  await check('two word cards keep pictures and pronunciation with the selected word',async p=>{
    await waitReady(p);await open(p);
    assert.equal(await lesson(p).locator('[data-ol2-word-media]').count(),2);
    assert.deepEqual(await fetches(p),[]);
    await button(p,'Show picture',first).click();await decoded(p,first);
    const firstPicture=await picture(p,first).getAttribute('src');
    await button(p,'Male audio',first).click();await audioReady(p,first);
    const firstAudio=await player(p,first).getAttribute('src'),oldPlayer=await player(p,first).elementHandle();
    await button(p,'Show picture',second).click();await decoded(p,second);
    assert.equal(await picture(p,first).count(),0);
    assert.equal(await button(p,'Show picture',first).count(),1);
    assert.equal(await player(p,first).count(),1,'Changing the picture does not replace the independent audio slot');
    assert.ok((await urls(p)).revoked.includes(firstPicture));
    await button(p,'Female audio',second).click();await audioReady(p,second);
    assert.equal(await player(p,first).count(),0);
    assert.equal(await oldPlayer.evaluate(a=>a.paused&&!a.hasAttribute('src')),true);
    const result=await urls(p);
    assert.ok(result.revoked.includes(firstAudio));assert.equal(result.live.length,2);
    assert.deepEqual((await fetches(p)).map(x=>[x.body.word_id,x.body.kind,x.body.voice]),[
      [first,'image',null],[first,'audio','m'],[second,'image',null],[second,'audio','f']
    ]);
    await noOverflow(p);
    await button(p,'Close picture',second).click();await button(p,'Stop audio',second).click();
    assert.equal((await urls(p)).live.length,0);
  },{initial:{quizWords:true,pictureWords:true}});

  await check('cancel loading picture restores the card and fences the late response',async p=>{
    await waitReady(p);await open(p);await hold(p,'binary');
    await button(p,'Show picture').click();const row=await held(p,'binary');
    await media(p).locator('[data-ol2-media-kind="image"][data-ol2-media-state="loading"]').waitFor();
    assert.equal(await media(p).getByText('Word ja food',{exact:true}).isVisible(),true);
    await touchTarget(button(p,'Close picture'));await button(p,'Close picture').click();
    assert.equal(await button(p,'Show picture').isVisible(),true);
    await release(p,row);
    assert.equal(await picture(p).count(),0);assert.deepEqual((await urls(p)).created,[]);
    assert.equal((await fetches(p)).length,1,'Cancel never retries automatically');
    await button(p,'Show picture').click();await decoded(p);
    assert.equal((await fetches(p)).length,2);assert.equal((await urls(p)).created.length,1);
  });

  await check('unavailable picture preserves text and offers an explicit retry',async p=>{
    await waitReady(p);await open(p);await fault(p,'proof','missing');
    await button(p,'Show picture').click();
    await media(p).locator('[data-ol2-media-kind="image"][data-ol2-media-state="unavailable"]').waitFor();
    assert.equal(await media(p).getByText('Word ja food',{exact:true}).isVisible(),true);
    assert.equal(await picture(p).count(),0);
    assert.equal((await proofs(p)).length,1);assert.deepEqual(await fetches(p),[]);
    await touchTarget(button(p,'Retry picture'));
    await button(p,'Retry picture').focus();await button(p,'Retry picture').press('Enter');await decoded(p);
    assert.equal(await button(p,'Close picture').evaluate(e=>e===document.activeElement),true,'Retry retains keyboard focus inside the picture area');
    assert.equal((await proofs(p)).length,3);assert.equal((await fetches(p)).length,1);
    assert.equal((await urls(p)).created.length,1);
  });

  await check('colour swatch keeps the original picture area without a picture request',async p=>{
    await waitReady(p);await open(p,'colours');
    const swatch=media(p).locator('[data-chart-word-visual] [data-ol2-colour-swatch]');
    assert.equal(await swatch.isVisible(),true);
    assert.equal(await swatch.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(229, 57, 53)');
    assert.equal(await button(p,'Show picture').count(),0);
    assert.equal(await media(p).getByText('Word ja colours',{exact:true}).isVisible(),true);
    assert.equal(await button(p,'Male audio').count(),1);assert.equal(await button(p,'Female audio').count(),1);
    assert.deepEqual(await proofs(p),[]);assert.deepEqual(await fetches(p),[]);
    await noOverflow(p);
  },{initial:{colours:true}});
  console.log('KG_RESTRICTED_CHART_MEDIA_UI_BROWSER_PASS '+passed);
}
