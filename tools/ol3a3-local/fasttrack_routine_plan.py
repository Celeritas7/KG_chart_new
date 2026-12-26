#!/usr/bin/env python3
"""Prepare the exact routine ACL delta privately. No installation capability.

Hosted mode performs only a pinned TLS read-only metadata capture, using the
existing recovery certificate. The SQL review drafts end in ROLLBACK. A real
installation must separately bind the guest identity role/hook, future grants,
gateway exposure, recovery and release approval. Never upload private output.
"""
import argparse
import copy
import getpass
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
PROJECT = 'ulgrfumbwjovbjzjiems'
HOST = 'aws-1-ap-south-1.pooler.supabase.com'
PROJECTION = ROOT / 'tools/kg-friend-fasttrack-public-projection.sql'
PROJECTION_BLOB = '8e26ad8d2f6f731d27ed4db631fa9f78fe80e674'
GUEST = 'kg_chart_fasttrack_guest'
PREFIX = 'fasttrack_routine_plan_'
TARGET_COUNT = 22


def require(value, message):
    if not value:
        raise ValueError(message)


def digest(value):
    return hashlib.sha256(value).hexdigest()


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True,
                      separators=(',', ':')).encode('utf-8')


def ident(value):
    require(isinstance(value, str) and value and '\x00' not in value,
            'Invalid role identifier')
    return '"' + value.replace('"', '""') + '"'


def literal(value):
    return "'" + value.replace("'", "''") + "'"


def valid_oid(value, *, allow_public=False):
    # PostgreSQL oid is an opaque unsigned identifier. Its JSON serialization
    # is a string unless explicitly cast. Require the capture's numeric format
    # rather than loosely converting untrusted values or losing precision.
    return type(value) is int and (0 if allow_public else 1) <= value <= 4294967295


