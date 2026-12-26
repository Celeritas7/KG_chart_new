#!/usr/bin/env node
// Read-only preparation of existing Marathi word media. Never writes to Supabase.
import {createHash, randomUUID} from 'node:crypto';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {fnv1a8, norm} from './audit-kg-private-media.mjs';

export const PROJECT = 'ulgrfumbwjovbjzjiems';
export const TOPICS = Object.freeze(['animals', 'colours', 'food', 'vegetables']);
export const BUCKET = 'kg-chart-online-media';
export const MAX_BYTES = 5242880;
export const PUBLIC_BASE = 'https://' + PROJECT + '.supabase.co/storage/v1/object/public/vocabulary-assets/';
export const EXT = Object.freeze({'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'audio/mpeg': '.mp3'});
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const SWATCHES = Object.freeze({red:'#e53935',blue:'#1e88e5',green:'#43a047',yellow:'#fdd835',orange:'#fb8c00',purple:'#8e24aa',pink:'#f06292',brown:'#795548',black:'#262626',white:'#ececec'});
// Existing Storage names inspected against the corresponding lesson pictures.
// Database bindings stay unchanged; these are explicit copy-source mappings.
export const PICTURE_ALIASES = Object.freeze({
  'vegetables/green_pepper.jpg':'vegetables/green pepper.jpg',
  'vegetables/japanese_leek.jpg':'vegetables/japanese leek.jpg',
  'vegetables/napa_cabbage.jpg':'vegetables/napa cabbage.jpg',
});
const runFile = promisify(execFile);
const TOOL_DIR = dirname(fileURLToPath(import.meta.url));
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const fail = message => { throw Error(message); };

export function buildPlan(snapshot, catalog) {
  if (snapshot?.project_ref !== PROJECT || snapshot.language !== 'mr' ||
      JSON.stringify(snapshot.topics) !== JSON.stringify(TOPICS) ||
      !Array.isArray(snapshot.words) || !snapshot.words.length || snapshot.words.length > 500)
    fail('Expected a bounded Marathi snapshot for the four saved lessons');
  if (catalog?.lang !== 'mr' || !['m','f'].every(v => Array.isArray(catalog[v]) &&
      catalog[v].every(h => typeof h === 'string' && /^[0-9a-f]{8}$/.test(h))))
    fail('Invalid existing Marathi audio catalog');
  const candidates = [], visuals = [], hashes = new Map(), words = new Set();
  for (const word of snapshot.words) {
    if (!UUID.test(word.word_id) || words.has(word.word_id) || !TOPICS.includes(word.topic_id) ||
        typeof word.native_text !== 'string' || !norm(word.native_text) || word.native_text.length > 16384 ||
        typeof word.image_filename !== 'string' || !word.image_filename || word.image_filename.length > 16384 ||
        typeof word.english_text !== 'string') fail('Invalid or duplicate source word');
    words.add(word.word_id);
    const identity = {word_id:word.word_id, language_code:'mr', topic_id:word.topic_id};
    const normalized = norm(word.native_text), hash = fnv1a8(word.native_text);
    if (hashes.has(hash) && hashes.get(hash) !== normalized) fail('Ambiguous existing audio filename hash');
    hashes.set(hash, normalized);
    const colour = word.topic_id === 'colours' && SWATCHES[word.english_text.toLowerCase()];
    if (colour) {
      visuals.push({...identity, english_text:word.english_text, colour_code:colour, kind:'local_swatch'});
    } else {
      // This release copies existing same-project objects only. No URL/emoji fabrication.
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]*\.(?:jpg|jpeg|png|webp)$/i.test(word.image_filename))
        fail('Unsupported picture reference; review the source before preparation');
      const requested = word.topic_id + '/' + word.image_filename;
      const path = PICTURE_ALIASES[requested] || requested;
      candidates.push({...identity, kind:'image', voice:null, expected_source:word.image_filename,
        english_text:word.english_text, source:{bucket:'vocabulary-assets',path,
          url:PUBLIC_BASE+path.split('/').map(encodeURIComponent).join('/'),
          binding_method:path===requested?'exact_filename':'reviewed_filename_alias'}});
    }
    for (const voice of ['m','f']) {
      const path = 'audio/mr/' + voice + '/' + hash + '.mp3';
      candidates.push({...identity, kind:'audio', voice, expected_source:word.native_text,
        english_text:word.english_text, source:{bucket:'vocabulary-assets',path,url:PUBLIC_BASE+path,
          normalized_text:normalized,fnv1a8:hash,catalog_listed:catalog[voice].includes(hash)}});
    }
  }
  return {candidates, visuals};
}

