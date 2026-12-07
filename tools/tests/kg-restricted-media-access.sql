-- Disposable PostgreSQL fixture only. This uses SQL role claims, not native
-- Auth tokens. The unchanged fasttrack workflow retains the native-token test.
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
-- Keep the original role, token-hook fixture and ACL closure unchanged.
\ir kg-friend-fasttrack-fixture.sql
\ir kg-friend-fasttrack-acl.sql
BEGIN;
CREATE FUNCTION pg_temp.media_assert(ok boolean,label text) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN
 IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%',label; END IF;
END $$;
CREATE FUNCTION pg_temp.media_deny(stmt text,expected_state text) RETURNS void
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
CREATE FUNCTION pg_temp.media_routines() RETURNS oid[] LANGUAGE sql AS $$
 SELECT array_agg(p.oid ORDER BY p.oid)
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname NOT IN('pg_catalog','information_schema')
  AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
  AND has_schema_privilege('kg_chart_fasttrack_guest',n.oid,'USAGE')
  AND has_function_privilege('kg_chart_fasttrack_guest',p.oid,'EXECUTE')
$$;
CREATE FUNCTION pg_temp.media_state() RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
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
CREATE FUNCTION pg_temp.media_acl() RETURNS jsonb LANGUAGE sql AS $$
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
   WHERE n.nspname NOT LIKE 'pg_temp_%'
    AND p.oid<>'public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)'::regprocedure))
$$;
CREATE TEMP TABLE original_boundary AS SELECT pg_temp.media_routines() AS routines,pg_temp.media_acl() AS acl;
SELECT pg_temp.media_assert(cardinality(routines)=4,'Original four-RPC boundary missing') FROM original_boundary;

-- Refuse pre-existing privilege leakage, including NOINHERIT membership.
-- Each failed actual setup statement must roll back without leaving its grant.
SAVEPOINT refusal;
GRANT SELECT ON public.fasttrack_fixture_auth_only TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-media-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.media_assert(:'refused_state'='42501','Table privilege leak accepted');
RELEASE refusal;
SAVEPOINT refusal;
GRANT SELECT(label) ON public.fasttrack_fixture_public_columns TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-media-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.media_assert(:'refused_state'='42501','Column privilege leak accepted');
RELEASE refusal;
SAVEPOINT refusal;
GRANT USAGE ON SEQUENCE public.fasttrack_fixture_public_seq TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-media-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.media_assert(:'refused_state'='42501','Sequence privilege leak accepted');
RELEASE refusal;
SAVEPOINT refusal;
GRANT EXECUTE ON FUNCTION public.fasttrack_fixture_public_extra() TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-media-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.media_assert(:'refused_state'='42501','Additional routine accepted');
RELEASE refusal;
SAVEPOINT refusal;
GRANT authenticated TO kg_chart_fasttrack_guest;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-media-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.media_assert(:'refused_state'='42501','Ordinary authenticated membership accepted');
RELEASE refusal;
SAVEPOINT refusal;
ALTER FUNCTION public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text) SECURITY INVOKER;
\set ON_ERROR_STOP off
\ir ../../sql/kg-chart-restricted-media-access.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK TO refusal;
SELECT pg_temp.media_assert(:'refused_state'='55000','Installed contract drift accepted');
RELEASE refusal;
SELECT pg_temp.media_assert(NOT has_function_privilege('kg_chart_fasttrack_guest',
 'public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)','EXECUTE'),'Rejected setup retained a grant');
SELECT pg_temp.media_assert(pg_temp.media_acl()=acl AND pg_temp.media_routines()=routines,
 'Refused setup changed original permissions') FROM original_boundary;

-- Fictional enrollment occurs BEFORE the new grant: setup must work with the
-- installed active text trial, without reapplying the inactive media installer.
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_olr1a_review_new_learner('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 PERFORM public.kg_chart_olr1a_enroll_new_learner('10000000-0000-0000-0000-000000000006','outsider@example.invalid',
  r->>'review_digest','Fictional restricted-media fixture',0,ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]');
