-- Disposable PostgreSQL fixture only. SQL-role claims are not native JWT proof.
-- Every learner, preference and report below is fictional; the transaction rolls back.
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
CREATE FUNCTION pg_temp.study_assert(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%',label; END IF;
END $$;
CREATE FUNCTION pg_temp.study_deny(stmt text,expected_state text) RETURNS void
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
CREATE FUNCTION pg_temp.study_additions() RETURNS oid[] LANGUAGE sql AS $$
 SELECT ARRAY['public.kg_chart_ol1b_progress_state(bigint,text,text,uuid)'::regprocedure::oid,
  'public.kg_chart_ol1b_save_progress(bigint,uuid,bigint,text,text,uuid,jsonb)'::regprocedure::oid,
  'public.kg_chart_ol1b_submit_flags(bigint,uuid,jsonb)'::regprocedure::oid]
$$;
CREATE FUNCTION pg_temp.study_routines() RETURNS oid[] LANGUAGE sql AS $$
 SELECT array_agg(p.oid ORDER BY p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname NOT IN('pg_catalog','information_schema')
  AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
  AND has_schema_privilege('kg_chart_fasttrack_guest',n.oid,'USAGE')
  AND has_function_privilege('kg_chart_fasttrack_guest',p.oid,'EXECUTE')
$$;
CREATE FUNCTION pg_temp.study_state() RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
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
CREATE FUNCTION pg_temp.study_acl() RETURNS jsonb LANGUAGE sql AS $$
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
   WHERE n.nspname NOT LIKE 'pg_temp_%' AND NOT p.oid=ANY(pg_temp.study_additions())))
$$;
-- Reuse the existing approved media increment to model today's five-RPC trial.
\ir ../../sql/kg-chart-restricted-media-access.sql
CREATE TEMP TABLE original_boundary AS SELECT pg_temp.study_routines() AS routines,pg_temp.study_acl() AS acl;
SELECT pg_temp.study_assert(cardinality(routines)=5,'Original five-RPC boundary missing') FROM original_boundary;

-- Actual grant statement must atomically reject privilege or contract drift.
SAVEPOINT refusal;
GRANT SELECT ON public.fasttrack_fixture_auth_only TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-study-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.study_assert(:'refused_state'='42501','Table privilege leak accepted');
RELEASE refusal;
SAVEPOINT refusal;
GRANT SELECT(label) ON public.fasttrack_fixture_public_columns TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-study-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.study_assert(:'refused_state'='42501','Column privilege leak accepted');
RELEASE refusal;
SAVEPOINT refusal;
GRANT USAGE ON SEQUENCE public.fasttrack_fixture_public_seq TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-study-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.study_assert(:'refused_state'='42501','Sequence privilege leak accepted');
RELEASE refusal;
SAVEPOINT refusal;
GRANT EXECUTE ON FUNCTION public.fasttrack_fixture_public_extra() TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-study-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.study_assert(:'refused_state'='42501','Additional routine accepted');
RELEASE refusal;
SAVEPOINT refusal;
GRANT authenticated TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-study-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.study_assert(:'refused_state'='42501','Ordinary authenticated membership accepted');
RELEASE refusal;
SAVEPOINT refusal;
ALTER FUNCTION public.kg_chart_ol1b_save_progress(bigint,uuid,bigint,text,text,uuid,jsonb) SECURITY INVOKER;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-study-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.study_assert(:'refused_state'='55000','RPC execution-attribute drift accepted');
RELEASE refusal;
SAVEPOINT refusal;
ALTER FUNCTION kg_chart_ol1b_private.validate_grants(text[],jsonb,text[]) SECURITY INVOKER;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-study-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.study_assert(:'refused_state'='55000','Chart-only validator drift accepted');
RELEASE refusal;
SAVEPOINT refusal;
ALTER TABLE public.kg_chart_user_prefs DISABLE ROW LEVEL SECURITY;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-study-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.study_assert(:'refused_state'='55000','Preference RLS drift accepted');
RELEASE refusal;
SAVEPOINT refusal;
ALTER TABLE public.kg_chart_flags DISABLE TRIGGER ol1b_history_guard;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-study-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.study_assert(:'refused_state'='55000','Report write-guard drift accepted');
RELEASE refusal;
SAVEPOINT refusal;
DROP TRIGGER ol1b_history_guard ON public.kg_chart_flags;
CREATE TRIGGER ol1b_history_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_flags
 FOR EACH ROW WHEN (false) EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_guard();
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-study-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.study_assert(:'refused_state'='55000','Conditional report write-guard accepted');
RELEASE refusal;
SAVEPOINT refusal;
GRANT EXECUTE ON FUNCTION kg_chart_ol1b_private.check_object(jsonb,text[],text[]) TO authenticated;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-study-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.study_assert(:'refused_state'='42501','Private helper exposure accepted');
RELEASE refusal;
SELECT pg_temp.study_assert(pg_temp.study_acl()=acl AND pg_temp.study_routines()=routines,
 'Refused setup changed original permissions') FROM original_boundary;

