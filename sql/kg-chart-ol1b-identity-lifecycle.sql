-- OL-1B review candidate, installed after the exact OL-1A foundation.
-- No hosted execution is authorized. The OL-1A legacy-only CHECK remains:
-- publication cannot activate restrictions until separately reviewed OL-3 DDL.
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('kg_chart_ol1b_v1'));
DO $$ BEGIN
  IF to_regnamespace('kg_chart_ol1a_private') IS NULL
    OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.kg_chart_access_profiles'::regclass
      AND conname='kg_ol1a_legacy_only' AND convalidated)
    OR to_regprocedure('public.kg_chart_u2_save_access_draft(text,text[],jsonb,text[],bigint)') IS NULL THEN
    RAISE EXCEPTION 'Exact OL-1A prerequisite required';
  END IF;
END $$;
CREATE SCHEMA kg_chart_ol1b_private;
REVOKE ALL ON SCHEMA kg_chart_ol1b_private FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA kg_chart_ol1b_private TO authenticated;

CREATE TABLE kg_chart_ol1b_private.gate (
  singleton boolean PRIMARY KEY CHECK(singleton), epoch bigint NOT NULL CHECK(epoch>0)
);
INSERT INTO kg_chart_ol1b_private.gate VALUES(true,1);
CREATE TABLE kg_chart_ol1b_private.anchors (
  email text PRIMARY KEY CHECK(email=lower(btrim(email)))
);
INSERT INTO kg_chart_ol1b_private.anchors SELECT email FROM public.kg_chart_users;
CREATE TABLE kg_chart_ol1b_private.learners (
  uid uuid PRIMARY KEY, email text UNIQUE NOT NULL REFERENCES kg_chart_ol1b_private.anchors(email),
  state text NOT NULL CHECK(state IN ('active','disabled','revoked')),
  ready boolean NOT NULL DEFAULT false,
  allowlist_row jsonb NOT NULL CHECK(jsonb_typeof(allowlist_row)='object'),
  enrolled_by uuid NOT NULL, enrolled_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE kg_chart_ol1b_private.operation_context (
  transaction_id bigint NOT NULL, email text NOT NULL, kind text NOT NULL,
  uid uuid, actor uuid NOT NULL, previous_revision bigint NOT NULL, revision bigint NOT NULL,
  PRIMARY KEY(transaction_id,email),
  CHECK(kind IN ('draft','publish','adopt','lifecycle')),
  CHECK(previous_revision BETWEEN 0 AND 9007199254740990 AND revision BETWEEN 1 AND 9007199254740991)
);
CREATE TABLE kg_chart_ol1b_private.lifecycle_audit (
  uid uuid NOT NULL, email text NOT NULL, revision bigint NOT NULL,
  previous_revision bigint NOT NULL, from_state text NOT NULL, to_state text NOT NULL,
  actor uuid NOT NULL, changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  transaction_id bigint NOT NULL DEFAULT txid_current(), details jsonb NOT NULL,
  PRIMARY KEY(uid,revision),
  CHECK(previous_revision BETWEEN 0 AND 9007199254740990 AND revision BETWEEN 1 AND 9007199254740991),
  CHECK(revision>previous_revision)
);
ALTER TABLE public.kg_chart_access_profiles
  DROP CONSTRAINT kg_chart_access_profiles_email_fkey,
  ADD CONSTRAINT kg_ol1b_profile_anchor FOREIGN KEY(email) REFERENCES kg_chart_ol1b_private.anchors(email);
ALTER TABLE public.kg_chart_access_draft_audit
  DROP CONSTRAINT kg_chart_access_draft_audit_email_fkey,
  ADD CONSTRAINT kg_ol1b_audit_anchor FOREIGN KEY(email) REFERENCES kg_chart_ol1b_private.anchors(email);
-- The final integer is only usable by the exact managed closing transaction.
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_ordinary_revision,
  ADD CONSTRAINT kg_ol1b_safe_revision CHECK(revision BETWEEN 1 AND 9007199254740991);
ALTER TABLE public.kg_chart_access_draft_audit DROP CONSTRAINT kg_chart_access_draft_audit_revision_check,
  ADD CONSTRAINT kg_ol1b_safe_revision CHECK(revision BETWEEN 1 AND 9007199254740991);

CREATE FUNCTION kg_chart_ol1b_private.caller()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE u record; k record; l record; p record; admin boolean; managed boolean;
BEGIN
  SELECT id,lower(email) AS email,email_confirmed_at INTO u FROM auth.users WHERE id=auth.uid();
  IF NOT FOUND OR u.email IS NULL OR u.email_confirmed_at IS NULL
    OR u.email<>btrim(u.email)
    OR (SELECT count(*) FROM auth.users a WHERE lower(a.email)=u.email)<>1 THEN RETURN NULL; END IF;
  SELECT * INTO k FROM public.kg_chart_users WHERE email=u.email;
  SELECT * INTO l FROM kg_chart_ol1b_private.learners WHERE uid=u.id OR email=u.email;
  managed:=FOUND;
  SELECT * INTO p FROM public.kg_chart_access_profiles WHERE email=u.email;
  IF managed THEN
    IF l.uid IS DISTINCT FROM u.id OR l.email IS DISTINCT FROM u.email OR NOT l.ready OR l.state<>'active'
      OR k.role IS DISTINCT FROM 'operator' OR p.mode IS DISTINCT FROM 'restricted'
      OR EXISTS(SELECT 1 FROM public.kg_chart_admins a WHERE a.user_id=u.id) THEN RETURN NULL; END IF;
    RETURN jsonb_build_object('uid',u.id,'email',u.email,'role','operator','mode','restricted',
      'revision',p.revision,'managed',true,'state',l.state);
  END IF;
  admin:=public.kg_chart_is_admin() IS TRUE;
  IF NOT admin AND (k.email IS NULL OR public.kg_chart_is_allowed() IS DISTINCT FROM true) THEN RETURN NULL; END IF;
  -- An unbound restricted profile is never guessed to belong to today's email.
  IF p.mode IS NOT NULL AND p.mode<>'legacy' THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('uid',u.id,'email',u.email,'role',CASE WHEN admin THEN 'admin' ELSE k.role END,
    'mode','legacy','revision',CASE WHEN NOT admin AND k.role='operator' THEN coalesce(p.revision,0) ELSE 0 END,
    'managed',false,'state','active');
END $$;
CREATE FUNCTION kg_chart_ol1b_private.is_legacy()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
  SELECT coalesce(kg_chart_ol1b_private.caller()->>'mode'='legacy',false)
$$;
CREATE FUNCTION kg_chart_ol1b_private.verified_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
  SELECT coalesce((kg_chart_ol1b_private.caller()->>'role'='admin')
    AND EXISTS(SELECT 1 FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
      WHERE u.id=auth.uid() AND k.role='admin'),false)
$$;
CREATE OR REPLACE FUNCTION kg_chart_ol1a_private.verified_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
  SELECT kg_chart_ol1b_private.verified_admin()
$$;
CREATE FUNCTION kg_chart_ol1b_private.lock_gate_shared()
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
BEGIN
  PERFORM 1 FROM kg_chart_ol1b_private.gate WHERE singleton FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authorization gate unavailable' USING ERRCODE='42501'; END IF;
END $$;
CREATE FUNCTION kg_chart_ol1b_private.lock_gate_exclusive()
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
BEGIN
  -- Physical row version fences a waiting repeatable-read identity publisher.
  UPDATE kg_chart_ol1b_private.gate SET epoch=epoch WHERE singleton;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authorization gate unavailable' USING ERRCODE='42501'; END IF;
END $$;
CREATE FUNCTION kg_chart_ol1b_private.lock_caller(p_expected_revision bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE c jsonb; e text;
BEGIN
  PERFORM kg_chart_ol1b_private.lock_gate_shared();
  SELECT lower(email) INTO e FROM auth.users WHERE id=auth.uid() FOR SHARE;
  PERFORM 1 FROM public.kg_chart_users WHERE email=e FOR SHARE;
  PERFORM 1 FROM kg_chart_ol1b_private.learners WHERE uid=auth.uid() OR email=e FOR SHARE;
  PERFORM 1 FROM public.kg_chart_access_profiles WHERE email=e FOR UPDATE;
  c:=kg_chart_ol1b_private.caller();
  IF c IS NULL THEN RAISE EXCEPTION 'Current verified admission required' USING ERRCODE='42501'; END IF;
  IF p_expected_revision IS NULL OR p_expected_revision NOT BETWEEN 0 AND 9007199254740990
    OR (c->>'revision')::bigint IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'Permission revision changed' USING ERRCODE='40001';
  END IF;
  RETURN c;
END $$;
CREATE FUNCTION kg_chart_ol1b_private.require_admin()
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
BEGIN
  PERFORM 1 FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=auth.uid() FOR SHARE OF u,k;
  IF kg_chart_ol1b_private.verified_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Verified allowlist administrator required' USING ERRCODE='42501';
  END IF;
  RETURN auth.uid();
END $$;

CREATE FUNCTION kg_chart_ol1b_private.immutable()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
BEGIN RAISE EXCEPTION 'Retained identity and audit cannot be removed or rewritten' USING ERRCODE='42501'; END $$;
CREATE FUNCTION kg_chart_ol1b_private.identity_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
BEGIN PERFORM kg_chart_ol1b_private.lock_gate_exclusive(); RETURN NULL; END $$;
CREATE FUNCTION kg_chart_ol1b_private.identity_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE oldj jsonb:=CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END;
  newj jsonb:=CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END; l record; ctx record;
BEGIN
  IF TG_TABLE_SCHEMA='auth' AND TG_TABLE_NAME='users' THEN
    FOR l IN SELECT * FROM kg_chart_ol1b_private.learners WHERE uid=(oldj->>'id')::uuid
      OR uid=(newj->>'id')::uuid OR email=lower(oldj->>'email') OR email=lower(newj->>'email') LOOP
      IF TG_OP<>'UPDATE' OR newj->>'id' IS DISTINCT FROM oldj->>'id'
        OR lower(newj->>'email') IS DISTINCT FROM l.email OR (newj->>'id')::uuid IS DISTINCT FROM l.uid THEN
        RAISE EXCEPTION 'Managed identity deletion, transfer or reuse refused' USING ERRCODE='42501';
      END IF;
    END LOOP;
  ELSIF TG_TABLE_NAME='kg_chart_admins' THEN
    IF TG_OP<>'DELETE' AND EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners WHERE uid=(newj->>'user_id')::uuid) THEN
      RAISE EXCEPTION 'Managed learner cannot become an administrator' USING ERRCODE='42501'; END IF;
  ELSIF TG_TABLE_NAME='kg_chart_users' THEN
    FOR l IN SELECT * FROM kg_chart_ol1b_private.learners WHERE email=oldj->>'email' OR email=newj->>'email' LOOP
      SELECT * INTO ctx FROM kg_chart_ol1b_private.operation_context
        WHERE transaction_id=txid_current() AND email=l.email AND kind='lifecycle' AND uid=l.uid;
      IF TG_OP='DELETE' THEN
        IF ctx.uid IS NULL OR newj IS NOT NULL THEN RAISE EXCEPTION 'Use managed lifecycle removal' USING ERRCODE='42501'; END IF;
      ELSIF TG_OP='INSERT' THEN
        IF ctx.uid IS NULL OR newj IS DISTINCT FROM l.allowlist_row THEN
          RAISE EXCEPTION 'Exact managed lifecycle restoration required' USING ERRCODE='42501'; END IF;
      ELSIF newj->>'email' IS DISTINCT FROM oldj->>'email' OR newj->>'role' IS DISTINCT FROM 'operator'
        OR newj IS DISTINCT FROM oldj THEN
        RAISE EXCEPTION 'Managed allowlist metadata is retained' USING ERRCODE='42501';
      END IF;
    END LOOP;
    IF TG_OP<>'DELETE' THEN INSERT INTO kg_chart_ol1b_private.anchors(email) VALUES(NEW.email) ON CONFLICT DO NOTHING; END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['auth.users','public.kg_chart_users','public.kg_chart_admins'] LOOP
    EXECUTE format('CREATE TRIGGER kg_ol1b_identity_gate BEFORE INSERT OR UPDATE OR DELETE ON %s FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.identity_gate()',t);
    EXECUTE format('CREATE TRIGGER kg_ol1b_identity_guard BEFORE INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.identity_guard()',t);
    EXECUTE format('CREATE TRIGGER kg_ol1b_no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.immutable()',t);
  END LOOP;
END $$;

CREATE FUNCTION kg_chart_ol1b_private.profile_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE ctx record; l record;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Permission profiles are retained' USING ERRCODE='42501'; END IF;
  SELECT * INTO ctx FROM kg_chart_ol1b_private.operation_context WHERE transaction_id=txid_current() AND email=NEW.email;
  SELECT * INTO l FROM kg_chart_ol1b_private.learners WHERE email=NEW.email;
  IF TG_OP='UPDATE' AND (NEW.email IS DISTINCT FROM OLD.email OR NEW.revision<OLD.revision) THEN
    RAISE EXCEPTION 'Permission identity/revision regression refused' USING ERRCODE='42501'; END IF;
  IF NEW.mode NOT IN ('legacy','restricted') THEN RAISE EXCEPTION 'Unknown permission mode' USING ERRCODE='42501'; END IF;
  IF NEW.mode='restricted' AND (l.uid IS NULL OR (TG_OP='INSERT' OR OLD.mode IS DISTINCT FROM NEW.mode)
      AND (ctx.kind IS DISTINCT FROM 'adopt' OR ctx.uid IS DISTINCT FROM l.uid)) THEN
    RAISE EXCEPTION 'Explicit reviewed identity adoption required' USING ERRCODE='42501'; END IF;
  IF TG_OP='UPDATE' AND OLD.mode='restricted' AND NEW.mode<>'restricted' THEN
    RAISE EXCEPTION 'Restricted-to-legacy widening refused' USING ERRCODE='42501'; END IF;
  IF NEW.revision=9007199254740991 AND (TG_OP<>'UPDATE' OR OLD.revision<>9007199254740990
    OR NEW.mode<>'restricted' OR ctx.kind IS DISTINCT FROM 'lifecycle'
    OR ctx.previous_revision IS DISTINCT FROM OLD.revision OR ctx.revision IS DISTINCT FROM NEW.revision
    OR NOT EXISTS(SELECT 1 FROM kg_chart_ol1b_private.lifecycle_audit a WHERE a.uid=l.uid
      AND a.revision=NEW.revision AND a.to_state IN ('disabled','revoked') AND a.transaction_id=txid_current())) THEN
    RAISE EXCEPTION 'Final safe revision reserved for managed closure' USING ERRCODE='22003'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kg_ol1b_profile_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_access_profiles
  FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.profile_guard();
CREATE FUNCTION kg_chart_ol1b_private.learner_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE ctx record;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Managed identity retained' USING ERRCODE='42501'; END IF;
  SELECT * INTO ctx FROM kg_chart_ol1b_private.operation_context
    WHERE transaction_id=txid_current() AND email=NEW.email AND uid=NEW.uid;
  IF ctx.kind NOT IN ('adopt','lifecycle') OR ctx.kind IS NULL OR ctx.actor IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Reviewed managed operation required' USING ERRCODE='42501'; END IF;
  IF TG_OP='UPDATE' AND (NEW.uid IS DISTINCT FROM OLD.uid OR NEW.email IS DISTINCT FROM OLD.email
    OR NEW.allowlist_row IS DISTINCT FROM OLD.allowlist_row OR NEW.enrolled_by IS DISTINCT FROM OLD.enrolled_by
    OR NEW.enrolled_at IS DISTINCT FROM OLD.enrolled_at) THEN
    RAISE EXCEPTION 'Original managed identity retained' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kg_ol1b_learner_guard BEFORE INSERT OR UPDATE OR DELETE ON kg_chart_ol1b_private.learners
  FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.learner_guard();
CREATE FUNCTION kg_chart_ol1b_private.complete_binding()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE l record;
BEGIN
  SELECT * INTO l FROM kg_chart_ol1b_private.learners WHERE uid=NEW.uid;
  IF NOT l.ready OR NOT EXISTS(SELECT 1 FROM public.kg_chart_access_profiles WHERE email=l.email AND mode='restricted')
    OR (l.state='revoked' AND EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email=l.email))
    OR (l.state<>'revoked' AND NOT EXISTS(SELECT 1 FROM public.kg_chart_users k WHERE email=l.email AND to_jsonb(k)=l.allowlist_row)) THEN
    RAISE EXCEPTION 'Incomplete managed binding' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER kg_ol1b_complete_binding AFTER INSERT OR UPDATE ON kg_chart_ol1b_private.learners
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.complete_binding();
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['kg_chart_ol1b_private.anchors','kg_chart_ol1b_private.lifecycle_audit','public.kg_chart_access_draft_audit'] LOOP
    EXECUTE format('CREATE TRIGGER kg_ol1b_immutable BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.immutable()',t);
    EXECUTE format('CREATE TRIGGER kg_ol1b_no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.immutable()',t);
  END LOOP;
