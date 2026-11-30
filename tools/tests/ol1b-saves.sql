-- Exact online save APIs against invented production-shaped history.
DO $$ BEGIN IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF; END $$;
BEGIN;
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
  r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
  PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',
    r->>'digest','fixture explicit history ownership review',0,ARRAY['ja'],
    '[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart','cards','quiz.words','quiz.sentences','progress']);
END $$;
RESET ROLE;
CREATE TEMP TABLE ol1b_save_case(payload jsonb);
INSERT INTO ol1b_save_case VALUES('{
  "session":{"id":"41000000-0000-0000-0000-000000000001","language_code":"ja","topic_id":"food",
    "quiz_type":"native_to_image","total_questions":1,"correct_answers":1,"difficulty":1,
    "time_spent_seconds":10,"created_at":"2026-12-01T01:00:00Z","completed_at":"2026-12-01T01:00:10Z"},
  "answers":[{"id":"51000000-0000-0000-0000-000000000001",
    "vocabulary_id":"20000000-0000-0000-0000-000000000001",
    "user_answer_vocabulary_id":"20000000-0000-0000-0000-000000000001",
    "selected_vocabulary_id":"20000000-0000-0000-0000-000000000001","is_correct":true,"response_time_ms":1000,
    "answer_text":"invented choice","created_at":"2026-12-01T01:00:01Z","answered_at":"2026-12-01T01:00:01Z"}]
}');
GRANT SELECT ON ol1b_save_case TO authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE q jsonb; r jsonb; again jsonb; bad jsonb; BEGIN
  SELECT payload INTO q FROM ol1b_save_case;
  -- Last-invalid-answer failure must not leave a session behind.
  bad:=jsonb_set(q,'{answers,0,vocabulary_id}','"20000000-0000-0000-0000-000000000003"');
  BEGIN PERFORM public.kg_chart_ol1b_save_quiz(1,bad); RAISE EXCEPTION 'Unauthorized content saved';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.kg_chart_ol1b_save_quiz(0,q); RAISE EXCEPTION 'Stale quiz saved';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN PERFORM public.kg_chart_ol1b_save_quiz(1,jsonb_set(q,'{session,user_id}','"10000000-0000-0000-0000-000000000003"')); RAISE EXCEPTION 'Caller supplied owner accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r:=public.kg_chart_ol1b_save_quiz(1,q);
  again:=public.kg_chart_ol1b_save_quiz(1,q);
  IF r IS DISTINCT FROM again OR r->>'answer_count'<>'1' OR r->>'permission_revision'<>'1'
    OR r->>'progression_evidence'<>'false' THEN RAISE EXCEPTION 'Quiz capture/replay result changed'; END IF;
  BEGIN PERFORM public.kg_chart_ol1b_save_quiz(1,jsonb_set(q,'{answers,0,answer_text}','"different"')); RAISE EXCEPTION 'Conflicting quiz replay accepted';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  -- No legacy direct writer or old score RPC can bypass the controlled path.
  BEGIN INSERT INTO public.kg_chart_quiz_sessions(user_id,language_code,quiz_type,total_questions)
    VALUES(auth.uid(),'my','native_to_image',1); RAISE EXCEPTION 'Direct managed insert accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.kg_chart_check_level_up('ja'); RAISE EXCEPTION 'Untrusted totals unlocked a level';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  r:=public.kg_chart_ol1b_progress_state(1,'rating','ja','20000000-0000-0000-0000-000000000001');
  IF r->>'record_version'<>'0' OR r->'value'->>'rating'<>'4' THEN RAISE EXCEPTION 'Historical baseline was altered or guessed version'; END IF;
  r:=public.kg_chart_ol1b_save_progress(1,'61000000-0000-0000-0000-000000000001',0,'rating','ja','20000000-0000-0000-0000-000000000001','{"rating":5}');
  again:=public.kg_chart_ol1b_save_progress(1,'61000000-0000-0000-0000-000000000001',0,'rating','ja','20000000-0000-0000-0000-000000000001','{"rating":5}');
  IF r IS DISTINCT FROM again OR r->>'record_version'<>'1' THEN RAISE EXCEPTION 'Rating replay advanced twice'; END IF;
  BEGIN PERFORM public.kg_chart_ol1b_save_progress(1,'61000000-0000-0000-0000-000000000002',0,'rating','ja','20000000-0000-0000-0000-000000000001','{"rating":2}'); RAISE EXCEPTION 'Stale rating overwritten';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  PERFORM public.kg_chart_ol1b_save_progress(1,'61000000-0000-0000-0000-000000000003',1,'rating','ja','20000000-0000-0000-0000-000000000001','{"rating":null}');
  r:=public.kg_chart_ol1b_progress_state(1,'rating','ja','20000000-0000-0000-0000-000000000001');
  IF r->>'record_version'<>'2' OR r->'value' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'Rating tombstone lost'; END IF;
  PERFORM public.kg_chart_ol1b_save_progress(1,'61000000-0000-0000-0000-000000000004',2,'rating','ja','20000000-0000-0000-0000-000000000001','{"rating":3}');
  r:=public.kg_chart_ol1b_save_progress(1,'61000000-0000-0000-0000-000000000005',0,'audio',NULL,NULL,'{"audio_voice":"f","audio_muted":false}');
  IF r->>'record_version'<>'1' THEN RAISE EXCEPTION 'Audio version incorrect'; END IF;
  r:=public.kg_chart_ol1b_submit_flags(1,'71000000-0000-0000-0000-000000000001',
    '[{"id":"72000000-0000-0000-0000-000000000001","language_code":"ja","vocabulary_id":"20000000-0000-0000-0000-000000000001","reason":"fixture_report","notes":"test"}]');
  again:=public.kg_chart_ol1b_submit_flags(1,'71000000-0000-0000-0000-000000000001',
    '[{"id":"72000000-0000-0000-0000-000000000001","language_code":"ja","vocabulary_id":"20000000-0000-0000-0000-000000000001","reason":"fixture_report","notes":"test"}]');
  IF r IS DISTINCT FROM again THEN RAISE EXCEPTION 'Flag replay changed'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT count(*) FROM public.kg_chart_quiz_sessions WHERE id='41000000-0000-0000-0000-000000000001')<>1
    OR (SELECT count(*) FROM public.kg_chart_quiz_answers WHERE session_id='41000000-0000-0000-0000-000000000001')<>1
    OR (SELECT typing_best FROM public.kg_chart_user_prefs WHERE user_id='10000000-0000-0000-0000-000000000002') IS DISTINCT FROM '{"ja":{"food":7},"my":{"food":2}}'::jsonb
    OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.write_intents) THEN
    RAISE EXCEPTION 'Atomic rows, preserved typing data or intent cleanup incorrect'; END IF;
  -- An authorization publication changes the revision, not original receipts.
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
SELECT public.kg_chart_ol1b_replace_grants('10000000-0000-0000-0000-000000000002','japanese@example.invalid',1,
 ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart','cards','quiz.words','quiz.sentences','progress']);
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
DO $$ DECLARE q jsonb; BEGIN
  SELECT payload INTO q FROM ol1b_save_case;
  BEGIN PERFORM public.kg_chart_ol1b_save_quiz(2,q); RAISE EXCEPTION 'Original quiz capture reused at a different revision';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN PERFORM public.kg_chart_ol1b_save_progress(2,'61000000-0000-0000-0000-000000000001',0,'rating','ja','20000000-0000-0000-0000-000000000001','{"rating":5}'); RAISE EXCEPTION 'Original rating capture reused at a different revision';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT permission_revision FROM kg_chart_ol1b_private.save_receipts WHERE kind='quiz' AND event_id='41000000-0000-0000-0000-000000000001')<>1 THEN
    RAISE EXCEPTION 'Original captured permission revision rewritten'; END IF;
END $$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
SELECT 'OL1B_SAVES_PASS: atomic typed quiz, identity, current scope, immutable capture, versioned ratings/audio, tombstones, flags, preservation';
