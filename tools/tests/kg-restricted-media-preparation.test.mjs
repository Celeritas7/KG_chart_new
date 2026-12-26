import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {applyPictureReview,buildPlan,boundedDownload,detectedMime,prepareMedia,sha256,
  PROJECT,BUCKET,TOPICS,PUBLIC_BASE,EXT} from '../kg-prepare-restricted-media.mjs';
import {checkSourceBinding,stageSql,publishSql,disableSql,verifyCopyReceipts} from '../kg-restricted-media-sql.mjs';
import {fnv1a8,norm} from '../audit-kg-private-media.mjs';

const id=n=>'20000000-0000-0000-0000-'+String(n).padStart(12,'0');
const aid=n=>'e2030000-0000-0000-0000-'+String(n).padStart(12,'0');
const word=(n,topic='animals',english='Dog',native="  e\u0301  O'Brien  ")=>({
  word_id:id(n),topic_id:topic,english_text:english,native_text:native,image_filename:'dog.jpg'});
const snapshot=words=>({project_ref:PROJECT,language:'mr',topics:TOPICS,words});
const catalog=words=>({lang:'mr',m:words.map(w=>fnv1a8(w.native_text)),f:words.map(w=>fnv1a8(w.native_text))});
const json=v=>Buffer.from(JSON.stringify(v,null,2)+'\n');
const image=Buffer.from([137,80,78,71,13,10,26,10,0,1,2,3]);
const audio=Buffer.from('ID3synthetic-control-flow-fixture');
const decoded=(bytes,mime)=>({mime_type:mime,byte_size:bytes.length,sha256_hex:sha256(bytes),
  ...(mime.startsWith('image/')?{format:'PNG',width:1,height:1}:{codec:'mp3',duration_seconds:1,sample_rate:24000,channels:1})});
const fakeDecode=async(path,mime)=>decoded(await readFile(path),mime);
function fixture(words=[word(1)]) {
  const source=snapshot(words), c=catalog(words), plan=buildPlan(source,c);
  const assets=plan.candidates.map((a,i)=>{
    const bytes=a.kind==='image'?image:audio, mime=a.kind==='image'?'image/png':'audio/mpeg';
    return {...a,asset_id:aid(i+1),mime_type:mime,file:'objects/'+aid(i+1)+EXT[mime],
      target:{bucket:BUCKET,path:'protected/'+aid(i+1)+EXT[mime]},
      source:{...a.source,declared_mime_type:mime},byte_size:bytes.length,sha256_hex:sha256(bytes),
      decode:decoded(bytes,mime)};
  });
  const manifest={contract:1,project_ref:PROJECT,bucket:BUCKET,language_code:'mr',topics:TOPICS,
    source_word_count:words.length,source_snapshot_sha256:sha256(json(source)),
    ready_for_copy:true,picture_gaps_accepted:false,assets,visuals:plan.visuals,unavailable:[]};
  return {source,c,manifest};
}
function pictureReview(raw,decision='accept') {
  const m=JSON.parse(raw);
  return json({contract:1,manifest_sha256:sha256(raw),review_type:'visual_correspondence',
    reviewed_at:'2026-01-01T00:00:00Z',entries:m.assets.filter(a=>a.kind==='image').map(a=>({
      asset_id:a.asset_id,word_id:a.word_id,source_path:a.source.path,sha256_hex:a.sha256_hex,
      decision,reason:decision==='accept'?'visual_match':'content_mismatch'}))});
}
function copyBundle(manifestBytes) {
  const manifest=JSON.parse(manifestBytes), digest=sha256(manifestBytes), files=new Map();
  const receipts=manifest.assets.map(a=>{
    const verified_at='2026-01-02T00:00:00Z';
    const receipt={contract:1,verifier:'kg-copy-restricted-media-v1',manifest_sha256:digest,
      identity:Object.fromEntries(['asset_id','word_id','language_code','topic_id','kind','voice','expected_source'].map(k=>[k,a[k]])),
      source:{...Object.fromEntries(['url','bucket','path','declared_mime_type'].map(k=>[k,a.source[k]])),
        mime_type:a.mime_type,byte_size:a.byte_size,sha256_hex:a.sha256_hex},
      target:{project_ref:PROJECT,bucket:BUCKET,path:a.target.path,mime_type:a.mime_type,
        byte_size:a.byte_size,sha256_hex:a.sha256_hex,decode:a.decode},
      verified_at,verification:'independent-private-storage-download'};
    const raw=json(receipt), file='receipts/'+a.asset_id+'.json'; files.set(file,raw);
    return {asset_id:a.asset_id,target_path:a.target.path,mime_type:a.mime_type,
      byte_size:a.byte_size,sha256_hex:a.sha256_hex,verified_at,
      verification_receipt_sha256:sha256(raw),receipt_file:file};
  });
  return {bundle:{contract:1,manifest_sha256:digest,project_ref:PROJECT,bucket:BUCKET,
    complete:true,expected_asset_count:manifest.assets.length,receipts},files};
}

