#!/usr/bin/env node
// Emits reviewable SQL files only. No connection, credentials, or hosted writes.
import {readFile, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {applyPictureReview, buildPlan, BUCKET, PROJECT, TOPICS, sha256} from './kg-prepare-restricted-media.mjs';

const fail = message => { throw Error(message); };
const literal = value => value === null ? 'NULL' : "'" + String(value).replaceAll("'","''") + "'";
const jsonLiteral = value => literal(JSON.stringify(value)) + '::jsonb';
const registry = 'kg_chart_ol1b_private.online_chart_media';

export function checkSourceBinding(manifest, snapshot) {
  buildPlan(snapshot,{lang:'mr',m:[],f:[]});
  if (manifest?.contract!==1 || manifest.project_ref!==PROJECT || manifest.bucket!==BUCKET ||
      manifest.language_code!=='mr' || JSON.stringify(manifest.topics)!==JSON.stringify(TOPICS) ||
      manifest.source_word_count!==snapshot.words.length || manifest.ready_for_copy!==true ||
      !Array.isArray(manifest.assets) || !Array.isArray(manifest.visuals) ||
      !Array.isArray(manifest.unavailable) ||
      (manifest.unavailable.length && manifest.picture_gaps_accepted!==true)) fail('Incomplete or invalid release manifest');
  const {candidates,visuals}=buildPlan(snapshot,{lang:'mr',m:[],f:[]});
  const key=a=>[a.word_id,a.language_code,a.topic_id,a.kind,a.voice??''].join('|');
  const expected=new Map(candidates.map(a=>[key(a),a])), seen=new Set(), ids=new Set();
  if(manifest.assets.length+manifest.unavailable.length!==expected.size ||
     manifest.visuals.length!==visuals.length) fail('Source coverage differs from the manifest');
  for(const held of manifest.unavailable) {
    const source=expected.get(key(held));
    if(!source || held.kind!=='image' || seen.has(key(held)) || held.expected_source!==source.expected_source ||
       held.source?.url!==source.source.url || held.source?.path!==source.source.path ||
       held.source?.bucket!=='vocabulary-assets' || typeof held.reason!=='string' || !held.reason)
      fail('Invalid or duplicate unavailable picture');
    seen.add(key(held));
  }
  for(const asset of manifest.assets) {
    const source=expected.get(key(asset));
    if(!source || seen.has(key(asset)) || ids.has(asset.asset_id) ||
       !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(asset.asset_id) ||
       asset.expected_source!==source.expected_source ||
       asset.source?.url!==source.source.url || asset.source?.path!==source.source.path ||
       asset.source?.bucket!=='vocabulary-assets' ||
       !Number.isSafeInteger(asset.byte_size) || asset.byte_size<1 || asset.byte_size>5242880 ||
       !/^[0-9a-f]{64}$/.test(asset.sha256_hex)) fail('Manifest source or identity mismatch');
    const extension={'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','audio/mpeg':'.mp3'}[asset.mime_type];
    if(!extension || (asset.kind==='audio' ? asset.mime_type!=='audio/mpeg' : !asset.mime_type.startsWith('image/')) ||
       asset.target?.bucket!==BUCKET || asset.target?.path!=='protected/'+asset.asset_id+extension ||
       asset.file!=='objects/'+asset.asset_id+extension) fail('Manifest target mismatch');
    seen.add(key(asset)); ids.add(asset.asset_id);
  }
  const visualKey=v=>[v.word_id,v.topic_id,v.language_code,v.english_text,v.colour_code,v.kind].join('|');
  if(JSON.stringify(manifest.visuals.map(visualKey).sort())!==JSON.stringify(visuals.map(visualKey).sort()))
    fail('Local colour swatches differ from the source');
  return manifest;
}

function commonSql(manifest,snapshot) {
  checkSourceBinding(manifest,snapshot);
  const words=snapshot.words.map(w=>({word_id:w.word_id,topic_id:w.topic_id,native_text:w.native_text,
    image_filename:w.image_filename,english_text:w.english_text}));
  const assets=manifest.assets.map(a=>({asset_id:a.asset_id,word_id:a.word_id,language_code:a.language_code,
    topic_id:a.topic_id,kind:a.kind,voice:a.voice,expected_source:a.expected_source,mime_type:a.mime_type}));
  return [
    '-- Prepared for the existing restricted Marathi trial; review before applying.',
    '-- This file does not reinstall the foundation or change learner records.',
    'BEGIN ISOLATION LEVEL READ COMMITTED;',
    "SET LOCAL lock_timeout = '5s';",
    "SET LOCAL statement_timeout = '30s';",
    'SET LOCAL standard_conforming_strings = on;',
    '-- Acquire the gate in a separate statement BEFORE the fresh source snapshot.',
    'SELECT epoch FROM kg_chart_ol1b_private.gate WHERE singleton FOR UPDATE;',
    'CREATE TEMP TABLE kg_media_release_words (word_id uuid PRIMARY KEY,topic_id text,native_text text,image_filename text,english_text text) ON COMMIT DROP;',
    'INSERT INTO pg_temp.kg_media_release_words SELECT * FROM jsonb_to_recordset('+jsonLiteral(words)+') AS x(word_id uuid,topic_id text,native_text text,image_filename text,english_text text);',
    'CREATE TEMP TABLE kg_media_release (asset_id uuid PRIMARY KEY,word_id uuid,language_code text,topic_id text,kind text,voice text,expected_source text,mime_type text) ON COMMIT DROP;',
    'INSERT INTO pg_temp.kg_media_release SELECT * FROM jsonb_to_recordset('+jsonLiteral(assets)+') AS x(asset_id uuid,word_id uuid,language_code text,topic_id text,kind text,voice text,expected_source text,mime_type text);',
    'DO $source$ BEGIN',
    " IF (SELECT count(*) FROM kg_chart_ol1b_private.gate WHERE singleton)<>1 THEN RAISE EXCEPTION 'Media authorization gate missing'; END IF;",
    ' IF (SELECT count(*) FROM public.kg_chart_vocabulary v JOIN public.kg_chart_vocabulary_translations t ON t.vocabulary_id=v.id',
    "     WHERE t.language_code='mr' AND v.topic_id IN ('animals','colours','food','vegetables'))<>"+words.length,
    ' OR EXISTS(SELECT v.id,v.topic_id,t.native_text,v.image_filename,v.english_text',
    '     FROM public.kg_chart_vocabulary v JOIN public.kg_chart_vocabulary_translations t ON t.vocabulary_id=v.id',
    "     WHERE t.language_code='mr' AND v.topic_id IN ('animals','colours','food','vegetables')",
    '     EXCEPT SELECT word_id,topic_id,native_text,image_filename,english_text FROM pg_temp.kg_media_release_words)',
    " THEN RAISE EXCEPTION 'Prepared Marathi source changed; refresh the release'; END IF;",
    ' IF (SELECT count(*) FROM pg_temp.kg_media_release)<>'+assets.length+
      " THEN RAISE EXCEPTION 'Media identity count changed'; END IF;",
    'END $source$;',
  ].join('\n')+'\n';
}

export function stageSql(manifest,snapshot) {
  return commonSql(manifest,snapshot)+[
    'DO $stage$ DECLARE affected integer; BEGIN',
    ' IF EXISTS(SELECT 1 FROM '+registry+' r JOIN pg_temp.kg_media_release p ON r.asset_id=p.asset_id)',
    " THEN RAISE EXCEPTION 'Release identity exists; inspect staged records before resuming'; END IF;",
    ' IF EXISTS(SELECT 1 FROM '+registry+' r JOIN pg_temp.kg_media_release p',
    '   ON r.word_id=p.word_id AND r.language_code=p.language_code AND r.topic_id=p.topic_id',
    "   AND r.kind=p.kind AND r.voice IS NOT DISTINCT FROM p.voice WHERE r.state='verified')",
    " THEN RAISE EXCEPTION 'A verified media identity already exists'; END IF;",
    ' INSERT INTO '+registry+' (asset_id,word_id,language_code,topic_id,kind,voice,expected_source,mime_type,state)',
    " SELECT asset_id,word_id,language_code,topic_id,kind,voice,expected_source,mime_type,'staged' FROM pg_temp.kg_media_release;",
    ' GET DIAGNOSTICS affected = ROW_COUNT;',
    ' IF affected<>'+manifest.assets.length+" THEN RAISE EXCEPTION 'Incomplete media stage'; END IF;",
    'END $stage$;',
    'COMMIT;','',
  ].join('\n');
}

export function disableSql(manifest) {
  if(!Array.isArray(manifest?.assets)||!manifest.assets.length||
     manifest.assets.some(a=>!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(a.asset_id)))
    fail('Invalid withdrawal identities');
  return [
    '-- Withdraw only this release. Retain original files, registry identities, and proof.',
    'BEGIN ISOLATION LEVEL READ COMMITTED;',
    "SET LOCAL lock_timeout = '5s';",
    "SET LOCAL statement_timeout = '30s';",
    'SELECT epoch FROM kg_chart_ol1b_private.gate WHERE singleton FOR UPDATE;',
    'UPDATE '+registry+" SET state='disabled' WHERE asset_id IN (",
    manifest.assets.map(a=>literal(a.asset_id)+'::uuid').join(',\n'),
    ") AND state IN ('staged','verified');",
    'COMMIT;','',
  ].join('\n');
}

export function publishSql(manifest,snapshot,receipts) {
  checkSourceBinding(manifest,snapshot);
  if(!Array.isArray(receipts) || receipts.length!==manifest.assets.length) fail('Incomplete independent copy receipts');
  const proofs=new Map();
  for(const proof of receipts) {
    const asset=manifest.assets.find(a=>a.asset_id===proof.asset_id);
    if(!asset||proofs.has(proof.asset_id)||proof.target_path!==asset.target.path||
       proof.mime_type!==asset.mime_type||proof.byte_size!==asset.byte_size||proof.sha256_hex!==asset.sha256_hex||
       !/^[0-9a-f]{64}$/.test(proof.verification_receipt_sha256)||
       typeof proof.verified_at!=='string'||!Number.isFinite(Date.parse(proof.verified_at)))
      fail('Independent copy proof does not match the prepared asset');
    proofs.set(proof.asset_id,proof);
  }
  return commonSql(manifest,snapshot)+[
    'CREATE TEMP TABLE kg_media_copy_proofs (asset_id uuid PRIMARY KEY,byte_size integer,sha256_hex text,verified_at timestamptz,verification_receipt_sha256 text) ON COMMIT DROP;',
    'INSERT INTO pg_temp.kg_media_copy_proofs SELECT asset_id,byte_size,sha256_hex,verified_at,verification_receipt_sha256 FROM jsonb_to_recordset('+jsonLiteral(receipts)+') AS x(asset_id uuid,byte_size integer,sha256_hex text,verified_at timestamptz,verification_receipt_sha256 text);',
    'DO $publish$ DECLARE affected integer; BEGIN',
    ' IF EXISTS(SELECT 1 FROM pg_temp.kg_media_release p LEFT JOIN '+registry+' r ON r.asset_id=p.asset_id',
    "   WHERE r.asset_id IS NULL OR r.state<>'staged' OR",
    '   (r.word_id,r.language_code,r.topic_id,r.kind,r.voice,r.expected_source,r.mime_type)',
    '   IS DISTINCT FROM (p.word_id,p.language_code,p.topic_id,p.kind,p.voice,p.expected_source,p.mime_type))',
    " THEN RAISE EXCEPTION 'Release identity or staging state changed'; END IF;",
    " UPDATE "+registry+" r SET state='verified',byte_size=p.byte_size,sha256_hex=p.sha256_hex,",
    '   verified_at=p.verified_at,verification_receipt_sha256=p.verification_receipt_sha256',
    ' FROM pg_temp.kg_media_copy_proofs p WHERE r.asset_id=p.asset_id;',
    ' GET DIAGNOSTICS affected = ROW_COUNT;',
    ' IF affected<>'+manifest.assets.length+" THEN RAISE EXCEPTION 'Incomplete media publication'; END IF;",
    'END $publish$;',
    'COMMIT;','',
  ].join('\n');
}

export async function prepareSqlFiles(manifestPath) {
  const directory=dirname(manifestPath), manifestBytes=await readFile(manifestPath);
  const manifest=JSON.parse(manifestBytes), snapshotBytes=await readFile(resolve(directory,'source-snapshot.json'));
  if(sha256(snapshotBytes)!==manifest.source_snapshot_sha256) fail('Source snapshot fingerprint changed');
  const snapshot=JSON.parse(snapshotBytes);
  checkSourceBinding(manifest,snapshot);
  for(const asset of manifest.assets) {
    const bytes=await readFile(resolve(directory,asset.file));
    if(bytes.length!==asset.byte_size||sha256(bytes)!==asset.sha256_hex) fail('Prepared original bytes changed');
  }
  await writeFile(resolve(directory,'stage.sql'),stageSql(manifest,snapshot),{flag:'wx'});
  await writeFile(resolve(directory,'disable.sql'),disableSql(manifest),{flag:'wx'});
  return {manifest_sha256:sha256(manifestBytes),staged_candidates:manifest.assets.length,
    generated:['stage.sql','disable.sql'],publication:'Requires independently verified private copies'};
}

export async function verifyCopyReceipts(manifestBytes,bundle,readReceipt) {
  const manifest=JSON.parse(manifestBytes), digest=sha256(manifestBytes);
  if(bundle?.contract!==1 || bundle.manifest_sha256!==digest || bundle.project_ref!==PROJECT ||
     bundle.bucket!==BUCKET || bundle.complete!==true || bundle.expected_asset_count!==manifest.assets.length ||
     !Array.isArray(bundle.receipts) || bundle.receipts.length!==manifest.assets.length)
    fail('Complete independent private-copy evidence is required');
  const seen=new Set();
  for(const proof of bundle.receipts) {
    const asset=manifest.assets.find(a=>a.asset_id===proof.asset_id);
    if(!asset || seen.has(proof.asset_id) || proof.receipt_file!=='receipts/'+asset.asset_id+'.json')
      fail('Copy receipt identity or path mismatch');
    seen.add(proof.asset_id);
    const raw=await readReceipt(proof.receipt_file);
    if(sha256(raw)!==proof.verification_receipt_sha256) fail('Copy receipt fingerprint mismatch');
    const receipt=JSON.parse(raw), identity=receipt.identity, source=receipt.source, target=receipt.target;
    if(receipt.contract!==1 || receipt.verifier!=='kg-copy-restricted-media-v1' ||
       receipt.manifest_sha256!==digest || receipt.verification!=='independent-private-storage-download' ||
       receipt.verified_at!==proof.verified_at ||
       !['asset_id','word_id','language_code','topic_id','kind','voice','expected_source'].every(k=>identity?.[k]===asset[k]) ||
       !['url','bucket','path'].every(k=>source?.[k]===asset.source[k]) ||
       source?.declared_mime_type!==asset.source.declared_mime_type ||
       !['mime_type','byte_size','sha256_hex'].every(k=>source?.[k]===asset[k]&&target?.[k]===asset[k]&&target?.decode?.[k]===asset[k]) ||
       target?.project_ref!==PROJECT || target?.bucket!==BUCKET || target?.path!==asset.target.path)
      fail('Copy receipt does not prove this exact source and private target');
    if(asset.kind==='image' ?
       !['JPEG','PNG','WEBP'].includes(target.decode.format)||!Number.isInteger(target.decode.width)||target.decode.width<1||
         !Number.isInteger(target.decode.height)||target.decode.height<1 :
       target.decode.codec!=='mp3'||!Number.isFinite(target.decode.duration_seconds)||target.decode.duration_seconds<=0||
         !Number.isInteger(target.decode.sample_rate)||target.decode.sample_rate<1||![1,2].includes(target.decode.channels))
      fail('Copy receipt lacks full decoder evidence');
  }
  return bundle.receipts;
}

export async function preparePublishFile(manifestPath) {
  const directory=dirname(manifestPath), raw=await readFile(manifestPath), manifest=JSON.parse(raw);
  const sourceBytes=await readFile(resolve(directory,'source-snapshot.json'));
  if(sha256(sourceBytes)!==manifest.source_snapshot_sha256) fail('Source snapshot fingerprint changed');
  const snapshot=JSON.parse(sourceBytes);
  checkSourceBinding(manifest,snapshot);
  const beforeReview=await readFile(resolve(directory,'byte-verification-manifest.json'));
  const review=await readFile(resolve(directory,'picture-review.json'));
  if(JSON.stringify(applyPictureReview(beforeReview,review))!==JSON.stringify(manifest))
    fail('Publication requires the exact completed picture review');
  const bundle=JSON.parse(await readFile(resolve(directory,'copy-receipts.json')));
  const receipts=await verifyCopyReceipts(raw,bundle,path=>readFile(resolve(directory,path)));
  const sql=publishSql(manifest,snapshot,receipts);
  await writeFile(resolve(directory,'publish.sql'),sql,{flag:'wx'});
  return {manifest_sha256:sha256(raw),independently_verified_copies:receipts.length,generated:'publish.sql',hosted_changes:0};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const args=process.argv.slice(2);
    if(![2,3].includes(args.length)||args[0]!=='--manifest'||(args.length===3&&args[2]!=='--publish'))
      fail('Usage: node tools/kg-restricted-media-sql.mjs --manifest PATH [--publish]');
    console.log(JSON.stringify(await (args[2]==='--publish'?preparePublishFile:prepareSqlFiles)(resolve(args[1])),null,2));
  } catch(error) { console.error(error.message); process.exitCode=1; }
}
