-- Included inside the existing fictional word-quiz transaction after P6D.
-- Real SQL-role authorization, CAS and inverse tests; no hosted/JWT claim.
SAVEPOINT original_cards_rating_qualification;
\ir ../../sql/kg-chart-restricted-cards.sql
CREATE TEMP TABLE c2_existing AS SELECT pg_temp.quiz_state() AS state,
 pg_temp.quiz_contracts() AS contracts,pg_temp.quiz_acl() AS acl,pg_temp.quiz_routines() AS routines;

-- The same strict predecessor checks must refuse drift before either RPC exists.
SAVEPOINT c2_drift;
ALTER FUNCTION kg_chart_ol1b_private.can_vocab(text,uuid) SECURITY INVOKER;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-original-cards-ratings.sql
\set c2_refusal :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO c2_drift;
SELECT pg_temp.quiz_assert(:'c2_refusal'='55000','C2 accepted scope predicate drift');
RELEASE c2_drift;
SAVEPOINT c2_drift;
GRANT SELECT ON public.fasttrack_fixture_auth_only TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-original-cards-ratings.sql
\set c2_refusal :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO c2_drift;
SELECT pg_temp.quiz_assert(:'c2_refusal'='42501','C2 accepted direct table exposure');
RELEASE c2_drift;
SELECT pg_temp.quiz_assert(pg_temp.quiz_state()=state AND pg_temp.quiz_contracts()=contracts
 AND pg_temp.quiz_acl()=acl,'C2 refused installation mutated predecessor') FROM c2_existing;
\ir ../../sql/kg-chart-original-cards-ratings.sql
SELECT pg_temp.quiz_assert(pg_temp.quiz_state()=state,'C2 installation rewrote records or assignments') FROM c2_existing;
SELECT pg_temp.quiz_assert(cardinality(pg_temp.quiz_routines())=11,'C2 must add exactly two guest RPCs');
SELECT pg_temp.quiz_assert((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid)
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname NOT LIKE 'pg_temp_%' AND n.nspname NOT IN('pg_catalog','information_schema')
 AND p.oid NOT IN('public.kg_chart_ol2_cards_rating_state(bigint,text,uuid[])'::regprocedure,
  'public.kg_chart_ol2_save_card_rating(bigint,uuid,bigint,text,uuid,integer)'::regprocedure))=contracts,
 'C2 changed an existing routine') FROM c2_existing;

CREATE FUNCTION pg_temp.c2_rev() RETURNS bigint LANGUAGE sql AS $$
 SELECT (public.kg_chart_u3_my_access_snapshot()->>'revision')::bigint
$$;
CREATE FUNCTION pg_temp.c2_state(words uuid[] DEFAULT ARRAY[
 '20000000-0000-0000-0000-000000000001'::uuid,'20000000-0000-0000-0000-000000000002'::uuid])
RETURNS jsonb LANGUAGE sql AS $$
 SELECT public.kg_chart_ol2_cards_rating_state(pg_temp.c2_rev(),'my',words)
$$;
CREATE FUNCTION pg_temp.c2_save(slot integer,v bigint,r integer,
 word uuid DEFAULT '20000000-0000-0000-0000-000000000001') RETURNS jsonb LANGUAGE sql AS $$
 SELECT public.kg_chart_ol2_save_card_rating(pg_temp.c2_rev(),md5('c2-event:'||slot)::uuid,v,'my',word,r)
$$;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
DO $$ DECLARE role_name text; BEGIN
 FOREACH role_name IN ARRAY ARRAY['kg_chart_fasttrack_guest','authenticated'] LOOP
  EXECUTE format('SET LOCAL ROLE %I',role_name);
  PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_state()','42501');
  PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_save(1,0,1)','42501');
  RESET ROLE;
 END LOOP;
END $$;
-- Existing owner/legacy and unapproved identities are never accepted as managed Cards.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.quiz_deny('SELECT pg_temp.c2_state()','42501');
RESET ROLE;
SELECT pg_temp.quiz_assert(NOT has_function_privilege('anon',
 'public.kg_chart_ol2_cards_rating_state(bigint,text,uuid[])','EXECUTE')
 AND NOT has_function_privilege('service_role',
 'public.kg_chart_ol2_save_card_rating(bigint,uuid,bigint,text,uuid,integer)','EXECUTE'),
 'Anonymous or service-role Cards execution was added');

