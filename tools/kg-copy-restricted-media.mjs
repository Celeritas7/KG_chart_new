/**
 * Copy a reviewed local Marathi media package using the supported Storage API.
 * Dry-run is the default. No SQL, source deletion, overwrite, public bucket or
 * learner changes. Apply requires the SHA-256 of the exact reviewed manifest.
 */
import {createHash, randomUUID} from 'node:crypto';
import {readFile, writeFile, lstat, realpath, mkdir, mkdtemp, rename, rm} from 'node:fs/promises';
import {dirname, join, resolve, sep} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fnv1a8, norm} from './audit-kg-private-media.mjs';
import {PICTURE_ALIASES, applyPictureReview} from './kg-prepare-restricted-media.mjs';

export const PROJECT = 'ulgrfumbwjovbjzjiems';
export const BUCKET = 'kg-chart-online-media';
export const MAX_BYTES = 5242880;
const ORIGIN = `https://${PROJECT}.supabase.co`;
const SOURCE_BASE = `${ORIGIN}/storage/v1/object/public/vocabulary-assets/`;
const TOPICS = ['animals', 'colours', 'food', 'vegetables'];
const EXT = {'image/jpeg':'.jpg', 'image/png':'.png', 'image/webp':'.webp', 'audio/mpeg':'.mp3'};
const MIMES = Object.keys(EXT).sort();
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const HASH = /^[0-9a-f]{64}$/;
const execFileAsync = promisify(execFile);
const assert = (condition, message) => { if (!condition) throw Error(message); };
const equalList = (a, b) => Array.isArray(a) && a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i]);
export const manifestDigest = bytes => createHash('sha256').update(bytes).digest('hex');
const canonical = value => Array.isArray(value) ? value.map(canonical) :
  value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])])) : value;
export const canonicalJson = value => JSON.stringify(canonical(value)) + '\n';

