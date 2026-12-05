import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVerifiedRest } from '../ol3c-client/verified-rest.mjs';

const REF = 'abcdefghijklmnopqrst';
const ORIGIN = 'https://' + REF + '.supabase.co';
const KEY = 'sb_publishable_fixture';
const A = '10000000-0000-0000-0000-000000000001';
const B = '10000000-0000-0000-0000-000000000002';
const user = id => ({ id, email_confirmed_at: '2026-01-01T00:00:00Z', is_anonymous: false });
const makeSession = (id = A, access_token = 'fictional-user-token-a') => ({ user: user(id), access_token });
const bad = (code, uncertain) => e => e.code === code && (uncertain === undefined || e.uncertain === uncertain);
function fixture(extra = {}) {
  let current = makeSession(), verified = user(A), cb, verifyError = null, sessionError = null;
  let reply = async () => new Response(JSON.stringify([{ id: 1 }]),
    { status: 200, headers: { 'content-range': '0-0/1' } });
  const calls = [], verifies = [], config = [];
  let unsubscribed = false;
  const createClient = (...args) => {
    config.push(args);
    return { auth: {
      getSession: async () => ({ data: { session: current }, error: sessionError }),
      getUser: async token => { verifies.push(token); return { data: { user: verified }, error: verifyError }; },
      onAuthStateChange: f => { cb = f; return { data: { subscription: { unsubscribe: () => { unsubscribed = true; } } } }; }
    } };
  };
  const fetchImpl = async (...args) => { calls.push(args); return reply(...args); };
  const opts = { projectRef: REF, publishableKey: KEY, createClient, fetchImpl,
    resources: { fixture_reference: ['GET','HEAD'], fixture_reviews: ['GET','POST'], fixture_state: ['GET','POST','PATCH'] }, ...extra };
  const api = createVerifiedRest(opts);
  return { api, opts, calls, verifies, config, get unsubscribed() { return unsubscribed; },
    set session(s) { current = s; }, set verified(u) { verified = u; },
    set verifyError(e) { verifyError = e; }, set sessionError(e) { sessionError = e; },
    event(e, s) { current = s; cb(e, s); },
    respond(f) { reply = f; } };
}

