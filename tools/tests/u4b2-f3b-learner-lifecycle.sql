-- F3B disposable PostgreSQL candidate. NEVER apply to hosted Supabase.
BEGIN;
DO $$ BEGIN
  IF current_database()<>'kg_u4b2_fixture' THEN
    RAISE EXCEPTION 'Disposable KG fixture required';
  END IF;
END $$;

-- Retention is distinct from admission. Preserve BOTH existing cascade
-- children when an operator is removed from the allowlist. The anchors
-- are not evidence of identity or authority for historical accounts.
CREATE TABLE kg_u4b2b_test_private.f3b_profile_anchor (
  email text PRIMARY KEY CHECK(email=lower(email))
);
INSERT INTO kg_u4b2b_test_private.f3b_profile_anchor
  SELECT email FROM public.kg_chart_users;
ALTER TABLE public.kg_chart_access_profiles
  DROP CONSTRAINT kg_chart_access_profiles_email_fkey,
  ADD CONSTRAINT f3b_profile_anchor_fk FOREIGN KEY(email)
    REFERENCES kg_u4b2b_test_private.f3b_profile_anchor(email)
    ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.kg_chart_access_draft_audit
  DROP CONSTRAINT kg_chart_access_draft_audit_email_fkey,
  ADD CONSTRAINT f3b_audit_anchor_fk FOREIGN KEY(email)
    REFERENCES kg_u4b2b_test_private.f3b_profile_anchor(email)
    ON UPDATE RESTRICT ON DELETE RESTRICT;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE contype='f'
    AND confrelid='public.kg_chart_users'::regclass) THEN
    RAISE EXCEPTION 'F3B unreviewed allowlist foreign key';
  END IF;
END $$;

CREATE TABLE kg_u4b2b_test_private.f3b_lifecycle (
  owner_id uuid PRIMARY KEY REFERENCES kg_u4b2b_test_private.f3a_enrollment(owner_id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  state text NOT NULL CHECK(state IN ('active','disabled','revoked')),
  changed_by uuid NOT NULL,
  changed_at timestamptz NOT NULL
);
-- Install only for known, completed F3A identities. F3C owns historical
-- profile/receipt reconciliation; no UID is inferred from an old email.
INSERT INTO kg_u4b2b_test_private.f3b_lifecycle
  SELECT owner_id,'active',enrolled_by,enrolled_at
  FROM kg_u4b2b_test_private.f3a_enrollment WHERE ready;

CREATE TABLE kg_u4b2b_test_private.f3b_lifecycle_audit (
  owner_id uuid NOT NULL REFERENCES kg_u4b2b_test_private.f3b_lifecycle(owner_id),
  email text NOT NULL,
  actor_id uuid NOT NULL,
  from_state text NOT NULL,
  to_state text NOT NULL,
  previous_revision bigint NOT NULL CHECK(previous_revision>=1),
  revision bigint NOT NULL CHECK(revision=previous_revision+1),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  transaction_id bigint NOT NULL DEFAULT txid_current(),
  allowlist_row jsonb NOT NULL CHECK(jsonb_typeof(allowlist_row)='object'),
  PRIMARY KEY(owner_id,revision),
  UNIQUE(owner_id,transaction_id),
  CHECK ((from_state='active' AND to_state IN ('disabled','revoked'))
      OR (from_state='disabled' AND to_state IN ('active','revoked'))
      OR (from_state='revoked' AND to_state='active'))
);
ALTER TABLE kg_u4b2b_test_private.f3b_profile_anchor ENABLE ROW LEVEL SECURITY;
ALTER TABLE kg_u4b2b_test_private.f3b_lifecycle ENABLE ROW LEVEL SECURITY;
ALTER TABLE kg_u4b2b_test_private.f3b_lifecycle_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON kg_u4b2b_test_private.f3b_profile_anchor,
  kg_u4b2b_test_private.f3b_lifecycle,kg_u4b2b_test_private.f3b_lifecycle_audit
  FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION kg_u4b2b_test_private.f3b_retain_anchor()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  INSERT INTO kg_u4b2b_test_private.f3b_profile_anchor(email) VALUES(NEW.email)
    ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER f3b_retain_anchor AFTER INSERT ON public.kg_chart_users
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3b_retain_anchor();

CREATE FUNCTION kg_u4b2b_test_private.f3b_init_state()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  INSERT INTO kg_u4b2b_test_private.f3b_lifecycle(owner_id,state,changed_by,changed_at)
    VALUES(NEW.owner_id,'active',NEW.enrolled_by,NEW.enrolled_at);
  RETURN NEW;
END $$;
CREATE TRIGGER f3b_init_state AFTER INSERT ON kg_u4b2b_test_private.f3a_enrollment
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3b_init_state();

CREATE FUNCTION kg_u4b2b_test_private.f3b_immutable()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'F3B retained identity or audit cannot be removed or rewritten' USING ERRCODE='42501';
END $$;
CREATE TRIGGER f3b_anchor_immutable BEFORE UPDATE OR DELETE ON kg_u4b2b_test_private.f3b_profile_anchor
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3b_immutable();
CREATE TRIGGER f3b_lifecycle_audit_immutable BEFORE UPDATE OR DELETE ON kg_u4b2b_test_private.f3b_lifecycle_audit
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3b_immutable();
CREATE TRIGGER f3b_access_audit_immutable BEFORE UPDATE OR DELETE ON public.kg_chart_access_draft_audit
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3b_immutable();
DO $$
DECLARE t regclass;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'kg_u4b2b_test_private.f3b_profile_anchor'::regclass,
    'kg_u4b2b_test_private.f3b_lifecycle'::regclass,
    'kg_u4b2b_test_private.f3b_lifecycle_audit'::regclass,
    'public.kg_chart_access_draft_audit'::regclass
  ] LOOP
    EXECUTE format('CREATE TRIGGER f3b_no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION kg_u4b2b_test_private.f2d_no_truncate()',t);
  END LOOP;
