-- Disposable PostgreSQL fixture only. SQL-role claims are not native JWT proof.
-- Every learner, quiz capture, preference and report below is fictional; the transaction rolls back.
\set ON_ERROR_STOP on
DO $$ BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres'
 OR (SELECT count(*) FROM auth.users)<>9
 OR EXISTS(SELECT FROM auth.users WHERE email IS NULL OR email NOT LIKE '%@example.invalid')
 OR to_regrole('kg_chart_fasttrack_guest') IS NOT NULL
 OR EXISTS(SELECT FROM kg_chart_ol1b_private.learners) THEN
  RAISE EXCEPTION 'Fresh disposable fictional fixture required';
 END IF;
END $$;
\ir kg-friend-fasttrack-fixture.sql
\ir kg-friend-fasttrack-acl.sql
BEGIN;
CREATE FUNCTION pg_temp.quiz_assert(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%',label; END IF;
END $$;
CREATE FUNCTION pg_temp.quiz_deny(stmt text,expected_state text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$ BEGIN
 BEGIN EXECUTE stmt;
 EXCEPTION WHEN OTHERS THEN
  IF SQLSTATE=expected_state THEN RETURN; END IF;
  RAISE;
 END;
 RAISE EXCEPTION 'Expected refusal %: %',expected_state,stmt;
END $$;
DO $$ BEGIN
 EXECUTE format('GRANT USAGE ON SCHEMA %I TO kg_chart_fasttrack_guest',
  (SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END $$;
CREATE FUNCTION pg_temp.quiz_additions() RETURNS oid[] LANGUAGE sql AS $$
 SELECT ARRAY['public.kg_chart_ol1b_save_quiz(bigint,jsonb)'::regprocedure::oid]
$$;
CREATE FUNCTION pg_temp.quiz_routines() RETURNS oid[] LANGUAGE sql AS $$
 SELECT array_agg(p.oid ORDER BY p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname NOT IN('pg_catalog','information_schema')
  AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
  AND has_schema_privilege('kg_chart_fasttrack_guest',n.oid,'USAGE')
  AND has_function_privilege('kg_chart_fasttrack_guest',p.oid,'EXECUTE')
$$;
CREATE FUNCTION pg_temp.quiz_state() RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
DECLARE t record; rows jsonb; result jsonb:='{}';
BEGIN
 FOR t IN SELECT n.nspname,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relkind='r' AND ((n.nspname='public' AND c.relname LIKE 'kg_chart_%')
   OR n.nspname IN('kg_chart_ol1b_private','kg_chart_fasttrack_private')
   OR (n.nspname='auth' AND c.relname='users')) ORDER BY n.nspname,c.relname LOOP
  EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text),''[]'') FROM %I.%I r',t.nspname,t.relname) INTO rows;
  result:=result||jsonb_build_object(t.nspname||'.'||t.relname,rows);
 END LOOP;
 RETURN result;
END $$;
CREATE FUNCTION pg_temp.quiz_acl() RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object(
  'roles',(SELECT jsonb_agg(to_jsonb(r) ORDER BY oid) FROM pg_roles r),
  'memberships',(SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY roleid,member,grantor),'[]') FROM pg_auth_members m),
  'schemas',(SELECT jsonb_agg(jsonb_build_array(oid,nspacl) ORDER BY oid) FROM pg_namespace),
  'relations',(SELECT jsonb_agg(jsonb_build_array(c.oid,c.relacl,c.relrowsecurity,c.relforcerowsecurity) ORDER BY c.oid)
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname NOT LIKE 'pg_temp_%' AND n.nspname NOT LIKE 'pg_toast%'),
  'columns',(SELECT jsonb_agg(jsonb_build_array(a.attrelid,a.attnum,a.attacl) ORDER BY a.attrelid,a.attnum)
   FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname NOT LIKE 'pg_temp_%' AND n.nspname NOT LIKE 'pg_toast%'),
  'routines',(SELECT jsonb_agg(jsonb_build_array(p.oid,p.proacl) ORDER BY p.oid)
   FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname NOT LIKE 'pg_temp_%' AND NOT p.oid=ANY(pg_temp.quiz_additions())))
$$;
CREATE FUNCTION pg_temp.quiz_contracts() RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname NOT LIKE 'pg_temp_%' AND n.nspname NOT IN('pg_catalog','information_schema')
$$;
CREATE FUNCTION pg_temp.quiz_payload(slot integer,mode text DEFAULT 'english_to_native',n integer DEFAULT 1)
RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('session',jsonb_build_object('id',md5('quiz-session:'||slot)::uuid,
  'language_code','my','topic_id','food','quiz_type',mode,'total_questions',n,'correct_answers',n,
  'created_at','2026-12-07T01:00:00Z','completed_at','2026-12-07T01:00:10Z','time_spent_seconds',10,'difficulty',1),
  'answers',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',md5('quiz-answer:'||slot||':'||i)::uuid,
   'vocabulary_id','20000000-0000-0000-0000-000000000001',
   'user_answer_vocabulary_id','20000000-0000-0000-0000-000000000001',
   'selected_vocabulary_id','20000000-0000-0000-0000-000000000001','is_correct',true,
   'answer_text','Fictional reported answer','response_time_ms',1000,
   'created_at','2026-12-07T01:00:01Z','answered_at','2026-12-07T01:00:01Z') ORDER BY i),'[]')
   FROM generate_series(1,n) i))