test('read/count uses project-bound verified JWT, not the key or an external session', async () => {
  const x = fixture();
  const lease = await x.api.begin();
  const result = await x.api.request(lease, 'fixture_reference', { query: 'select=id&limit=1', prefer: 'count=exact' });
  assert.deepEqual(result, { data: [{id: 1}], total: 1, status: 200 });
  assert.equal(x.config[0][0], ORIGIN);
  assert.equal(x.config[0][2].auth.storageKey, 'sb-' + REF + '-auth-token');
  assert.equal(x.config[0][2].auth.detectSessionInUrl, false);
  assert.deepEqual(x.verifies, ['fictional-user-token-a']);
  const [url, init] = x.calls[0];
  assert.equal(url, ORIGIN + '/rest/v1/fixture_reference?select=id&limit=1');
  assert.equal(init.headers.apikey, KEY);
  assert.equal(init.headers.Authorization, 'Bearer fictional-user-token-a');
  assert.equal(init.headers.Prefer, 'count=exact');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.redirect, 'error');
  assert.equal(init.cache, 'no-store');
});
test('legacy key is accepted only for the same project and anon role', () => {
  const x = fixture();
  const jwt = (role, ref) => 'a.' + Buffer.from(JSON.stringify({ role, ref })).toString('base64url') + '.b';
  assert.doesNotThrow(() => createVerifiedRest({ ...x.opts, publishableKey: jwt('anon', REF) }));
  for (const key of [jwt('service_role', REF), jwt('anon', 'zzzzzzzzzzzzzzzzzzzz'), 'sb_secret_fixture', 'other'])
    assert.throws(() => createVerifiedRest({ ...x.opts, publishableKey: key }), bad('TECHNICAL_CONFIGURATION_INVALID'));
});
test('reject malformed origin and non-table resource names', () => {
  const x = fixture();
  assert.throws(() => createVerifiedRest({ ...x.opts, projectRef: REF + '.bad' }), bad('TECHNICAL_CONFIGURATION_INVALID'));
  assert.throws(() => createVerifiedRest({ ...x.opts, resources: { 'rpc/fixture': ['GET'] } }), bad('TECHNICAL_RESOURCE_INVALID'));
});
test('signed-out, anonymous and key-as-token clients never reach REST', async () => {
  const x = fixture();
  for (const s of [null, { ...makeSession(), user: { ...user(A), is_anonymous: true } }, makeSession(A, KEY)]) {
    x.session = s;
    await assert.rejects(x.api.begin(), bad('TECHNICAL_SIGN_IN_REQUIRED'));
  }
  assert.equal(x.calls.length, 0);
});
test('unverified, wrong-project-token verification failure, mismatched or unconfirmed identity fail closed', async () => {
  const x = fixture();
  for (const u of [null, user(B), { ...user(A), email_confirmed_at: null }, { ...user(A), is_anonymous: true }]) {
    x.verified = u;
    await assert.rejects(x.api.begin(), bad('TECHNICAL_VERIFICATION_FAILED'));
  }
  x.verified = user(A); x.verifyError = new Error('not valid in this project');
  await assert.rejects(x.api.begin(), bad('TECHNICAL_VERIFICATION_FAILED'));
  assert.equal(x.calls.length, 0);
});
test('legacy read-only resources, unknown lease and injection are rejected before dispatch', async () => {
  const x = fixture(), lease = await x.api.begin();
  await assert.rejects(x.api.request({ uid: A }, 'fixture_reference'), bad('TECHNICAL_LEASE_REQUIRED'));
  await assert.rejects(x.api.request(lease, 'fixture_reference', { method: 'POST', body: {} }), bad('TECHNICAL_RESOURCE_DENIED'));
  await assert.rejects(x.api.request(lease, '../fixture_reviews'), bad('TECHNICAL_RESOURCE_DENIED'));
  await assert.rejects(x.api.request(lease, 'fixture_reviews', { query: 'select=id#fragment' }), bad('TECHNICAL_RESOURCE_DENIED'));
  await assert.rejects(x.api.request(lease, 'fixture_reviews', { prefer: 'count=exact\r\nAuthorization: x' }), bad('TECHNICAL_HEADER_INVALID'));
  assert.equal(x.calls.length, 0);
});
test('multi-step review update keeps one verified identity and preserves upsert body', async () => {
  const x = fixture(), lease = await x.api.begin();
  await x.api.request(lease, 'fixture_reviews');
  x.respond(async () => new Response(null, { status: 204 }));
  const body = [{ id: 1, history: [{ sid: 'fictional-attempt' }] }];
  const result = await x.api.request(lease, 'fixture_reviews', { method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal', body });
  assert.deepEqual(result, { data: null, status: 204, total: null });
  assert.equal(x.calls[1][1].headers.Prefer, 'resolution=merge-duplicates,return=minimal');
  assert.deepEqual(JSON.parse(x.calls[1][1].body), body);
});
test('token rotation invalidates an old multi-step operation without resending a write', async () => {
  const x = fixture(), lease = await x.api.begin();
  await x.api.request(lease, 'fixture_reviews');
  x.event('TOKEN_REFRESHED', makeSession(A, 'fictional-rotated'));
  await assert.rejects(x.api.request(lease, 'fixture_reviews', { method: 'POST', body: [] }), bad('TECHNICAL_SESSION_CHANGED'));
  assert.equal(x.calls.length, 1);
  const fresh = await x.api.begin();
  await x.api.request(fresh, 'fixture_reviews');
  assert.equal(x.calls[1][1].headers.Authorization, 'Bearer fictional-rotated');
});
test('A to B to A account switch invalidates earlier operations even with original token', async () => {
  const x = fixture(), lease = await x.api.begin();
  x.event('SIGNED_IN', makeSession(B, 'fictional-b'));
  x.event('SIGNED_IN', makeSession(A));
  await assert.rejects(x.api.request(lease, 'fixture_reference'), bad('TECHNICAL_SESSION_CHANGED'));
  assert.equal(x.calls.length, 0);
});
test('delayed read after logout is not delivered', async () => {
  const x = fixture(), lease = await x.api.begin();
  x.respond(async () => { x.event('SIGNED_OUT', null); return new Response('[{"private":"fixture"}]'); });
  await assert.rejects(x.api.request(lease, 'fixture_state'), bad('TECHNICAL_READ_UNAVAILABLE', false));
  assert.equal(x.calls.length, 1);
});
test('delayed response body after account switch is not delivered', async () => {
  const x = fixture(), lease = await x.api.begin();
  x.respond(async () => ({ ok: true, status: 200, headers: new Headers(),
    text: async () => { x.event('SIGNED_IN', makeSession(B, 'fictional-b')); return '[{"private":"fixture"}]'; } }));
  await assert.rejects(x.api.request(lease, 'fixture_state'), bad('TECHNICAL_READ_UNAVAILABLE', false));
});
test('uncertain write remains uncertain after logout or transport error; never auto-retry', async () => {
  for (const response of ['logout','network','500']) {
    const x = fixture(), lease = await x.api.begin();
    x.respond(async () => {
      if (response === 'logout') { x.event('SIGNED_OUT', null); return new Response(null, { status: 204 }); }
      if (response === '500') return new Response(null, { status: 500 });
      throw Error('transport');
    });
    await assert.rejects(x.api.request(lease, 'fixture_state', { method: 'POST', body: { id: 1 } }),
      bad(response === '500' ? 'TECHNICAL_REQUEST_REJECTED' : 'TECHNICAL_WRITE_UNCONFIRMED', true));
    assert.equal(x.calls.length, 1);
  }
});
test('server denial never falls back to anon', async () => {
  const x = fixture(), lease = await x.api.begin();
  x.respond(async () => new Response(null, { status: 403 }));
  await assert.rejects(x.api.request(lease, 'fixture_reviews'), e => e.status === 403 && e.code === 'TECHNICAL_REQUEST_REJECTED');
  assert.equal(x.calls.length, 1);
});
test('releasing a lease and closing the adapter reject further access without signing out', async () => {
  const x = fixture(), lease = await x.api.begin();
  x.api.release(lease);
  await assert.rejects(x.api.request(lease, 'fixture_reference'), bad('TECHNICAL_LEASE_REQUIRED'));
  x.api.close();
  assert.equal(x.unsubscribed, true);
  await assert.rejects(x.api.begin(), bad('TECHNICAL_SESSION_CLOSED'));
});

test('the caller can fence a complete logical load before exposing its buffered result', async () => {
  const x = fixture(), lease = await x.api.begin();
  await x.api.request(lease, 'fixture_reference');
  await x.api.assert(lease);
  x.event('SIGNED_IN', makeSession(B, 'fictional-b'));
  await assert.rejects(x.api.assert(lease), bad('TECHNICAL_SESSION_CHANGED'));
  x.api.release(lease);
  await assert.rejects(x.api.assert(lease), bad('TECHNICAL_LEASE_REQUIRED'));
});

test('private display invalidation is synchronous and never exposes tokens', async () => {
  const events = [], x = fixture({ onInvalidate: event => events.push(event) });
  x.event('INITIAL_SESSION', makeSession());
  assert.equal(events.length, 0);
  const lease = await x.api.begin();
  x.event('TOKEN_REFRESHED', makeSession(A, 'fictional-rotated'));
  assert.deepEqual(events, [{ reason: 'TOKEN_REFRESHED', uid: A }]);
  await assert.rejects(x.api.assert(lease), bad('TECHNICAL_SESSION_CHANGED'));
  x.event('SIGNED_OUT', null);
  assert.deepEqual(events[1], { reason: 'SIGNED_OUT', uid: null });
  x.api.close(); x.api.close();
  assert.equal(events.length, 3);
  assert.deepEqual(events[2], { reason: 'CLOSED', uid: null });
});

test('a failed display listener cannot disable session fencing', async () => {
  const x = fixture({ onInvalidate: () => { throw Error('fixture UI failure'); } });
  const lease = await x.api.begin();
  assert.doesNotThrow(() => x.event('SIGNED_IN', makeSession(B, 'fictional-b')));
  await assert.rejects(x.api.request(lease, 'fixture_reference'), bad('TECHNICAL_SESSION_CHANGED'));
  assert.equal(x.calls.length, 0);
});