-- Admin explicitly adds Cards to a fictional existing account; no automatic grant.
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 PERFORM public.kg_chart_ol1b_replace_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid',
  (r->>'revision')::bigint,ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['cards','chart']);
END $$;
RESET ROLE;
CREATE TEMP TABLE c2_before_study AS SELECT pg_temp.quiz_state() AS state;
CREATE TEMP TABLE c2_prior_row AS SELECT to_jsonb(r)-ARRAY['rating','last_reviewed_at','updated_at'] AS preserved
 FROM public.kg_chart_user_ratings r WHERE user_id='10000000-0000-0000-0000-000000000006'
 AND vocabulary_id='20000000-0000-0000-0000-000000000001' AND language_code='my';
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE kg_chart_fasttrack_guest;
DO $$ DECLARE r jsonb; a jsonb; old jsonb; key text; BEGIN
 r:=pg_temp.c2_state(ARRAY['20000000-0000-0000-0000-000000000002'::uuid,'20000000-0000-0000-0000-000000000001'::uuid]);
 IF r->>'owner_id'<>'10000000-0000-0000-0000-000000000006' OR r->>'scope'<>'cards'
 OR r->>'contract'<>'1' OR r->>'language_code'<>'my' OR jsonb_array_length(r->'ratings')<>2
 OR r->'ratings'->0 IS DISTINCT FROM '{"vocabulary_id":"20000000-0000-0000-0000-000000000002","record_version":0,"value":null}'::jsonb
 OR r->'ratings'->1->>'record_version'<>'0' OR r->'ratings'->1->'value'->>'rating'<>'4'
 OR r->'ratings'->1->'value'->>'review_count'<>'2' THEN
  RAISE EXCEPTION 'Existing rating / unrated projection / requested order differs'; END IF;
 FOR key IN SELECT jsonb_object_keys(r->'ratings'->1->'value') LOOP
  IF key NOT IN('rating','review_count','last_reviewed_at','next_review_at') THEN
   RAISE EXCEPTION 'Unreviewed history column exposed'; END IF;
 END LOOP;
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_state(ARRAY[]::uuid[])','22023');
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_state(NULL)','22023');
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_state(ARRAY[NULL::uuid])','22023');
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_state(ARRAY[''20000000-0000-0000-0000-000000000001''::uuid,''20000000-0000-0000-0000-000000000001''::uuid])','22023');
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_state(ARRAY(SELECT md5(i::text)::uuid FROM generate_series(1,201) i))','22023');
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_state(ARRAY[''20000000-0000-0000-0000-000000000003''::uuid])','42501');
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_state(ARRAY[''20000000-0000-0000-0000-000000000001''::uuid,''20000000-0000-0000-0000-000000000003''::uuid])','42501');
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_state(ARRAY[''ffffffff-ffff-ffff-ffff-ffffffffffff''::uuid])','42501');
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol2_cards_rating_state(%s,''ja'',ARRAY[''20000000-0000-0000-0000-000000000001''::uuid])',pg_temp.c2_rev()),'42501');
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol2_cards_rating_state(%s,''my'',ARRAY[''20000000-0000-0000-0000-000000000001''::uuid])',pg_temp.c2_rev()-1),'PT409');
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_save(1,0,0)','22023');
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_save(1,0,6)','22023');
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_save(1,-1,2)','22023');
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_save(1,0,2,''20000000-0000-0000-0000-000000000003'')','42501');
 old:=pg_temp.c2_save(1,0,2);
 IF old->>'saved'<>'true' OR old->>'record_version'<>'1'
 OR old->>'owner_id'<>'10000000-0000-0000-0000-000000000006' THEN RAISE EXCEPTION 'First rating not confirmed'; END IF;
 IF pg_temp.c2_save(1,0,2) IS DISTINCT FROM old THEN RAISE EXCEPTION 'Exact replay not immutable'; END IF;
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_save(1,0,3)','PT409');
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_save(1,1,2)','PT409');
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_save(2,0,3)','PT409');
 a:=pg_temp.c2_save(2,1,3);
 IF a->>'record_version'<>'2' OR pg_temp.c2_save(1,0,2) IS DISTINCT FROM old
 OR pg_temp.c2_state()->'ratings'->0->'value'->>'rating'<>'3' THEN
  RAISE EXCEPTION 'Replay overwrote a later rating'; END IF;
 -- Undo requires the latest version; it cannot overwrite another accepted action.
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_save(3,1,4)','PT409');
 PERFORM pg_temp.c2_save(3,2,4);
 IF pg_temp.c2_state()->'ratings'->0->'value'->>'review_count'<>'2' THEN
  RAISE EXCEPTION 'Cards changed original review-count semantics'; END IF;
 a:=pg_temp.c2_save(4,0,5,'20000000-0000-0000-0000-000000000002');
 IF a->>'record_version'<>'1' THEN RAISE EXCEPTION 'Unrated first insert failed'; END IF;
 PERFORM pg_temp.c2_save(5,1,NULL,'20000000-0000-0000-0000-000000000002');
 r:=pg_temp.c2_state();
 IF r->'ratings'->1->'value'<>'null'::jsonb OR r->'ratings'->1->>'record_version'<>'2' THEN
  RAISE EXCEPTION 'Undo clear lost its tombstone version'; END IF;
 PERFORM pg_temp.quiz_deny('SELECT pg_temp.c2_save(6,0,1,''20000000-0000-0000-0000-000000000002'')','PT409');
 PERFORM pg_temp.quiz_deny('SELECT * FROM public.kg_chart_user_ratings','42501');
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_progress_state(%s,''rating'',''my'',''20000000-0000-0000-0000-000000000001'')',pg_temp.c2_rev()),'42501');
 PERFORM pg_temp.quiz_deny(format('SELECT public.kg_chart_ol1b_save_quiz(%s,pg_temp.quiz_payload(901))',pg_temp.c2_rev()),'42501');
