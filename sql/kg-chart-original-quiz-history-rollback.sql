-- Withdraw only the reviewed history function, preserving every quiz record.
BEGIN;
SELECT kg_chart_ol1b_private.lock_gate_exclusive();
DO $guard$
DECLARE f pg_proc%ROWTYPE;
BEGIN
 SELECT * INTO STRICT f FROM pg_proc WHERE oid='public.kg_chart_ol2_recent_word_quizzes(bigint,text)'::regprocedure;
 IF f.prosrc IS DISTINCT FROM $expected$
DECLARE caller jsonb; summaries jsonb;
BEGIN
 IF current_setting('transaction_isolation') <> 'read committed' THEN
   RAISE EXCEPTION 'Current authorization required' USING ERRCODE='25001';
 END IF;
 caller := kg_chart_ol1b_private.lock_caller(p_expected_revision);
 IF caller->>'mode' IS DISTINCT FROM 'restricted'
 OR kg_chart_ol1b_private.can_feature('chart') IS DISTINCT FROM true
 OR kg_chart_ol1b_private.can_feature('quiz.words') IS DISTINCT FROM true
 OR kg_chart_ol1b_private.can_language(p_language) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'Quiz history unavailable' USING ERRCODE='42501';
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(recent) ORDER BY created_at DESC,id DESC),'[]'::jsonb)
 INTO summaries FROM (
   SELECT s.id,s.topic_id,s.quiz_type,s.total_questions,s.correct_answers,s.difficulty,s.created_at,s.completed_at
   FROM public.kg_chart_quiz_sessions s
   WHERE s.user_id=(caller->>'uid')::uuid AND s.language_code=p_language
     AND kg_chart_ol1b_private.quiz_feature(s.quiz_type)='quiz.words'
     AND (s.topic_id IS NULL OR kg_chart_ol1b_private.can_topic(p_language,s.topic_id))
     AND s.total_questions BETWEEN 1 AND 500
     AND s.total_questions=(SELECT count(*) FROM public.kg_chart_quiz_answers a WHERE a.session_id=s.id)
     AND NOT EXISTS (
       SELECT FROM public.kg_chart_quiz_answers a WHERE a.session_id=s.id AND (
         a.sentence_id IS NOT NULL OR kg_chart_ol1b_private.can_vocab(p_language,a.vocabulary_id) IS DISTINCT FROM true
         OR (a.user_answer_vocabulary_id IS NOT NULL AND kg_chart_ol1b_private.can_vocab(p_language,a.user_answer_vocabulary_id) IS DISTINCT FROM true)
         OR (a.selected_vocabulary_id IS NOT NULL AND NOT EXISTS (
           SELECT FROM public.kg_chart_vocabulary v WHERE v.id::text=a.selected_vocabulary_id
           AND kg_chart_ol1b_private.can_vocab(p_language,v.id)))))
   ORDER BY s.created_at DESC,s.id DESC LIMIT 5
 ) recent;
 RETURN jsonb_build_object('contract',1,'owner_id',caller->>'uid','permission_revision',p_expected_revision,
   'language_code',p_language,'sessions',summaries);
END $expected$ OR NOT f.prosecdef
 OR f.proowner <> 'postgres'::regrole OR f.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog'] THEN
   RAISE EXCEPTION 'Recent quiz history definition differs from reviewed version';
 END IF;
END $guard$;
DROP FUNCTION public.kg_chart_ol2_recent_word_quizzes(bigint,text) RESTRICT;
COMMIT;
