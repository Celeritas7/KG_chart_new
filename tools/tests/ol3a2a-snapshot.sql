-- Only disposable PostgreSQL with the exact inactive OL3A1 bundle.
-- Prove the actual snapshot distinguishes legacy admission from managed state.
DO $$ BEGIN IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF; END $$;
BEGIN;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF public.kg_chart_u3_my_access_snapshot() IS DISTINCT FROM
 '{"contract":1,"mode":"legacy","revision":0,"server_enforced":false,"languages":null,"topics":null,"features":null}'::jsonb
 OR public.kg_chart_is_allowed() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Legacy contract mismatch'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
DO $$ BEGIN
 BEGIN PERFORM public.kg_chart_u3_my_access_snapshot(); RAISE EXCEPTION 'Outsider admitted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
-- Only fictional rollback transaction; never remove activation constraint in a hosted project.
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE q jsonb; BEGIN
 q:=public.kg_chart_olr1a_review_new_learner('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 PERFORM public.kg_chart_olr1a_enroll_new_learner('10000000-0000-0000-0000-000000000006','outsider@example.invalid',
 q->>'review_digest','fictional hosted admission review',0,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]');
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
DO $$ DECLARE q jsonb; BEGIN
 q:=public.kg_chart_u3_my_access_snapshot();
 IF public.kg_chart_is_allowed() IS DISTINCT FROM true OR q->>'mode' IS DISTINCT FROM 'restricted'
 OR q->>'server_enforced' IS DISTINCT FROM 'true' OR q->'features' IS DISTINCT FROM '["chart"]'::jsonb THEN
 RAISE EXCEPTION 'Managed snapshot/legacy admission characterization failed'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
DO $$ DECLARE q jsonb; BEGIN
 q:=public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',(q->>'revision')::bigint,'disabled');
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
DO $$ BEGIN
 IF public.kg_chart_is_allowed() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Legacy predicate changed; reassess'; END IF;
 BEGIN PERFORM public.kg_chart_u3_my_access_snapshot(); RAISE EXCEPTION 'Disabled snapshot admitted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 BEGIN
 INSERT INTO public.kg_chart_pronunciation_attempts(user_id,language_code,source,reference_text,score,words)
 VALUES('10000000-0000-0000-0000-000000000006','ja','word','invented',90,'[]');
 RAISE EXCEPTION 'Managed service insert allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
SELECT 'OL3A2A_ACTUAL_SNAPSHOT_PASS: legacy positive, outsider denied, managed restricted, disabled denied, managed service insert blocked';