def capture_query(*, fixture=False, ids=None):
    # The fixture restricts its synthetic target names; hosted mode selects
    # the complete projected PUBLIC-EXECUTE routine scope, not a name guess.
    fence = ("AND left(p.proname,length(" + literal(PREFIX) + "))=" + literal(PREFIX)
             if fixture else "")
    if ids is None:
        selected = 'SELECT oid FROM scope'
    else:
        require(isinstance(ids, list) and ids and all(valid_oid(i) for i in ids)
                and len(set(ids)) == len(ids), 'Invalid exact OID scope')
        selected = 'SELECT unnest(ARRAY[' + ','.join(map(str, ids)) + ']::oid[])'
    return """
WITH permitted AS (
 SELECT unnest(ARRAY[
 'public.kg_chart_is_allowed()'::regprocedure::oid,
 'public.kg_chart_u3_my_access_snapshot()'::regprocedure::oid,
 'public.kg_chart_ol2_my_chart_catalog()'::regprocedure::oid,
 'public.kg_chart_ol2_my_chart_topic(bigint,text,text)'::regprocedure::oid]) oid
), scope AS (
 SELECT DISTINCT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 WHERE n.nspname='public' AND a.grantee=0 AND a.privilege_type='EXECUTE'
 AND NOT EXISTS(SELECT FROM permitted t WHERE t.oid=p.oid)
 __FENCE__
), chosen(oid) AS (__SELECTED__),
roles AS (
 SELECT r.oid,r.rolname,r.rolsuper FROM pg_roles r WHERE r.rolname<>'kg_chart_fasttrack_guest'
), objs AS (
 SELECT p.oid,p.prokind,p.proowner,p.proacl,p.prosecdef,
 p.oid::regprocedure::text AS signature,
 CASE WHEN p.prokind='f' THEN
   encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex')
 ELSE NULL END AS definition_sha
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 JOIN chosen c ON c.oid=p.oid WHERE n.nspname='public' __FENCE__
), acl AS (
 SELECT o.oid,a.grantor,a.grantee,a.privilege_type,a.is_grantable
 FROM objs o CROSS JOIN LATERAL aclexplode(o.proacl) a
), rights AS (
 SELECT o.oid,r.oid AS role_oid,
 has_function_privilege(r.oid,o.oid,'EXECUTE') AS execute,
 has_function_privilege(r.oid,o.oid,'EXECUTE WITH GRANT OPTION') AS grantable,
 (r.rolsuper OR EXISTS(SELECT FROM acl a WHERE a.oid=o.oid
    AND a.privilege_type='EXECUTE'
    AND CASE WHEN a.grantee<>0 THEN pg_has_role(r.oid,a.grantee,'USAGE') ELSE false END))
 AS nonpublic_execute
 FROM objs o CROSS JOIN roles r
), snapshots AS (
 SELECT o.oid::bigint AS oid,o.signature,o.prokind AS kind,o.proowner::bigint AS owner_oid,
 pg_get_userbyid(o.proowner) AS owner,o.prosecdef AS definer,o.definition_sha,
 o.proacl IS NOT NULL AS explicit_acl,
 (SELECT coalesce(jsonb_agg(jsonb_build_array(a.grantor::bigint,a.grantee::bigint,a.privilege_type,a.is_grantable)
 ORDER BY a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]') FROM acl a WHERE a.oid=o.oid) AS acl,
 (SELECT coalesce(jsonb_agg(jsonb_build_array(v.role_oid::bigint,v.execute,v.grantable,v.nonpublic_execute)
 ORDER BY v.role_oid),'[]') FROM rights v WHERE v.oid=o.oid) AS rights
 FROM objs o
)
SELECT jsonb_build_object(
 'database',current_database(),'executor',current_user,
 'server_major',current_setting('server_version_num')::int/10000,
 'guest_exists',to_regrole('kg_chart_fasttrack_guest') IS NOT NULL,
 'scope',(SELECT coalesce(jsonb_agg(oid::bigint ORDER BY oid),'[]') FROM scope),
 'roles',(SELECT jsonb_agg(jsonb_build_array(oid::bigint,rolname) ORDER BY oid) FROM roles),
 'role_graph_sha',encode(sha256(convert_to(jsonb_build_array(
    (SELECT jsonb_agg(jsonb_build_array(oid,rolname,rolsuper,rolinherit,rolcreaterole,
          rolcreatedb,rolcanlogin,rolreplication,rolbypassrls) ORDER BY oid) FROM pg_roles),
    (SELECT coalesce(jsonb_agg(jsonb_build_array(roleid,member,grantor,admin_option,inherit_option,set_option)
          ORDER BY roleid,member,grantor),'[]') FROM pg_auth_members))::text,'UTF8')),'hex'),
 'default_acl_sha',encode(sha256(convert_to(
    (SELECT coalesce(jsonb_agg(jsonb_build_array(defaclrole,defaclnamespace,defaclobjtype,defaclacl::text)
       ORDER BY defaclrole,defaclnamespace,defaclobjtype),'[]') FROM pg_default_acl)::text,'UTF8')),'hex'),
 'routines',(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY oid),'[]') FROM snapshots s))
""".replace('__FENCE__', fence).replace('__SELECTED__', selected).strip()


