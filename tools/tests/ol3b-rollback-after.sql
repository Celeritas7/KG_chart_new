-- Continuation of ol3b-rollback-before.sql, after the exact committed inactive bundle.
SET search_path = public, pg_catalog;
DO $$ BEGIN
 IF current_database()<>'kg_ol1a_fixture' OR inet_server_addr() IS NOT NULL
 OR to_regclass('pg_temp.rb_original_rel') IS NULL THEN RAISE EXCEPTION 'Fictional baseline session required'; END IF;
 IF NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='public.kg_chart_access_profiles'::regclass
 AND conname='kg_ol1a_legacy_only' AND convalidated AND pg_get_constraintdef(oid)='CHECK ((mode = ''legacy''::text))')
 OR EXISTS(SELECT FROM kg_chart_ol1b_private.learners)
 OR EXISTS(SELECT FROM kg_chart_ol1b_private.operation_context)
 OR EXISTS(SELECT FROM kg_chart_ol1b_private.write_intents)
 OR EXISTS(SELECT FROM kg_chart_ol1b_private.lifecycle_audit)
 OR EXISTS(SELECT FROM kg_chart_ol1b_private.save_receipts)
 THEN RAISE EXCEPTION 'Never compensate activated/managed state'; END IF;
 IF EXISTS(SELECT * FROM rb_original_rows EXCEPT SELECT * FROM pg_temp.rb_rows())
 THEN RAISE EXCEPTION 'Installation changed original fixture rows or sequence state'; END IF;
END $$;
-- Compare baseline and installed catalog, not prefix-based deletion.
CREATE TEMP TABLE rb_new_pol AS SELECT p.* FROM rb_pol p JOIN rb_original_rel r ON r.oid=p.rel
 WHERE NOT EXISTS(SELECT FROM rb_original_pol b WHERE b.rel=p.rel AND b.name=p.name);
CREATE TEMP TABLE rb_new_trg AS SELECT t.* FROM rb_trg t JOIN rb_original_rel r ON r.oid=t.rel
 WHERE NOT EXISTS(SELECT FROM rb_original_trg b WHERE b.rel=t.rel AND b.name=t.name);
CREATE TEMP TABLE rb_new_rel AS SELECT * FROM rb_rel r WHERE NOT EXISTS(SELECT FROM rb_original_rel b WHERE b.oid=r.oid);
CREATE TEMP TABLE rb_new_fn AS SELECT * FROM rb_fn f WHERE NOT EXISTS(SELECT FROM rb_original_fn b WHERE b.oid=f.oid);

