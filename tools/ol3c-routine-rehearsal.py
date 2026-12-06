#!/usr/bin/env python3
"""Prepare a private, rollback-only rehearsal for three reviewed language RPC shapes."""
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("ol3c_exact_catalog", ROOT / "ol3c-exact-catalog-review.py")
catalog = importlib.util.module_from_spec(spec)
spec.loader.exec_module(catalog)
require = catalog.require
exact = catalog.exact
dependency = catalog.dependency
digest = catalog.digest
literal = catalog.bound.scoped.literal

# Public-source names and argument contracts, not copied hosted definitions.
# A matching name alone never selects an overload.
TARGETS = {
    ("chinese_study_app_upsert_rating", "p_user_id uuid, p_word_id bigint, p_rating smallint"):
        ("public.chinese_study_app_upsert_rating(uuid,bigint,smallint)", True, True),
    ("chinese_study_app_get_progress", "p_user_id uuid"):
        ("public.chinese_study_app_get_progress(uuid)", True, True),
    ("burmese_merge_song_reviews", "p_rows jsonb"):
        ("public.burmese_merge_song_reviews(jsonb)", False, False),
}
PURPOSE = "routine-local-rehearsal-only"
ROLLBACK = "ROLLBACK;\n"


def sql_bool(value):
    require(type(value) is bool)
    return "true" if value else "false"


def text_hash(value):
    require(isinstance(value, str))
    return dependency.digest(value.encode("utf-8"))


