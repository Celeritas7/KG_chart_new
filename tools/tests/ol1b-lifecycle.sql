-- Invented identities only. Exact OL1B modules must already be installed.
-- Every mutation, including the fixture-only activation, rolls back.
DO $$ BEGIN
  IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF;
END $$;
BEGIN;
-- An unconfirmed duplicate still makes an allowlist identity ambiguous.
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('20000000-0000-0000-0000-000000000001','ADMIN@example.invalid',NULL);
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF kg_chart_ol1b_private.caller() IS NOT NULL OR kg_chart_ol1b_private.verified_admin() THEN
    RAISE EXCEPTION 'Ambiguous administrator inherited authority'; END IF;
END $$;
RESET ROLE;
DELETE FROM auth.users WHERE id='20000000-0000-0000-0000-000000000001';
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('20000000-0000-0000-0000-000000000011','ol1b-life@example.invalid',now()),
 ('20000000-0000-0000-0000-000000000012','ol1b-other@example.invalid',now());
INSERT INTO public.kg_chart_users(email,role,name,review_languages) VALUES
 ('ol1b-life@example.invalid','operator','Retained name','{ja,my}'),
 ('ol1b-other@example.invalid','operator','Other owner','{}');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
  r:=public.kg_chart_ol1b_review_learner('20000000-0000-0000-0000-000000000011','ol1b-life@example.invalid');
  BEGIN
    PERFORM public.kg_chart_ol1b_publish_learner('20000000-0000-0000-0000-000000000011',
      'ol1b-life@example.invalid',r->>'digest','fixture reviewed ownership',0,
      ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart','quiz.words','progress']);
    RAISE EXCEPTION 'Publication unexpectedly bypassed no-activation CHECK';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners WHERE email='ol1b-life@example.invalid')
    OR EXISTS(SELECT 1 FROM public.kg_chart_access_profiles WHERE email='ol1b-life@example.invalid')
    OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.operation_context) THEN
    RAISE EXCEPTION 'Blocked activation left partial identity'; END IF;
