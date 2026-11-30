-- OL1B authorization assertions. Fictional PostgreSQL fixture only; all changes roll back.
DO $$ BEGIN IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF; END $$;
BEGIN;
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
-- Existing legacy aggregate spans both allowed and later-ungranted topics.
INSERT INTO public.kg_chart_quiz_sessions(id,user_id,language_code,topic_id,quiz_type,total_questions,correct_answers)
 VALUES('41000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','ja',NULL,'native_to_image',2,1);
INSERT INTO public.kg_chart_quiz_answers(id,session_id,vocabulary_id,is_correct) VALUES
 ('51000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001',true),
 ('51000000-0000-0000-0000-000000000002','41000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000004',false);

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; result jsonb; BEGIN
  r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
  result:=public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',
    r->>'digest','Fictional historical ownership review',(r->>'revision')::bigint,
    ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]',
    ARRAY['chart','cards','progress','quiz.words','quiz.sentences','quiz.typing','quiz.speak','quiz.say','quiz.colours']);
  r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000003','burmese@example.invalid');
  result:=public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000003','burmese@example.invalid',
    r->>'digest','Fictional historical ownership review',(r->>'revision')::bigint,
    ARRAY['my'],'[{"language_code":"my","topic_id":"food"},{"language_code":"my","topic_id":"friends"}]',
    ARRAY['chart','progress','quiz.words','quiz.sentences']);
END $$;
-- Real role + old JWT email disagree: source ownership comes from current Auth.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SELECT set_config('request.jwt.claims','{"email":"burmese@example.invalid"}',true);
DO $$ DECLARE s jsonb; BEGIN
  s:=public.kg_chart_u3_my_access_snapshot();
  IF s->>'mode'<>'restricted' OR s->>'server_enforced'<>'true' OR s->'languages'<>'["ja"]'::jsonb THEN
    RAISE EXCEPTION 'Japanese caller snapshot leaked another language'; END IF;
  IF (SELECT array_agg(code::text ORDER BY code) FROM public.kg_chart_languages)<>ARRAY['ja']
    OR (SELECT count(*) FROM public.kg_chart_topics)<>1
    OR (SELECT count(*) FROM public.kg_chart_topic_translations)<>1
    OR (SELECT count(*) FROM public.kg_chart_vocabulary)<>2
    OR (SELECT count(*) FROM public.kg_chart_vocabulary_translations)<>2
    OR (SELECT count(*) FROM public.kg_chart_sentences)<>1
    OR (SELECT count(*) FROM public.kg_chart_colour_phrases)<>1 THEN
    RAISE EXCEPTION 'Raw content scope differs from selected language/topic/features'; END IF;
  IF (SELECT count(*) FROM public.kg_chart_quiz_sessions)<>1
    OR (SELECT count(*) FROM public.kg_chart_quiz_answers)<>1
    OR (SELECT count(*) FROM public.kg_chart_my_answers('my'))<>0
    OR (SELECT count(*) FROM public.kg_chart_my_answers('ja'))<>1
    OR (SELECT count(*) FROM public.kg_chart_flags)<>0
    OR (SELECT count(*) FROM public.kg_chart_user_prefs)<>0
    OR (SELECT count(*) FROM public.kg_chart_reviews)<>0
    OR (SELECT count(*) FROM public.kg_chart_users)<>0
    OR (SELECT count(*) FROM public.kg_chart_admins)<>0
    OR (SELECT count(*) FROM public.kg_chart_admin_user_emails())<>0
    OR (SELECT count(*) FROM public.kg_chart_settings WHERE key='private_lessons')<>0 THEN
    RAISE EXCEPTION 'Retained history/identity/private metadata bypass'; END IF;
  IF public.kg_chart_review_langs()<>'{}'::text[] OR public.kg_chart_can_review('ja')
    OR kg_chart_ol1b_private.can_feature('offline.pack') THEN RAISE EXCEPTION 'Managed role widened'; END IF;
  BEGIN
    PERFORM public.kg_chart_check_level_up('ja');
    RAISE EXCEPTION 'Old level definer accepted managed caller';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.kg_chart_set_reviewer('japanese@example.invalid','x',ARRAY['ja']);
    RAISE EXCEPTION 'Managed caller became reviewer admin';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.kg_chart_accept_review('a0000000-0000-0000-0000-000000000001','unsafe edit');
    RAISE EXCEPTION 'Managed caller accepted content review';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.kg_chart_quiz_sessions(id,user_id,language_code,quiz_type)
      VALUES('41000000-0000-0000-0000-000000000001',auth.uid(),'ja','native_to_image');
    RAISE EXCEPTION 'Managed direct session insert accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.kg_chart_topic_completions(user_id,language_code,topic_id) VALUES(auth.uid(),'ja','friends');
    RAISE EXCEPTION 'Managed direct completion accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.kg_chart_flags(language_code,reason,notes) VALUES('ja','wrong','direct');
    RAISE EXCEPTION 'Managed direct flag accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    TRUNCATE public.kg_chart_languages CASCADE;
    RAISE EXCEPTION 'API TRUNCATE bypass accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM setval('public.kg_chart_users_id_seq',1,false);
    RAISE EXCEPTION 'API sequence mutation accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
