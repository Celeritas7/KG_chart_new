-- OL-1B independent save boundary tests. Fictional data only.
-- No hosted execution. Even test-only activation and injected failure roll back.
DO $$ BEGIN
  IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF;
END $$;
BEGIN;
CREATE FUNCTION public.ol1b_edge_expect_failure(p_sql text,p_expected text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE=p_expected OR left(SQLSTATE,2)=p_expected THEN RETURN; END IF;
    RAISE;
  END;
  RAISE EXCEPTION 'Expected SQLSTATE % for %',p_expected,p_sql;
END $$;
CREATE FUNCTION public.ol1b_edge_quiz(p_session uuid,p_answer uuid)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('session',jsonb_build_object(
    'id',p_session,'language_code','ja','quiz_type','native_to_image',
    'total_questions',1,'correct_answers',1,'topic_id','food',
    'created_at','2026-11-30T00:00:00Z','completed_at','2026-11-30T00:01:00Z',
    'difficulty',1,'time_spent_seconds',60),
    'answers',jsonb_build_array(jsonb_build_object(
      'id',p_answer,'vocabulary_id','20000000-0000-0000-0000-000000000001',
      'user_answer_vocabulary_id','20000000-0000-0000-0000-000000000001',
      'selected_vocabulary_id','20000000-0000-0000-0000-000000000001',
      'answer_text','Rice Japanese','is_correct',true,
      'created_at','2026-11-30T00:00:30Z','answered_at','2026-11-30T00:00:30Z',
      'response_time_ms',1000)));
$$;
GRANT EXECUTE ON FUNCTION public.ol1b_edge_expect_failure(text,text),
  public.ol1b_edge_quiz(uuid,uuid) TO authenticated;
-- Existing nullable/maximum historical shapes must survive failed new writes.
UPDATE public.kg_chart_user_ratings SET review_count=2147483647
  WHERE id='90000000-0000-0000-0000-000000000001';
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE review jsonb; BEGIN
  review:=public.kg_chart_ol1b_review_learner(
    '10000000-0000-0000-0000-000000000002','japanese@example.invalid');
  PERFORM public.kg_chart_ol1b_publish_learner(
    '10000000-0000-0000-0000-000000000002','japanese@example.invalid',
    review->>'digest','Invented source history ownership reviewed',0,
    ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]',
    ARRAY['chart','quiz.words','quiz.sentences','progress']);
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
DO $$ DECLARE base jsonb; payload jsonb; field text; bad jsonb; BEGIN
  base:=public.ol1b_edge_quiz('b0000000-0000-0000-0000-000000000001',
    'b1000000-0000-0000-0000-000000000001');
  -- Owned caller cannot smuggle owner/parent fields through typed JSON.
  payload:=jsonb_set(base,'{session,user_id}','"10000000-0000-0000-0000-000000000003"');
  PERFORM public.ol1b_edge_expect_failure(
    format('SELECT public.kg_chart_ol1b_save_quiz(1,%L::jsonb)',payload),'22');
  payload:=jsonb_set(base,'{answers,0,session_id}','"40000000-0000-0000-0000-000000000002"');
  PERFORM public.ol1b_edge_expect_failure(
    format('SELECT public.kg_chart_ol1b_save_quiz(1,%L::jsonb)',payload),'22');
  -- A text-backed choice identifier is still an authorization-bearing reference.
  payload:=jsonb_set(base,'{answers,0,selected_vocabulary_id}','"20000000-0000-0000-0000-000000000003"');
  payload:=payload #- '{answers,0,user_answer_vocabulary_id}';
  PERFORM public.ol1b_edge_expect_failure(
    format('SELECT public.kg_chart_ol1b_save_quiz(1,%L::jsonb)',payload),'42501');
  payload:=jsonb_set(base,'{answers,0,selected_vocabulary_id}','"20000000-0000-0000-0000-000000000004"');
  payload:=payload #- '{answers,0,user_answer_vocabulary_id}';
  PERFORM public.ol1b_edge_expect_failure(
    format('SELECT public.kg_chart_ol1b_save_quiz(1,%L::jsonb)',payload),'42501');
  -- Both individually authorized representations must identify one choice.
  payload:=jsonb_set(base,'{answers,0,selected_vocabulary_id}','"20000000-0000-0000-0000-000000000002"');
  PERFORM public.ol1b_edge_expect_failure(
    format('SELECT public.kg_chart_ol1b_save_quiz(1,%L::jsonb)',payload),'42501');
  payload:=jsonb_set(base,'{answers,0,selected_vocabulary_id}','"colour:unsupported-fixture-choice"');
  payload:=payload #- '{answers,0,user_answer_vocabulary_id}';
  PERFORM public.ol1b_edge_expect_failure(
    format('SELECT public.kg_chart_ol1b_save_quiz(1,%L::jsonb)',payload),'22');
  -- jsonb_populate_record otherwise coerces JSON objects/booleans into text.
  FOREACH bad IN ARRAY ARRAY['{"unexpected":"object"}'::jsonb,'true'::jsonb,'17'::jsonb] LOOP
    payload:=jsonb_set(base,'{answers,0,answer_text}',bad);
    PERFORM public.ol1b_edge_expect_failure(
      format('SELECT public.kg_chart_ol1b_save_quiz(1,%L::jsonb)',payload),'22');
  END LOOP;
  FOREACH field IN ARRAY ARRAY['difficulty','time_spent_seconds'] LOOP
    payload:=jsonb_set(base,ARRAY['session',field],'"1"');
    PERFORM public.ol1b_edge_expect_failure(
      format('SELECT public.kg_chart_ol1b_save_quiz(1,%L::jsonb)',payload),'22');
  END LOOP;
  payload:=jsonb_set(base,'{answers,0,response_time_ms}','"1"');
  PERFORM public.ol1b_edge_expect_failure(
    format('SELECT public.kg_chart_ol1b_save_quiz(1,%L::jsonb)',payload),'22');
  payload:=jsonb_set(base,'{session,total_questions}','1.1');
  PERFORM public.ol1b_edge_expect_failure(
    format('SELECT public.kg_chart_ol1b_save_quiz(1,%L::jsonb)',payload),'22');
  -- Existing owner history cannot be adopted as a new idempotency receipt.
  payload:=public.ol1b_edge_quiz('40000000-0000-0000-0000-000000000001',
    'b1000000-0000-0000-0000-000000000001');
  PERFORM public.ol1b_edge_expect_failure(
    format('SELECT public.kg_chart_ol1b_save_quiz(1,%L::jsonb)',payload),'40001');
  payload:=public.ol1b_edge_quiz('b0000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000001');
  PERFORM public.ol1b_edge_expect_failure(
    format('SELECT public.kg_chart_ol1b_save_quiz(1,%L::jsonb)',payload),'40001');