test('source binding preserves raw text while filenames use exact client normalization',()=>{
  const w=word(1), plan=buildPlan(snapshot([w]),catalog([w]));
  const voices=plan.candidates.filter(a=>a.kind==='audio');
  assert.deepEqual(voices.map(a=>a.voice),['m','f']);
  assert.equal(voices[0].expected_source,w.native_text);
  assert.equal(voices[0].source.normalized_text,norm(w.native_text));
  assert.equal(voices[0].source.path,'audio/mr/m/'+fnv1a8(w.native_text)+'.mp3');
  assert.notEqual(voices[0].source.url,voices[1].source.url);
});
test('colour swatches require no picture and three aliases preserve database binding',()=>{
  const red={...word(1,'colours','Red','red'),image_filename:'red.jpg'};
  const pepper={...word(2,'vegetables','Green pepper','pepper'),image_filename:'green_pepper.jpg'};
  const p=buildPlan(snapshot([red,pepper]),catalog([red,pepper]));
  assert.equal(p.visuals.length,1); assert.equal(p.candidates.length,5);
  const picture=p.candidates.find(a=>a.kind==='image');
  assert.equal(picture.expected_source,'green_pepper.jpg');
  assert.equal(picture.source.path,'vegetables/green pepper.jpg');
  assert.equal(picture.source.url,PUBLIC_BASE+'vegetables/green%20pepper.jpg');
});
test('reject source scope changes, duplicates, emoji and arbitrary URLs before fetching',()=>{
  const good=snapshot([word(1)]);
  for(const bad of [{...good,project_ref:'another-project'},{...good,language:'ja'},
    {...good,topics:['food']},{...good,words:[word(1),word(1)]},
    snapshot([{...word(1),image_filename:'../private.png'}]),
    snapshot([{...word(1),image_filename:'https://example.invalid/x.png'}]),
    snapshot([{...word(1),image_filename:'emoji:dog'}])])
    assert.throws(()=>buildPlan(bad,catalog([word(1)])));
});
test('read-only download rejects redirects and enforces stream size without trusting headers',async()=>{
  let requests=0;
  await assert.rejects(boundedDownload('https://example.invalid/a.png',{fetchImpl:()=>{requests++;}}));
  assert.equal(requests,0);
  await assert.rejects(boundedDownload(PUBLIC_BASE+'animals/dog.jpg',{
    fetchImpl:async()=>new Response(image),maxBytes:5}),/byte limit/);
  await assert.rejects(boundedDownload(PUBLIC_BASE+'animals/dog.jpg',{
    fetchImpl:async()=>({ok:true,redirected:true,url:'https://example.invalid/redirect'})}),/redirect/);
  const result=await boundedDownload(PUBLIC_BASE+'animals/dog.jpg',{
    fetchImpl:async(url,options)=>{
      assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
      return new Response(image,{headers:{'Content-Type':'image/jpeg'}});
    }});
  assert.deepEqual(result.bytes,image);
  assert.equal(detectedMime(result.bytes),'image/png');
  assert.equal(result.mime_type,'image/jpeg');
});
test('preparation preserves existing bytes and records corrected private MIME',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'kg-media-prepare-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const w=word(1), source=join(directory,'source.json'), output=join(directory,'output');
  await writeFile(source,json(snapshot([w])));
  let sequence=0;
  const {manifest}=await prepareMedia({sourceFile:source,outputDir:output,uuid:()=>aid(++sequence),
    decodeImpl:fakeDecode,fetchImpl:async url=>url.endsWith('clips.json')?
      new Response(json(catalog([w])),{headers:{'Content-Type':'application/json'}}):
      new Response(url.endsWith('.mp3')?audio:image,{headers:{'Content-Type':url.endsWith('.mp3')?'audio/mpeg':'image/jpeg'}})});
  const picture=manifest.assets.find(a=>a.kind==='image');
  assert.equal(picture.mime_type,'image/png');assert.equal(picture.source.declared_mime_type,'image/jpeg');
  assert.ok(picture.file.endsWith('.png'));assert.deepEqual(await readFile(join(output,picture.file)),image);
  assert.equal(manifest.assets.length,3);assert.equal(manifest.unavailable.length,0);
  await assert.rejects(prepareMedia({sourceFile:source,outputDir:output,
    fetchImpl:async()=>new Response(json(catalog([w])),{headers:{'Content-Type':'application/json'}})}),/EEXIST/);
});
test('a missing requested voice is explicit and blocks readiness, with no voice substitution',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'kg-media-missing-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const w=word(1), source=join(directory,'source.json');await writeFile(source,json(snapshot([w])));
  let sequence=0;const urls=[];
  const c=catalog([w]);c.m=[];
  const {manifest}=await prepareMedia({sourceFile:source,outputDir:join(directory,'out'),
    allowMissingPictures:true,uuid:()=>aid(++sequence),decodeImpl:fakeDecode,fetchImpl:async url=>{
      urls.push(url);return url.endsWith('clips.json')?
        new Response(json(c),{headers:{'Content-Type':'application/json'}}):
        new Response(url.endsWith('.mp3')?audio:image,{headers:{'Content-Type':url.endsWith('.mp3')?'audio/mpeg':'image/png'}});
    }});
  assert.equal(manifest.ready_for_copy,false);assert.equal(manifest.unavailable[0].voice,'m');
  assert.equal(urls.filter(u=>u.includes('/audio/mr/f/')).length,1);
  assert.equal(urls.filter(u=>u.includes('/audio/mr/m/')).length,0);
});
test('visual review binds every image to exact bytes and can hold it without removing word audio',()=>{
  const {manifest}=fixture();manifest.picture_gaps_accepted=true;
  const raw=json(manifest), review=pictureReview(raw,'hold'), held=applyPictureReview(raw,review);
  assert.equal(held.assets.length,2);assert.equal(held.unavailable.length,1);
  assert.equal(held.unavailable[0].reason,'content_mismatch');assert.equal(held.picture_review.held,1);
  assert.equal(held.ready_for_copy,true);assert.equal(held.complete_picture_coverage,false);
  const wrong=JSON.parse(review);wrong.entries[0].sha256_hex='a'.repeat(64);
  assert.throws(()=>applyPictureReview(raw,json(wrong)),/exact original bytes/);
  wrong.entries=[];assert.throws(()=>applyPictureReview(raw,json(wrong)),/incomplete/);
  assert.throws(()=>applyPictureReview(Buffer.concat([raw,Buffer.from(' ')]),review),/another manifest/);
});
test('source validator rejects missing voices, duplicate resources, altered sources and silent image gaps',()=>{
  const {source,manifest}=fixture();
  assert.equal(checkSourceBinding(manifest,source),manifest);
  for(const mutate of [
    m=>m.assets.pop(),
    m=>m.assets[0].expected_source='different.png',
    m=>m.assets[1].source.url=PUBLIC_BASE+'audio/mr/f/00000000.mp3',
    m=>m.assets[1].asset_id=m.assets[0].asset_id,
    m=>m.assets[0].file='../x.png',
    m=>{m.unavailable.push(m.assets.shift());m.unavailable[0].reason='missing';}
  ]){const m=structuredClone(manifest);mutate(m);assert.throws(()=>checkSourceBinding(m,source));}
  const held=structuredClone(manifest);held.picture_gaps_accepted=true;
  held.unavailable.push({...held.assets.shift(),reason:'source_missing'});
  assert.equal(checkSourceBinding(held,source),held);
});
test('SQL separates the gate lock from current source validation and stages without invented proof',()=>{
  const {source,manifest}=fixture();const sql=stageSql(manifest,source);
  assert.ok(sql.indexOf('WHERE singleton FOR UPDATE;')<sql.indexOf('CREATE TEMP TABLE'));
  assert.ok(sql.includes("é  O''Brien"));assert.ok(sql.includes("WHERE t.language_code='mr'"));
  assert.ok(sql.includes("mime_type,'staged'"));assert.ok(!sql.includes("SET state='verified'"));
  assert.ok(!sql.includes('ON CONFLICT'));assert.ok(!sql.includes('GRANT'));
  assert.ok(disableSql(manifest).includes("SET state='disabled'"));
  assert.throws(()=>publishSql(manifest,source,[]),/Incomplete/);
});
test('publisher accepts only complete independent copy receipts bound to source and target',async()=>{
  const {source,manifest}=fixture(), raw=json(manifest), {bundle,files}=copyBundle(raw);
  const receipts=await verifyCopyReceipts(raw,bundle,p=>files.get(p));
  assert.equal(receipts.length,3);
  const sql=publishSql(manifest,source,receipts);
  assert.ok(sql.includes("r.state<>'staged'"));assert.ok(sql.includes('verification_receipt_sha256'));
  for(const edit of [
    b=>b.complete=false,b=>b.manifest_sha256='a'.repeat(64),b=>b.receipts.pop(),
    b=>b.receipts[0].receipt_file='../outside.json',
    b=>b.receipts[1]=b.receipts[0]
  ]){const b=structuredClone(bundle);edit(b);await assert.rejects(verifyCopyReceipts(raw,b,p=>files.get(p)));}
  await assert.rejects(verifyCopyReceipts(raw,bundle,async p=>Buffer.concat([files.get(p),Buffer.from(' ')])),/fingerprint/);
});
test('receipt metadata, an upload response or a self-delivery response cannot replace independent decode evidence',async()=>{
  const {manifest}=fixture(),raw=json(manifest);
  for(const edit of [
    r=>r.verification='upload-response',
    r=>r.target.path='protected/another.png',
    r=>r.source.sha256_hex='a'.repeat(64),
    r=>r.target.decode={},
    r=>r.identity.expected_source='another word',
    r=>r.target.project_ref='another-project'
  ]){
    const {bundle,files}=copyBundle(raw),p=bundle.receipts[0], receipt=JSON.parse(files.get(p.receipt_file));
    edit(receipt);const changed=json(receipt);files.set(p.receipt_file,changed);p.verification_receipt_sha256=sha256(changed);
    await assert.rejects(verifyCopyReceipts(raw,bundle,path=>files.get(path)));
  }
});
