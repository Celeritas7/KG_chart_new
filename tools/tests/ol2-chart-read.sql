-- Disposable production-shaped PostgreSQL fixture only; everything rolls back.
DO $$ BEGIN IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF; END $$;
BEGIN;
CREATE FUNCTION public.ol2_expect(p_sql text,p_state text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE=p_state THEN RETURN; END IF;
    RAISE;
  END;
  RAISE EXCEPTION 'Unexpected successful request: %',p_sql;
END $$;
GRANT EXECUTE ON FUNCTION public.ol2_expect(text,text) TO authenticated,anon,service_role;

-- Valid legacy compatibility, including actual exclusion IDs for old clients.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF public.kg_chart_my_private_lesson_visibility('my') IS DISTINCT FROM
    '{"contract":1,"topics":["friends"],"groups":["friends-group"]}'::jsonb THEN
    RAISE EXCEPTION 'Verified legacy private visibility changed'; END IF;
  PERFORM public.ol2_expect('SELECT public.kg_chart_ol2_my_chart_catalog()','42501');
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
DO $$ BEGIN
  IF public.kg_chart_my_private_lesson_visibility('my') IS DISTINCT FROM
    '{"contract":1,"topics":[],"groups":[]}'::jsonb THEN RAISE EXCEPTION 'Legacy member lost access'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000007',true);
DO $$ BEGIN
  IF public.kg_chart_my_private_lesson_visibility('my') IS DISTINCT FROM
    '{"contract":1,"topics":[],"groups":[]}'::jsonb THEN RAISE EXCEPTION 'Registry admin compatibility changed'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SELECT public.ol2_expect('SELECT public.kg_chart_my_private_lesson_visibility(''my'')','42501');
SELECT public.ol2_expect('SELECT public.kg_chart_ol2_my_chart_catalog()','42501');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000005',true);
SELECT public.ol2_expect('SELECT public.kg_chart_ol2_my_chart_catalog()','42501');

-- No-activation CHECK still blocks a complete valid publication.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
DO $$ DECLARE review jsonb; BEGIN
  review:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
  BEGIN
    PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',
      review->>'digest','Fictional ownership review',(review->>'revision')::bigint,
      ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart']);
    RAISE EXCEPTION 'No-activation constraint bypassed';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners) THEN RAISE EXCEPTION 'Partial publication'; END IF; END $$;

-- Fictional owner-only activation, inside this rollback transaction.
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
-- Ensure media/extra fields are real non-null canaries, never part of the new projection.
UPDATE public.kg_chart_vocabulary SET image_filename='private-canary.jpg',extra_data='{"secret":"private-canary"}'
  WHERE id='20000000-0000-0000-0000-000000000001';
UPDATE public.kg_chart_vocabulary_translations SET audio_url='https://example.invalid/private-canary',notes='private-canary'
  WHERE vocabulary_id='20000000-0000-0000-0000-000000000001';
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
  r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
  PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',
    r->>'digest','Fictional ownership review',(r->>'revision')::bigint,ARRAY['ja'],
    '[{"language_code":"ja","topic_id":"food"},{"language_code":"ja","topic_id":"hidden"}]',ARRAY['chart']);
  r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000003','burmese@example.invalid');
  PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000003','burmese@example.invalid',
    r->>'digest','Fictional ownership review',(r->>'revision')::bigint,ARRAY['my'],
    '[{"language_code":"my","topic_id":"food"},{"language_code":"my","topic_id":"friends"}]',ARRAY['chart','quiz.sentences']);
  r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000009','race@example.invalid');
  PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000009','race@example.invalid',
    r->>'digest','Fictional ownership review',(r->>'revision')::bigint,ARRAY['my'],
    '[{"language_code":"my","topic_id":"food"},{"language_code":"my","topic_id":"friends"}]',ARRAY['chart','quiz.sentences']);
