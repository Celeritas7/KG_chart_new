-- F3A: atomic first-time restricted enrollment; DISPOSABLE FIXTURE ONLY.
-- Apply last in isolated PostgreSQL CI, never to hosted Supabase.
BEGIN;
DO $$ BEGIN
  IF current_database()<>'kg_u4b2_fixture' THEN
    RAISE EXCEPTION 'Disposable KG fixture required';
  END IF;
END $$;

-- A private, permanent identity binding for new enrollments. No FK cascade
-- can remove the evidence and turn a managed account into a legacy account.
-- F3B/C own lifecycle transitions and historical identity reconciliation.
CREATE TABLE kg_u4b2b_test_private.f3a_enrollment (
  owner_id uuid PRIMARY KEY,
  email text UNIQUE NOT NULL CHECK(email=lower(btrim(email))),
  enrolled_by uuid NOT NULL,
  enrolled_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ready boolean NOT NULL DEFAULT false
);
ALTER TABLE kg_u4b2b_test_private.f3a_enrollment ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON kg_u4b2b_test_private.f3a_enrollment FROM PUBLIC,anon,authenticated,service_role;

-- The historical admin flag is a fictional testing shim, not a real JWT.
-- From this fixture onward require a confirmed database identity and admin
-- allowlist role as well, so a learner cannot select admin by a test flag.
CREATE OR REPLACE FUNCTION public.kg_chart_is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
  SELECT coalesce(current_setting('kg_u1_test.admin',true)='yes',false)
    AND EXISTS (SELECT 1 FROM auth.users u JOIN public.kg_chart_users k
      ON k.email=lower(u.email) WHERE u.id=auth.uid()
      AND u.email_confirmed_at IS NOT NULL AND k.role='admin')
$$;

-- Central admission check used by existing snapshots and content/write
-- predicates. Match BOTH identifier and email; even a missing profile or
-- staged binding is never treated as a legacy learner.
CREATE OR REPLACE FUNCTION public.kg_chart_is_allowed()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=auth.uid() AND u.email_confirmed_at IS NOT NULL
    AND (
      NOT EXISTS (SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
        WHERE e.owner_id=u.id OR e.email=lower(u.email))
      OR (k.role='operator' AND EXISTS (
        SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
        JOIN public.kg_chart_access_profiles p ON p.email=e.email
        WHERE e.owner_id=u.id AND e.email=lower(u.email) AND e.ready
          AND p.mode='restricted' AND p.revision>=1
          AND (SELECT count(*) FROM auth.users same_email
            WHERE lower(same_email.email)=e.email)=1
      ))
    )
  )
$$;

-- Serialize identity-source DML with the existing global authorization
-- lock before row locks. A physical row update (same epoch) also fences
-- pre-existing REPEATABLE READ identity statements: no stale phantom
-- admission can follow an enrollment. No logical epoch or other learner
-- revision is advanced by the first-time enrollment.
CREATE FUNCTION kg_u4b2b_test_private.f3a_identity_gate()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $$
BEGIN
  UPDATE kg_u4b2b_test_private.f2d_authorization_gate SET epoch=epoch WHERE singleton;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'F3A authorization gate unavailable' USING ERRCODE='42501';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER f3a_identity_gate BEFORE INSERT OR UPDATE OR DELETE ON auth.users
  FOR EACH STATEMENT EXECUTE FUNCTION kg_u4b2b_test_private.f3a_identity_gate();
CREATE TRIGGER f3a_allowlist_gate BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_users
  FOR EACH STATEMENT EXECUTE FUNCTION kg_u4b2b_test_private.f3a_identity_gate();

