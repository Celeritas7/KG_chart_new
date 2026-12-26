// Real HTTP router + production entry wiring, with invented clients and fetch.
// No database, remote URL or real provider is contacted by this suite.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { makeRoutedHandler, KG_PRONUNCIATION_SCOPED_ROUTING_ENABLED }
  from '../../supabase/functions/kg-pronounce/router.ts';

const UID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ID = '99946000-0000-4000-8000-000000000001';
const WORD = '10000000-0000-4000-8000-000000000001';
const TOKEN = 'Bearer fictional-token';
const wav = Buffer.alloc(44 + 16000);
wav.write('RIFF', 0); wav.write('WAVE', 8); wav.write('fmt ', 12);
wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(16000, 24); wav.writeUInt16LE(16, 34);
const BODY = { request_id: ID, expected_revision: 7, lang: 'my', text: 'my-food',
  source: 'word', vocabulary_id: WORD, sentence_id: null, audio: wav.toString('base64') };
const LEGACY_BODY = Object.fromEntries(Object.entries(BODY)
  .filter(([key]) => !['request_id', 'expected_revision'].includes(key)));
const SCORE = { score: 89, accuracy: 92, fluency: 86, completeness: 95, words: [] };
const AZ = { RecognitionStatus: 'Success', NBest: [{ PronunciationAssessment: {
  PronScore: 89, AccuracyScore: 92, FluencyScore: 86, CompletenessScore: 95 }, Words: [] }] };
const SNAPSHOT = { contract: 1, mode: 'restricted', revision: 7, server_enforced: true,
  languages: ['my'], topics: [{ language_code: 'my', topic_id: 'food' }], features: ['quiz.say'] };
const LEGACY_SNAPSHOT = { contract: 1, mode: 'legacy', revision: 0, server_enforced: false,
  languages: null, topics: null, features: null };
const ack = (status, result = null) => ({ request_id: ID, status, result,
  used: status === 'saved' ? 1 : 0, reserved: ['start', 'pending'].includes(status) ? 1 : 0, limit: 100 });
const rpcFailure = code => ({ data: null, error: { code, message: 'Synthetic failure' } });
const own = (object, key) => Object.hasOwn(object, key);