END $$;
RESET ROLE;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM kg_chart_ol1b_private.save_receipts)
    OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.write_intents)
    OR (SELECT count(*) FROM public.kg_chart_quiz_sessions)<>2
    OR (SELECT count(*) FROM public.kg_chart_quiz_answers)<>2 THEN
    RAISE EXCEPTION 'Rejected quiz mutated history, receipt, or intent'; END IF;
END $$;

-- A late receipt failure occurs after session and answer insertion. All parts
-- must roll back together, including the private authorization intent.
CREATE FUNCTION public.ol1b_edge_receipt_failure() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.kind='quiz' THEN RAISE EXCEPTION 'Injected late receipt failure' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ol1b_edge_receipt_failure BEFORE INSERT ON kg_chart_ol1b_private.save_receipts
  FOR EACH ROW EXECUTE FUNCTION public.ol1b_edge_receipt_failure();
SET LOCAL ROLE authenticated;
SELECT public.ol1b_edge_expect_failure(
  format('SELECT public.kg_chart_ol1b_save_quiz(1,%L::jsonb)',
    public.ol1b_edge_quiz('b0000000-0000-0000-0000-000000000002',
      'b1000000-0000-0000-0000-000000000002')),'23514');
RESET ROLE;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM public.kg_chart_quiz_sessions WHERE id='b0000000-0000-0000-0000-000000000002')
    OR EXISTS(SELECT 1 FROM public.kg_chart_quiz_answers WHERE id='b1000000-0000-0000-0000-000000000002')
    OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.save_receipts)
    OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.write_intents) THEN
    RAISE EXCEPTION 'Late receipt failure left partial quiz'; END IF;
END $$;
DROP TRIGGER ol1b_edge_receipt_failure ON kg_chart_ol1b_private.save_receipts;
DROP FUNCTION public.ol1b_edge_receipt_failure();

