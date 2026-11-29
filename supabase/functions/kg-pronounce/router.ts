// F2E2f: reviewed client integration only. Activation remains a separately
// approved release gate; no environment variable, header or request enables it.
import { CORS, callAzure, makeHandler as makeLegacyHandler, PronunciationAuthorizationError } from './core.ts';
import type { Deps, LegacyScope } from './core.ts';
import { makePronunciationProtocol } from './protocol.mjs';

export const KG_PRONUNCIATION_SCOPED_ROUTING_ENABLED = false;

type RouterDeps = Deps & { scopedRoutingEnabledForTests?: boolean };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { ...CORS, 'Content-Type': 'application/json' },
});
const fail = (status: number, reason: string) => json(status, { ok: false, reason });
const uuid = (x: unknown) => typeof x === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const isLanguage = (x: unknown) => typeof x === 'string' && /^[a-z]{2,3}$/.test(x);
const isFeature = (x: unknown) => typeof x === 'string' && /^[a-z][a-z0-9.]*$/.test(x);
const validArray = (xs: unknown, predicate: (x: any) => boolean, max: number) =>
  Array.isArray(xs) && xs.length <= max && xs.every(predicate);

// Mirrors contract 1's structural boundaries. Only the database determines
// content permission; this snapshot selects a route, never authorizes a score.
function routeFor(snapshot: any): 'legacy' | 'restricted' | null {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot) ||
      Object.keys(snapshot).length !== 7 ||
      !['contract', 'mode', 'revision', 'server_enforced', 'languages', 'topics', 'features']
        .every(key => Object.hasOwn(snapshot, key)) ||
      snapshot.contract !== 1 || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0 ||
      typeof snapshot.server_enforced !== 'boolean') return null;
  if (snapshot.mode === 'legacy') return snapshot.languages === null &&
    snapshot.topics === null && snapshot.features === null ? 'legacy' : null;
  if (snapshot.mode !== 'restricted' || snapshot.server_enforced !== true || snapshot.revision < 1 ||
      !validArray(snapshot.languages, isLanguage, 100) ||
      !validArray(snapshot.features, isFeature, 100) ||
      !validArray(snapshot.topics, (t: any) => t && typeof t === 'object' && !Array.isArray(t) &&
        isLanguage(t.language_code) && typeof t.topic_id === 'string' &&
        t.topic_id.length > 0 && t.topic_id.length <= 150 &&
        snapshot.languages.includes(t.language_code), 2000)) return null;
  return 'restricted';
}

// The guarded calls return only explicit acknowledgements. Unknown RPC
// responses, transport failures and authorization errors all fail closed.
async function continuityRpc(db: any, name: string, args: Record<string, unknown>) {
  try {
    const { data, error } = await db.rpc(name, args);
    if (error) throw new PronunciationAuthorizationError(error.code);
    return data;
  } catch (error) {
    if (error instanceof PronunciationAuthorizationError) throw error;
    throw new PronunciationAuthorizationError();
  }
}

