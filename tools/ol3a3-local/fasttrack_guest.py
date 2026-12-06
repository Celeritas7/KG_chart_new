#!/usr/bin/env python3
"""Fast-track guest-role feasibility test. Fictional loopback Supabase only.

Reuses the already reviewed inactive KG bundle and enrollment/Chart RPCs.
Does not accept a hosted URL, production account, or credential.
A fictional pass never authorizes the shared Auth hook or hosted activation.
"""
import argparse
import json
from pathlib import Path
import re
import tempfile
import time
import tomllib

from foundation import Local, ROOT, INACTIVE_LEGACY, require, source_check
from fasttrack_routine_plan import rehearse as rehearse_exact_routine_plan
from fasttrack_install_plan import rehearse as rehearse_combined_install_plan
from z2_acceptance import (
    SNAP, CATALOG, TOPIC, REVIEW, ENROLL, LIFECYCLE, HISTORY_TABLES,
    activate_fixture_only, digest_rows, jwt_claims, rpc, selection, target,
)

ROLE = 'kg_chart_fasttrack_guest'
HOOK_URI = 'pg-functions://postgres/public/kg_chart_fasttrack_token_hook'
FIXTURE = ROOT / 'tools/tests/kg-friend-fasttrack-fixture.sql'
ACL_FIXTURE = ROOT / 'tools/tests/kg-friend-fasttrack-acl.sql'


class GuestLocal(Local):
    def cli(self, *args, **kwargs):
        # The original Local.start() retains every loopback/container guard.
        # Configure only its randomly named, unlinked temporary project.
        if args and args[0] == 'start':
            require(self.network_created and self.project.startswith('kg-ol3z1-'),
                    'Not an isolated fixture')
            conf = self.work / 'supabase/config.toml'
            before = conf.read_text()
            parsed = tomllib.loads(before)
            require(parsed['project_id'] == self.project, 'Unexpected config')
            old = parsed.get('auth', {}).get('hook', {}).get('custom_access_token', {})
            require(not old.get('enabled', False), 'Unexpected existing hook')
            section = '[auth.hook.custom_access_token]\nenabled = true\nuri = "' + HOOK_URI + '"\n'
            pattern = r'(?ms)^\[auth\.hook\.custom_access_token\][^\n]*\n.*?(?=^\[|\Z)'
            if re.search(pattern, before):
                updated, n = re.subn(pattern, lambda _: section + '\n', before)
                require(n == 1, 'Ambiguous hook config')
            else:
                updated = before.rstrip() + '\n\n' + section
            check = tomllib.loads(updated)
            parsed.setdefault('auth', {}).setdefault('hook', {})['custom_access_token'] = {
                'enabled': True, 'uri': HOOK_URI}
            require(check == parsed, 'Unrelated config changed')
            conf.write_text(updated)
        return super().cli(*args, **kwargs)


def require_denial(local, token, path, body=None, method='POST'):
    code, result = local.request(method, path, key=local.anon, bearer=token, body=body)
    require(code in (401, 403, 404), 'Unexpected access or gateway response: ' + path.split('?')[0]
            + ' HTTP ' + str(code))
    # A missing endpoint is not proof of authorization denial. Only a real
    # PostgreSQL privilege refusal or explicit Auth/gateway denial counts here.
    if code == 404:
        raise RuntimeError('Unresolved endpoint, not a verified privilege denial')


def access_token(local, ids, who, refresh=None):
    email = who + '@example.invalid'
    if refresh is None:
        path = '/auth/v1/token?grant_type=password'
        body = {'email': email, 'password': local.password}
    else:
        path = '/auth/v1/token?grant_type=refresh_token'
        body = {'refresh_token': refresh}
    status, result = local.request('POST', path, key=local.anon, body=body)
    require(status == 200 and isinstance(result, dict), 'Native token issue failed')
    token = result.get('access_token')
    claims = jwt_claims(token)
    expected_role = ROLE if who == 'outsider' else 'authenticated'
    require(claims.get('sub') == ids[email] and claims.get('role') == expected_role,
            'Wrong Auth-issued subject or database role')
    require(isinstance(result.get('refresh_token'), str), 'Missing refresh token')
    code, u = local.request('GET', '/auth/v1/user', key=local.anon, bearer=token)
    require(code == 200 and u.get('id') == ids[email] and u.get('email') == email,
            'Native getUser compatibility failed')
    return token, result['refresh_token']