def validate(packet, *, fixture=False, expect_guest=None):
    require(packet['database'] == 'postgres' and packet['executor'] == 'postgres'
            and packet['server_major'] == 17, 'Executor or server mismatch')
    require(packet['guest_exists'] is (fixture if expect_guest is None else expect_guest),
            'Unexpected existing guest role')
    roles = dict(packet['roles'])
    require(len(roles) == len(packet['roles']) and roles and GUEST not in roles.values()
            and len(set(roles.values())) == len(roles)
            and all(valid_oid(oid) for oid in roles), 'Role set or numeric OID format mismatch')
    rows = packet['routines']
    ids = [r['oid'] for r in rows]
    require(len(rows) == TARGET_COUNT and ids == packet['scope']
            and len(set(ids)) == TARGET_COUNT and all(valid_oid(i) for i in ids),
            'Exact 22-routine scope or numeric OID format mismatch')
    require(len({r['signature'] for r in rows}) == TARGET_COUNT, 'Duplicate routine signature')
    for r in rows:
        owner = r['owner_oid']
        require(valid_oid(owner) and r['owner'] == 'postgres' and roles.get(owner) == 'postgres'
                and r['kind'] == 'f' and r['explicit_acl'] is True
                and r['signature'].startswith('public.')
                and isinstance(r['definition_sha'], str) and len(r['definition_sha']) == 64,
                'Unsupported routine shape')
        if fixture:
            require(r['signature'].startswith('public.' + PREFIX), 'Not a synthetic routine')
        require(all(len(a) == 4 and valid_oid(a[0]) and valid_oid(a[1], allow_public=True)
                    and a[0] == owner and (a[1] == 0 or a[1] in roles)
                    and a[2] == 'EXECUTE' and type(a[3]) is bool for a in r['acl'])
                and len({tuple(a) for a in r['acl']}) == len(r['acl'])
                and sum(a[1] == 0 for a in r['acl']) == 1
                and [owner, 0, 'EXECUTE', False] in r['acl'],
                'Unexpected ACL grantor or PUBLIC privilege')
        require([v[0] for v in r['rights']] == list(roles)
                and all(len(v) == 4 and valid_oid(v[0]) and v[1] is True and type(v[2]) is bool
                        and type(v[3]) is bool for v in r['rights']),
                'Incumbent effective rights mismatch')
        direct = {a[1] for a in r['acl']}
        require(not any(not v[3] and v[0] in direct for v in r['rights']),
                'Non-PUBLIC right inconsistent with direct ACL')
    return roles, rows


def guard(expected, *, fixture=False, phase):
    # Explicit OID captures and discovered-scope captures share one named
    # chosen(oid) column. Keep large expected values out of the query
    # expression that can appear in a PostgreSQL error context.
    require(phase in ('before', 'after'), 'Invalid guard stage')
    ids = [r['oid'] for r in expected['routines']]
    query = capture_query(fixture=fixture, ids=ids)
    encoded = json_bytes(expected).hex()
    return ("DO $kg_fasttrack_guard$\n"
            "DECLARE\n expected_snapshot jsonb;\n actual_snapshot jsonb;\nBEGIN\n"
            " expected_snapshot := convert_from(decode('" + encoded + "','hex'),'UTF8')::jsonb;\n"
            " SELECT (" + query + ") INTO actual_snapshot;\n"
            " IF actual_snapshot IS DISTINCT FROM expected_snapshot THEN\n"
            " RAISE EXCEPTION 'Fast-track " + phase + " routine or role metadata drift (fields: %)', "
            "(SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(expected_snapshot) AS keys(k) "
            "WHERE expected_snapshot->k IS DISTINCT FROM actual_snapshot->k);\n"
            " END IF;\nEND $kg_fasttrack_guard$;\n")

