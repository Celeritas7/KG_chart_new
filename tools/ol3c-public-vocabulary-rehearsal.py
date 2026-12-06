#!/usr/bin/env python3
"""Exact reviewed Burmese public download exception; disposable rollback only.

Composes with the existing view/sequence renderer to avoid overlapping
trusted-only and public policies on the Burmese view's underlying table.
Input rows are private, reviewed backup evidence. Never publish the manifest
or rendered SQL. This module does not connect to any database.
"""
from collections import Counter
import importlib.util
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("ol3c_views", ROOT / "ol3c-view-sequence-rehearsal.py")
views = importlib.util.module_from_spec(spec)
spec.loader.exec_module(views)
catalog = views.catalog
require = catalog.require
exact = catalog.exact
TABLE = "burmese_app_words"
PURPOSE = "burmese-reviewed-public-download-local-only"
COUNTS = {"kg_book": 285, "words": 148, "recipes": 161, "colloquial": 227}
FIELD_COUNT = 14
ROLLBACK = "ROLLBACK;\n"


def validate(bundle, manifest):
    report = catalog.verify(bundle)
    exact(manifest, {"version", "purpose", "bundle_sha256", "classification",
                     "columns", "rows", "rows_sha256"})
    require(type(manifest["version"]) is int and manifest["version"] == 1
            and manifest["purpose"] == PURPOSE
            and manifest["bundle_sha256"] == report["bundle_sha256"]
            and manifest["classification"] == "reviewed-nonpersonal-snapshot-only",
            "PUBLIC_REVIEW_BINDING_DIFFERS")
    detail = [r for r in bundle["details"]["relations"]
              if (r["schema"], r["name"]) == ("public", TABLE)]
    require(len(detail) == 1 and detail[0]["kind"] == "r" and detail[0]["rls"] is True,
            "PUBLIC_TABLE_SHAPE_UNSUPPORTED")
    cols = {c["name"]: c for c in detail[0]["columns"]}
    names = views.names(manifest["columns"])
    require(names == set(cols) and len(names) == FIELD_COUNT
            and {"id", "source", "burmese_word"} <= names
            and not any(c["acl"] is not None for c in cols.values()),
            "PUBLIC_EXACT_PROJECTION_DIFFERS")
    require(cols["id"]["type"] in {"smallint", "integer", "bigint", "uuid", "text"}
            and cols["id"]["not_null"] is True
            and any(c["validated"] is True and
                    re.fullmatch(r'PRIMARY KEY \(("?id"?)\)', c["definition"]) is not None
                    for c in detail[0]["constraints"]),
            "PUBLIC_ID_CONTRACT_UNSUPPORTED")
    require(isinstance(manifest["rows"], list) and len(manifest["rows"]) == sum(COUNTS.values())
            and manifest["rows_sha256"] == catalog.digest(manifest["rows"]),
            "PUBLIC_REVIEWED_ROW_BYTES_DIFFER")
    ids, counts = set(), Counter()
    for row in manifest["rows"]:
        exact(row, names)
        ident = row["id"]
        require((type(ident) is int or isinstance(ident, str) and bool(ident))
                and str(ident) not in ids and isinstance(row["source"], str)
                and row["source"] in COUNTS and isinstance(row["burmese_word"], str),
                "PUBLIC_REVIEWED_ROW_INVALID")
        ids.add(str(ident))
        counts[row["source"]] += 1
    require(dict(counts) == COUNTS, "PUBLIC_REVIEWED_SOURCE_COUNTS_DIFFER")
    return sorted(names)