/** Validate bounded identities without trusting source URLs as instructions. */
export function validateManifest(manifest) {
  assert(manifest?.contract === 1 && manifest.project_ref === PROJECT && manifest.bucket === BUCKET &&
    manifest.language_code === 'mr' && equalList(manifest.topics, TOPICS), 'Manifest scope mismatch');
  assert(Array.isArray(manifest.assets) && manifest.assets.length > 0 && manifest.assets.length <= 177 &&
    Array.isArray(manifest.visuals) && Array.isArray(manifest.unavailable), 'Invalid manifest resources');
  const assetIds = new Set(), identities = new Set(), words = new Map(), audioHashes = new Map();
  for (const a of manifest.assets) {
    assert(a && UUID.test(a.asset_id) && UUID.test(a.word_id) && a.language_code === 'mr' &&
      TOPICS.includes(a.topic_id) && typeof a.expected_source === 'string' &&
      a.expected_source.trim().length > 0 && a.expected_source.length <= 16384, 'Invalid media identity');
    assert((a.kind === 'image' && a.voice === null && a.mime_type?.startsWith('image/')) ||
      (a.kind === 'audio' && ['m', 'f'].includes(a.voice) && a.mime_type === 'audio/mpeg'), 'Invalid kind or voice');
    assert(Object.hasOwn(EXT, a.mime_type) && Number.isSafeInteger(a.byte_size) && a.byte_size >= 1 &&
      a.byte_size <= MAX_BYTES && HASH.test(a.sha256_hex), 'Invalid media proof');
    const identity = JSON.stringify([a.word_id, a.language_code, a.topic_id, a.kind, a.voice]);
    assert(!assetIds.has(a.asset_id) && !identities.has(identity), 'Duplicate media identity');
    assetIds.add(a.asset_id); identities.add(identity);
    const previous = words.get(a.word_id);
    assert(!previous || previous.topic_id === a.topic_id, 'Word appears in different topics');
    words.set(a.word_id, a);
    const targetPath = `protected/${a.asset_id}${EXT[a.mime_type]}`;
    assert(a.target?.bucket === BUCKET && a.target.path === targetPath &&
      a.file === `objects/${a.asset_id}${EXT[a.mime_type]}`, 'Opaque destination mismatch');
    let sourcePath;
    if (a.kind === 'image') {
      assert(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(a.expected_source) && !a.expected_source.includes('..'), 'Unsupported source filename');
      const namedPath = `${a.topic_id}/${a.expected_source}`;
      sourcePath = PICTURE_ALIASES[namedPath] || namedPath;
    } else {
      const hash = fnv1a8(a.expected_source), text = norm(a.expected_source);
      assert(!audioHashes.has(hash) || audioHashes.get(hash) === text, 'Ambiguous audio filename hash');
      audioHashes.set(hash, text);
      sourcePath = `audio/mr/${a.voice}/${hash}.mp3`;
      assert(a.source?.normalized_text === undefined || a.source.normalized_text === text, 'Audio normalization mismatch');
      assert(a.source?.fnv1a8 === undefined || a.source.fnv1a8 === hash, 'Audio hash mismatch');
      assert(a.source?.catalog_listed === undefined || a.source.catalog_listed === true, 'Audio absent from catalog');
    }
    assert(a.source?.bucket === 'vocabulary-assets' && a.source.path === sourcePath &&
      a.source.url === SOURCE_BASE + sourcePath.split('/').map(encodeURIComponent).join('/'), 'Source mapping mismatch');
  }
  const visualIds = new Set();
  for (const v of manifest.visuals) {
    assert(v && UUID.test(v.word_id) && v.topic_id === 'colours' && v.language_code === 'mr' &&
      /^#[0-9a-fA-F]{6}$/.test(v.colour_code) && !visualIds.has(v.word_id), 'Invalid local swatch');
    visualIds.add(v.word_id);
    assert(!words.has(v.word_id) || words.get(v.word_id).topic_id === 'colours', 'Swatch topic mismatch');
  }
  return manifest;
}

function requireComplete(manifest) {
  assert(manifest.ready_for_copy === true && manifest.source_word_count === 59 &&
    manifest.assets.length + manifest.unavailable.length === 167 && manifest.visuals.length === 10 &&
    (!manifest.unavailable.length || manifest.picture_gaps_accepted === true),
  'The complete reviewed 59-word package is required');
  const words = new Map();
  for (const a of manifest.assets) {
    if (!words.has(a.word_id)) words.set(a.word_id, {topic:a.topic_id, assets:[]});
    words.get(a.word_id).assets.push(a);
  }
  const swatches = new Set(manifest.visuals.map(v => v.word_id));
  const heldPictures = new Map();
  for (const held of manifest.unavailable) {
    assert(held?.kind === 'image' && held.voice === null && UUID.test(held.word_id) &&
      held.language_code === 'mr' && TOPICS.includes(held.topic_id) && held.topic_id !== 'colours' &&
      typeof held.expected_source === 'string' && held.expected_source.trim() &&
      typeof held.reason === 'string' && held.reason && !heldPictures.has(held.word_id), 'Invalid held picture identity');
    heldPictures.set(held.word_id, held);
  }
  const counts = {animals:0, colours:0, food:0, vegetables:0};
  assert(words.size === 59, 'Incomplete word coverage');
  for (const [id, word] of words) {
    counts[word.topic]++;
    const audio = word.assets.filter(a => a.kind === 'audio');
    const images = word.assets.filter(a => a.kind === 'image');
    assert(audio.length === 2 && equalList(audio.map(a => a.voice), ['m', 'f']) &&
      audio[0].expected_source === audio[1].expected_source, 'Incomplete per-word voice coverage');
    const held = heldPictures.get(id);
    assert(word.topic === 'colours' ? images.length === 0 && swatches.has(id) && !held :
      !swatches.has(id) && ((images.length === 1 && !held) || (images.length === 0 && held?.topic_id === word.topic)),
      'Incomplete per-word picture coverage');
  }
  assert([...heldPictures.keys()].every(id => words.has(id)), 'Held picture has no source word');
  assert(counts.animals === 13 && counts.colours === 10 && counts.food === 18 && counts.vegetables === 18,
    'Lesson coverage mismatch');
}

export async function decodeFile(path, mime) {
  try {
    const {stdout} = await execFileAsync('python3', [fileURLToPath(new URL('./kg-media-decode.py', import.meta.url)), path, mime],
      {timeout:45000, maxBuffer:65536, encoding:'utf8'});
    return JSON.parse(stdout);
  } catch { throw Error('Media decoder rejected a file'); }
}

function checkBytes(bytes, asset) {
  assert(bytes.length === asset.byte_size && bytes.length <= MAX_BYTES && manifestDigest(bytes) === asset.sha256_hex,
    'Media bytes differ from the reviewed manifest');
}
function checkDecode(result, asset) {
  assert(result?.mime_type === asset.mime_type && result.byte_size === asset.byte_size &&
    result.sha256_hex === asset.sha256_hex, 'Decoder evidence differs from the reviewed manifest');
}

async function localFile(root, asset) {
  const path = resolve(root, asset.file), stat = await lstat(path), actual = await realpath(path);
  assert(stat.isFile() && actual.startsWith(root + sep) && stat.size === asset.byte_size && stat.size <= MAX_BYTES,
    'Prepared file is missing, replaced or outside the package');
  return path;
}

function validBucket(bucket) {
  return bucket?.id === BUCKET && bucket.name === BUCKET && bucket.public === false &&
    bucket.file_size_limit === MAX_BYTES && equalList(bucket.allowed_mime_types, MIMES) &&
    (bucket.type === undefined || bucket.type === 'STANDARD');
}
const missing = error => ['404', 'NoSuchBucket', 'NoSuchKey', 'NotFound'].includes(String(error?.statusCode ?? error?.code ?? error?.status));
async function callStorage(work) {
  try { return await work(); } catch { throw Error('Storage operation failed'); }
}
async function ensureBucket(storage) {
  let found = await callStorage(() => storage.getBucket(BUCKET));
  if (found.error) {
    assert(missing(found.error), 'Private bucket could not be inspected');
    const created = await callStorage(() => storage.createBucket(BUCKET,
      {public:false, fileSizeLimit:MAX_BYTES, allowedMimeTypes:[...MIMES]}));
    // A simultaneous creation is harmless only if the independent read is exact.
    found = await callStorage(() => storage.getBucket(BUCKET));
    assert(!found.error && validBucket(found.data), created.error ? 'Private bucket creation was not verified' : 'New private bucket configuration mismatch');
  } else assert(validBucket(found.data), 'Existing bucket configuration mismatch');
}

async function writeAtomic(path, value) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try { await writeFile(temporary, value, {mode:0o600, flag:'wx'}); await rename(temporary, path); }
  finally { await rm(temporary, {force:true}); }
}