$$;
CREATE FUNCTION pg_temp.quiz_study_check(rev bigint,slot integer) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r jsonb; a jsonb; p jsonb; BEGIN
 r:=public.kg_chart_ol1b_progress_state(rev,'audio',NULL,NULL);
 a:=public.kg_chart_ol1b_save_progress(rev,md5('audio:'||slot)::uuid,(r->>'record_version')::bigint,
   'audio',NULL,NULL,'{"audio_voice":"f","audio_muted":true}');
 IF a->>'saved'<>'true' OR public.kg_chart_ol1b_progress_state(rev,'audio',NULL,NULL)->'value'
   IS DISTINCT FROM '{"audio_voice":"f","audio_muted":true}'::jsonb THEN RAISE EXCEPTION 'Existing audio control failed'; END IF;
 p:=jsonb_build_array(jsonb_build_object('id',md5('flag:'||slot)::uuid,'language_code','my',
  'vocabulary_id','20000000-0000-0000-0000-000000000001','reason','Fictional report'));
 a:=public.kg_chart_ol1b_submit_flags(rev,md5('flag-event:'||slot)::uuid,p);
 IF a->>'saved'<>'true' OR a->>'flag_count'<>'1' THEN RAISE EXCEPTION 'Existing word report failed'; END IF;
END $$;
-- Build the reviewed current eight-RPC predecessor only in this disposable DB.
\ir ../../sql/kg-chart-restricted-media-access.sql
\ir ../../sql/kg-chart-restricted-study-access.sql
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_olr1a_review_new_learner('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 PERFORM public.kg_chart_olr1a_enroll_new_learner('10000000-0000-0000-0000-000000000006','outsider@example.invalid',
  r->>'review_digest','Fictional word-quiz fixture',0,ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]');
END $$;
RESET ROLE;
-- Retain invented pre-existing history, including a now-unassigned selected
-- answer. R2 is held: neither raw history nor the old authenticated RPC may expose it.
INSERT INTO kg_chart_ol1b_private.write_intents
 SELECT txid_current(),'10000000-0000-0000-0000-000000000006',t FROM unnest(ARRAY[
  'kg_chart_quiz_sessions','kg_chart_quiz_answers','kg_chart_user_ratings','kg_chart_topic_completions','kg_chart_user_prefs']) t;
INSERT INTO public.kg_chart_quiz_sessions(id,user_id,language_code,topic_id,quiz_type,total_questions,correct_answers)
 VALUES('c2070000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000006','my','food','english_to_native',1,0);
INSERT INTO public.kg_chart_quiz_answers(id,session_id,vocabulary_id,selected_vocabulary_id,answer_text,is_correct)
 VALUES('c2070000-0000-4000-8000-000000000002','c2070000-0000-4000-8000-000000000001',
  '20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','Retained historical choice',false);
INSERT INTO public.kg_chart_user_ratings(id,user_id,vocabulary_id,language_code,rating,review_count)
 VALUES('c2070000-0000-4000-8000-000000000003','10000000-0000-0000-0000-000000000006','20000000-0000-0000-0000-000000000001','my',4,2);
INSERT INTO public.kg_chart_topic_completions(user_id,language_code,topic_id)
 VALUES('10000000-0000-0000-0000-000000000006','my','food');
INSERT INTO public.kg_chart_user_prefs(user_id,audio_voice,audio_muted,typing_best)
 VALUES('10000000-0000-0000-0000-000000000006','m',false,'{"ja":{"food":17},"my":{"food":5}}');
DELETE FROM kg_chart_ol1b_private.write_intents WHERE txid=txid_current();
CREATE TEMP TABLE original_boundary AS SELECT pg_temp.quiz_routines() AS routines,pg_temp.quiz_acl() AS acl,
 pg_temp.quiz_contracts() AS contracts,pg_temp.quiz_state() AS state;
