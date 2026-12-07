#!/usr/bin/env python3
"""One private read-only preparation for the bounded KG friend release.

Produces exact inactive forward/inverse REVIEW files only, always ROLLBACK.
Never executes DDL/DML on Technical, configures a hook, creates a real account,
activates the KG fence, or deploys any HTML. Fictional rehearsal reuses the
existing disposable native Supabase stack.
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

import fasttrack_routine_plan as routine

ROOT = routine.ROOT
GUEST = routine.GUEST
CREATORS = ('pg_database_owner', 'postgres')
ROLE_FIXTURE = ROOT / 'tools/tests/kg-friend-fasttrack-fixture.sql'
ROLE_FIXTURE_BLOB = '4a00a1bdb61cf4c365ab9cde494ef6ff7e599a7d'
RPC = (
    'public.kg_chart_is_allowed()',
    'public.kg_chart_u3_my_access_snapshot()',
    'public.kg_chart_ol2_my_chart_catalog()',
    'public.kg_chart_ol2_my_chart_topic(bigint,text,text)',
)
HOOK = 'public.kg_chart_fasttrack_token_hook(jsonb)'
REGISTRY = 'kg_chart_fasttrack_private.guest_identity'
SOURCE_FLAGS = {
    'index.html': ('KG_OL2_ONLINE_CHART_ENABLED',),
    'kg-chart-admin.html': ('KG_OLR1B_ENROLLMENT_ENABLED',
                           'KG_OL2_ONLINE_REPLACE_ENABLED',
                           'KG_OL2_ONLINE_LIFECYCLE_ENABLED'),
}
SOURCE_BLOBS = {
    'index.html': '9fd3975d41cc22c4515245c2381a2ea163ef2f19',
    'kg-chart-admin.html': '363fc265ff09c563612e03b742c439495d0efb61',
}
require = routine.require


def blob_id(raw):
    return hashlib.sha1(b'blob ' + str(len(raw)).encode() + b'\0' + raw).hexdigest()


def read_pinned(path, expected, *, historical=False):
    raw = (subprocess.check_output(['git', 'cat-file', 'blob', expected], cwd=ROOT)
           if historical else path.read_bytes())
    require(blob_id(raw) == expected, 'Reviewed source bytes differ')
    return raw.decode('utf-8')


def replace_once(source, old, new):
    require(source.count(old) == 1, 'Reviewed source anchor differs')
    return source.replace(old, new, 1)


def stage_html(*, historical=False):
    output = {}
    for name, flags in SOURCE_FLAGS.items():
        # The inactive-installation rehearsal predates the approved trial and
        # UI merges. Rehearse its exact archived bytes; hosted capture must
        # still reject working files that differ from those reviewed pins.
        original = read_pinned(ROOT / name, SOURCE_BLOBS[name], historical=historical)
        changed = original
        for flag in flags:
            changed = replace_once(changed, 'const ' + flag + ' = false;',
                                   'const ' + flag + ' = true;')
        restored = changed
        for flag in flags:
            restored = replace_once(restored, 'const ' + flag + ' = true;',
                                    'const ' + flag + ' = false;')
        require(restored == original, 'Unexpected HTML change')
        output[name] = changed.encode('utf-8')
    return output


def check_html_sources():
    historical = stage_html(historical=True)
    current_matches = all(blob_id((ROOT / name).read_bytes()) == expected
                          for name, expected in SOURCE_BLOBS.items())
    try:
        current = stage_html()
    except ValueError:
        require(not current_matches, 'Exact pinned working HTML was refused')
    else:
        require(current_matches and current == historical,
                'Inactive capture accepted active or unreviewed working HTML')
    print('FASTTRACK_HISTORICAL_HTML_AND_CURRENT_CAPTURE_FENCE_PASS')


def default_query(*, fixture=False):
    # Capture only future function defaults for the two actual creator roles.
    # No application or Auth row content is returned.
    candidate = ("r.rolname IN ('pg_database_owner','postgres')" if fixture else
                 "(r.rolname='postgres' OR (NOT r.rolsuper AND "
                 "has_schema_privilege(r.oid,'public'::regnamespace,'CREATE')))")
    return """