-- New allowlist rows cannot be created by legacy direct writes. Only the
-- staged private binding, inserted by the enrollment endpoint, permits a
-- single new operator. Existing identities/legacy reads are not converted.
-- Explicit legacy/admin/reviewer admission and lifecycle edits are deferred.
CREATE FUNCTION kg_u4b2b_test_private.f3a_allowlist_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.role IS DISTINCT FROM 'operator' OR NOT EXISTS (
      SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
      JOIN auth.users u ON u.id=e.owner_id AND lower(u.email)=e.email
      WHERE e.email=NEW.email AND NOT e.ready AND u.email_confirmed_at IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'F3A atomic enrollment required' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP='UPDATE' AND NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'F3B email transition requires lifecycle protocol' USING ERRCODE='42501';
  END IF;
  IF EXISTS (SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment WHERE email=OLD.email) THEN
    IF TG_OP='DELETE' THEN
      RAISE EXCEPTION 'F3B managed allowlist deletion requires lifecycle protocol' USING ERRCODE='42501';
    ELSIF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'F3B managed role transition requires lifecycle protocol' USING ERRCODE='42501';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER f3a_allowlist_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_users
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3a_allowlist_guard();

-- For the new managed identities, freeze destructive lifecycle changes
-- until F3B. Do not implement disabling, transfer, regrant or conversion here.
CREATE FUNCTION kg_u4b2b_test_private.f3a_auth_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $$
BEGIN
  IF TG_OP<>'INSERT' AND EXISTS (
    SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
    WHERE e.owner_id=OLD.id OR e.email=lower(OLD.email)
  ) THEN
    IF TG_OP='DELETE' THEN
      RAISE EXCEPTION 'F3B managed Auth deletion requires lifecycle protocol' USING ERRCODE='42501';
    END IF;
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.email IS DISTINCT FROM OLD.email
      OR NEW.email_confirmed_at IS DISTINCT FROM OLD.email_confirmed_at THEN
      RAISE EXCEPTION 'F3B managed Auth transition requires lifecycle protocol' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP<>'DELETE' AND EXISTS (
    SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
    WHERE e.owner_id=NEW.id OR e.email=lower(NEW.email)
  ) THEN
    RAISE EXCEPTION 'F3A managed identity already bound' USING ERRCODE='42501';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER f3a_auth_guard BEFORE INSERT OR UPDATE OR DELETE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3a_auth_guard();

CREATE FUNCTION kg_u4b2b_test_private.f3a_profile_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment WHERE email=OLD.email) THEN
    IF TG_OP='DELETE' THEN
      RAISE EXCEPTION 'F3B managed profile deletion requires lifecycle protocol' USING ERRCODE='42501';
    END IF;
    IF NEW.email IS DISTINCT FROM OLD.email OR NEW.mode IS DISTINCT FROM 'restricted'
       OR NEW.revision<OLD.revision THEN
      RAISE EXCEPTION 'F3B managed profile transition requires lifecycle protocol' USING ERRCODE='42501';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER f3a_profile_guard BEFORE UPDATE OR DELETE ON public.kg_chart_access_profiles
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3a_profile_guard();

CREATE FUNCTION kg_u4b2b_test_private.f3a_binding_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'F3A identity binding must be retained' USING ERRCODE='42501';
  END IF;
  IF OLD.ready OR NOT NEW.ready
    OR (NEW.owner_id,NEW.email,NEW.enrolled_by,NEW.enrolled_at)
       IS DISTINCT FROM (OLD.owner_id,OLD.email,OLD.enrolled_by,OLD.enrolled_at) THEN
    RAISE EXCEPTION 'F3A identity binding is immutable' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER f3a_binding_guard BEFORE UPDATE OR DELETE ON kg_u4b2b_test_private.f3a_enrollment
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3a_binding_guard();

-- Even privileged staging cannot commit an incomplete binding.
CREATE FUNCTION kg_u4b2b_test_private.f3a_require_complete()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
    JOIN auth.users u ON u.id=e.owner_id AND lower(u.email)=e.email
    JOIN public.kg_chart_users k ON k.email=e.email AND k.role='operator'
    JOIN public.kg_chart_access_profiles p ON p.email=e.email AND p.mode='restricted'
    WHERE e.owner_id=NEW.owner_id AND e.ready AND u.email_confirmed_at IS NOT NULL
      AND (SELECT count(*) FROM auth.users other WHERE lower(other.email)=e.email)=1
  ) THEN
    RAISE EXCEPTION 'F3A incomplete enrollment cannot commit' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER f3a_require_complete AFTER INSERT OR UPDATE
  ON kg_u4b2b_test_private.f3a_enrollment DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3a_require_complete();