SELECT pg_temp.quiz_assert(cardinality(routines)=8,'Current eight-RPC boundary missing') FROM original_boundary;

SAVEPOINT refusal;
ALTER FUNCTION kg_chart_ol1b_private.require_admin() SECURITY INVOKER;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-word-quiz.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='55000','Admin requirement drift accepted');
RELEASE refusal;

SAVEPOINT refusal;
ALTER FUNCTION kg_chart_ol1b_private.verified_admin() SECURITY INVOKER;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-word-quiz.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='55000','Admin predicate drift accepted');
RELEASE refusal;

SAVEPOINT refusal;
GRANT SELECT ON public.fasttrack_fixture_auth_only TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-word-quiz.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='42501','Table privilege leak accepted');
RELEASE refusal;

SAVEPOINT refusal;
GRANT SELECT(label) ON public.fasttrack_fixture_public_columns TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-word-quiz.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='42501','Column privilege leak accepted');
RELEASE refusal;

SAVEPOINT refusal;
GRANT USAGE ON SEQUENCE public.fasttrack_fixture_public_seq TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-word-quiz.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='42501','Sequence privilege leak accepted');
RELEASE refusal;

SAVEPOINT refusal;
GRANT EXECUTE ON FUNCTION public.fasttrack_fixture_public_extra() TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-word-quiz.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='42501','Extra executable routine accepted');
RELEASE refusal;

SAVEPOINT refusal;
GRANT authenticated TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-word-quiz.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='42501','Authenticated role membership accepted');
RELEASE refusal;

SAVEPOINT refusal;
ALTER FUNCTION public.kg_chart_ol1b_save_quiz(bigint,jsonb) SECURITY INVOKER;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-word-quiz.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='55000','Quiz RPC metadata drift accepted');
RELEASE refusal;

SAVEPOINT refusal;
ALTER FUNCTION kg_chart_ol1b_private.can_history(uuid,text) SECURITY INVOKER;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-word-quiz.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='55000','History authorization drift accepted');
RELEASE refusal;

SAVEPOINT refusal;
ALTER TABLE public.kg_chart_quiz_answers DISABLE ROW LEVEL SECURITY;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-word-quiz.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='55000','Quiz answer RLS drift accepted');
RELEASE refusal;

SAVEPOINT refusal;
ALTER POLICY ol1b_read ON public.kg_chart_quiz_sessions USING (true);
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-word-quiz.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='55000','Authenticated history policy drift accepted');
RELEASE refusal;

SAVEPOINT refusal;
DROP TRIGGER ol1b_history_guard ON public.kg_chart_quiz_answers;
CREATE TRIGGER ol1b_history_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_quiz_answers
 FOR EACH ROW WHEN (false) EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_guard();
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-word-quiz.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='55000','Conditional history guard accepted');
RELEASE refusal;

SELECT pg_temp.quiz_assert(pg_temp.quiz_state()=state AND pg_temp.quiz_acl()=acl
 AND pg_temp.quiz_contracts()=contracts,'Refused setup altered the predecessor') FROM original_boundary;
\ir ../../sql/kg-chart-restricted-word-quiz.sql
SELECT pg_temp.quiz_assert(pg_temp.quiz_state()=state AND pg_temp.quiz_acl()=acl,
 'Quiz overlay automatically changed records, profiles, grants or other permissions') FROM original_boundary;
SELECT pg_temp.quiz_assert(pg_temp.quiz_routines()=(SELECT array_agg(p ORDER BY p)
 FROM unnest(routines||pg_temp.quiz_additions()) x(p)),'Exact nine-RPC boundary missing') FROM original_boundary;
SELECT pg_temp.quiz_assert((SELECT count(*) FROM auth.users)=9 AND
 (SELECT array_agg(feature_key ORDER BY feature_key) FROM public.kg_chart_access_features WHERE email='outsider@example.invalid')=ARRAY['chart']::text[],
 'Overlay created an account or automatically granted quiz');