DO $$ BEGIN
 IF EXISTS(SELECT rel,name FROM rb_new_pol EXCEPT SELECT rel,name FROM rb_expected_pol)
 OR EXISTS(SELECT rel,name FROM rb_expected_pol EXCEPT SELECT rel,name FROM rb_new_pol)
 OR EXISTS(SELECT rel,name FROM rb_new_trg EXCEPT SELECT rel,name FROM rb_expected_trg)
 OR EXISTS(SELECT rel,name FROM rb_expected_trg EXCEPT SELECT rel,name FROM rb_new_trg)
 OR EXISTS(SELECT FROM rb_new_pol WHERE polpermissive)
 OR EXISTS(SELECT FROM rb_new_trg t WHERE NOT EXISTS(SELECT FROM rb_new_fn f WHERE f.oid=t.tgfoid AND f.ns='kg_chart_ol1b_private'))
 OR EXISTS(SELECT * FROM rb_original_pol EXCEPT SELECT * FROM rb_pol)
 OR EXISTS(SELECT * FROM rb_original_trg EXCEPT SELECT * FROM rb_trg)
 OR EXISTS(SELECT FROM rb_original_fn b LEFT JOIN rb_fn f USING(oid)
 WHERE (f.oid IS NULL OR f.definition IS DISTINCT FROM b.definition OR f.acl IS DISTINCT FROM b.acl OR f.acl_null IS DISTINCT FROM b.acl_null OR f.owner IS DISTINCT FROM b.owner)
 AND NOT EXISTS(SELECT FROM rb_affected_fn a WHERE a.signature=b.signature))
 OR EXISTS(SELECT FROM rb_original_rel b LEFT JOIN rb_rel r USING(oid)
 WHERE r.oid IS NULL OR r.owner IS DISTINCT FROM b.owner OR r.rls IS DISTINCT FROM b.rls OR r.force_rls IS DISTINCT FROM b.force_rls
 OR r.columns IS DISTINCT FROM b.columns OR r.constraints IS DISTINCT FROM b.constraints
 OR ((r.acl IS DISTINCT FROM b.acl OR r.acl_null IS DISTINCT FROM b.acl_null)
 AND NOT EXISTS(SELECT FROM rb_affected_rel a WHERE a.oid=b.oid)))
 OR EXISTS(SELECT FROM rb_new_rel WHERE ns NOT IN ('public','kg_chart_ol1a_private','kg_chart_ol1b_private') OR kind NOT IN ('r','S'))
 OR EXISTS(SELECT FROM rb_new_fn WHERE ns NOT IN ('public','kg_chart_ol1a_private','kg_chart_ol1b_private'))
 OR EXISTS(SELECT FROM rb_new_rel WHERE ns='public' AND name NOT IN ('kg_chart_access_profiles','kg_chart_access_languages','kg_chart_access_topics',
 'kg_chart_access_feature_catalog','kg_chart_access_features','kg_chart_access_draft_audit','kg_chart_access_draft_audit_id_seq'))
 THEN RAISE EXCEPTION 'Unreviewed candidate delta; refuse compensation'; END IF;
END $$;
SELECT 'OL3B_ROLLBACK_DELTA_PASS';

-- Prove normal legacy writes after the installation COMMIT are not lost.
BEGIN;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF public.kg_chart_is_allowed() IS DISTINCT FROM true OR NOT EXISTS(SELECT FROM public.kg_chart_vocabulary)
 OR public.kg_chart_u3_my_access_snapshot()->>'mode' IS DISTINCT FROM 'legacy'
 THEN RAISE EXCEPTION 'Installed legacy compatibility failed'; END IF;
END $$;
INSERT INTO public.kg_chart_quiz_sessions(id,user_id,language_code,topic_id,quiz_type,total_questions,correct_answers,difficulty,completed_at)
VALUES('40000000-0000-0000-0000-000000000099','10000000-0000-0000-0000-000000000002','ja','food','native_to_image',2,2,1,now());
UPDATE public.kg_chart_user_prefs SET audio_muted=false WHERE user_id=auth.uid();
RESET ROLE;
INSERT INTO auth.users VALUES('10000000-0000-0000-0000-000000000099','new-outsider@example.invalid',now());
COMMIT;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM auth.fixture_signup_log WHERE uid='10000000-0000-0000-0000-000000000099')
 OR NOT EXISTS(SELECT FROM public.kg_chart_quiz_sessions WHERE id='40000000-0000-0000-0000-000000000099')
 OR NOT EXISTS(SELECT FROM public.kg_chart_user_prefs WHERE user_id='10000000-0000-0000-0000-000000000002' AND NOT audio_muted)
 THEN RAISE EXCEPTION 'Post-install committed fixture writes missing'; END IF;
END $$;
CREATE TEMP TABLE rb_before_compensation AS SELECT * FROM pg_temp.rb_rows();

