#!/usr/bin/env python3
"""Exact-bound view and owned-sequence correction, disposable rehearsal only."""
import base64
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("ol3c_exact_catalog", ROOT / "ol3c-exact-catalog-review.py")
catalog = importlib.util.module_from_spec(spec)
spec.loader.exec_module(catalog)
require = catalog.require
exact = catalog.exact
scoped = catalog.bound.scoped
PURPOSE = "view-sequence-local-rehearsal-only"
ROLLBACK = "ROLLBACK;\n"
# These are source-documented read paths. The actual dependency set is checked
# against the captured catalog, not guessed from the view name.
VIEWS = {"japanese_v_vocabulary_full", "japanese_v_words_per_day", "burmese_app_v_consonant_summary"}


def names(values):
    require(isinstance(values, list) and all(isinstance(v, str) for v in values)
            and len(values) == len(set(values)), "EXPLICIT_UNIQUE_SCOPE_REQUIRED")
    for v in values:
        scoped.ident(v)
    return set(values)


def query(filename):
    value = (ROOT / filename).read_text(encoding="utf-8").strip()
    require(value.endswith(";"), "CAPTURE_QUERY_BOUNDARY_CHANGED")
    return value[:-1]


def encoded_json(value):
    # Private JSON is data, never executable SQL. Base64 is only SQL-literal
    # transport, not encryption. The output must remain private.
    encoded = base64.b64encode(json.dumps(value, ensure_ascii=False, sort_keys=True,
                                         allow_nan=False).encode("utf-8")).decode("ascii")
    return "convert_from(decode('" + encoded + "','base64'),'UTF8')::jsonb"


def selected_evidence(bundle, selected):
    inv, details = bundle["inventory"], bundle["details"]
    return {
        "relations": [r for r in inv["relations"] if r["schema"] == "public" and r["name"] in selected],
        "details": [r for r in details["relations"] if r["schema"] == "public" and r["name"] in selected],
        "policies": [r for r in inv["policies"] if r["schema"] == "public" and r["relation"] in selected],
        "view_dependencies": [r for r in inv["view_dependencies"] if r["schema"] == "public" and r["view_name"] in selected],
        "sequence_dependencies": [r for r in inv["sequence_dependencies"] if r["sequence_name"] in selected
                                  or (r["table_schema"] == "public" and r["table_name"] in selected)],
        "api_role_memberships": inv["api_role_memberships"],
        "api_schema_usage": inv["api_schema_usage"],
        "roles": details["roles"], "memberships": details["memberships"],
    }


