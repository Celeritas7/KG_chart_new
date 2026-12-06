#!/usr/bin/env python3
"""Exercise exact-bound RPC correction on fictional data in disposable PostgreSQL."""
from copy import deepcopy
import importlib.util
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("existing_fixture", HERE / "ol3c-scoped-table-rehearsal.py")
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)
tool = fixture.load_tool("ol3c-routine-rehearsal")
require = fixture.require
A = "10000000-0000-4000-8000-000000000001"
B = "10000000-0000-4000-8000-000000000002"

FIXTURE = """
DO $$ BEGIN
 IF current_database()<>'kg_ol3c_scoped_fixture' OR current_user<>'postgres'
 OR inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'Disposable local fixture required'; END IF;
END $$;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon,authenticated,service_role;
CREATE TABLE public.fixture_rpc_ratings(user_id uuid,word_id bigint,rating smallint,times_studied int NOT NULL,
 PRIMARY KEY(user_id,word_id));
CREATE TABLE public.fixture_rpc_song_state(user_id uuid,word_id text,due_at timestamptz,updated_at timestamptz,
 PRIMARY KEY(user_id,word_id));
INSERT INTO public.fixture_rpc_ratings VALUES('10000000-0000-4000-8000-000000000001',1,2,3),
 ('10000000-0000-4000-8000-000000000002',1,5,7);
INSERT INTO public.fixture_rpc_song_state VALUES('10000000-0000-4000-8000-000000000001','one','2026-01-01','2026-01-01');
ALTER TABLE public.fixture_rpc_ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fixture_rpc_song_state ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_song_owner ON public.fixture_rpc_song_state TO authenticated
 USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());
GRANT SELECT,INSERT,UPDATE ON public.fixture_rpc_song_state TO authenticated;
-- Fictional bodies model the existing argument and result contracts. They are
-- not a copy of production definitions or a new production schema.
CREATE FUNCTION public.chinese_study_app_upsert_rating(p_user_id uuid,p_word_id bigint,p_rating smallint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 INSERT INTO public.fixture_rpc_ratings VALUES(p_user_id,p_word_id,p_rating,1)
 ON CONFLICT(user_id,word_id) DO UPDATE SET rating=excluded.rating,
  times_studied=fixture_rpc_ratings.times_studied+1;
EXCEPTION WHEN insufficient_privilege THEN
 RETURN;
END;
$$;
CREATE FUNCTION public.chinese_study_app_get_progress(p_user_id uuid)
RETURNS TABLE(source_key text,source_label text,total_words bigint,rated_words bigint,
 rating_0 bigint,rating_1 bigint,rating_2 bigint,rating_3 bigint,rating_4 bigint,rating_5 bigint,tone_rule_count bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE original_owner uuid := p_user_id;
BEGIN
 RETURN QUERY SELECT 'fictional'::text,'fictional'::text,count(*),count(*) FILTER(WHERE r.rating>0),
  count(*) FILTER(WHERE r.rating=0),count(*) FILTER(WHERE r.rating=1),
  count(*) FILTER(WHERE r.rating=2),count(*) FILTER(WHERE r.rating=3),
  count(*) FILTER(WHERE r.rating=4),count(*) FILTER(WHERE r.rating=5),0::bigint
  FROM public.fixture_rpc_ratings r WHERE r.user_id=original_owner;
END;
$$;
CREATE FUNCTION public.burmese_merge_song_reviews(p_rows jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Login required'; END IF;
 INSERT INTO public.fixture_rpc_song_state(user_id,word_id,due_at,updated_at)
 SELECT auth.uid(),r.word_id,r.due_at,r.updated_at FROM jsonb_to_recordset(p_rows)
 AS r(word_id text,due_at timestamptz,updated_at timestamptz)
 ON CONFLICT(user_id,word_id) DO UPDATE SET due_at=excluded.due_at,updated_at=excluded.updated_at
 WHERE excluded.updated_at>fixture_rpc_song_state.updated_at;
END;
$$;
CREATE FUNCTION public.chinese_study_app_get_progress(p_user_id text)
RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT 'unselected fictional overload'::text $$;
GRANT EXECUTE ON FUNCTION public.chinese_study_app_upsert_rating(uuid,bigint,smallint),
 public.chinese_study_app_get_progress(uuid),public.burmese_merge_song_reviews(jsonb) TO authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.burmese_merge_song_reviews(jsonb) FROM PUBLIC,anon;
"""
SNAPSHOT = """
SET search_path=pg_catalog;
SELECT jsonb_build_object(
 'rows',(SELECT jsonb_agg(to_jsonb(r) ORDER BY user_id,word_id) FROM public.fixture_rpc_ratings r),
 'songs',(SELECT jsonb_agg(to_jsonb(r) ORDER BY user_id,word_id) FROM public.fixture_rpc_song_state r),
 'functions',(SELECT jsonb_agg(jsonb_build_object('oid',p.oid,'definition',pg_get_functiondef(p.oid),
 'acl',p.proacl::text,'owner',p.proowner) ORDER BY p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname IN('chinese_study_app_upsert_rating','chinese_study_app_get_progress','burmese_merge_song_reviews')));
"""
ASSERTIONS = """
SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
SELECT set_config('fixture.trusted','yes',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 PERFORM public.chinese_study_app_upsert_rating(auth.uid(),1::bigint,4::smallint);
 IF (SELECT rating_4 FROM public.chinese_study_app_get_progress(auth.uid()))<>1 THEN
 RAISE EXCEPTION 'Original progress return contract failed'; END IF;
 PERFORM public.burmese_merge_song_reviews('[{"word_id":"one","due_at":"2026-02-01","updated_at":"2026-02-01"}]');
 PERFORM public.burmese_merge_song_reviews('[{"word_id":"one","due_at":"2025-01-01","updated_at":"2025-01-01"}]');
 IF (SELECT due_at FROM public.fixture_rpc_song_state WHERE word_id='one') IS DISTINCT FROM '2026-02-01'::timestamptz
 THEN RAISE EXCEPTION 'Original newer-wins behavior changed'; END IF;
 BEGIN
  PERFORM public.chinese_study_app_upsert_rating('10000000-0000-4000-8000-000000000002',1::bigint,1::smallint);
  RAISE EXCEPTION 'Wrong-owner update not rejected';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.chinese_study_app_get_progress('10000000-0000-4000-8000-000000000002'::uuid);
  RAISE EXCEPTION 'Wrong-owner report not rejected';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.chinese_study_app_get_progress(NULL::uuid);
  RAISE EXCEPTION 'Null owner not rejected';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('fixture.trusted','no',true);
DO $$ BEGIN
 BEGIN PERFORM public.chinese_study_app_upsert_rating(auth.uid(),1::bigint,1::smallint);
 RAISE EXCEPTION 'Untrusted write not rejected'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.chinese_study_app_get_progress(auth.uid());
 RAISE EXCEPTION 'Untrusted report not rejected'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.burmese_merge_song_reviews('[]');
 RAISE EXCEPTION 'Untrusted empty call not rejected'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$ BEGIN
 IF has_function_privilege(current_user,'public.chinese_study_app_upsert_rating(uuid,bigint,smallint)','EXECUTE')
 OR has_function_privilege(current_user,'public.chinese_study_app_get_progress(uuid)','EXECUTE')
 OR has_function_privilege(current_user,'public.burmese_merge_song_reviews(jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'Anonymous execute remains'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF NOT has_function_privilege(current_user,'public.chinese_study_app_upsert_rating(uuid,bigint,smallint)','EXECUTE')
 THEN RAISE EXCEPTION 'Original explicit service grant lost'; END IF;
 BEGIN
  PERFORM public.chinese_study_app_get_progress('10000000-0000-4000-8000-000000000001'::uuid);
  RAISE EXCEPTION 'Service path silently admitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM public.fixture_rpc_ratings WHERE user_id='10000000-0000-4000-8000-000000000001'
 AND rating=4 AND times_studied=4)
 OR NOT EXISTS(SELECT FROM public.fixture_rpc_ratings WHERE user_id='10000000-0000-4000-8000-000000000002'
 AND rating=5 AND times_studied=7)
 OR public.chinese_study_app_get_progress('unselected'::text)<>'unselected fictional overload'
 THEN RAISE EXCEPTION 'Original rows or unselected overload changed'; END IF;
END $$;
SELECT 'OL3C_ROUTINE_OWNER_CONTRACT_AND_DENIALS_PASS';
"""