END $$;

-- A managed binding can never acquire administrator authority through a
-- malformed allowlist row. Existing unbound administrator behavior stays.
CREATE OR REPLACE FUNCTION public.kg_chart_is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT coalesce(current_setting('kg_u1_test.admin',true)='yes',false)
    AND EXISTS (SELECT 1 FROM auth.users u JOIN public.kg_chart_users k
      ON k.email=lower(u.email) WHERE u.id=auth.uid()
      AND u.email_confirmed_at IS NOT NULL AND k.role='admin'
      AND NOT EXISTS (SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
        WHERE e.owner_id=u.id OR e.email=lower(u.email)))
$$;

CREATE OR REPLACE FUNCTION public.kg_chart_is_allowed()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=auth.uid() AND u.email_confirmed_at IS NOT NULL
    AND (
      NOT EXISTS (SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
        WHERE e.owner_id=u.id OR e.email=lower(u.email))
      OR (k.role='operator' AND EXISTS (
        SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
        JOIN kg_u4b2b_test_private.f3b_lifecycle l ON l.owner_id=e.owner_id AND l.state='active'
        JOIN public.kg_chart_access_profiles p ON p.email=e.email
        WHERE e.owner_id=u.id AND e.email=lower(u.email) AND e.ready
          AND p.mode='restricted' AND p.revision>=1
          AND (SELECT count(*) FROM auth.users same_email
            WHERE lower(same_email.email)=e.email)=1
      ))
    )
  )
$$;

-- A private transaction-bound audit intent is also the exact authorization
-- for physical removal/restoration. No caller-supplied GUC or session flag.
CREATE FUNCTION kg_u4b2b_test_private.f3b_audit_intent_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true
    OR NEW.actor_id IS DISTINCT FROM auth.uid()
    OR NEW.transaction_id IS DISTINCT FROM txid_current()
    OR NOT EXISTS (
      SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
      JOIN kg_u4b2b_test_private.f3b_lifecycle l ON l.owner_id=e.owner_id
      JOIN public.kg_chart_access_profiles p ON p.email=e.email
      WHERE e.owner_id=NEW.owner_id AND e.email=NEW.email AND e.ready
        AND p.mode='restricted' AND p.revision=NEW.previous_revision
        AND l.state=NEW.from_state)
    OR NEW.allowlist_row->>'email' IS DISTINCT FROM NEW.email
    OR NEW.allowlist_row->>'role' IS DISTINCT FROM 'operator' THEN
    RAISE EXCEPTION 'F3B invalid lifecycle intent' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER f3b_audit_intent_guard BEFORE INSERT ON kg_u4b2b_test_private.f3b_lifecycle_audit
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3b_audit_intent_guard();