-- This intentionally uses only captured fictional objects in the exact isolated session.
-- No drops of relations, schemas, functions, or history; revoke new API exposure.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
DO $rollback$
DECLARE r record; a record; target text; kind text; role_sql text;
BEGIN
 IF EXISTS(SELECT FROM kg_chart_ol1b_private.learners) OR EXISTS(SELECT FROM kg_chart_ol1b_private.operation_context)
 OR EXISTS(SELECT FROM kg_chart_ol1b_private.write_intents) OR EXISTS(SELECT FROM kg_chart_ol1b_private.lifecycle_audit)
 OR EXISTS(SELECT FROM kg_chart_ol1b_private.save_receipts)
 OR EXISTS(SELECT FROM public.kg_chart_access_profiles WHERE mode<>'legacy')
 THEN RAISE EXCEPTION 'Managed history or context: stop'; END IF;
 FOR r IN SELECT p.name,b.ns,b.name AS relation FROM rb_new_pol p JOIN rb_original_rel b ON b.oid=p.rel LOOP
   EXECUTE format('DROP POLICY %I ON %I.%I',r.name,r.ns,r.relation);
 END LOOP;
 FOR r IN SELECT t.name,b.ns,b.name AS relation FROM rb_new_trg t JOIN rb_original_rel b ON b.oid=t.rel LOOP
   EXECUTE format('DROP TRIGGER %I ON %I.%I',r.name,r.ns,r.relation);
 END LOOP;
 FOR r IN SELECT f.* FROM rb_original_fn f JOIN rb_affected_fn a USING(signature) LOOP
   EXECUTE r.definition;
 END LOOP;
 -- Explicit original ACLs, owner as sole grantor, no grant options to non-owner.
 FOR r IN
 SELECT format('%I.%I',ns,name) AS target,CASE WHEN kind='S' THEN 'SEQUENCE' ELSE 'TABLE' END AS object_kind,owner,raw_acl
 FROM rb_affected_rel
 UNION ALL
 SELECT signature,'FUNCTION',owner,raw_acl FROM rb_original_fn JOIN rb_affected_fn USING(signature)
 LOOP
   IF r.raw_acl IS NULL OR EXISTS(SELECT FROM aclexplode(r.raw_acl) a WHERE a.grantor<>r.owner OR (a.grantee<>r.owner AND a.is_grantable))
   OR EXISTS(SELECT FROM aclexplode(r.raw_acl) a WHERE a.grantee<>r.owner AND a.grantee NOT IN (0,'anon'::regrole::oid,'authenticated'::regrole::oid,'service_role'::regrole::oid))
   THEN RAISE EXCEPTION 'Unreviewed fixture ACL'; END IF;
   EXECUTE format('REVOKE ALL ON %s %s FROM PUBLIC,anon,authenticated,service_role',r.object_kind,r.target);
   FOR a IN SELECT * FROM aclexplode(r.raw_acl) WHERE grantee<>r.owner LOOP
     role_sql:=CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END;
     EXECUTE format('GRANT %s ON %s %s TO %s',a.privilege_type,r.object_kind,r.target,role_sql);
   END LOOP;
 END LOOP;
 FOR r IN SELECT * FROM rb_new_rel LOOP
   EXECUTE format('REVOKE ALL ON %s %I.%I FROM PUBLIC,anon,authenticated,service_role',
   CASE WHEN r.kind='S' THEN 'SEQUENCE' ELSE 'TABLE' END,r.ns,r.name);
 END LOOP;
 FOR r IN SELECT * FROM rb_new_fn LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',r.signature);
 END LOOP;
 REVOKE ALL ON SCHEMA kg_chart_ol1a_private,kg_chart_ol1b_private FROM PUBLIC,anon,authenticated,service_role;
END $rollback$;