-- Fictional enrollment precedes the study grant, matching the active trial.
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_olr1a_review_new_learner('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 PERFORM public.kg_chart_olr1a_enroll_new_learner('10000000-0000-0000-0000-000000000006','outsider@example.invalid',
  r->>'review_digest','Fictional study-controls fixture',0,ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]');
END $$;
RESET ROLE;
-- Seed a historical version-zero preference with unrelated language history.
-- Test-only write intent uses the installed guard; no production row is touched.
INSERT INTO kg_chart_ol1b_private.write_intents VALUES(txid_current(),'10000000-0000-0000-0000-000000000006','kg_chart_user_prefs');
INSERT INTO public.kg_chart_user_prefs(user_id,audio_voice,audio_muted,typing_best)
 VALUES('10000000-0000-0000-0000-000000000006','f',false,'{"ja":{"food":17},"my":{"food":5}}');
DELETE FROM kg_chart_ol1b_private.write_intents WHERE txid=txid_current();
CREATE TEMP TABLE incumbent_preferences AS SELECT to_jsonb(p) AS row FROM public.kg_chart_user_prefs p
 WHERE user_id<>'10000000-0000-0000-0000-000000000006';
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE kg_chart_fasttrack_guest;
SELECT pg_temp.study_deny('SELECT public.kg_chart_ol1b_progress_state(1,''audio'',NULL,NULL)','42501');
SELECT pg_temp.study_deny('SELECT public.kg_chart_ol1b_save_progress(1,''c2060000-0000-4000-8000-000000000001'',0,''audio'',NULL,NULL,''{"audio_voice":"m","audio_muted":false}'')','42501');
SELECT pg_temp.study_deny('SELECT public.kg_chart_ol1b_submit_flags(1,''c2060000-0000-4000-8000-000000000010'',''[]'')','42501');
RESET ROLE;
CREATE TEMP TABLE before_grant AS SELECT pg_temp.study_state() AS state,pg_temp.study_acl() AS acl;
\ir ../../sql/kg-chart-restricted-study-access.sql
SELECT pg_temp.study_assert(pg_temp.study_state()=state AND pg_temp.study_acl()=acl,
 'Grant altered records or unrelated permissions') FROM before_grant;
SELECT pg_temp.study_assert(pg_temp.study_routines()=(SELECT array_agg(p ORDER BY p)
 FROM unnest(routines||pg_temp.study_additions()) AS x(p)),
 'Granted routine set differs from exact eight') FROM original_boundary;

