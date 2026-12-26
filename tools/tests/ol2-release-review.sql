-- OL-2 integrated release assessment. These are characterization assertions,
-- not a claim that the identified release blockers are corrected.
-- Only the invented, network-isolated production-shaped fixture may run this.
DO $$ BEGIN IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF; END $$;
BEGIN;
CREATE FUNCTION public.ol2_release_expect(p_sql text,p_state text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN IF SQLSTATE=p_state THEN RETURN; END IF; RAISE; END;
  RAISE EXCEPTION 'Unexpected successful request: %',p_sql;
END $$;
REVOKE ALL ON FUNCTION public.ol2_release_expect(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ol2_release_expect(text,text) TO authenticated;

-- R1: existing confirmed outsider has no admission. Existing adoption cannot
-- target it before there is an allowlist row.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF public.kg_chart_is_allowed() IS DISTINCT FROM false
    OR EXISTS(SELECT 1 FROM public.kg_chart_vocabulary_translations) THEN
    RAISE EXCEPTION 'Unadmitted outsider obtained content'; END IF;
 PERFORM public.ol2_release_expect('SELECT public.kg_chart_u3_my_access_snapshot()','42501');
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SELECT public.ol2_release_expect('SELECT public.kg_chart_ol1b_review_learner(''10000000-0000-0000-0000-000000000006'',''outsider@example.invalid'')','42501');
RESET ROLE;
-- Model the state after an ordinary legacy allowlist addition, separately
-- from later adoption. This is deliberately NOT a proposed enrollment procedure.
INSERT INTO public.kg_chart_users(email,role) VALUES('outsider@example.invalid','operator');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE s jsonb; BEGIN
 s:=public.kg_chart_u3_my_access_snapshot();
 IF s->>'mode' IS DISTINCT FROM 'legacy' OR s->>'server_enforced' IS DISTINCT FROM 'false'
    OR public.kg_chart_is_allowed() IS DISTINCT FROM true
    OR NOT EXISTS(SELECT 1 FROM public.kg_chart_vocabulary_translations WHERE language_code='ja')
    OR NOT EXISTS(SELECT 1 FROM public.kg_chart_vocabulary_translations WHERE language_code='my') THEN
    RAISE EXCEPTION 'Characterized legacy admission state changed; reassess R1'; END IF;
 RAISE NOTICE 'OL2_REVIEW_R1_REPRODUCED: ordinary allowlist before adoption is legacy access, not restricted enrollment';
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 BEGIN
  PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000006','outsider@example.invalid',
   r->>'digest','fictional review only',(r->>'revision')::bigint,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart']);
  RAISE EXCEPTION 'Inactive CHECK was bypassed';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners) THEN RAISE EXCEPTION 'Partial activation'; END IF;
END $$;

-- Prepare a fictional pre-adoption historical answer whose question remains
-- assigned but its selected historical distractor will not be authorized.
-- No real learning history is read, rewritten or exported.
UPDATE public.kg_chart_quiz_answers SET user_answer_vocabulary_id='20000000-0000-0000-0000-000000000003',
 selected_vocabulary_id='20000000-0000-0000-0000-000000000003',answer_text='Fictional outside-scope historical answer'
 WHERE id='50000000-0000-0000-0000-000000000001';

-- Latent activation only in this disposable rollback transaction.
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000006','outsider@example.invalid',
  r->>'digest','fictional existing adoption',(r->>'revision')::bigint,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart']);
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000003','burmese@example.invalid');
 PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000003','burmese@example.invalid',
  r->>'digest','fictional existing adoption',(r->>'revision')::bigint,ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart']);
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
 PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',
  r->>'digest','fictional existing history',(r->>'revision')::bigint,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart','progress','quiz.words']);
END $$;

-- Candidate positive path: two different language assignments, no private
-- visibility identifier leak through the corrected OL2 public legacy RPC.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
DO $$ DECLARE s jsonb; c jsonb; rev bigint; BEGIN
 s:=public.kg_chart_u3_my_access_snapshot(); rev:=(s->>'revision')::bigint;
 c:=public.kg_chart_ol2_my_chart_catalog();
 IF s->>'mode' IS DISTINCT FROM 'restricted' OR s->>'server_enforced' IS DISTINCT FROM 'true'
    OR s->'languages' IS DISTINCT FROM '["ja"]'::jsonb OR s->'features' IS DISTINCT FROM '["chart"]'::jsonb
    OR c->>'owner_id' IS DISTINCT FROM '10000000-0000-0000-0000-000000000006'
    OR jsonb_array_length(public.kg_chart_ol2_my_chart_topic(rev,'ja','food')->'words')<>2
    OR EXISTS(SELECT 1 FROM public.kg_chart_vocabulary_translations WHERE language_code<>'ja')
    OR EXISTS(SELECT 1 FROM public.kg_chart_quiz_sessions)
    OR EXISTS(SELECT 1 FROM public.kg_chart_quiz_answers) THEN
    RAISE EXCEPTION 'Chart-only assigned scope failed'; END IF;
 PERFORM set_config('ol2.review_revision',rev::text,true);
 PERFORM public.ol2_release_expect(format('SELECT public.kg_chart_ol2_my_chart_topic(%s,''my'',''food'')',rev),'42501');
 PERFORM public.ol2_release_expect('SELECT public.kg_chart_my_private_lesson_visibility(''my'')','42501');
 PERFORM public.ol2_release_expect(format('SELECT public.kg_chart_ol1b_progress_state(%s,''rating'',''ja'',''20000000-0000-0000-0000-000000000001'')',rev),'42501');
 PERFORM public.ol2_release_expect('SELECT public.kg_chart_check_level_up(''ja'')','42501');
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
DO $$ DECLARE s jsonb; BEGIN
 s:=public.kg_chart_u3_my_access_snapshot();
 IF s->'languages' IS DISTINCT FROM '["my"]'::jsonb OR s->'features' IS DISTINCT FROM '["chart"]'::jsonb
    OR EXISTS(SELECT 1 FROM public.kg_chart_vocabulary_translations WHERE language_code<>'my')
    OR jsonb_array_length(public.kg_chart_ol2_my_chart_topic((s->>'revision')::bigint,'my','food')->'words')<>2 THEN
    RAISE EXCEPTION 'Second learner scope failed'; END IF;
END $$;
-- R2: enabling the optional progress grant also exposes raw owned historical
-- quiz answer rows. Current RLS validates the question, not selected references.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.kg_chart_vocabulary WHERE id='20000000-0000-0000-0000-000000000003')
    OR NOT EXISTS(SELECT 1 FROM public.kg_chart_quiz_answers
      WHERE id='50000000-0000-0000-0000-000000000001'
        AND user_answer_vocabulary_id='20000000-0000-0000-0000-000000000003'
        AND selected_vocabulary_id='20000000-0000-0000-0000-000000000003'
        AND answer_text='Fictional outside-scope historical answer') THEN
    RAISE EXCEPTION 'Historical choice characterization changed; reassess R2'; END IF;
 RAISE NOTICE 'OL2_REVIEW_R2_REPRODUCED: progress-granted raw historical answer may retain a now-unassigned choice reference/text';
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
DO $$ DECLARE r jsonb; rev bigint; BEGIN
 r:=public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 rev:=(r->>'revision')::bigint;
 PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,'revoked');
 r:=public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 IF r->>'state' IS DISTINCT FROM 'revoked' OR r->>'restore_available' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Chart-only restore unavailable'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