END $$;

CREATE FUNCTION kg_chart_ol1b_private.validate_grants(p_languages text[],p_topics jsonb,p_features text[])
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
BEGIN
  IF p_languages IS NULL OR p_features IS NULL OR p_topics IS NULL
    OR coalesce(array_ndims(p_languages),1)<>1 OR coalesce(array_ndims(p_features),1)<>1
    OR jsonb_typeof(p_topics) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Complete bounded grant selection required' USING ERRCODE='22023'; END IF;
  IF cardinality(p_languages)>100 OR cardinality(p_features)>100 OR jsonb_array_length(p_topics)>2000
    OR EXISTS(SELECT 1 FROM unnest(p_languages) x WHERE x IS NULL OR x<>btrim(x) OR x='')
    OR EXISTS(SELECT 1 FROM unnest(p_features) x WHERE x IS NULL OR x<>btrim(x) OR x='')
    OR EXISTS(SELECT 1 FROM unnest(p_languages) x GROUP BY x HAVING count(*)>1)
    OR EXISTS(SELECT 1 FROM unnest(p_features) x GROUP BY x HAVING count(*)>1)
    OR EXISTS(SELECT 1 FROM unnest(p_languages) x LEFT JOIN public.kg_chart_languages l ON l.code=x WHERE l.is_active IS DISTINCT FROM true)
    OR EXISTS(SELECT 1 FROM unnest(p_features) x LEFT JOIN public.kg_chart_access_feature_catalog f ON f.feature_key=x WHERE f.is_active IS DISTINCT FROM true)
    OR 'offline.pack'=ANY(p_features) THEN
    RAISE EXCEPTION 'Invalid online grant selection' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_topics) x WHERE jsonb_typeof(x) IS DISTINCT FROM 'object'
    OR jsonb_typeof(x->'language_code') IS DISTINCT FROM 'string' OR jsonb_typeof(x->'topic_id') IS DISTINCT FROM 'string'
    OR x->>'language_code'<>btrim(x->>'language_code') OR x->>'topic_id'<>btrim(x->>'topic_id'))
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_topics) x GROUP BY x->>'language_code',x->>'topic_id' HAVING count(*)>1)
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_topics) x LEFT JOIN public.kg_chart_topic_translations tt
      ON tt.language_code=x->>'language_code' AND tt.topic_id=x->>'topic_id'
      WHERE tt.topic_id IS NULL OR NOT (x->>'language_code'=ANY(p_languages))) THEN
    RAISE EXCEPTION 'Invalid translated topic grant' USING ERRCODE='22023'; END IF;