END $$;
-- The candidate NEVER contains this DDL. Only this guarded rollback fixture
-- removes the no-activation check to exercise its latent restricted branch.
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; result jsonb; BEGIN
  r:=public.kg_chart_ol1b_review_learner('20000000-0000-0000-0000-000000000011','ol1b-life@example.invalid');
  BEGIN
    PERFORM public.kg_chart_ol1b_publish_learner('20000000-0000-0000-0000-000000000011',
      'ol1b-life@example.invalid',r->>'digest','',0,ARRAY['ja'],'[]',ARRAY['chart']);
    RAISE EXCEPTION 'Blank ownership attestation accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- A different reviewed draft changes the full history manifest. It cannot
  -- be accepted against the previous ownership review even at target rev 0.
  PERFORM public.kg_chart_u2_save_access_draft('ol1b-other@example.invalid',ARRAY['my'],'[]',ARRAY['chart'],0);
  BEGIN
    PERFORM public.kg_chart_ol1b_publish_learner('20000000-0000-0000-0000-000000000011',
      'ol1b-life@example.invalid',r->>'digest','fixture reviewed ownership',0,
      ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart','quiz.words','progress']);
    RAISE EXCEPTION 'Stale history review was accepted';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  r:=public.kg_chart_ol1b_review_learner('20000000-0000-0000-0000-000000000011','ol1b-life@example.invalid');
  result:=public.kg_chart_ol1b_publish_learner('20000000-0000-0000-0000-000000000011',
    'ol1b-life@example.invalid',r->>'digest','fixture reviewed ownership',0,
    ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart','quiz.words','progress']);
  IF result->>'revision'<>'1' OR result->>'state'<>'active' THEN RAISE EXCEPTION 'Wrong first publication'; END IF;
  BEGIN
    PERFORM public.kg_chart_u2_save_access_draft('ol1b-life@example.invalid',ARRAY['my'],'[]',ARRAY['chart'],1);
    RAISE EXCEPTION 'Managed target accepted as unenforced draft';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000011',true);
  IF kg_chart_ol1b_private.caller()->>'mode'<>'restricted' THEN RAISE EXCEPTION 'Published caller not bound'; END IF;
  BEGIN
    PERFORM public.kg_chart_ol1b_learner_lifecycle('20000000-0000-0000-0000-000000000011','ol1b-life@example.invalid',1,'disabled');
    RAISE EXCEPTION 'Learner became lifecycle administrator';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
  result:=public.kg_chart_ol1b_learner_lifecycle('20000000-0000-0000-0000-000000000011','ol1b-life@example.invalid',1,'disabled');
  IF result->>'revision'<>'2' THEN RAISE EXCEPTION 'Disable did not advance once'; END IF;
  PERFORM set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000011',true);
  IF kg_chart_ol1b_private.caller() IS NOT NULL THEN RAISE EXCEPTION 'Disabled old session remains admitted'; END IF;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
  BEGIN
    PERFORM public.kg_chart_ol1b_replace_grants('20000000-0000-0000-0000-000000000011','ol1b-life@example.invalid',2,ARRAY['my'],'[]',ARRAY['chart']);
    RAISE EXCEPTION 'Grant replacement reactivated suspended target';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  result:=public.kg_chart_ol1b_learner_lifecycle('20000000-0000-0000-0000-000000000011','ol1b-life@example.invalid',2,'revoked');
  IF result->>'revision'<>'3' THEN RAISE EXCEPTION 'Revoke advanced more than once'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email='ol1b-life@example.invalid')
    OR (SELECT count(*) FROM public.kg_chart_access_draft_audit WHERE email='ol1b-life@example.invalid')<>3
    OR (SELECT count(*) FROM public.kg_chart_access_languages WHERE email='ol1b-life@example.invalid')<>1
    OR (SELECT revision FROM public.kg_chart_access_profiles WHERE email='ol1b-life@example.invalid')<>3 THEN
    RAISE EXCEPTION 'Revocation did not retain exact grant/audit history'; END IF;
  BEGIN
    DELETE FROM auth.users WHERE id='20000000-0000-0000-0000-000000000011';
    RAISE EXCEPTION 'Managed Auth deletion accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE auth.users SET email='changed@example.invalid' WHERE id='20000000-0000-0000-0000-000000000011';
    RAISE EXCEPTION 'Managed identity transfer accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.kg_chart_admins(user_id) VALUES('20000000-0000-0000-0000-000000000011');
    RAISE EXCEPTION 'Managed admin escalation accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.kg_chart_users(email,role) VALUES('ol1b-life@example.invalid','operator');
    RAISE EXCEPTION 'Revoked allowlist shortcut accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL timezone='Asia/Tokyo';
SET LOCAL ROLE authenticated;
DO $$ DECLARE result jsonb; BEGIN
  result:=public.kg_chart_ol1b_learner_lifecycle('20000000-0000-0000-0000-000000000011','ol1b-life@example.invalid',3,
    'active',ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['chart','progress']);
  IF result->>'revision'<>'4' THEN RAISE EXCEPTION 'Regrant advanced more than once'; END IF;
  BEGIN
    PERFORM public.kg_chart_ol1b_learner_lifecycle('20000000-0000-0000-0000-000000000011','ol1b-life@example.invalid',3,'disabled');
    RAISE EXCEPTION 'Stale transition accepted';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000011',true);
  IF kg_chart_ol1b_private.caller()->>'revision'<>'4' THEN RAISE EXCEPTION 'Explicit regrant not admitted'; END IF;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000007',true);
  IF kg_chart_ol1b_private.caller()->>'role'<>'admin' OR kg_chart_ol1b_private.verified_admin() THEN
    RAISE EXCEPTION 'Registry-only legacy admin boundary changed'; END IF;
END $$;
RESET ROLE;
SET LOCAL timezone='UTC';
DO $$ DECLARE r jsonb; BEGIN
  SELECT allowlist_row INTO r FROM kg_chart_ol1b_private.learners WHERE email='ol1b-life@example.invalid';
  IF r IS DISTINCT FROM (SELECT to_jsonb(k) FROM public.kg_chart_users k WHERE email='ol1b-life@example.invalid')
    OR r->'review_languages'<>'["ja","my"]'::jsonb THEN
    RAISE EXCEPTION 'Regrant lost original allowlist fields'; END IF;
  IF EXISTS(SELECT 1 FROM kg_chart_ol1b_private.operation_context) THEN RAISE EXCEPTION 'Operation context leaked'; END IF;
  -- Exhaustion preserves a final closing operation, but no further regrant.
  UPDATE public.kg_chart_access_profiles SET revision=9007199254740990 WHERE email='ol1b-life@example.invalid';
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE result jsonb; BEGIN
  BEGIN
    PERFORM public.kg_chart_ol1b_replace_grants('20000000-0000-0000-0000-000000000011','ol1b-life@example.invalid',9007199254740990,ARRAY['my'],'[]',ARRAY['chart']);
    RAISE EXCEPTION 'Ordinary publication consumed final safe revision';
  EXCEPTION WHEN numeric_value_out_of_range THEN NULL; END;
  result:=public.kg_chart_ol1b_learner_lifecycle('20000000-0000-0000-0000-000000000011','ol1b-life@example.invalid',9007199254740990,'disabled');
  IF result->>'revision'<>'9007199254740991' THEN RAISE EXCEPTION 'Terminal disable not exact'; END IF;
  BEGIN
    PERFORM public.kg_chart_ol1b_learner_lifecycle('20000000-0000-0000-0000-000000000011','ol1b-life@example.invalid',9007199254740991,'active',ARRAY['my'],'[]',ARRAY['chart']);
    RAISE EXCEPTION 'Terminal profile reactivated';
  EXCEPTION WHEN numeric_value_out_of_range THEN NULL; END;
END $$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
    RAISE EXCEPTION 'Stale-snapshot isolation accepted for ownership review';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;
ROLLBACK;
SELECT 'OL1B_LIFECYCLE_PASS: no activation, reviewed identity, suspension, retained revoke, exact regrant, revision closure';
