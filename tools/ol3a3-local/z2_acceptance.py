#!/usr/bin/env python3
"""OL-3A3-Z2: real local Auth/JWT and PostgREST acceptance.

No hosted URL or credentials accepted. All state changes use fictional accounts
in the fresh, verified, disposable Z1 stack. Synthetic activation is local only.
"""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid

from foundation import API, ROOT, Local, INACTIVE_LEGACY, require, source_check

BASE = 'fc4dc20ed6fd145f90c6d4374d86d74ce0697ada'
SNAP = 'kg_chart_u3_my_access_snapshot'
CATALOG = 'kg_chart_ol2_my_chart_catalog'
TOPIC = 'kg_chart_ol2_my_chart_topic'
REVIEW = 'kg_chart_olr1a_review_new_learner'
ENROLL = 'kg_chart_olr1a_enroll_new_learner'
ADOPT_REVIEW = 'kg_chart_ol1b_review_learner'
ADOPT = 'kg_chart_ol1b_publish_learner'
REPLACE = 'kg_chart_ol1b_replace_grants'
LIFECYCLE = 'kg_chart_ol1b_learner_lifecycle'
STATE = 'kg_chart_ol2_admin_lifecycle_state'
WORD = '20000000-0000-0000-0000-000000000001'
WORDS = [WORD, '20000000-0000-0000-0000-000000000002']
HISTORY_TABLES = [
    'kg_chart_quiz_sessions', 'kg_chart_quiz_answers', 'kg_chart_user_ratings',
    'kg_chart_topic_completions', 'kg_chart_user_prefs',
    'kg_chart_pronunciation_attempts', 'kg_chart_flags', 'kg_chart_reviews',
    'kg_chart_progress_resets', 'kg_chart_topic_unlocks', 'kg_chart_user_levels',
]
STATE_TABLES = [
    'public.kg_chart_users', 'public.kg_chart_access_profiles',
    'public.kg_chart_access_languages', 'public.kg_chart_access_topics',
    'public.kg_chart_access_features', 'public.kg_chart_access_draft_audit',
    'kg_chart_ol1b_private.anchors', 'kg_chart_ol1b_private.learners',
    'kg_chart_ol1b_private.lifecycle_audit', 'kg_chart_ol1b_private.operation_context',
    'kg_chart_ol1b_private.source_audit', 'kg_chart_ol1b_private.save_receipts',
    'kg_chart_ol1b_private.record_versions', 'public.kg_chart_vocabulary_translations',
] + ['public.' + t for t in HISTORY_TABLES]


def jwt_claims(token):
    require(isinstance(token, str) and token.count('.') == 2, 'Malformed Auth JWT')
    payload = token.split('.')[1]
    return json.loads(base64.urlsafe_b64decode(payload + '=' * (-len(payload) % 4)))


def forged_token(token, target):
    # Change the subject in the signed payload without signing it. This is
    # an intentionally invalid token, used only against our isolated gateway.
    header, _, sig = token.split('.')
    claims = dict(jwt_claims(token), sub=target, email='admin@example.invalid')
    payload = base64.urlsafe_b64encode(json.dumps(claims, separators=(',', ':')).encode()).decode().rstrip('=')
    return '.'.join((header, payload, sig))


def target(ids, who):
    email = who + '@example.invalid'
    return {'p_uid': ids[email], 'p_email': email}


def selection(lang, topic='food', features=True):
    data = {'p_languages': [lang], 'p_topics': [{'language_code': lang, 'topic_id': topic}]}
    if features:
        data['p_features'] = ['chart']
    return data


def checked_status(result, label, status=200, code=None):
    actual, body = result
    if code is not None:
        # Deliberate application conflicts must be returned as HTTP 409,
        # not retried indefinitely or classified by a transport timeout.
        valid_status = actual == 409 if code == 'PT409' else 400 <= actual < 600
        require(valid_status and isinstance(body, dict) and body.get('code') == code,
                f'{label}: expected {code}, got HTTP {actual}, code={body.get("code") if isinstance(body, dict) else None}')
    else:
        require(actual == status, f'{label}: expected HTTP {status}, got HTTP {actual}, code={body.get("code") if isinstance(body, dict) else None}')
    return body


