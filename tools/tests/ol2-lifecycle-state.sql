-- Disposable production-shaped fixture. All changes roll back.
DO $$ BEGIN IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF; END $$;
BEGIN;
CREATE FUNCTION public.ol2_lifecycle_expect(p_sql text,p_state text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN IF SQLSTATE=p_state THEN RETURN; END IF; RAISE; END;
 RAISE EXCEPTION 'Unexpected successful request: %',p_sql;
END $$;
GRANT EXECUTE ON FUNCTION public.ol2_lifecycle_expect(text,text) TO authenticated,anon,service_role;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
SELECT public.ol2_lifecycle_expect('SELECT public.kg_chart_ol2_admin_lifecycle_state(''10000000-0000-0000-0000-000000000002'',''japanese@example.invalid'')','42501');
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
 BEGIN
  PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',r->>'digest','fixture review',(r->>'revision')::bigint,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart']);
  RAISE EXCEPTION 'Production activation constraint bypassed';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
 PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',r->>'digest','fixture review',(r->>'revision')::bigint,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart']);
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000003','burmese@example.invalid');
 PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000003','burmese@example.invalid',r->>'digest','fixture review',(r->>'revision')::bigint,ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart','progress']);
END $$;
RESET ROLE;
CREATE TEMP TABLE original_binding AS SELECT to_jsonb(k) AS binding_value FROM public.kg_chart_users k WHERE email='japanese@example.invalid';
CREATE TEMP TABLE history_before AS SELECT
 (SELECT md5(jsonb_agg(to_jsonb(s) ORDER BY id)::text) FROM public.kg_chart_quiz_sessions s) sessions,
 (SELECT md5(jsonb_agg(to_jsonb(a) ORDER BY id)::text) FROM public.kg_chart_quiz_answers a) answers,
 (SELECT md5(jsonb_agg(to_jsonb(r) ORDER BY id)::text) FROM public.kg_chart_user_ratings r) ratings,
 (SELECT md5(jsonb_agg(to_jsonb(c) ORDER BY user_id,language_code,topic_id)::text) FROM public.kg_chart_topic_completions c) completions,
 (SELECT md5(jsonb_agg(to_jsonb(p) ORDER BY user_id)::text) FROM public.kg_chart_user_prefs p) prefs;
SET LOCAL ROLE authenticated;
DO $$ DECLARE s jsonb; b jsonb; r jsonb; rev bigint;
 u uuid:='10000000-0000-0000-0000-000000000002'; e text:='japanese@example.invalid';
 a uuid:='10000000-0000-0000-0000-000000000001';