def allowed_chart(local, token, uid, language):
    require(rpc(local, token, 'kg_chart_is_allowed') is True, 'KG admission failed')
    snap = rpc(local, token, SNAP)
    require(snap.get('mode') == 'restricted' and snap.get('server_enforced') is True
            and snap.get('features') == ['chart'] and snap.get('languages') == [language]
            and snap.get('topics') == selection(language)['p_topics'], 'Wrong assigned scope')
    rev = snap['revision']
    catalog = rpc(local, token, CATALOG)
    require(catalog.get('owner_id') == uid and catalog.get('permission_revision') == rev
            and [x['code'] for x in catalog['languages']] == [language]
            and [(x['language_code'], x['topic_id']) for x in catalog['topics']] == [(language, 'food')],
            'Catalog widened')
    args = {'p_expected_revision': rev, 'p_language': language, 'p_topic': 'food'}
    lesson = rpc(local, token, TOPIC, args)
    require(lesson.get('owner_id') == uid and lesson.get('permission_revision') == rev
            and len(lesson['words']) == 2
            and all(w['language_code'] == language and w['topic_id'] == 'food'
                    and set(w) == {'id', 'topic_id', 'language_code', 'english_text',
                                   'native_text', 'devanagari', 'pinyin'}
                    for w in lesson['words']), 'Nontext or out-of-scope lesson response')
    rpc(local, token, TOPIC, dict(args, p_language='ja' if language == 'my' else 'my'), deny='42501')
    rpc(local, token, TOPIC, dict(args, p_topic='friends'), deny='42501')
    return rev


def metadata_counts(local, public_only=False):
    # CASE protects kind-specific privilege functions from planner reordering:
    # a plain AND can evaluate has_sequence_privilege on a non-sequence.
    # Effective PUBLIC and inherited privileges matter even without an
    # explicit grant to the guest. Only counts, not object names or row data.
    query = """
      WITH reachable AS (
        SELECT oid FROM pg_namespace
        WHERE (NOT __PUBLIC_ONLY__ OR nspname='public')
          AND nspname NOT IN ('pg_catalog','information_schema')
          AND nspname NOT LIKE 'pg_toast%' AND nspname NOT LIKE 'pg_temp_%'
          AND has_schema_privilege('kg_chart_fasttrack_guest',oid,'USAGE')
      ), allowed AS (
        SELECT unnest(ARRAY[
          'public.kg_chart_is_allowed()'::regprocedure::oid,
          'public.kg_chart_u3_my_access_snapshot()'::regprocedure::oid,
          'public.kg_chart_ol2_my_chart_catalog()'::regprocedure::oid,
          'public.kg_chart_ol2_my_chart_topic(bigint,text,text)'::regprocedure::oid]) AS oid
      )
      SELECT jsonb_build_object(
        'direct_relations',(SELECT count(*) FROM pg_class c JOIN reachable n ON n.oid=c.relnamespace
          WHERE CASE WHEN c.relkind IN ('r','p','v','m','f') THEN
          (has_table_privilege('kg_chart_fasttrack_guest',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
           OR has_any_column_privilege('kg_chart_fasttrack_guest',c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))
          ELSE false END),
        'direct_sequences',(SELECT count(*) FROM pg_class c JOIN reachable n ON n.oid=c.relnamespace
          WHERE CASE WHEN c.relkind='S' THEN
            has_sequence_privilege('kg_chart_fasttrack_guest',c.oid,'USAGE,SELECT,UPDATE')
            ELSE false END),
        'other_routines',(SELECT count(*) FROM pg_proc p JOIN reachable n ON n.oid=p.pronamespace
          WHERE p.oid NOT IN (SELECT oid FROM allowed)
            AND has_function_privilege('kg_chart_fasttrack_guest',p.oid,'EXECUTE')),
        'allowed_routines',(SELECT count(*) FROM allowed
          WHERE has_function_privilege('kg_chart_fasttrack_guest',oid,'EXECUTE')));
    """
    return json.loads(local.pg(query.replace("__PUBLIC_ONLY__", "true" if public_only else "false")))