def rpc(local, token, name, args=None, deny=None):
    return checked_status(local.request('POST', '/rest/v1/rpc/' + name,
        key=local.anon, bearer=token, body={} if args is None else args), name, code=deny)


def read(local, token, table, query='select=*'):
    rows = checked_status(local.request('GET', '/rest/v1/' + table + '?' + query,
        key=local.anon, bearer=token), table)
    require(isinstance(rows, list), f'{table}: expected row list')
    return rows


def digest_rows(local, tables):
    # Independent owner-side readback only; no production data or fixture
    # content is printed. Hash row state, not sequences/physical tuple versions.
    terms = ["(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM "
             + name + " t)" for name in tables]
    return local.pg("SELECT md5(jsonb_build_array(" + ','.join(terms) + ")::text);")


def verify_user(local, access, email, uid):
    claims = jwt_claims(access)
    require(claims.get('sub') == uid and claims.get('email') == email
            and claims.get('role') == 'authenticated' and claims.get('exp', 0) > time.time()
            and isinstance(claims.get('session_id'), str),
            'Auth-issued JWT claims do not match the fictional account')
    user = checked_status(local.request('GET', '/auth/v1/user', key=local.anon, bearer=access), 'Auth getUser')
    require(user.get('id') == uid and user.get('email') == email, 'Native Auth identity mismatch')
    return claims


def login(local, ids, who):
    email = who + '@example.invalid'
    data = checked_status(local.request('POST', '/auth/v1/token?grant_type=password',
        key=local.anon, body={'email': email, 'password': local.password}), 'Auth password login')
    require(data.get('user', {}).get('id') == ids[email], 'Login returned another identity')
    access, refresh = data.get('access_token'), data.get('refresh_token')
    require(isinstance(refresh, str) and bool(refresh), 'Refresh token missing')
    verify_user(local, access, email, ids[email])
    return {'who': who, 'email': email, 'uid': ids[email], 'access': access, 'refresh': refresh}


def refresh_session(local, session):
    data = checked_status(local.request('POST', '/auth/v1/token?grant_type=refresh_token',
        key=local.anon, body={'refresh_token': session['refresh']}), 'Auth token refresh')
    require(data.get('user', {}).get('id') == session['uid'], 'Refresh returned another identity')
    claims = verify_user(local, data.get('access_token'), session['email'], session['uid'])
    require(claims['session_id'] == jwt_claims(session['access'])['session_id'],
            'Refresh unexpectedly changed session identity')
    require(isinstance(data.get('refresh_token'), str) and data['refresh_token']
            and data['refresh_token'] != session['refresh'], 'Refresh rotation not observed')
    return dict(session, access=data['access_token'], refresh=data['refresh_token'])


def state(local, admin, person):
    obj = rpc(local, admin, STATE, person)
    require(obj.get('uid') == person['p_uid'] and obj.get('email') == person['p_email']
            and obj.get('contract') == 1 and obj.get('features') == ['chart']
            and obj.get('identity_verified') is True, 'Authoritative admin readback mismatch')
    return obj