CREATE OR REPLACE FUNCTION kg_u4b2b_test_private.f3a_allowlist_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.role='operator' AND EXISTS (
      SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
      JOIN auth.users u ON u.id=e.owner_id AND lower(u.email)=e.email
      WHERE e.email=NEW.email AND u.email_confirmed_at IS NOT NULL
      AND (NOT e.ready OR EXISTS (
        SELECT 1 FROM kg_u4b2b_test_private.f3b_lifecycle_audit a
        JOIN kg_u4b2b_test_private.f3b_lifecycle l ON l.owner_id=a.owner_id
        WHERE a.owner_id=e.owner_id AND a.transaction_id=txid_current()
          AND a.actor_id=auth.uid() AND a.from_state='revoked' AND a.to_state='active'
          AND l.state='revoked' AND EXISTS (
            SELECT 1 FROM jsonb_populate_record(NULL::public.kg_chart_users,a.allowlist_row) original
            WHERE (NEW.id,NEW.email,NEW.role,NEW.name,NEW.created_at) IS NOT DISTINCT FROM
              (original.id,original.email,original.role,original.name,original.created_at))))
    ) THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'F3B atomic enrollment or exact regrant required' USING ERRCODE='42501';
  END IF;
  IF TG_OP='DELETE' THEN
    IF EXISTS (
      SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
      JOIN kg_u4b2b_test_private.f3b_lifecycle l ON l.owner_id=e.owner_id
      JOIN kg_u4b2b_test_private.f3b_lifecycle_audit a ON a.owner_id=e.owner_id
      WHERE e.email=OLD.email AND e.ready AND a.transaction_id=txid_current()
        AND a.actor_id=auth.uid() AND a.from_state=l.state AND a.to_state='revoked'
        AND a.allowlist_row=to_jsonb(OLD)
    ) THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'F3B allowlist removal requires lifecycle; historical identities require F3C' USING ERRCODE='42501';
  END IF;
  IF NEW.email IS DISTINCT FROM OLD.email OR NEW.id IS DISTINCT FROM OLD.id
     OR (NEW.role IS DISTINCT FROM OLD.role AND (
       EXISTS (SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment WHERE email=OLD.email)
       OR EXISTS (SELECT 1 FROM public.kg_chart_access_profiles WHERE email=OLD.email AND mode='restricted'))) THEN
    RAISE EXCEPTION 'F3B identity or restricted role transition refused' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;