/** Caller has already checked approval, every local file and manifest scope. */
export async function copyPreparedMedia({manifest, manifestSha256, root, storage, decode = decodeFile,
  now = () => new Date().toISOString()}) {
  const receipts = [], indexPath = join(root, 'copy-receipts.json');
  const bundle = complete => ({contract:1, manifest_sha256:manifestSha256, project_ref:PROJECT, bucket:BUCKET,
    complete, expected_asset_count:manifest.assets.length, receipts});
  await mkdir(join(root, 'receipts'), {recursive:true});
  assert((await realpath(join(root, 'receipts'))).startsWith(root + sep), 'Receipt folder is outside the package');
  await writeAtomic(indexPath, canonicalJson(bundle(false)));
  const scratch = await mkdtemp(join(tmpdir(), 'kg-media-readback-'));
  try {
    await ensureBucket(storage);
    const bucket = storage.from(BUCKET);
    for (const asset of manifest.assets) {
      const bytes = await readFile(await localFile(root, asset));
      checkBytes(bytes, asset); // Recheck after preflight, immediately before upload.
      const uploaded = await callStorage(() => bucket.upload(asset.target.path, bytes,
        {upsert:false, contentType:asset.mime_type, cacheControl:'0'}));
      // Even a successful upload is not copy evidence. A conflict can resume only
      // when the independently fetched existing object passes every check below.
      const downloaded = await callStorage(() => bucket.download(asset.target.path));
      assert(!downloaded.error && downloaded.data instanceof Blob && downloaded.data.type === asset.mime_type &&
        downloaded.data.size === asset.byte_size && downloaded.data.size <= MAX_BYTES,
      uploaded.error ? 'Existing private copy could not be verified' : 'Private copy readback failed');
      const returned = Buffer.from(await downloaded.data.arrayBuffer());
      checkBytes(returned, asset);
      const readbackPath = join(scratch, asset.asset_id + EXT[asset.mime_type]);
      await writeFile(readbackPath, returned, {mode:0o600, flag:'wx'});
      const decoded = await decode(readbackPath, asset.mime_type);
      checkDecode(decoded, asset);
      const verifiedAt = now();
      assert(typeof verifiedAt === 'string' && Number.isFinite(Date.parse(verifiedAt)), 'Invalid verification timestamp');
      const receipt = {contract:1, verifier:'kg-copy-restricted-media-v1', manifest_sha256:manifestSha256,
        identity:{asset_id:asset.asset_id, word_id:asset.word_id, language_code:asset.language_code,
          topic_id:asset.topic_id, kind:asset.kind, voice:asset.voice, expected_source:asset.expected_source},
        source:{url:asset.source.url, bucket:asset.source.bucket, path:asset.source.path,
          ...(asset.source.declared_mime_type ? {declared_mime_type:asset.source.declared_mime_type} : {}),
          mime_type:asset.mime_type, byte_size:asset.byte_size, sha256_hex:asset.sha256_hex},
        target:{project_ref:PROJECT, bucket:BUCKET, path:asset.target.path, mime_type:asset.mime_type,
          byte_size:returned.length, sha256_hex:manifestDigest(returned), decode:decoded},
        verified_at:verifiedAt, verification:'independent-private-storage-download'};
      const receiptBytes = canonicalJson(receipt), receiptFile = `receipts/${asset.asset_id}.json`;
      await writeAtomic(join(root, receiptFile), receiptBytes);
      receipts.push({asset_id:asset.asset_id, target_path:asset.target.path, mime_type:asset.mime_type,
        byte_size:asset.byte_size, sha256_hex:asset.sha256_hex, verified_at:verifiedAt,
        verification_receipt_sha256:manifestDigest(receiptBytes), receipt_file:receiptFile});
      await writeAtomic(indexPath, canonicalJson(bundle(false)));
    }
    await writeAtomic(indexPath, canonicalJson(bundle(true)));
    return bundle(true);
  } finally { await rm(scratch, {recursive:true, force:true}); }
}