BEGIN
 s:=public.kg_chart_ol2_admin_lifecycle_state(u,e);rev:=(s->>'revision')::bigint;
 IF s->>'contract'<>'1' OR s->>'actor_id'<>a::text OR s->>'uid'<>u::text OR s->>'email'<>e
   OR s->>'mode'<>'restricted' OR s->>'state'<>'active' OR s->>'identity_verified'<>'true'
   OR s->>'restore_available'<>'false' OR s->'available_languages'<>'[]'::jsonb OR s->'available_topics'<>'[]'::jsonb
   OR s->'last_transition'->>'from_state'<>'unbound' OR (SELECT count(*) FROM jsonb_object_keys(s))<>15 THEN
   RAISE EXCEPTION 'Initial lifecycle projection mismatch: %',s; END IF;
 PERFORM public.ol2_lifecycle_expect('SELECT public.kg_chart_ol2_admin_lifecycle_state(''10000000-0000-0000-0000-000000000003'',''japanese@example.invalid'')','42501');
 PERFORM public.ol2_lifecycle_expect('SELECT public.kg_chart_ol2_admin_lifecycle_state(''10000000-0000-0000-0000-000000000002'',''Japanese@example.invalid'')','22023');
 PERFORM public.ol2_lifecycle_expect(format('SELECT public.kg_chart_ol1b_learner_lifecycle(%L,%L,%s,''disabled'')',u,e,rev-1),'40001');
 PERFORM public.ol2_lifecycle_expect(format('SELECT public.kg_chart_ol1b_learner_lifecycle(%L,%L,%s,''disabled'',ARRAY[''ja''],''[]'',ARRAY[''chart''])',u,e,rev),'22023');
 r:=public.kg_chart_ol1b_learner_lifecycle(u,e,rev,'disabled');
 s:=public.kg_chart_ol2_admin_lifecycle_state(u,e);
 IF s->>'state'<>'disabled' OR (s->>'revision')::bigint<>rev+1 OR r->>'revision'<>s->>'revision'
   OR s->>'restore_available'<>'true' OR s->'languages'<>'["ja"]'::jsonb
   OR s->'last_transition' IS DISTINCT FROM jsonb_build_object('actor_id',a,'revision',rev+1,'previous_revision',rev,'from_state','active','to_state','disabled')
   OR s->'available_topics' @> '[{"language_code":"ja","topic_id":"hidden"}]'::jsonb THEN
   RAISE EXCEPTION 'Disabled readback mismatch: %',s; END IF;
 PERFORM public.ol2_lifecycle_expect('SELECT public.kg_chart_ol2_admin_managed_grants(''10000000-0000-0000-0000-000000000002'',''japanese@example.invalid'')','42501');
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.ol2_lifecycle_expect('SELECT public.kg_chart_ol2_my_chart_catalog()','42501');
 PERFORM public.ol2_lifecycle_expect('SELECT public.kg_chart_ol2_admin_lifecycle_state(''10000000-0000-0000-0000-000000000002'',''japanese@example.invalid'')','42501');
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 r:=public.kg_chart_ol1b_learner_lifecycle(u,e,rev+1,'revoked');
 s:=public.kg_chart_ol2_admin_lifecycle_state(u,e);
 IF s->>'state'<>'revoked' OR (s->>'revision')::bigint<>rev+2 OR s->>'restore_available'<>'true'
   OR s->'topics'<>'[{"language_code":"ja","topic_id":"food"}]'::jsonb
   OR EXISTS(SELECT 1 FROM public.kg_chart_users k WHERE k.email=e) THEN RAISE EXCEPTION 'Revoked binding not retained: %',s; END IF;
 r:=public.kg_chart_ol1b_learner_lifecycle(u,e,rev+2,'active',ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart']);
 s:=public.kg_chart_ol2_admin_lifecycle_state(u,e);
 IF s->>'state'<>'active' OR (s->>'revision')::bigint<>rev+3 OR s->'languages'<>'["my"]'::jsonb
   OR s->'last_transition'->>'from_state'<>'revoked' OR s->'last_transition'->>'to_state'<>'active'
   OR s->'last_transition'->>'actor_id'<>a::text THEN RAISE EXCEPTION 'Restore mismatch: %',s; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 IF public.kg_chart_ol2_my_chart_catalog()->'languages'->0->>'code'<>'my' THEN RAISE EXCEPTION 'Restored learner scope mismatch'; END IF;
 PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000007',true);
 PERFORM public.ol2_lifecycle_expect('SELECT public.kg_chart_ol2_admin_lifecycle_state(''10000000-0000-0000-0000-000000000002'',''japanese@example.invalid'')','42501');
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 b:=public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000003','burmese@example.invalid');
 PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000003','burmese@example.invalid',(b->>'revision')::bigint,'disabled');
 b:=public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000003','burmese@example.invalid');
 IF b->>'state'<>'disabled' OR b->>'restore_available'<>'false' OR b->'features'<>'["chart","progress"]'::jsonb
 OR b->'available_topics'<>'[]'::jsonb THEN RAISE EXCEPTION 'Held features lost or offered restoration'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT binding_value FROM original_binding) IS DISTINCT FROM (SELECT to_jsonb(k) FROM public.kg_chart_users k WHERE email='japanese@example.invalid')
 THEN RAISE EXCEPTION 'Original allowlist metadata changed'; END IF;
 IF (SELECT to_jsonb(h) FROM history_before h) IS DISTINCT FROM jsonb_build_object(
 'sessions',(SELECT md5(jsonb_agg(to_jsonb(s) ORDER BY id)::text) FROM public.kg_chart_quiz_sessions s),
 'answers',(SELECT md5(jsonb_agg(to_jsonb(a) ORDER BY id)::text) FROM public.kg_chart_quiz_answers a),
 'ratings',(SELECT md5(jsonb_agg(to_jsonb(r) ORDER BY id)::text) FROM public.kg_chart_user_ratings r),
 'completions',(SELECT md5(jsonb_agg(to_jsonb(c) ORDER BY user_id,language_code,topic_id)::text) FROM public.kg_chart_topic_completions c),
 'prefs',(SELECT md5(jsonb_agg(to_jsonb(p) ORDER BY user_id)::text) FROM public.kg_chart_user_prefs p)) THEN RAISE EXCEPTION 'Learner history changed'; END IF;