-- Same UID/email may lose or regain confirmation only while inaccessible.
-- Auth deletion, UID/email transfer and reservation reuse are deliberately
-- refused, not cascaded into progress or reassigned to a new account.
CREATE OR REPLACE FUNCTION kg_u4b2b_test_private.f3a_auth_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE managed boolean; suspended boolean;
BEGIN
  IF TG_OP<>'INSERT' THEN
    SELECT EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
      WHERE e.owner_id=OLD.id OR e.email=lower(OLD.email)) INTO managed;
    IF managed THEN
      IF TG_OP='DELETE' THEN
        RAISE EXCEPTION 'F3B bound Auth deletion refused; retain original owner' USING ERRCODE='42501';
      END IF;
      SELECT EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
        JOIN kg_u4b2b_test_private.f3b_lifecycle l ON l.owner_id=e.owner_id
        WHERE e.owner_id=OLD.id AND e.email=lower(OLD.email) AND l.state IN ('disabled','revoked'))
        INTO suspended;
      IF NEW.id IS DISTINCT FROM OLD.id OR NEW.email IS DISTINCT FROM OLD.email
        OR (NEW.email_confirmed_at IS DISTINCT FROM OLD.email_confirmed_at AND NOT suspended) THEN
        RAISE EXCEPTION 'F3B bound Auth identity transition refused' USING ERRCODE='42501';
      END IF;
      RETURN NEW;
    END IF;
    IF EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email=lower(OLD.email)) THEN
      IF TG_OP='DELETE' THEN
        RAISE EXCEPTION 'F3C historical Auth removal requires reconciliation' USING ERRCODE='42501';
      END IF;
      IF NEW.id IS DISTINCT FROM OLD.id OR NEW.email IS DISTINCT FROM OLD.email THEN
        RAISE EXCEPTION 'F3C historical Auth transfer requires reconciliation' USING ERRCODE='42501';
      END IF;
      RETURN NEW;
    END IF;
  END IF;
  IF TG_OP<>'DELETE' AND (
    EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
      WHERE e.owner_id=NEW.id OR e.email=lower(NEW.email))
    OR EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email=lower(NEW.email))) THEN
    RAISE EXCEPTION 'F3B reserved Auth identity cannot be reused' USING ERRCODE='42501';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

-- Preserve all existing profile records; a missing profile must not be a
-- mechanism for reinterpreting a historical restricted identity as legacy.
CREATE OR REPLACE FUNCTION kg_u4b2b_test_private.f3a_profile_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'F3B profile deletion refused; preserve revision and grants' USING ERRCODE='42501';
  END IF;
  IF TG_OP='UPDATE' AND (NEW.email IS DISTINCT FROM OLD.email
    OR NEW.mode IS DISTINCT FROM OLD.mode OR NEW.revision<OLD.revision) THEN
    RAISE EXCEPTION 'F3B profile identity, mode or revision regression refused' USING ERRCODE='42501';
  END IF;
  IF TG_OP='INSERT' AND (NOT EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email=NEW.email)
    OR (NEW.mode<>'restricted' AND EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment WHERE email=NEW.email))) THEN
    RAISE EXCEPTION 'F3B invalid profile admission' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER f3a_profile_guard ON public.kg_chart_access_profiles;
CREATE TRIGGER f3a_profile_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_access_profiles
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3a_profile_guard();

CREATE FUNCTION kg_u4b2b_test_private.f3b_state_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.state='active' AND EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
      WHERE e.owner_id=NEW.owner_id AND NOT e.ready
        AND e.enrolled_at=NEW.changed_at AND e.enrolled_by=NEW.changed_by) THEN RETURN NEW; END IF;
  ELSIF TG_OP='UPDATE' THEN
    IF NEW.owner_id=OLD.owner_id AND EXISTS (
      SELECT 1 FROM kg_u4b2b_test_private.f3b_lifecycle_audit a
      JOIN public.kg_chart_access_profiles p ON p.email=a.email AND p.revision=a.revision
      WHERE a.owner_id=OLD.owner_id AND a.transaction_id=txid_current()
        AND a.actor_id=auth.uid() AND a.from_state=OLD.state AND a.to_state=NEW.state
        AND a.changed_at=NEW.changed_at AND a.actor_id=NEW.changed_by
    ) THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'F3B state change requires complete lifecycle transaction' USING ERRCODE='42501';
END $$;
CREATE TRIGGER f3b_state_guard BEFORE INSERT OR UPDATE OR DELETE ON kg_u4b2b_test_private.f3b_lifecycle
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3b_state_guard();