async function standardStorage(key) {
  const {createClient} = await import('@supabase/supabase-js');
  return createClient(ORIGIN, key, {auth:{persistSession:false, autoRefreshToken:false, detectSessionInUrl:false},
    global:{fetch:async (input, options = {}) => {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
      assert(url.origin === ORIGIN && url.pathname.startsWith('/storage/v1/'), 'Unexpected Storage destination');
      return fetch(input, {...options, redirect:'error', signal:AbortSignal.timeout(30000)});
    }}}).storage;
}

export async function runCopy({manifestPath, apply = false, approvedManifestSha256,
  env = process.env, createStorage = standardStorage, decode = decodeFile, now} = {}) {
  assert(typeof manifestPath === 'string' && manifestPath.length > 0, 'A manifest path is required');
  const stat = await lstat(manifestPath);
  assert(stat.isFile() && stat.size <= 4 * 1024 * 1024, 'Invalid manifest file');
  const raw = await readFile(manifestPath), hash = manifestDigest(raw);
  const manifest = validateManifest(JSON.parse(raw.toString('utf8')));
  if (apply) {
    assert(HASH.test(approvedManifestSha256) && hash === approvedManifestSha256, 'Manifest approval hash mismatch');
    requireComplete(manifest);
    assert(manifest.picture_review, 'A complete visual picture review is required');
  }
  const root = await realpath(dirname(resolve(manifestPath)));
  if (apply || manifest.picture_review) {
    const evidenceBytes = async (name, expectedHash) => {
      assert(HASH.test(expectedHash), 'Missing source evidence hash');
      const path = join(root, name), info = await lstat(path);
      assert(info.isFile() && info.size <= 4 * 1024 * 1024 && (await realpath(path)).startsWith(root + sep),
        'Invalid source evidence file');
      const bytes = await readFile(path);
      assert(manifestDigest(bytes) === expectedHash, 'Source evidence changed');
      return bytes;
    };
    const byteManifest = await evidenceBytes('byte-verification-manifest.json', manifest.picture_review.byte_manifest_sha256);
    const pictureReview = await evidenceBytes('picture-review.json', manifest.picture_review.evidence_sha256);
    const reviewed = applyPictureReview(byteManifest, pictureReview);
    assert(canonicalJson(reviewed) === canonicalJson(manifest), 'Manifest differs from the exact visual picture review');
    const snapshot = JSON.parse(await evidenceBytes('source-snapshot.json', manifest.source_snapshot_sha256));
    const catalog = JSON.parse(await evidenceBytes('audio-catalog.json', manifest.catalog_sha256));
    const {checkSourceBinding} = await import('./kg-restricted-media-sql.mjs');
    checkSourceBinding(manifest, snapshot);
    assert(catalog?.lang === 'mr' && Array.isArray(catalog.m) && Array.isArray(catalog.f) &&
      manifest.assets.filter(a => a.kind === 'audio').every(a => catalog[a.voice].includes(fnv1a8(a.expected_source))),
      'Existing audio catalog does not cover the requested voices');
  }
  for (const asset of manifest.assets) {
    const path = await localFile(root, asset), bytes = await readFile(path);
    checkBytes(bytes, asset);
    checkDecode(await decode(path, asset.mime_type), asset);
  }
  const summary = {dry_run:!apply, manifest_sha256:hash, project_ref:PROJECT, bucket:BUCKET,
    assets:manifest.assets.length, bytes:manifest.assets.reduce((total, a) => total + a.byte_size, 0),
    unavailable:manifest.unavailable.length, ready_for_copy:manifest.ready_for_copy === true && !!manifest.picture_review};
  if (!apply) return summary; // No credential read and no client initialization.
  const key = env.KG_MEDIA_STORAGE_KEY;
  assert(typeof key === 'string' && key.length >= 20 && key.trim() === key, 'An existing Storage server credential is required');
  const storage = await createStorage(key);
  const copied = await copyPreparedMedia({manifest, manifestSha256:hash, root, storage, decode, now});
  return {...summary, copies_verified:copied.receipts.length, receipt_file:'copy-receipts.json'};
}

function args(argv) {
  const options = {}, seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    assert(!seen.has(key), 'Duplicate command option'); seen.add(key);
    if (key === '--apply') options.apply = true;
    else if (key === '--manifest' || key === '--approved-manifest-sha256') {
      assert(argv[i + 1] && !argv[i + 1].startsWith('--'), 'Missing command option value');
      options[key === '--manifest' ? 'manifestPath' : 'approvedManifestSha256'] = argv[++i];
    } else throw Error('Unknown command option');
  }
  return options;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  Promise.resolve().then(() => runCopy(args(process.argv.slice(2)))).then(result => console.log(JSON.stringify(result, null, 2))).catch(() => {
    console.error('Restricted media copy failed. No publication proof was completed; inspect the reviewed package and any partial receipt index. Credentials and provider diagnostics are omitted.');
    process.exitCode = 1;
  });
}