-- Both exact canonical feature sets retain the prior language/topic validation.
SELECT kg_chart_ol1b_private.validate_grants(ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart']);
SELECT kg_chart_ol1b_private.validate_grants(ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart','quiz.words']);
DO $$ DECLARE bad text; BEGIN
 FOREACH bad IN ARRAY ARRAY['NULL','ARRAY[]::text[]','ARRAY[''quiz.words'']','ARRAY[''quiz.words'',''chart'']',
  'ARRAY[''chart'',''chart'']','ARRAY[''chart'',''quiz.words'',''quiz.words'']','ARRAY[''chart'',''progress'']',
  'ARRAY[''chart'',''quiz.words'',''progress'']','ARRAY[''chart'',''quiz.sentences'']','ARRAY[''chart'',''offline.pack'']'] LOOP
  PERFORM pg_temp.quiz_deny(format('SELECT kg_chart_ol1b_private.validate_grants(ARRAY[''my''],%L,%s)',
   '[{"language_code":"my","topic_id":"food"}]',bad),'22023');
 END LOOP;
 PERFORM pg_temp.quiz_deny($q$SELECT kg_chart_ol1b_private.validate_grants(ARRAY['my','my'],'[]',ARRAY['chart','quiz.words'])$q$,'22023');
 PERFORM pg_temp.quiz_deny($q$SELECT kg_chart_ol1b_private.validate_grants(ARRAY['te'],'[]',ARRAY['chart','quiz.words'])$q$,'22023');
 PERFORM pg_temp.quiz_deny($q$SELECT kg_chart_ol1b_private.validate_grants(ARRAY['my'],'[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart','quiz.words'])$q$,'22023');
 PERFORM pg_temp.quiz_deny($q$SELECT kg_chart_ol1b_private.validate_grants(ARRAY['my'],'[{"language_code":"my","topic_id":"missing"}]',ARRAY['chart','quiz.words'])$q$,'22023');
END $$;
SAVEPOINT catalog_unavailable;
UPDATE public.kg_chart_access_feature_catalog SET is_active=false WHERE feature_key='quiz.words';
SELECT pg_temp.quiz_deny($q$SELECT kg_chart_ol1b_private.validate_grants(ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart','quiz.words'])$q$,'22023');
SELECT kg_chart_ol1b_private.validate_grants(ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart']);
ROLLBACK TO catalog_unavailable;
RELEASE catalog_unavailable;

-- Existing reviewed publication shares the two-set validator, whereas a fresh
-- enrollment still always starts with Chart. Both fictional cases roll back.
SAVEPOINT reviewed_publication;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
 PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',
  r->>'digest','Fictional reviewed ownership',(r->>'revision')::bigint,ARRAY['ja'],
  '[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart','quiz.words']);
 r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
 IF r->'features'<>'["chart","quiz.words"]'::jsonb THEN RAISE EXCEPTION 'Reviewed publication did not share bounded validator'; END IF;
END $$;
RESET ROLE;
ROLLBACK TO reviewed_publication;
RELEASE reviewed_publication;
SAVEPOINT new_enrollment;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES('10000000-0000-0000-0000-000000000010','new-quiz@example.invalid',now());
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_olr1a_review_new_learner('10000000-0000-0000-0000-000000000010','new-quiz@example.invalid');
 PERFORM public.kg_chart_olr1a_enroll_new_learner('10000000-0000-0000-0000-000000000010','new-quiz@example.invalid',
  r->>'review_digest','Fictional fresh enrollment',0,ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]');
 r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000010','new-quiz@example.invalid');
 IF r->'features'<>'["chart"]'::jsonb THEN RAISE EXCEPTION 'New enrollment automatically granted quiz'; END IF;
END $$;
RESET ROLE;
ROLLBACK TO new_enrollment;
RELEASE new_enrollment;

-- Execute as the actual guest role. Merely adding the RPC never grants quiz.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE kg_chart_fasttrack_guest;
SELECT pg_temp.quiz_deny('SELECT public.kg_chart_ol1b_save_quiz(1,pg_temp.quiz_payload(1))','42501');
SELECT pg_temp.quiz_study_check(1,1);
RESET ROLE;
-- A pre-refresh authenticated token is equally denied without quiz.words.
SET LOCAL ROLE authenticated;
SELECT pg_temp.quiz_deny('SELECT public.kg_chart_ol1b_save_quiz(1,pg_temp.quiz_payload(1))','42501');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol1b_replace_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid',1,
  ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart','quiz.words']);
 IF r->>'revision'<>'2' THEN RAISE EXCEPTION 'Adding quiz did not advance permission revision'; END IF;
 r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 IF r->>'revision'<>'2' OR r->'features'<>'["chart","quiz.words"]'::jsonb
 OR r->'languages'<>'["my"]'::jsonb OR r->'topics'<>'[{"language_code":"my","topic_id":"food"}]'::jsonb THEN
  RAISE EXCEPTION 'Quiz grant readback differs'; END IF;
 PERFORM pg_temp.quiz_deny($q$SELECT public.kg_chart_ol1b_replace_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid',1,ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart'])$q$,'PT409');
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE kg_chart_fasttrack_guest;
DO $$ DECLARE p jsonb; a jsonb; bad jsonb; mode text; slot integer:=1; BEGIN
 IF public.kg_chart_u3_my_access_snapshot()->'features'<>'["chart","quiz.words"]'::jsonb THEN
  RAISE EXCEPTION 'Learner did not read back optional quiz'; END IF;
 p:=pg_temp.quiz_payload(1);
 a:=public.kg_chart_ol1b_save_quiz(2,p);
 IF a IS DISTINCT FROM jsonb_build_object('contract',1,'session_id',md5('quiz-session:1')::uuid,
  'permission_revision',2,'answer_count',1,'saved',true,'progression_evidence',false)
  OR public.kg_chart_ol1b_save_quiz(2,p) IS DISTINCT FROM a THEN RAISE EXCEPTION 'Quiz receipt/replay differs'; END IF;
 PERFORM pg_temp.quiz_deny('SELECT public.kg_chart_ol1b_save_quiz(1,pg_temp.quiz_payload(1))','PT409');
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_save_quiz(2,%L::jsonb)',jsonb_set(p,'{answers,0,answer_text}','"changed"')),'PT409');
 -- Preserve all eight existing reported-history modes; this is wider than UI.
 FOREACH mode IN ARRAY ARRAY['native_to_image','image_to_native','devanagari_to_image',
  'english_to_native','listen_to_image','listen_to_native','word_builder','type_word'] LOOP
  slot:=slot+1;
  a:=public.kg_chart_ol1b_save_quiz(2,pg_temp.quiz_payload(slot,mode));
  IF a->>'saved'<>'true' OR a->>'progression_evidence'<>'false' THEN RAISE EXCEPTION 'Existing API word mode changed: %',mode; END IF;
 END LOOP;
 -- Optional topic and an assigned answer differing from the question remain
 -- valid reported history. The server does not treat correctness as evidence.
 p:=pg_temp.quiz_payload(20,'type_word') #- '{session,topic_id}';
 p:=jsonb_set(jsonb_set(p,'{answers,0,user_answer_vocabulary_id}','"20000000-0000-0000-0000-000000000002"'),
  '{answers,0,selected_vocabulary_id}','"20000000-0000-0000-0000-000000000002"');
 PERFORM public.kg_chart_ol1b_save_quiz(2,p);
 a:=public.kg_chart_ol1b_save_quiz(2,pg_temp.quiz_payload(30,'english_to_native',500));
 IF a->>'answer_count'<>'500' THEN RAISE EXCEPTION 'Existing 500-answer API bound changed'; END IF;
 PERFORM pg_temp.quiz_deny('SELECT public.kg_chart_ol1b_save_quiz(2,pg_temp.quiz_payload(31,''english_to_native'',501))','22023');
 PERFORM pg_temp.quiz_deny('SELECT public.kg_chart_ol1b_save_quiz(2,pg_temp.quiz_payload(31,''english_to_native'',0))','22023');
 PERFORM pg_temp.quiz_deny('SELECT public.kg_chart_ol1b_save_quiz(2,pg_temp.quiz_payload(31,''sentence_to_meaning''))','42501');
 PERFORM pg_temp.quiz_deny('SELECT public.kg_chart_ol1b_save_quiz(2,pg_temp.quiz_payload(31,''timed''))','22023');
 p:=pg_temp.quiz_payload(31);
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_save_quiz(2,%L::jsonb)',jsonb_set(p,'{session,user_id}','"10000000-0000-0000-0000-000000000002"')),'22023');
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_save_quiz(2,%L::jsonb)',jsonb_set(p,'{session,language_code}','"ja"')),'42501');
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_save_quiz(2,%L::jsonb)',jsonb_set(p,'{session,topic_id}','"friends"')),'42501');
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_save_quiz(2,%L::jsonb)',jsonb_set(p,'{answers,0,vocabulary_id}','"20000000-0000-0000-0000-000000000003"')),'42501');
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_save_quiz(2,%L::jsonb)',jsonb_set(p,'{answers,0,user_answer_vocabulary_id}','"20000000-0000-0000-0000-000000000003"')),'42501');
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_save_quiz(2,%L::jsonb)',jsonb_set(p,'{answers,0,selected_vocabulary_id}','"20000000-0000-0000-0000-000000000003"')),'42501');
 PERFORM pg_temp.quiz_deny('SELECT public.kg_chart_ol1b_progress_state(2,''rating'',''my'',''20000000-0000-0000-0000-000000000001'')','42501');
 PERFORM pg_temp.quiz_deny($q$SELECT public.kg_chart_ol1b_save_progress(2,'c2070000-0000-4000-8000-000000000099',0,'rating','my','20000000-0000-0000-0000-000000000001','{"rating":5}')$q$,'42501');
 PERFORM pg_temp.quiz_deny('SELECT * FROM public.kg_chart_quiz_sessions','42501');
 PERFORM pg_temp.quiz_deny('SELECT * FROM public.kg_chart_quiz_answers','42501');
 PERFORM pg_temp.quiz_deny('SELECT * FROM public.kg_chart_topic_completions','42501');
 PERFORM pg_temp.quiz_deny('SELECT * FROM public.kg_chart_user_ratings','42501');
 PERFORM pg_temp.quiz_deny('SELECT * FROM public.kg_chart_my_answers(''my'')','42501');
 PERFORM pg_temp.quiz_deny('SELECT * FROM kg_chart_ol1b_private.save_receipts','42501');
 PERFORM pg_temp.quiz_study_check(2,2);
