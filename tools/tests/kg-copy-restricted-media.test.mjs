// All Storage calls and decoder results are fictional. Actual format/decoder
// validation lives in kg-media-decode.test.py; these tests cover copy authority,
// byte equality, immutable destinations and independent readback evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {manifestDigest, canonicalJson, validateManifest, runCopy, PROJECT, BUCKET, MAX_BYTES} from '../kg-copy-restricted-media.mjs';
import {fnv1a8} from '../audit-kg-private-media.mjs';
import {applyPictureReview} from '../kg-prepare-restricted-media.mjs';

const image = Buffer.from('fictional decoded image bytes');
const audio = Buffer.from('fictional decoded audio bytes');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const extension = mime => mime === 'audio/mpeg' ? '.mp3' : '.png';
const now = () => '2026-12-07T00:00:00.000Z';
const swatches = {red:'#e53935', blue:'#1e88e5', green:'#43a047', yellow:'#fdd835', orange:'#fb8c00',
  purple:'#8e24aa', pink:'#f06292', brown:'#795548', black:'#262626', white:'#ececec'};
const key = 'fictional-server-key-for-test-only';
const bucketConfig = () => ({id:BUCKET, name:BUCKET, public:false, file_size_limit:MAX_BYTES,
  allowed_mime_types:['audio/mpeg', 'image/jpeg', 'image/png', 'image/webp']});

function fixtureManifest() {
  const manifest = {contract:1, project_ref:PROJECT, bucket:BUCKET, language_code:'mr',
    topics:['animals', 'colours', 'food', 'vegetables'], source_word_count:59,
    ready_for_copy:true, assets:[], visuals:[], unavailable:[]};
  let wordNumber = 0, assetNumber = 1000;
  for (const [topic, count] of Object.entries({animals:13, colours:10, food:18, vegetables:18})) {
    for (let i = 0; i < count; i++) {
      const wordId = id(++wordNumber), text = `invented word ${wordNumber}`;
      if (topic === 'colours') manifest.visuals.push({word_id:wordId, topic_id:topic, language_code:'mr',
        english_text:Object.keys(swatches)[i], colour_code:Object.values(swatches)[i], kind:'local_swatch'});
      for (const [kind, voice] of [...(topic === 'colours' ? [] : [['image', null]]), ['audio', 'm'], ['audio', 'f']]) {
        const assetId = id(++assetNumber), mime = kind === 'image' ? 'image/png' : 'audio/mpeg';
        const source = kind === 'image' ? `picture_${wordNumber}.jpg` : text;
        const path = kind === 'image' ? `${topic}/${source}` : `audio/mr/${voice}/${fnv1a8(source)}.mp3`;
        const bytes = kind === 'image' ? image : audio;
        manifest.assets.push({asset_id:assetId, word_id:wordId, language_code:'mr', topic_id:topic,
          kind, voice, expected_source:source, mime_type:mime,
          source:{bucket:'vocabulary-assets', path,
            url:`https://${PROJECT}.supabase.co/storage/v1/object/public/vocabulary-assets/${path}`},
          target:{bucket:BUCKET, path:`protected/${assetId}${extension(mime)}`},
          file:`objects/${assetId}${extension(mime)}`, byte_size:bytes.length, sha256_hex:manifestDigest(bytes)});
      }
    }
  }
  return manifest;
}

