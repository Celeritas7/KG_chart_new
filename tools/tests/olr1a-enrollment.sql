-- Disposable OL-R1A first enrollment assertions. Everything rolls back.
DO $$ BEGIN IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF; END $$;
BEGIN;
CREATE FUNCTION public.olr1a_expect(p_sql text,p_state text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN IF SQLSTATE=p_state THEN RETURN; END IF; RAISE; END;
 RAISE EXCEPTION 'Unexpected successful request: %',p_sql;
END $$;
REVOKE ALL ON FUNCTION public.olr1a_expect(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.olr1a_expect(text,text) TO authenticated,anon,service_role;

-- Fresh confirmed accounts are invented. No real Auth operation.
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('10000000-0000-0000-0000-000000000010','fresh-b@example.invalid',now()),
 ('10000000-0000-0000-0000-000000000011','late@example.invalid',now()),
 ('10000000-0000-0000-0000-000000000012','history@example.invalid',now()),
 ('10000000-0000-0000-0000-000000000013','unconfirmed-fresh@example.invalid',NULL),
 ('10000000-0000-0000-0000-000000000014','duplicate@example.invalid',now()),
 ('10000000-0000-0000-0000-000000000015','DUPLICATE@example.invalid',NULL),
 ('10000000-0000-0000-0000-000000000016','former@example.invalid',now());
INSERT INTO public.kg_chart_user_prefs(user_id) VALUES('10000000-0000-0000-0000-000000000012');
INSERT INTO public.kg_chart_users(email,role) VALUES('former@example.invalid','operator');
DELETE FROM public.kg_chart_users WHERE email='former@example.invalid';

-- Retain a draft to prove ordinary source publication and rollback behavior.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],
 '[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart'],0);
DO $$ DECLARE q jsonb; u uuid:='10000000-0000-0000-0000-000000000006'; e text:='outsider@example.invalid'; BEGIN
 q:=public.kg_chart_olr1a_review_new_learner(u,e);
 IF q->>'actor_id' IS DISTINCT FROM '10000000-0000-0000-0000-000000000001' OR q->>'expected_revision' IS DISTINCT FROM '0'
  OR q->>'uid' IS DISTINCT FROM u::text OR q->>'email' IS DISTINCT FROM e OR q->>'feature' IS DISTINCT FROM 'chart'
  OR q->>'review_digest' !~ '^[0-9a-f]{64}$' OR (SELECT count(*) FROM jsonb_object_keys(q))<>7 THEN
  RAISE EXCEPTION 'Invalid fresh review'; END IF;
 IF q IS DISTINCT FROM public.kg_chart_olr1a_review_new_learner(u,e) THEN RAISE EXCEPTION 'Review changed without source change'; END IF;
 BEGIN
  PERFORM public.kg_chart_olr1a_enroll_new_learner(u,e,q->>'review_digest','fictional review',0,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]');
  RAISE EXCEPTION 'Retained inactive constraint bypassed';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM kg_chart_ol1b_private.anchors WHERE email='outsider@example.invalid')
 OR EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email='outsider@example.invalid')
 OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners)
 OR EXISTS(SELECT 1 FROM public.kg_chart_access_profiles WHERE email='outsider@example.invalid')
 OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.operation_context)
 OR (SELECT revision FROM public.kg_chart_access_profiles WHERE email='japanese@example.invalid')<>1 THEN
  RAISE EXCEPTION 'Inactive attempted enrollment left partial rows or advanced existing draft'; END IF;
END $$;