def render(packet, *, fixture=False, expect_guest=None):
    roles, rows = validate(packet, fixture=fixture, expect_guest=expect_guest)
    after = copy.deepcopy(packet)
    after['scope'] = []
    forward, reverse = [], []
    additions = 0
    for before, resulting in zip(rows, after['routines']):
        # The signature is generated by PostgreSQL regprocedure in the
        # pg_catalog search path and rechecked exactly by the precondition.
        # No untrusted input or handwritten routine signature is accepted.
        sig, owner = before['signature'], before['owner_oid']
        add = [v[0] for v in before['rights'] if not v[3]]
        additions += len(add)
        forward.append('REVOKE EXECUTE ON FUNCTION ' + sig + ' FROM PUBLIC RESTRICT;')
        for oid in add:
            forward.append('GRANT EXECUTE ON FUNCTION ' + sig + ' TO ' + ident(roles[oid]) + ';')
        # Restore PUBLIC before removing only the exact newly added grants.
        reverse.append('GRANT EXECUTE ON FUNCTION ' + sig + ' TO PUBLIC;')
        for oid in add:
            reverse.append('REVOKE EXECUTE ON FUNCTION ' + sig + ' FROM ' + ident(roles[oid]) + ' RESTRICT;')
        resulting['acl'] = sorted([a for a in before['acl'] if a[1] != 0]
                                  + [[owner, oid, 'EXECUTE', False] for oid in add])
        resulting['rights'] = [[v[0], v[1], v[2], True] for v in before['rights']]
    prefix = ("-- PRIVATE EXACT ROUTINE ACL REVIEW ONLY. NOT AN INSTALLER.\n"
              "-- Keep outside GitHub; the production review draft always rolls back.\n"
              "BEGIN;\nSET LOCAL search_path=pg_catalog;\n"
              "SET LOCAL standard_conforming_strings=on;\n"
              "SET LOCAL lock_timeout='5s';\nSET LOCAL statement_timeout='90s';\n")
    def draft(a, b, body):
        return (prefix + guard(a, fixture=fixture, phase='before') + '\n'.join(body) + '\n'
                + guard(b, fixture=fixture, phase='after') + 'ROLLBACK;\n')
    return draft(packet, after, forward), draft(after, packet, reverse), after, additions


def source_check():
    raw = PROJECTION.read_bytes()
    require(hashlib.sha1(b'blob ' + str(len(raw)).encode() + b'\0' + raw).hexdigest()
            == PROJECTION_BLOB, 'Projection source drift')
    require(raw.count(b'BEGIN TRANSACTION READ ONLY;') == 1
            and raw.rstrip().endswith(b'ROLLBACK;'), 'Projection transaction drift')
    return raw.decode('utf-8')


def private_write(directory, name, data):
    path = directory / name
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, 'wb') as out:
        out.write(data)
    require(path.read_bytes() == data, 'Private file write mismatch')
    return digest(data)