-- Verify final consistency even if a privileged fixture editor stages an
-- incomplete intent. The admission predicate independently denies a staged
-- restore until the state has changed to active at the end of the RPC.
CREATE FUNCTION kg_u4b2b_test_private.f3b_require_complete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
    JOIN kg_u4b2b_test_private.f3b_lifecycle l ON l.owner_id=e.owner_id
    JOIN public.kg_chart_access_profiles p ON p.email=e.email AND p.mode='restricted'
    JOIN auth.users u ON u.id=e.owner_id AND lower(u.email)=e.email
    WHERE e.owner_id=NEW.owner_id AND e.ready
      AND (SELECT count(*) FROM auth.users other WHERE lower(other.email)=e.email)=1
      AND ((l.state='revoked' AND NOT EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email=e.email))
        OR (l.state IN ('active','disabled') AND EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email=e.email AND role='operator')))
      AND (l.state<>'active' OR u.email_confirmed_at IS NOT NULL)
  ) THEN RAISE EXCEPTION 'F3B incomplete lifecycle state' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME='f3b_lifecycle_audit' THEN
    IF NOT EXISTS (
      SELECT 1 FROM kg_u4b2b_test_private.f3b_lifecycle l
      JOIN public.kg_chart_access_profiles p ON p.email=NEW.email AND p.revision>=NEW.revision
      JOIN public.kg_chart_access_draft_audit a ON a.email=NEW.email
        AND a.revision=NEW.revision AND a.changed_by=NEW.actor_id
      WHERE l.owner_id=NEW.owner_id AND l.state=NEW.to_state
        AND l.changed_at=NEW.changed_at AND l.changed_by=NEW.actor_id
    ) THEN RAISE EXCEPTION 'F3B incomplete lifecycle audit or revision' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER f3b_state_complete AFTER INSERT OR UPDATE ON kg_u4b2b_test_private.f3b_lifecycle
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3b_require_complete();
CREATE CONSTRAINT TRIGGER f3b_audit_complete AFTER INSERT ON kg_u4b2b_test_private.f3b_lifecycle_audit
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3b_require_complete();

-- Ordinary grant publication remains available for active managed accounts
-- and existing unbound restricted profiles, but is not a lifecycle regrant.
CREATE OR REPLACE FUNCTION public.kg_chart_f2_replace_restricted_grants(
  p_email text,p_languages text[],p_topics jsonb,p_features text[],p_expected_revision bigint
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F3B verified administrator required' USING ERRCODE='42501';
  END IF;
  PERFORM kg_u4b2b_test_private.f2d_lock_shared();
  IF EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
    LEFT JOIN kg_u4b2b_test_private.f3b_lifecycle l ON l.owner_id=e.owner_id
    WHERE e.email=p_email AND l.state IS DISTINCT FROM 'active') THEN
    RAISE EXCEPTION 'F3B suspended account requires explicit regrant' USING ERRCODE='42501';
  END IF;
  RETURN kg_u4b2b_test_private.f2_replace_grants(p_email,p_languages,p_topics,p_features,p_expected_revision,'restricted');
END $$;