-- Strict fresh identity, canonical input, and privilege fences.
SET LOCAL ROLE authenticated;
SELECT public.olr1a_expect('SELECT public.kg_chart_olr1a_review_new_learner(''10000000-0000-0000-0000-000000000006'',''Outsider@example.invalid'')','22023');
SELECT public.olr1a_expect('SELECT public.kg_chart_olr1a_review_new_learner(''10000000-0000-0000-0000-000000000006'',''fresh-b@example.invalid'')','42501');
SELECT public.olr1a_expect('SELECT public.kg_chart_olr1a_review_new_learner(''10000000-0000-0000-0000-000000000002'',''japanese@example.invalid'')','42501');
SELECT public.olr1a_expect('SELECT public.kg_chart_olr1a_review_new_learner(''10000000-0000-0000-0000-000000000007'',''registry@example.invalid'')','42501');
SELECT public.olr1a_expect('SELECT public.kg_chart_olr1a_review_new_learner(''10000000-0000-0000-0000-000000000012'',''history@example.invalid'')','42501');
SELECT public.olr1a_expect('SELECT public.kg_chart_olr1a_review_new_learner(''10000000-0000-0000-0000-000000000013'',''unconfirmed-fresh@example.invalid'')','42501');
SELECT public.olr1a_expect('SELECT public.kg_chart_olr1a_review_new_learner(''10000000-0000-0000-0000-000000000014'',''duplicate@example.invalid'')','42501');
SELECT public.olr1a_expect('SELECT public.kg_chart_olr1a_review_new_learner(''10000000-0000-0000-0000-000000000016'',''former@example.invalid'')','42501');
SELECT public.olr1a_expect('SELECT kg_chart_ol1b_private.olr1a_fresh_target(''10000000-0000-0000-0000-000000000006'',''outsider@example.invalid'')','42501');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000007',true);
SELECT public.olr1a_expect('SELECT public.kg_chart_olr1a_review_new_learner(''10000000-0000-0000-0000-000000000006'',''outsider@example.invalid'')','42501');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',true);
SELECT public.olr1a_expect('SELECT public.kg_chart_olr1a_review_new_learner(''10000000-0000-0000-0000-000000000006'',''outsider@example.invalid'')','42501');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT public.olr1a_expect('SELECT public.kg_chart_olr1a_review_new_learner(''10000000-0000-0000-0000-000000000006'',''outsider@example.invalid'')','42501');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT public.olr1a_expect('SELECT public.kg_chart_olr1a_review_new_learner(''10000000-0000-0000-0000-000000000006'',''outsider@example.invalid'')','42501');
RESET ROLE;

-- Synthetic activation only. A test-only AFTER ROW trigger proves the
-- intermediate allowlist-present / profile-missing state denies caller().
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
CREATE FUNCTION public.olr1a_observe_staged() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE old_sub text; target uuid; s jsonb;
BEGIN
 IF NEW.email NOT IN ('outsider@example.invalid','fresh-b@example.invalid','late@example.invalid') THEN RETURN NEW; END IF;
 SELECT id INTO target FROM auth.users WHERE lower(email)=NEW.email;
 old_sub:=current_setting('request.jwt.claim.sub');
 PERFORM set_config('request.jwt.claim.sub',target::text,true);
 s:=kg_chart_ol1b_private.caller();
 PERFORM set_config('request.jwt.claim.sub',old_sub,true);
 IF s IS NOT NULL OR NOT EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners WHERE uid=target AND NOT ready)
  OR EXISTS(SELECT 1 FROM public.kg_chart_access_profiles WHERE email=NEW.email) THEN
  RAISE EXCEPTION 'Staged identity admitted or binding order incorrect'; END IF;
 RAISE NOTICE 'OLR1A_STAGED_DENIAL_PASS %',NEW.email;
 RETURN NEW;
END $$;
CREATE TRIGGER olr1a_observe_staged AFTER INSERT ON public.kg_chart_users FOR EACH ROW EXECUTE FUNCTION public.olr1a_observe_staged();
CREATE FUNCTION public.olr1a_inject_late() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN IF NEW.email='late@example.invalid' AND NEW.details->>'enrollment'='atomic_first_enrollment' THEN
 RAISE EXCEPTION 'Fictional late audit failure' USING ERRCODE='23514'; END IF; RETURN NEW; END $$;
