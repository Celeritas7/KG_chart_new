-- Invented rollback fixture only; all data/activation writes roll back.
DO $$ BEGIN IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF; END $$;
BEGIN;
CREATE FUNCTION public.ol2_replace_expect(p_sql text,p_state text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN IF SQLSTATE=p_state THEN RETURN; END IF; RAISE; END;
 RAISE EXCEPTION 'Unexpected successful request: %',p_sql;
END $$;
GRANT EXECUTE ON FUNCTION public.ol2_replace_expect(text,text) TO anon,authenticated,service_role;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
SELECT public.ol2_replace_expect('SELECT public.kg_chart_ol2_admin_managed_grants(''10000000-0000-0000-0000-000000000002'',''japanese@example.invalid'')','42501');
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
 BEGIN
  PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',r->>'digest','fixture only',(r->>'revision')::bigint,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart']);
  RAISE EXCEPTION 'Activation accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
 PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',r->>'digest','fixture ownership',(r->>'revision')::bigint,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"},{"language_code":"ja","topic_id":"hidden"}]',ARRAY['chart']);
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000003','burmese@example.invalid');
 PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000003','burmese@example.invalid',r->>'digest','fixture ownership',(r->>'revision')::bigint,ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart','progress']);
END $$;
RESET ROLE;
CREATE TEMP TABLE history_before AS SELECT
 (SELECT md5(jsonb_agg(to_jsonb(s) ORDER BY id)::text) FROM public.kg_chart_quiz_sessions s) sessions,
 (SELECT md5(jsonb_agg(to_jsonb(a) ORDER BY id)::text) FROM public.kg_chart_quiz_answers a) answers,
 (SELECT md5(jsonb_agg(to_jsonb(r) ORDER BY id)::text) FROM public.kg_chart_user_ratings r) ratings,
 (SELECT md5(jsonb_agg(to_jsonb(c) ORDER BY user_id,language_code,topic_id)::text) FROM public.kg_chart_topic_completions c) completions,
 (SELECT md5(jsonb_agg(to_jsonb(p) ORDER BY user_id)::text) FROM public.kg_chart_user_prefs p) prefs;
SET LOCAL ROLE authenticated;
DO $$ DECLARE s jsonb; r jsonb; b jsonb; rev bigint; BEGIN
 s:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
 rev:=(s->>'revision')::bigint;
 IF s->>'contract'<>'1' OR s->>'actor_id'<>'10000000-0000-0000-0000-000000000001'
 OR s->>'uid'<>'10000000-0000-0000-0000-000000000002' OR s->>'email'<>'japanese@example.invalid'
 OR s->>'mode'<>'restricted' OR s->>'state'<>'active' OR s->'languages'<>'["ja"]'::jsonb
 OR s->'features'<>'["chart"]'::jsonb OR jsonb_array_length(s->'topics')<>2
 OR s->'available_topics' @> '[{"language_code":"ja","topic_id":"hidden"}]'::jsonb
 OR NOT(s->'available_topics' @> '[{"language_code":"my","topic_id":"food"}]'::jsonb)
 OR s->>'chart_available'<>'true' OR (SELECT count(*) FROM jsonb_object_keys(s))<>13 THEN
  RAISE EXCEPTION 'Managed projection mismatch: %',s; END IF;
 b:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000003','burmese@example.invalid');
 IF b->'features'<>'["chart","progress"]'::jsonb THEN RAISE EXCEPTION 'Stored features silently omitted'; END IF;
 PERFORM public.ol2_replace_expect('SELECT public.kg_chart_ol2_admin_managed_grants(''10000000-0000-0000-0000-000000000003'',''japanese@example.invalid'')','42501');
 PERFORM public.ol2_replace_expect('SELECT public.kg_chart_ol2_admin_managed_grants(''10000000-0000-0000-0000-000000000002'',''Japanese@example.invalid'')','22023');
 PERFORM public.ol2_replace_expect(format('SELECT public.kg_chart_ol1b_replace_grants(''10000000-0000-0000-0000-000000000002'',''japanese@example.invalid'',%s,ARRAY[''my''],''[{"language_code":"my","topic_id":"food"}]'',ARRAY[''chart''])',rev-1),'40001');
 r:=public.kg_chart_ol1b_replace_grants('10000000-0000-0000-0000-000000000002','japanese@example.invalid',rev,ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart']);
 s:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
 IF (r->>'revision')::bigint<>rev+1 OR (s->>'revision')::bigint<>rev+1 OR s->'languages'<>'["my"]'::jsonb
 OR s->'topics'<>'[{"language_code":"my","topic_id":"food"}]'::jsonb THEN RAISE EXCEPTION 'Replacement not reflected'; END IF;
 IF public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000003','burmese@example.invalid') IS DISTINCT FROM b THEN RAISE EXCEPTION 'Other learner changed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.kg_chart_access_draft_audit WHERE email='japanese@example.invalid' AND revision=rev+1 AND snapshot->>'publication'='grant_replacement') THEN RAISE EXCEPTION 'Audit absent'; END IF;
 PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
 IF public.kg_chart_ol2_my_chart_catalog()->'languages'->0->>'code'<>'my' THEN RAISE EXCEPTION 'Learner access not reflected'; END IF;
 PERFORM public.ol2_replace_expect('SELECT public.kg_chart_ol2_admin_managed_grants(''10000000-0000-0000-0000-000000000002'',''japanese@example.invalid'')','42501');
 PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000007',true);
 PERFORM public.ol2_replace_expect('SELECT public.kg_chart_ol2_admin_managed_grants(''10000000-0000-0000-0000-000000000002'',''japanese@example.invalid'')','42501');
 PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
 PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000002','japanese@example.invalid',rev+1,'disabled');
 PERFORM public.ol2_replace_expect('SELECT public.kg_chart_ol2_admin_managed_grants(''10000000-0000-0000-0000-000000000002'',''japanese@example.invalid'')','42501');
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT to_jsonb(h) FROM history_before h) IS DISTINCT FROM jsonb_build_object(
 'sessions',(SELECT md5(jsonb_agg(to_jsonb(s) ORDER BY id)::text) FROM public.kg_chart_quiz_sessions s),
 'answers',(SELECT md5(jsonb_agg(to_jsonb(a) ORDER BY id)::text) FROM public.kg_chart_quiz_answers a),
 'ratings',(SELECT md5(jsonb_agg(to_jsonb(r) ORDER BY id)::text) FROM public.kg_chart_user_ratings r),
 'completions',(SELECT md5(jsonb_agg(to_jsonb(c) ORDER BY user_id,language_code,topic_id)::text) FROM public.kg_chart_topic_completions c),
 'prefs',(SELECT md5(jsonb_agg(to_jsonb(p) ORDER BY user_id)::text) FROM public.kg_chart_user_prefs p)) THEN RAISE EXCEPTION 'History changed'; END IF;
END $$;
SET LOCAL ROLE anon;
SELECT public.ol2_replace_expect('SELECT public.kg_chart_ol2_admin_managed_grants(''10000000-0000-0000-0000-000000000003'',''burmese@example.invalid'')','42501');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT public.ol2_replace_expect('SELECT public.kg_chart_ol2_admin_managed_grants(''10000000-0000-0000-0000-000000000003'',''burmese@example.invalid'')','42501');
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN
 PERFORM public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
 RAISE EXCEPTION 'Old isolation accepted';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;
ROLLBACK;
SELECT 'OL2_REPLACEMENT_SQL_PASS';