SET LOCAL ROLE authenticated;
DO $$ DECLARE payload jsonb; bad jsonb; state jsonb; result jsonb; BEGIN
  -- Strict report fields cannot stringify nested input or forge status.
  FOREACH bad IN ARRAY ARRAY['{"nested":"reason"}'::jsonb,'true'::jsonb,'17'::jsonb] LOOP
    payload:=jsonb_build_array(jsonb_build_object(
      'id','b4000000-0000-0000-0000-000000000001','language_code','ja',
      'vocabulary_id','20000000-0000-0000-0000-000000000001','reason',bad));
    PERFORM public.ol1b_edge_expect_failure(format(
      'SELECT public.kg_chart_ol1b_submit_flags(1,%L,%L::jsonb)',
      'b4000000-0000-0000-0000-000000000002',payload),'22');
  END LOOP;
  payload:='[{"id":"b4000000-0000-0000-0000-000000000001","language_code":"ja","vocabulary_id":"20000000-0000-0000-0000-000000000001","reason":"test","notes":{"nested":"text"}}]';
  PERFORM public.ol1b_edge_expect_failure(format(
    'SELECT public.kg_chart_ol1b_submit_flags(1,%L,%L::jsonb)',
    'b4000000-0000-0000-0000-000000000002',payload),'22');
  -- An existing maximum review_count must fail atomically, never wrap.
  PERFORM public.ol1b_edge_expect_failure($q$
    SELECT public.kg_chart_ol1b_save_progress(1,
      'b3000000-0000-0000-0000-000000000001',0,'rating','ja',
      '20000000-0000-0000-0000-000000000001','{"rating":5}')
  $q$,'22003');
  PERFORM public.ol1b_edge_expect_failure($q$
    SELECT public.kg_chart_ol1b_save_progress(1,
      'b3000000-0000-0000-0000-000000000002',0,'rating','ja',
      '20000000-0000-0000-0000-000000000001','{"rating":1.5}')
  $q$,'22');
  PERFORM public.ol1b_edge_expect_failure($q$
    SELECT public.kg_chart_ol1b_save_progress(1,
      'b3000000-0000-0000-0000-000000000003',0,'audio',NULL,NULL,
      '{"audio_voice":"f","audio_muted":false,"typing_best":{"my":999}}')
  $q$,'22');
  state:=public.kg_chart_ol1b_progress_state(1,'audio',NULL,NULL);
  IF state->'value' IS DISTINCT FROM '{"audio_voice":"m","audio_muted":true}'::jsonb
    OR state->'value' ? 'typing_best' THEN
    RAISE EXCEPTION 'Audio state exposed or replaced unrelated typing history'; END IF;
  result:=public.kg_chart_ol1b_save_progress(1,
    'b3000000-0000-0000-0000-000000000004',0,'audio',NULL,NULL,
    '{"audio_voice":"f","audio_muted":false}');
  IF result->>'record_version'<>'1' THEN RAISE EXCEPTION 'Wrong initial audio record version'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT review_count FROM public.kg_chart_user_ratings WHERE id='90000000-0000-0000-0000-000000000001')<>2147483647
    OR (SELECT rating FROM public.kg_chart_user_ratings WHERE id='90000000-0000-0000-0000-000000000001')<>4
    OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.record_versions WHERE record_key LIKE 'rating:%')
    OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.save_receipts WHERE event_id='b3000000-0000-0000-0000-000000000001')
    OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.write_intents) THEN
    RAISE EXCEPTION 'Overflow rejection changed existing rating or protocol metadata'; END IF;
  IF (SELECT typing_best FROM public.kg_chart_user_prefs WHERE user_id='10000000-0000-0000-0000-000000000002')
     IS DISTINCT FROM '{"ja":{"food":7},"my":{"food":2}}'::jsonb THEN
    RAISE EXCEPTION 'Audio patch lost other-language typing history'; END IF;
  UPDATE kg_chart_ol1b_private.record_versions SET version=9007199254740989
    WHERE uid='10000000-0000-0000-0000-000000000002' AND record_key='audio';
END $$;
SET LOCAL ROLE authenticated;
DO $$ DECLARE result jsonb; BEGIN
  result:=public.kg_chart_ol1b_save_progress(1,
    'b3000000-0000-0000-0000-000000000005',9007199254740989,'audio',NULL,NULL,
    '{"audio_voice":"m","audio_muted":false}');
  IF result->>'record_version'<>'9007199254740990' THEN RAISE EXCEPTION 'Final ordinary record version changed precision'; END IF;
  PERFORM public.ol1b_edge_expect_failure($q$
    SELECT public.kg_chart_ol1b_save_progress(1,
      'b3000000-0000-0000-0000-000000000006',9007199254740990,'audio',NULL,NULL,
      '{"audio_voice":"f","audio_muted":false}')
  $q$,'22');
END $$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
SELECT 'OL1B_SAVE_EDGE_CASES_PASS: choice authorization, typed JSON, old history, late rollback, record overflow, preferences preservation';