CREATE TRIGGER olr1a_inject_late BEFORE INSERT ON kg_chart_ol1b_private.lifecycle_audit FOR EACH ROW EXECUTE FUNCTION public.olr1a_inject_late();

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE q jsonb; u uuid:='10000000-0000-0000-0000-000000000006'; e text:='outsider@example.invalid'; a jsonb; BEGIN
 q:=public.kg_chart_olr1a_review_new_learner(u,e);
 BEGIN PERFORM public.kg_chart_olr1a_enroll_new_learner(u,e,repeat('a',64),'fictional review',0,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]');
  RAISE EXCEPTION 'Stale digest accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.kg_chart_olr1a_enroll_new_learner(u,e,q->>'review_digest','fictional review',1,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]');
  RAISE EXCEPTION 'Nonzero expected revision accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.kg_chart_olr1a_enroll_new_learner(u,e,q->>'review_digest',' ',0,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]');
  RAISE EXCEPTION 'Missing external review accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.kg_chart_olr1a_enroll_new_learner(u,e,q->>'review_digest','fictional review',0,ARRAY['ja','my'],'[{"language_code":"ja","topic_id":"food"}]');
  RAISE EXCEPTION 'Unselected lesson language accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.kg_chart_olr1a_enroll_new_learner(u,e,q->>'review_digest','fictional review',0,ARRAY['ja'],'[{"language_code":"ja","topic_id":"hidden"}]');
  RAISE EXCEPTION 'Hidden lesson accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.kg_chart_olr1a_enroll_new_learner(u,e,q->>'review_digest','fictional review',0,ARRAY['my'],'[{"language_code":"my","topic_id":"friends"}]');
  RAISE EXCEPTION 'Excluded private lesson accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.kg_chart_olr1a_enroll_new_learner(u,e,q->>'review_digest','fictional review',0,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food","extra":true}]');
  RAISE EXCEPTION 'Unexpected topic keys accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 a:=public.kg_chart_olr1a_enroll_new_learner(u,e,q->>'review_digest','fictional review',0,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]');
 IF a IS DISTINCT FROM jsonb_build_object('contract',1,'actor_id','10000000-0000-0000-0000-000000000001',
  'uid',u,'email',e,'mode','restricted','state','active','revision',1,'review_digest',q->>'review_digest') THEN
  RAISE EXCEPTION 'Enrollment receipt mismatch'; END IF;
 BEGIN PERFORM public.kg_chart_olr1a_enroll_new_learner(u,e,q->>'review_digest','fictional review',0,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]');
  RAISE EXCEPTION 'Duplicate enrollment accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
DO $$ DECLARE q jsonb; BEGIN
 q:=public.kg_chart_olr1a_review_new_learner('10000000-0000-0000-0000-000000000010','fresh-b@example.invalid');
 PERFORM public.kg_chart_olr1a_enroll_new_learner('10000000-0000-0000-0000-000000000010','fresh-b@example.invalid',
   q->>'review_digest','fictional review',0,ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]');
 q:=public.kg_chart_olr1a_review_new_learner('10000000-0000-0000-0000-000000000011','late@example.invalid');
 BEGIN
  PERFORM public.kg_chart_olr1a_enroll_new_learner('10000000-0000-0000-0000-000000000011','late@example.invalid',
    q->>'review_digest','fictional review',0,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]');
  RAISE EXCEPTION 'Injected late failure did not fire';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF q IS DISTINCT FROM public.kg_chart_olr1a_review_new_learner('10000000-0000-0000-0000-000000000011','late@example.invalid') THEN
  RAISE EXCEPTION 'Late failure altered reviewed data'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM kg_chart_ol1b_private.anchors WHERE email='late@example.invalid')
 OR EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email='late@example.invalid')
 OR EXISTS(SELECT 1 FROM public.kg_chart_access_profiles WHERE email='late@example.invalid')
 OR EXISTS(SELECT 1 FROM public.kg_chart_access_draft_audit WHERE email='late@example.invalid')
 OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners WHERE email='late@example.invalid')
 OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.lifecycle_audit WHERE email='late@example.invalid')
 OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.operation_context)
 OR (SELECT count(*) FROM kg_chart_ol1b_private.learners)<>2
 OR (SELECT revision FROM public.kg_chart_access_profiles WHERE email='japanese@example.invalid')<>3
 OR (SELECT count(*) FROM public.kg_chart_access_draft_audit WHERE email IN ('outsider@example.invalid','fresh-b@example.invalid')
   AND snapshot->>'publication'='atomic_first_enrollment' AND revision=1 AND snapshot->'features'='["chart"]')<>2
 OR (SELECT count(*) FROM kg_chart_ol1b_private.lifecycle_audit WHERE email IN ('outsider@example.invalid','fresh-b@example.invalid')
   AND details->>'enrollment'='atomic_first_enrollment' AND revision=1 AND previous_revision=0 AND from_state='unbound' AND to_state='active')<>2
 OR (SELECT count(*) FROM public.kg_chart_quiz_sessions)<>2 THEN RAISE EXCEPTION 'Rollback, audit, or existing history/revision preservation failed'; END IF;
