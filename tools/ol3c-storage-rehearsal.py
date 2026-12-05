#!/usr/bin/env python3
"""Private exact-bound Storage metadata policy rehearsal; never a Storage installer."""
import importlib.util
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("ol3c_view_sequence", ROOT / "ol3c-view-sequence-rehearsal.py")
view_sequence = importlib.util.module_from_spec(spec)
spec.loader.exec_module(view_sequence)
catalog = view_sequence.catalog
require = catalog.require
exact = catalog.exact
PURPOSE = "storage-metadata-local-rehearsal-only"
ROLLBACK = "ROLLBACK;\n"
BUCKET = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}\Z")


def evidence(bundle):
    inv, detail = bundle["inventory"], bundle["details"]
    return {
        "storage_buckets": inv["storage_buckets"], "storage_tables": inv["storage_tables"],
        "policies": [p for p in inv["policies"] if p["schema"] == "storage"],
        "relations": [r for r in detail["relations"] if r["schema"] == "storage"],
        "roles": detail["roles"], "memberships": detail["memberships"],
        "api_role_memberships": inv["api_role_memberships"],
        "api_schema_usage": inv["api_schema_usage"], "default_acl": inv["default_acl"],
    }


def render(bundle, manifest):
    report = catalog.verify(bundle)
    exact(manifest, {"version", "purpose", "bundle_sha256", "service_path", "buckets"})
    require(type(manifest["version"]) is int and manifest["version"] == 1
            and manifest["purpose"] == PURPOSE
            and manifest["bundle_sha256"] == report["bundle_sha256"], "STORAGE_REVIEW_BINDING_DIFFERS")
    require(manifest["service_path"] == "hold", "STORAGE_SERVICE_REVIEW_HELD")
    expected = evidence(bundle)
    buckets = catalog.index_rows(expected["storage_buckets"], {"bucket", "public"}, ("bucket",))
    require(buckets and isinstance(manifest["buckets"], list) and manifest["buckets"], "STORAGE_BUCKET_SCOPE_REQUIRED")
    seen, public = set(), set()
    for row in manifest["buckets"]:
        exact(row, {"bucket", "classification"})
        name = row["bucket"]
        require(isinstance(name, str) and BUCKET.fullmatch(name) and name not in seen
                and (name,) in buckets, "STORAGE_BUCKET_SCOPE_DIFFERS")
        seen.add(name)
        require(type(buckets[(name,)]["public"]) is bool, "STORAGE_VISIBILITY_INVALID")
        classification = row["classification"]
        require(classification in ("trusted-only", "public-reference-read-only"), "BUCKET_CLASSIFICATION_HELD")
        # Never change a real or fictional bucket visibility flag to make this
        # rehearsal pass. Public bytes require a separately reviewed transition.
        require(buckets[(name,)]["public"] is (classification == "public-reference-read-only"),
                "STORAGE_BYTE_DELIVERY_TRANSITION_REQUIRED")
        if classification == "public-reference-read-only":
            public.add(name)
    require(seen == {key[0] for key in buckets}, "STORAGE_BUCKET_SCOPE_INCOMPLETE")

    relations = {r["name"]: r for r in expected["relations"]}
    require(set(relations) == {"objects", "buckets"}, "STORAGE_TABLE_SCOPE_DIFFERS")
    for row in relations.values():
        require(row["kind"] == "r" and row["rls"] is True and
                not any(c["acl"] is not None for c in row["columns"]), "STORAGE_TABLE_SHAPE_UNSUPPORTED")
    require(any(c["name"] == "bucket_id" and c["type"] == "text"
                for c in relations["objects"]["columns"]), "STORAGE_BUCKET_COLUMN_UNSUPPORTED")
    # This bounded contract intentionally leaves bucket management untouched.
    # Any existing bucket policy needs its own explicit semantics review.
    require(not any(p["relation"] == "buckets" for p in expected["policies"]), "BUCKET_MANAGEMENT_POLICY_REVIEW_REQUIRED")

    def sql_array(values):
        return "ARRAY[" + ",".join(catalog.bound.scoped.literal(v) for v in sorted(values)) + "]::text[]"
    known = "bucket_id = ANY(" + sql_array(seen) + ")"
    publicly_classified = "bucket_id = ANY(" + sql_array(public) + ")"
    trust = "(SELECT kg_chart_shared_trust_private.is_trusted())"
    write = "(" + known + ") AND " + trust
    read = "(" + known + ") AND ((" + publicly_classified + ") OR " + trust + ")"
    return """-- PRIVATE STORAGE METADATA LOCAL REHEARSAL ONLY; authorization=HOLD.
-- No byte delivery, bucket visibility change, deletion, upload or installer.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL standard_conforming_strings=on;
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
LOCK TABLE storage.buckets,storage.objects IN ACCESS EXCLUSIVE MODE;
CREATE TEMP TABLE ol3c_storage_actual ON COMMIT DROP AS
WITH packet AS (
 SELECT (""" + view_sequence.query("ol3c-shared-access-inventory.sql") + """) inv,
 (""" + view_sequence.query("ol3c-exact-catalog-details.sql") + """) details
)
SELECT jsonb_build_object(
 'storage_buckets',inv->'storage_buckets','storage_tables',inv->'storage_tables',
 'policies',(SELECT coalesce(jsonb_agg(p ORDER BY ord),'[]')
  FROM jsonb_array_elements(inv->'policies') WITH ORDINALITY x(p,ord) WHERE p->>'schema'='storage'),
 'relations',(SELECT coalesce(jsonb_agg(r ORDER BY ord),'[]')
  FROM jsonb_array_elements(details->'relations') WITH ORDINALITY x(r,ord) WHERE r->>'schema'='storage'),
 'roles',details->'roles','memberships',details->'memberships',
 'api_role_memberships',inv->'api_role_memberships','api_schema_usage',inv->'api_schema_usage',
 'default_acl',inv->'default_acl'
) evidence FROM packet;
DO $$ BEGIN
 IF (SELECT evidence FROM pg_temp.ol3c_storage_actual) IS DISTINCT FROM """ + view_sequence.encoded_json(expected) + """
 THEN RAISE EXCEPTION 'Exact Storage evidence differs'; END IF;
 IF EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='storage' AND c.relname IN('buckets','objects') AND
   (pg_has_role('anon',c.relowner,'MEMBER') OR pg_has_role('authenticated',c.relowner,'MEMBER')
    OR EXISTS(SELECT FROM pg_inherits i WHERE i.inhrelid=c.oid OR i.inhparent=c.oid)
    OR has_table_privilege('anon',c.oid,'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_table_privilege('authenticated',c.oid,'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('anon',c.oid,'REFERENCES')
    OR has_any_column_privilege('authenticated',c.oid,'REFERENCES')))
 THEN RAISE EXCEPTION 'Unsupported Storage bypass privilege or ownership'; END IF;
END $$;
SELECT 'OL3C_STORAGE_PREFLIGHT_PASS';
-- Keep every original grant and policy. Restrictive predicates can only narrow
-- existing access; they do not grant a missing trusted read or write.
CREATE POLICY ol3c_storage_anon_read ON storage.objects AS RESTRICTIVE FOR SELECT TO anon
 USING(""" + publicly_classified + """);
CREATE POLICY ol3c_storage_anon_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO anon WITH CHECK(false);
CREATE POLICY ol3c_storage_anon_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon USING(false) WITH CHECK(false);
CREATE POLICY ol3c_storage_anon_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO anon USING(false);
CREATE POLICY ol3c_storage_auth_read ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
 USING(""" + read + """);
CREATE POLICY ol3c_storage_auth_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(""" + write + """);
CREATE POLICY ol3c_storage_auth_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(""" + write + """) WITH CHECK(""" + write + """);
CREATE POLICY ol3c_storage_auth_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
 USING(""" + write + """);
SELECT 'OL3C_STORAGE_METADATA_LOCAL_REHEARSAL_PASS';
ROLLBACK;
"""


def main():
    parser = catalog.dependency.PrivateArgumentParser(description=__doc__)
    parser.add_argument("--bundle", required=True, type=Path)
    parser.add_argument("--manifest", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    try:
        args = parser.parse_args()
        sql = render(catalog.dependency.read_json(args.bundle), catalog.dependency.read_json(args.manifest))
        catalog.bound.write_private_sql(args.output, sql)
        print("OL3C_STORAGE_METADATA_LOCAL_PROPOSAL_ONLY; authorization=HOLD; byte_delivery=HOLD")
        return 0
    except (OSError, ValueError, TypeError, KeyError, RecursionError):
        print("OL3C_STORAGE_METADATA_PROPOSAL_REJECTED; authorization=HOLD")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
