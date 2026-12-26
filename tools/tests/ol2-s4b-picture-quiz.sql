-- OL-2-S4B: exact production-shaped isolated picture-to-native word quiz; the existing receipt intentionally attests reported history, not media display.
DO $$ BEGIN IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF; END $$;
BEGIN;
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
  r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
  PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',
    r->>'digest','fixture explicit review',(r->>'revision')::bigint,ARRAY['ja'],
    '[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart','quiz.words']);
END $$;
RESET ROLE;
CREATE TEMP TABLE s4b_capture(payload jsonb);
INSERT INTO s4b_capture VALUES('{
 "session":{"id":"45000000-0000-4000-8000-000000000001","language_code":"ja","topic_id":"food","quiz_type":"image_to_native",
 "total_questions":2,"correct_answers":1,"created_at":"2026-12-01T01:00:00Z","completed_at":"2026-12-01T01:00:02Z"},
 "answers":[
 {"id":"55000000-0000-4000-8000-000000000001","vocabulary_id":"20000000-0000-0000-0000-000000000001",
 "user_answer_vocabulary_id":"20000000-0000-0000-0000-000000000001","selected_vocabulary_id":"20000000-0000-0000-0000-000000000001",
 "answer_text":"Rice Japanese","is_correct":true,"created_at":"2026-12-01T01:00:01Z","answered_at":"2026-12-01T01:00:01Z"},
 {"id":"55000000-0000-4000-8000-000000000002","vocabulary_id":"20000000-0000-0000-0000-000000000002",
 "user_answer_vocabulary_id":"20000000-0000-0000-0000-000000000001","selected_vocabulary_id":"20000000-0000-0000-0000-000000000001",
 "answer_text":"Rice Japanese","is_correct":false,"created_at":"2026-12-01T01:00:02Z","answered_at":"2026-12-01T01:00:02Z"}]}');
GRANT SELECT ON s4b_capture TO authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE p jsonb; q jsonb; bad jsonb; ack jsonb; BEGIN
 SELECT payload INTO p FROM s4b_capture;
 BEGIN PERFORM public.kg_chart_ol1b_save_quiz(1,jsonb_set(p,'{answers,0,vocabulary_id}','"20000000-0000-0000-0000-000000000004"')); RAISE EXCEPTION 'Unauthorized picture prompt word accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 bad:=jsonb_set(jsonb_set(p,'{answers,1,selected_vocabulary_id}','"20000000-0000-0000-0000-000000000004"'),
   '{answers,1,user_answer_vocabulary_id}','"20000000-0000-0000-0000-000000000004"');
 BEGIN PERFORM public.kg_chart_ol1b_save_quiz(1,bad); RAISE EXCEPTION 'Unauthorized late answer accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.kg_chart_ol1b_save_quiz(1,jsonb_set(p,'{session,language_code}','"my"')); RAISE EXCEPTION 'Unassigned language accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.kg_chart_ol1b_save_quiz(0,p); RAISE EXCEPTION 'Stale revision accepted';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 ack:=public.kg_chart_ol1b_save_quiz(1,p);
 IF ack IS DISTINCT FROM jsonb_build_object('contract',1,'session_id',p->'session'->>'id','permission_revision',1,
  'answer_count',2,'saved',true,'progression_evidence',false) OR ack IS DISTINCT FROM public.kg_chart_ol1b_save_quiz(1,p)
 THEN RAISE EXCEPTION 'Incorrect receipt or changed replay'; END IF;
 BEGIN PERFORM public.kg_chart_ol1b_save_quiz(1,jsonb_set(p,'{answers,0,answer_text}','"changed"'));
 RAISE EXCEPTION 'Conflicting replay accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 q:=jsonb_set(jsonb_set(jsonb_set(p,'{session,id}','"45000000-0000-4000-8000-000000000002"'),
  '{answers,0,id}','"55000000-0000-4000-8000-000000000003"'),'{answers,1,id}','"55000000-0000-4000-8000-000000000004"');
 PERFORM public.kg_chart_ol1b_save_quiz(1,q);
 BEGIN PERFORM public.kg_chart_check_level_up('ja'); RAISE EXCEPTION 'Untrusted practice unlocked level';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.kg_chart_quiz_sessions WHERE id IN ('45000000-0000-4000-8000-000000000001','45000000-0000-4000-8000-000000000002')
    AND user_id='10000000-0000-0000-0000-000000000002' AND quiz_type='image_to_native' AND correct_answers=1 AND total_questions=2)<>2
 OR (SELECT count(*) FROM public.kg_chart_quiz_answers WHERE session_id IN ('45000000-0000-4000-8000-000000000001','45000000-0000-4000-8000-000000000002'))<>4
 OR (SELECT count(*) FROM kg_chart_ol1b_private.save_receipts WHERE kind='quiz' AND event_id IN ('45000000-0000-4000-8000-000000000001','45000000-0000-4000-8000-000000000002'))<>2
 OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.write_intents)
 OR (SELECT typing_best FROM public.kg_chart_user_prefs WHERE user_id='10000000-0000-0000-0000-000000000002') IS DISTINCT FROM '{"ja":{"food":7},"my":{"food":2}}'::jsonb
 THEN RAISE EXCEPTION 'Atomic independent history, receipt or preservation failure'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.kg_chart_quiz_sessions WHERE id='40000000-0000-0000-0000-000000000001')
 THEN RAISE EXCEPTION 'Prior history lost'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
SELECT public.kg_chart_ol1b_replace_grants('10000000-0000-0000-0000-000000000002','japanese@example.invalid',1,
 ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart']);
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
DO $$ DECLARE p jsonb; BEGIN
 SELECT payload INTO p FROM s4b_capture;
 BEGIN PERFORM public.kg_chart_ol1b_save_quiz(2,p); RAISE EXCEPTION 'Removed quiz feature accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
SELECT 'OL2_S4B_QUIZ_SQL_PASS: exact word capture, authorized choices, late refusal, immutable replay, separate attempts, retained history';