END $$;
RESET ROLE;
-- The pre-refresh authenticated SQL role can call the unchanged save RPC only
-- within the same current assignment, but still cannot read retained history.
SET LOCAL ROLE authenticated;
DO $$ DECLARE a jsonb; BEGIN
 a:=public.kg_chart_ol1b_save_quiz(2,pg_temp.quiz_payload(40));
 IF a->>'saved'<>'true' OR a->>'progression_evidence'<>'false' THEN RAISE EXCEPTION 'Old token role save failed'; END IF;
 IF EXISTS(SELECT FROM public.kg_chart_quiz_sessions) OR EXISTS(SELECT FROM public.kg_chart_quiz_answers)
 OR EXISTS(SELECT FROM public.kg_chart_user_ratings) OR EXISTS(SELECT FROM public.kg_chart_topic_completions)
 OR EXISTS(SELECT FROM public.kg_chart_my_answers('my')) THEN RAISE EXCEPTION 'Old authenticated token exposed history'; END IF;
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_save_quiz(2,%L::jsonb)',jsonb_set(pg_temp.quiz_payload(41),'{answers,0,selected_vocabulary_id}','"20000000-0000-0000-0000-000000000003"')),'42501');
 PERFORM pg_temp.quiz_deny('SELECT public.kg_chart_ol1b_progress_state(2,''rating'',''my'',''20000000-0000-0000-0000-000000000001'')','42501');
 PERFORM pg_temp.quiz_deny($q$INSERT INTO public.kg_chart_quiz_sessions(id,user_id,language_code,quiz_type,total_questions)
 VALUES('c2070000-0000-4000-8000-000000000098','10000000-0000-0000-0000-000000000006','my','english_to_native',1)$q$,'42501');
