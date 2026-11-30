-- Disposable OL-1A real SQL regression. All fixtures use invented identities.
DO $$ BEGIN IF current_database()<>'kg_ol1a_fixture' THEN
  RAISE EXCEPTION 'Disposable OL-1A fixture required'; END IF; END $$;
BEGIN;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000001';
DO $$
DECLARE s jsonb; a jsonb; before_rows jsonb; after_rows jsonb;
  item record; rejected boolean; v_count bigint;
BEGIN
  s:=public.kg_chart_u3_my_access_snapshot();
  IF s IS DISTINCT FROM '{"contract":1,"mode":"legacy","revision":0,"languages":null,"topics":null,"features":null,"server_enforced":false}'::jsonb
    THEN RAISE EXCEPTION 'Unexpected administrator snapshot: %',s; END IF;
  IF NOT kg_chart_ol1a_private.verified_admin() THEN RAISE EXCEPTION 'Verified admin missing'; END IF;
  IF (SELECT count(*) FROM public.kg_chart_access_feature_catalog)<>10 THEN
    RAISE EXCEPTION 'Original U1 feature catalog not available'; END IF;
  s:=public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],
    '[{"topic_id":"food","language_code":"ja"}]',ARRAY['chart','quiz.words'],0);
  IF s IS DISTINCT FROM '{"email":"japanese@example.invalid","mode":"legacy","revision":1,"language_count":1,"topic_count":1,"feature_count":2,"applied_to_learners":false}'::jsonb
    THEN RAISE EXCEPTION 'Unexpected U2 draft response: %',s; END IF;
  s:=public.kg_chart_u2_save_access_draft('burmese@example.invalid',ARRAY['my'],
    '[{"topic_id":"food","language_code":"my"},{"topic_id":"friends","language_code":"my"}]',ARRAY['chart'],0);
  IF (s->>'revision')::bigint<>1 OR s->>'applied_to_learners'<>'false' THEN
    RAISE EXCEPTION 'Burmese draft failed'; END IF;
  SELECT snapshot INTO a FROM public.kg_chart_access_draft_audit
    WHERE email='japanese@example.invalid' AND revision=1;
  IF a IS DISTINCT FROM '{"mode":"legacy","languages":["ja"],"topics":[{"topic_id":"food","language_code":"ja"}],"features":["chart","quiz.words"],"publication":"not_authorized"}'::jsonb
     OR (SELECT changed_by FROM public.kg_chart_access_draft_audit WHERE email='japanese@example.invalid')
        IS DISTINCT FROM '10000000-0000-0000-0000-000000000001'::uuid THEN
    RAISE EXCEPTION 'Wrong audit or actor'; END IF;
  IF (SELECT array_agg(language_code::text ORDER BY language_code) FROM public.kg_chart_access_languages WHERE email='japanese@example.invalid') IS DISTINCT FROM ARRAY['ja']
     OR (SELECT array_agg(language_code::text ORDER BY language_code) FROM public.kg_chart_access_languages WHERE email='burmese@example.invalid') IS DISTINCT FROM ARRAY['my']
     OR (SELECT count(*) FROM public.kg_chart_access_topics WHERE email='burmese@example.invalid')<>2
     OR (SELECT count(*) FROM public.kg_chart_access_features WHERE email='japanese@example.invalid')<>2 THEN
    RAISE EXCEPTION 'Selection rows not exact'; END IF;

  -- Preserve all rows and audit through invalid payloads and stale attempts.
  SELECT jsonb_build_array(
    (SELECT jsonb_agg(to_jsonb(t) ORDER BY email) FROM public.kg_chart_access_profiles t),
    (SELECT jsonb_agg(to_jsonb(t) ORDER BY email,language_code) FROM public.kg_chart_access_languages t),
    (SELECT jsonb_agg(to_jsonb(t) ORDER BY email,language_code,topic_id) FROM public.kg_chart_access_topics t),
    (SELECT jsonb_agg(to_jsonb(t) ORDER BY email,feature_key) FROM public.kg_chart_access_features t),
    (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.kg_chart_access_draft_audit t)
  ) INTO before_rows;
  FOR item IN SELECT * FROM (VALUES
    ('stale','40001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['my'],'[]',ARRAY['chart'],0)$q$),
    ('null revision','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],'[]',ARRAY['chart'],NULL)$q$),
    ('negative revision','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],'[]',ARRAY['chart'],-1)$q$),
    ('unsafe expected','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],'[]',ARRAY['chart'],9007199254740992)$q$),
    ('terminal reserved','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],'[]',ARRAY['chart'],9007199254740991)$q$),
    ('duplicate language','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja','ja'],'[]',ARRAY['chart'],1)$q$),
    ('duplicate feature','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],'[]',ARRAY['chart','chart'],1)$q$),
    ('unknown feature','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],'[]',ARRAY['unknown'],1)$q$),
    ('inactive language','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['te'],'[]',ARRAY['chart'],1)$q$),
    ('unknown language','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['zz'],'[]',ARRAY['chart'],1)$q$),
    ('cross language topic','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],'[{"topic_id":"food","language_code":"my"}]',ARRAY['chart'],1)$q$),
    ('missing translation','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],'[{"topic_id":"friends","language_code":"ja"}]',ARRAY['chart'],1)$q$),
    ('duplicate topic','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],'[{"topic_id":"food","language_code":"ja"},{"topic_id":"food","language_code":"ja"}]',ARRAY['chart'],1)$q$),
    ('missing key','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],'[{"topic_id":"food"}]',ARRAY['chart'],1)$q$),
    ('invalid topic type','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],'[{"topic_id":1,"language_code":"ja"}]',ARRAY['chart'],1)$q$),
    ('incomplete payload','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',NULL,'[]',ARRAY['chart'],1)$q$),
    ('nested array','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY[['ja'],['my']],'[]',ARRAY['chart'],1)$q$),
    ('noncanonical email','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('Japanese@example.invalid',ARRAY['ja'],'[]',ARRAY['chart'],1)$q$),
    ('admin target','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('admin@example.invalid',ARRAY['ja'],'[]',ARRAY['chart'],0)$q$),
    ('reviewer target','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('reviewer@example.invalid',ARRAY['ja'],'[]',ARRAY['chart'],0)$q$),
    ('missing target','P0001',$q$SELECT public.kg_chart_u2_save_access_draft('missing@example.invalid',ARRAY['ja'],'[]',ARRAY['chart'],0)$q$)
  ) AS cases(name,code,sql) LOOP
    rejected:=false;
    BEGIN EXECUTE item.sql;
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE<>item.code THEN RAISE EXCEPTION 'Unexpected SQLSTATE for %: % %',item.name,SQLSTATE,SQLERRM; END IF;
      rejected:=true;
    END;
    IF NOT rejected THEN RAISE EXCEPTION 'Accepted invalid draft: %',item.name; END IF;
  END LOOP;
  SELECT jsonb_build_array(
    (SELECT jsonb_agg(to_jsonb(t) ORDER BY email) FROM public.kg_chart_access_profiles t),
    (SELECT jsonb_agg(to_jsonb(t) ORDER BY email,language_code) FROM public.kg_chart_access_languages t),
    (SELECT jsonb_agg(to_jsonb(t) ORDER BY email,language_code,topic_id) FROM public.kg_chart_access_topics t),
    (SELECT jsonb_agg(to_jsonb(t) ORDER BY email,feature_key) FROM public.kg_chart_access_features t),
    (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.kg_chart_access_draft_audit t)
  ) INTO after_rows;
  IF before_rows IS DISTINCT FROM after_rows THEN RAISE EXCEPTION 'Invalid draft changed rows'; END IF;

  -- Even a verified administrator has no direct table DML or truncate.
  FOR item IN SELECT * FROM (VALUES
    ('update profile',$q$UPDATE public.kg_chart_access_profiles SET mode='restricted'$q$),
    ('insert grant',$q$INSERT INTO public.kg_chart_access_languages(email,language_code) VALUES ('japanese@example.invalid','my')$q$),
    ('delete topic',$q$DELETE FROM public.kg_chart_access_topics$q$),
    ('delete feature',$q$DELETE FROM public.kg_chart_access_features$q$),
    ('update catalog',$q$UPDATE public.kg_chart_access_feature_catalog SET is_active=false$q$),
    ('rewrite audit',$q$UPDATE public.kg_chart_access_draft_audit SET snapshot='{}'$q$),
    ('truncate profile',$q$TRUNCATE public.kg_chart_access_profiles CASCADE$q$),
    ('sequence use',$q$SELECT nextval('public.kg_chart_access_draft_audit_id_seq')$q$)
  ) AS cases(name,sql) LOOP
    rejected:=false;
    BEGIN EXECUTE item.sql;
    EXCEPTION WHEN insufficient_privilege THEN rejected:=true; END;
    IF NOT rejected THEN RAISE EXCEPTION 'Direct admin mutation succeeded: %',item.name; END IF;
  END LOOP;
  s:=public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],'[]',ARRAY[]::text[],1);
  IF (s->>'revision')::bigint<>2 OR (SELECT count(*) FROM public.kg_chart_access_topics WHERE email='japanese@example.invalid')<>0
     OR (SELECT count(*) FROM public.kg_chart_access_features WHERE email='japanese@example.invalid')<>0
     OR (SELECT count(*) FROM public.kg_chart_access_draft_audit WHERE email='japanese@example.invalid')<>2 THEN
    RAISE EXCEPTION 'Complete replacement not atomic'; END IF;
END $$;

-- Actual auth.uid / production kg_chart_is_allowed, not a synthetic admin flag.
DO $$
DECLARE item record; s jsonb; rejected boolean; t text; n bigint;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('10000000-0000-0000-0000-000000000002','japanese',true,2),
    ('10000000-0000-0000-0000-000000000003','burmese',true,1),
    ('10000000-0000-0000-0000-000000000004','reviewer',true,0),
    ('10000000-0000-0000-0000-000000000005','unconfirmed',false,0),
    ('10000000-0000-0000-0000-000000000006','outsider',false,0),
    ('10000000-0000-0000-0000-000000000007','registry admin only',true,0),
    ('10000000-0000-0000-0000-000000000008','unconfirmed allowlist admin',false,0),
    ('10000000-0000-0000-0000-000000000009','operator no draft',true,0),
    ('','no auth identity',false,0)
  ) AS accounts(uid,name,allowed,revision) LOOP
    PERFORM set_config('request.jwt.claim.sub',item.uid,true);
    IF kg_chart_ol1a_private.verified_admin() THEN RAISE EXCEPTION 'False admin: %',item.name; END IF;
    rejected:=false;
    BEGIN
      PERFORM public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['my'],'[]',ARRAY['chart'],2);
    EXCEPTION WHEN insufficient_privilege THEN rejected:=true; END;
    IF NOT rejected THEN RAISE EXCEPTION 'Unauthorized draft save: %',item.name; END IF;
    FOREACH t IN ARRAY ARRAY['kg_chart_access_profiles','kg_chart_access_languages','kg_chart_access_topics','kg_chart_access_features','kg_chart_access_feature_catalog','kg_chart_access_draft_audit'] LOOP
      EXECUTE format('SELECT count(*) FROM public.%I',t) INTO n;
      IF n<>0 THEN RAISE EXCEPTION 'Permission rows exposed to %: %',item.name,t; END IF;
    END LOOP;
    rejected:=false;
    BEGIN s:=public.kg_chart_u3_my_access_snapshot();
    EXCEPTION WHEN insufficient_privilege THEN rejected:=true; END;
    IF rejected IS DISTINCT FROM (NOT item.allowed) THEN RAISE EXCEPTION 'Wrong snapshot admission: %',item.name; END IF;
    IF item.allowed AND s IS DISTINCT FROM jsonb_build_object('contract',1,'mode','legacy','revision',item.revision,
      'languages',NULL,'topics',NULL,'features',NULL,'server_enforced',false) THEN
      RAISE EXCEPTION 'Draft became enforced or cross-account snapshot: % %',item.name,s; END IF;
  END LOOP;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
  IF public.kg_chart_my_private_lesson_visibility('my') IS DISTINCT FROM '{"contract":1,"topics":["friends"],"groups":["friends-group"]}'::jsonb
     OR public.kg_chart_my_private_lesson_visibility('ja') IS DISTINCT FROM '{"contract":1,"topics":[],"groups":[]}'::jsonb THEN
    RAISE EXCEPTION 'Private lesson hotfix changed for Japanese learner'; END IF;
  IF (SELECT count(*) FROM public.kg_chart_languages)<>3 THEN
    RAISE EXCEPTION 'Legacy source read changed before activation'; END IF;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
  IF public.kg_chart_my_private_lesson_visibility('my') IS DISTINCT FROM '{"contract":1,"topics":[],"groups":[]}'::jsonb THEN
    RAISE EXCEPTION 'Private lesson hotfix changed for allowed Burmese learner'; END IF;
END $$;
RESET ROLE;

-- Test explicit ACL revocation even for BYPASSRLS service_role and even if
-- an invented auth.uid is present. These roles cannot execute the RPCs.
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000001';
SET LOCAL ROLE anon;
DO $$
BEGIN
  BEGIN PERFORM public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],'[]',ARRAY['chart'],2);
    RAISE EXCEPTION 'Anonymous execute succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.kg_chart_u3_my_access_snapshot();
    RAISE EXCEPTION 'Anonymous snapshot succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM 1 FROM public.kg_chart_access_profiles;
    RAISE EXCEPTION 'Anonymous read succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$
BEGIN
  BEGIN PERFORM public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],'[]',ARRAY['chart'],2);
    RAISE EXCEPTION 'Service role execute succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.kg_chart_u3_my_access_snapshot();
    RAISE EXCEPTION 'Service role snapshot succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN DELETE FROM public.kg_chart_access_profiles;
    RAISE EXCEPTION 'Service role direct write succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- Failure injected AFTER replacement, during the audit insert: the existing
-- revision, grants and immutable history must all survive the failed call.
CREATE FUNCTION public.ol1a_reject_audit_test() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Invented audit failure' USING ERRCODE='23514'; END $$;
CREATE TRIGGER ol1a_reject_audit BEFORE INSERT ON public.kg_chart_access_draft_audit
  FOR EACH ROW EXECUTE FUNCTION public.ol1a_reject_audit_test();
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['my'],
      '[{"topic_id":"food","language_code":"my"}]',ARRAY['chart'],2);
    RAISE EXCEPTION 'Injected audit failure did not roll back';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF (SELECT revision FROM public.kg_chart_access_profiles WHERE email='japanese@example.invalid')<>2
     OR (SELECT array_agg(language_code::text) FROM public.kg_chart_access_languages WHERE email='japanese@example.invalid') IS DISTINCT FROM ARRAY['ja']
     OR EXISTS(SELECT 1 FROM public.kg_chart_access_topics WHERE email='japanese@example.invalid')
     OR EXISTS(SELECT 1 FROM public.kg_chart_access_features WHERE email='japanese@example.invalid')
     OR (SELECT count(*) FROM public.kg_chart_access_draft_audit WHERE email='japanese@example.invalid')<>2 THEN
    RAISE EXCEPTION 'Failed audit changed draft'; END IF;
END $$;
RESET ROLE;
DROP TRIGGER ol1a_reject_audit ON public.kg_chart_access_draft_audit;
DROP FUNCTION public.ol1a_reject_audit_test();

-- Even a trusted SQL owner cannot accidentally activate a profile or store
-- an unsafe/terminal revision in this draft-only schema.
DO $$
BEGIN
  BEGIN UPDATE public.kg_chart_access_profiles SET mode='restricted' WHERE email='japanese@example.invalid';
    RAISE EXCEPTION 'Owner activated restricted mode'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.kg_chart_access_profiles SET revision=9007199254740991 WHERE email='japanese@example.invalid';
    RAISE EXCEPTION 'Owner used terminal revision'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.kg_chart_access_profiles SET revision=9007199254740992 WHERE email='japanese@example.invalid';
    RAISE EXCEPTION 'Owner used unsafe revision'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
UPDATE public.kg_chart_access_profiles SET revision=9007199254740989 WHERE email='japanese@example.invalid';
SET LOCAL ROLE authenticated;
DO $$
DECLARE s jsonb;
BEGIN
  s:=public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],'[]',ARRAY['chart'],9007199254740989);
  IF (s->>'revision')::bigint<>9007199254740990 THEN RAISE EXCEPTION 'Highest ordinary revision not exact'; END IF;
  BEGIN PERFORM public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['my'],'[]',ARRAY['chart'],9007199254740990);
    RAISE EXCEPTION 'Draft consumed terminal revision'; EXCEPTION WHEN numeric_value_out_of_range THEN NULL; END;
  IF (SELECT revision FROM public.kg_chart_access_profiles WHERE email='japanese@example.invalid')<>9007199254740990
     OR (SELECT array_agg(language_code::text) FROM public.kg_chart_access_languages WHERE email='japanese@example.invalid') IS DISTINCT FROM ARRAY['ja']
     OR NOT EXISTS(SELECT 1 FROM public.kg_chart_access_draft_audit WHERE email='japanese@example.invalid' AND revision=9007199254740990) THEN
    RAISE EXCEPTION 'Exhaustion changed rows or audit'; END IF;
END $$;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000002';
DO $$
BEGIN
  IF public.kg_chart_u3_my_access_snapshot() IS DISTINCT FROM '{"contract":1,"mode":"legacy","revision":9007199254740990,"languages":null,"topics":null,"features":null,"server_enforced":false}'::jsonb THEN
    RAISE EXCEPTION 'Snapshot revision domain mismatch'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'OL1A_ASSERTIONS_PASS';