function setup(options = {}) {
  let ticket = null;
  const calls = { events: [], auth: 0, snapshots: 0, begin: [], finish: [], fetch: [],
    clientHeaders: [], service: 0, tables: [], inserts: [], legacyPermission: 0,
    dispatch: [], legacyFence: [], legacyCommit: [] };
  const userDb = {
    auth: { async getUser(token) {
      calls.events.push('auth'); calls.auth++; assert.equal(token, TOKEN.slice(7));
      if (options.authThrow) throw Error('Synthetic auth transport');
      return options.auth === false ? { data: { user: null }, error: { message: 'Denied' } }
        : { data: { user: { id: options.owner ?? UID } }, error: null };
    } },
    async rpc(name, args) {
      if (name === 'kg_chart_u3_my_access_snapshot') {
        calls.events.push('snapshot'); calls.snapshots++;
        if (options.snapshotThrow) throw Error('Synthetic unavailable snapshot');
        if (options.snapshotError) return rpcFailure(options.snapshotError);
        return { data: own(options, 'snapshot') ? options.snapshot : SNAPSHOT, error: null };
      }
      if (name === 'kg_chart_is_allowed') return { data: true, error: null };
      if (name === 'kg_chart_u3b2_can_pronounce') {
        calls.legacyPermission++;
        return { data: options.legacyPermission !== false, error: null };
      }
      if (name === 'kg_chart_rv34_dispatch_pronunciation') {
        calls.events.push('dispatch'); calls.dispatch.push(structuredClone(args));
        assert.deepEqual(args, calls.begin.at(-1));
        return { data: true, error: null };
      }
      if (name === 'kg_chart_rv34_legacy_pronunciation_stamp') {
        calls.legacyFence.push(structuredClone(args));
        return { data: 'a'.repeat(64), error: null };
      }
      assert.equal(name, 'kg_chart_f2_begin_pronunciation', 'Caller client must never finalize');
      calls.events.push('begin'); calls.begin.push(structuredClone(args));
      if (options.beginError) return rpcFailure(options.beginError);
      if (own(options, 'beginAck')) return { data: options.beginAck, error: null };
      if (ticket) {
        if (JSON.stringify(args) !== ticket.identity) return rpcFailure('23505');
        return { data: ack(ticket.state, ticket.result), error: null };
      }
      ticket = { identity: JSON.stringify(args), state: 'pending', result: null };
      if (options.lostBegin) { options.lostBegin = false; return rpcFailure('network'); }
      return { data: ack('start'), error: null };
    },
  };
  const adminDb = {
    async rpc(name, args) {
      if (name === 'kg_chart_rv34_finish_legacy_pronunciation') {
        calls.legacyCommit.push(structuredClone(args));
        assert.equal(args.p_stamp, 'a'.repeat(64));
        const { p_stamp, p_result, ...scope } = args;
        assert.deepEqual(scope, calls.legacyFence.at(-1));
        assert.deepEqual(p_result, SCORE);
        return { data: { saved: true, used: 1, limit: 100 }, error: null };
      }
      assert.equal(name, 'kg_chart_f2_finish_pronunciation', 'Service client must never begin');
      calls.events.push('finish'); calls.finish.push(structuredClone(args));
      assert.equal(args.p_owner, UID); assert.equal(args.p_request_id, ID);
      if (options.finishError) return rpcFailure(options.finishError);
      ticket.state = args.p_state; ticket.result = args.p_result;
      if (options.lostFinish) { options.lostFinish = false; return rpcFailure('network'); }
      return { data: own(options, 'finishAck') ? options.finishAck : ack(ticket.state, ticket.result), error: null };
    },
    from(name) {
      calls.tables.push(name);
      if (name === 'kg_chart_settings') return { select() { return this; }, eq() { return this; },
        async maybeSingle() { return { data: { value: 100 }, error: null }; } };
      assert.equal(name, 'kg_chart_pronunciation_attempts');
      return { select() { return this; }, eq() { return this; },
        async gte() { return { count: 0, error: null }; },
        async insert(row) { calls.inserts.push(row); return { error: null }; } };
    },
  };
  const deps = {
    env(name) {
      if (name === 'AZURE_SPEECH_KEY') return options.configured === false ? undefined : 'fictional-key';
      if (name === 'AZURE_SPEECH_REGION') return 'fictional-region';
      // A hostile/accidental environment flag must not activate the source gate.
      if (name === 'KG_PRONUNCIATION_SCOPED_ROUTING_ENABLED') return 'true';
      return undefined;
    },
    userClient(header) { calls.clientHeaders.push(header); assert.equal(header, TOKEN); return userDb; },
    adminClient() { calls.service++; return adminDb; },
    async fetch(url, init) {
      calls.events.push('provider'); calls.fetch.push({ url, init });
      assert.match(String(url), /^https:\/\/fictional-region\.stt\.speech\.microsoft\.com\//);
      if (options.providerWait) await options.providerWait;
      if (options.providerThrow) throw Error('Synthetic provider transport');
      const status = options.providerStatuses?.shift() ?? 200;
      return new Response(JSON.stringify(options.azure ?? AZ), { status,
        headers: { 'Content-Type': 'application/json' } });
    },
  };
  if (own(options, 'scoped')) deps.scopedRoutingEnabledForTests = options.scoped;
  return { handler: makeRoutedHandler(deps), deps, userDb, adminDb, calls, options };
}
async function send(handler, body = BODY, headers = {}) {
  const res = await handler(new Request('https://synthetic.invalid/kg-pronounce', {
    method: 'POST', headers: { Authorization: TOKEN, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  }));
  return { status: res.status, body: await res.json(), headers: res.headers };
}
function noMutation(calls) {
  assert.equal(calls.begin.length, 0); assert.equal(calls.finish.length, 0);
  assert.equal(calls.fetch.length, 0); assert.equal(calls.service, 0);
  assert.deepEqual(calls.tables, []); assert.deepEqual(calls.inserts, []);
  assert.deepEqual(calls.dispatch, []); assert.deepEqual(calls.legacyFence, []); assert.deepEqual(calls.legacyCommit, []);
}
function generic(response, status, reason) {
  assert.equal(response.status, status);
  assert.deepEqual(response.body, { ok: false, reason });
}

test('production gate stays OFF; every identity-bearing request fails before legacy/provider', async () => {
  assert.equal(KG_PRONUNCIATION_SCOPED_ROUTING_ENABLED, false);
  const { handler, calls } = setup();
  for (const body of [BODY, { ...LEGACY_BODY, request_id: null },
    { ...LEGACY_BODY, expected_revision: null }, { ...LEGACY_BODY, request_id: ID },
    { ...LEGACY_BODY, expected_revision: 7 }]) {
    generic(await send(handler, body), 503, 'config');
  }
  noMutation(calls); assert.equal(calls.auth, 0); assert.equal(calls.snapshots, 0);
  const legacy = await send(handler, LEGACY_BODY);
  assert.equal(legacy.body.saved, true); assert.equal(legacy.body.score, SCORE.score);
  assert.ok(!own(legacy.body, 'request_id')); assert.equal(calls.snapshots, 0);
  assert.equal(calls.fetch.length, 1); assert.equal(calls.inserts.length, 1);
});

test('restricted real HTTP route binds caller begin, service finish and exact receipt identity', async () => {
  const { handler, calls } = setup({ scoped: true });
  const result = await send(handler);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true, saved: true, ...SCORE, used: 1, limit: 100,
    request_id: ID, expected_revision: 7 });
  assert.deepEqual(calls.events, ['auth', 'snapshot', 'begin', 'dispatch', 'provider', 'finish']);
  assert.deepEqual(calls.clientHeaders, [TOKEN]); assert.equal(calls.service, 1);
  assert.deepEqual(calls.tables, []); assert.deepEqual(calls.inserts, []);
  assert.equal(calls.legacyPermission, 0);
  assert.deepEqual(calls.finish[0], { p_owner: UID, p_expected_revision: 7,
    p_request_id: ID, p_state: 'saved', p_result: SCORE });
  assert.match(calls.begin[0].p_audio_sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(Object.keys(calls.begin[0]).sort(), ['p_expected_revision', 'p_request_id', 'p_lang',
    'p_text', 'p_vocabulary_id', 'p_sentence_id', 'p_source', 'p_audio_sha256'].sort());
  assert.equal(calls.begin[0].p_text, BODY.text);
  assert.equal(result.headers.get('Access-Control-Allow-Origin'), '*');
});

test('enabled route chooses legacy only from a verified canonical legacy snapshot', async () => {
  const enabled = setup({ scoped: true, snapshot: LEGACY_SNAPSHOT });
  const legacy = await send(enabled.handler, LEGACY_BODY);
  assert.equal(legacy.body.saved, true); assert.equal(enabled.calls.snapshots, 1);
  assert.equal(enabled.calls.begin.length, 0); assert.equal(enabled.calls.inserts.length, 0);
  assert.equal(enabled.calls.legacyCommit.length, 1); assert.equal(enabled.calls.legacyFence.length, 3);
  const wrongRoute = setup({ scoped: true, snapshot: LEGACY_SNAPSHOT });
  generic(await send(wrongRoute.handler), 409, 'reconcile'); noMutation(wrongRoute.calls);
  const stripped = setup({ scoped: true });
  generic(await send(stripped.handler, LEGACY_BODY), 400, 'bad_request'); noMutation(stripped.calls);
});

test('unverified, pending, unenforced and malformed snapshots cannot reach either write route', async () => {
  const invalid = [null, [], {}, { state: 'pending' }, { ...SNAPSHOT, contract: 2 },
    { ...SNAPSHOT, state: 'pending' }, { ...SNAPSHOT, error: 'unconfirmed' },
    { ...SNAPSHOT, mode: 'pending' }, { ...SNAPSHOT, server_enforced: false },
    { ...SNAPSHOT, server_enforced: 'true' }, { ...SNAPSHOT, revision: 0 },
    { ...SNAPSHOT, revision: Number.MAX_SAFE_INTEGER + 1 },
    { ...SNAPSHOT, languages: ['Bad'] }, { ...SNAPSHOT, features: ['bad feature'] },
    { ...SNAPSHOT, topics: [{ language_code: 'ja', topic_id: 'food' }] },
    { ...LEGACY_SNAPSHOT, languages: [] }];
  for (const snapshot of invalid) {
    for (const body of [BODY, LEGACY_BODY]) {
      const { handler, calls } = setup({ scoped: true, snapshot });
      generic(await send(handler, body), 503, 'unconfirmed'); noMutation(calls);
    }
  }
  for (const options of [{ snapshotThrow: true }, { snapshotError: 'unavailable' }]) {
    const { handler, calls } = setup({ scoped: true, ...options });
    generic(await send(handler), 503, 'unconfirmed'); noMutation(calls);
  }
  const denied = setup({ scoped: true, snapshotError: '42501' });
  generic(await send(denied.handler), 403, 'not_allowed'); noMutation(denied.calls);
});

test('auth, revision and caller-supplied owner/score validation never manufacture receipts', async () => {
  for (const options of [{ auth: false }, { authThrow: true }, { owner: 'not-a-user' }]) {
    const { handler, calls } = setup({ scoped: true, ...options });
    generic(await send(handler), 401, 'auth'); noMutation(calls); assert.equal(calls.snapshots, 0);
  }
  const badAuth = setup({ scoped: true });
  generic(await send(badAuth.handler, BODY, { Authorization: 'Basic fictional' }), 401, 'auth');
  noMutation(badAuth.calls);
  const stale = setup({ scoped: true });
  generic(await send(stale.handler, { ...BODY, expected_revision: 6 }), 409, 'reconcile'); noMutation(stale.calls);
  for (const body of [{ ...BODY, owner: UID }, { ...BODY, score: 100 },
    { ...BODY, lang: 'toString' }, { ...BODY, sentence_id: WORD },
    { ...BODY, audio: 'bad' }, { ...BODY, expected_revision: '7' }]) {
    const { handler, calls } = setup({ scoped: true });
    generic(await send(handler, body), 400, 'bad_request'); noMutation(calls);
  }
});

test('lost begin and finish acknowledgements recover only through the original ticket', async () => {
  const begun = setup({ scoped: true, lostBegin: true });
  generic(await send(begun.handler), 503, 'unconfirmed');
  assert.equal(begun.calls.fetch.length, 0); assert.equal(begun.calls.service, 0);
  const pending = await send(begun.handler);
  assert.deepEqual(pending.body, { ok: false, reason: 'pending', request_id: ID, expected_revision: 7 });
  assert.equal(begun.calls.fetch.length, 0);
  const finished = setup({ scoped: true, lostFinish: true });
  generic(await send(finished.handler), 503, 'unconfirmed');
  const saved = await send(finished.handler);
  assert.equal(saved.body.saved, true); assert.equal(saved.body.request_id, ID);
  assert.equal(saved.body.expected_revision, 7);
  assert.equal(finished.calls.fetch.length, 1); assert.equal(finished.calls.finish.length, 1);
  const changed = Buffer.from(wav); changed[100] = 1;
  generic(await send(finished.handler, { ...BODY, audio: changed.toString('base64') }), 409, 'reconcile');
  assert.equal(finished.calls.fetch.length, 1);
});

test('overlapping HTTP requests share one provider operation and replay the committed result', async () => {
  let release;
  const providerWait = new Promise(resolve => { release = resolve; });
  const { handler, calls } = setup({ scoped: true, providerWait });
  const first = send(handler);
  while (!calls.fetch.length) await new Promise(resolve => setImmediate(resolve));
  const duplicate = await send(handler);
  assert.deepEqual(duplicate.body, { ok: false, reason: 'pending', request_id: ID, expected_revision: 7 });
  release(); assert.equal((await first).body.saved, true);
  assert.equal((await send(handler)).body.saved, true);
  assert.equal(calls.fetch.length, 1); assert.equal(calls.finish.length, 1);
});

test('acknowledged quota, expiry and terminal outcomes echo identity without a saved claim', async () => {
  for (const [state, reason, status] of [['pending', 'pending', 409], ['expired', 'expired', 409],
    ['limit', 'limit', 429], ['no_speech', 'no_speech', 200], ['failed', 'assessment_failed', 502]]) {
    const { handler, calls } = setup({ scoped: true, beginAck: ack(state) });
    const result = await send(handler);
    assert.equal(result.status, status);
    assert.deepEqual(result.body, { ok: false, reason, request_id: ID, expected_revision: 7 });
    assert.equal(calls.fetch.length, 0); assert.equal(calls.finish.length, 0); assert.equal(calls.service, 0);
  }
  for (const [options, reason, state] of [
    [{ azure: { RecognitionStatus: 'NoMatch' } }, 'no_speech', 'no_speech'],
    [{ azure: { RecognitionStatus: 'InitialSilenceTimeout' } }, 'no_speech', 'no_speech'],
    [{ azure: { RecognitionStatus: 'BabbleTimeout' } }, 'no_speech', 'no_speech'],
    [{ azure: { RecognitionStatus: 'Unknown' } }, 'assessment_failed', 'failed'],
    [{ providerStatuses: [503, 503] }, 'assessment_failed', 'failed'],
  ]) {
    const { handler, calls } = setup({ scoped: true, ...options });
    const result = await send(handler);
    assert.deepEqual(result.body, { ok: false, reason, request_id: ID, expected_revision: 7 });
    assert.equal(calls.finish[0].p_state, state); assert.equal(calls.finish[0].p_result, null);
    const providers = calls.fetch.length;
    assert.deepEqual((await send(handler)).body, result.body);
    assert.equal(calls.fetch.length, providers); assert.equal(calls.finish.length, 1);
  }
});

test('SQL failures and malformed acknowledgements remain identity-free unknown/denied outcomes', async () => {
  for (const key of ['beginError', 'finishError']) {
    for (const [code, status, reason] of [['42501', 403, 'not_allowed'], ['40001', 409, 'reconcile'],
      ['23505', 409, 'reconcile'], ['22023', 400, 'bad_request'], ['network', 503, 'unconfirmed']]) {
      const { handler, calls } = setup({ scoped: true, [key]: code });
      generic(await send(handler), status, reason);
      assert.equal(calls.fetch.length, key === 'beginError' ? 0 : 1);
      assert.deepEqual(calls.inserts, []);
    }
  }
  for (const beginAck of [null, { ...ack('start'), request_id: WORD },
    { ...ack('start'), used: null }, ack('unknown'),
    ack('saved', { ...SCORE, request_id: WORD }),
    ack('saved', { ...SCORE, words: [{ w: 'word', accuracy: 90, error: 'None', extra: true }] })]) {
    const { handler, calls } = setup({ scoped: true, beginAck });
    generic(await send(handler), 503, 'unconfirmed');
    assert.equal(calls.fetch.length, 0); assert.equal(calls.service, 0);
  }
  for (const finishAck of [null, ack('pending'), ack('saved', { ...SCORE, score: 100 }),
    { ...ack('saved', SCORE), request_id: WORD }]) {
    const { handler, calls } = setup({ scoped: true, finishAck });
    generic(await send(handler), 503, 'unconfirmed'); assert.equal(calls.fetch.length, 1);
  }
});

test('real Azure helper retains headers, Burmese reference transformation and one internal retry', async () => {
  const { handler, calls } = setup({ scoped: true, providerStatuses: [503, 200] });
  const result = await send(handler, { ...BODY, text: 'ဘာလိုချင်လဲ' });
  assert.equal(result.body.saved, true); assert.equal(calls.fetch.length, 2);
  assert.equal(calls.begin.length, 1); assert.equal(calls.finish.length, 1);
  assert.equal(calls.begin[0].p_text, 'ဘာလိုချင်လဲ');
  for (const { url, init } of calls.fetch) {
    assert.match(url, /language=my-MM&format=detailed$/); assert.equal(init.method, 'POST');
    assert.equal(init.headers['Ocp-Apim-Subscription-Key'], 'fictional-key');
    assert.equal(init.headers['Content-Type'], 'audio/wav; codecs=audio/pcm; samplerate=16000');
    const config = JSON.parse(Buffer.from(init.headers['Pronunciation-Assessment'], 'base64').toString('utf8'));
    assert.equal(config.ReferenceText, 'ဘာ လို ချင် လဲ');
    assert.equal(config.GradingSystem, 'HundredMark'); assert.equal(config.Granularity, 'Word');
    assert.deepEqual(Buffer.from(init.body), wav); assert.ok(init.signal instanceof AbortSignal);
  }
});

test('GET/CORS stay public and missing provider configuration cannot reserve or expose secrets', async () => {
  const { handler, calls } = setup({ scoped: true, configured: false });
  const health = await handler(new Request('https://synthetic.invalid/kg-pronounce?check=1'));
  assert.deepEqual(await health.json(), { ok: true, configured: false });
  const preflight = await handler(new Request('https://synthetic.invalid/kg-pronounce', { method: 'OPTIONS' }));
  assert.equal(preflight.status, 200); assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), '*');
  generic(await send(handler), 500, 'config'); noMutation(calls); assert.equal(calls.auth, 0);
});