def assert_scope(local, token, uid, lang):
    snap = rpc(local, token, SNAP)
    require(snap.get('contract') == 1 and snap.get('mode') == 'restricted'
            and snap.get('server_enforced') is True and snap.get('features') == ['chart']
            and snap.get('languages') == [lang]
            and snap.get('topics') == selection(lang)['p_topics'], 'Restricted snapshot scope mismatch')
    rev = snap.get('revision')
    require(type(rev) is int and 1 <= rev <= 9007199254740990, 'Invalid permission revision')
    catalog = rpc(local, token, CATALOG)
    require(catalog.get('owner_id') == uid and catalog.get('permission_revision') == rev
            and catalog.get('server_enforced') is True and catalog.get('mode') == 'restricted'
            and [x['code'] for x in catalog.get('languages', [])] == [lang]
            and [(x['language_code'], x['topic_id']) for x in catalog.get('topics', [])] == [(lang, 'food')],
            'Restricted catalog mismatch')
    args = {'p_expected_revision': rev, 'p_language': lang, 'p_topic': 'food'}
    lesson = rpc(local, token, TOPIC, args)
    words = lesson.get('words', [])
    require(lesson.get('owner_id') == uid and lesson.get('permission_revision') == rev
            and lesson.get('language_code') == lang and lesson.get('topic', {}).get('topic_id') == 'food'
            and sorted(w['id'] for w in words) == WORDS
            and all(w['language_code'] == lang and w['topic_id'] == 'food'
                    and set(w) == {'id', 'topic_id', 'language_code', 'english_text', 'native_text', 'devanagari', 'pinyin'}
                    for w in words), 'Positive Chart projection widened or incomplete')
    other = 'my' if lang == 'ja' else 'ja'
    rpc(local, token, TOPIC, dict(args, p_language=other), deny='42501')
    rpc(local, token, TOPIC, dict(args, p_topic='hidden' if lang == 'ja' else 'friends'), deny='42501')
    rpc(local, token, TOPIC, dict(args, p_topic='missing'), deny='42501')
    langs = read(local, token, 'kg_chart_languages', 'select=code')
    topics = read(local, token, 'kg_chart_topic_translations', 'select=language_code,topic_id')
    vocab = read(local, token, 'kg_chart_vocabulary', 'select=id,topic_id')
    translations = read(local, token, 'kg_chart_vocabulary_translations', 'select=vocabulary_id,language_code')
    require(langs == [{'code': lang}] and topics == [{'language_code': lang, 'topic_id': 'food'}]
            and sorted(x['id'] for x in vocab) == WORDS and all(x['topic_id'] == 'food' for x in vocab)
            and sorted(x['vocabulary_id'] for x in translations) == WORDS
            and all(x['language_code'] == lang for x in translations),
            'Old-client direct table scope mismatch')
    return rev


def deny_chart(local, token):
    rpc(local, token, SNAP, deny='42501')
    rpc(local, token, CATALOG, deny='42501')
    for table, query in [('kg_chart_languages', 'select=code'),
                         ('kg_chart_topic_translations', 'select=topic_id,language_code'),
                         ('kg_chart_vocabulary_translations', 'select=vocabulary_id,language_code'),
                         ('kg_chart_quiz_sessions', 'select=id')]:
        require(read(local, token, table, query) == [], f'{table}: closed/outsider scope not empty')