export function makeRoutedHandler(deps: RouterDeps) {
  // This override is an injected test dependency. index.ts never supplies it.
  const scoped = deps.scopedRoutingEnabledForTests ?? KG_PRONUNCIATION_SCOPED_ROUTING_ENABLED;
  const legacy = makeLegacyHandler(deps);
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return legacy(req);
    let body: any;
    try { body = await req.clone().json(); }
    catch { return scoped ? fail(400, 'bad_request') : legacy(req); }
    const carriesIdentity = body && typeof body === 'object' &&
      (Object.hasOwn(body, 'request_id') || Object.hasOwn(body, 'expected_revision'));
    if (!scoped) return carriesIdentity ? fail(503, 'config') : legacy(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'bad_request');
    if (!(deps.env('AZURE_SPEECH_KEY') && deps.env('AZURE_SPEECH_REGION'))) return fail(500, 'config');
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) return fail(401, 'auth');
    let userDb: any, user: any;
    try {
      userDb = deps.userClient(authHeader);
      const { data, error } = await userDb.auth.getUser(authHeader.slice(7));
      user = data?.user;
      if (error || !uuid(user?.id)) return fail(401, 'auth');
    } catch { return fail(401, 'auth'); }
    let snapshot: any;
    try {
      const { data, error } = await userDb.rpc('kg_chart_u3_my_access_snapshot');
      if (error) return fail(error.code === '42501' ? 403 : 503,
        error.code === '42501' ? 'not_allowed' : 'unconfirmed');
      snapshot = data;
    } catch { return fail(503, 'unconfirmed'); }
    const route = routeFor(snapshot);
    if (!route) return fail(503, 'unconfirmed');
    if (route === 'legacy') {
      if (carriesIdentity) return fail(409, 'reconcile');
      // Pin the original verified UID and legacy revision. The old
      // can_pronounce predicate alone is also true for restricted learners.
      let stamp: string | null = null;
      const argsFor = (owner: string, scope: LegacyScope) => {
        if (owner !== user.id) throw new PronunciationAuthorizationError('42501');
        return { p_owner: user.id, p_expected_revision: snapshot.revision, ...scope };
      };
      const guarded = makeLegacyHandler(deps, {
        check: async (owner, scope) => {
          const current = await continuityRpc(userDb, 'kg_chart_rv34_legacy_pronunciation_stamp', argsFor(owner, scope));
          if (typeof current !== 'string' || !/^[0-9a-f]{64}$/.test(current)) {
            throw new PronunciationAuthorizationError();
          }
          if (stamp !== null && stamp !== current) throw new PronunciationAuthorizationError('40001');
          stamp = current;
        },
        commit: async (admin, owner, scope, result) => {
          if (stamp === null) throw new PronunciationAuthorizationError();
          const ack = await continuityRpc(admin, 'kg_chart_rv34_finish_legacy_pronunciation',
            { ...argsFor(owner, scope), p_stamp: stamp, p_result: result });
          if (!ack || Object.keys(ack).length !== 3 || typeof ack.saved !== 'boolean' ||
              !Number.isSafeInteger(ack.used) || ack.used < 0 ||
              !Number.isSafeInteger(ack.limit) || ack.limit < 1 ||
              (ack.saved && (ack.used < 1 || ack.used > ack.limit))) {
            throw new PronunciationAuthorizationError();
          }
          return ack;
        },
      });
      return guarded(req);
    }
    // An old/stripped request from a restricted account cannot reach legacy.
    if (!carriesIdentity || !uuid(body.request_id) ||
        !Number.isSafeInteger(body.expected_revision) || body.expected_revision < 1) return fail(400, 'bad_request');
    if (body.expected_revision !== snapshot.revision) return fail(409, 'reconcile');

    let dispatchArgs: Record<string, unknown> | null = null;
    const restricted = makePronunciationProtocol({
      authenticate: async () => user,
      begin: async (_header: string, args: Record<string, unknown>) => {
        const { data, error } = await userDb.rpc('kg_chart_f2_begin_pronunciation', args);
        if (error) throw error;
        dispatchArgs = args;
        return data;
      },
      finish: async (args: Record<string, unknown>) => {
        // Only this trusted path uses a service client, after a valid start.
        const { data, error } = await deps.adminClient().rpc('kg_chart_f2_finish_pronunciation', args);
        if (error) throw error;
        return data;
      },
      assess: async ({ wav, locale, text }: { wav: Uint8Array; locale: string; text: string }) => {
        const assessed = await callAzure(deps, wav, locale, text, async () => {
          if (dispatchArgs === null) throw new PronunciationAuthorizationError();
          const allowed = await continuityRpc(userDb, 'kg_chart_rv34_dispatch_pronunciation', dispatchArgs);
          if (allowed !== true) throw new PronunciationAuthorizationError();
        });
        if ('error' in assessed) throw new Error('Provider assessment failed');
        return assessed.data;
      },
    });
    const response = await restricted(authHeader, body);
    return json(response.status, response.body);
  };
}