def render(bundle, manifest):
    report = catalog.verify(bundle)
    exact(manifest, {"version", "purpose", "bundle_sha256", "objects"})
    require(type(manifest["version"]) is int and manifest["version"] == 1
            and manifest["purpose"] == PURPOSE and manifest["bundle_sha256"] == report["bundle_sha256"],
            "ROUTINE_REVIEW_BINDING_DIFFERS")
    require(isinstance(manifest["objects"], list) and manifest["objects"], "ROUTINE_SCOPE_REQUIRED")
    captured = {(r["name"], r["args"]): r for r in bundle["inventory"]["routines"] if r["schema"] == "public"}
    details = {(r["name"], r["args"]): r for r in bundle["details"]["routines"] if r["schema"] == "public"}
    seen, values = set(), []
    for selection in manifest["objects"]:
        exact(selection, {"name", "args", "classification", "service_path"})
        key = (selection["name"], selection["args"])
        require(all(isinstance(v, str) for v in key) and key in TARGETS and key not in seen,
                "ROUTINE_SIGNATURE_NOT_SUPPORTED")
        require(selection["classification"] == "trusted-only" and selection["service_path"] == "hold",
                "ROUTINE_DECISION_BOUNDARY_DIFFERS")
        seen.add(key)
        signature, definer, owner_arg = TARGETS[key]
        row, detail = captured.get(key), details.get(key)
        require(row is not None and detail is not None and row["kind"] == "f"
                and row["definer"] is definer and detail["language"] == "plpgsql"
                and row["authenticated_execute"] is True
                and isinstance(row["config"], list)
                and any(isinstance(v, str) and v.startswith("search_path=") for v in row["config"]),
                "ROUTINE_CAPTURE_NOT_SUPPORTED")
        # Only hashes of private owner/ACL text are emitted. The exact definition
        # is taken from the disposable database after its fingerprint is checked.
        acl = row["acl"]
        require(acl is None or isinstance(acl, str))
        values.append("(" + ",".join([
            literal(signature), literal(key[1]), literal(row["definition_sha256"]),
            literal(text_hash(row["owner"])), literal(text_hash(acl or "")),
            sql_bool(acl is None), sql_bool(definer), sql_bool(owner_arg),
            sql_bool(row["anon_execute"]), sql_bool(row["authenticated_execute"]),
            sql_bool(row["service_execute"]),
        ]) + ")")
    return """-- PRIVATE ROLLBACK-ONLY ROUTINE REHEARSAL; authorization=HOLD.
-- Not an installer. No approval, service compatibility, or hosted access claim.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $guard$ BEGIN
 IF current_database()<>'kg_ol3c_scoped_fixture' OR current_user<>'postgres'
 OR inet_server_addr() IS NOT NULL
 THEN RAISE EXCEPTION 'Disposable local fixture required'; END IF;
 IF to_regprocedure('kg_chart_shared_trust_private.is_trusted()') IS NULL
 OR to_regprocedure('auth.uid()') IS NULL
 THEN RAISE EXCEPTION 'Reviewed trust and identity fixture required'; END IF;
END $guard$;
CREATE TEMP TABLE ol3c_routine_scope(
 signature text PRIMARY KEY,args text,definition_hash text,owner_hash text,acl_hash text,
 null_acl boolean,definer boolean,owner_arg boolean,anon_access boolean,auth_access boolean,service_access boolean
) ON COMMIT DROP;
INSERT INTO ol3c_routine_scope VALUES
""" + ",\n".join(values) + """;
DO $rehearsal$
DECLARE
 target record;
 oid_value oid;
 original_body text;
 original_definition text;
 marker text;
 suffix text;
 header text;
 guard_body text;
 new_body text;
 attrs jsonb;
 after_attrs jsonb;
 saved_grants jsonb;
 after_grants jsonb;
BEGIN
 -- Check the entire explicit scope before applying the first correction.
 FOR target IN SELECT * FROM pg_temp.ol3c_routine_scope ORDER BY signature LOOP
  oid_value := to_regprocedure(target.signature);
  IF oid_value IS NULL OR NOT EXISTS(
   SELECT FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
   WHERE p.oid=oid_value AND p.prokind='f' AND l.lanname='plpgsql'
    AND p.prosecdef=target.definer AND pg_get_function_identity_arguments(p.oid)=target.args
    AND encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex')=target.definition_hash
    AND encode(sha256(convert_to(pg_get_userbyid(p.proowner),'UTF8')),'hex')=target.owner_hash
    AND (p.proacl IS NULL)=target.null_acl
    AND encode(sha256(convert_to(coalesce(p.proacl::text,''),'UTF8')),'hex')=target.acl_hash
    AND has_function_privilege('anon',p.oid,'EXECUTE')=target.anon_access
    AND has_function_privilege('authenticated',p.oid,'EXECUTE')=target.auth_access
    AND has_function_privilege('service_role',p.oid,'EXECUTE')=target.service_access
  ) THEN RAISE EXCEPTION 'Exact routine evidence differs'; END IF;
 END LOOP;
 RAISE NOTICE 'OL3C_ROUTINE_PREFLIGHT_PASS';
 FOR target IN SELECT * FROM pg_temp.ol3c_routine_scope ORDER BY signature LOOP
  oid_value := to_regprocedure(target.signature);
  SELECT p.prosrc,pg_get_functiondef(p.oid),to_jsonb(p)-'prosrc'-'proacl'
   INTO STRICT original_body,original_definition,attrs FROM pg_proc p WHERE p.oid=oid_value;
  -- Keep the original declaration/body, including its own exception handlers,
  -- in an inner block. The new outer guard runs before any declarations.
  IF original_body !~* '^[[:space:]]*(declare|begin)[[:space:]]'
     OR original_body !~* 'end[[:space:]]*;[[:space:]]*$'
  THEN RAISE EXCEPTION 'Original routine block needs manual review'; END IF;
  marker := substring(original_definition from E'\\nAS (\\\\$[a-zA-Z0-9_]*\\\\$)');
  IF marker IS NULL THEN RAISE EXCEPTION 'Routine definition delimiter needs review'; END IF;
  suffix := marker||original_body||marker||E'\\n';
  IF right(original_definition,length(suffix)) IS DISTINCT FROM suffix
  THEN RAISE EXCEPTION 'Routine definition boundary differs'; END IF;
  header := left(original_definition,length(original_definition)-length(suffix));
  IF right(header,3)<>'AS ' THEN RAISE EXCEPTION 'Routine definition header differs'; END IF;
  guard_body := E'BEGIN\\n IF NOT coalesce(kg_chart_shared_trust_private.is_trusted(),false)';
  IF target.owner_arg THEN
   guard_body := guard_body || ' OR p_user_id IS NULL OR auth.uid() IS DISTINCT FROM p_user_id';
  END IF;
  guard_body := guard_body || E' THEN RAISE EXCEPTION ''Trusted original-owner access required'' USING ERRCODE=''42501''; END IF;\\n';
  new_body := guard_body || original_body || E'\\nEND;\\n';
  SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]'::jsonb)
   INTO saved_grants FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   WHERE p.oid=oid_value AND a.grantee NOT IN(0,'anon'::regrole::oid);
  EXECUTE header || quote_literal(new_body);
  EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon',target.signature);
  SELECT to_jsonb(p)-'prosrc'-'proacl' INTO STRICT after_attrs FROM pg_proc p
   WHERE p.oid=oid_value AND p.prosrc=new_body;
  SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]'::jsonb)
   INTO after_grants FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   WHERE p.oid=oid_value AND a.grantee NOT IN(0,'anon'::regrole::oid);
  IF after_attrs IS DISTINCT FROM attrs OR after_grants IS DISTINCT FROM saved_grants
     OR has_function_privilege('anon',oid_value,'EXECUTE')
     OR has_function_privilege('authenticated',oid_value,'EXECUTE') IS DISTINCT FROM target.auth_access
     OR has_function_privilege('service_role',oid_value,'EXECUTE') IS DISTINCT FROM target.service_access
  THEN RAISE EXCEPTION 'Routine contract or incumbent grant needs separate review'; END IF;
 END LOOP;
END $rehearsal$;
SELECT 'OL3C_ROUTINE_LOCAL_GUARD_REHEARSAL_PASS';
ROLLBACK;
"""


def main():
    parser = dependency.PrivateArgumentParser(description=__doc__)
    parser.add_argument("--bundle", required=True, type=Path)
    parser.add_argument("--manifest", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    try:
        args = parser.parse_args()
        value = render(dependency.read_json(args.bundle), dependency.read_json(args.manifest))
        catalog.bound.write_private_sql(args.output, value)
        print("OL3C_ROUTINE_LOCAL_PROPOSAL_ONLY; authorization=HOLD; service_path=HOLD")
        return 0
    except (OSError, ValueError, KeyError, TypeError, RecursionError):
        print("OL3C_ROUTINE_PROPOSAL_REJECTED; authorization=HOLD")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