SET LOCAL ROLE kg_chart_fasttrack_guest;
DO $$ DECLARE r jsonb; ack jsonb; newer jsonb; BEGIN
 r:=public.kg_chart_ol1b_progress_state(1,'audio',NULL,NULL);
 IF r IS DISTINCT FROM '{"contract":1,"permission_revision":1,"record_version":0,"value":{"audio_voice":"f","audio_muted":false}}'::jsonb
 THEN RAISE EXCEPTION 'Audio projection exposes other history or invents version'; END IF;
 ack:=public.kg_chart_ol1b_save_progress(1,'c2060000-0000-4000-8000-000000000001',0,'audio',NULL,NULL,'{"audio_voice":"m","audio_muted":false}');
 IF ack IS DISTINCT FROM '{"contract":1,"permission_revision":1,"record_version":1,"saved":true,"event_id":"c2060000-0000-4000-8000-000000000001"}'::jsonb
 OR public.kg_chart_ol1b_save_progress(1,'c2060000-0000-4000-8000-000000000001',0,'audio',NULL,NULL,'{"audio_voice":"m","audio_muted":false}') IS DISTINCT FROM ack
 THEN RAISE EXCEPTION 'Audio save or exact retry differs'; END IF;
 newer:=public.kg_chart_ol1b_save_progress(1,'c2060000-0000-4000-8000-000000000002',1,'audio',NULL,NULL,'{"audio_voice":"f","audio_muted":true}');
 IF newer->>'record_version'<>'2'
 OR public.kg_chart_ol1b_save_progress(1,'c2060000-0000-4000-8000-000000000001',0,'audio',NULL,NULL,'{"audio_voice":"m","audio_muted":false}') IS DISTINCT FROM ack
 OR public.kg_chart_ol1b_progress_state(1,'audio',NULL,NULL) IS DISTINCT FROM '{"contract":1,"permission_revision":1,"record_version":2,"value":{"audio_voice":"f","audio_muted":true}}'::jsonb
 THEN RAISE EXCEPTION 'Old retry overwrote a newer preference'; END IF;
 PERFORM pg_temp.study_deny($q$SELECT public.kg_chart_ol1b_save_progress(1,'c2060000-0000-4000-8000-000000000003',0,'audio',NULL,NULL,'{"audio_voice":"m","audio_muted":false}')$q$,'PT409');
 PERFORM pg_temp.study_deny($q$SELECT public.kg_chart_ol1b_save_progress(1,'c2060000-0000-4000-8000-000000000001',0,'audio',NULL,NULL,'{"audio_voice":"f","audio_muted":false}')$q$,'PT409');
 PERFORM pg_temp.study_deny($q$SELECT public.kg_chart_ol1b_progress_state(0,'audio',NULL,NULL)$q$,'PT409');
 PERFORM pg_temp.study_deny($q$SELECT public.kg_chart_ol1b_save_progress(0,'c2060000-0000-4000-8000-000000000003',2,'audio',NULL,NULL,'{"audio_voice":"m","audio_muted":false}')$q$,'PT409');
 PERFORM pg_temp.study_deny($q$SELECT public.kg_chart_ol1b_progress_state(1,'rating','my','20000000-0000-0000-0000-000000000001')$q$,'42501');
 PERFORM pg_temp.study_deny($q$SELECT public.kg_chart_ol1b_save_progress(1,'c2060000-0000-4000-8000-000000000003',0,'rating','my','20000000-0000-0000-0000-000000000001','{"rating":5}')$q$,'42501');
 PERFORM pg_temp.study_deny($q$SELECT public.kg_chart_ol1b_progress_state(1,'completion','my',NULL)$q$,'22023');
 PERFORM pg_temp.study_deny($q$SELECT public.kg_chart_ol1b_save_progress(1,'c2060000-0000-4000-8000-000000000003',0,'completion','my',NULL,'{}')$q$,'22023');
 PERFORM pg_temp.study_deny($q$SELECT public.kg_chart_ol1b_progress_state(1,'audio','my',NULL)$q$,'22023');
 PERFORM pg_temp.study_deny($q$SELECT public.kg_chart_ol1b_save_progress(1,'c2060000-0000-4000-8000-000000000003',2,'audio',NULL,NULL,'{"audio_voice":"m","audio_muted":false,"typing_best":{"ja":999}}')$q$,'22023');
 PERFORM pg_temp.study_deny('SELECT * FROM public.kg_chart_user_prefs','42501');
 PERFORM pg_temp.study_deny('SELECT * FROM public.kg_chart_user_ratings','42501');
 PERFORM pg_temp.study_deny('SELECT * FROM public.kg_chart_quiz_answers','42501');
 PERFORM pg_temp.study_deny('SELECT * FROM kg_chart_ol1b_private.save_receipts','42501');
 PERFORM pg_temp.study_deny('UPDATE public.kg_chart_user_prefs SET audio_muted=false','42501');
