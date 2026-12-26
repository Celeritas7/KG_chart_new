#!/usr/bin/env python3
"""Private, rollback-only scoped OL-3C table correction preparation.
No credentials, network access, production installer, or automatic classification.
"""
import argparse
import json
import os
import re
from pathlib import Path

CAPTURE = r"""SELECT c.relname::text AS name, c.relkind::text AS kind, c.relrowsecurity AS rls,
 (EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped AND a.attacl IS NOT NULL)) AS column_acl,
 (EXISTS (SELECT FROM pg_inherits i WHERE i.inhrelid=c.oid OR i.inhparent=c.oid)) AS inherited,
 (pg_has_role('anon',c.relowner,'MEMBER') OR pg_has_role('authenticated',c.relowner,'MEMBER')) AS client_owner,
 encode(sha256(convert_to(jsonb_build_object(
 'schema',n.nspname,'name',c.relname,'kind',c.relkind,'owner',pg_get_userbyid(c.relowner),
 'acl',c.relacl::text,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'options',c.reloptions,
 'view_definition',CASE WHEN c.relkind IN('v','m') THEN pg_get_viewdef(c.oid,false) END,
 'columns',(SELECT coalesce(jsonb_agg(jsonb_build_array(a.attname,format_type(a.atttypid,a.atttypmod),
     a.attnotnull,a.attacl::text,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid,false)) ORDER BY a.attnum),'[]'::jsonb)
   FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
   WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
 'policies',(SELECT coalesce(jsonb_agg(jsonb_build_array(p.polname,p.polcmd,p.polpermissive,
    ARRAY(SELECT CASE WHEN x=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x)::text END FROM unnest(p.polroles) x ORDER BY 1),
    pg_get_expr(p.polqual,p.polrelid,false),pg_get_expr(p.polwithcheck,p.polrelid,false)) ORDER BY p.polname),'[]'::jsonb)
   FROM pg_policy p WHERE p.polrelid=c.oid),
 'constraints',(SELECT coalesce(jsonb_agg(jsonb_build_array(k.conname,pg_get_constraintdef(k.oid,false),k.convalidated) ORDER BY k.conname),'[]'::jsonb)
   FROM pg_constraint k WHERE k.conrelid=c.oid),
 'triggers',(SELECT coalesce(jsonb_agg(jsonb_build_array(t.tgname,t.tgenabled,pg_get_triggerdef(t.oid,false)) ORDER BY t.tgname),'[]'::jsonb)
   FROM pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal),
 'grants',(SELECT jsonb_agg(jsonb_build_array(v.r,ARRAY(SELECT p FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p
   WHERE has_table_privilege(v.r,c.oid,p))) ORDER BY v.r) FROM (VALUES('anon'),('authenticated'),('service_role')) v(r))
 )::text,'UTF8')),'hex') AS fingerprint
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind IN('r','p','v','m','f') AND c.relname IN (__NAMES__)"""
NAME = re.compile(r"[a-z][a-z0-9_]{0,62}\Z")
HASH = re.compile(r"[0-9a-f]{64}\Z")
PRIVILEGES = ("SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN")
CRUD = PRIVILEGES[:4]
FIXTURE_DB = "kg_ol3c_scoped_fixture"


def ident(name):
    if not isinstance(name, str) or not NAME.fullmatch(name) or name.startswith("kg_"):
        raise ValueError("Unreviewable or protected identifier")
    return '"' + name + '"'


def literal(text):
    return "'" + text.replace("'", "''") + "'"


def capture_query(names):
    names = list(names)
    if not names or len(names) != len(set(names)):
        raise ValueError("Expected a nonempty unique object list")
    for name in names:
        ident(name)
    return CAPTURE.replace("__NAMES__", ",".join(literal(n) for n in sorted(names)))


def capture_json_query(names):
    return ("SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.name),'[]'::jsonb) FROM ("
            + capture_query(names) + ") q;\n")