END $$;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SELECT set_config('request.jwt.claims','{"email":"burmese@example.invalid"}',true);
DO $$ DECLARE c jsonb; t jsonb; rev bigint; w jsonb; BEGIN
  c:=public.kg_chart_ol2_my_chart_catalog(); rev:=(c->>'permission_revision')::bigint;
  IF c->>'owner_id'<>'10000000-0000-0000-0000-000000000002' OR c->>'server_enforced'<>'true'
     OR c->>'mode'<>'restricted' OR c->>'contract'<>'1'
     OR jsonb_array_length(c->'languages')<>1 OR c->'languages'->0->>'code'<>'ja'
     OR jsonb_array_length(c->'topics')<>1 OR c->'topics'->0->>'topic_id'<>'food'
     OR c::text ~ 'Burmese|Hidden|friends|private-canary' THEN
    RAISE EXCEPTION 'Japanese positive catalog mismatch'; END IF;
  t:=public.kg_chart_ol2_my_chart_topic(rev,'ja','food');
  IF t->>'owner_id'<>c->>'owner_id' OR t->>'permission_revision'<>c->>'permission_revision'
    OR t->>'language_code'<>'ja' OR t->'topic'->>'topic_id'<>'food'
    OR jsonb_array_length(t->'words')<>2 OR t::text ~ 'Burmese|Hidden|private-canary|image_filename|audio_url|extra_data|notes' THEN
    RAISE EXCEPTION 'Japanese Chart projection widened or incomplete'; END IF;
  FOR w IN SELECT value FROM jsonb_array_elements(t->'words') LOOP
    IF w->>'language_code'<>'ja' OR w->>'topic_id'<>'food'
      OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(w) k)
        <> ARRAY['devanagari','english_text','id','language_code','native_text','pinyin','topic_id'] THEN
      RAISE EXCEPTION 'Unexpected word projection'; END IF;
  END LOOP;
  PERFORM public.ol2_expect(format('SELECT public.kg_chart_ol2_my_chart_topic(%s,''my'',''food'')',rev),'42501');
  PERFORM public.ol2_expect(format('SELECT public.kg_chart_ol2_my_chart_topic(%s,''ja'',''hidden'')',rev),'42501');
  PERFORM public.ol2_expect(format('SELECT public.kg_chart_ol2_my_chart_topic(%s,''ja'',''missing'')',rev),'42501');
  PERFORM public.ol2_expect('SELECT public.kg_chart_ol2_my_chart_topic(NULL,''ja'',''food'')','40001');
  PERFORM public.ol2_expect('SELECT public.kg_chart_ol2_my_chart_topic(9007199254740991,''ja'',''food'')','40001');
  PERFORM public.ol2_expect('SELECT public.kg_chart_my_private_lesson_visibility(''my'')','42501');
  PERFORM public.ol2_expect('SELECT public.kg_chart_my_private_lesson_visibility(''ja'')','42501');
  PERFORM public.ol2_expect('SELECT kg_chart_ol1b_private.private_visibility_legacy(''my'')','42501');
  PERFORM public.ol2_expect('SELECT kg_chart_ol1b_private.require_chart_reader()','42501');
END $$;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
DO $$ DECLARE c jsonb; t jsonb; BEGIN
  c:=public.kg_chart_ol2_my_chart_catalog();
  IF c->>'owner_id'<>'10000000-0000-0000-0000-000000000003' OR jsonb_array_length(c->'languages')<>1
    OR c->'languages'->0->>'code'<>'my' OR jsonb_array_length(c->'topics')<>2
    OR (SELECT count(*) FROM public.kg_chart_sentences)<>2 THEN RAISE EXCEPTION 'Burmese authorized member lost scope'; END IF;
  t:=public.kg_chart_ol2_my_chart_topic((c->>'permission_revision')::bigint,'my','friends');
  IF jsonb_array_length(t->'words')<>1 OR t->'words'->0->>'native_text'<>'Friend Burmese' THEN
    RAISE EXCEPTION 'Authorized private Chart missing'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000009',true);