def render(bundle, manifest):
    review = catalog.verify(bundle)
    exact(manifest, {"version", "purpose", "bundle_sha256", "classification", "service_path",
                     "views", "tables", "sequences"})
    require(type(manifest["version"]) is int and manifest["version"] == 1 and manifest["purpose"] == PURPOSE
            and manifest["bundle_sha256"] == review["bundle_sha256"], "REVIEW_BINDING_DIFFERS")
    require(manifest["classification"] == "trusted-only" and manifest["service_path"] == "hold",
            "OWNER_AND_SERVICE_DECISIONS_HELD")
    views, tables, sequences = (names(manifest[k]) for k in ("views", "tables", "sequences"))
    require(bool(views) and views <= VIEWS and bool(tables) and not (views & tables or views & sequences or tables & sequences),
            "VIEW_SCOPE_UNSUPPORTED")
    selected = views | tables | sequences
    inv = bundle["inventory"]
    relation = {r["name"]: r for r in inv["relations"] if r["schema"] == "public"}
    detail = {r["name"]: r for r in bundle["details"]["relations"] if r["schema"] == "public"}
    require(selected <= set(relation) and selected <= set(detail), "TARGET_NOT_CAPTURED")
    access = lambda name, role: next(a["privileges"] for a in relation[name]["effective_access"] if a["role"] == role)
    reached = set()
    for name in views:
        row, desc = relation[name], detail[name]
        require(row["kind"] == "v" and not row["column_acls"] and "SELECT" in access(name, "authenticated")
                and not desc["triggers"], "VIEW_SHAPE_UNSUPPORTED")
        require(not any(e["referenced_catalog"] == "pg_proc" for e in desc["dependencies"]),
                "VIEW_ROUTINE_DEPENDENCY_REQUIRES_REVIEW")
        deps = [d for d in inv["view_dependencies"] if d["schema"] == "public" and d["view_name"] == name]
        require(bool(deps) and all(d["referenced_schema"] == "public" for d in deps), "VIEW_DEPENDENCY_SCOPE_DIFFERS")
        reached.update(d["referenced_relation"] for d in deps)
    require(reached == tables, "VIEW_TABLE_SCOPE_DIFFERS")
    for name in tables:
        row = relation[name]
        require(row["kind"] == "r" and row["rls"] is True and not row["column_acls"]
                and "SELECT" in access(name, "authenticated"), "BASE_TABLE_REQUIRES_REVIEW")
    links = [d for d in inv["sequence_dependencies"] if d["table_schema"] == "public" and d["table_name"] in tables]
    require(len(links) == len(sequences) and {d["sequence_name"] for d in links} == sequences,
            "OWNED_SEQUENCE_SCOPE_DIFFERS")
    seq_rows = []
    for link in links:
        name, table, column = (link[k] for k in ("sequence_name", "table_name", "column_name"))
        scoped.ident(column)
        row = relation[name]
        require(row["kind"] == "S" and detail[name]["sequence_parameters"] is not None
                and not row["column_acls"], "SEQUENCE_SHAPE_UNSUPPORTED")
        cols = [c for c in detail[table]["columns"] if c["name"] == column]
        require(len(cols) == 1, "SEQUENCE_COLUMN_NOT_CAPTURED")
        col = cols[0]
        serial = link["dependency_type"] == "a" and col["identity"] == "" and isinstance(col["default"], str)
        identity = link["dependency_type"] == "i" and col["identity"] in ("a", "d") and col["default"] is None
        require(serial or identity, "SEQUENCE_GENERATION_CONTRACT_UNSUPPORTED")
        if serial:
            require("USAGE" in access(name, "authenticated"), "SERIAL_USAGE_NOT_CAPTURED")
        seq_rows.append((name, table, column, "serial" if serial else "identity"))
    def sql_array(values):
        return "ARRAY[" + ",".join(scoped.literal(v) for v in sorted(values)) + "]::text[]"
    def qualified(name):
        return "public." + scoped.ident(name)

    expected = selected_evidence(bundle, selected)
    # Recompute the exact metadata inside the guarded transaction. The entire
    # selected view/base/sequence evidence and relevant role topology must match.
    # The unrelated catalog definitions are not copied into the rendered SQL.
    sql = ["""-- PRIVATE LOCAL REHEARSAL ONLY; authorization=HOLD; service_path=HOLD.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL statement_timeout='60s';
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF current_database()<>'kg_ol3c_scoped_fixture' OR current_user<>'postgres'
 OR inet_server_addr() IS NOT NULL
 THEN RAISE EXCEPTION 'Disposable local fixture required'; END IF;
 IF to_regprocedure('kg_chart_shared_trust_private.is_trusted()') IS NULL
 OR EXISTS(SELECT FROM pg_roles WHERE rolname IN('anon','authenticated') AND (rolsuper OR rolbypassrls))
 OR pg_has_role('anon','service_role','MEMBER') OR pg_has_role('authenticated','service_role','MEMBER')
 THEN RAISE EXCEPTION 'Reviewed trust fixture or role boundary missing'; END IF;
END $$;
"""]
    sql.append("LOCK TABLE " + ", ".join(qualified(n) for n in sorted(tables | views)) + " IN ACCESS EXCLUSIVE MODE;\n")
    sql.append("CREATE TEMP TABLE ol3c_vs_scope ON COMMIT DROP AS SELECT unnest(" + sql_array(selected) + ") name;\n")
    sql.append("CREATE TEMP TABLE ol3c_vs_views ON COMMIT DROP AS SELECT unnest(" + sql_array(views) + ") name;\n")
    sql.append("CREATE TEMP TABLE ol3c_vs_tables ON COMMIT DROP AS SELECT unnest(" + sql_array(tables) + ") name;\n")
    sql.append("CREATE TEMP TABLE ol3c_vs_seq(name text PRIMARY KEY, parent text, col text, generation text) ON COMMIT DROP;\n")
    if seq_rows:
        sql.append("INSERT INTO ol3c_vs_seq VALUES\n" +
                   ",\n".join("(" + ",".join(scoped.literal(v) for v in row) + ")" for row in sorted(seq_rows)) + ";\n")
    sql.append("""CREATE TEMP TABLE ol3c_vs_actual ON COMMIT DROP AS
WITH packet AS (
 SELECT (""" + query("ol3c-shared-access-inventory.sql") + """) inv,
 (""" + query("ol3c-exact-catalog-details.sql") + """) details
)
SELECT jsonb_build_object(
 'relations',(SELECT coalesce(jsonb_agg(r ORDER BY ord),'[]') FROM jsonb_array_elements(inv->'relations') WITH ORDINALITY x(r,ord)
    WHERE r->>'schema'='public' AND r->>'name' IN(SELECT name FROM pg_temp.ol3c_vs_scope)),
 'details',(SELECT coalesce(jsonb_agg(r ORDER BY ord),'[]') FROM jsonb_array_elements(details->'relations') WITH ORDINALITY x(r,ord)
    WHERE r->>'schema'='public' AND r->>'name' IN(SELECT name FROM pg_temp.ol3c_vs_scope)),
 'policies',(SELECT coalesce(jsonb_agg(r ORDER BY ord),'[]') FROM jsonb_array_elements(inv->'policies') WITH ORDINALITY x(r,ord)
    WHERE r->>'schema'='public' AND r->>'relation' IN(SELECT name FROM pg_temp.ol3c_vs_scope)),
 'view_dependencies',(SELECT coalesce(jsonb_agg(r ORDER BY ord),'[]') FROM jsonb_array_elements(inv->'view_dependencies') WITH ORDINALITY x(r,ord)
    WHERE r->>'schema'='public' AND r->>'view_name' IN(SELECT name FROM pg_temp.ol3c_vs_scope)),
 'sequence_dependencies',(SELECT coalesce(jsonb_agg(r ORDER BY ord),'[]') FROM jsonb_array_elements(inv->'sequence_dependencies') WITH ORDINALITY x(r,ord)
    WHERE r->>'sequence_name' IN(SELECT name FROM pg_temp.ol3c_vs_scope)
       OR (r->>'table_schema'='public' AND r->>'table_name' IN(SELECT name FROM pg_temp.ol3c_vs_scope))),
 'api_role_memberships',inv->'api_role_memberships','api_schema_usage',inv->'api_schema_usage',
 'roles',details->'roles','memberships',details->'memberships'
) evidence FROM packet;
DO $$ BEGIN
 IF (SELECT evidence FROM pg_temp.ol3c_vs_actual) IS DISTINCT FROM """ + encoded_json(expected) + """
 THEN RAISE EXCEPTION 'Exact view or sequence evidence differs'; END IF;
 IF EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   JOIN pg_temp.ol3c_vs_scope s ON s.name=c.relname
   WHERE n.nspname='public' AND
   (pg_has_role('anon',c.relowner,'MEMBER') OR pg_has_role('authenticated',c.relowner,'MEMBER')
    OR EXISTS(SELECT FROM pg_inherits i WHERE i.inhrelid=c.oid OR i.inhparent=c.oid)))
 THEN RAISE EXCEPTION 'Unsupported inherited or client-owned object'; END IF;
 -- A serial default must reference its own sequence, exactly once across
 -- catalog defaults. An identity sequence must not be reused as a default.
 IF EXISTS(
  SELECT FROM pg_temp.ol3c_vs_seq s
  JOIN pg_class c ON c.oid=to_regclass('public.'||quote_ident(s.parent))
  JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname=s.col
  WHERE to_regclass(pg_get_serial_sequence('public.'||quote_ident(s.parent),s.col))
           IS DISTINCT FROM to_regclass('public.'||quote_ident(s.name))
   OR (s.generation='serial' AND NOT EXISTS(
       SELECT FROM pg_attrdef ad JOIN pg_depend d ON d.classid='pg_attrdef'::regclass AND d.objid=ad.oid
       WHERE ad.adrelid=c.oid AND ad.adnum=a.attnum AND d.refclassid='pg_class'::regclass
       AND d.refobjid=to_regclass('public.'||quote_ident(s.name))))
   OR EXISTS(SELECT FROM pg_attrdef ad JOIN pg_depend d ON d.classid='pg_attrdef'::regclass AND d.objid=ad.oid
       WHERE d.refclassid='pg_class'::regclass AND d.refobjid=to_regclass('public.'||quote_ident(s.name))
       AND (s.generation='identity' OR ad.adrelid<>c.oid OR ad.adnum<>a.attnum))
 ) THEN RAISE EXCEPTION 'Owned sequence has an unsupported default dependency'; END IF;
END $$;
SELECT 'OL3C_VIEW_SEQUENCE_PREFLIGHT_PASS';
-- Preserve all other effective privileges, and the client's required subset.
CREATE TEMP TABLE ol3c_vs_preserve ON COMMIT DROP AS
SELECT s.name,r.oid role_oid,priv,
 CASE WHEN c.relkind='S' THEN has_sequence_privilege(r.oid,c.oid,priv)
      ELSE has_table_privilege(r.oid,c.oid,priv) END allowed
FROM pg_temp.ol3c_vs_scope s JOIN pg_class c ON c.oid=to_regclass('public.'||quote_ident(s.name))
CROSS JOIN pg_roles r
CROSS JOIN LATERAL unnest(CASE WHEN c.relkind='S' THEN ARRAY['USAGE','SELECT','UPDATE']
    ELSE ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] END) priv
WHERE r.rolname NOT IN('anon','authenticated') OR
 (r.rolname='authenticated' AND ((s.name IN(SELECT name FROM pg_temp.ol3c_vs_tables) AND priv IN('SELECT','INSERT','UPDATE','DELETE'))
 OR (s.name IN(SELECT name FROM pg_temp.ol3c_vs_views) AND priv='SELECT')
 OR (s.name IN(SELECT name FROM pg_temp.ol3c_vs_seq WHERE generation='serial') AND priv='USAGE')));
""")
    for name in sorted(tables):
        t = qualified(name)
        sql += ["REVOKE ALL PRIVILEGES ON TABLE " + t + " FROM PUBLIC,anon;\n",
                "REVOKE TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE " + t + " FROM authenticated;\n",
                "CREATE POLICY ol3c_trusted_client_gate ON " + t +
                " AS RESTRICTIVE FOR ALL TO authenticated USING((SELECT kg_chart_shared_trust_private.is_trusted()))"
                " WITH CHECK((SELECT kg_chart_shared_trust_private.is_trusted()));\n",
                "CREATE POLICY ol3c_anonymous_client_closed ON " + t +
                " AS RESTRICTIVE FOR ALL TO anon USING(false) WITH CHECK(false);\n"]
    for name in sorted(views):
        t = qualified(name)
        sql += ["ALTER VIEW " + t + " SET (security_invoker=true);\n",
                "REVOKE ALL PRIVILEGES ON TABLE " + t + " FROM PUBLIC,anon;\n",
                "REVOKE INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLE " + t + " FROM authenticated;\n"]
    for name, _, _, generation in sorted(seq_rows):
        t = qualified(name)
        sql += ["REVOKE ALL PRIVILEGES ON SEQUENCE " + t + " FROM PUBLIC,anon;\n",
                ("REVOKE SELECT,UPDATE" if generation == "serial" else "REVOKE ALL PRIVILEGES") +
                " ON SEQUENCE " + t + " FROM authenticated;\n"]
    sql.append("""DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_temp.ol3c_vs_preserve p
 JOIN pg_class c ON c.oid=to_regclass('public.'||quote_ident(p.name))
 WHERE (CASE WHEN c.relkind='S' THEN has_sequence_privilege(p.role_oid,c.oid,p.priv)
    ELSE has_table_privilege(p.role_oid,c.oid,p.priv) END) IS DISTINCT FROM p.allowed)
 THEN RAISE EXCEPTION 'Incumbent effective grant differs'; END IF;
 IF EXISTS(SELECT FROM pg_temp.ol3c_vs_scope s
 JOIN pg_class c ON c.oid=to_regclass('public.'||quote_ident(s.name))
 WHERE CASE WHEN c.relkind='S' THEN
    has_sequence_privilege('anon',c.oid,'USAGE,SELECT,UPDATE') OR
    has_sequence_privilege('authenticated',c.oid,CASE WHEN s.name IN(SELECT name FROM pg_temp.ol3c_vs_seq WHERE generation='serial')
      THEN 'SELECT,UPDATE' ELSE 'USAGE,SELECT,UPDATE' END)
 ELSE has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
   OR has_any_column_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
   OR has_table_privilege('authenticated',c.oid,CASE WHEN c.relkind='v'
      THEN 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN' ELSE 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN' END)
   OR has_any_column_privilege('authenticated',c.oid,'REFERENCES')
 END)
 THEN RAISE EXCEPTION 'Residual client privilege'; END IF;
END $$;
SELECT 'OL3C_VIEW_SEQUENCE_LOCAL_REHEARSAL_PASS';
ROLLBACK;
""")
    return "".join(sql)


def main():
    parser = catalog.dependency.PrivateArgumentParser(description=__doc__)
    parser.add_argument("--bundle", required=True, type=Path)
    parser.add_argument("--manifest", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    try:
        args = parser.parse_args()
        sql = render(catalog.dependency.read_json(args.bundle), catalog.dependency.read_json(args.manifest))
        catalog.bound.write_private_sql(args.output, sql)
        print("OL3C_VIEW_SEQUENCE_LOCAL_PROPOSAL_ONLY; authorization=HOLD; service_path=HOLD")
        return 0
    except (OSError, ValueError, TypeError, KeyError, RecursionError, StopIteration):
        print("OL3C_VIEW_SEQUENCE_PROPOSAL_REJECTED; authorization=HOLD")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