def capture(backup):
    require(sys.stdin.isatty() and sys.stderr.isatty(), 'Interactive owner terminal required')
    require(shutil.which('psql') is not None, 'Existing psql client required')
    root = (Path.home() / 'private-recovery' / 'Technical').resolve()
    backup = backup.expanduser().resolve()
    require(backup.is_relative_to(root) and backup.is_dir(), 'Use existing private recovery folder')
    for name in ('Technical.dump', 'archive-list.txt', 'SHA256SUMS', 'supabase-ca.crt'):
        require((backup / name).is_file() and (backup / name).stat().st_size > 0,
                'Retained backup evidence unavailable')
    require(input('Technical session-pooler hostname: ').strip() == HOST, 'Unexpected target')
    require(input('Type TECHNICAL ROUTINES READ ONLY: ').strip() == 'TECHNICAL ROUTINES READ ONLY',
            'Read-only capture not confirmed')
    password = getpass.getpass('Technical database password (local only): ')
    require(bool(password), 'Password required')
    os.umask(0o077)
    directory = Path(tempfile.mkdtemp(prefix='kg-friend-routine-review-', dir=backup))
    projection = source_check()
    query = (projection.replace('BEGIN TRANSACTION READ ONLY;',
             "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSET LOCAL statement_timeout='90s';")
             .rsplit('ROLLBACK;', 1)[0] + capture_query() + ';\nROLLBACK;\n')
    env = {k: v for k, v in os.environ.items() if not k.startswith('PG')}
    env.update(PGHOST=HOST, PGPORT='5432', PGDATABASE='postgres', PGUSER='postgres.' + PROJECT,
               PGSSLMODE='verify-full', PGSSLROOTCERT=str(backup / 'supabase-ca.crt'),
               PGCONNECT_TIMEOUT='10', PGPASSWORD=password)
    try:
        p = subprocess.run(['psql','-X','-qAt','--no-password','--set=ON_ERROR_STOP=1'],
                           input=query.encode(), env=env, stdout=subprocess.PIPE,
                           stderr=subprocess.PIPE, timeout=150)
    finally:
        env.pop('PGPASSWORD', None)
        del password
    private_write(directory, 'capture-stderr.txt', p.stderr)
    require(p.returncode == 0, 'Read-only capture failed')
    lines = [json.loads(line) for line in p.stdout.splitlines() if line.strip()]
    require(len(lines) == 2, 'Unexpected capture output boundary')
    projected, packet = lines
    require(projected['read_only'] is True and projected['guest_role_exists'] is False
            and projected['allowed_rpc_presence'] == [True]*4
            and projected['public_acl_scope_count'] == TARGET_COUNT
            and projected['nonowner_grantor_count'] == 0
            and all(s['schema_name'] == 'public' and s['kind'] == 'routine'
                    and s['privilege_type'] == 'EXECUTE' and s['owner'] == s['grantor'] == 'postgres'
                    for s in projected['scope']), 'Projected hosted scope drift')
    forward, reverse, after, count = render(packet)
    payloads = {'private-projection.json': json_bytes(projected),
                'routine-before.json': json_bytes(packet),
                'routine-after-expected.json': json_bytes(after),
                'routine-forward-review.sql': forward.encode(),
                'routine-inverse-review.sql': reverse.encode()}
    checksums = {name: private_write(directory, name, data) for name, data in payloads.items()}
    private_write(directory, 'routine-review.sha256',
                  ''.join(h + '  ' + name + '\n' for name,h in checksums.items()).encode())
    print('Private review directory (keep local): ' + str(directory))
    print(json.dumps({'status': 'FASTTRACK_ROUTINE_REVIEW_DRAFTS_PREPARED_HOLD',
          'read_only': True, 'routine_count': TARGET_COUNT, 'added_grant_entries': count,
          'existing_roles': len(packet['roles']), 'definition_changes': 0,
          'table_or_row_changes': 0, 'database_writes': False,
          'drafts_end_in_rollback': True, 'installation_authorized': False,
          'hosted_hook_verified': False, 'future_default_acl_qualified': False}, sort_keys=True))