WITH owners AS (
 SELECT r.oid,r.rolname,pg_has_role(current_user,r.oid,'USAGE') AS usable
 FROM pg_roles r WHERE __CREATORS__
), global_defaults AS (
 SELECT o.oid,o.rolname,o.usable,d.oid IS NOT NULL AS explicit,
        coalesce(d.defaclacl,acldefault('f',o.oid)) AS acl
 FROM owners o LEFT JOIN pg_default_acl d ON d.defaclrole=o.oid
 AND d.defaclobjtype='f' AND d.defaclnamespace=0
), creator_rows AS (
 SELECT g.oid::bigint AS oid,g.rolname AS name,g.usable,g.explicit,
 (SELECT coalesce(jsonb_agg(jsonb_build_array(a.grantor::bigint,a.grantee::bigint,
 a.privilege_type,a.is_grantable) ORDER BY a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]')
 FROM aclexplode(g.acl) a) AS global_acl,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('schema_oid',d.defaclnamespace::bigint,
   'acl',(SELECT coalesce(jsonb_agg(jsonb_build_array(a.grantor::bigint,a.grantee::bigint,
   a.privilege_type,a.is_grantable) ORDER BY a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]')
   FROM aclexplode(d.defaclacl) a)) ORDER BY d.defaclnamespace),'[]')
 FROM pg_default_acl d WHERE d.defaclrole=g.oid AND d.defaclobjtype='f'
 AND d.defaclnamespace<>0) AS schema_overrides
 FROM global_defaults g
)
SELECT jsonb_build_object(
 'creators',(SELECT jsonb_agg(to_jsonb(c) ORDER BY name) FROM creator_rows c),
 'roles',(SELECT jsonb_agg(jsonb_build_array(oid::bigint,rolname,rolsuper) ORDER BY oid)
          FROM pg_roles WHERE rolname<>'kg_chart_fasttrack_guest'))