END $$;
-- A retained target can still be closed when Auth confirmation is lost.
UPDATE auth.users SET email_confirmed_at=NULL WHERE id='10000000-0000-0000-0000-000000000002';
SET LOCAL ROLE authenticated;
DO $$ DECLARE s jsonb; u uuid:='10000000-0000-0000-0000-000000000002';e text:='japanese@example.invalid';BEGIN
 s:=public.kg_chart_ol2_admin_lifecycle_state(u,e);
 IF s->>'state'<>'active' OR s->>'identity_verified'<>'false' THEN RAISE EXCEPTION 'Unconfirmed retained identity unavailable for closure'; END IF;
 PERFORM public.kg_chart_ol1b_learner_lifecycle(u,e,(s->>'revision')::bigint,'disabled');
 s:=public.kg_chart_ol2_admin_lifecycle_state(u,e);
 IF s->>'state'<>'disabled' OR s->>'restore_available'<>'false' THEN RAISE EXCEPTION 'Unconfirmed restore offered'; END IF;
END $$;
RESET ROLE;
UPDATE auth.users SET email_confirmed_at=now() WHERE id='10000000-0000-0000-0000-000000000002';
UPDATE public.kg_chart_access_profiles SET revision=9007199254740990 WHERE email='japanese@example.invalid';
SET LOCAL ROLE authenticated;
DO $$ DECLARE s jsonb;u uuid:='10000000-0000-0000-0000-000000000002';e text:='japanese@example.invalid';BEGIN
 s:=public.kg_chart_ol2_admin_lifecycle_state(u,e);
 IF s->>'revision'<>'9007199254740990' OR s->>'restore_available'<>'false' THEN RAISE EXCEPTION 'Ordinary limit mismatch'; END IF;
 PERFORM public.kg_chart_ol1b_learner_lifecycle(u,e,9007199254740990,'revoked');
 s:=public.kg_chart_ol2_admin_lifecycle_state(u,e);
 IF s->>'revision'<>'9007199254740991' OR s->>'state'<>'revoked' OR s->>'restore_available'<>'false'
 OR s->'last_transition'->>'revision'<>'9007199254740991' THEN RAISE EXCEPTION 'Terminal closure mismatch'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
SELECT public.ol2_lifecycle_expect('SELECT public.kg_chart_ol2_admin_lifecycle_state(''10000000-0000-0000-0000-000000000002'',''japanese@example.invalid'')','42501');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT public.ol2_lifecycle_expect('SELECT public.kg_chart_ol2_admin_lifecycle_state(''10000000-0000-0000-0000-000000000002'',''japanese@example.invalid'')','42501');
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
 RAISE EXCEPTION 'Old snapshot accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;
ROLLBACK;
SELECT 'OL2_LIFECYCLE_SQL_PASS';
