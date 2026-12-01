#!/usr/bin/env python3
"""Source-pinned OL-3A1 REVIEW artifacts. Prints only; never connects to DB.

--preflight: metadata-only SELECT for the original, uninstalled schema.
--bundle: a single inactive transaction for disposable CI review.
--manifest: SHA-256 of every input and generated artifact.

This bundle is NOT authorization to install in Technical. Do not run it against
production before the separate hosted validation, backup, review and approval.
"""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = 'd45b7411c12c9f154b66c79aa8995d32c4fc6a28'
FIRST = 'sql/kg-chart-ol1a-draft-foundation.sql'
PREFLIGHT = 'sql/kg-chart-ol1b-preflight.sql'
MODULES = (
    'sql/kg-chart-ol1b-identity-lifecycle.sql',
    'sql/kg-chart-ol1b-source-authorization.sql',
    'sql/kg-chart-ol1b-learning-saves.sql',
    'sql/kg-chart-ol2-chart-read.sql',
    'sql/kg-chart-ol2-managed-grants.sql',
    'sql/kg-chart-ol2-lifecycle-state.sql',
    'sql/kg-chart-ol2-online-media.sql',
    'sql/kg-chart-olr1a-new-learner.sql',
)
INPUTS = (FIRST, PREFLIGHT) + MODULES
QUERY = r'''-- OL-3A1 metadata-only preflight. SELECT only; no learner rows or credentials.
WITH expected AS (SELECT $shape$@SHAPE@$shape$::jsonb cols,
 $constraints$@CONSTRAINTS@$constraints$::jsonb cons,$functions$@FUNCTIONS@$functions$::jsonb funcs),
tables AS (
 SELECT e.key name,c.oid,c.relkind,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) owner,e.value expected_cols,ex.cons->e.key expected_cons
 FROM expected ex CROSS JOIN LATERAL jsonb_each(ex.cols) e LEFT JOIN pg_class c ON c.oid=to_regclass('public.'||e.key)
), shape AS (
 SELECT t.name,t.owner,coalesce(t.relkind='r' AND t.relrowsecurity AND NOT t.relforcerowsecurity,false) rls_ok,
 (SELECT jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull,'identity',a.attidentity,'generated',a.attgenerated,'default',pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attnum)
 FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped) IS NOT DISTINCT FROM expected_cols columns_ok,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('name',conname,'type',contype,'def',pg_get_constraintdef(oid,true)) ORDER BY conname),'[]'::jsonb) FROM pg_constraint WHERE conrelid=t.oid AND contype<>'n') IS NOT DISTINCT FROM expected_cons constraints_ok
 FROM tables t
), funcs AS (
 SELECT e.key signature,p.oid,pg_get_userbyid(p.proowner) owner,
 coalesce(md5(regexp_replace(pg_get_functiondef(p.oid),'\s+',' ','g'))=e.value,false) definition_ok
 FROM expected ex CROSS JOIN LATERAL jsonb_each_text(ex.funcs) e LEFT JOIN pg_proc p ON p.oid=to_regprocedure('public.'||e.key)
), extras AS (
 SELECT c.relname name,c.relkind::text kind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN expected ex
 WHERE n.nspname='public' AND c.relname LIKE 'kg\_chart\_%' ESCAPE '\' AND c.relkind IN ('r','p','v','m','f') AND NOT ex.cols ? c.relname
), extra_funcs AS (
 SELECT p.proname||'('||replace(oidvectortypes(p.proargtypes),', ', ',')||')' name FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN expected ex WHERE n.nspname='public' AND p.proname LIKE 'kg\_chart\_%' ESCAPE '\' AND NOT ex.funcs ? (p.proname||'('||replace(oidvectortypes(p.proargtypes),', ', ',')||')')
), pol AS (
 SELECT t.name relname,p.polname,p.polcmd::text,p.polpermissive,
 ARRAY(SELECT CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_get_userbyid(r)::text END FROM unnest(p.polroles) r ORDER BY 1) roles,
 pg_get_expr(p.polqual,p.polrelid,true) qual,pg_get_expr(p.polwithcheck,p.polrelid,true) with_check
 FROM tables t JOIN pg_policy p ON p.polrelid=t.oid
), trg AS (
 SELECT t.name relname,g.tgname,g.tgenabled::text,pg_get_triggerdef(g.oid,true) definition
 FROM tables t JOIN pg_trigger g ON g.tgrelid=t.oid WHERE NOT g.tgisinternal
), facl AS (
 SELECT p.proname,oidvectortypes(p.proargtypes) args,p.prosecdef,p.provolatile::text,p.proconfig,
 ARRAY(SELECT role FROM (VALUES ('anon'),('authenticated'),('service_role')) r(role) WHERE has_function_privilege(r.role,p.oid,'EXECUTE') ORDER BY role) api_exec
 FROM funcs f JOIN pg_proc p ON p.oid=f.oid
), deps AS (
 SELECT n.nspname schema,p.proname name,oidvectortypes(p.proargtypes) args,p.prosecdef definer,
 has_function_privilege('service_role',p.oid,'EXECUTE') service_execute,
 has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated_execute
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND p.prokind IN ('f','p')
 AND p.proname NOT LIKE 'kg\_chart\_%' ESCAPE '\' AND p.prosrc ILIKE '%kg_chart_%'
), autht AS (
 SELECT g.tgname,g.tgenabled::text,n.nspname function_schema,p.proname function_name,p.prosecdef,
 md5(regexp_replace(pg_get_functiondef(p.oid),'\s+',' ','g')) definition_md5
 FROM pg_trigger g JOIN pg_proc p ON p.oid=g.tgfoid JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE g.tgrelid='auth.users'::regclass AND NOT g.tgisinternal
), acl AS (
 SELECT t.name,r.role,array_agg(x.priv ORDER BY x.priv) FILTER(WHERE has_table_privilege(r.role,t.oid,x.priv)) privileges
 FROM tables t CROSS JOIN (VALUES ('anon'),('authenticated'),('service_role')) r(role)
 CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN')) x(priv)
 WHERE t.oid IS NOT NULL GROUP BY t.name,r.role
), grants AS (
 SELECT role,privileges,count(*) tables FROM acl GROUP BY role,privileges
), result AS (
 SELECT jsonb_build_object(
 'server_version',current_setting('server_version'),'executor',current_user,
 'source_tables',(SELECT count(*) FROM shape),
 'source_functions',(SELECT count(*) FROM funcs),
 'table_mismatches',(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY name),'[]') FROM shape s WHERE owner IS DISTINCT FROM 'postgres' OR NOT (rls_ok AND columns_ok AND constraints_ok)),
 'function_mismatches',(SELECT coalesce(jsonb_agg(to_jsonb(f)-'oid' ORDER BY signature),'[]') FROM funcs f WHERE owner IS DISTINCT FROM 'postgres' OR NOT definition_ok),
 'extra_kg_relations',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY name),'[]') FROM extras e),
 'extra_kg_functions',(SELECT coalesce(jsonb_agg(name ORDER BY name),'[]') FROM extra_funcs),
 'candidate_schemas',(SELECT coalesce(jsonb_agg(nspname ORDER BY nspname),'[]') FROM pg_namespace WHERE nspname LIKE 'kg_chart_%'),
 'source_policies',(SELECT count(*) FROM pol),'source_triggers',(SELECT count(*) FROM trg),
 'policy_md5',(SELECT md5(coalesce(jsonb_agg(to_jsonb(p) ORDER BY relname,polname)::text,'[]')) FROM pol p),
 'trigger_md5',(SELECT md5(coalesce(jsonb_agg(to_jsonb(t) ORDER BY relname,tgname)::text,'[]')) FROM trg t),
 'function_acl_md5',(SELECT md5(coalesce(jsonb_agg(to_jsonb(f) ORDER BY proname,args)::text,'[]')) FROM facl f),
 'source_acl_summary',(SELECT jsonb_agg(to_jsonb(g) ORDER BY role,privileges) FROM grants g),
 'api_role_memberships',(SELECT count(*) FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname IN ('anon','authenticated','service_role')),
 'direct_column_acl_count',(SELECT count(*) FROM pg_attribute WHERE attrelid IN (SELECT oid FROM tables) AND attnum>0 AND attacl IS NOT NULL),
 'executor_auth_select',has_table_privilege(current_user,'auth.users','SELECT'),
 'executor_auth_trigger',has_table_privilege(current_user,'auth.users','TRIGGER'),
 'executor_public_create',has_schema_privilege(current_user,'public','CREATE'),
 'auth_user_triggers',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY tgname),'[]') FROM autht t),
 'external_function_references',(SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY schema,name,args),'[]') FROM deps d),
 'external_view_references',(SELECT coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'name',viewname) ORDER BY schemaname,viewname),'[]') FROM pg_views WHERE schemaname NOT IN ('pg_catalog','information_schema') AND definition ILIKE '%kg_chart_%'),
 'kg_publication_count',(SELECT count(*) FROM pg_publication_tables WHERE schemaname='public' AND tablename LIKE 'kg\_chart\_%' ESCAPE '\'),
 'all_table_publication_count',(SELECT count(*) FROM pg_publication WHERE puballtables),
 'pgrst_schemas_setting',current_setting('pgrst.db_schemas',true)
 ) AS data
)
SELECT data || jsonb_build_object('core_shape_matches',
 data->>'executor'='postgres' AND data->>'source_tables'='21' AND data->>'source_functions'='14'
 AND data->'table_mismatches'='[]' AND data->'function_mismatches'='[]'
 AND data->'extra_kg_relations'='[]' AND data->'extra_kg_functions'='[]' AND data->'candidate_schemas'='[]'
 AND data->>'source_policies'='64' AND data->>'source_triggers'='8'
 AND data->>'api_role_memberships'='0' AND data->>'direct_column_acl_count'='0',
 'reviewed_hosted_fingerprints_match',data->>'policy_md5'='a33cd32169ab0ef102e9e57bc05b6bfe'
 AND data->>'trigger_md5'='6a573a2520e89c1fb1b449adcd42bf34' AND data->>'function_acl_md5'='fdfd9588a7f325687798d0b9e50d8a05',
 'scope','Read-only catalog assessment; not an installation or activation authorization') AS assessment FROM result;'''