def acceptance(local, ids):
    rehearse_combined_install_plan(local)
    local.pg(FIXTURE.read_text())
    rehearse_exact_routine_plan(local)
    local.pg("NOTIFY pgrst, 'reload schema';")
    owner, _ = access_token(local, ids, 'admin')
    incumbent, _ = access_token(local, ids, 'burmese')
    guest, refresh = access_token(local, ids, 'outsider')
    # Wait for the local schema cache, not for a privilege error.
    for _ in range(25):
        code, result = local.request('GET', '/rest/v1/fasttrack_fixture_auth_only?select=id',
                                     key=local.anon, bearer=incumbent)
        if code == 200:
            break
        require(code == 404 and isinstance(result, dict) and result.get('code') == 'PGRST205',
                'Unexpected incumbent baseline')
        time.sleep(1)
    require(code == 200 and result == [{'id': 1}], 'Existing authenticated client changed')
    require(rpc(local, incumbent, SNAP) == INACTIVE_LEGACY, 'Existing KG access changed')
    require(rpc(local, guest, 'kg_chart_is_allowed') is False, 'Unapproved guest admitted')
    rpc(local, guest, SNAP, deny='42501')
    rpc(local, guest, CATALOG, deny='42501')
    require_denial(local, guest, '/rest/v1/fasttrack_fixture_auth_only?select=id', method='GET')
    require_denial(local, guest, '/rest/v1/kg_chart_vocabulary?select=id', method='GET')
    require_denial(local, guest, '/rest/v1/rpc/' + REVIEW, target(ids, 'outsider'))
    print('FASTTRACK_NATIVE_GUEST_ROLE_AND_PREAPPROVAL_PASS')

    # A role is not sufficient if PUBLIC already has access. Demonstrate
    # this on fictional data, explicitly preserve incumbent/anonymous behavior.
    counts_before = metadata_counts(local)
    require(counts_before['other_routines'] >= 1 and counts_before['allowed_routines'] == 4,
            'PUBLIC inheritance not detected')
    require(rpc(local, guest, 'fasttrack_fixture_public_report') == 'fictional',
            'Expected fictional PUBLIC witness missing')
    # Keep this witness in the later exact ACL proof, so every incumbent
    # role's original effective access is measured before any revoke.
    code, rows = local.request('GET', '/rest/v1/fasttrack_fixture_anon_read?select=id', key=local.anon)
    require(code == 200 and rows == [{'id': 1}], 'Preexisting anonymous witness missing')
    require_denial(local, guest, '/rest/v1/fasttrack_fixture_anon_read?select=id', method='GET')
    print('FASTTRACK_PUBLIC_GRANT_AND_ANONYMOUS_RESIDUAL_DETECTED')

    # Correct exact inherited grants only in this disposable stack. Preserve
    # preexisting roles and verify the actual gateway rather than relying on
    # the ACL model or an empty UI. No companion rows are inspected.
    require(rpc(local, guest, 'fasttrack_fixture_public_extra') == 'fictional',
            'Inherited routine witness absent')
    for table in ('fasttrack_fixture_public_rows', 'fasttrack_fixture_public_columns'):
        status, rows = local.request('GET', '/rest/v1/' + table + '?select=id',
                                     key=local.anon, bearer=guest)
        require(status == 200 and rows == [{'id': 1}], 'Inherited relation/column witness absent')
    summary = json.loads(local.pg(ACL_FIXTURE.read_text()))
    require(summary['fixture_only'] is True and summary['corrected_scope_entries'] > 0
            and summary['corrected_scope_entries'] + summary['held_scope_entries'] == summary['scope_entries']
            and summary['preserved_role_privilege_checks'] > 0, 'Incomplete ACL preservation proof')
    expected = {'direct_relations': 0, 'direct_sequences': 0,
                'other_routines': 0, 'allowed_routines': 4}
    counts = metadata_counts(local)
    public_counts = metadata_counts(local, public_only=True)
    require(public_counts == expected,
            'Residual public-schema guest permissions: ' + json.dumps(public_counts, sort_keys=True))
    require(counts == expected or summary['held_schema_entries'] > 0,
            'Residual guest permissions without a recorded schema hold')
    # All remaining non-system, non-public schema usage must be explained
    # by explicit retained PUBLIC schema USAGE, not new guest permissions.
    require(local.pg("""
      SELECT NOT EXISTS(SELECT FROM pg_namespace n
        WHERE n.nspname NOT IN('pg_catalog','information_schema','public')
          AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
          AND has_schema_privilege('kg_chart_fasttrack_guest',n.oid,'USAGE')
          AND (n.nspname='fasttrack_fixture_other' OR NOT EXISTS(
              SELECT FROM aclexplode(n.nspacl) a WHERE a.grantee=0 AND a.privilege_type='USAGE')));
      """) == 't', 'Unexplained non-public schema usage')
    for routine in ('fasttrack_fixture_public_report', 'fasttrack_fixture_public_extra'):
        require_denial(local, guest, '/rest/v1/rpc/' + routine, {})
        require(rpc(local, incumbent, routine) == 'fictional', 'Incumbent PUBLIC routine changed')
        require(rpc(local, None, routine) == 'fictional', 'Anonymous PUBLIC routine changed')
    for table in ('fasttrack_fixture_public_rows', 'fasttrack_fixture_public_columns'):
        require_denial(local, guest, '/rest/v1/' + table + '?select=id', method='GET')
        for token in (incumbent, None):
            status, rows = local.request('GET', '/rest/v1/' + table + '?select=id',
                                         key=local.anon, bearer=token)
            require(status == 200 and rows == [{'id': 1}], 'Existing reference route changed')
    require(rpc(local, incumbent, SNAP) == INACTIVE_LEGACY, 'Incumbent snapshot changed')
    print('FASTTRACK_EXACT_PUBLIC_ACL_CLOSURE_AND_INCUMBENT_PRESERVATION_PASS ' +
          json.dumps(summary, sort_keys=True))
    if counts != expected or summary['held_scope_entries']:
        print('FASTTRACK_NONPUBLIC_OR_AUTHORITY_HOLD ' + json.dumps(counts, sort_keys=True))

    history = digest_rows(local, ['public.' + t for t in HISTORY_TABLES])
    activate_fixture_only(local)
    person = target(ids, 'outsider')
    review = rpc(local, owner, REVIEW, person)
    rpc(local, owner, ENROLL, dict(person, p_review_digest=review['review_digest'],
        p_expected_revision=0, p_review_reference='Fictional fast-track fixture',
        **selection('my', features=False)))
    rev = allowed_chart(local, guest, ids[person['p_email']], 'my')
    guest, refresh = access_token(local, ids, 'outsider', refresh=refresh)
    require(allowed_chart(local, guest, ids[person['p_email']], 'my') == rev,
            'Refresh altered assigned scope')
    for closing in ('disabled', 'revoked'):
        closed = rpc(local, owner, LIFECYCLE,
            dict(person, p_expected_revision=rev, p_to_state=closing))
        rpc(local, guest, SNAP, deny='42501')
        rpc(local, guest, CATALOG, deny='42501')
        guest, refresh = access_token(local, ids, 'outsider', refresh=refresh)
        rpc(local, guest, SNAP, deny='42501')
        require_denial(local, guest, '/rest/v1/fasttrack_fixture_auth_only?select=id', method='GET')
        restored = rpc(local, owner, LIFECYCLE,
            dict(person, p_expected_revision=closed['revision'], p_to_state='active', **selection('my')))
        rev = allowed_chart(local, guest, ids[person['p_email']], 'my')
        require(rev == restored['revision'], 'Restore revision differs')
    require(rpc(local, incumbent, SNAP) == INACTIVE_LEGACY
            and digest_rows(local, ['public.' + t for t in HISTORY_TABLES]) == history,
            'Existing KG learning history changed')
    print('FASTTRACK_EXISTING_CHART_ENROLLMENT_AND_LIFECYCLE_PASS')
    final_counts = metadata_counts(local)
    require(metadata_counts(local, public_only=True) == expected,
            'Public privilege boundary changed during lifecycle')
    require(final_counts == counts, 'Effective privilege boundary changed during lifecycle')
    print(json.dumps({'status': 'FIXTURE_ONLY_HOSTED_HOLD',
        'effective_privilege_counts': final_counts,
        'public_schema_privilege_counts': public_counts,
        'held_scope_entries': summary['held_scope_entries'],
        'preexisting_anonymous_access_witness': True,
        'fixture_public_schema_guest_acl_closed': True,
        'fixture_effective_guest_acl_closed': final_counts == expected and summary['held_scope_entries'] == 0,
        'production_changes': False, 'hosted_hook_supported': None,
        'installation_authorized': False, 'friend_activation_authorized': False},
        sort_keys=True))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--check-source', action='store_true')
    args = p.parse_args()
    source_check()
    require(FIXTURE.is_file() and ACL_FIXTURE.is_file(), 'Fixture missing')
    if args.check_source:
        return
    with tempfile.TemporaryDirectory(prefix='kg-friend-fasttrack-') as tmp:
        local = GuestLocal(Path(tmp))
        try:
            local.start()
            ids = local.provision()
            local.pg((ROOT / 'sql/kg-chart-ol3a3-z2a-gateway-conflicts.sql').read_text())
            acceptance(local, ids)
        finally:
            local.cleanup()


if __name__ == '__main__':
    main()