-- Verify full original scoped definitions and ACLs before committing compensation.
DO $$ BEGIN
 IF EXISTS(SELECT oid,ns,name,kind,owner,rls,force_rls,acl,acl_null,columns,constraints FROM rb_original_rel
 EXCEPT SELECT oid,ns,name,kind,owner,rls,force_rls,acl,acl_null,columns,constraints FROM rb_rel)
 OR EXISTS(SELECT oid,ns,name,signature,owner,definition,acl,acl_null FROM rb_original_fn
 EXCEPT SELECT oid,ns,name,signature,owner,definition,acl,acl_null FROM rb_fn)
 OR EXISTS(SELECT * FROM rb_original_pol EXCEPT SELECT * FROM rb_pol)
 OR EXISTS(SELECT p.* FROM rb_pol p JOIN rb_original_rel r ON p.rel=r.oid EXCEPT SELECT * FROM rb_original_pol)
 OR EXISTS(SELECT * FROM rb_original_trg EXCEPT SELECT * FROM rb_trg)
 OR EXISTS(SELECT t.* FROM rb_trg t JOIN rb_original_rel r ON t.rel=r.oid EXCEPT SELECT * FROM rb_original_trg)
 OR EXISTS(SELECT * FROM rb_original_defaults EXCEPT SELECT * FROM pg_default_acl)
 OR EXISTS(SELECT * FROM pg_default_acl EXCEPT SELECT * FROM rb_original_defaults)
 OR EXISTS(SELECT * FROM rb_before_compensation EXCEPT SELECT * FROM pg_temp.rb_rows())
 OR EXISTS(SELECT * FROM pg_temp.rb_rows() EXCEPT SELECT * FROM rb_before_compensation)
 THEN RAISE EXCEPTION 'Original catalog or preserved rows mismatch'; END IF;
END $$;
DO $$ DECLARE role_name text; r record;
BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   FOR r IN SELECT * FROM rb_new_rel LOOP
     IF r.kind='S' THEN
       IF has_sequence_privilege(role_name,r.oid,'USAGE,SELECT,UPDATE') THEN RAISE EXCEPTION 'New sequence exposed'; END IF;
     ELSE
       IF has_table_privilege(role_name,r.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
       OR has_any_column_privilege(role_name,r.oid,'SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'New relation exposed'; END IF;
     END IF;
   END LOOP;
   IF EXISTS(SELECT FROM rb_new_fn f WHERE has_function_privilege(role_name,f.oid,'EXECUTE'))
   OR has_schema_privilege(role_name,'kg_chart_ol1a_private','USAGE,CREATE')
   OR has_schema_privilege(role_name,'kg_chart_ol1b_private','USAGE,CREATE')
   THEN RAISE EXCEPTION 'New API/schema exposed'; END IF;
 END LOOP;
END $$;
COMMIT;
SELECT 'OL3B_ROLLBACK_CATALOG_DATA_QUARANTINE_PASS';

-- Smoke the restored old contract and a provider-free shared service path.
BEGIN;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF public.kg_chart_is_allowed() IS DISTINCT FROM true OR NOT EXISTS(SELECT FROM public.kg_chart_vocabulary)
 OR NOT EXISTS(SELECT FROM public.kg_chart_quiz_sessions WHERE id='40000000-0000-0000-0000-000000000099')
 OR public.kg_chart_my_private_lesson_visibility('ja')->>'contract' IS DISTINCT FROM '1'
 THEN RAISE EXCEPTION 'Restored legacy contract failed'; END IF;
 BEGIN PERFORM public.kg_chart_u3_my_access_snapshot(); RAISE EXCEPTION 'Candidate endpoint exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000099',true);
DO $$ BEGIN
 IF public.kg_chart_is_allowed() IS DISTINCT FROM false OR EXISTS(SELECT FROM public.kg_chart_vocabulary)
 THEN RAISE EXCEPTION 'Restored outsider unexpectedly admitted'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM public.kg_chart_settings) OR NOT EXISTS(SELECT FROM public.kg_chart_pronunciation_attempts)
 THEN RAISE EXCEPTION 'Restored provider-free service read failed'; END IF;
END $$;
RESET ROLE;
INSERT INTO auth.users VALUES('10000000-0000-0000-0000-000000000098','after-recovery@example.invalid',now());
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM auth.fixture_signup_log WHERE uid='10000000-0000-0000-0000-000000000098')
 THEN RAISE EXCEPTION 'Original Auth trigger lost'; END IF;
END $$;
ROLLBACK;
SELECT 'OL3B_SCOPED_ROLLBACK_REHEARSAL_PASS';