def read_pinned(path):
    data = (ROOT / path).read_bytes()
    expected = subprocess.check_output(['git', 'show', f'{BASE}:{path}'], cwd=ROOT)
    if data != expected:
        raise ValueError(f'Reviewed source changed: {path}')
    return data


def sources():
    return {p: read_pinned(p).decode('utf-8') for p in INPUTS}


def metadata_select(parts):
    out = QUERY
    for marker, tag in [('SHAPE', 'shape'), ('CONSTRAINTS', 'constraints'), ('FUNCTIONS', 'functions')]:
        sections = parts[PREFLIGHT].split('$' + tag + '$')
        if len(sections) != 3:
            raise ValueError(f'Unexpected reviewed {tag} declaration')
        json.loads(sections[1])
        if out.count('@' + marker + '@') != 1:
            raise ValueError('Preflight template marker drift')
        out = out.replace('@' + marker + '@', sections[1])
    return out + '\n'


def transaction_body(path, text):
    lines = text.splitlines()
    starts = [i for i, line in enumerate(lines) if line == 'BEGIN;']
    ends = [i for i, line in enumerate(lines) if line == 'COMMIT;']
    if len(starts) != 1 or ends != [len(lines) - 1] or starts[0] >= ends[0]:
        raise ValueError(f'Unexpected transaction boundary: {path}')
    if any(line in ('ROLLBACK;', 'END;') for line in lines[:starts[0]]):
        raise ValueError(f'Unexpected outer transaction command: {path}')
    return '\n'.join(line for i, line in enumerate(lines) if i not in (starts[0], ends[0]))