END $$;
RESET ROLE;
SELECT pg_temp.study_assert((SELECT typing_best FROM public.kg_chart_user_prefs WHERE user_id='10000000-0000-0000-0000-000000000006')
 =' {"ja":{"food":17},"my":{"food":5}}'::jsonb,'Audio save changed unrelated preference history');
SELECT pg_temp.study_assert((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.user_id) FROM public.kg_chart_user_prefs p
 WHERE user_id<>'10000000-0000-0000-0000-000000000006')=(SELECT jsonb_agg(row ORDER BY row->>'user_id') FROM incumbent_preferences),
 'Another account preference changed');

SET LOCAL ROLE kg_chart_fasttrack_guest;
DO $$ DECLARE p jsonb; ack jsonb; bad jsonb; BEGIN
 p:='[{"id":"d2060000-0000-4000-8000-000000000001","language_code":"my","vocabulary_id":"20000000-0000-0000-0000-000000000001","reason":"pronunciation","notes":"Fictional original note","shown_devanagari":"शब्द","suggestion":"संशोधन"}]';
 ack:=public.kg_chart_ol1b_submit_flags(1,'c2060000-0000-4000-8000-000000000010',p);
 IF ack IS DISTINCT FROM '{"contract":1,"event_id":"c2060000-0000-4000-8000-000000000010","permission_revision":1,"flag_count":1,"saved":true}'::jsonb
 OR public.kg_chart_ol1b_submit_flags(1,'c2060000-0000-4000-8000-000000000010',p) IS DISTINCT FROM ack
 THEN RAISE EXCEPTION 'Report receipt or exact replay differs'; END IF;
 bad:=jsonb_set(jsonb_set(p,'{0,id}','"d2060000-0000-4000-8000-000000000009"'),'{0,language_code}','"ja"');
 PERFORM pg_temp.study_deny(format('SELECT public.kg_chart_ol1b_submit_flags(1,%L,%L::jsonb)','c2060000-0000-4000-8000-000000000019',bad),'42501');
 bad:=jsonb_set(jsonb_set(p,'{0,id}','"d2060000-0000-4000-8000-000000000009"'),'{0,vocabulary_id}','"20000000-0000-0000-0000-000000000003"');
 PERFORM pg_temp.study_deny(format('SELECT public.kg_chart_ol1b_submit_flags(1,%L,%L::jsonb)','c2060000-0000-4000-8000-000000000019',bad),'42501');
 PERFORM pg_temp.study_deny($q$SELECT public.kg_chart_ol1b_submit_flags(1,'c2060000-0000-4000-8000-000000000019','[{"id":"d2060000-0000-4000-8000-000000000009","language_code":"my","sentence_id":"30000000-0000-0000-0000-000000000002","reason":"fixture"}]')$q$,'42501');
 PERFORM pg_temp.study_deny($q$SELECT public.kg_chart_ol1b_submit_flags(1,'c2060000-0000-4000-8000-000000000019','[{"id":"d2060000-0000-4000-8000-000000000009","language_code":"my","colour_phrase_id":"60000000-0000-0000-0000-000000000002","reason":"fixture"}]')$q$,'42501');
 PERFORM pg_temp.study_deny(format('SELECT public.kg_chart_ol1b_submit_flags(0,%L,%L::jsonb)','c2060000-0000-4000-8000-000000000019',p),'PT409');
 PERFORM pg_temp.study_deny(format('SELECT public.kg_chart_ol1b_submit_flags(1,%L,%L::jsonb)','c2060000-0000-4000-8000-000000000019',jsonb_set(p,'{0,status}','"resolved"')),'22023');
 PERFORM pg_temp.study_deny(format('SELECT public.kg_chart_ol1b_submit_flags(1,%L,%L::jsonb)','c2060000-0000-4000-8000-000000000010',jsonb_set(p,'{0,notes}','"changed"')),'PT409');
 PERFORM pg_temp.study_deny(format('SELECT public.kg_chart_ol1b_submit_flags(1,%L,%L::jsonb)','c2060000-0000-4000-8000-000000000019',p),'PT409');
 PERFORM pg_temp.study_deny('SELECT * FROM public.kg_chart_flags','42501');
 PERFORM pg_temp.study_deny('UPDATE public.kg_chart_flags SET status=''resolved''','42501');
 -- Existing API deliberately supports bounded batches of assigned words.
 ack:=public.kg_chart_ol1b_submit_flags(1,'c2060000-0000-4000-8000-000000000011',
  '[{"id":"d2060000-0000-4000-8000-000000000002","language_code":"my","vocabulary_id":"20000000-0000-0000-0000-000000000001","reason":"fixture"},
    {"id":"d2060000-0000-4000-8000-000000000003","language_code":"my","vocabulary_id":"20000000-0000-0000-0000-000000000002","reason":"fixture"}]');
 IF ack->>'flag_count'<>'2' THEN RAISE EXCEPTION 'Existing bounded batch contract differs'; END IF;