def render(bundle, view_manifest, publication):
    columns = validate(bundle, publication)
    require(TABLE in view_manifest.get("tables", []),
            "PUBLIC_TABLE_MUST_SHARE_VIEW_TRANSACTION")
    # First run the reviewed view/sequence correction in full, including
    # its locked original-evidence and all-role privilege checks. Only its
    # newly created anonymous closure on this exact table is replaced below.
    prior = views.render(bundle, view_manifest)
    require(prior.endswith(ROLLBACK) and
            catalog.bound._transaction_boundary_matches(prior),
            "PUBLIC_COMBINED_TRANSACTION_DIFFERS")
    projection = ",".join(views.scoped.ident(c) for c in columns)
    expected = views.encoded_json(publication["rows"])
    source_counts = views.encoded_json(COUNTS)
    sql = prior[:-len(ROLLBACK)] + r"""
-- The original table is already locked and exact-bound by the view component.
-- New private snapshot objects are created in this same rollback transaction.
SET LOCAL TimeZone='UTC';
SET LOCAL DateStyle='ISO,YMD';
SET LOCAL IntervalStyle='iso_8601';
SET LOCAL bytea_output='hex';
DO $$ BEGIN
 IF pg_has_role('authenticated','anon','MEMBER')
 OR pg_has_role('anon','authenticated','MEMBER')
 OR pg_has_role('service_role','anon','MEMBER')
 OR NOT has_schema_privilege('anon','public','USAGE')
 THEN RAISE EXCEPTION 'Unsupported public pack role topology'; END IF;
END $$;
CREATE SCHEMA kg_chart_public_reference_private;
REVOKE ALL ON SCHEMA kg_chart_public_reference_private FROM PUBLIC,anon,authenticated,service_role;
-- Normalize reviewed JSON through the exact captured table row type. No
-- original application row is inserted, updated, deleted or re-keyed.
CREATE TABLE kg_chart_public_reference_private.burmese_reviewed AS
 SELECT x.id, x.source::text AS source, to_jsonb(x) AS row_data
 FROM jsonb_populate_recordset(NULL::public.burmese_app_words, """ + expected + r""") x;
ALTER TABLE kg_chart_public_reference_private.burmese_reviewed ADD PRIMARY KEY(id);
ALTER TABLE kg_chart_public_reference_private.burmese_reviewed ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE kg_chart_public_reference_private.burmese_reviewed FROM PUBLIC,anon,authenticated,service_role;
DO $$ BEGIN
 IF (SELECT jsonb_object_agg(source,n) FROM
      (SELECT source,count(*) n FROM kg_chart_public_reference_private.burmese_reviewed GROUP BY source) counts)
      IS DISTINCT FROM """ + source_counts + r"""
 OR (SELECT count(*) FROM public.burmese_app_words)<>822
 OR EXISTS(SELECT FROM kg_chart_public_reference_private.burmese_reviewed a
     LEFT JOIN public.burmese_app_words w ON w.id=a.id
     WHERE w.id IS NULL OR to_jsonb(w) IS DISTINCT FROM a.row_data)
 OR EXISTS(SELECT FROM public.burmese_app_words w
     WHERE w.source::text IN ('kg_book','words','recipes','colloquial')
     AND NOT EXISTS(SELECT FROM kg_chart_public_reference_private.burmese_reviewed a WHERE a.id=w.id))
 THEN RAISE EXCEPTION 'Reviewed public reference snapshot differs'; END IF;
END $$;
-- STABLE shares the statement snapshot. Return only already-reviewed IDs.
-- Withhold a whole source when any released row disappears or changes.
-- Added rows, or an added column (even NULL), cannot be newly published.
-- Each of the four current sources fits in a single 400-row request.
CREATE FUNCTION kg_chart_public_reference_private.visible_burmese_ids()
RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog SET TimeZone='UTC' SET DateStyle='ISO,YMD'
SET IntervalStyle='iso_8601' SET bytea_output='hex' AS $fn$
 WITH incomplete AS MATERIALIZED (
   SELECT DISTINCT a.source
   FROM kg_chart_public_reference_private.burmese_reviewed a
   LEFT JOIN public.burmese_app_words w ON w.id=a.id
   WHERE w.id IS NULL OR to_jsonb(w) IS DISTINCT FROM a.row_data
 )
 SELECT a.id::text FROM kg_chart_public_reference_private.burmese_reviewed a
 WHERE NOT EXISTS(SELECT FROM incomplete i WHERE i.source=a.source);
$fn$;
REVOKE ALL ON FUNCTION kg_chart_public_reference_private.visible_burmese_ids() FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA kg_chart_public_reference_private TO anon;
GRANT EXECUTE ON FUNCTION kg_chart_public_reference_private.visible_burmese_ids() TO anon;
CREATE TEMP TABLE ol3c_public_preserve_columns ON COMMIT DROP AS
 SELECT r.oid role_oid,a.attnum,
 has_column_privilege(r.oid,a.attrelid,a.attnum,'SELECT') allowed
 FROM pg_roles r CROSS JOIN pg_attribute a
 WHERE r.rolname<>'anon' AND a.attrelid='public.burmese_app_words'::regclass
 AND a.attnum>0 AND NOT a.attisdropped;
DROP POLICY ol3c_anonymous_client_closed ON public.burmese_app_words;
CREATE POLICY ol3c_reviewed_reference_read ON public.burmese_app_words
 AS PERMISSIVE FOR SELECT TO anon USING(true);
CREATE POLICY ol3c_reviewed_reference_limit ON public.burmese_app_words
 AS RESTRICTIVE FOR SELECT TO anon USING(
 id::text IN (SELECT kg_chart_public_reference_private.visible_burmese_ids()));
CREATE POLICY ol3c_reference_insert_closed ON public.burmese_app_words
 AS RESTRICTIVE FOR INSERT TO anon WITH CHECK(false);
CREATE POLICY ol3c_reference_update_closed ON public.burmese_app_words
 AS RESTRICTIVE FOR UPDATE TO anon USING(false) WITH CHECK(false);
CREATE POLICY ol3c_reference_delete_closed ON public.burmese_app_words
 AS RESTRICTIVE FOR DELETE TO anon USING(false);
GRANT SELECT (""" + projection + r""") ON public.burmese_app_words TO anon;
DO $$ BEGIN
 IF has_table_privilege('anon','public.burmese_app_words','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
 OR has_any_column_privilege('anon','public.burmese_app_words','INSERT,UPDATE,REFERENCES')
 OR EXISTS(SELECT FROM pg_attribute a WHERE a.attrelid='public.burmese_app_words'::regclass
  AND a.attnum>0 AND NOT a.attisdropped
  AND NOT has_column_privilege('anon',a.attrelid,a.attnum,'SELECT'))
 OR EXISTS(SELECT FROM pg_temp.ol3c_public_preserve_columns p
  WHERE p.allowed IS DISTINCT FROM has_column_privilege(p.role_oid,'public.burmese_app_words'::regclass,p.attnum,'SELECT'))
 OR EXISTS(SELECT FROM pg_roles r WHERE r.rolname IN('anon','authenticated','service_role')
   AND (has_table_privilege(r.oid,'kg_chart_public_reference_private.burmese_reviewed','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     OR has_any_column_privilege(r.oid,'kg_chart_public_reference_private.burmese_reviewed','SELECT,INSERT,UPDATE,REFERENCES')))
 OR has_schema_privilege('anon','kg_chart_public_reference_private','CREATE')
 OR has_schema_privilege('authenticated','kg_chart_public_reference_private','USAGE')
 OR has_schema_privilege('service_role','kg_chart_public_reference_private','USAGE')
 THEN RAISE EXCEPTION 'Public reference privilege boundary differs'; END IF;
END $$;
-- Exercise the original SELECT * contract as anon; not a PostgREST proof.
SET LOCAL ROLE anon;
DO $$ BEGIN
 IF (SELECT jsonb_object_agg(source,n) FROM
      (SELECT source,count(*) n FROM public.burmese_app_words GROUP BY source) counts)
      IS DISTINCT FROM """ + source_counts + r"""
 OR (SELECT count(to_jsonb(w)) FROM public.burmese_app_words w)<>821
 THEN RAISE EXCEPTION 'Anonymous reviewed pack delivery differs'; END IF;
END $$;
RESET ROLE;
SELECT 'OL3C_REVIEWED_BURMESE_PUBLIC_DOWNLOAD_LOCAL_PASS';
ROLLBACK;
"""
    require(catalog.bound._transaction_boundary_matches(sql),
            "PUBLIC_COMBINED_TRANSACTION_DIFFERS")
    return sql


def main():
    parser = catalog.dependency.PrivateArgumentParser(description=__doc__)
    parser.add_argument("--bundle", required=True, type=Path)
    parser.add_argument("--view-manifest", required=True, type=Path)
    parser.add_argument("--publication", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    try:
        args = parser.parse_args()
        read = catalog.dependency.read_json
        sql = render(read(args.bundle), read(args.view_manifest), read(args.publication))
        catalog.bound.write_private_sql(args.output, sql)
        print("OL3C_REVIEWED_PUBLIC_DOWNLOAD_LOCAL_ONLY; authorization=HOLD")
        return 0
    except (OSError, ValueError, TypeError, KeyError, RecursionError, StopIteration):
        print("OL3C_REVIEWED_PUBLIC_DOWNLOAD_HELD; authorization=HOLD")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