CREATE TRIGGER f3a_no_truncate BEFORE TRUNCATE ON auth.users
  FOR EACH STATEMENT EXECUTE FUNCTION kg_u4b2b_test_private.f2d_no_truncate();
CREATE TRIGGER f3a_no_truncate BEFORE TRUNCATE ON public.kg_chart_users
  FOR EACH STATEMENT EXECUTE FUNCTION kg_u4b2b_test_private.f2d_no_truncate();
CREATE TRIGGER f3a_no_truncate BEFORE TRUNCATE ON public.kg_chart_access_profiles
  FOR EACH STATEMENT EXECUTE FUNCTION kg_u4b2b_test_private.f2d_no_truncate();
CREATE TRIGGER f3a_no_truncate BEFORE TRUNCATE ON kg_u4b2b_test_private.f3a_enrollment
  FOR EACH STATEMENT EXECUTE FUNCTION kg_u4b2b_test_private.f2d_no_truncate();

REVOKE ALL ON FUNCTION kg_u4b2b_test_private.f3a_identity_gate(),
  kg_u4b2b_test_private.f3a_allowlist_guard(),kg_u4b2b_test_private.f3a_auth_guard(),
  kg_u4b2b_test_private.f3a_profile_guard(),kg_u4b2b_test_private.f3a_binding_guard(),
  kg_u4b2b_test_private.f3a_require_complete() FROM PUBLIC,anon,authenticated,service_role;