def manifest(bundle):
    return {"version": 1, "purpose": tool.PURPOSE,
            "bundle_sha256": tool.catalog.verify(bundle)["bundle_sha256"],
            "objects": [{"name": name, "args": args, "classification": "trusted-only", "service_path": "hold"}
                        for name, args in tool.TARGETS]}


def rejects(bundle, proposal):
    try:
        tool.render(bundle, proposal)
    except ValueError:
        return
    raise fixture.RehearsalFailure("INVALID_ROUTINE_PROPOSAL_ACCEPTED")


def run(psql):
    psql.execute(FIXTURE)
    baseline = psql.query_json(SNAPSHOT)
    bundle = psql.query_json(tool.catalog.capture_sql())
    proposal = manifest(bundle)
    sql = tool.render(bundle, proposal)
    require(sql.endswith(tool.ROLLBACK) and "authorization=HOLD" in sql, "ROUTINE_ROLLBACK_REQUIRED")
    result = psql.execute(sql[:-len(tool.ROLLBACK)] + ASSERTIONS + tool.ROLLBACK)
    require("OL3C_ROUTINE_LOCAL_GUARD_REHEARSAL_PASS" in result.stdout.splitlines()
            and "OL3C_ROUTINE_OWNER_CONTRACT_AND_DENIALS_PASS" in result.stdout.splitlines(),
            "ROUTINE_ASSERTIONS_NOT_REACHED")
    require(psql.query_json(SNAPSHOT)==baseline, "ROUTINE_ROLLBACK_CHANGED_STATE")
    print("OL3C_ROUTINE_OWNER_CONTRACT_AND_ROLLBACK_PASS")
    for mode in ("digest", "overload", "duplicate", "service"):
        changed = deepcopy(proposal)
        if mode == "digest": changed["bundle_sha256"] = "0"*64
        if mode == "overload": changed["objects"][0]["args"] = "p_user_id text"
        if mode == "duplicate": changed["objects"].append(deepcopy(changed["objects"][0]))
        if mode == "service": changed["objects"][0]["service_path"] = "approved"
        rejects(bundle, changed)
    psql.execute("REVOKE EXECUTE ON FUNCTION public.chinese_study_app_get_progress(uuid) FROM authenticated;")
    drifted = psql.query_json(SNAPSHOT)
    result = psql.execute(sql, failure=True)
    require("Exact routine evidence differs" in result.stderr
            and "OL3C_ROUTINE_PREFLIGHT_PASS" not in result.stderr
            and psql.query_json(SNAPSHOT)==drifted, "ROUTINE_DRIFT_NOT_HELD")
    psql.execute("GRANT EXECUTE ON FUNCTION public.chinese_study_app_get_progress(uuid) TO authenticated;")
    # Service may inherit EXECUTE only from PUBLIC. A correction must not
    # manufacture a direct grant or silently alter that reviewed entitlement.
    psql.execute("REVOKE EXECUTE ON FUNCTION public.chinese_study_app_get_progress(uuid) FROM service_role;")
    held = psql.query_json(SNAPSHOT)
    fresh = psql.query_json(tool.catalog.capture_sql())
    result = psql.execute(tool.render(fresh, manifest(fresh)), failure=True)
    require("Routine contract or incumbent grant needs separate review" in result.stderr
            and psql.query_json(SNAPSHOT)==held, "INHERITED_SERVICE_GRANT_NOT_HELD")
    psql.execute("GRANT EXECUTE ON FUNCTION public.chinese_study_app_get_progress(uuid) TO service_role;")
    result = psql.execute(sql[:-len(tool.ROLLBACK)] + ASSERTIONS + tool.ROLLBACK)
    require("OL3C_ROUTINE_OWNER_CONTRACT_AND_DENIALS_PASS" in result.stdout.splitlines()
            and psql.query_json(SNAPSHOT)==baseline, "ROUTINE_CLEAN_RETRY_FAILED")
    print("OL3C_ROUTINE_EXACT_SCOPE_DRIFT_AND_SERVICE_HOLD_PASS; authorization=HOLD")


if __name__ == "__main__":
    try:
        require(len(sys.argv)>2 and sys.argv[1]=="--psql", "PSQL_COMMAND_REQUIRED")
        run(fixture.Psql(sys.argv[2:]))
    except fixture.RehearsalFailure as error:
        print("OL3C_ROUTINE_FIXTURE_FAILED", str(error))
        sys.exit(1)
    except (OSError, ValueError, KeyError):
        print("OL3C_ROUTINE_FIXTURE_FAILED; private input or transport")
        sys.exit(1)