def verified_scope(capture, manifest):
    if not isinstance(capture, list) or not isinstance(manifest, dict):
        raise ValueError("Invalid review inputs")
    if set(manifest) != {"version", "purpose", "objects"} or manifest["version"] != 1 or manifest["purpose"] != "local-proposal-only":
        raise ValueError("Expected versioned local-proposal-only manifest")
    indexed = {}
    for row in capture:
        if not isinstance(row, dict) or set(row) != {"name","kind","rls","column_acl","inherited","client_owner","fingerprint"}:
            raise ValueError("Invalid capture row")
        name = row["name"]
        ident(name)
        if name in indexed or not isinstance(row["fingerprint"], str) or not HASH.fullmatch(row["fingerprint"]):
            raise ValueError("Duplicate or malformed captured object")
        indexed[name] = row
    objects = manifest["objects"]
    if not isinstance(objects, list) or not objects:
        raise ValueError("Explicit nonempty proposed scope required")
    chosen = {}
    for item in objects:
        if not isinstance(item, dict) or set(item) != {"name","fingerprint","classification","evidence"}:
            raise ValueError("Invalid scope entry")
        name = item["name"]
        ident(name)
        if name in chosen or item["classification"] != "trusted-only":
            raise ValueError("Duplicate or unsupported classification")
        if not isinstance(item["evidence"], str) or not item["evidence"].strip():
            raise ValueError("Explicit source/dependency review evidence required")
        row = indexed.get(name)
        if not row or item["fingerprint"] != row["fingerprint"]:
            raise ValueError("Missing or changed fingerprint")
        if row["kind"] != "r" or row["rls"] is not True or any(row[k] is not False for k in ("column_acl","inherited","client_owner")):
            raise ValueError("Object needs separate review: only ordinary RLS tables without column ACL/inheritance/client ownership are supported")
        chosen[name] = row["fingerprint"]
    return dict(sorted(chosen.items()))