def no_raw_bypass(local, session, person, rev, lang):
    access = session['access']
    before = digest_rows(local, STATE_TABLES)
    for table in HISTORY_TABLES[:8] + ['kg_chart_sentences', 'kg_chart_colour_phrases']:
        require(read(local, access, table) == [], f'Held history/content exposed through {table}')
    require(read(local, access, 'kg_chart_settings', 'select=key&key=eq.private_lessons') == [],
            'Private lesson membership leaked')
    require(read(local, access, 'kg_chart_access_features', 'select=feature_key') == [],
            'Permission roster exposed')
    rpc(local, access, STATE, person, deny='42501')
    rpc(local, access, REPLACE, dict(person, p_expected_revision=rev, **selection(lang)), deny='42501')
    rpc(local, access, LIFECYCLE, dict(person, p_expected_revision=rev, p_to_state='disabled'), deny='42501')
    rpc(local, access, 'kg_chart_my_private_lesson_visibility', {'p_language': lang}, deny='42501')
    rpc(local, access, 'kg_chart_ol1b_progress_state',
        {'p_expected_revision': rev, 'p_kind': 'rating', 'p_language': lang, 'p_vocabulary': WORD}, deny='42501')
    rpc(local, access, 'kg_chart_ol1b_save_progress',
        {'p_expected_revision': rev, 'p_event_id': str(uuid.uuid4()), 'p_expected_version': 0,
         'p_kind': 'rating', 'p_language': lang, 'p_vocabulary': WORD, 'p_value': {'rating': 5}}, deny='42501')
    now = '2026-12-02T00:00:00Z'
    quiz = {'id': str(uuid.uuid4()), 'language_code': lang, 'topic_id': 'food',
            'quiz_type': 'english_to_native', 'total_questions': 1, 'correct_answers': 1,
            'created_at': now, 'completed_at': now}
    rpc(local, access, 'kg_chart_ol1b_save_quiz', {'p_expected_revision': rev,
        'p_payload': {'session': quiz, 'answers': [{'id': str(uuid.uuid4()), 'is_correct': True,
            'vocabulary_id': WORD, 'created_at': now, 'answered_at': now}]}}, deny='42501')
    checked_status(local.request('POST', '/rest/v1/kg_chart_access_features', key=local.anon,
        bearer=access, body={'email': person['p_email'], 'feature_key': 'progress'}),
        'raw permission insert', code='42501')
    raw_session = dict(quiz, user_id=session['uid'])
    checked_status(local.request('POST', '/rest/v1/kg_chart_quiz_sessions', key=local.anon,
        bearer=access, body=raw_session), 'raw legacy quiz insert', code='42501')
    code, data = local.request('PATCH', '/rest/v1/kg_chart_vocabulary_translations?vocabulary_id=eq.' + WORD
        + '&language_code=eq.' + lang, key=local.anon, bearer=access, body={'native_text': 'fictional bypass canary'})
    # RLS UPDATE can legitimately affect zero rows with HTTP 204. The
    # independent row digest, not a claimed HTTP failure, is the proof.
    require(code in (200, 204) or (code == 403 and isinstance(data, dict) and data.get('code') == '42501'),
            'Unexpected direct source PATCH outcome')
    private = urllib.request.Request(API + '/rest/v1/learners?select=uid',
        headers={'apikey': local.anon, 'Authorization': 'Bearer ' + access,
                 'Accept-Profile': 'kg_chart_ol1b_private'}, method='GET')
    try:
        response = local.http.open(private, timeout=20)
    except urllib.error.HTTPError as exc:
        response = exc
    with response as response:
        body = json.loads(response.read(65536))
        require(response.status == 406 and body.get('code') == 'PGRST106',
                'Private schema unexpectedly exposed by the API')
    require(digest_rows(local, STATE_TABLES) == before, 'Denied requests changed retained state')
    print('OL3A3_Z2_RAW_PASS: held data, raw writes, progress/quiz RPCs, private schema and admin boundary')


def activate_fixture_only(local):
    # The only activation DDL in this phase is in the already isolated,
    # uniquely named, disposable Z1 container. Never a migration/remote command.
    local.verify_container()
    require(local.project.startswith('kg-ol3z1-') and local.network_created,
            'Not the disposable Z1 stack')
    local.pg("""DO $$ BEGIN
      IF current_database()<>'postgres' OR (SELECT count(*) FROM auth.users)<>9
       OR EXISTS(SELECT 1 FROM auth.users WHERE email IS NULL OR email NOT LIKE '%@example.invalid')
       OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners)
       OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.operation_context)
       OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.kg_chart_access_profiles'::regclass
          AND conname='kg_ol1a_legacy_only' AND convalidated
          AND pg_get_constraintdef(oid)='CHECK ((mode = ''legacy''::text))')
      THEN RAISE EXCEPTION 'Not fresh fictional inactive Z1 fixture'; END IF;
      END $$;
      ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;""")
    print('OL3A3_Z2_FIXTURE_ONLY: synthetic activation in verified disposable container')