""".replace('__CREATORS__', candidate).strip()


def default_plan(state, packet):
    creators = state['creators']
    require([x['name'] for x in creators] == list(CREATORS), 'Creator scope changed')
    roles = state['roles']
    require([r[:2] for r in roles] == packet['roles'], 'Default/routine role set differs')
    require(all(routine.valid_oid(r[0]) and type(r[2]) is bool for r in roles),
            'Invalid role format')
    after = copy.deepcopy(state)
    forward, inverse = [], []
    for old, new in zip(creators, after['creators']):
        oid, name = old['oid'], old['name']
        require(routine.valid_oid(oid) and old['usable'] is True and old['explicit'] is False
                and old['global_acl'] == [[oid, 0, 'EXECUTE', False],
                                         [oid, oid, 'EXECUTE', False]],
                'Global future-function default is not the reviewed implicit ACL')
        require(all(a[0] == oid and a[1] != 0 and a[2] == 'EXECUTE'
                    for ov in old['schema_overrides'] for a in ov['acl']),
                'Unmodeled schema-specific function default')
        # All current roles previously had implicit PUBLIC EXECUTE. Superusers
        # and the creator need no added explicit grant. Do not grant the guest.
        add = [(rid, role) for rid, role, superuser in roles if rid != oid and not superuser]
        base = 'ALTER DEFAULT PRIVILEGES FOR ROLE ' + routine.ident(name)
        forward.append(base + ' REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;')
        inverse.append(base + ' GRANT EXECUTE ON FUNCTIONS TO PUBLIC;')
        for rid, role in add:
            forward.append(base + ' GRANT EXECUTE ON FUNCTIONS TO ' + routine.ident(role) + ';')
            inverse.append(base + ' REVOKE EXECUTE ON FUNCTIONS FROM ' + routine.ident(role) + ' RESTRICT;')
        new['explicit'] = True
        new['global_acl'] = sorted([[oid, oid, 'EXECUTE', False]] +
                                   [[oid, rid, 'EXECUTE', False] for rid, _ in add])
    return after, '\n'.join(forward) + '\n', '\n'.join(inverse) + '\n'


def default_guard(expected, *, fixture):
    value = routine.json_bytes(expected).hex()
    return ("DO $kg_ft_defaults$\nDECLARE actual jsonb;\nBEGIN\n SELECT (" +
            default_query(fixture=fixture) + ") INTO actual;\n"
            " IF actual IS DISTINCT FROM convert_from(decode('" + value +
            "','hex'),'UTF8')::jsonb THEN RAISE EXCEPTION 'Fast-track default ACL drift'; END IF;\n"
            "END $kg_ft_defaults$;\n")


def role_source(roles):
    # Reuse the exact already-tested role, RLS registry and token hook body.
    # No fictional seed in the inactive installation. Because the new defaults
    # preserve every incumbent, revoke every such explicit grant on the newly
    # created private registry/hook, not just the standard API roles.
    original = read_pinned(ROLE_FIXTURE, ROLE_FIXTURE_BLOB)
    start = original.index('CREATE ROLE kg_chart_fasttrack_guest ')
    end = original.index('\n-- Synthetic examples', start)
    body = original[start:end].strip() + '\n'
    body = replace_once(body, "INSERT INTO kg_chart_fasttrack_private.guest_identity(email) VALUES('outsider@example.invalid');\n", '')
    # PUBLIC usage is already present on public; no new incumbent schema grant.
    body = replace_once(body, 'GRANT USAGE ON SCHEMA public TO supabase_auth_admin;\n', '')
    names = [routine.ident(name) for _, name in roles if name != 'postgres']
    recipients = 'PUBLIC,' + ','.join(names + [routine.ident(GUEST)])
    body = replace_once(body,
        'REVOKE ALL ON SCHEMA kg_chart_fasttrack_private FROM PUBLIC,anon,authenticated,service_role,kg_chart_fasttrack_guest;',
        'REVOKE ALL ON SCHEMA kg_chart_fasttrack_private FROM ' + recipients + ';')
    body = replace_once(body,
        'REVOKE ALL ON kg_chart_fasttrack_private.guest_identity\n  FROM PUBLIC,anon,authenticated,service_role,kg_chart_fasttrack_guest;',
        'REVOKE ALL ON kg_chart_fasttrack_private.guest_identity FROM ' + recipients + ';')
    body = replace_once(body,
        'REVOKE ALL ON FUNCTION public.kg_chart_fasttrack_token_hook(jsonb)\n  FROM PUBLIC,anon,authenticated,service_role,kg_chart_fasttrack_guest;',
        'REVOKE ALL ON FUNCTION public.kg_chart_fasttrack_token_hook(jsonb) FROM ' + recipients + ';')
    # Strict UID/email binding. Never silently issue an ordinary token to a
    # designated account after an email change or ambiguous identity match.
    body = replace_once(body,
        "  SELECT * INTO g FROM kg_chart_fasttrack_private.guest_identity\n    WHERE uid=ident OR email=lower(btrim(u.email)) FOR UPDATE;\n  IF NOT FOUND THEN RETURN event; END IF;",
        "  SELECT * INTO g FROM kg_chart_fasttrack_private.guest_identity\n    WHERE uid=ident OR email=lower(btrim(u.email)) FOR UPDATE;\n"
        "  IF NOT FOUND THEN RETURN event; END IF;\n"
        "  IF g.email IS DISTINCT FROM lower(btrim(u.email)) OR u.email IS NULL\n"
        "     OR (SELECT count(*) FROM auth.users x WHERE lower(btrim(x.email))=g.email)<>1\n"
        "     OR (SELECT count(*) FROM kg_chart_fasttrack_private.guest_identity x\n"
        "         WHERE x.uid=ident OR x.email=lower(btrim(u.email)))<>1 THEN\n"
        "    RAISE EXCEPTION 'Guest identity conflict' USING ERRCODE='42501';\n"
        "  END IF;")
    return body


def fence(*, installed=False, fixture=False):
    terms = [
        "current_database()<>'postgres'",
        "current_user<>'postgres'",
        "current_setting('server_version_num')::int/10000<>17",
        "NOT EXISTS(SELECT FROM pg_constraint WHERE conname='kg_ol1a_legacy_only' "
        "AND conrelid='public.kg_chart_access_profiles'::regclass AND convalidated)",
        "EXISTS(SELECT FROM kg_chart_ol1b_private.learners)",
        "EXISTS(SELECT FROM kg_chart_ol1b_private.operation_context)",
        "NOT has_schema_privilege('supabase_auth_admin','public','USAGE')",
    ]
    if fixture:
        terms.append("(SELECT count(*) FROM auth.users)<>9 OR EXISTS(SELECT FROM auth.users WHERE email IS NULL OR email NOT LIKE '%@example.invalid')")
    if installed:
        terms += [
            "EXISTS(SELECT FROM " + REGISTRY + ")",
            "NOT EXISTS(SELECT FROM pg_roles WHERE rolname='" + GUEST +
            "' AND NOT(rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole OR rolcreatedb OR rolinherit))",
            "EXISTS(SELECT FROM pg_auth_members WHERE member='" + GUEST + "'::regrole)",
            "NOT pg_has_role('authenticator','" + GUEST + "','SET')",
            "NOT has_function_privilege('supabase_auth_admin','" + HOOK + "','EXECUTE')",
        ]
        for role in ('anon','authenticated','service_role',GUEST):
            terms.append("has_function_privilege('" + role + "','" + HOOK + "','EXECUTE')")
            terms.append("has_schema_privilege('" + role + "','kg_chart_fasttrack_private','USAGE')")
        for sig in RPC:
            terms.append("NOT has_function_privilege('" + GUEST + "','" + sig + "','EXECUTE')")
        if fixture:
            terms.append("EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace "
                         "WHERE n.nspname='public' AND left(p.proname, length('" + routine.PREFIX +
                         "'))='" + routine.PREFIX + "' AND has_function_privilege('" + GUEST + "',p.oid,'EXECUTE'))")
        else:
            terms.append("EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace "
                         "WHERE n.nspname='public' AND p.oid NOT IN(" +
                         ','.join("'" + x + "'::regprocedure" for x in RPC) +
                         ") AND has_function_privilege('" + GUEST + "',p.oid,'EXECUTE'))")
            terms.append("EXISTS(SELECT FROM pg_namespace n WHERE n.nspname NOT IN "
                         "('public','pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' "
                         "AND n.nspname NOT LIKE 'pg_temp_%' AND has_schema_privilege('" + GUEST + "',n.oid,'USAGE'))")
            terms.append("EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "
                         "WHERE n.nspname='public' AND CASE WHEN c.relkind='S' THEN has_sequence_privilege('"
                         + GUEST + "',c.oid,'USAGE,SELECT,UPDATE') WHEN c.relkind IN('r','p','v','m','f') THEN "
                         "has_table_privilege('" + GUEST + "',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') "
                         "OR has_any_column_privilege('" + GUEST + "',c.oid,'SELECT,INSERT,UPDATE,REFERENCES') ELSE false END)")
    else:
        terms += ["to_regrole('" + GUEST + "') IS NOT NULL",
                  "to_regnamespace('kg_chart_fasttrack_private') IS NOT NULL",
                  "to_regprocedure('" + HOOK + "') IS NOT NULL"]
    return ("DO $kg_ft_fence$ BEGIN\n IF " + '\n OR '.join('(' + x + ')' for x in terms) +
            "\n THEN RAISE EXCEPTION 'Fast-track inactive boundary differs'; END IF;\nEND $kg_ft_fence$;\n")


def remove_role():
    return (
        '-- PRE-FIRST-TOKEN ONLY: hook disabled in dashboard, no designated identities,\n'
        '-- no guest tokens ever issued. Never use as automatic active-learner recovery.\n'
        'DROP FUNCTION ' + HOOK + ';\n'
        'DROP TABLE ' + REGISTRY + ';\n'
        'DROP SCHEMA kg_chart_fasttrack_private RESTRICT;\n'
        'REVOKE EXECUTE ON FUNCTION ' + ','.join(RPC) + ' FROM ' + GUEST + ';\n'
        'REVOKE USAGE ON SCHEMA public FROM ' + GUEST + ';\n'
        'REVOKE ' + GUEST + ' FROM authenticator;\n'
        'DROP ROLE ' + GUEST + ';\n'
    )


def assemble(packet, defaults, *, fixture=False):
    require(packet['guest_exists'] is False, 'Inactive candidate requires no existing guest')
    rf, ri, _, additions = routine.render(packet, fixture=fixture, expect_guest=False)
    df_after, df, di = default_plan(defaults, packet)
    # The routine guard's role/default fingerprint is valid before role
    # creation and default mutation, and after their exact inverse.
    require(rf.endswith('ROLLBACK;\n') and ri.endswith('ROLLBACK;\n'), 'Review transaction differs')
    require('BEGIN;\n' in rf and 'BEGIN;\n' in ri, 'Review transaction absent')
    cut = rf.index("SET LOCAL statement_timeout='90s';\n") + len("SET LOCAL statement_timeout='90s';\n")
    invcut = ri.index("SET LOCAL statement_timeout='90s';\n") + len("SET LOCAL statement_timeout='90s';\n")
    forward = (rf[:cut] + fence(fixture=fixture) + rf[cut:-len('ROLLBACK;\n')]
               + default_guard(defaults, fixture=fixture) + df
               + default_guard(df_after, fixture=fixture) + role_source(packet['roles'])
               + fence(installed=True, fixture=fixture) + 'ROLLBACK;\n')
    inverse = (ri[:invcut] + fence(installed=True, fixture=fixture) + remove_role()
               + fence(fixture=fixture) + default_guard(df_after, fixture=fixture) + di
               + default_guard(defaults, fixture=fixture) + ri[invcut:])
    for draft in (forward, inverse):
        require(draft.splitlines().count('BEGIN;') == 1 and
                draft.splitlines().count('ROLLBACK;') == 1 and
                'COMMIT;' not in draft.splitlines() and draft.endswith('ROLLBACK;\n'),
                'Unsafe review transaction boundary')
    return forward, inverse, df_after, additions


def run_private_capture(backup):
    require(sys.stdin.isatty() and sys.stderr.isatty(), 'Interactive owner terminal required')
    require(shutil.which('psql'), 'Existing psql client required')
    root = (Path.home() / 'private-recovery' / 'Technical').resolve()
    backup = backup.expanduser().resolve()
    require(backup.is_relative_to(root) and backup.is_dir(), 'Existing private recovery folder required')
    for name in ('Technical.dump','archive-list.txt','SHA256SUMS','supabase-ca.crt'):
        require((backup / name).is_file() and (backup / name).stat().st_size > 0,
                'Retained recovery evidence missing')
    require(input('Technical session-pooler hostname: ').strip() == routine.HOST, 'Target mismatch')
    require(input('Type TECHNICAL READ ONLY: ').strip() == 'TECHNICAL READ ONLY', 'Not confirmed')
    password = getpass.getpass('Technical database password (local only): ')
    require(password, 'Password required')
    os.umask(0o077)
    directory = Path(tempfile.mkdtemp(prefix='kg-friend-inactive-review-', dir=backup))
    projection = routine.source_check()
    query = (projection.replace('BEGIN TRANSACTION READ ONLY;',
         "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSET LOCAL statement_timeout='90s';")
         .rsplit('ROLLBACK;',1)[0] + routine.capture_query() + ';\n'
         + default_query() + ';\nROLLBACK;\n')
    env = {k:v for k,v in os.environ.items() if not k.startswith('PG')}
    env.update(PGHOST=routine.HOST,PGPORT='5432',PGDATABASE='postgres',
               PGUSER='postgres.'+routine.PROJECT,PGSSLMODE='verify-full',
               PGSSLROOTCERT=str(backup/'supabase-ca.crt'),PGCONNECT_TIMEOUT='10',PGPASSWORD=password)
    try:
        result = subprocess.run(['psql','-X','-qAt','--no-password','--set=ON_ERROR_STOP=1'],
                   input=query.encode(), stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env,timeout=150)
    finally:
        env.pop('PGPASSWORD',None)
        del password
    routine.private_write(directory,'capture-stderr.txt',result.stderr)
    require(result.returncode==0,'Read-only capture failed')
    records = [json.loads(line) for line in result.stdout.splitlines() if line.strip()]
    require(len(records)==3,'Capture response boundary differs')
    projected,packet,defaults=records
    require(projected['read_only'] is True and projected['guest_role_exists'] is False
            and projected['allowed_rpc_presence']==[True]*4
            and projected['public_acl_scope_count']==routine.TARGET_COUNT
            and projected['nonowner_grantor_count']==0
            and all(s['schema_name']=='public' and s['kind']=='routine' and
                    s['privilege_type']=='EXECUTE' and s['owner']==s['grantor']=='postgres'
                    for s in projected['scope']), 'Hosted projected scope differs')
    forward,inverse,expected,additions=assemble(packet,defaults)
    files={
        'projection-private.json':routine.json_bytes(projected),
        'routine-before-private.json':routine.json_bytes(packet),
        'future-default-before-private.json':routine.json_bytes(defaults),
        'future-default-after-private.json':routine.json_bytes(expected),
        'inactive-forward-review.sql':forward.encode(),
        'inactive-inverse-review.sql':inverse.encode(),
    }
    for name,data in stage_html().items():
        files['candidate-'+name]=data
    hashes={name:routine.private_write(directory,name,data) for name,data in files.items()}
    routine.private_write(directory,'review.sha256',
                          ''.join(h+'  '+name+'\n' for name,h in hashes.items()).encode())
    print('Private review directory (keep local): '+str(directory))
    print(json.dumps({'status':'FASTTRACK_INACTIVE_COMBINED_REVIEW_PREPARED_HOLD',
          'routine_count':routine.TARGET_COUNT,'existing_roles':len(packet['roles']),
          'routine_added_acl_entries':additions,'future_default_creators':len(CREATORS),
          'web_flags_prepared':sum(map(len,SOURCE_FLAGS.values())),
          'read_only':True,'review_rollback_only':True,'production_writes':False,
          'hook_enabled':False,'activation_authorized':False,'installation_authorized':False},sort_keys=True))


def rehearse(local):
    local.verify_container()
    require(local.project.startswith('kg-ol3z1-') and local.network_created,'Not isolated local stack')
    require(local.pg("SELECT count(*)=9 AND bool_and(email LIKE '%@example.invalid') FROM auth.users;")=='t',
            'Not fictional Auth stack')
    require(local.pg("SELECT to_regrole('"+GUEST+"') IS NULL;")=='t','Guest role collision')
    setup=[]
    for i in range(routine.TARGET_COUNT):
        name='public.'+routine.PREFIX+str(i)
        setup += ['CREATE FUNCTION '+name+'() RETURNS integer LANGUAGE sql SET search_path=pg_catalog AS $$ SELECT 1 $$;',
                  'GRANT EXECUTE ON FUNCTION '+name+'() TO PUBLIC;']
    local.pg('BEGIN;\n'+'\n'.join(setup)+'\nCOMMIT;')
    def state():
        return (json.loads(local.pg('SET search_path=pg_catalog;\n'+routine.capture_query(fixture=True)+';')),
                json.loads(local.pg('SET search_path=pg_catalog;\n'+default_query(fixture=True)+';')))
    before,defaults=state()
    forward,inverse,after_defaults,_=assemble(before,defaults,fixture=True)
    def execute(sql,commit=False):
        require(sql.endswith('ROLLBACK;\n'),'Review fence missing')
        return local.pg('\\set VERBOSITY terse\n'+(sql[:-len('ROLLBACK;\n')]+'COMMIT;\n' if commit else sql))
    execute(forward)
    require(state()==(before,defaults),'Combined rollback changed baseline')
    execute(forward,commit=True)
    require(json.loads(local.pg('SET search_path=pg_catalog;\n'+default_query(fixture=True)+';'))==after_defaults,
            'Combined default state differs')
    # Actual newly created functions under both creators: guest denied, every
    # previously present role retains the original effective EXECUTE.
    for creator in CREATORS:
        name='public.fasttrack_future_default_witness'
        local.pg('BEGIN;\nSET LOCAL ROLE '+routine.ident(creator)+';\nCREATE FUNCTION '+name+
                 '() RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$;\nCOMMIT;')
        require(local.pg("SELECT NOT has_function_privilege('"+GUEST+"','"+name+
                         "()','EXECUTE') AND NOT EXISTS(SELECT FROM pg_roles r WHERE r.rolname<>'"+GUEST+
                         "' AND NOT has_function_privilege(r.oid,'"+name+"()'::regprocedure,'EXECUTE'));")=='t',
                'Future function rights differ')
        local.pg('BEGIN;\nSET LOCAL ROLE '+routine.ident(creator)+';\nDROP FUNCTION '+name+'();\nCOMMIT;')
    execute(inverse)
    require(local.pg("SELECT to_regrole('"+GUEST+"') IS NOT NULL;")=='t','Inverse review did not roll back')
    execute(inverse,commit=True)
    require(state()==(before,defaults),'Combined inverse did not exactly restore baseline')
    local.pg('BEGIN;\n'+'\n'.join('DROP FUNCTION '+r['signature']+';' for r in before['routines'])+'\nCOMMIT;')
    require(len(stage_html(historical=True))==2,'Review web candidate missing')
    print('FASTTRACK_COMBINED_INACTIVE_FORWARD_INVERSE_AND_FUTURE_DEFAULTS_PASS')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    modes=parser.add_mutually_exclusive_group(required=True)
    modes.add_argument('--check-source',action='store_true')
    modes.add_argument('--capture',type=Path,metavar='EXISTING_PRIVATE_BACKUP_DIR')
    args=parser.parse_args()
    try:
        routine.source_check()
        read_pinned(ROLE_FIXTURE,ROLE_FIXTURE_BLOB)
        if args.capture is not None:
            stage_html()
        else:
            check_html_sources()
        print('FASTTRACK_COMBINED_SOURCE_PASS')
        if args.capture is not None:
            run_private_capture(args.capture)
    except (ValueError,KeyError,TypeError,OSError,subprocess.SubprocessError) as exc:
        print('FASTTRACK_COMBINED_PREPARATION_STOP: '+type(exc).__name__,file=sys.stderr)
        return 1
    return 0


if __name__=='__main__':
    sys.exit(main())