DO $$ BEGIN
  IF (SELECT array_agg(code::text ORDER BY code) FROM public.kg_chart_languages)<>ARRAY['my']
    OR (SELECT count(*) FROM public.kg_chart_sentences)<>2
    OR (SELECT count(*) FROM public.kg_chart_topic_translations)<>2 THEN
    RAISE EXCEPTION 'Burmese selected/private member scope differs'; END IF;
END $$;
-- Service key retains documented legacy pronunciation paths, but cannot write
-- a managed target even without any JWT or through its BYPASSRLS role.
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',true);
SELECT set_config('request.jwt.claims','{}',true);
SET LOCAL ROLE service_role;
DO $$ BEGIN
  PERFORM value FROM public.kg_chart_settings WHERE key='pronunciation_daily_limit';
  BEGIN
    PERFORM 1 FROM public.kg_chart_vocabulary;
    RAISE EXCEPTION 'Service source bypass retained';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.kg_chart_pronunciation_attempts(user_id,language_code,source,reference_text)
      VALUES('10000000-0000-0000-0000-000000000002','ja','word','managed forged evidence');
    RAISE EXCEPTION 'Service pronunciation bypass accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO public.kg_chart_pronunciation_attempts(id,user_id,language_code,source,reference_text)
    VALUES('81000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004','ja','word','legacy preserved');
END $$;
RESET ROLE;

-- Bulk publication is one per nonempty source statement; harmless timestamp
-- churn and unrelated settings publish nothing. All profile snapshots audited.
DO $$ DECLARE e bigint; r bigint; n bigint; s jsonb; BEGIN
  SELECT epoch INTO e FROM kg_chart_ol1b_private.gate;
  SELECT revision INTO r FROM public.kg_chart_access_profiles WHERE email='japanese@example.invalid';
  SELECT count(*) INTO n FROM kg_chart_ol1b_private.source_audit;
  UPDATE public.kg_chart_languages SET name_english=name_english WHERE code IN ('ja','my');
  INSERT INTO public.kg_chart_settings(key,value) VALUES('ol1b_unrelated','{}');
  IF (SELECT epoch FROM kg_chart_ol1b_private.gate)<>e
    OR (SELECT revision FROM public.kg_chart_access_profiles WHERE email='japanese@example.invalid')<>r
    OR (SELECT count(*) FROM kg_chart_ol1b_private.source_audit)<>n THEN RAISE EXCEPTION 'No-op published revision'; END IF;
  UPDATE public.kg_chart_languages SET name_english=name_english||' revised' WHERE code IN ('ja','my');
  IF (SELECT epoch FROM kg_chart_ol1b_private.gate)<>e+1
    OR (SELECT revision FROM public.kg_chart_access_profiles WHERE email='japanese@example.invalid')<>r+1
    OR (SELECT count(*) FROM kg_chart_ol1b_private.source_audit)<>n+1 THEN RAISE EXCEPTION 'Bulk source did not publish exactly once'; END IF;
  SELECT profiles INTO s FROM kg_chart_ol1b_private.source_audit WHERE epoch=e+1;
  IF jsonb_array_length(s)<>2 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(s) x
      WHERE x->>'email'='japanese@example.invalid' AND (x->>'revision')::bigint=r+1
        AND x->'languages'='["ja"]'::jsonb) THEN RAISE EXCEPTION 'Source audit lost full current selections'; END IF;
END $$;

-- Private-rule edits invalidate snapshots in the same transaction and the
-- unchanged hotfix now excludes actual content. Wrongly typed lists fail closed.
UPDATE public.kg_chart_settings SET value='[{"language_code":"ja","topic_id":"food","sentence_groups":["food-group"],"emails":[]}]'
  WHERE key='private_lessons';
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF (SELECT count(*) FROM public.kg_chart_vocabulary_translations)<>0
    OR (SELECT count(*) FROM public.kg_chart_sentences)<>0
    OR (SELECT count(*) FROM public.kg_chart_quiz_sessions)<>0
    OR (SELECT count(*) FROM public.kg_chart_my_answers('ja'))<>0
    OR public.kg_chart_u3_my_access_snapshot()->'topics'<>'[]'::jsonb THEN
    RAISE EXCEPTION 'Private rule did not close content'; END IF;
END $$;
RESET ROLE;
UPDATE public.kg_chart_settings SET value='[{"language_code":"ja","topic_id":"food","sentence_groups":[17],"emails":[]}]'
  WHERE key='private_lessons';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF (SELECT count(*) FROM public.kg_chart_vocabulary_translations)<>0
    OR (SELECT count(*) FROM public.kg_chart_sentences)<>0 THEN RAISE EXCEPTION 'Malformed private rule opened content'; END IF;