export async function boundedDownload(url, {fetchImpl=fetch, maxBytes=MAX_BYTES}={}) {
  if (!url.startsWith(PUBLIC_BASE) || new URL(url).href !== url ||
      /[?#\\]/.test(url.slice(PUBLIC_BASE.length)) || url.includes('/../'))
    fail('Unapproved media source');
  const response = await fetchImpl(url, {redirect:'error', credentials:'omit', cache:'no-store',
    signal:AbortSignal.timeout(30000)});
  if (!response.ok) fail('Source HTTP ' + response.status);
  if (response.redirected || (response.url && response.url !== url)) fail('Source redirect rejected');
  const declared = response.headers.get('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > maxBytes || Number(declared) < 1)) {
    await response.body?.cancel(); fail('Source exceeds the byte limit');
  }
  if (!response.body) fail('Source has no body');
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); fail('Source exceeds the byte limit'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (!size) fail('Empty media source');
  return {bytes:Buffer.concat(chunks), mime_type:(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase(),
    observed_at:new Date().toISOString()};
}

async function decode(file, mime) {
  try {
    const {stdout} = await runFile('python3', [resolve(TOOL_DIR,'kg-media-decode.py'), file, mime],
      {timeout:50000,maxBuffer:65536});
    return JSON.parse(stdout);
  } catch(error) {
    let reason='Local media decoding failed';
    try { reason=JSON.parse(error.stderr).error||reason; } catch {}
    throw Error(reason);
  }
}

export function detectedMime(bytes) {
  if(bytes.subarray(0,3).equals(Buffer.from([255,216,255]))) return 'image/jpeg';
  if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if(bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP') return 'image/webp';
  if(bytes.subarray(0,3).toString()==='ID3'||(bytes.length>=3&&bytes[0]===255&&(bytes[1]&224)===224)) return 'audio/mpeg';
  fail('Unsupported source signature');
}

// A successful decoder does not establish what a picture depicts. Bind a full
// visual review to the exact manifest and source bytes before preparing copies.
export function applyPictureReview(manifestBytes, reviewBytes) {
  const manifest=JSON.parse(manifestBytes), review=JSON.parse(reviewBytes);
  const pictures=manifest.assets.filter(a=>a.kind==='image');
  if(review?.contract!==1 || review.manifest_sha256!==sha256(manifestBytes) ||
     review.review_type!=='visual_correspondence' || !Number.isFinite(Date.parse(review.reviewed_at)) ||
     !Array.isArray(review.entries) || review.entries.length!==pictures.length)
    fail('Picture review is incomplete or belongs to another manifest');
  const decisions=new Map();
  for(const entry of review.entries) {
    const asset=pictures.find(a=>a.asset_id===entry.asset_id);
    if(!asset || decisions.has(entry.asset_id) || entry.word_id!==asset.word_id ||
       entry.source_path!==asset.source.path || entry.sha256_hex!==asset.sha256_hex ||
       !['accept','hold'].includes(entry.decision) || typeof entry.reason!=='string' || !entry.reason)
      fail('Picture review does not match the exact original bytes');
    decisions.set(entry.asset_id,entry);
  }
  const held=pictures.filter(a=>decisions.get(a.asset_id).decision==='hold');
  manifest.assets=manifest.assets.filter(a=>!decisions.has(a.asset_id)||decisions.get(a.asset_id).decision==='accept');
  manifest.unavailable.push(...held.map(a=>({...a,availability:'held_after_visual_review',
    reason:decisions.get(a.asset_id).reason})));
  manifest.picture_review={review_type:review.review_type,reviewed_at:review.reviewed_at,
    evidence_sha256:sha256(reviewBytes),byte_manifest_sha256:sha256(manifestBytes),
    accepted:pictures.length-held.length,held:held.length};
  manifest.picture_gaps_accepted=manifest.unavailable.length>0 ? manifest.picture_gaps_accepted===true : false;
  manifest.complete_picture_coverage=manifest.unavailable.every(a=>a.kind!=='image');
  manifest.ready_for_copy=manifest.unavailable.length===0 ||
    (manifest.picture_gaps_accepted && manifest.unavailable.every(a=>a.kind==='image'));
  return manifest;
}

export async function prepareMedia({sourceFile, outputDir, fetchImpl=fetch, decodeImpl=decode,
    uuid=randomUUID, allowMissingPictures=false, progress=()=>{}}) {
  const sourceBytes = await readFile(sourceFile);
  const snapshot = JSON.parse(sourceBytes);
  // Validate the source scope before any network call.
  buildPlan(snapshot, {lang:'mr',m:[],f:[]});
  const catalog = await boundedDownload(PUBLIC_BASE+'audio/mr/clips.json',{fetchImpl,maxBytes:1048576});
  if (catalog.mime_type !== 'application/json') fail('Audio catalog is not JSON');
  const catalogValue = JSON.parse(catalog.bytes);
  const {candidates,visuals} = buildPlan(snapshot,catalogValue);
  // Exclusive output directory: retries must preserve existing opaque identities.
  await mkdir(outputDir);
  await mkdir(resolve(outputDir,'objects'));
  await writeFile(resolve(outputDir,'source-snapshot.json'),sourceBytes,{flag:'wx'});
  await writeFile(resolve(outputDir,'audio-catalog.json'),catalog.bytes,{flag:'wx'});
  const assets = [], unavailable = [];
  let next = 0, complete = 0;
  async function worker() {
    while (next < candidates.length) {
      const candidate = candidates[next++];
      try {
        if (candidate.kind === 'audio' && !candidate.source.catalog_listed) fail('Requested voice is absent from the existing catalog');
        const found = await boundedDownload(candidate.source.url,{fetchImpl});
        const mime=detectedMime(found.bytes);
        if (!Object.hasOwn(EXT,found.mime_type) ||
            (candidate.kind === 'audio' ? mime !== 'audio/mpeg' || found.mime_type !== 'audio/mpeg' :
              !mime.startsWith('image/') || !found.mime_type.startsWith('image/')))
          fail('Unsupported or mismatched source MIME');
        const asset_id = uuid();
        if (!UUID.test(asset_id)) fail('Invalid generated asset identity');
        const suffix = asset_id + EXT[mime], file = 'objects/' + suffix;
        const local = resolve(outputDir,file);
        await writeFile(local,found.bytes,{flag:'wx'});
        const decoded = await decodeImpl(local,mime);
        const hash = sha256(found.bytes);
        if (decoded.mime_type !== mime || decoded.byte_size !== found.bytes.length || decoded.sha256_hex !== hash)
          fail('Decoder did not verify the exact downloaded bytes');
        assets.push({...candidate,source:{...candidate.source,declared_mime_type:found.mime_type},
          asset_id,mime_type:mime,file,
          target:{bucket:BUCKET,path:'protected/'+suffix},byte_size:found.bytes.length,sha256_hex:hash,
          decode:decoded,observed_at:found.observed_at});
      } catch (error) {
        unavailable.push({...candidate,reason:String(error.message).split('\n')[0].slice(0,240)});
      }
      progress({complete:++complete,total:candidates.length,verified:assets.length,unavailable:unavailable.length});
    }
  }
  await Promise.all(Array.from({length:6},worker));
  const key = a => [a.topic_id,a.word_id,a.kind,a.voice||''].join('|');
  assets.sort((a,b)=>key(a).localeCompare(key(b))); unavailable.sort((a,b)=>key(a).localeCompare(key(b)));
  const manifest = {contract:1,project_ref:PROJECT,bucket:BUCKET,language_code:'mr',topics:TOPICS,
    created_at:new Date().toISOString(),source_snapshot_sha256:sha256(sourceBytes),
    catalog_sha256:sha256(catalog.bytes),source_word_count:snapshot.words.length,
    audio_provenance:{catalog_generated_at:catalogValue.generated_at||null,voices:catalogValue.voices||null,
      content_review:'Existing word/voice paths and bytes checked; speech not independently transcribed'},
    picture_gaps_accepted:allowMissingPictures,
    complete_picture_coverage:unavailable.every(a=>a.kind!=='image'),
    ready_for_copy:unavailable.length===0||(allowMissingPictures&&unavailable.every(a=>a.kind==='image')),
    assets,visuals,unavailable};
  const manifestBytes = Buffer.from(json(manifest));
  await writeFile(resolve(outputDir,'manifest.json'),manifestBytes,{flag:'wx'});
  const byTopic = Object.fromEntries(TOPICS.map(topic=>[topic,{words:snapshot.words.filter(w=>w.topic_id===topic).length,
    pictures:assets.filter(a=>a.topic_id===topic&&a.kind==='image').length,
    male:assets.filter(a=>a.topic_id===topic&&a.voice==='m').length,
    female:assets.filter(a=>a.topic_id===topic&&a.voice==='f').length,
    swatches:visuals.filter(a=>a.topic_id===topic).length}]));
  const summary = {source_words:snapshot.words.length,verified_originals:assets.length,
    total_bytes:assets.reduce((n,a)=>n+a.byte_size,0),unavailable:unavailable.length,
    local_swatches:visuals.length,manifest_sha256:sha256(manifestBytes),by_topic:byTopic,
    corrected_copy_mime:assets.filter(a=>a.source.declared_mime_type!==a.mime_type).length,
    reviewed_filename_aliases:assets.filter(a=>a.source.binding_method==='reviewed_filename_alias').length,
    target_copies_verified:0,hosted_changes:0};
  await writeFile(resolve(outputDir,'summary.json'),json(summary),{flag:'wx'});
  return {manifest,summary};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args=process.argv.slice(2);
    if (![4,5].includes(args.length) || args[0]!=='--source' || args[2]!=='--output' ||
        (args.length===5&&args[4]!=='--allow-missing-pictures'))
      fail('Usage: node tools/kg-prepare-restricted-media.mjs --source SOURCE.json --output NEW_DIRECTORY [--allow-missing-pictures]');
    const result=await prepareMedia({sourceFile:resolve(args[1]),outputDir:resolve(args[3]),
      allowMissingPictures:args[4]==='--allow-missing-pictures',
      progress:p=>{if(p.complete%20===0||p.complete===p.total)console.error(JSON.stringify(p));}});
    console.log(json(result.summary));
    if (!result.manifest.ready_for_copy) process.exitCode=2;
  } catch(error) { console.error(error.message); process.exitCode=1; }
}