test('actual Deno entry wires anon Authorization and service clients with the immutable default gate', async () => {
  const path = new URL('../../supabase/functions/kg-pronounce/index.ts', import.meta.url);
  let source = await readFile(path, 'utf8');
  assert.match(source, /import \{ makeRoutedHandler \} from '\.\/router\.ts'/);
  assert.doesNotMatch(source, /scopedRoutingEnabledForTests/);
  // Only external runtime imports are substituted. The entry's client options,
  // real router import, environment reads and serve invocation execute intact.
  source = source.replace("import { createClient } from 'npm:@supabase/supabase-js@2';",
    'const createClient = globalThis.__kgPronounceCreateClient;')
    .replace("'./router.ts'", JSON.stringify(new URL('../../supabase/functions/kg-pronounce/router.ts', import.meta.url).href));
  const fixture = setup();
  const created = [];
  let captured;
  const original = { Deno: globalThis.Deno, fetch: globalThis.fetch,
    createClient: globalThis.__kgPronounceCreateClient };
  try {
    globalThis.__kgPronounceCreateClient = (url, key, options) => {
      created.push({ url, key, options });
      assert.equal(url, 'https://synthetic.invalid');
      return key === 'fictional-anon' ? fixture.userDb : fixture.adminDb;
    };
    globalThis.fetch = fixture.deps.fetch;
    globalThis.Deno = { env: { get(name) {
      return { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_ANON_KEY: 'fictional-anon',
        SUPABASE_SERVICE_ROLE_KEY: 'fictional-service' }[name] ?? fixture.deps.env(name);
    } }, serve(handler) { captured = handler; } };
    const javascript = stripTypeScriptTypes(source);
    await import('data:text/javascript;base64,' + Buffer.from(javascript).toString('base64'));
    assert.equal(typeof captured, 'function');
    generic(await send(captured), 503, 'config'); assert.equal(created.length, 0);
    assert.equal((await send(captured, LEGACY_BODY)).body.saved, true);
    assert.deepEqual(created, [
      { url: 'https://synthetic.invalid', key: 'fictional-anon', options: {
        global: { headers: { Authorization: TOKEN } }, auth: { persistSession: false } } },
      { url: 'https://synthetic.invalid', key: 'fictional-service', options: { auth: { persistSession: false } } },
    ]);
    assert.equal(fixture.calls.snapshots, 0); assert.equal(fixture.calls.fetch.length, 1);
  } finally {
    if (original.Deno === undefined) delete globalThis.Deno; else globalThis.Deno = original.Deno;
    globalThis.fetch = original.fetch;
    if (original.createClient === undefined) delete globalThis.__kgPronounceCreateClient;
    else globalThis.__kgPronounceCreateClient = original.createClient;
  }
});
