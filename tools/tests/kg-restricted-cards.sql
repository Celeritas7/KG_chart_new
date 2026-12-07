-- Included once by the disposable P6D runner after the historical overlay.
-- Preserve the historical suite unchanged; return to its exact state.
SAVEPOINT cards_qualification;
CREATE TEMP TABLE cards_before AS SELECT pg_temp.quiz_state() AS state,
 pg_temp.quiz_acl() AS acl,pg_temp.quiz_routines() AS routines,pg_temp.quiz_contracts() AS contracts;
CREATE FUNCTION pg_temp.cards_contracts_without_bodies() RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_agg(CASE WHEN p.oid IN(
  'kg_chart_ol1b_private.validate_grants(text[],jsonb,text[])'::regprocedure::oid,
  'public.kg_chart_ol2_admin_lifecycle_state(uuid,text)'::regprocedure::oid)
  THEN to_jsonb(p)-'prosrc' ELSE to_jsonb(p) END ORDER BY p.oid)
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname NOT LIKE 'pg_temp_%' AND n.nspname NOT IN('pg_catalog','information_schema')
$$;
CREATE TEMP TABLE cards_metadata AS SELECT pg_temp.cards_contracts_without_bodies() AS contracts;
-- Conservative discovery guard: an unreviewed feature-dependent routine must refuse.
SAVEPOINT unexpected_cards_dependency;
CREATE FUNCTION public.p6d_fictional_dependency() RETURNS text LANGUAGE sql AS $$ SELECT 'cards'::text $$;
REVOKE ALL ON FUNCTION public.p6d_fictional_dependency() FROM PUBLIC,anon,authenticated,service_role,kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-cards.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO unexpected_cards_dependency;
SELECT pg_temp.quiz_assert(:'refused_state'='55000','Unexpected Cards dependency did not hold');
RELEASE unexpected_cards_dependency;
\ir ../../sql/kg-chart-restricted-cards.sql
SELECT pg_temp.quiz_assert(pg_temp.quiz_state()=state AND pg_temp.quiz_acl()=acl
 AND pg_temp.quiz_routines()=routines AND cardinality(routines)=9,
 'Cards overlay altered rows, privileges or nine-RPC surface') FROM cards_before;
SELECT pg_temp.quiz_assert(pg_temp.cards_contracts_without_bodies()=contracts,
 'Cards overlay changed a third routine or execution metadata') FROM cards_metadata;