END $$;
RESET ROLE;
SELECT pg_temp.quiz_assert((SELECT count(*)=2 AND bool_and(
 s.user_id='10000000-0000-0000-0000-000000000006'::uuid
 AND r.uid='10000000-0000-0000-0000-000000000006'::uuid AND r.kind='quiz')
 FROM public.kg_chart_quiz_sessions s JOIN kg_chart_ol1b_private.save_receipts r ON r.event_id=s.id
 WHERE s.id=ANY(ARRAY[md5('quiz-session:1')::uuid,md5('quiz-session:40')::uuid])),
 'Guest or authenticated-token capture/receipt stored an owner other than the verified caller');
SELECT pg_temp.quiz_assert(NOT EXISTS(SELECT FROM kg_chart_ol1b_private.write_intents),'Quiz leaked write intent');
-- All pre-existing history, including other accounts and the held selected answer,
-- must survive. Tables untouched by reported quiz/audio/flags stay byte-equal.
DO $$ DECLARE pair record; current_state jsonb:=pg_temp.quiz_state(); before_state jsonb; BEGIN
 SELECT state INTO before_state FROM original_boundary;
 FOR pair IN SELECT * FROM jsonb_each(before_state) LOOP
  IF pair.key IN ('public.kg_chart_quiz_sessions','public.kg_chart_quiz_answers') THEN
   IF NOT current_state->pair.key @> pair.value THEN RAISE EXCEPTION 'Retained quiz history changed'; END IF;
  ELSIF pair.key IN ('public.kg_chart_user_ratings','public.kg_chart_topic_completions','public.kg_chart_pronunciation_attempts',
   'public.kg_chart_user_levels','public.kg_chart_topic_unlocks','public.kg_chart_progress_resets','public.kg_chart_reviews','auth.users') THEN
   IF current_state->pair.key IS DISTINCT FROM pair.value THEN RAISE EXCEPTION 'Existing non-quiz history/account changed: %',pair.key; END IF;
  END IF;
 END LOOP;
END $$;
SELECT pg_temp.quiz_assert((SELECT typing_best FROM public.kg_chart_user_prefs WHERE user_id='10000000-0000-0000-0000-000000000006')
 ='{"ja":{"food":17},"my":{"food":5}}'::jsonb,'Quiz/audio changed typing history');