def acceptance(local, ids):
    # Auth and legacy compatibility before any fictional activation.
    admin_s = login(local, ids, 'admin')
    ja = login(local, ids, 'japanese')
    my = login(local, ids, 'burmese')
    fresh = login(local, ids, 'outsider')
    registry = login(local, ids, 'registry')
    reviewer = login(local, ids, 'reviewer')
    a = admin_s['access']
    j, b, f = ja['access'], my['access'], fresh['access']
    for who in ('unconfirmed', 'unconfirmed-admin'):
        code, data = local.request('POST', '/auth/v1/token?grant_type=password', key=local.anon,
            body={'email': who + '@example.invalid', 'password': local.password})
        require(code in (400, 401, 403) and isinstance(data, dict)
                and 'access_token' not in data
                and data.get('error_code') == 'email_not_confirmed', 'Unconfirmed native Auth sign-in was not denied')
    code, data = local.request('POST', '/rest/v1/rpc/' + SNAP, key=local.anon,
        bearer=forged_token(j, admin_s['uid']), body={})
    require(code in (401, 403), 'Forged JWT accepted by gateway')
    code, data = local.request('POST', '/rest/v1/rpc/' + SNAP, key=local.anon, body={})
    require(code in (401, 403), 'Anonymous snapshot unexpectedly admitted')
    require(rpc(local, j, SNAP) == INACTIVE_LEGACY and rpc(local, b, SNAP) == INACTIVE_LEGACY,
            'Existing legacy snapshot changed')
    require(rpc(local, j, 'kg_chart_my_private_lesson_visibility', {'p_language': 'my'})
            == {'contract': 1, 'topics': ['friends'], 'groups': ['friends-group']}
            and rpc(local, b, 'kg_chart_my_private_lesson_visibility', {'p_language': 'my'})
            == {'contract': 1, 'topics': [], 'groups': []}, 'Legacy private lesson compatibility changed')
    require(len(read(local, j, 'kg_chart_quiz_sessions', 'select=id')) == 1
            and len(read(local, b, 'kg_chart_quiz_sessions', 'select=id')) == 1, 'Legacy own history changed')
    deny_chart(local, f)
    fp, jp = target(ids, 'outsider'), target(ids, 'japanese')
    for token in (j, b, f, registry['access'], reviewer['access']):
        rpc(local, token, REVIEW, fp, deny='42501')
    fresh_review = rpc(local, a, REVIEW, fp)
    require(fresh_review.get('uid') == fresh['uid'] and fresh_review.get('actor_id') == admin_s['uid']
            and fresh_review.get('expected_revision') == 0 and fresh_review.get('feature') == 'chart',
            'Fresh enrollment review mismatch')
    fresh_args = dict(fp, p_review_digest=fresh_review['review_digest'],
                      p_review_reference='Fictional Z2 local identity review', p_expected_revision=0,
                      **selection('my', features=False))
    before = digest_rows(local, STATE_TABLES)
    rpc(local, a, ENROLL, fresh_args, deny='23514')
    require(digest_rows(local, STATE_TABLES) == before, 'Inactive enrollment left partial changes')
    print('OL3A3_Z2_AUTH_PASS: native JWTs, confirmed identity, invalid signature, anonymous, outsider and legacy; inactive fence')

    # Exercise the original legacy-draft RPC on a third, still-legacy
    # fictional account. Its stale review must return exact HTTP 409.
    draft = dict(p_email='race@example.invalid', p_expected_revision=0, **selection('ja'))
    stored = rpc(local, a, 'kg_chart_u2_save_access_draft', draft)
    require(stored.get('revision') == 1 and stored.get('mode') == 'legacy', 'Legacy draft baseline failed')
    before = digest_rows(local, STATE_TABLES)
    rpc(local, a, 'kg_chart_u2_save_access_draft', draft, deny='PT409')
    require(digest_rows(local, STATE_TABLES) == before, 'Stale legacy draft changed rows')
    print('OL3A3_Z2A_DRAFT_CONFLICT_PASS: exact HTTP 409 and unchanged rows')
    history = digest_rows(local, ['public.' + t for t in HISTORY_TABLES])
    activate_fixture_only(local)
    # Fresh outsider: only the explicit new learner API. No ordinary allowlist
    # insert; failed/stale/private selection must not change any rows.
    before = digest_rows(local, STATE_TABLES)
    fresh_review = rpc(local, a, REVIEW, fp)
    fresh_args['p_review_digest'] = fresh_review['review_digest']
    rpc(local, a, ENROLL, dict(fresh_args, p_review_digest='0' * 64), deny='PT409')
    rpc(local, a, ENROLL, dict(fresh_args, p_expected_revision=1), deny='PT409')
    rpc(local, a, ENROLL, dict(fresh_args, p_topics=selection('my', 'friends')['p_topics']), deny='42501')
    require(digest_rows(local, STATE_TABLES) == before, 'Rejected first enrollment changed state')
    receipt = rpc(local, a, ENROLL, fresh_args)
    require(receipt.get('uid') == fresh['uid'] and receipt.get('actor_id') == admin_s['uid']
            and receipt.get('revision') == 1 and receipt.get('state') == 'active'
            and receipt.get('mode') == 'restricted', 'Atomic new learner receipt mismatch')
    rpc(local, a, ENROLL, fresh_args, deny='42501')
    require(state(local, a, fp)['languages'] == ['my'], 'New learner readback mismatch')

    # Existing Japanese account: distinct reviewed adoption, retained history.
    review = rpc(local, a, ADOPT_REVIEW, jp)
    args = dict(jp, p_review_digest=review['digest'], p_review_reference='Fictional historical review',
                p_expected_revision=review['revision'], **selection('ja'))
    before = digest_rows(local, STATE_TABLES)
    rpc(local, a, ADOPT, dict(args, p_features=['chart', 'progress']), deny='22023')
    rpc(local, a, ADOPT, dict(args, p_expected_revision=review['revision']+1), deny='PT409')
    require(digest_rows(local, STATE_TABLES) == before, 'Rejected adoption changed state')
    receipt = rpc(local, a, ADOPT, args)
    require(receipt.get('uid') == ja['uid'] and receipt.get('state') == 'active', 'Adoption receipt mismatch')
    require(state(local, a, jp)['languages'] == ['ja'], 'Adopted learner readback mismatch')
    jr = assert_scope(local, j, ja['uid'], 'ja')
    fr = assert_scope(local, f, fresh['uid'], 'my')
    # Alternating actual bearer sessions tests server-side account separation,
    # not the application's browser persistence or OAuth redirect behavior.
    require(assert_scope(local, j, ja['uid'], 'ja') == jr, 'Alternating learner token changed scope')
    ja = refresh_session(local, ja)
    require(assert_scope(local, ja['access'], ja['uid'], 'ja') == jr, 'Refresh widened Chart scope')
    require(rpc(local, b, SNAP) == INACTIVE_LEGACY, 'Legacy Burmese account lost access')
    print('OL3A3_Z2_ENROLL_PASS: atomic fresh enrollment, reviewed adoption, isolated Japanese/Burmese grants and real refresh')
    no_raw_bypass(local, ja, jp, jr, 'ja')
    # Shared managed-save and media revision guards must fail promptly too,
    # even before optional feature checks. No optional grants enabled.
    before = digest_rows(local, STATE_TABLES)
    rpc(local, ja['access'], 'kg_chart_ol1b_progress_state',
        {'p_expected_revision': jr-1, 'p_kind': 'rating', 'p_language': 'ja', 'p_vocabulary': WORD}, deny='PT409')
    rpc(local, ja['access'], 'kg_chart_ol2_my_chart_media',
        {'p_expected_revision': jr-1, 'p_language': 'ja', 'p_topic': 'food',
         'p_word': WORD, 'p_kind': 'image', 'p_voice': None}, deny='PT409')
    require(digest_rows(local, STATE_TABLES) == before, 'Stale reader changed rows')
    print('OL3A3_Z2A_READER_CONFLICT_PASS: exact HTTP 409 on shared revision and media guards')

    # Explicit CAS replacement with held features refused and stale revisions
    # rejected. The same still-valid JWT must observe new permission scope.
    before = digest_rows(local, STATE_TABLES)
    repl = dict(fp, p_expected_revision=fr, **selection('ja'))
    for bad in (['chart', 'quiz.words'], ['progress'], ['offline.pack'], [], ['chart', 'chart']):
        rpc(local, a, REPLACE, dict(repl, p_features=bad), deny='22023')
    rpc(local, a, REPLACE, dict(repl, p_expected_revision=fr-1), deny='PT409')
    require(digest_rows(local, STATE_TABLES) == before, 'Rejected grant replacement changed state')
    receipt = rpc(local, a, REPLACE, repl)
    rr = state(local, a, fp)
    require(rr['revision'] == receipt['revision'] == fr+1 and rr['languages'] == ['ja'], 'Replacement readback mismatch')
    rpc(local, f, TOPIC, {'p_expected_revision': fr, 'p_language': 'my', 'p_topic': 'food'}, deny='PT409')
    fr = assert_scope(local, f, fresh['uid'], 'ja')
    print('OL3A3_Z2_REPLACE_PASS: exact CAS, held grants, stale reads, unchanged bearer observes new scope')

    # Both disabled and revoked KG states must be enforced against already
    # issued Auth JWTs. Auth account/session itself is deliberately retained.
    for destination in ('disabled', 'revoked'):
        close_args = dict(fp, p_expected_revision=fr, p_to_state=destination)
        receipt = rpc(local, a, LIFECYCLE, close_args)
        closed = state(local, a, fp)
        require(closed['state'] == destination and closed['revision'] == receipt['revision']
                and closed['restore_available'] is True
                and closed['last_transition']['to_state'] == destination,
                'Closed-state admin readback mismatch')
        verify_user(local, f, fresh['email'], fresh['uid'])
        deny_chart(local, f)
        fresh = refresh_session(local, fresh)
        deny_chart(local, fresh['access'])
        f = fresh['access']
        restore = dict(fp, p_expected_revision=closed['revision'], p_to_state='active', **selection('my'))
        before = digest_rows(local, STATE_TABLES)
        rpc(local, a, LIFECYCLE, dict(restore, p_features=['chart', 'quiz.say']), deny='22023')
        rpc(local, a, LIFECYCLE, dict(restore, p_expected_revision=closed['revision']-1), deny='PT409')
        require(digest_rows(local, STATE_TABLES) == before, 'Rejected restore changed retained state')
        receipt = rpc(local, a, LIFECYCLE, restore)
        active = state(local, a, fp)
        require(active['state'] == 'active' and active['revision'] == receipt['revision']
                and active['last_transition']['from_state'] == destination
                and active['languages'] == ['my'], 'Restore readback mismatch')
        fr = assert_scope(local, f, fresh['uid'], 'my')
    require(digest_rows(local, ['public.' + t for t in HISTORY_TABLES]) == history,
            'Retained legacy learning history changed')
    require(local.pg("SELECT count(*)=0 FROM kg_chart_ol1b_private.operation_context;") == 't',
            'Operation context leaked')
    require(local.pg("""SELECT count(*)=2 AND bool_and(state='active' AND ready)
         FROM kg_chart_ol1b_private.learners;""") == 't', 'Managed binding count/state mismatch')
    require(local.pg("""SELECT NOT EXISTS(SELECT 1 FROM public.kg_chart_access_features f
       JOIN kg_chart_ol1b_private.learners l USING(email) WHERE f.feature_key<>'chart');""") == 't',
       'Non-Chart managed grant persisted')
    require(local.pg("""SELECT count(*)=6 FROM kg_chart_ol1b_private.lifecycle_audit;""") == 't',
            'Lifecycle audit history count mismatch')
    require(rpc(local, b, SNAP) == INACTIVE_LEGACY
            and len(read(local, b, 'kg_chart_quiz_sessions', 'select=id')) == 1,
            'Unrelated legacy account/history changed')
    print('OL3A3_Z2_LIFECYCLE_PASS: disabled/revoked with old and refreshed JWTs, restore and retained history')

    # Supabase Auth logout revokes refresh tokens, not necessarily existing
    # stateless access JWTs. Never conflate this with immediate KG revocation.
    checked_status(local.request('POST', '/auth/v1/logout?scope=global', key=local.anon,
        bearer=f), 'Auth logout', status=204)
    code, data = local.request('POST', '/auth/v1/token?grant_type=refresh_token', key=local.anon,
        body={'refresh_token': fresh['refresh']})
    require(code in (400, 401, 403) and isinstance(data, dict) and 'access_token' not in data,
            'Logged-out refresh token still issues access')
    code, data = local.request('POST', '/rest/v1/rpc/' + SNAP, key=local.anon, bearer=f, body={})
    if code == 200:
        require(data.get('features') == ['chart'] and data.get('languages') == ['my'],
                'Post-logout JWT exceeded retained scope')
        print('OL3A3_Z2_LOGOUT: refresh revoked; existing access JWT remains usable until expiry (documented limitation)')
    else:
        require(code in (401, 403), 'Unexpected post-logout access result')
        print('OL3A3_Z2_LOGOUT: refresh revoked; existing access JWT denied in this stack')
    print('OL3A3_Z2_ACCEPTANCE_PASS: native local Auth/JWT/PostgREST only; hosted/OAuth/Edge/device acceptance pending')