DO $$ DECLARE f text[]; bad text; BEGIN
 FOREACH f SLICE 1 IN ARRAY ARRAY[['chart','quiz.words']]::text[][] LOOP
  PERFORM kg_chart_ol1b_private.validate_grants(ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',f);
 END LOOP;
 PERFORM kg_chart_ol1b_private.validate_grants(ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart']);
 PERFORM kg_chart_ol1b_private.validate_grants(ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['cards','chart']);
 PERFORM kg_chart_ol1b_private.validate_grants(ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['cards','chart','quiz.words']);
 FOREACH bad IN ARRAY ARRAY['NULL','ARRAY[]::text[]','ARRAY[''cards'']','ARRAY[''chart'',''cards'']',
 'ARRAY[''cards'',''chart'',''cards'']','ARRAY[''cards'',''chart'',''progress'']','ARRAY[''cards'',''chart'',''offline.pack'']',
 'ARRAY[''cards'',''chart'',''quiz.sentences'']','ARRAY[''cards'',''chart'',''quiz.typing'']'] LOOP
  PERFORM pg_temp.quiz_deny(format('SELECT kg_chart_ol1b_private.validate_grants(ARRAY[''my''],%L,%s)',
   '[{"language_code":"my","topic_id":"food"}]',bad),'22023');
 END LOOP;
 PERFORM pg_temp.quiz_deny($q$SELECT kg_chart_ol1b_private.validate_grants(ARRAY['my'],'[{"language_code":"ja","topic_id":"food"}]',ARRAY['cards','chart'])$q$,'22023');
END $$;
SAVEPOINT cards_unavailable;
UPDATE public.kg_chart_access_feature_catalog SET is_active=false WHERE feature_key='cards';
SELECT pg_temp.quiz_deny($q$SELECT kg_chart_ol1b_private.validate_grants(ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['cards','chart'])$q$,'22023');
SELECT kg_chart_ol1b_private.validate_grants(ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart','quiz.words']);
ROLLBACK TO cards_unavailable;
RELEASE cards_unavailable;
-- Each canonical set is applied through the real admin RPC, then observed
-- through both actual guest and older authenticated-role contracts.
DO $$ DECLARE entry jsonb; f text[]; rev bigint; result jsonb; role_name text; slot integer:=800;
BEGIN
 FOR entry IN SELECT value FROM jsonb_array_elements('[["chart"],["chart","quiz.words"],["cards","chart"],["cards","chart","quiz.words"]]'::jsonb) LOOP
  SELECT array_agg(value ORDER BY ord) INTO f FROM jsonb_array_elements_text(entry) WITH ORDINALITY x(value,ord);
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
  SET LOCAL ROLE authenticated;
  result:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
  rev:=(result->>'revision')::bigint;
  IF result->'features' IS DISTINCT FROM entry THEN
   result:=public.kg_chart_ol1b_replace_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,
    ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',f);
   IF (result->>'revision')::bigint IS DISTINCT FROM rev+1 THEN RAISE EXCEPTION 'Cards revision did not advance once'; END IF;
   rev:=rev+1;
  END IF;
  result:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
  IF result->'features' IS DISTINCT FROM entry OR result->'languages' IS DISTINCT FROM '["my"]'::jsonb
   OR result->'topics' IS DISTINCT FROM '[{"language_code":"my","topic_id":"food"}]'::jsonb
   OR (result->>'revision')::bigint IS DISTINCT FROM rev THEN RAISE EXCEPTION 'Exact Cards grant readback differs'; END IF;
  PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_replace_grants(%L,%L,%s,ARRAY[''my''],%L,ARRAY[''chart''])',
   '10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev-1,'[{"language_code":"my","topic_id":"food"}]'),'PT409');
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
  FOREACH role_name IN ARRAY ARRAY['kg_chart_fasttrack_guest','authenticated'] LOOP
   EXECUTE format('SET LOCAL ROLE %I',role_name);
   IF public.kg_chart_u3_my_access_snapshot()->'features' IS DISTINCT FROM entry THEN RAISE EXCEPTION 'Cards learner snapshot differs'; END IF;
   IF public.kg_chart_ol2_my_chart_topic(rev,'my','food')->'topic'->>'topic_id' IS DISTINCT FROM 'food' THEN RAISE EXCEPTION 'Assigned Chart unavailable'; END IF;
   PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol2_my_chart_topic(%s,''ja'',''food'')',rev),'42501');
   PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol2_my_chart_topic(%s,''my'',''friends'')',rev),'42501');
   PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_progress_state(%s,''rating'',''my'',''20000000-0000-0000-0000-000000000001'')',rev),'42501');
   PERFORM pg_temp.quiz_deny(format($q$SELECT public.kg_chart_ol1b_save_progress(%s,'c2070000-0000-4000-8000-000000000099',0,'rating','my','20000000-0000-0000-0000-000000000001','{"rating":5}')$q$,rev),'42501');
   slot:=slot+1;
   IF 'quiz.words'=ANY(f) THEN
    result:=public.kg_chart_ol1b_save_quiz(rev,pg_temp.quiz_payload(slot));
    IF result->>'saved' IS DISTINCT FROM 'true' OR result->>'progression_evidence' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Explicit quiz grant no longer works'; END IF;
   ELSE
    PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_save_quiz(%s,pg_temp.quiz_payload(%s))',rev,slot),'42501');
   END IF;
   IF role_name='authenticated' THEN
    IF EXISTS(SELECT FROM public.kg_chart_quiz_sessions) OR EXISTS(SELECT FROM public.kg_chart_quiz_answers)
      OR EXISTS(SELECT FROM public.kg_chart_user_ratings) OR EXISTS(SELECT FROM public.kg_chart_topic_completions)
      OR EXISTS(SELECT FROM public.kg_chart_my_answers('my')) THEN RAISE EXCEPTION 'Old token exposed private history'; END IF;
   ELSE
    PERFORM pg_temp.quiz_deny('SELECT * FROM public.kg_chart_user_ratings','42501');
    PERFORM pg_temp.quiz_deny('SELECT * FROM public.kg_chart_quiz_sessions','42501');
   END IF;
   PERFORM pg_temp.quiz_deny($q$INSERT INTO public.kg_chart_user_ratings(id,user_id,vocabulary_id,language_code,rating,review_count)
    VALUES('c2070000-0000-4000-8000-000000000088','10000000-0000-0000-0000-000000000006','20000000-0000-0000-0000-000000000001','my',5,1)$q$,'42501');
   PERFORM pg_temp.quiz_study_check(rev,slot);
   RESET ROLE;
  END LOOP;
 END LOOP;
END $$;

CREATE TEMP TABLE cards_retained AS SELECT pg_temp.quiz_state() AS state,pg_temp.quiz_contracts() AS contracts,pg_temp.quiz_acl() AS acl;
SAVEPOINT retained_cards_refusal;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-cards-rollback.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO retained_cards_refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='42501','Inverse accepted active Cards');
RELEASE retained_cards_refusal;
SELECT pg_temp.quiz_assert(pg_temp.quiz_state()=state AND pg_temp.quiz_contracts()=contracts AND pg_temp.quiz_acl()=acl,
 'Refused Cards inverse changed state') FROM cards_retained;

SAVEPOINT closed_cards_case;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; rev bigint; BEGIN
 r:=public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 rev:=(r->>'revision')::bigint;
 PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,'disabled');
 r:=public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 IF r->>'state' IS DISTINCT FROM 'disabled' OR r->>'restore_available' IS DISTINCT FROM 'true'
   OR r->'features' IS DISTINCT FROM '["cards","chart","quiz.words"]'::jsonb THEN RAISE EXCEPTION 'Closed Cards projection differs'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
DO $$ DECLARE role_name text; BEGIN
 FOREACH role_name IN ARRAY ARRAY['kg_chart_fasttrack_guest','authenticated'] LOOP
  EXECUTE format('SET LOCAL ROLE %I',role_name);
  PERFORM pg_temp.quiz_deny('SELECT public.kg_chart_ol2_my_chart_catalog()','42501');
  RESET ROLE;
 END LOOP;
END $$;
SAVEPOINT inverse_refusal;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-cards-rollback.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO inverse_refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='42501','Inverse accepted disabled Cards');
RELEASE inverse_refusal;
UPDATE public.kg_chart_access_feature_catalog SET is_active=false WHERE feature_key='cards';
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; rev bigint; BEGIN
 r:=public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 rev:=(r->>'revision')::bigint;
 IF r->>'restore_available' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Inactive Cards blocked explicit narrowing'; END IF;
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_learner_lifecycle(%L,%L,%s,''active'',ARRAY[''my''],%L,ARRAY[''cards'',''chart''])',
 '10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,'[{"language_code":"my","topic_id":"food"}]'),'22023');
 PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,'active',
  ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart','quiz.words']);
 r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 IF r->'features' IS DISTINCT FROM '["chart","quiz.words"]'::jsonb THEN RAISE EXCEPTION 'Restore did not explicitly remove Cards'; END IF;