END $$;
RESET ROLE;
CREATE TEMP TABLE original_report AS SELECT to_jsonb(f) AS row FROM public.kg_chart_flags f
 WHERE id='d2060000-0000-4000-8000-000000000001';
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
UPDATE public.kg_chart_flags SET status='resolved',resolved_at='2026-12-07T00:00:00Z'
 WHERE id='d2060000-0000-4000-8000-000000000001';
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE kg_chart_fasttrack_guest;
DO $$ DECLARE ack jsonb; BEGIN
 ack:=public.kg_chart_ol1b_submit_flags(1,'c2060000-0000-4000-8000-000000000010',
  '[{"id":"d2060000-0000-4000-8000-000000000001","language_code":"my","vocabulary_id":"20000000-0000-0000-0000-000000000001","reason":"pronunciation","notes":"Fictional original note","shown_devanagari":"शब्द","suggestion":"संशोधन"}]');
 IF ack->>'saved'<>'true' OR ack->>'flag_count'<>'1' THEN RAISE EXCEPTION 'Resolved report replay not acknowledged'; END IF;
END $$;
RESET ROLE;
SELECT pg_temp.study_assert((SELECT (to_jsonb(f)-ARRAY['status','resolved_at'])=(r.row-ARRAY['status','resolved_at'])
 AND f.status='resolved' AND f.resolved_at='2026-12-07T00:00:00Z'
 FROM public.kg_chart_flags f CROSS JOIN original_report r WHERE f.id='d2060000-0000-4000-8000-000000000001'),
 'Report replay changed administrator resolution or original report');
SELECT pg_temp.study_assert((SELECT count(*) FROM kg_chart_ol1b_private.save_receipts WHERE uid='10000000-0000-0000-0000-000000000006')=4
 AND NOT EXISTS(SELECT FROM kg_chart_ol1b_private.write_intents),'Retry added receipts or leaked write intent');