-- A full inverse refuses active quiz grants and has no partial effect.
CREATE TEMP TABLE before_refusal AS SELECT pg_temp.quiz_state() AS state,pg_temp.quiz_contracts() AS contracts;
SAVEPOINT refusal;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-word-quiz-rollback.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='42501','Inverse accepted an active quiz profile');
RELEASE refusal;
SELECT pg_temp.quiz_assert(pg_temp.quiz_state()=state AND pg_temp.quiz_contracts()=contracts,'Refused inverse partially changed state') FROM before_refusal;

-- Both closure states retain quiz grants/history but immediately deny all saves.
-- Disabled restores with quiz; revoked restores without it, each with readback.
DO $$ DECLARE closing text; r jsonb; rev bigint:=2; restored_features text[]; role_name text; event jsonb; BEGIN
 FOREACH closing IN ARRAY ARRAY['disabled','revoked'] LOOP
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
  SET LOCAL ROLE authenticated;
  r:=public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,closing);
  rev:=(r->>'revision')::bigint;
  r:=public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
  IF r->>'revision'<>rev::text OR r->>'state'<>closing OR r->'features'<>'["chart","quiz.words"]'::jsonb
   OR r->>'restore_available'<>'true' THEN RAISE EXCEPTION 'Quiz closure readback cannot restore'; END IF;
  RESET ROLE;
  event:=public.kg_chart_fasttrack_token_hook('{"user_id":"10000000-0000-0000-0000-000000000006","claims":{"sub":"10000000-0000-0000-0000-000000000006","role":"authenticated"}}');
  IF event->'claims'->>'role'<>'kg_chart_fasttrack_guest' THEN RAISE EXCEPTION 'Closure changed token classification'; END IF;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
  FOREACH role_name IN ARRAY ARRAY['kg_chart_fasttrack_guest','authenticated'] LOOP
   EXECUTE format('SET LOCAL ROLE %I',role_name);
   PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_save_quiz(%s,pg_temp.quiz_payload(60))',rev),'42501');
   PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_progress_state(%s,''audio'',NULL,NULL)',rev),'42501');
   PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_submit_flags(%s,%L,''[]''::jsonb)',rev,'c2070000-0000-4000-8000-000000000099'),'42501');
   RESET ROLE;
  END LOOP;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
  SET LOCAL ROLE authenticated;
  restored_features:=CASE WHEN closing='disabled' THEN ARRAY['chart','quiz.words'] ELSE ARRAY['chart'] END;
  r:=public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,'active',
   ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',restored_features);
  rev:=(r->>'revision')::bigint;
  r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
  IF r->>'revision'<>rev::text OR r->'features'<>to_jsonb(restored_features) THEN RAISE EXCEPTION 'Restore feature readback differs'; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
  SET LOCAL ROLE kg_chart_fasttrack_guest;
  IF closing='disabled' THEN PERFORM public.kg_chart_ol1b_save_quiz(rev,pg_temp.quiz_payload(61));
  ELSE PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_save_quiz(%s,pg_temp.quiz_payload(62))',rev),'42501'); END IF;
  RESET ROLE;
 END LOOP;
END $$;
-- Explicit replacement can add and remove quiz without changing assignment.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE rev bigint; r jsonb; BEGIN
 r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 rev:=(r->>'revision')::bigint;
 r:=public.kg_chart_ol1b_replace_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,
  ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart','quiz.words']);
 IF (r->>'revision')::bigint<>rev+1 THEN RAISE EXCEPTION 'Re-add revision differs'; END IF;
 r:=public.kg_chart_ol1b_replace_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev+1,
  ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart']);
 IF (r->>'revision')::bigint<>rev+2 THEN RAISE EXCEPTION 'Removal revision differs'; END IF;
 r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 IF r->'features'<>'["chart"]'::jsonb THEN RAISE EXCEPTION 'Removal readback retained quiz'; END IF;
END $$;
RESET ROLE;

-- A disabled/revoked quiz profile blocks full inverse even when no active
-- profile holds quiz. Disabling the feature catalog still permits explicit
-- narrowing to Chart on restore. All scenarios below are savepoint-local.

SAVEPOINT closed_inverse;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE rev bigint; r jsonb; BEGIN
 r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 rev:=(r->>'revision')::bigint;
 r:=public.kg_chart_ol1b_replace_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,
  ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart','quiz.words']);
 PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev+1,'disabled');