END $$;
RESET ROLE;
ROLLBACK TO closed_cards_case;
RELEASE closed_cards_case;

SAVEPOINT closed_cards_case;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; rev bigint; BEGIN
 r:=public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 rev:=(r->>'revision')::bigint;
 PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,'revoked');
 r:=public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 IF r->>'state' IS DISTINCT FROM 'revoked' OR r->>'restore_available' IS DISTINCT FROM 'true'
   OR r->'features' IS DISTINCT FROM '["cards","chart","quiz.words"]'::jsonb THEN RAISE EXCEPTION 'Closed Cards projection differs'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
DO $$ DECLARE role_name text; BEGIN
 FOREACH role_name IN ARRAY ARRAY['kg_chart_fasttrack_guest','authenticated'] LOOP
  EXECUTE format('SET LOCAL ROLE %I',role_name);
  PERFORM pg_temp.quiz_deny('SELECT public.kg_chart_ol2_my_chart_catalog()','42501');
  RESET ROLE;
 END LOOP;
END $$;
SAVEPOINT inverse_refusal;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-cards-rollback.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO inverse_refusal;
SELECT pg_temp.quiz_assert(:'refused_state'='42501','Inverse accepted revoked Cards');
RELEASE inverse_refusal;
UPDATE public.kg_chart_access_feature_catalog SET is_active=false WHERE feature_key='cards';
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; rev bigint; BEGIN
 r:=public.kg_chart_ol2_admin_lifecycle_state('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 rev:=(r->>'revision')::bigint;
 IF r->>'restore_available' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Inactive Cards blocked explicit narrowing'; END IF;
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_learner_lifecycle(%L,%L,%s,''active'',ARRAY[''my''],%L,ARRAY[''cards'',''chart''])',
 '10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,'[{"language_code":"my","topic_id":"food"}]'),'22023');
 PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,'active',
  ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart','quiz.words']);
 r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 IF r->'features' IS DISTINCT FROM '["chart","quiz.words"]'::jsonb THEN RAISE EXCEPTION 'Restore did not explicitly remove Cards'; END IF;
END $$;
RESET ROLE;
ROLLBACK TO closed_cards_case;
RELEASE closed_cards_case;

-- Restore the previous feature set through the genuine admin API; the inverse
-- must retain word-quiz access and every fictional history row.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 PERFORM public.kg_chart_ol1b_replace_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid',(r->>'revision')::bigint,
  ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart','quiz.words']);
END $$;
RESET ROLE;
CREATE TEMP TABLE cards_inverse_before AS SELECT pg_temp.quiz_state() AS state;
\ir ../../sql/kg-chart-restricted-cards-rollback.sql
SELECT pg_temp.quiz_assert(pg_temp.quiz_state()=state,'Cards inverse rewrote retained history or grants') FROM cards_inverse_before;
SELECT pg_temp.quiz_assert(pg_temp.quiz_acl()=acl AND pg_temp.quiz_routines()=routines
 AND pg_temp.quiz_contracts()=contracts,'Cards inverse did not restore exact nine-RPC predecessor') FROM cards_before;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE kg_chart_fasttrack_guest;
DO $$ DECLARE rev bigint; r jsonb; BEGIN
 rev:=(public.kg_chart_u3_my_access_snapshot()->>'revision')::bigint;
 r:=public.kg_chart_ol1b_save_quiz(rev,pg_temp.quiz_payload(899));
 IF r->>'saved' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Cards inverse removed existing quiz'; END IF;
END $$;
RESET ROLE;
ROLLBACK TO cards_qualification;
RELEASE cards_qualification;
SELECT 'RESTRICTED_CARDS_PASS: nine RPCs unchanged; four canonical sets; guest and old-token scope; history and rating denial; closure and inverse refusal; exact previous bodies restored';