CREATE FUNCTION public.kg_chart_f3b_learner_lifecycle(
  p_owner_id uuid,p_email text,p_expected_revision bigint,p_to_state text,
  p_languages text[] DEFAULT NULL,p_topics jsonb DEFAULT NULL,p_features text[] DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  actor uuid:=auth.uid(); prior_state text; prior_revision bigint; next_revision bigint;
  confirmed timestamptz; at_time timestamptz; allowlist_snapshot jsonb;
BEGIN
  IF public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F3B verified administrator required' USING ERRCODE='42501';
  END IF;
  IF p_owner_id IS NULL OR p_email IS NULL OR length(p_email)>254
    OR p_email<>lower(btrim(p_email)) OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+$'
    OR p_to_state IS NULL OR p_to_state NOT IN ('active','disabled','revoked')
    OR p_expected_revision IS NULL OR p_expected_revision<1 OR p_expected_revision>=9223372036854775807 THEN
    RAISE EXCEPTION 'F3B invalid explicit lifecycle selection' USING ERRCODE='22023';
  END IF;
  IF p_to_state='active' THEN
    IF p_languages IS NULL OR p_features IS NULL
      OR coalesce(array_ndims(p_languages),1)<>1 OR coalesce(array_ndims(p_features),1)<>1
      OR jsonb_typeof(p_topics) IS DISTINCT FROM 'array'
      OR cardinality(p_languages)>100 OR cardinality(p_features)>100 THEN
      RAISE EXCEPTION 'F3B complete bounded regrant required' USING ERRCODE='22023';
    END IF;
    IF jsonb_array_length(p_topics)>2000 OR octet_length(jsonb_build_array(p_languages,p_topics,p_features)::text)>262144
       OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_topics) item WHERE jsonb_typeof(item) IS DISTINCT FROM 'object') THEN
      RAISE EXCEPTION 'F3B invalid regrant selection' USING ERRCODE='22023';
    END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_topics) item
      WHERE item-ARRAY['language_code','topic_id']::text[]<>'{}'::jsonb) THEN
      RAISE EXCEPTION 'F3B unknown topic fields' USING ERRCODE='22023';
    END IF;
  ELSIF p_languages IS NOT NULL OR p_topics IS NOT NULL OR p_features IS NOT NULL THEN
    RAISE EXCEPTION 'F3B disable/revoke never changes grants' USING ERRCODE='22023';
  END IF;

  -- Match F3A physical same-value fence before any identity/profile locks.
  -- A pre-gate repeatable-read snapshot must fail, not admit a stale owner.
  UPDATE kg_u4b2b_test_private.f2d_authorization_gate SET epoch=epoch WHERE singleton;
  IF NOT FOUND OR public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F3B administrator authorization unavailable' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=actor AND u.email_confirmed_at IS NOT NULL AND k.role='admin' FOR SHARE OF u,k;
  IF NOT FOUND THEN RAISE EXCEPTION 'F3B administrator changed' USING ERRCODE='42501'; END IF;
  SELECT u.email_confirmed_at INTO confirmed FROM auth.users u
    JOIN kg_u4b2b_test_private.f3a_enrollment e ON e.owner_id=u.id AND e.email=lower(u.email)
    WHERE u.id=p_owner_id AND e.email=p_email AND e.ready FOR SHARE OF u,e;
  IF NOT FOUND OR (SELECT count(*) FROM auth.users u WHERE lower(u.email)=p_email)<>1 THEN
    RAISE EXCEPTION 'F3B exact bound identity required; historical targets require F3C' USING ERRCODE='42501';
  END IF;
  SELECT l.state INTO prior_state FROM kg_u4b2b_test_private.f3b_lifecycle l WHERE l.owner_id=p_owner_id FOR UPDATE;
  SELECT p.revision INTO prior_revision FROM public.kg_chart_access_profiles p
    WHERE p.email=p_email AND p.mode='restricted' FOR UPDATE;
  IF NOT FOUND OR prior_state IS NULL THEN RAISE EXCEPTION 'F3B retained restricted profile required' USING ERRCODE='42501'; END IF;
  IF prior_revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'F3B stale permission revision' USING ERRCODE='40001';
  END IF;
  IF NOT ((prior_state='active' AND p_to_state IN ('disabled','revoked'))
      OR (prior_state='disabled' AND p_to_state IN ('active','revoked'))
      OR (prior_state='revoked' AND p_to_state='active')) THEN
    RAISE EXCEPTION 'F3B invalid lifecycle transition' USING ERRCODE='22023';
  END IF;
  IF p_to_state='active' AND confirmed IS NULL THEN
    RAISE EXCEPTION 'F3B regrant requires current confirmed original Auth account' USING ERRCODE='42501';
  END IF;
  IF prior_state='revoked' THEN
    IF EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email=p_email) THEN
      RAISE EXCEPTION 'F3B unexpected revoked allowlist state' USING ERRCODE='42501';
    END IF;
    SELECT a.allowlist_row INTO allowlist_snapshot FROM kg_u4b2b_test_private.f3b_lifecycle_audit a
      WHERE a.owner_id=p_owner_id AND a.to_state='revoked' ORDER BY a.revision DESC LIMIT 1;
  ELSE
    SELECT to_jsonb(k) INTO allowlist_snapshot FROM public.kg_chart_users k
      WHERE k.email=p_email AND k.role='operator' FOR UPDATE;
  END IF;
  IF allowlist_snapshot IS NULL THEN
    RAISE EXCEPTION 'F3B original allowlist metadata unavailable' USING ERRCODE='42501';
  END IF;
  next_revision:=prior_revision+1;
  INSERT INTO kg_u4b2b_test_private.f3b_lifecycle_audit
    (owner_id,email,actor_id,from_state,to_state,previous_revision,revision,allowlist_row)
    VALUES(p_owner_id,p_email,actor,prior_state,p_to_state,prior_revision,next_revision,allowlist_snapshot)
    RETURNING changed_at INTO at_time;

  IF p_to_state='revoked' THEN
    DELETE FROM public.kg_chart_users WHERE email=p_email AND role='operator';
    IF NOT FOUND THEN RAISE EXCEPTION 'F3B allowlist removal failed' USING ERRCODE='42501'; END IF;
  ELSIF p_to_state='active' AND prior_state='revoked' THEN
    -- Restore the exact original allowlist row, not a new identity or date.
    INSERT INTO public.kg_chart_users(id,email,role,name,created_at) OVERRIDING SYSTEM VALUE
      SELECT k.id,k.email,k.role,k.name,k.created_at
      FROM jsonb_populate_record(NULL::public.kg_chart_users,allowlist_snapshot) k;
  END IF;
  IF p_to_state='active' THEN
    -- Inactive until the complete selection has passed F2 validation and
    -- publication. Empty selections are valid, but never mean legacy.
    PERFORM kg_u4b2b_test_private.f2_replace_grants(p_email,p_languages,p_topics,p_features,prior_revision,'restricted');
  ELSE
    UPDATE public.kg_chart_access_profiles SET revision=next_revision,updated_at=now()
      WHERE email=p_email AND mode='restricted' AND revision=prior_revision;
    IF NOT FOUND THEN RAISE EXCEPTION 'F3B revision publication failed' USING ERRCODE='40001'; END IF;
    INSERT INTO public.kg_chart_access_draft_audit(email,revision,changed_by,snapshot)
      SELECT p_email,next_revision,actor,jsonb_build_object(
        'mode','restricted','publication','fixture_lifecycle_'||p_to_state,
        'previous_state',prior_state,'state',p_to_state,
        'languages',coalesce((SELECT jsonb_agg(language_code ORDER BY language_code)
          FROM public.kg_chart_access_languages WHERE email=p_email),'[]'::jsonb),
        'topics',coalesce((SELECT jsonb_agg(jsonb_build_object('language_code',language_code,'topic_id',topic_id) ORDER BY language_code,topic_id)
          FROM public.kg_chart_access_topics WHERE email=p_email),'[]'::jsonb),
        'features',coalesce((SELECT jsonb_agg(feature_key ORDER BY feature_key)
          FROM public.kg_chart_access_features WHERE email=p_email),'[]'::jsonb));
  END IF;
  UPDATE kg_u4b2b_test_private.f3b_lifecycle SET state=p_to_state,changed_at=at_time,changed_by=actor
    WHERE owner_id=p_owner_id AND state=prior_state;
  IF NOT FOUND THEN RAISE EXCEPTION 'F3B state publication failed' USING ERRCODE='40001'; END IF;
  RETURN jsonb_build_object('owner_id',p_owner_id,'email',p_email,'actor_id',actor,'mode','restricted',
    'previous_state',prior_state,'state',p_to_state,'previous_revision',prior_revision,'revision',next_revision);
END $$;

REVOKE ALL ON FUNCTION kg_u4b2b_test_private.f3b_retain_anchor(),
  kg_u4b2b_test_private.f3b_init_state(),kg_u4b2b_test_private.f3b_immutable(),
  kg_u4b2b_test_private.f3b_audit_intent_guard(),kg_u4b2b_test_private.f3b_state_guard(),
  kg_u4b2b_test_private.f3b_require_complete() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.kg_chart_f3b_learner_lifecycle(uuid,text,bigint,text,text[],jsonb,text[])
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_f3b_learner_lifecycle(uuid,text,bigint,text,text[],jsonb,text[])
  TO authenticated;
COMMIT;