-- Closing access refuses all three new RPCs and never upgrades token role.
DO $$ DECLARE closing text; r jsonb; rev bigint; event jsonb; BEGIN
 FOREACH closing IN ARRAY ARRAY['disabled','revoked'] LOOP
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
  SET LOCAL ROLE kg_chart_fasttrack_guest;
  rev:=(public.kg_chart_ol2_my_chart_catalog()->>'permission_revision')::bigint;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
  SET LOCAL ROLE authenticated;
  r:=public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',rev,closing);
  RESET ROLE;
  event:=public.kg_chart_fasttrack_token_hook('{"user_id":"10000000-0000-0000-0000-000000000006","claims":{"sub":"10000000-0000-0000-0000-000000000006","role":"authenticated"}}');
  IF event->'claims'->>'role' IS DISTINCT FROM 'kg_chart_fasttrack_guest' THEN RAISE EXCEPTION 'Closing changed token classification'; END IF;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
  SET LOCAL ROLE kg_chart_fasttrack_guest;
  PERFORM pg_temp.study_deny(format('SELECT public.kg_chart_ol1b_progress_state(%s,''audio'',NULL,NULL)',rev),'42501');
  PERFORM pg_temp.study_deny(format('SELECT public.kg_chart_ol1b_save_progress(%s,%L,2,''audio'',NULL,NULL,%L::jsonb)',rev,
   'c2060000-0000-4000-8000-000000000099','{"audio_voice":"m","audio_muted":false}'),'42501');
  PERFORM pg_temp.study_deny(format('SELECT public.kg_chart_ol1b_submit_flags(%s,%L,''[]''::jsonb)',rev,
   'c2060000-0000-4000-8000-000000000099'),'42501');
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
  SET LOCAL ROLE authenticated;
  PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',(r->>'revision')::bigint,'active',
   ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart']);
  RESET ROLE;
 END LOOP;
END $$;
CREATE TEMP TABLE before_rollback AS SELECT pg_temp.study_state() AS state,pg_temp.study_acl() AS acl;
\ir ../../sql/kg-chart-restricted-study-access-rollback.sql
\ir ../../sql/kg-chart-restricted-study-access-rollback.sql
SELECT pg_temp.study_assert(pg_temp.study_state()=state AND pg_temp.study_acl()=acl,
 'Withdrawal changed saved preferences, reports, history or unrelated permissions') FROM before_rollback;
SELECT pg_temp.study_assert(pg_temp.study_routines()=routines AND pg_temp.study_acl()=acl,
 'Withdrawal did not restore the original five-RPC boundary') FROM original_boundary;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE kg_chart_fasttrack_guest;
DO $$ DECLARE rev bigint; BEGIN
 rev:=(public.kg_chart_ol2_my_chart_catalog()->>'permission_revision')::bigint;
 IF public.kg_chart_ol2_my_chart_topic(rev,'my','food')->'topic'->>'topic_id' IS DISTINCT FROM 'food'
 THEN RAISE EXCEPTION 'Withdrawal broke existing Chart access'; END IF;
 -- No registry row is needed to prove the old media RPC remains callable.
 PERFORM public.kg_chart_ol2_my_chart_media(rev,'my','food','20000000-0000-0000-0000-000000000001','audio','f');
 PERFORM pg_temp.study_deny(format('SELECT public.kg_chart_ol1b_progress_state(%s,''audio'',NULL,NULL)',rev),'42501');
 PERFORM pg_temp.study_deny(format('SELECT public.kg_chart_ol1b_save_progress(%s,%L,2,''audio'',NULL,NULL,%L::jsonb)',rev,
   'c2060000-0000-4000-8000-000000000099','{"audio_voice":"m","audio_muted":false}'),'42501');
 PERFORM pg_temp.study_deny(format('SELECT public.kg_chart_ol1b_submit_flags(%s,%L,''[]''::jsonb)',rev,
   'c2060000-0000-4000-8000-000000000099'),'42501');
END $$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
SELECT 'RESTRICTED_STUDY_ACCESS_PASS: exact five/eight/five; audio CAS and preservation; scoped reports and retained moderation; closure denial; no hosted operations';