END $$;
RESET ROLE;
SAVEPOINT refusal;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-word-quiz-rollback.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='42501','Inverse accepted a disabled quiz profile');
RELEASE refusal;
UPDATE public.kg_chart_access_feature_catalog SET is_active=false WHERE feature_key='quiz.words';
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; rev bigint; BEGIN
 r:=public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 rev:=(r->>'revision')::bigint;
 IF r->>'restore_available'<>'true' OR r->'features'<>'["chart","quiz.words"]'::jsonb THEN
  RAISE EXCEPTION 'Inactive quiz incorrectly prevented explicit Chart restoration'; END IF;
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_learner_lifecycle(%L,%L,%s,''active'',ARRAY[''my''],%L,ARRAY[''chart'',''quiz.words''])',
  '10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,'[{"language_code":"my","topic_id":"food"}]'),'22023');
 PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,'active',
  ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart']);
 r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 IF r->'features'<>'["chart"]'::jsonb THEN RAISE EXCEPTION 'Explicit restore failed to narrow quiz'; END IF;
END $$;
RESET ROLE;
ROLLBACK TO closed_inverse;
RELEASE closed_inverse;

SAVEPOINT closed_inverse;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE rev bigint; r jsonb; BEGIN
 r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 rev:=(r->>'revision')::bigint;
 r:=public.kg_chart_ol1b_replace_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,
  ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart','quiz.words']);
 PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev+1,'revoked');
END $$;
RESET ROLE;
SAVEPOINT refusal;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-word-quiz-rollback.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='42501','Inverse accepted a revoked quiz profile');
RELEASE refusal;
UPDATE public.kg_chart_access_feature_catalog SET is_active=false WHERE feature_key='quiz.words';
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; rev bigint; BEGIN
 r:=public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 rev:=(r->>'revision')::bigint;
 IF r->>'restore_available'<>'true' OR r->'features'<>'["chart","quiz.words"]'::jsonb THEN
  RAISE EXCEPTION 'Inactive quiz incorrectly prevented explicit Chart restoration'; END IF;
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_learner_lifecycle(%L,%L,%s,''active'',ARRAY[''my''],%L,ARRAY[''chart'',''quiz.words''])',
  '10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,'[{"language_code":"my","topic_id":"food"}]'),'22023');
 PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,'active',
  ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart']);
 r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 IF r->'features'<>'["chart"]'::jsonb THEN RAISE EXCEPTION 'Explicit restore failed to narrow quiz'; END IF;
END $$;
RESET ROLE;
ROLLBACK TO closed_inverse;
RELEASE closed_inverse;

-- Stale and current guest/authenticated sessions cannot save after removal.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
DO $$ DECLARE rev bigint; role_name text; BEGIN
 FOREACH role_name IN ARRAY ARRAY['kg_chart_fasttrack_guest','authenticated'] LOOP
  EXECUTE format('SET LOCAL ROLE %I',role_name);
  rev:=(public.kg_chart_u3_my_access_snapshot()->>'revision')::bigint;
  PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_save_quiz(%s,pg_temp.quiz_payload(70))',rev-1),'PT409');
  PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_save_quiz(%s,pg_temp.quiz_payload(70))',rev),'42501');
  RESET ROLE;
 END LOOP;
END $$;
CREATE TEMP TABLE before_withdrawal AS SELECT pg_temp.quiz_state() AS state;
\ir ../../sql/kg-chart-restricted-word-quiz-rollback.sql
SELECT pg_temp.quiz_assert(pg_temp.quiz_state()=state,'Withdrawal rewrote accounts, assignments, quiz captures, receipts or other history') FROM before_withdrawal;
SELECT pg_temp.quiz_assert(pg_temp.quiz_routines()=routines AND pg_temp.quiz_acl()=acl AND pg_temp.quiz_contracts()=contracts,
 'Full inverse did not restore the exact eight-RPC/function boundary') FROM original_boundary;
SET LOCAL ROLE kg_chart_fasttrack_guest;
DO $$ DECLARE rev bigint; BEGIN
 rev:=(public.kg_chart_u3_my_access_snapshot()->>'revision')::bigint;
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_save_quiz(%s,pg_temp.quiz_payload(70))',rev),'42501');
 IF public.kg_chart_ol2_my_chart_topic(rev,'my','food')->'topic'->>'topic_id'<>'food' THEN RAISE EXCEPTION 'Inverse broke Chart'; END IF;
 PERFORM public.kg_chart_ol2_my_chart_media(rev,'my','food','20000000-0000-0000-0000-000000000001','audio','f');
 PERFORM pg_temp.quiz_study_check(rev,3);
END $$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
SELECT 'RESTRICTED_WORD_QUIZ_PASS: exact eight/nine/eight; both bounded feature sets; existing eight-mode API and 500-answer bound; no automatic grants; guest/old-token authorization; no history/progress exposure; closure/restoration; S2/S3 preserved; full withdrawal retains history; no hosted operations';