END $$;
RESET ROLE;
SELECT pg_temp.quiz_assert((SELECT to_jsonb(r)-ARRAY['rating','last_reviewed_at','updated_at']
 FROM public.kg_chart_user_ratings r WHERE user_id='10000000-0000-0000-0000-000000000006'
 AND vocabulary_id='20000000-0000-0000-0000-000000000001' AND language_code='my')=preserved,
 'Cards changed rating metadata/history columns') FROM c2_prior_row;
SELECT pg_temp.quiz_assert((pg_temp.quiz_state()-ARRAY['public.kg_chart_user_ratings',
 'kg_chart_ol1b_private.save_receipts','kg_chart_ol1b_private.record_versions'])=
 (state-ARRAY['public.kg_chart_user_ratings','kg_chart_ol1b_private.save_receipts','kg_chart_ol1b_private.record_versions']),
 'Cards wrote unrelated records or left write intents') FROM c2_before_study;
SET LOCAL ROLE authenticated;
SELECT pg_temp.quiz_assert(pg_temp.c2_state()->'ratings'->0->'value'->>'rating'='4','Old authenticated token lost own Cards value');
SELECT pg_temp.quiz_assert(NOT EXISTS(SELECT FROM public.kg_chart_user_ratings),'Cards exposed general authenticated history');
SELECT pg_temp.quiz_deny('INSERT INTO public.kg_chart_user_ratings(user_id,vocabulary_id,language_code,rating) VALUES(''10000000-0000-0000-0000-000000000006'',''20000000-0000-0000-0000-000000000002'',''my'',3)','42501');
RESET ROLE;

-- Same word and same event UUID under a second existing identity remain isolated.
SAVEPOINT c2_second;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
 PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',
  r->>'digest','Fictional Cards ownership',(r->>'revision')::bigint,ARRAY['my'],
  '[{"language_code":"my","topic_id":"food"}]',ARRAY['cards','chart']);
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.quiz_assert(pg_temp.c2_state()->'ratings'->0->'value'='null'::jsonb,'Second owner saw first owner rating');
SELECT pg_temp.quiz_assert(pg_temp.c2_save(1,0,1)->>'owner_id'='10000000-0000-0000-0000-000000000002','Second owner receipt was not bound');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE kg_chart_fasttrack_guest;
SELECT pg_temp.quiz_assert(pg_temp.c2_state()->'ratings'->0->'value'->>'rating'='4','Second owner changed first owner rating');
RESET ROLE;
ROLLBACK TO c2_second;
RELEASE c2_second;