DO $$ BEGIN
 IF public.kg_chart_is_allowed() IS DISTINCT FROM false OR EXISTS(SELECT 1 FROM public.kg_chart_vocabulary_translations) THEN
   RAISE EXCEPTION 'Revoked identity retained access'; END IF;
 PERFORM public.ol2_release_expect('SELECT public.kg_chart_u3_my_access_snapshot()','42501');
 PERFORM public.ol2_release_expect('SELECT public.kg_chart_ol2_my_chart_catalog()','42501');
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',
  (r->>'revision')::bigint,'active',ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart']);
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
DO $$ DECLARE s jsonb; BEGIN
 s:=public.kg_chart_u3_my_access_snapshot();
 IF s->'languages' IS DISTINCT FROM '["my"]'::jsonb OR s->>'mode' IS DISTINCT FROM 'restricted'
    OR EXISTS(SELECT 1 FROM public.kg_chart_vocabulary_translations WHERE language_code='ja') THEN
    RAISE EXCEPTION 'Restore widened to legacy or prior language'; END IF;
 PERFORM public.ol2_release_expect(format('SELECT public.kg_chart_ol2_my_chart_topic(%s,''ja'',''food'')',
  current_setting('ol2.review_revision')::bigint),'40001');
END $$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
SELECT 'OL2_RELEASE_REVIEW_CHARACTERIZATION_PASS: positive Chart scope and revoke/restore; R1 and R2 remain open; NO-GO';