DO $$ DECLARE c jsonb; BEGIN
  c:=public.kg_chart_ol2_my_chart_catalog();
  IF jsonb_array_length(c->'topics')<>1 OR c::text ~ 'friends|Private'
     OR (SELECT count(*) FROM public.kg_chart_sentences)<>1
     OR (SELECT count(*) FROM public.kg_chart_vocabulary_translations WHERE language_code='my')<>2 THEN
    RAISE EXCEPTION 'Nonmember private topic or sentence exclusion lost'; END IF;
  PERFORM public.ol2_expect(format('SELECT public.kg_chart_ol2_my_chart_topic(%s,''my'',''friends'')',c->>'permission_revision'),'42501');
  PERFORM public.ol2_expect('SELECT public.kg_chart_my_private_lesson_visibility(''my'')','42501');
END $$;

-- Source publication invalidates old revision; malformed private rules deny
-- the new catalog and existing internal word/sentence access.
RESET ROLE;
SELECT set_config('ol2.test_revision',(SELECT revision::text FROM public.kg_chart_access_profiles
  WHERE email='japanese@example.invalid'),true);
UPDATE public.kg_chart_settings SET value='[{"language_code":"ja","topic_id":"food","emails":[],"sentence_groups":["food-group"]}]'
  WHERE key='private_lessons';
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE c jsonb; BEGIN
  c:=public.kg_chart_ol2_my_chart_catalog();
  IF c->'topics'<>'[]'::jsonb OR (c->>'permission_revision')::bigint<=current_setting('ol2.test_revision')::bigint
    OR (SELECT count(*) FROM public.kg_chart_vocabulary_translations)<>0 THEN
    RAISE EXCEPTION 'Private publication did not close Chart'; END IF;
  PERFORM public.ol2_expect(format('SELECT public.kg_chart_ol2_my_chart_topic(%s,''ja'',''food'')',current_setting('ol2.test_revision')),'40001');
  PERFORM public.ol2_expect(format('SELECT public.kg_chart_ol2_my_chart_topic(%s,''ja'',''food'')',c->>'permission_revision'),'42501');
END $$;
RESET ROLE;
UPDATE public.kg_chart_settings SET value='[{"language_code":"ja","topic_id":"food","emails":[],"sentence_groups":[17]}]' WHERE key='private_lessons';
SET LOCAL ROLE authenticated;
SELECT public.ol2_expect('SELECT public.kg_chart_ol2_my_chart_catalog()','42501');
RESET ROLE;
UPDATE public.kg_chart_settings SET value='[]' WHERE key='private_lessons';

-- Feature removal and disabled/revoked old JWT cannot use new or old RPC.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
DO $$ BEGIN
  PERFORM public.kg_chart_ol1b_replace_grants('10000000-0000-0000-0000-000000000009','race@example.invalid',
    (SELECT revision FROM public.kg_chart_access_profiles WHERE email='race@example.invalid'),
    ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['quiz.sentences']);
  PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000002','japanese@example.invalid',
    (SELECT revision FROM public.kg_chart_access_profiles WHERE email='japanese@example.invalid'),'disabled');
  PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000003','burmese@example.invalid',
    (SELECT revision FROM public.kg_chart_access_profiles WHERE email='burmese@example.invalid'),'revoked');
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000009',true);
SELECT public.ol2_expect('SELECT public.kg_chart_ol2_my_chart_catalog()','42501');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SELECT public.ol2_expect('SELECT public.kg_chart_ol2_my_chart_catalog()','42501');
SELECT public.ol2_expect('SELECT public.kg_chart_my_private_lesson_visibility(''ja'')','42501');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
SELECT public.ol2_expect('SELECT public.kg_chart_ol2_my_chart_catalog()','42501');
SELECT public.ol2_expect('SELECT public.kg_chart_my_private_lesson_visibility(''my'')','42501');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT public.ol2_expect('SELECT public.kg_chart_ol2_my_chart_catalog()','42501');
SELECT public.ol2_expect('SELECT public.kg_chart_ol2_my_chart_topic(1,''my'',''food'')','42501');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT public.ol2_expect('SELECT public.kg_chart_ol2_my_chart_catalog()','42501');
SELECT public.ol2_expect('SELECT kg_chart_ol1b_private.private_visibility_legacy(''my'')','42501');
RESET ROLE;
ROLLBACK;
\echo OL2_CHART_READ_PASS