-- Every request and replay rechecks catalog, private lesson rules and lifecycle.
SAVEPOINT c2_closed;
UPDATE public.kg_chart_access_feature_catalog SET is_active=false WHERE feature_key='cards';
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE kg_chart_fasttrack_guest;
SELECT pg_temp.quiz_deny('SELECT pg_temp.c2_state()','42501');
SELECT pg_temp.quiz_deny('SELECT pg_temp.c2_save(1,0,2)','42501');
RESET ROLE;
ROLLBACK TO c2_closed;
RELEASE c2_closed;
SAVEPOINT c2_private;
UPDATE public.kg_chart_settings SET value='[{"language_code":"my","topic_id":"food","emails":["admin@example.invalid"]}]'
 WHERE key='private_lessons';
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE kg_chart_fasttrack_guest;
SELECT pg_temp.quiz_deny('SELECT pg_temp.c2_state()','42501');
SELECT pg_temp.quiz_deny('SELECT pg_temp.c2_save(99,3,5)','42501');
RESET ROLE;
ROLLBACK TO c2_private;
RELEASE c2_private;
SAVEPOINT c2_closed;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006',
  'outsider@example.invalid',(r->>'revision')::bigint,'disabled');
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE kg_chart_fasttrack_guest;
SELECT pg_temp.quiz_deny('SELECT pg_temp.c2_state()','42501');
SELECT pg_temp.quiz_deny('SELECT pg_temp.c2_save(1,0,2)','42501');
RESET ROLE;
ROLLBACK TO c2_closed;
RELEASE c2_closed;

CREATE TEMP TABLE c2_after_study AS SELECT pg_temp.quiz_state() AS state;
SAVEPOINT c2_inverse_drift;
ALTER FUNCTION public.kg_chart_ol2_save_card_rating(bigint,uuid,bigint,text,uuid,integer) SECURITY INVOKER;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-original-cards-ratings-rollback.sql
\set c2_refusal :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO c2_inverse_drift;
SELECT pg_temp.quiz_assert(:'c2_refusal'='55000','C2 inverse accepted modified own function');
RELEASE c2_inverse_drift;
\ir ../../sql/kg-chart-original-cards-ratings-rollback.sql
SELECT pg_temp.quiz_assert(pg_temp.quiz_state()=state,'C2 inverse removed ratings, receipts, versions or grants') FROM c2_after_study;
SELECT pg_temp.quiz_assert(pg_temp.quiz_contracts()=contracts AND pg_temp.quiz_acl()=acl
 AND pg_temp.quiz_routines()=routines,'C2 inverse did not restore exact nine-RPC predecessor') FROM c2_existing;
-- Reinstallation can read the retained data and exact receipts; nothing is migrated.
\ir ../../sql/kg-chart-original-cards-ratings.sql
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE kg_chart_fasttrack_guest;
SELECT pg_temp.quiz_assert(pg_temp.c2_save(1,0,2)->>'record_version'='1','Reinstallation lost original receipt');
SELECT pg_temp.quiz_assert(pg_temp.c2_state()->'ratings'->0->'value'->>'rating'='4','Reinstallation overwrote retained rating');
RESET ROLE;
SELECT pg_temp.quiz_assert(pg_temp.quiz_state()=state,'C2 exact retry after reinstall changed stored state') FROM c2_after_study;
ROLLBACK TO original_cards_rating_qualification;
RELEASE original_cards_rating_qualification;
SELECT 'ORIGINAL_CARDS_RATINGS_PASS: exact 9/11/9 RPC boundary; bounded authorized projection; explicit Cards permission; existing rating metadata; stable replay; CAS undo/clear; ownership; private lessons; closure; immutable receipts and inverse preservation';