END $$;
-- First learner may be revised by subsequent admission source publication;
-- no prior grants are widened or overwritten.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE s jsonb; c jsonb; rev bigint; BEGIN
 s:=public.kg_chart_u3_my_access_snapshot(); c:=public.kg_chart_ol2_my_chart_catalog(); rev:=(s->>'revision')::bigint;
 IF s->>'mode'<>'restricted' OR s->>'server_enforced'<>'true' OR s->'languages'<>'["ja"]'
  OR s->'features'<>'["chart"]' OR c->>'owner_id'<>'10000000-0000-0000-0000-000000000006'
  OR EXISTS(SELECT 1 FROM public.kg_chart_vocabulary_translations WHERE language_code<>'ja')
  OR jsonb_array_length(public.kg_chart_ol2_my_chart_topic(rev,'ja','food')->'words')<>2 THEN RAISE EXCEPTION 'Fresh Japanese learner scope widened'; END IF;
 PERFORM public.olr1a_expect(format('SELECT public.kg_chart_ol2_my_chart_topic(%s,''my'',''food'')',rev),'42501');
 PERFORM public.olr1a_expect('SELECT public.kg_chart_olr1a_review_new_learner(''10000000-0000-0000-0000-000000000011'',''late@example.invalid'')','42501');
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000010',true);
DO $$ DECLARE s jsonb; BEGIN
 s:=public.kg_chart_u3_my_access_snapshot();
 IF s->'languages'<>'["my"]' OR s->'features'<>'["chart"]'
  OR EXISTS(SELECT 1 FROM public.kg_chart_vocabulary_translations WHERE language_code<>'my')
  OR EXISTS(SELECT 1 FROM public.kg_chart_vocabulary_translations t JOIN public.kg_chart_vocabulary v ON v.id=t.vocabulary_id WHERE v.topic_id<>'food') THEN
  RAISE EXCEPTION 'Fresh Burmese learner scope widened'; END IF;
END $$;
-- The first-enrollment observer has served its purpose. Lifecycle restore
-- deliberately reinserts a retained, already-bound identity, not a fresh stage.
RESET ROLE;
DROP TRIGGER olr1a_observe_staged ON public.kg_chart_users;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
DO $$ DECLARE r jsonb; u uuid:='10000000-0000-0000-0000-000000000006'; e text:='outsider@example.invalid'; BEGIN
 r:=public.kg_chart_ol2_admin_lifecycle_state(u,e);
 IF r->>'state'<>'active' OR r->'last_transition'->>'from_state'<>'unbound' THEN RAISE EXCEPTION 'Existing admin readback incompatible'; END IF;
 PERFORM public.kg_chart_ol1b_learner_lifecycle(u,e,(r->>'revision')::bigint,'revoked');
 r:=public.kg_chart_ol2_admin_lifecycle_state(u,e);
 IF r->>'restore_available'<>'true' THEN RAISE EXCEPTION 'Existing restore incompatible'; END IF;
 PERFORM public.kg_chart_ol1b_learner_lifecycle(u,e,(r->>'revision')::bigint,'active',ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart']);
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',true);
DO $$ BEGIN IF public.kg_chart_u3_my_access_snapshot()->'languages'<>'["my"]'
 OR EXISTS(SELECT 1 FROM public.kg_chart_vocabulary_translations WHERE language_code='ja') THEN RAISE EXCEPTION 'Restore widened access'; END IF; END $$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
SELECT 'OLR1A_ENROLLMENT_SQL_PASS: inactive and late rollback, staged denial, distinct scoped learners, review/identity/history, audit, lifecycle';