def rehearse(local):
    """Exercise the actual renderer on 22 fictional routines and real PG17 ACLs."""
    local.verify_container()
    require(local.project.startswith('kg-ol3z1-') and local.network_created,
            'Not the disposable native stack')
    require(local.pg("SELECT count(*)=9 AND bool_and(email LIKE '%@example.invalid') FROM auth.users;") == 't',
            'Not the fictional Auth stack')
    creation = []
    for i in range(TARGET_COUNT):
        name = 'public.' + PREFIX + str(i)
        creation.extend(['CREATE FUNCTION ' + name + '() RETURNS integer LANGUAGE sql '
                         + ('SECURITY DEFINER ' if i % 5 == 0 else '')
                         + 'SET search_path=pg_catalog AS $$ SELECT 1 $$;',
                         'GRANT EXECUTE ON FUNCTION ' + name + '() TO PUBLIC;'])
        if i % 2 == 0:
            creation.append('GRANT EXECUTE ON FUNCTION ' + name + '() TO authenticated;')
        if i % 3 == 0:
            creation.append('GRANT EXECUTE ON FUNCTION ' + name + '() TO service_role WITH GRANT OPTION;')
    local.pg('BEGIN;\n' + '\n'.join(creation) + '\nCOMMIT;')
    def get(ids=None):
        return json.loads(local.pg('SET search_path=pg_catalog;\n' + capture_query(fixture=True, ids=ids) + ';'))
    before = get()
    # Regress the actual PG17 JSON transport, not just a hand-made packet.
    # Every OID crossing the SQL/JSON/Python boundary must be numeric,
    # including the special PUBLIC grantee (zero).
    require(all(type(i) is int for i in before['scope'])
            and all(type(r[0]) is int for r in before['roles'])
            and all(type(r['oid']) is int and type(r['owner_oid']) is int
                    and all(type(a[0]) is int and type(a[1]) is int for a in r['acl'])
                    and all(type(v[0]) is int for v in r['rights'])
                    and any(a[1] == 0 for a in r['acl']) for r in before['routines']),
            'PostgreSQL JSON OID representation regression')
    invalid = copy.deepcopy(before)
    public_acl = next(a for a in invalid['routines'][0]['acl'] if a[1] == 0)
    public_acl[1] = '0'
    try:
        render(invalid, fixture=True)
    except ValueError:
        pass
    else:
        raise ValueError('String PUBLIC identifier was accepted')
    print('FASTTRACK_ROUTINE_NUMERIC_OID_CONTRACT_PASS')
    forward, inverse, after, additions = render(before, fixture=True)
    ids = [r['oid'] for r in before['routines']]
    # Execute the explicit-ID capture before the generated transaction. This
    # directly detects a missing CTE column name or type/selection mismatch.
    require(get(ids) == before, 'Explicit OID capture differs from discovered scope')
    print('FASTTRACK_ROUTINE_EXACT_ID_CAPTURE_PASS')
    # Production review files roll back. Prove both exact postconditions, then
    # commit only inside the already verified, disposable local test stack.
    require(forward.endswith('ROLLBACK;\n') and inverse.endswith('ROLLBACK;\n'), 'Unsafe draft boundary')
    # Fixture-only psql diagnostic mode: preserve the primary error, not
    # the huge private expected JSON in PL/pgSQL exception context.
    def run_draft(sql):
        return local.pg('\\set VERBOSITY terse\n' + sql)
    run_draft(forward)
    require(get() == before, 'Forward review did not roll back')
    run_draft(forward[:-len('ROLLBACK;\n')] + 'COMMIT;\n')
    require(get(ids) == after, 'Forward exact ACL state mismatch')
    require(local.pg("SELECT NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid IN ("
                     + ','.join(map(str, ids)) + ") AND has_function_privilege('kg_chart_fasttrack_guest',p.oid,'EXECUTE'));")
            == 't', 'Guest still has synthetic routine execute')
    run_draft(inverse)
    require(get(ids) == after, 'Inverse review did not roll back')
    run_draft(inverse[:-len('ROLLBACK;\n')] + 'COMMIT;\n')
    require(get() == before, 'Exact original routine ACL not restored')
    # Negative check: a changed definition must fail before any ACL change.
    local.pg('CREATE OR REPLACE FUNCTION public.' + PREFIX
             + '0() RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT 2 $$;')
    changed = get()
    try:
        run_draft(forward)
    except RuntimeError as exc:
        require('Fast-track before routine or role metadata drift' in str(exc),
                'Expected explicit precondition denial, not a SQL/transport error')
        require(get() == changed, 'Rejected drift changed ACL state')
    else:
        raise ValueError('Changed routine definition was not rejected')
    local.pg('BEGIN;\n' + '\n'.join('DROP FUNCTION ' + r['signature'] + ';' for r in before['routines']) + '\nCOMMIT;')
    print('FASTTRACK_EXACT_ROUTINE_FORWARD_INVERSE_PASS ' +
          json.dumps({'fictional_routines': TARGET_COUNT, 'incumbent_roles': len(before['roles']),
                      'added_grant_entries': additions, 'definition_drift_rejected': True,
                      'review_rollback_verified': True}, sort_keys=True))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    mode = p.add_mutually_exclusive_group(required=True)
    mode.add_argument('--check-source', action='store_true')
    mode.add_argument('--capture', type=Path, metavar='EXISTING_PRIVATE_BACKUP_DIR')
    args = p.parse_args()
    try:
        source_check()
        print('FASTTRACK_ROUTINE_REVIEW_SOURCE_PASS')
        if args.capture is not None:
            capture(args.capture)
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as exc:
        print('FASTTRACK_ROUTINE_REVIEW_STOP: ' + type(exc).__name__, file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