END $$;
CREATE FUNCTION kg_chart_ol1b_private.replace_grants(p_email text,p_languages text[],p_topics jsonb,p_features text[])
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
BEGIN
  PERFORM kg_chart_ol1b_private.validate_grants(p_languages,p_topics,p_features);
  DELETE FROM public.kg_chart_access_topics WHERE email=p_email;
  DELETE FROM public.kg_chart_access_features WHERE email=p_email;
  DELETE FROM public.kg_chart_access_languages WHERE email=p_email;
  INSERT INTO public.kg_chart_access_languages SELECT p_email,x FROM unnest(p_languages) x;
  INSERT INTO public.kg_chart_access_topics SELECT p_email,x->>'language_code',x->>'topic_id' FROM jsonb_array_elements(p_topics) x;
  INSERT INTO public.kg_chart_access_features SELECT p_email,x FROM unnest(p_features) x;
END $$;
CREATE FUNCTION kg_chart_ol1b_private.audit_grants(p_email text,p_revision bigint,p_action text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
BEGIN
  INSERT INTO public.kg_chart_access_draft_audit(email,revision,changed_by,snapshot)
  SELECT p_email,p_revision,auth.uid(),jsonb_build_object('mode',p.mode,'publication',p_action,
    'languages',coalesce((SELECT jsonb_agg(language_code ORDER BY language_code) FROM public.kg_chart_access_languages WHERE email=p_email),'[]'),
    'topics',coalesce((SELECT jsonb_agg(jsonb_build_object('language_code',language_code,'topic_id',topic_id) ORDER BY language_code,topic_id) FROM public.kg_chart_access_topics WHERE email=p_email),'[]'),
    'features',coalesce((SELECT jsonb_agg(feature_key ORDER BY feature_key) FROM public.kg_chart_access_features WHERE email=p_email),'[]'))
  FROM public.kg_chart_access_profiles p WHERE p.email=p_email;
END $$;

-- Preserve OL-1A payload behavior behind a gate; the moved original is private.
ALTER FUNCTION public.kg_chart_u2_save_access_draft(text,text[],jsonb,text[],bigint) SET SCHEMA kg_chart_ol1b_private;
ALTER FUNCTION kg_chart_ol1b_private.kg_chart_u2_save_access_draft(text,text[],jsonb,text[],bigint) RENAME TO original_draft;
CREATE FUNCTION public.kg_chart_u2_save_access_draft(p_email text,p_languages text[],p_topics jsonb,p_features text[],p_expected_revision bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
BEGIN
  PERFORM kg_chart_ol1b_private.lock_gate_shared();
  PERFORM kg_chart_ol1b_private.require_admin();
  IF EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners WHERE email=p_email) THEN
    RAISE EXCEPTION 'Managed learner requires explicit grant publication' USING ERRCODE='42501'; END IF;
  RETURN kg_chart_ol1b_private.original_draft(p_email,p_languages,p_topics,p_features,p_expected_revision);
END $$;

CREATE FUNCTION kg_chart_ol1b_private.review_target(p_uid uuid,p_email text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION 'Reviewed adoption requires READ COMMITTED' USING ERRCODE='40001'; END IF;
  PERFORM kg_chart_ol1b_private.lock_gate_exclusive();
  PERFORM kg_chart_ol1b_private.require_admin();
  IF p_uid IS NULL OR p_email IS NULL OR p_email<>lower(btrim(p_email)) OR length(p_email)>254
    OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Explicit canonical UID/email required' USING ERRCODE='22023'; END IF;
  PERFORM 1 FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=p_uid AND k.email=p_email AND k.role='operator' AND u.email_confirmed_at IS NOT NULL FOR SHARE OF u,k;
  IF NOT FOUND OR (SELECT count(*) FROM auth.users WHERE lower(email)=p_email)<>1
    OR EXISTS(SELECT 1 FROM public.kg_chart_admins WHERE user_id=p_uid)
    OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners WHERE uid=p_uid OR email=p_email) THEN
    RAISE EXCEPTION 'Unique unbound confirmed existing operator required' USING ERRCODE='42501'; END IF;
END $$;
CREATE FUNCTION kg_chart_ol1b_private.manifest(p_uid uuid,p_email text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE t record; n bigint; h text; sources jsonb:='{}'; result jsonb; rev bigint; floor_id bigint; identity jsonb;
BEGIN
  -- Deliberately conservative full KG history digests. Other learners' writes
  -- may stale a review; no content, ownership inference or historical backfill.
  -- This includes private_lessons, all existing public records, and later OL1B
  -- receipt tables automatically, including unknown new KG source relations.
  FOR t IN SELECT n.nspname,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relkind='r' AND ((n.nspname='public' AND c.relname LIKE 'kg_chart_%')
      OR (n.nspname='kg_chart_ol1b_private' AND c.relname NOT IN ('gate','operation_context')))
    ORDER BY n.nspname,c.relname LOOP
    EXECUTE format('SELECT count(*),encode(sha256(convert_to(coalesce(string_agg(row_hash,'''' ORDER BY row_hash),''''),''UTF8'')),''hex'') FROM (SELECT encode(sha256(convert_to(to_jsonb(r)::text,''UTF8'')),''hex'') AS row_hash FROM %I.%I r) rows',t.nspname,t.relname) INTO n,h;
    sources:=sources||jsonb_build_object(t.nspname||'.'||t.relname,jsonb_build_object('count',n,'digest',h));
  END LOOP;
  SELECT jsonb_build_object('uid',id,'email',email,'confirmed',email_confirmed_at) INTO identity FROM auth.users WHERE id=p_uid;
  SELECT revision INTO rev FROM public.kg_chart_access_profiles WHERE email=p_email;
  SELECT greatest(coalesce(rev,0),coalesce(max(revision),0)) INTO floor_id FROM public.kg_chart_access_draft_audit WHERE email=p_email;
  result:=jsonb_build_object('identity',identity,'revision',coalesce(rev,0),'revision_floor',floor_id,'sources',sources);
  RETURN result||jsonb_build_object('digest',encode(sha256(convert_to(result::text,'UTF8')),'hex'));
END $$;
CREATE FUNCTION public.kg_chart_ol1b_review_learner(p_uid uuid,p_email text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
BEGIN
  PERFORM kg_chart_ol1b_private.review_target(p_uid,p_email);
  RETURN kg_chart_ol1b_private.manifest(p_uid,p_email);
END $$;
CREATE FUNCTION public.kg_chart_ol1b_publish_learner(
  p_uid uuid,p_email text,p_review_digest text,p_review_reference text,p_expected_revision bigint,
  p_languages text[],p_topics jsonb,p_features text[])
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE review jsonb; nextrev bigint; prior bigint; actor uuid; savedrow jsonb;
BEGIN
  PERFORM kg_chart_ol1b_private.review_target(p_uid,p_email);
  actor:=auth.uid();
  PERFORM 1 FROM public.kg_chart_access_profiles WHERE email=p_email FOR UPDATE;
  review:=kg_chart_ol1b_private.manifest(p_uid,p_email);
  prior:=(review->>'revision')::bigint;
  IF p_review_digest IS DISTINCT FROM review->>'digest' OR p_expected_revision IS DISTINCT FROM prior THEN
    RAISE EXCEPTION 'Historical review changed' USING ERRCODE='40001'; END IF;
  IF p_review_reference IS NULL OR length(btrim(p_review_reference)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Explicit external ownership review reference required' USING ERRCODE='22023'; END IF;
  PERFORM kg_chart_ol1b_private.validate_grants(p_languages,p_topics,p_features);
  nextrev:=(review->>'revision_floor')::bigint+1;
  IF nextrev>9007199254740990 THEN RAISE EXCEPTION 'Adoption revision exhausted' USING ERRCODE='22003'; END IF;
  SELECT to_jsonb(k) INTO savedrow FROM public.kg_chart_users k WHERE email=p_email;
  INSERT INTO kg_chart_ol1b_private.operation_context VALUES(txid_current(),p_email,'adopt',p_uid,actor,prior,nextrev);
  INSERT INTO kg_chart_ol1b_private.learners(uid,email,state,allowlist_row,enrolled_by)
    VALUES(p_uid,p_email,'active',savedrow,actor);
  INSERT INTO public.kg_chart_access_profiles(email,mode,revision) VALUES(p_email,'restricted',nextrev)
    ON CONFLICT(email) DO UPDATE SET mode='restricted',revision=excluded.revision,updated_at=clock_timestamp();
  PERFORM kg_chart_ol1b_private.replace_grants(p_email,p_languages,p_topics,p_features);
  PERFORM kg_chart_ol1b_private.audit_grants(p_email,nextrev,'reviewed_adoption');
  INSERT INTO kg_chart_ol1b_private.lifecycle_audit(uid,email,revision,previous_revision,from_state,to_state,actor,details)
    VALUES(p_uid,p_email,nextrev,prior,'unbound','active',actor,jsonb_build_object('review',review,'review_reference',p_review_reference));
  UPDATE kg_chart_ol1b_private.learners SET ready=true WHERE uid=p_uid;
  DELETE FROM kg_chart_ol1b_private.operation_context WHERE transaction_id=txid_current() AND email=p_email;
  RETURN jsonb_build_object('uid',p_uid,'mode','restricted','state','active','revision',nextrev);
END $$;
CREATE FUNCTION public.kg_chart_ol1b_replace_grants(p_uid uuid,p_email text,p_expected_revision bigint,
  p_languages text[],p_topics jsonb,p_features text[])
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE l record; rev bigint;
BEGIN
  PERFORM kg_chart_ol1b_private.lock_gate_exclusive(); PERFORM kg_chart_ol1b_private.require_admin();
  SELECT * INTO l FROM kg_chart_ol1b_private.learners WHERE uid=p_uid AND email=p_email FOR UPDATE;
  SELECT revision INTO rev FROM public.kg_chart_access_profiles WHERE email=p_email FOR UPDATE;
  IF l.uid IS NULL OR NOT l.ready OR l.state<>'active' OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_uid AND lower(email)=p_email AND email_confirmed_at IS NOT NULL)
    OR (SELECT count(*) FROM auth.users WHERE lower(email)=p_email)<>1 THEN
    RAISE EXCEPTION 'Active exact managed learner required' USING ERRCODE='42501'; END IF;
  IF rev IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'Permission revision changed' USING ERRCODE='40001'; END IF;
  IF rev>=9007199254740990 THEN RAISE EXCEPTION 'Publication revision exhausted' USING ERRCODE='22003'; END IF;
  PERFORM kg_chart_ol1b_private.replace_grants(p_email,p_languages,p_topics,p_features);
  UPDATE public.kg_chart_access_profiles SET revision=revision+1,updated_at=clock_timestamp() WHERE email=p_email;
  PERFORM kg_chart_ol1b_private.audit_grants(p_email,rev+1,'grant_replacement');
  RETURN jsonb_build_object('uid',p_uid,'revision',rev+1,'mode','restricted','state','active');
END $$;
CREATE FUNCTION public.kg_chart_ol1b_learner_lifecycle(p_uid uuid,p_email text,p_expected_revision bigint,p_to_state text,
  p_languages text[] DEFAULT NULL,p_topics jsonb DEFAULT NULL,p_features text[] DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE l record; rev bigint; nextrev bigint; actor uuid;
BEGIN
  PERFORM kg_chart_ol1b_private.lock_gate_exclusive(); actor:=kg_chart_ol1b_private.require_admin();
  SELECT * INTO l FROM kg_chart_ol1b_private.learners WHERE uid=p_uid AND email=p_email FOR UPDATE;
  SELECT revision INTO rev FROM public.kg_chart_access_profiles WHERE email=p_email FOR UPDATE;
  IF l.uid IS NULL OR NOT l.ready OR NOT ((l.state='active' AND p_to_state IN ('disabled','revoked'))
    OR (l.state='disabled' AND p_to_state IN ('active','revoked')) OR (l.state='revoked' AND p_to_state='active')) THEN
    RAISE EXCEPTION 'Explicit legal managed transition required' USING ERRCODE='42501'; END IF;
  IF rev IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'Permission revision changed' USING ERRCODE='40001'; END IF;
  IF rev>=9007199254740991 OR (p_to_state='active' AND rev>=9007199254740990) THEN
    RAISE EXCEPTION 'Lifecycle revision exhausted' USING ERRCODE='22003'; END IF;
  IF p_to_state='active' THEN
    IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_uid AND lower(email)=p_email AND email_confirmed_at IS NOT NULL)
      OR (SELECT count(*) FROM auth.users WHERE lower(email)=p_email)<>1 THEN
      RAISE EXCEPTION 'Original confirmed unique identity required' USING ERRCODE='42501'; END IF;
    PERFORM kg_chart_ol1b_private.validate_grants(p_languages,p_topics,p_features);
  ELSIF p_languages IS NOT NULL OR p_topics IS NOT NULL OR p_features IS NOT NULL THEN
    RAISE EXCEPTION 'Closing transition does not accept grants' USING ERRCODE='22023'; END IF;
  nextrev:=rev+1;
  INSERT INTO kg_chart_ol1b_private.operation_context VALUES(txid_current(),p_email,'lifecycle',p_uid,actor,rev,nextrev);
  INSERT INTO kg_chart_ol1b_private.lifecycle_audit(uid,email,revision,previous_revision,from_state,to_state,actor,details)
    VALUES(p_uid,p_email,nextrev,rev,l.state,p_to_state,actor,jsonb_build_object('allowlist_row',l.allowlist_row));
  IF p_to_state='revoked' THEN DELETE FROM public.kg_chart_users WHERE email=p_email;
  ELSIF l.state='revoked' THEN
    INSERT INTO public.kg_chart_users SELECT (jsonb_populate_record(NULL::public.kg_chart_users,l.allowlist_row)).*;
  END IF;
  IF p_to_state='active' THEN PERFORM kg_chart_ol1b_private.replace_grants(p_email,p_languages,p_topics,p_features); END IF;
  UPDATE public.kg_chart_access_profiles SET revision=nextrev,updated_at=clock_timestamp() WHERE email=p_email;
  UPDATE kg_chart_ol1b_private.learners SET state=p_to_state WHERE uid=p_uid;
  PERFORM kg_chart_ol1b_private.audit_grants(p_email,nextrev,'lifecycle_'||p_to_state);
  DELETE FROM kg_chart_ol1b_private.operation_context WHERE transaction_id=txid_current() AND email=p_email;
  RETURN jsonb_build_object('uid',p_uid,'revision',nextrev,'mode','restricted','state',p_to_state);
END $$;

DO $$ DECLARE t record; BEGIN
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='kg_chart_ol1b_private' AND c.relkind='r' LOOP
    EXECUTE format('ALTER TABLE kg_chart_ol1b_private.%I ENABLE ROW LEVEL SECURITY',t.relname);
    EXECUTE format('REVOKE ALL ON TABLE kg_chart_ol1b_private.%I FROM PUBLIC,anon,authenticated,service_role',t.relname);
  END LOOP;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA kg_chart_ol1b_private FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION kg_chart_ol1b_private.caller(),kg_chart_ol1b_private.is_legacy(),kg_chart_ol1b_private.verified_admin() TO authenticated;
REVOKE ALL ON FUNCTION public.kg_chart_u2_save_access_draft(text,text[],jsonb,text[],bigint),
  public.kg_chart_ol1b_review_learner(uuid,text),public.kg_chart_ol1b_publish_learner(uuid,text,text,text,bigint,text[],jsonb,text[]),
  public.kg_chart_ol1b_replace_grants(uuid,text,bigint,text[],jsonb,text[]),
  public.kg_chart_ol1b_learner_lifecycle(uuid,text,bigint,text,text[],jsonb,text[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_u2_save_access_draft(text,text[],jsonb,text[],bigint),
  public.kg_chart_ol1b_review_learner(uuid,text),public.kg_chart_ol1b_publish_learner(uuid,text,text,text,bigint,text[],jsonb,text[]),
  public.kg_chart_ol1b_replace_grants(uuid,text,bigint,text[],jsonb,text[]),
  public.kg_chart_ol1b_learner_lifecycle(uuid,text,bigint,text,text[],jsonb,text[]) TO authenticated;
DO $$ DECLARE r text; t record; f record; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    FOR t IN SELECT c.oid,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='kg_chart_ol1b_private' AND c.relkind='r' LOOP
      IF has_table_privilege(r,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_any_column_privilege(r,t.oid,'SELECT,INSERT,UPDATE,REFERENCES') THEN
        RAISE EXCEPTION 'Inherited private table privilege for % on %',r,t.relname USING ERRCODE='42501';
      END IF;
    END LOOP;
    FOR f IN SELECT p.oid,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='kg_chart_ol1b_private' LOOP
      IF has_function_privilege(r,f.oid,'EXECUTE') AND NOT
        (r='authenticated' AND f.proname IN ('caller','is_legacy','verified_admin')) THEN
        RAISE EXCEPTION 'Inherited private function privilege for % on %',r,f.proname USING ERRCODE='42501';
      END IF;
    END LOOP;
  END LOOP;
END $$;
COMMIT;