def render_rehearsal(capture, manifest):
    chosen = verified_scope(capture, manifest)
    names = list(chosen)
    tables = ", ".join("public." + ident(n) for n in names)
    values = ",\n".join("(" + literal(n) + "," + literal(h) + ")" for n,h in chosen.items())
    allpriv = ",".join(literal(p) for p in PRIVILEGES)
    crud = ",".join(literal(p) for p in CRUD)
    sql = ["""-- PRIVATE PROPOSAL. DISPOSABLE LOCAL REHEARSAL ONLY. NEVER INSTALL.
-- Not a complete shared-project boundary. Does not resolve views, RPCs, sequences,
-- Storage, service call chains, future objects, or actual client compatibility.
DO $$ BEGIN
 IF current_database()<>'kg_ol3c_scoped_fixture' OR current_user<>'postgres'
 OR inet_server_addr() IS NOT NULL
 THEN RAISE EXCEPTION 'Disposable local fixture required'; END IF;
 IF to_regprocedure('kg_chart_shared_trust_private.is_trusted()') IS NULL
 THEN RAISE EXCEPTION 'Reviewed trust predicate missing'; END IF;
 IF EXISTS(SELECT FROM pg_roles WHERE rolname IN('anon','authenticated') AND (rolsuper OR rolbypassrls))
 OR pg_has_role('anon','service_role','MEMBER') OR pg_has_role('authenticated','service_role','MEMBER')
 THEN RAISE EXCEPTION 'Unexpected bypass role'; END IF;
END $$;
BEGIN;
SET LOCAL lock_timeout='5s';
""", "LOCK TABLE " + tables + " IN ACCESS EXCLUSIVE MODE;\n",
    "CREATE TEMP TABLE ol3c_scope_before ON COMMIT DROP AS\n" + capture_query(names) + ";\n",
    "CREATE TEMP TABLE ol3c_scope_expected(name text PRIMARY KEY,fingerprint text) ON COMMIT DROP;\n"
    + "INSERT INTO ol3c_scope_expected VALUES\n" + values + ";\n",
    """DO $$ BEGIN
 IF EXISTS(SELECT FROM ol3c_scope_expected e FULL JOIN ol3c_scope_before b USING(name)
           WHERE b.fingerprint IS DISTINCT FROM e.fingerprint
              OR b.kind IS DISTINCT FROM 'r' OR b.rls IS DISTINCT FROM true
              OR b.column_acl IS DISTINCT FROM false OR b.inherited IS DISTINCT FROM false
              OR b.client_owner IS DISTINCT FROM false)
 THEN RAISE EXCEPTION 'Exact reviewed table scope differs'; END IF;
END $$;
""",
    "CREATE TEMP TABLE ol3c_preserve_grants ON COMMIT DROP AS\n"
    + "SELECT b.name,r.rolname,p,has_table_privilege(r.oid,c.oid,p) AS allowed\n"
    + "FROM ol3c_scope_before b JOIN pg_class c ON c.relname=b.name JOIN pg_namespace n ON n.oid=c.relnamespace AND n.nspname='public'\n"
    + "CROSS JOIN pg_roles r CROSS JOIN unnest(ARRAY[" + allpriv + "]) p\n"
    + "WHERE r.rolname NOT IN('anon','authenticated') OR (r.rolname='authenticated' AND p IN(" + crud + "));\n"]
    for name in names:
        t = "public." + ident(name)
        sql.extend([
            "REVOKE ALL PRIVILEGES ON TABLE " + t + " FROM PUBLIC, anon;\n",
            "REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE " + t + " FROM authenticated;\n",
            "CREATE POLICY ol3c_trusted_client_gate ON " + t
            + " AS RESTRICTIVE FOR ALL TO authenticated USING((SELECT kg_chart_shared_trust_private.is_trusted()))"
              " WITH CHECK((SELECT kg_chart_shared_trust_private.is_trusted()));\n",
            "CREATE POLICY ol3c_anonymous_client_closed ON " + t
            + " AS RESTRICTIVE FOR ALL TO anon USING(false) WITH CHECK(false);\n"])
    sql.append("""DO $$ BEGIN
 IF EXISTS(SELECT FROM ol3c_preserve_grants g
   JOIN pg_roles r ON r.rolname=g.rolname
   JOIN pg_class c ON c.relname=g.name JOIN pg_namespace n ON n.oid=c.relnamespace AND n.nspname='public'
   WHERE has_table_privilege(r.oid,c.oid,g.p) IS DISTINCT FROM g.allowed)
 THEN RAISE EXCEPTION 'Existing authenticated CRUD or other role grants changed'; END IF;
 IF EXISTS(SELECT FROM ol3c_scope_before b JOIN pg_class c ON c.relname=b.name
   JOIN pg_namespace n ON n.oid=c.relnamespace AND n.nspname='public'
   WHERE has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      OR has_any_column_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
      OR has_table_privilege('authenticated',c.oid,'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      OR has_any_column_privilege('authenticated',c.oid,'REFERENCES'))
 THEN RAISE EXCEPTION 'Residual client privilege'; END IF;
END $$;
SELECT 'OL3C_SCOPED_TABLE_GRANTS_REHEARSAL_PASS';
ROLLBACK;
""")
    return "".join(sql)


def write_private(path, value):
    # Never overwrite an existing private review artifact or follow a symlink.
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
        f.write(value)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    query = modes.add_parser("capture-sql")
    query.add_argument("names", nargs="+")
    render = modes.add_parser("render")
    render.add_argument("--capture", required=True, type=Path)
    render.add_argument("--manifest", required=True, type=Path)
    render.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    if args.mode == "capture-sql":
        print(capture_json_query(args.names), end="")
    else:
        capture = json.loads(args.capture.read_text(encoding="utf-8"))
        manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
        value = render_rehearsal(capture, manifest)
        write_private(args.output, value)
        print("LOCAL_PROPOSAL_ONLY; no installation or activation; scoped objects:", len(manifest["objects"]))


if __name__ == "__main__":
    main()