async function packageFiles(t, manifest = fixtureManifest(), {holdPictures = []} = {}) {
  const root = await mkdtemp(join(tmpdir(), 'kg-copy-fixture-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  await mkdir(join(root, 'objects'));
  for (const asset of manifest.assets) await writeFile(join(root, asset.file), asset.kind === 'image' ? image : audio);
  const sources = [...manifest.assets, ...manifest.unavailable];
  const wordIds = [...new Set(sources.map(a => a.word_id))];
  const snapshot = {project_ref:PROJECT, language:'mr', topics:manifest.topics, words:wordIds.map((word_id, i) => {
    const rows = sources.filter(a => a.word_id === word_id), visual = manifest.visuals.find(v => v.word_id === word_id);
    return {word_id, topic_id:rows[0].topic_id, native_text:rows.find(a => a.kind === 'audio').expected_source,
      image_filename:rows.find(a => a.kind === 'image')?.expected_source || 'colour.jpg',
      english_text:visual?.english_text || `Word ${i + 1}`, sort_order:i + 1};
  })};
  const sourceBytes = JSON.stringify(snapshot, null, 2) + '\n';
  const catalog = {lang:'mr', m:[], f:[]};
  for (const asset of manifest.assets.filter(a => a.kind === 'audio')) catalog[asset.voice].push(fnv1a8(asset.expected_source));
  const catalogBytes = JSON.stringify(catalog, null, 2) + '\n';
  await writeFile(join(root, 'source-snapshot.json'), sourceBytes);
  await writeFile(join(root, 'audio-catalog.json'), catalogBytes);
  manifest.source_snapshot_sha256 = manifestDigest(sourceBytes); manifest.catalog_sha256 = manifestDigest(catalogBytes);
  if (holdPictures.length) manifest.picture_gaps_accepted = true;
  const byteManifest = JSON.stringify(manifest, null, 2) + '\n';
  const review = {contract:1, manifest_sha256:manifestDigest(byteManifest), review_type:'visual_correspondence',
    reviewed_at:now(), entries:manifest.assets.filter(a => a.kind === 'image').map(a => ({asset_id:a.asset_id,
      word_id:a.word_id, source_path:a.source.path, sha256_hex:a.sha256_hex,
      decision:holdPictures.includes(a.asset_id) ? 'hold' : 'accept', reason:'Fictional visual review for copy tests'}))};
  const reviewBytes = JSON.stringify(review, null, 2) + '\n';
  await writeFile(join(root, 'byte-verification-manifest.json'), byteManifest);
  await writeFile(join(root, 'picture-review.json'), reviewBytes);
  manifest = applyPictureReview(Buffer.from(byteManifest), Buffer.from(reviewBytes));
  const manifestPath = join(root, 'manifest.json'), raw = JSON.stringify(manifest, null, 2) + '\n';
  await writeFile(manifestPath, raw);
  return {root, manifest, manifestPath, hash:manifestDigest(raw)};
}
async function fakeDecode(path, mime) {
  const bytes = await readFile(path);
  return {mime_type:mime, byte_size:bytes.length, sha256_hex:manifestDigest(bytes), fixture:true};
}
function fakeStorage({bucket = bucketConfig(), corruptAt, wrongMimeAt, wrongSizeAt, failDownloadAt,
  existing = false, createFails = false} = {}) {
  const calls = [], objects = new Map();
  let downloadCount = 0;
  return {calls, objects,
    async getBucket(name) {calls.push(['getBucket', name]); return bucket ? {data:bucket, error:null} : {data:null, error:{statusCode:'404'}};},
    async createBucket(name, options) {
      calls.push(['createBucket', name, options]);
      if (createFails) return {data:null, error:{statusCode:'500'}};
      bucket = {id:name, name, public:options.public, file_size_limit:options.fileSizeLimit, allowed_mime_types:options.allowedMimeTypes};
      return {data:{name}, error:null};
    },
    from(name) {
      calls.push(['from', name]);
      return {
        async upload(path, bytes, options) {
          calls.push(['upload', path, options]);
          assert.equal(options.upsert, false);
          if (!objects.has(path)) objects.set(path, {bytes:Buffer.from(bytes), mime:options.contentType});
          return existing ? {data:null, error:{statusCode:'409', message:'fictional conflict'}} : {data:{path}, error:null};
        },
        async download(path) {
          calls.push(['download', path]);
          const ordinal = ++downloadCount, object = objects.get(path);
          if (ordinal === failDownloadAt) return {data:null, error:{statusCode:'503'}};
          let bytes = Buffer.from(object.bytes), mime = object.mime;
          if (ordinal === corruptAt) bytes[0] ^= 1;
          if (ordinal === wrongMimeAt) mime = 'text/html';
          if (ordinal === wrongSizeAt) bytes = bytes.subarray(1);
          return {data:new Blob([bytes], {type:mime}), error:null};
        },
      };
    },
  };
}
const apply = (p, storage, extra = {}) => runCopy({manifestPath:p.manifestPath, apply:true,
  approvedManifestSha256:p.hash, env:{KG_MEDIA_STORAGE_KEY:key}, createStorage:async () => storage,
  decode:fakeDecode, now, ...extra});

test('manifest scope, opaque paths, source host and duplicate identities fail closed', () => {
  for (const mutate of [m => m.project_ref = 'wrong-project', m => m.bucket = 'vocabulary-assets',
    m => m.assets[0].target.path = '../other.png', m => m.assets[0].file = '/tmp/other.png',
    m => m.assets[0].source.url = 'https://example.invalid/picture.png',
    m => m.assets[1].source.path = 'audio/mr/f/wrong.mp3', m => m.assets.push({...m.assets[0]})]) {
    const manifest = fixtureManifest(); mutate(manifest); assert.throws(() => validateManifest(manifest));
  }
  assert.equal(validateManifest(fixtureManifest()).assets.length, 167);
});

test('only the three explicit image aliases are accepted; declared MIME is independent', () => {
  const manifest = fixtureManifest(), asset = manifest.assets.find(a => a.topic_id === 'vegetables' && a.kind === 'image');
  asset.expected_source = 'green_pepper.jpg';
  asset.source.path = 'vegetables/green pepper.jpg';
  asset.source.url = `https://${PROJECT}.supabase.co/storage/v1/object/public/vocabulary-assets/vegetables/green%20pepper.jpg`;
  asset.source.declared_mime_type = 'image/jpeg';
  assert.doesNotThrow(() => validateManifest(manifest));
  asset.source.path = 'vegetables/arbitrary replacement.jpg';
  assert.throws(() => validateManifest(manifest));
});

test('dry run validates local bytes without reading a credential or opening Storage', async t => {
  const p = await packageFiles(t);
  const env = Object.defineProperty({}, 'KG_MEDIA_STORAGE_KEY', {get() {throw Error('credential read');}});
  const result = await runCopy({manifestPath:p.manifestPath, env, decode:fakeDecode,
    createStorage:async () => {throw Error('client created');}});
  assert.equal(result.dry_run, true); assert.equal(result.assets, 167); assert.equal(result.manifest_sha256, p.hash);
  await assert.rejects(readFile(join(p.root, 'copy-receipts.json')));
});

test('raw byte preparation remains local and cannot claim copy readiness without a visual review', async t => {
  const p = await packageFiles(t), raw = await readFile(join(p.root, 'byte-verification-manifest.json'));
  await writeFile(p.manifestPath, raw); p.hash = manifestDigest(raw);
  const storage = fakeStorage();
  const result = await runCopy({manifestPath:p.manifestPath, decode:fakeDecode,
    createStorage:async () => {throw Error('client created');}});
  assert.equal(result.dry_run, true); assert.equal(result.ready_for_copy, false);
  await assert.rejects(apply(p, storage), /visual picture review is required/);
  assert.deepEqual(storage.calls, []);
});

test('changed visual review or byte manifest fails before credentials in apply and reviewed dry run', async t => {
  for (const name of ['byte-verification-manifest.json', 'picture-review.json']) {
    const p = await packageFiles(t), storage = fakeStorage();
    const bytes = await readFile(join(p.root, name)); await writeFile(join(p.root, name), Buffer.concat([bytes, Buffer.from(' ')]));
    const env = Object.defineProperty({}, 'KG_MEDIA_STORAGE_KEY', {get() {throw Error('credential read');}});
    await assert.rejects(apply(p, storage, {env}), /Source evidence changed/);
    await assert.rejects(runCopy({manifestPath:p.manifestPath, decode:fakeDecode, env}), /Source evidence changed/);
    assert.deepEqual(storage.calls, []);
  }
});

test('a forged review with an updated file hash cannot silently remove a visual hold', async t => {
  const source = fixtureManifest(), held = source.assets.find(a => a.kind === 'image');
  const p = await packageFiles(t, source, {holdPictures:[held.asset_id]}), storage = fakeStorage();
  const review = JSON.parse(await readFile(join(p.root, 'picture-review.json')));
  review.entries.find(e => e.asset_id === held.asset_id).decision = 'accept';
  const bytes = JSON.stringify(review, null, 2) + '\n';
  await writeFile(join(p.root, 'picture-review.json'), bytes);
  p.manifest.picture_review.evidence_sha256 = manifestDigest(bytes);
  const raw = JSON.stringify(p.manifest, null, 2) + '\n';
  await writeFile(p.manifestPath, raw); p.hash = manifestDigest(raw);
  const env = Object.defineProperty({}, 'KG_MEDIA_STORAGE_KEY', {get() {throw Error('credential read');}});
  await assert.rejects(apply(p, storage, {env}), /differs from the exact visual picture review/);
  assert.deepEqual(storage.calls, []);
});

test('approval covers exact manifest bytes, including a harmless formatting change', async t => {
  const p = await packageFiles(t), storage = fakeStorage();
  await writeFile(p.manifestPath, JSON.stringify(p.manifest));
  await assert.rejects(apply(p, storage), /approval hash mismatch/);
  assert.deepEqual(storage.calls, []);
});

test('tampered local bytes fail before any credential read or remote write', async t => {
  const p = await packageFiles(t), storage = fakeStorage();
  const changed = Buffer.from(image); changed[0] ^= 1;
  await writeFile(join(p.root, p.manifest.assets[0].file), changed);
  const env = Object.defineProperty({}, 'KG_MEDIA_STORAGE_KEY', {get() {throw Error('credential read');}});
  await assert.rejects(apply(p, storage, {env}), /bytes differ/);
  assert.deepEqual(storage.calls, []);
});

test('unavailable media or missing voice coverage cannot become an apply package', async t => {
  const manifest = fixtureManifest(); const absent = manifest.assets.pop();
  manifest.unavailable.push({...absent, reason:'missing source'}); manifest.ready_for_copy = false;
  const p = await packageFiles(t, manifest), storage = fakeStorage();
  await assert.rejects(apply(p, storage), /complete reviewed/); assert.deepEqual(storage.calls, []);
});

test('explicit held pictures keep all voices and can complete only the reviewed 164 copies', async t => {
  const manifest = fixtureManifest();
  const missing = manifest.assets.filter(a => a.kind === 'image' && a.topic_id === 'food').slice(0, 3);
  manifest.assets = manifest.assets.filter(a => !missing.includes(a));
  manifest.unavailable = missing.map(a => ({word_id:a.word_id, language_code:a.language_code, topic_id:a.topic_id,
    kind:a.kind, voice:a.voice, expected_source:a.expected_source, source:a.source, reason:'Missing existing picture'}));
  manifest.picture_gaps_accepted = true;
  const p = await packageFiles(t, manifest), storage = fakeStorage();
  const result = await apply(p, storage);
  assert.equal(result.copies_verified, 164); assert.equal(result.unavailable, 3);
  const bundle = JSON.parse(await readFile(join(p.root, 'copy-receipts.json')));
  assert.equal(bundle.complete, true); assert.equal(bundle.expected_asset_count, 164); assert.equal(bundle.receipts.length, 164);
});

test('three missing pictures and three visual holds copy exactly the final 161 reviewed objects', async t => {
  const manifest = fixtureManifest();
  const missing = manifest.assets.filter(a => a.kind === 'image' && a.topic_id === 'food').slice(0, 3);
  manifest.assets = manifest.assets.filter(a => !missing.includes(a));
  manifest.unavailable = missing.map(a => ({word_id:a.word_id, language_code:a.language_code, topic_id:a.topic_id,
    kind:a.kind, voice:a.voice, expected_source:a.expected_source, source:a.source, reason:'Missing existing picture'}));
  manifest.picture_gaps_accepted = true;
  const held = manifest.assets.filter(a => a.kind === 'image' && a.topic_id === 'food').slice(0, 3);
  const p = await packageFiles(t, manifest, {holdPictures:held.map(a => a.asset_id)}), storage = fakeStorage();
  const result = await apply(p, storage);
  assert.equal(result.copies_verified, 161); assert.equal(result.unavailable, 6);
  assert.equal(p.manifest.picture_review.accepted, 43); assert.equal(p.manifest.picture_review.held, 3);
  assert.equal(storage.calls.filter(c => c[0] === 'upload').length, 161);
  assert.equal(storage.calls.filter(c => c[0] === 'upload').some(c => held.some(a => a.target.path === c[1])), false);
  const bundle = JSON.parse(await readFile(join(p.root, 'copy-receipts.json')));
  assert.equal(bundle.complete, true); assert.equal(bundle.expected_asset_count, 161); assert.equal(bundle.receipts.length, 161);
});

test('held pictures cannot disguise a missing voice or duplicate an available picture', async t => {
  for (const kind of ['audio', 'image']) {
    const manifest = fixtureManifest(), held = manifest.assets.find(a => a.kind === kind);
    manifest.assets.pop();
    manifest.unavailable = [{...held, reason:'Invented unavailable source'}]; manifest.picture_gaps_accepted = true;
    const p = await packageFiles(t, manifest), storage = fakeStorage();
    await assert.rejects(apply(p, storage)); assert.deepEqual(storage.calls, []);
  }
});

test('source snapshot tampering and catalog tampering fail before any Storage call', async t => {
  for (const name of ['source-snapshot.json', 'audio-catalog.json']) {
    const p = await packageFiles(t), storage = fakeStorage();
    await writeFile(join(p.root, name), '{}\n');
    await assert.rejects(apply(p, storage), /Source evidence changed/); assert.deepEqual(storage.calls, []);
  }
});

test('existing public or permissive buckets are rejected without upload or modification', async t => {
  const p = await packageFiles(t);
  for (const bucket of [{...bucketConfig(), public:true}, {...bucketConfig(), file_size_limit:null},
    {...bucketConfig(), allowed_mime_types:['image/*', 'audio/mpeg']}]) {
    const storage = fakeStorage({bucket});
    await assert.rejects(apply(p, storage), /bucket configuration mismatch/);
    assert.equal(storage.calls.some(c => c[0] === 'createBucket' || c[0] === 'upload'), false);
    assert.equal(JSON.parse(await readFile(join(p.root, 'copy-receipts.json'))).complete, false);
  }
});

test('new bucket is private, copies never overwrite, and every independent readback has a bound receipt', async t => {
  const p = await packageFiles(t), storage = fakeStorage({bucket:null});
  const result = await apply(p, storage);
  assert.equal(result.copies_verified, 167);
  assert.deepEqual(storage.calls.find(c => c[0] === 'createBucket'), ['createBucket', BUCKET,
    {public:false, fileSizeLimit:MAX_BYTES, allowedMimeTypes:['audio/mpeg', 'image/jpeg', 'image/png', 'image/webp']}]);
  assert.equal(storage.calls.filter(c => c[0] === 'upload').length, 167);
  assert.equal(storage.calls.filter(c => c[0] === 'download').length, 167);
  const bundle = JSON.parse(await readFile(join(p.root, 'copy-receipts.json')));
  assert.equal(bundle.complete, true); assert.equal(bundle.receipts.length, 167); assert.equal(bundle.manifest_sha256, p.hash);
  const item = bundle.receipts[0], bytes = await readFile(join(p.root, item.receipt_file));
  assert.equal(manifestDigest(bytes), item.verification_receipt_sha256);
  const receipt = JSON.parse(bytes);
  assert.equal(bytes.toString(), canonicalJson(receipt));
  assert.equal(receipt.manifest_sha256, p.hash); assert.equal(receipt.identity.asset_id, item.asset_id);
  assert.equal(receipt.source.sha256_hex, receipt.target.sha256_hex);
  assert.equal(receipt.target.path, item.target_path); assert.equal(receipt.target.decode.sha256_hex, item.sha256_hex);
  assert.equal(receipt.verification, 'independent-private-storage-download');
});

test('upload conflicts resume only after full independent byte and decoder equality', async t => {
  const p = await packageFiles(t), storage = fakeStorage({existing:true});
  assert.equal((await apply(p, storage)).copies_verified, 167);
  assert.equal(storage.calls.filter(c => c[0] === 'download').length, 167);
});

test('altered, differently typed or short private objects never produce complete receipts', async t => {
  const p = await packageFiles(t);
  for (const alteration of [{corruptAt:1}, {wrongMimeAt:1}, {wrongSizeAt:1}]) {
    const storage = fakeStorage({...alteration, existing:true});
    await assert.rejects(apply(p, storage));
    const bundle = JSON.parse(await readFile(join(p.root, 'copy-receipts.json')));
    assert.equal(bundle.complete, false); assert.equal(bundle.receipts.length, 0);
    assert.equal(storage.calls.filter(c => c[0] === 'upload').length, 1);
  }
});

test('partial remote failure retains explicit incomplete evidence and stops further uploads', async t => {
  const p = await packageFiles(t), storage = fakeStorage({failDownloadAt:3});
  await assert.rejects(apply(p, storage), /readback failed/);
  const bundle = JSON.parse(await readFile(join(p.root, 'copy-receipts.json')));
  assert.equal(bundle.complete, false); assert.equal(bundle.receipts.length, 2); assert.equal(bundle.expected_asset_count, 167);
  assert.equal(storage.calls.filter(c => c[0] === 'upload').length, 3);
});

test('private readback decoder rejection prevents receipt even when upload and hashes match', async t => {
  const p = await packageFiles(t), storage = fakeStorage();
  let decoded = 0;
  const decode = async (path, mime) => { if (++decoded > 167) throw Error('fictional decoder failure'); return fakeDecode(path, mime); };
  await assert.rejects(apply(p, storage, {decode}), /decoder failure/);
  const bundle = JSON.parse(await readFile(join(p.root, 'copy-receipts.json')));
  assert.equal(bundle.complete, false); assert.equal(bundle.receipts.length, 0);
});