END $$;
RESET ROLE;
UPDATE public.kg_chart_vocabulary SET image_filename='fictional-rice.png' WHERE id='20000000-0000-0000-0000-000000000001';
INSERT INTO kg_chart_ol1b_private.online_chart_media(asset_id,word_id,language_code,topic_id,kind,voice,expected_source,mime_type)
VALUES
 ('e2030000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','my','food','image',NULL,'fictional-rice.png','image/png'),
 ('e2030000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','my','food','audio','f','Rice Burmese','audio/mpeg'),
 ('e2030000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001','my','food','audio','m','Rice Burmese','audio/mpeg'),
 ('e2030000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000002','my','food','audio','f','Previous Burmese text','audio/mpeg');
UPDATE kg_chart_ol1b_private.online_chart_media
 SET state='verified',byte_size=11,sha256_hex=repeat('a',64),verified_at=now(),verification_receipt_sha256=repeat('b',64)
 WHERE asset_id IN('e2030000-0000-0000-0000-000000000001','e2030000-0000-0000-0000-000000000002','e2030000-0000-0000-0000-000000000004');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE kg_chart_fasttrack_guest;
DO $$ DECLARE rev bigint; BEGIN
 rev:=(public.kg_chart_ol2_my_chart_catalog()->>'permission_revision')::bigint;
 IF public.kg_chart_ol2_my_chart_topic(rev,'my','food')->'topic'->>'topic_id' IS DISTINCT FROM 'food' THEN
  RAISE EXCEPTION 'Original guest text access failed'; END IF;
 PERFORM pg_temp.media_deny(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''my'',''food'',''20000000-0000-0000-0000-000000000001'',''image'',NULL)',rev),'42501');
END $$;
RESET ROLE;
CREATE TEMP TABLE before_grant AS SELECT pg_temp.media_state() AS state,pg_temp.media_acl() AS acl;
\ir ../../sql/kg-chart-restricted-media-access.sql
SELECT pg_temp.media_assert(pg_temp.media_state()=state AND pg_temp.media_acl()=acl,
 'Single grant altered rows or unrelated permissions') FROM before_grant;
SELECT pg_temp.media_assert(pg_temp.media_routines()=(SELECT array_agg(p ORDER BY p)
 FROM unnest(routines||'public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)'::regprocedure::oid) AS x(p)),
 'Granted routine set differs from exact five') FROM original_boundary;

-- Assigned projection, source/state absence, scope, revision, and direct data.
SET LOCAL ROLE kg_chart_fasttrack_guest;
DO $$ DECLARE rev bigint; r jsonb; word uuid:='20000000-0000-0000-0000-000000000001'; BEGIN
 rev:=(public.kg_chart_ol2_my_chart_catalog()->>'permission_revision')::bigint;
 r:=public.kg_chart_ol2_my_chart_media(rev,'my','food',word,'image',NULL);
 IF r IS DISTINCT FROM jsonb_build_object('contract',1,'owner_id','10000000-0000-0000-0000-000000000006',
  'permission_revision',rev,'word_id',word,'language_code','my','topic_id','food','kind','image','voice',NULL,
  'asset_id','e2030000-0000-0000-0000-000000000001','mime_type','image/png','byte_size',11,'sha256_hex',repeat('a',64))
 THEN RAISE EXCEPTION 'Assigned guest image projection differs'; END IF;
 r:=public.kg_chart_ol2_my_chart_media(rev,'my','food',word,'audio','f');
 IF r->>'asset_id' IS DISTINCT FROM 'e2030000-0000-0000-0000-000000000002'
 OR r->>'voice' IS DISTINCT FROM 'f' THEN RAISE EXCEPTION 'Assigned guest voice differs'; END IF;
 IF public.kg_chart_ol2_my_chart_media(rev,'my','food',word,'audio','m') IS NOT NULL
 OR public.kg_chart_ol2_my_chart_media(rev,'my','food','20000000-0000-0000-0000-000000000002','audio','f') IS NOT NULL
 OR public.kg_chart_ol2_my_chart_media(rev,'my','food','20000000-0000-0000-0000-000000000002','audio','m') IS NOT NULL
 THEN RAISE EXCEPTION 'Staged, stale-source or absent media became available'; END IF;
 PERFORM pg_temp.media_deny(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''ja'',''food'',%L,''audio'',''f'')',rev,word),'42501');
 PERFORM pg_temp.media_deny(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''my'',''friends'',''20000000-0000-0000-0000-000000000003'',''audio'',''f'')',rev),'42501');
 PERFORM pg_temp.media_deny(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''my'',''food'',''20000000-0000-0000-0000-000000000003'',''audio'',''f'')',rev),'42501');
 PERFORM pg_temp.media_deny(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''my'',''food'',%L,''image'',NULL)',rev-1,word),'PT409');
 PERFORM pg_temp.media_deny(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''my'',''food'',%L,''audio'',NULL)',rev,word),'22023');
 PERFORM pg_temp.media_deny('SELECT * FROM kg_chart_ol1b_private.online_chart_media','42501');
 PERFORM pg_temp.media_deny('UPDATE kg_chart_ol1b_private.online_chart_media SET state=''disabled''','42501');
 PERFORM pg_temp.media_deny('SELECT * FROM public.fasttrack_fixture_auth_only','42501');