def bundle(parts):
    chunks = [
        '-- OL-3A1 INACTIVE REVIEW / DISPOSABLE CI ONLY. NO HOSTED INSTALLATION APPROVAL.',
        '-- Reviewed source: ' + BASE,
        'BEGIN;',
        "SET LOCAL lock_timeout = '5s';",
        "SET LOCAL statement_timeout = '120s';",
        '-- MODULE: ' + FIRST,
        transaction_body(FIRST, parts[FIRST]),
        "SELECT pg_advisory_xact_lock(hashtext('kg_chart_ol1b_install_v1'));",
        '-- MODULE: ' + PREFLIGHT,
        parts[PREFLIGHT].rstrip('\n'),
    ]
    for path in MODULES:
        chunks.extend(['-- MODULE: ' + path, transaction_body(path, parts[path])])
    chunks.append('COMMIT;')
    out = '\n\n'.join(chunks) + '\n'
    if out.splitlines().count('BEGIN;') != 1 or out.splitlines().count('COMMIT;') != 1:
        raise ValueError('Combined transaction boundary drift')
    if 'DROP CONSTRAINT kg_ol1a_legacy_only' in out:
        raise ValueError('Activation is forbidden')
    return out


def digest(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    mode = p.add_mutually_exclusive_group(required=True)
    mode.add_argument('--preflight', action='store_true')
    mode.add_argument('--bundle', action='store_true')
    mode.add_argument('--manifest', action='store_true')
    a = p.parse_args()
    parts = sources()
    if a.preflight:
        print(metadata_select(parts), end='')
    elif a.bundle:
        print(bundle(parts), end='')
    else:
        print(json.dumps({'reviewed_source': BASE, 'inputs': {k: digest(v) for k,v in parts.items()},
                          'metadata_select_sha256': digest(metadata_select(parts)),
                          'inactive_review_bundle_sha256': digest(bundle(parts))},
                         sort_keys=True, indent=2))


if __name__ == '__main__':
    main()