def check_scope():
    added = {'tools/ol3a3-local/z2_acceptance.py',
             '.github/workflows/kg-ol3a3-z2-local.yml',
             'docs/OL-3A3-Z2-LOCAL-AUTH-API.md',
             'sql/kg-chart-ol3a3-z2a-gateway-conflicts.sql',
             'tools/build-ol3z2a-review.py'}
    modified = {'js/kg-ol2-initial-publication.js', 'js/kg-ol2-managed-replacement.js',
                'js/kg-ol2-lifecycle.js', 'js/kg-olr1b-enrollment.js',
                'tools/tests/ol2-initial-publication.test.mjs', 'tools/tests/ol2-managed-replacement.test.mjs',
                'tools/tests/ol2-lifecycle.test.mjs', 'tools/tests/olr1b-enrollment-browser.mjs'}
    git = lambda *args: subprocess.check_output(['git', *args], cwd=ROOT, text=True)
    if git('merge-base', 'origin/main', 'HEAD').strip() == BASE:
        changes = git('diff', '--name-status', BASE, 'HEAD').splitlines()
        require(set(changes) == {'A\t'+p for p in added} | {'M\t'+p for p in modified},
                'Z2/Z2A changed unreviewed files')
        for path in sorted(p for p in modified if p.startswith('js/')):
            original = git('show', BASE + ':' + path)
            require(original.count("'40001','42501'") == 1 and
                    (ROOT / path).read_text() == original.replace("'40001','42501'", "'40001','PT409','42501'"),
                    'Unexpected client edit: ' + path)
        subprocess.run(['git', 'diff', '--check', BASE, 'HEAD'], cwd=ROOT, check=True)
    for path in ('tools/ol3a3-local/foundation.py', 'tools/ol3a3-local/test_foundation.py',
                 'tools/build-ol3a2c-review.py', 'index.html', 'kg-chart-admin.html', 'offline/runtime.js',
                 'supabase/functions/kg-pronounce/router.ts'):
        require((ROOT / path).read_bytes() == subprocess.check_output(
            ['git', 'show', BASE + ':' + path], cwd=ROOT), f'Reviewed source changed: {path}')
    source_check()
    manifest = json.loads(subprocess.check_output(
        ['python3', str(ROOT / 'tools/build-ol3z2a-review.py'), '--manifest'], cwd=ROOT))
    require(manifest['function_count'] == 16 and manifest['explicit_raise_sites'] == 23
            and manifest['application_conflict_sqlstate'] == 'PT409', 'Conflict overlay manifest mismatch')
    print('OL3A3_Z2A_MANIFEST', json.dumps(manifest, sort_keys=True))
    require(not (ROOT / 'supabase/config.toml').exists(), 'Unexpected production CLI config')
    print('OL3A3_Z2_SCOPE_PASS')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check-source', action='store_true')
    args = parser.parse_args()
    check_scope()
    if args.check_source:
        return
    with tempfile.TemporaryDirectory(prefix='kg-ol3a3-z2-') as tmp:
        local = Local(Path(tmp))
        try:
            local.start()
            ids = local.provision()
            # Z1 remains byte-identical and independently verifies OL3A2C.
            # Then apply the separately reviewed additive overlay locally.
            local.pg((ROOT / 'sql/kg-chart-ol3a3-z2a-gateway-conflicts.sql').read_text())
            local.pg("NOTIFY pgrst, 'reload schema';")
            print('OL3A3_Z2A_OVERLAY_PASS: exact 16-function/23-site replacement, ACLs and identity retained')
            local.smoke(ids)
            acceptance(local, ids)
        finally:
            local.cleanup()


if __name__ == '__main__':
    main()