END $$;
RESET ROLE;

-- Confirmation changes publish and close an old JWT; unrelated source values
-- cannot resurrect retained reads. Reconfirming preserves grants and history.
DO $$ DECLARE r bigint; BEGIN
  SELECT revision INTO r FROM public.kg_chart_access_profiles WHERE email='japanese@example.invalid';
  UPDATE auth.users SET email_confirmed_at=NULL WHERE id='10000000-0000-0000-0000-000000000002';
  IF (SELECT revision FROM public.kg_chart_access_profiles WHERE email='japanese@example.invalid')<>r+1 THEN
    RAISE EXCEPTION 'Confirmation loss did not invalidate revision'; END IF;
END $$;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF (SELECT count(*) FROM public.kg_chart_quiz_sessions)<>0
    OR (SELECT count(*) FROM public.kg_chart_quiz_answers)<>0
    OR (SELECT count(*) FROM public.kg_chart_my_answers('ja'))<>0
    OR (SELECT count(*) FROM public.kg_chart_pronunciation_attempts)<>0 THEN
    RAISE EXCEPTION 'Unconfirmed managed retained history still readable'; END IF;
  BEGIN
    PERFORM public.kg_chart_u3_my_access_snapshot();
    RAISE EXCEPTION 'Unconfirmed managed snapshot admitted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE auth.users SET email_confirmed_at=now() WHERE id='10000000-0000-0000-0000-000000000002';

-- FK-cascaded grant removal publishes the resulting selection, not the former
-- grant list; source and grants are recovered together on transaction rollback.
DO $$ DECLARE r bigint; BEGIN
  SELECT revision INTO r FROM public.kg_chart_access_profiles WHERE email='japanese@example.invalid';
  DELETE FROM public.kg_chart_topic_translations WHERE topic_id='food' AND language_code='ja';
  IF (SELECT revision FROM public.kg_chart_access_profiles WHERE email='japanese@example.invalid')<>r+1
    OR EXISTS(SELECT 1 FROM public.kg_chart_access_topics WHERE email='japanese@example.invalid') THEN
    RAISE EXCEPTION 'Translation cascade did not publish resulting grants'; END IF;
END $$;

-- A late audit failure must roll back the edited content, epoch, and every
-- permission revision. This trigger is a fixture-only failure injection.
CREATE FUNCTION pg_temp.reject_source_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Injected source audit failure' USING ERRCODE='23514'; END $$;
CREATE TRIGGER ol1b_inject_source_failure BEFORE INSERT ON kg_chart_ol1b_private.source_audit
  FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_source_audit();
DO $$ DECLARE before_rows text; after_rows text; BEGIN
  SELECT md5(jsonb_build_object('gate',(SELECT to_jsonb(g) FROM kg_chart_ol1b_private.gate g),
    'languages',(SELECT jsonb_agg(to_jsonb(l) ORDER BY code) FROM public.kg_chart_languages l),
    'profiles',(SELECT jsonb_agg(to_jsonb(p) ORDER BY email) FROM public.kg_chart_access_profiles p))::text) INTO before_rows;
  BEGIN
    UPDATE public.kg_chart_languages SET name_english='must roll back' WHERE code='ja';
    RAISE EXCEPTION 'Injected audit failure did not fire';
  EXCEPTION WHEN check_violation THEN NULL; END;
  SELECT md5(jsonb_build_object('gate',(SELECT to_jsonb(g) FROM kg_chart_ol1b_private.gate g),
    'languages',(SELECT jsonb_agg(to_jsonb(l) ORDER BY code) FROM public.kg_chart_languages l),
    'profiles',(SELECT jsonb_agg(to_jsonb(p) ORDER BY email) FROM public.kg_chart_access_profiles p))::text) INTO after_rows;
  IF before_rows<>after_rows THEN RAISE EXCEPTION 'Late publication failure changed source/profile state'; END IF;
END $$;
DROP TRIGGER ol1b_inject_source_failure ON kg_chart_ol1b_private.source_audit;

-- Existing legitimate registry owner and reviewer behavior is retained.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000007',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF (SELECT count(*) FROM public.kg_chart_languages)<>3
    OR (SELECT count(*) FROM public.kg_chart_admin_user_emails())=0
    OR public.kg_chart_u3_my_access_snapshot()->>'mode'<>'legacy'
    OR kg_chart_ol1b_private.verified_admin() THEN RAISE EXCEPTION 'Registry owner behavior widened or regressed'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',true);
DO $$ BEGIN
  IF NOT public.kg_chart_can_review('ja') OR public.kg_chart_can_review('my') THEN
    RAISE EXCEPTION 'Verified reviewer language assignment regressed'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
\echo OL1B_AUTHORIZATION_PASS