-- Only first-time confirmed and unambiguous Auth accounts. Deliberately do
-- not invite/create Auth users, convert a legacy account or restore a prior
-- learner. Reject existing history rather than trying to adopt it.
CREATE FUNCTION public.kg_chart_f3a_enroll_restricted(
  p_owner_id uuid,p_email text,p_languages text[],p_topics jsonb,p_features text[]
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $$
DECLARE actor uuid:=auth.uid(); result jsonb;
BEGIN
  IF public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F3A verified administrator required' USING ERRCODE='42501';
  END IF;
  IF p_owner_id IS NULL OR p_email IS NULL OR length(p_email)>254
     OR p_email<>lower(btrim(p_email)) OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+$'
     OR p_languages IS NULL OR p_features IS NULL
     OR coalesce(array_ndims(p_languages),1)<>1 OR coalesce(array_ndims(p_features),1)<>1
     OR jsonb_typeof(p_topics) IS DISTINCT FROM 'array'
     OR cardinality(p_languages)>100 OR cardinality(p_features)>100 THEN
    RAISE EXCEPTION 'F3A invalid explicit enrollment selection' USING ERRCODE='22023';
  END IF;
  IF jsonb_array_length(p_topics)>2000 OR
     octet_length(jsonb_build_array(p_languages,p_topics,p_features)::text)>262144 THEN
    RAISE EXCEPTION 'F3A selection exceeds bounds' USING ERRCODE='22023';
  END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_topics) item WHERE
      jsonb_typeof(item) IS DISTINCT FROM 'object') THEN
    RAISE EXCEPTION 'F3A invalid topic object' USING ERRCODE='22023';
  END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_topics) item
      WHERE item-ARRAY['language_code','topic_id']::text[]<>'{}'::jsonb) THEN
    RAISE EXCEPTION 'F3A unknown topic fields' USING ERRCODE='22023';
  END IF;
  -- All mutating admission attempts share this gate; update before reading
  -- identity so a pre-gate snapshot cannot admit an old mapping.
  UPDATE kg_u4b2b_test_private.f2d_authorization_gate SET epoch=epoch WHERE singleton;
  IF NOT FOUND OR public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F3A administrator authorization unavailable' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=actor AND u.email_confirmed_at IS NOT NULL AND k.role='admin' FOR SHARE OF u,k;
  IF NOT FOUND THEN RAISE EXCEPTION 'F3A administrator changed' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM auth.users u WHERE u.id=p_owner_id AND lower(u.email)=p_email
    AND u.email_confirmed_at IS NOT NULL FOR SHARE;
  IF NOT FOUND OR (SELECT count(*) FROM auth.users u WHERE lower(u.email)=p_email)<>1 THEN
    RAISE EXCEPTION 'F3A unique confirmed target required' USING ERRCODE='42501';
  END IF;
  IF EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email=p_email)
     OR EXISTS(SELECT 1 FROM public.kg_chart_access_profiles WHERE email=p_email)
     OR EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment
                 WHERE owner_id=p_owner_id OR email=p_email) THEN
    RAISE EXCEPTION 'F3A target already has account state; review lifecycle instead' USING ERRCODE='23505';
  END IF;
  IF EXISTS(SELECT 1 FROM public.kg_chart_quiz_sessions WHERE user_id=p_owner_id)
     OR EXISTS(SELECT 1 FROM public.kg_chart_user_ratings WHERE user_id=p_owner_id)
     OR EXISTS(SELECT 1 FROM public.kg_chart_topic_completions WHERE user_id=p_owner_id)
     OR EXISTS(SELECT 1 FROM public.kg_chart_user_levels WHERE email=p_email)
     OR EXISTS(SELECT 1 FROM public.kg_chart_topic_unlocks WHERE email=p_email)
     OR EXISTS(SELECT 1 FROM public.kg_chart_progress_resets WHERE email=p_email)
     OR EXISTS(SELECT 1 FROM public.kg_chart_flags WHERE reporter_id=p_owner_id)
     OR EXISTS(SELECT 1 FROM public.kg_chart_pronunciation_attempts WHERE user_id=p_owner_id)
     OR EXISTS(SELECT 1 FROM public.kg_chart_user_prefs WHERE user_id=p_owner_id)
     OR EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2c_versions WHERE owner_id=p_owner_id)
     OR EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2c_receipts WHERE owner_id=p_owner_id)
     OR EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2d3d1_flag_receipts WHERE reporter_id=p_owner_id)
     OR EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2d3d2_pronunciation_tickets
                 WHERE owner_id=p_owner_id OR owner_email=p_email)
     OR EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2d3d3_pref_versions WHERE owner_id=p_owner_id)
     OR EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2d3d3_pref_receipts WHERE owner_id=p_owner_id)
     OR EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2e2b_completion_events WHERE owner_id=p_owner_id) THEN
    RAISE EXCEPTION 'F3C historical target requires reconciliation' USING ERRCODE='42501';
  END IF;
  INSERT INTO kg_u4b2b_test_private.f3a_enrollment(owner_id,email,enrolled_by)
    VALUES(p_owner_id,p_email,actor);
  INSERT INTO public.kg_chart_users(email,role) VALUES(p_email,'operator');
  INSERT INTO public.kg_chart_access_profiles(email,mode,revision)
    VALUES(p_email,'restricted',1);
  -- Reuse F2's full grant validation, audit and revision increment. Revision
  -- 1 is transaction-internal only; the first observable revision is 2.
  result:=kg_u4b2b_test_private.f2_replace_grants(p_email,p_languages,p_topics,p_features,1,'restricted');
  UPDATE kg_u4b2b_test_private.f3a_enrollment SET ready=true WHERE owner_id=p_owner_id;
  RETURN result||jsonb_build_object('owner_id',p_owner_id,'actor_id',actor);
END $$;
REVOKE ALL ON FUNCTION public.kg_chart_f3a_enroll_restricted(uuid,text,text[],jsonb,text[])
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_f3a_enroll_restricted(uuid,text,text[],jsonb,text[])
  TO authenticated;
COMMIT;