END $$;
RESET ROLE;
UPDATE kg_chart_ol1b_private.online_chart_media SET state='disabled'
 WHERE asset_id='e2030000-0000-0000-0000-000000000002';
SET LOCAL ROLE kg_chart_fasttrack_guest;
DO $$ DECLARE rev bigint; BEGIN
 rev:=(public.kg_chart_ol2_my_chart_catalog()->>'permission_revision')::bigint;
 IF public.kg_chart_ol2_my_chart_media(rev,'my','food','20000000-0000-0000-0000-000000000001','audio','f') IS NOT NULL
 THEN RAISE EXCEPTION 'Disabled media remained available'; END IF;
END $$;
RESET ROLE;

-- Same role must be refused after disable/revoke. The original hook must
-- continue classifying the fictional identity as guest in both states.
DO $$ DECLARE closing text; rev bigint; r jsonb; event jsonb; BEGIN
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
  IF event->'claims'->>'role' IS DISTINCT FROM 'kg_chart_fasttrack_guest' THEN
   RAISE EXCEPTION 'Closed learner token classification changed'; END IF;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
  SET LOCAL ROLE kg_chart_fasttrack_guest;
  PERFORM pg_temp.media_deny(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''my'',''food'',''20000000-0000-0000-0000-000000000001'',''image'',NULL)',rev),'42501');
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
  SET LOCAL ROLE authenticated;
  PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000006','outsider@example.invalid',(r->>'revision')::bigint,'active',
   ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart']);
  RESET ROLE;
 END LOOP;
END $$;

CREATE TEMP TABLE before_rollback AS SELECT pg_temp.media_state() AS state,pg_temp.media_acl() AS acl;
\ir ../../sql/kg-chart-restricted-media-access-rollback.sql
\ir ../../sql/kg-chart-restricted-media-access-rollback.sql
SELECT pg_temp.media_assert(pg_temp.media_state()=state AND pg_temp.media_acl()=acl,
 'Rollback altered rows or unrelated permissions') FROM before_rollback;
SELECT pg_temp.media_assert(pg_temp.media_routines()=routines AND pg_temp.media_acl()=acl,
 'Rollback did not restore the original four-RPC permission boundary') FROM original_boundary;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE kg_chart_fasttrack_guest;
DO $$ DECLARE rev bigint; BEGIN
 IF public.kg_chart_is_allowed() IS DISTINCT FROM true
 OR public.kg_chart_u3_my_access_snapshot()->>'mode' IS DISTINCT FROM 'restricted' THEN
  RAISE EXCEPTION 'Rollback changed original admission/snapshot'; END IF;
 rev:=(public.kg_chart_ol2_my_chart_catalog()->>'permission_revision')::bigint;
 IF public.kg_chart_ol2_my_chart_topic(rev,'my','food')->'topic'->>'topic_id' IS DISTINCT FROM 'food' THEN
  RAISE EXCEPTION 'Rollback broke original text lesson'; END IF;
 PERFORM pg_temp.media_deny(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''my'',''food'',''20000000-0000-0000-0000-000000000001'',''image'',NULL)',rev),'42501');
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'RESTRICTED_MEDIA_ACCESS_PASS: rejected widening; exact five RPCs; scoped media; disable/revoke; four RPCs restored; no hosted operations';
