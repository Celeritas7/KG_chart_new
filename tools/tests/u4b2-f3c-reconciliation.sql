-- F3C disposable PostgreSQL candidate. NEVER apply to hosted Supabase.
BEGIN;
DO $$ BEGIN
  IF current_database()<>'kg_u4b2_fixture' THEN RAISE EXCEPTION 'Disposable KG fixture required'; END IF;
END $$;

-- Historical email-only rows do not establish who owned an email at the
-- time they were written. The administrator must explicitly review outside
-- ownership evidence and an exact current manifest, not just choose an email.
CREATE TABLE kg_u4b2b_test_private.f3c_reconciliations (
  owner_id uuid PRIMARY KEY REFERENCES kg_u4b2b_test_private.f3a_enrollment(owner_id)
    DEFERRABLE INITIALLY DEFERRED,
  email text UNIQUE NOT NULL,
  actor_id uuid NOT NULL,
  evidence_ref text NOT NULL CHECK(length(evidence_ref) BETWEEN 1 AND 500),
  manifest jsonb NOT NULL CHECK(jsonb_typeof(manifest)='object'),
  manifest_digest text NOT NULL CHECK(manifest_digest ~ '^[0-9a-f]{64}$'),
  prior_profile jsonb,
  prior_grants jsonb NOT NULL,
  prior_revision bigint NOT NULL CHECK(prior_revision>=0),
  revision_floor bigint NOT NULL CHECK(revision_floor>=greatest(prior_revision,1)),
  revision bigint NOT NULL CHECK(revision=revision_floor+1),
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  transaction_id bigint NOT NULL DEFAULT txid_current()
);
CREATE TABLE kg_u4b2b_test_private.f3c_held_sessions (
  session_id uuid PRIMARY KEY REFERENCES public.kg_chart_quiz_sessions(id) ON DELETE RESTRICT,
  owner_id uuid NOT NULL REFERENCES kg_u4b2b_test_private.f3c_reconciliations(owner_id),
  expected_answers integer NOT NULL,
  observed_answers bigint NOT NULL,
  held_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(expected_answers>0 AND observed_answers<>expected_answers)
);
ALTER TABLE kg_u4b2b_test_private.f3c_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE kg_u4b2b_test_private.f3c_held_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON kg_u4b2b_test_private.f3c_reconciliations,kg_u4b2b_test_private.f3c_held_sessions
  FROM PUBLIC,anon,authenticated,service_role;

-- Shared statement fence for every record source in the historical review.
-- Lifecycle/adoption takes the exclusive gate before inspecting records.
-- Existing definer RPCs already take the gate; direct legacy DML now does too.
CREATE FUNCTION kg_u4b2b_test_private.f3c_history_gate()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM kg_u4b2b_test_private.f2d_lock_shared();
  RETURN NULL;
END $$;
DO $$
DECLARE t regclass;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'public.kg_chart_access_profiles'::regclass,
    'public.kg_chart_access_draft_audit'::regclass,
    'public.kg_chart_access_languages'::regclass,
    'public.kg_chart_access_topics'::regclass,
    'public.kg_chart_access_features'::regclass,
    'public.kg_chart_quiz_sessions'::regclass,
    'public.kg_chart_quiz_answers'::regclass,
    'public.kg_chart_user_ratings'::regclass,
    'public.kg_chart_topic_completions'::regclass,
    'public.kg_chart_user_levels'::regclass,
    'public.kg_chart_topic_unlocks'::regclass,
    'public.kg_chart_progress_resets'::regclass,
    'public.kg_chart_flags'::regclass,
    'public.kg_chart_pronunciation_attempts'::regclass,
    'public.kg_chart_user_prefs'::regclass,
    'kg_u4b2b_test_private.f2c_versions'::regclass,
    'kg_u4b2b_test_private.f2c_receipts'::regclass,
    'kg_u4b2b_test_private.f2d3b2_colour_receipts'::regclass,
    'kg_u4b2b_test_private.f2d3c_mcq_receipts'::regclass,
    'kg_u4b2b_test_private.f2d3d1_flag_receipts'::regclass,
    'kg_u4b2b_test_private.f2d3d2_pronunciation_tickets'::regclass,
    'kg_u4b2b_test_private.f2d3d3_pref_versions'::regclass,
    'kg_u4b2b_test_private.f2d3d3_pref_receipts'::regclass,
    'kg_u4b2b_test_private.f2e2b_path_evidence'::regclass,
    'kg_u4b2b_test_private.f2e2b_completion_events'::regclass,
    'kg_u4b2b_test_private.f2d3e2_admin_events'::regclass
  ] LOOP
    EXECUTE format('CREATE TRIGGER f3c_history_gate BEFORE INSERT OR UPDATE OR DELETE ON %s FOR EACH STATEMENT EXECUTE FUNCTION kg_u4b2b_test_private.f3c_history_gate()',t);
  END LOOP;
END $$;

-- SECURITY INVOKER intentionally distinguishes a raw authenticated
-- statement from the existing reviewed SECURITY DEFINER mutation protocols.
-- Recheck after a statement waits on the gate; its earlier RLS snapshot may
-- have been legacy. At repeatable-read the physical gate update fences it.
CREATE FUNCTION kg_u4b2b_test_private.f3c_direct_legacy_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  IF current_user='authenticated' AND public.kg_chart_u3b2_is_legacy() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F3C current legacy admission required for direct write' USING ERRCODE='42501';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
DO $$
DECLARE t regclass;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'public.kg_chart_quiz_sessions'::regclass,
    'public.kg_chart_quiz_answers'::regclass,
    'public.kg_chart_user_ratings'::regclass,
    'public.kg_chart_topic_completions'::regclass,
    'public.kg_chart_user_levels'::regclass,
    'public.kg_chart_flags'::regclass,
    'public.kg_chart_user_prefs'::regclass
  ] LOOP
    EXECUTE format('CREATE TRIGGER f3c_direct_legacy_guard BEFORE INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3c_direct_legacy_guard()',t);
  END LOOP;
END $$;

-- The manifest contains counts and SHA256 digests, not raw learner payloads.
-- Predicates and relation names below are fixed source, never caller SQL.
-- Canonical UTC representation preserves microsecond timestamp identity.
CREATE FUNCTION kg_u4b2b_test_private.f3c_manifest(p_owner uuid,p_email text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE src record; part jsonb; sources jsonb:='{}'; mode_id text; rev bigint;
  floor_id bigint; partial_n bigint; blockers jsonb:='[]'; review jsonb;
BEGIN
  FOR src IN SELECT * FROM (VALUES
      ('auth_identity','auth.users'::regclass,'x.id=$1 OR lower(x.email)=$2'),
      ('allowlist','public.kg_chart_users'::regclass,'x.email=$2'),
      ('anchor','kg_u4b2b_test_private.f3b_profile_anchor'::regclass,'x.email=$2'),
      ('binding','kg_u4b2b_test_private.f3a_enrollment'::regclass,'x.owner_id=$1 OR x.email=$2'),
      ('profile','public.kg_chart_access_profiles'::regclass,'x.email=$2'),
      ('access_audit','public.kg_chart_access_draft_audit'::regclass,'x.email=$2'),
      ('languages','public.kg_chart_access_languages'::regclass,'x.email=$2'),
      ('topics','public.kg_chart_access_topics'::regclass,'x.email=$2'),
      ('features','public.kg_chart_access_features'::regclass,'x.email=$2'),
      ('sessions','public.kg_chart_quiz_sessions'::regclass,'x.user_id=$1'),
      ('answers','public.kg_chart_quiz_answers'::regclass,'EXISTS(SELECT 1 FROM public.kg_chart_quiz_sessions q WHERE q.id=x.session_id AND q.user_id=$1)'),
      ('ratings','public.kg_chart_user_ratings'::regclass,'x.user_id=$1'),
      ('completions','public.kg_chart_topic_completions'::regclass,'x.user_id=$1'),
      ('levels','public.kg_chart_user_levels'::regclass,'x.email=$2'),
      ('unlocks','public.kg_chart_topic_unlocks'::regclass,'x.email=$2'),
      ('resets','public.kg_chart_progress_resets'::regclass,'x.email=$2'),
      ('flags','public.kg_chart_flags'::regclass,'x.reporter_id=$1'),
      ('attempts','public.kg_chart_pronunciation_attempts'::regclass,'x.user_id=$1'),
      ('prefs','public.kg_chart_user_prefs'::regclass,'x.user_id=$1'),
      ('versions','kg_u4b2b_test_private.f2c_versions'::regclass,'x.owner_id=$1'),
      ('progress_receipts','kg_u4b2b_test_private.f2c_receipts'::regclass,'x.owner_id=$1'),
      ('colour_receipts','kg_u4b2b_test_private.f2d3b2_colour_receipts'::regclass,'EXISTS(SELECT 1 FROM public.kg_chart_quiz_sessions q WHERE q.id=x.session_id AND q.user_id=$1)'),
      ('mcq_receipts','kg_u4b2b_test_private.f2d3c_mcq_receipts'::regclass,'x.user_id=$1 OR EXISTS(SELECT 1 FROM public.kg_chart_quiz_sessions q WHERE q.id=x.session_id AND q.user_id=$1)'),
      ('flag_receipts','kg_u4b2b_test_private.f2d3d1_flag_receipts'::regclass,'x.reporter_id=$1'),
      ('tickets','kg_u4b2b_test_private.f2d3d2_pronunciation_tickets'::regclass,'x.owner_id=$1 OR x.owner_email=$2'),
      ('pref_versions','kg_u4b2b_test_private.f2d3d3_pref_versions'::regclass,'x.owner_id=$1'),
      ('pref_receipts','kg_u4b2b_test_private.f2d3d3_pref_receipts'::regclass,'x.owner_id=$1'),
      ('path_evidence','kg_u4b2b_test_private.f2e2b_path_evidence'::regclass,'x.owner_id=$1 OR EXISTS(SELECT 1 FROM public.kg_chart_quiz_sessions q WHERE q.id=x.session_id AND q.user_id=$1)'),
      ('completion_events','kg_u4b2b_test_private.f2e2b_completion_events'::regclass,'x.owner_id=$1'),
      ('admin_events','kg_u4b2b_test_private.f2d3e2_admin_events'::regclass,'EXISTS(SELECT 1 FROM jsonb_array_elements(x.results) e WHERE e->>''owner_id''=$1::text)'),
      ('lifecycle','kg_u4b2b_test_private.f3b_lifecycle'::regclass,'x.owner_id=$1'),
      ('lifecycle_audit','kg_u4b2b_test_private.f3b_lifecycle_audit'::regclass,'x.owner_id=$1 OR x.email=$2')
  ) AS v(name,relation,predicate) LOOP
    EXECUTE format('SELECT jsonb_build_object(''count'',count(*),''digest'',encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text)::text,''[]''),''UTF8'')),''hex'')) FROM %s x WHERE %s',
      src.relation,src.predicate) INTO part USING p_owner,p_email;
    sources:=sources||jsonb_build_object(src.name,part);
  END LOOP;
  SELECT mode,revision INTO mode_id,rev FROM public.kg_chart_access_profiles WHERE email=p_email;
  -- Revision floor includes only values actually recorded as permission
  -- revisions; independent record versions, sequence IDs and epochs are
  -- NOT permission revisions. Unknown capture revisions remain unknown.
  SELECT greatest(1,coalesce(rev,0),
    coalesce((SELECT max(revision) FROM public.kg_chart_access_draft_audit WHERE email=p_email),0),
    coalesce((SELECT max(revision) FROM kg_u4b2b_test_private.f2d3d2_pronunciation_tickets WHERE owner_id=p_owner),0),
    coalesce((SELECT max(permission_revision) FROM kg_u4b2b_test_private.f2d3d3_pref_receipts WHERE owner_id=p_owner),0),
    coalesce((SELECT max(capture_revision) FROM kg_u4b2b_test_private.f2e2b_path_evidence WHERE owner_id=p_owner),0),
    coalesce((SELECT max(permission_revision) FROM kg_u4b2b_test_private.f2e2b_completion_events WHERE owner_id=p_owner),0),
    coalesce((SELECT max(greatest((e->>'previous_revision')::bigint,(e->>'permission_revision')::bigint))
      FROM kg_u4b2b_test_private.f2d3e2_admin_events a CROSS JOIN LATERAL jsonb_array_elements(a.results) e
      WHERE e->>'owner_id'=p_owner::text),0),
    coalesce((SELECT max(revision) FROM kg_u4b2b_test_private.f3b_lifecycle_audit WHERE owner_id=p_owner OR email=p_email),0))
    INTO floor_id;
  SELECT count(*) INTO partial_n FROM public.kg_chart_quiz_sessions q
    WHERE q.user_id=p_owner AND q.quiz_type<>'colour_phrase' AND q.total_questions>0
    AND (SELECT count(*) FROM public.kg_chart_quiz_answers a WHERE a.session_id=q.id)<>q.total_questions;
  IF EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2d3d2_pronunciation_tickets t
    WHERE (t.owner_id=p_owner OR t.owner_email=p_email)
      AND (t.owner_id IS DISTINCT FROM p_owner OR t.owner_email IS DISTINCT FROM p_email)) THEN
    blockers:=blockers||jsonb_build_array('conflicting_uid_email_ticket');
  END IF;
  IF EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2d3c_mcq_receipts m
      JOIN public.kg_chart_quiz_sessions q ON q.id=m.session_id
      WHERE (m.user_id=p_owner OR q.user_id=p_owner) AND m.user_id<>q.user_id)
    OR EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2e2b_path_evidence e
      JOIN public.kg_chart_quiz_sessions q ON q.id=e.session_id
      WHERE (e.owner_id=p_owner OR q.user_id=p_owner) AND e.owner_id<>q.user_id) THEN
    blockers:=blockers||jsonb_build_array('conflicting_quiz_owner');
  END IF;
  -- An absent or regressed version/tombstone cannot be invented from an
  -- arbitrary current row. Report it as a blocker, not an adoption.
  IF EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2c_receipts a
    LEFT JOIN kg_u4b2b_test_private.f2c_versions v ON v.owner_id=a.owner_id
      AND v.kind=CASE WHEN a.request->>'operation' IN ('rating_upsert','rating_delete') THEN 'rating'
                      WHEN a.request->>'operation'='completion_upsert' THEN 'completion' END
      AND v.language_code=a.request->>'language_code' AND v.target=a.request->>'target'
    WHERE a.owner_id=p_owner AND (v.version IS NULL OR v.version<a.event_version))
    OR EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2d3d3_pref_receipts a
      LEFT JOIN kg_u4b2b_test_private.f2d3d3_pref_versions v ON v.owner_id=a.owner_id
      WHERE a.owner_id=p_owner AND (v.version IS NULL OR v.version<a.event_version))
    OR EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2e2b_completion_events a
      LEFT JOIN kg_u4b2b_test_private.f2c_receipts c ON c.owner_id=a.owner_id AND c.event_id=a.event_id
      WHERE a.owner_id=p_owner AND (c.event_id IS NULL OR c.request->>'operation' IS DISTINCT FROM 'completion_upsert')) THEN
    blockers:=blockers||jsonb_build_array('incomplete_receipt_version_chain');
  END IF;
  review:=jsonb_build_object('owner_id',p_owner,'email',p_email,
    'prior_mode',coalesce(mode_id,'legacy_without_profile'),'prior_revision',coalesce(rev,0),
    'observed_revision_floor',floor_id,'partial_quiz_count',partial_n,'sources',sources,'blockers',blockers);
  RETURN review||jsonb_build_object('digest',encode(sha256(convert_to(review::text,'UTF8')),'hex'));
END $$;

CREATE FUNCTION kg_u4b2b_test_private.f3c_check_review_target(p_owner uuid,p_email text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F3C verified administrator required' USING ERRCODE='42501';
  END IF;
  IF p_owner IS NULL OR p_email IS NULL OR length(p_email)>254
    OR p_email<>lower(btrim(p_email)) OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'F3C explicit normalized UID/email required' USING ERRCODE='22023';
  END IF;
  -- Review/apply must see committed history after acquiring the gate.
  -- Unlike lifecycle-only DML, a history writer need not update the gate
  -- tuple. Refuse old transaction snapshots rather than trusting them.
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION 'F3C historical review requires READ COMMITTED' USING ERRCODE='40001';
  END IF;
  IF EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment WHERE owner_id=p_owner OR email=p_email) THEN
    RAISE EXCEPTION 'F3C already bound; use the existing lifecycle' USING ERRCODE='23505';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=p_owner AND lower(u.email)=p_email AND u.email_confirmed_at IS NOT NULL AND k.role='operator')
    OR (SELECT count(*) FROM auth.users u WHERE lower(u.email)=p_email)<>1 THEN
    RAISE EXCEPTION 'F3C unique confirmed historical operator required' USING ERRCODE='42501';
  END IF;
END $$;

CREATE FUNCTION public.kg_chart_f3c_review_history(p_owner_id uuid,p_email text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM kg_u4b2b_test_private.f3c_check_review_target(p_owner_id,p_email);
  PERFORM 1 FROM kg_u4b2b_test_private.f2d_authorization_gate WHERE singleton FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'F3C authorization gate unavailable' USING ERRCODE='42501'; END IF;
  PERFORM kg_u4b2b_test_private.f3c_check_review_target(p_owner_id,p_email);
  RETURN kg_u4b2b_test_private.f3c_manifest(p_owner_id,p_email);
END $$;

-- One-way conversion is allowed ONLY for the staged exact reconciliation
-- intent. No legacy widening, identity transfer, deletion or revision reset.
CREATE OR REPLACE FUNCTION kg_u4b2b_test_private.f3a_profile_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'F3C profile deletion refused' USING ERRCODE='42501';
  END IF;
  IF TG_OP='UPDATE' THEN
    IF NEW.email IS DISTINCT FROM OLD.email OR NEW.revision<OLD.revision THEN
      RAISE EXCEPTION 'F3C profile identity or revision regression refused' USING ERRCODE='42501';
    END IF;
    IF NEW.mode IS DISTINCT FROM OLD.mode AND NOT (
      OLD.mode='legacy' AND NEW.mode='restricted' AND EXISTS(
        SELECT 1 FROM kg_u4b2b_test_private.f3c_reconciliations c
        JOIN kg_u4b2b_test_private.f3a_enrollment e ON e.owner_id=c.owner_id AND e.email=c.email
        WHERE c.email=OLD.email AND NOT e.ready AND c.actor_id=auth.uid()
          AND c.transaction_id=txid_current() AND c.prior_revision=OLD.revision
          AND NEW.revision=c.revision_floor)) THEN
      RAISE EXCEPTION 'F3C explicit one-way reconciliation required' USING ERRCODE='42501';
    END IF;
  END IF;
  IF TG_OP='INSERT' AND (NOT EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email=NEW.email)
    OR (NEW.mode<>'restricted' AND EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment WHERE email=NEW.email))) THEN
    RAISE EXCEPTION 'F3C invalid profile admission' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION kg_u4b2b_test_private.f3c_reconciliation_complete()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
    JOIN kg_u4b2b_test_private.f3b_lifecycle l ON l.owner_id=e.owner_id
    JOIN public.kg_chart_access_profiles p ON p.email=e.email
    JOIN public.kg_chart_access_draft_audit a ON a.email=e.email AND a.revision=NEW.revision
    WHERE e.owner_id=NEW.owner_id AND e.email=NEW.email AND e.ready AND l.state='active'
      AND e.enrolled_by=NEW.actor_id AND p.mode='restricted' AND p.revision>=NEW.revision
      AND a.changed_by=NEW.actor_id)
    OR (SELECT count(*) FROM kg_u4b2b_test_private.f3c_held_sessions h WHERE h.owner_id=NEW.owner_id)
      IS DISTINCT FROM (NEW.manifest->>'partial_quiz_count')::bigint THEN
    RAISE EXCEPTION 'F3C incomplete reconciliation cannot commit' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER f3c_complete AFTER INSERT ON kg_u4b2b_test_private.f3c_reconciliations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3c_reconciliation_complete();

CREATE FUNCTION public.kg_chart_f3c_reconcile_history(
  p_owner_id uuid,p_email text,p_digest text,p_evidence_ref text,p_reviewed_floor bigint,
  p_languages text[],p_topics jsonb,p_features text[]
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE actor uuid:=auth.uid(); review jsonb; prior_rev bigint; prior jsonb; grants jsonb; result jsonb;
BEGIN
  PERFORM kg_u4b2b_test_private.f3c_check_review_target(p_owner_id,p_email);
  IF p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$'
    OR p_evidence_ref IS NULL OR length(p_evidence_ref)>500 OR btrim(p_evidence_ref)=''
    OR p_evidence_ref<>btrim(p_evidence_ref)
    OR p_reviewed_floor IS NULL OR p_reviewed_floor<1 OR p_reviewed_floor>=9223372036854775807
    OR p_languages IS NULL OR p_features IS NULL
    OR coalesce(array_ndims(p_languages),1)<>1 OR coalesce(array_ndims(p_features),1)<>1
    OR jsonb_typeof(p_topics) IS DISTINCT FROM 'array'
    OR cardinality(p_languages)>100 OR cardinality(p_features)>100 THEN
    RAISE EXCEPTION 'F3C explicit bounded reviewed reconciliation required' USING ERRCODE='22023';
  END IF;
  IF jsonb_array_length(p_topics)>2000
    OR octet_length(jsonb_build_array(p_languages,p_topics,p_features)::text)>262144
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_topics) i WHERE jsonb_typeof(i) IS DISTINCT FROM 'object') THEN
    RAISE EXCEPTION 'F3C invalid grant selection' USING ERRCODE='22023';
  END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_topics) i
    WHERE i-ARRAY['language_code','topic_id']::text[]<>'{}'::jsonb) THEN
    RAISE EXCEPTION 'F3C unknown grant fields' USING ERRCODE='22023';
  END IF;
  UPDATE kg_u4b2b_test_private.f2d_authorization_gate SET epoch=epoch WHERE singleton;
  IF NOT FOUND THEN RAISE EXCEPTION 'F3C authorization gate unavailable' USING ERRCODE='42501'; END IF;
  PERFORM kg_u4b2b_test_private.f3c_check_review_target(p_owner_id,p_email);
  review:=kg_u4b2b_test_private.f3c_manifest(p_owner_id,p_email);
  IF review->>'digest' IS DISTINCT FROM p_digest THEN
    RAISE EXCEPTION 'F3C history changed; review again' USING ERRCODE='40001';
  END IF;
  IF review->'blockers'<>'[]'::jsonb THEN
    RAISE EXCEPTION 'F3C conflicting history must remain held' USING ERRCODE='42501';
  END IF;
  IF p_reviewed_floor<(review->>'observed_revision_floor')::bigint THEN
    RAISE EXCEPTION 'F3C reviewed revision floor would regress history' USING ERRCODE='40001';
  END IF;
  prior_rev:=(review->>'prior_revision')::bigint;
  SELECT to_jsonb(p) INTO prior FROM public.kg_chart_access_profiles p WHERE email=p_email FOR UPDATE;
  SELECT jsonb_build_object(
    'languages',coalesce((SELECT jsonb_agg(to_jsonb(g) ORDER BY language_code) FROM public.kg_chart_access_languages g WHERE email=p_email),'[]'),
    'topics',coalesce((SELECT jsonb_agg(to_jsonb(g) ORDER BY language_code,topic_id) FROM public.kg_chart_access_topics g WHERE email=p_email),'[]'),
    'features',coalesce((SELECT jsonb_agg(to_jsonb(g) ORDER BY feature_key) FROM public.kg_chart_access_features g WHERE email=p_email),'[]'))
    INTO grants;
  -- Staging an F3A binding denies access until complete even though the
  -- historical allowlist already exists. The F3B initialization trigger
  -- creates the matching durable lifecycle state.
  INSERT INTO kg_u4b2b_test_private.f3a_enrollment(owner_id,email,enrolled_by)
    VALUES(p_owner_id,p_email,actor);
  INSERT INTO kg_u4b2b_test_private.f3c_reconciliations
    (owner_id,email,actor_id,evidence_ref,manifest,manifest_digest,prior_profile,prior_grants,prior_revision,revision_floor,revision)
    VALUES(p_owner_id,p_email,actor,p_evidence_ref,review,p_digest,prior,grants,prior_rev,p_reviewed_floor,p_reviewed_floor+1);
  INSERT INTO kg_u4b2b_test_private.f3c_held_sessions(session_id,owner_id,expected_answers,observed_answers)
    SELECT q.id,q.user_id,q.total_questions,(SELECT count(*) FROM public.kg_chart_quiz_answers a WHERE a.session_id=q.id)
    FROM public.kg_chart_quiz_sessions q
    WHERE q.user_id=p_owner_id AND q.quiz_type<>'colour_phrase' AND q.total_questions>0
      AND (SELECT count(*) FROM public.kg_chart_quiz_answers a WHERE a.session_id=q.id)<>q.total_questions;
  IF prior IS NULL THEN
    INSERT INTO public.kg_chart_access_profiles(email,mode,revision) VALUES(p_email,'restricted',p_reviewed_floor);
  ELSE
    UPDATE public.kg_chart_access_profiles SET mode='restricted',revision=p_reviewed_floor,updated_at=now()
      WHERE email=p_email AND revision=prior_rev;
    IF NOT FOUND THEN RAISE EXCEPTION 'F3C profile changed' USING ERRCODE='40001'; END IF;
  END IF;
  result:=kg_u4b2b_test_private.f2_replace_grants(p_email,p_languages,p_topics,p_features,p_reviewed_floor,'restricted');
  UPDATE kg_u4b2b_test_private.f3a_enrollment SET ready=true WHERE owner_id=p_owner_id;
  RETURN result||jsonb_build_object('owner_id',p_owner_id,'actor_id',actor,'prior_revision',prior_rev,
    'revision_floor',p_reviewed_floor,'manifest_digest',p_digest,'partial_quiz_count',review->'partial_quiz_count');
END $$;

-- Close first-time enrollment for any orphaned historical evidence not
-- covered by the older F3A list. Keep the original endpoint's complete
-- validation and publication intact as a private internal function.
ALTER FUNCTION public.kg_chart_f3a_enroll_restricted(uuid,text,text[],jsonb,text[])
  RENAME TO kg_chart_f3c_enroll_internal;
REVOKE ALL ON FUNCTION public.kg_chart_f3c_enroll_internal(uuid,text,text[],jsonb,text[])
  FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.kg_chart_f3a_enroll_restricted(
  p_owner_id uuid,p_email text,p_languages text[],p_topics jsonb,p_features text[]
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE manifest jsonb;
BEGIN
  IF public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F3C verified administrator required' USING ERRCODE='42501';
  END IF;
  UPDATE kg_u4b2b_test_private.f2d_authorization_gate SET epoch=epoch WHERE singleton;
  IF NOT FOUND OR public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F3C administrator unavailable' USING ERRCODE='42501';
  END IF;
  IF p_owner_id IS NOT NULL AND p_email IS NOT NULL AND length(p_email)<=254
    AND p_email=lower(btrim(p_email)) AND p_email ~ '^[^[:space:]@]+@[^[:space:]@]+$'
    AND NOT EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email=p_email)
    AND NOT EXISTS(SELECT 1 FROM public.kg_chart_access_profiles WHERE email=p_email)
    AND NOT EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment WHERE owner_id=p_owner_id OR email=p_email) THEN
    manifest:=kg_u4b2b_test_private.f3c_manifest(p_owner_id,p_email);
    IF EXISTS(SELECT 1 FROM jsonb_each(manifest->'sources') x WHERE x.key<>'auth_identity'
      AND (x.value->>'count')::bigint>0) THEN
      RAISE EXCEPTION 'F3C orphan historical state requires ownership reconciliation' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN public.kg_chart_f3c_enroll_internal(p_owner_id,p_email,p_languages,p_topics,p_features);
END $$;

-- Old partials are preserved byte-for-byte. Even an otherwise permitted
-- fresh-revision save cannot fill a missing answer or overwrite the parent.
CREATE FUNCTION kg_u4b2b_test_private.f3c_hold_quiz()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE old_id uuid; new_id uuid;
BEGIN
  IF TG_TABLE_NAME='kg_chart_quiz_sessions' THEN
    IF TG_OP<>'INSERT' THEN old_id:=OLD.id; END IF;
    IF TG_OP<>'DELETE' THEN new_id:=NEW.id; END IF;
  ELSE
    IF TG_OP<>'INSERT' THEN old_id:=OLD.session_id; END IF;
    IF TG_OP<>'DELETE' THEN new_id:=NEW.session_id; END IF;
  END IF;
  IF EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f3c_held_sessions WHERE session_id IN (old_id,new_id)) THEN
    RAISE EXCEPTION 'F3C historical partial held; retain original recovery' USING ERRCODE='42501';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER f3c_hold_quiz BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_quiz_sessions
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3c_hold_quiz();
CREATE TRIGGER f3c_hold_quiz BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_quiz_answers
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3c_hold_quiz();

-- Receipt evidence cannot be destroyed by lifecycle operations, cascades,
-- or direct maintenance shortcuts. Preserve independent tombstone versions.
DO $$
DECLARE t regclass;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'kg_u4b2b_test_private.f2c_receipts'::regclass,
    'kg_u4b2b_test_private.f2d3b2_colour_receipts'::regclass,
    'kg_u4b2b_test_private.f2d3c_mcq_receipts'::regclass,
    'kg_u4b2b_test_private.f2d3d1_flag_receipts'::regclass,
    'kg_u4b2b_test_private.f2d3d3_pref_receipts'::regclass,
    'kg_u4b2b_test_private.f2e2b_path_evidence'::regclass,
    'kg_u4b2b_test_private.f2e2b_completion_events'::regclass,
    'kg_u4b2b_test_private.f2d3e2_admin_events'::regclass,
    'kg_u4b2b_test_private.f2d3e1_global_audit'::regclass,
    'kg_u4b2b_test_private.f3c_reconciliations'::regclass,
    'kg_u4b2b_test_private.f3c_held_sessions'::regclass
  ] LOOP
    EXECUTE format('CREATE TRIGGER f3c_retain_receipt BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3b_immutable()',t);
    EXECUTE format('CREATE TRIGGER f3c_no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION kg_u4b2b_test_private.f2d_no_truncate()',t);
  END LOOP;
END $$;
CREATE FUNCTION kg_u4b2b_test_private.f3c_version_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'F3C version tombstone retained' USING ERRCODE='42501'; END IF;
  IF NEW.version<OLD.version OR (to_jsonb(NEW)-'version') IS DISTINCT FROM (to_jsonb(OLD)-'version') THEN
    RAISE EXCEPTION 'F3C version identity or regression refused' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
DO $$
DECLARE t regclass;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'kg_u4b2b_test_private.f2c_versions'::regclass,
    'kg_u4b2b_test_private.f2d3d3_pref_versions'::regclass
  ] LOOP
    EXECUTE format('CREATE TRIGGER f3c_retain_version BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3c_version_guard()',t);
    EXECUTE format('CREATE TRIGGER f3c_no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION kg_u4b2b_test_private.f2d_no_truncate()',t);
  END LOOP;
END $$;
CREATE FUNCTION kg_u4b2b_test_private.f3c_ticket_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'F3C pronunciation reservation retained' USING ERRCODE='42501'; END IF;
  IF OLD.state<>'running' OR NEW.state NOT IN ('saved','failed','no_speech')
    OR (to_jsonb(NEW)-'state') IS DISTINCT FROM (to_jsonb(OLD)-'state') THEN
    RAISE EXCEPTION 'F3C immutable reservation provenance' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER f3c_retain_ticket BEFORE UPDATE OR DELETE ON kg_u4b2b_test_private.f2d3d2_pronunciation_tickets
  FOR EACH ROW EXECUTE FUNCTION kg_u4b2b_test_private.f3c_ticket_guard();
CREATE TRIGGER f3c_no_truncate BEFORE TRUNCATE ON kg_u4b2b_test_private.f2d3d2_pronunciation_tickets
  FOR EACH STATEMENT EXECUTE FUNCTION kg_u4b2b_test_private.f2d_no_truncate();

-- A separately named read-only proof is NOT a mutation receipt or current
-- state. It checks the current owner/revision/scope, then compares the
-- original revision and exact typed request against existing proof.
-- Families lacking sufficient original revision/payload proof stay held.
CREATE FUNCTION public.kg_chart_f3c_historical_receipt(
  p_owner_id uuid,p_current_revision bigint,p_capture_revision bigint,p_kind text,p_event_id uuid,p_request jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE uid uuid; matched boolean:=false; version_id bigint; outcome text;
  expected bigint; lang text; topic text; reset_id timestamptz; evidence_id timestamptz; req jsonb;
BEGIN
  uid:=kg_u4b2b_test_private.f2d3d3_lock_owner(p_current_revision,p_owner_id);
  IF NOT EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
    JOIN kg_u4b2b_test_private.f3b_lifecycle l ON l.owner_id=e.owner_id
    WHERE e.owner_id=uid AND e.ready AND l.state='active') THEN
    RAISE EXCEPTION 'F3C verified managed owner required' USING ERRCODE='42501';
  END IF;
  IF p_event_id IS NULL OR p_capture_revision IS NULL OR p_capture_revision<1
    OR p_capture_revision>=p_current_revision OR p_kind IS NULL
    OR p_kind NOT IN ('preference','completion','pronunciation','rating','flag','quiz')
    OR jsonb_typeof(p_request) IS DISTINCT FROM 'object' OR octet_length(p_request::text)>65536 THEN
    RAISE EXCEPTION 'F3C original historical request required' USING ERRCODE='22023';
  END IF;
  IF p_kind='preference' THEN
    IF p_request-ARRAY['expected_version','patch']<>'{}'::jsonb
      OR jsonb_typeof(p_request->'expected_version') IS DISTINCT FROM 'number'
      OR jsonb_typeof(p_request->'patch') IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'F3C invalid preference request' USING ERRCODE='22023';
    END IF;
    expected:=(p_request->>'expected_version')::bigint;
    IF expected<0 OR expected=9223372036854775807 OR p_request->'patch'='{}'::jsonb
      OR (p_request->'patch')-ARRAY['audio_voice','audio_muted','typing_best']<>'{}'::jsonb THEN
      RAISE EXCEPTION 'F3C invalid preference fields' USING ERRCODE='22023';
    END IF;
    IF p_request->'patch' ? 'typing_best' THEN
      IF jsonb_typeof(p_request->'patch'->'typing_best') IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'F3C invalid typing request' USING ERRCODE='22023';
      END IF;
      IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_request->'patch'->'typing_best') k
        WHERE kg_u4b2b_test_private.f2d3d3_typing_scope(k) IS DISTINCT FROM true) THEN
        RAISE EXCEPTION 'F3C denied current typing scope' USING ERRCODE='42501';
      END IF;
    END IF;
    SELECT event_version INTO version_id FROM kg_u4b2b_test_private.f2d3d3_pref_receipts
      WHERE event_id=p_event_id AND owner_id=uid AND permission_revision=p_capture_revision
        AND event_version=expected+1 AND request_hash=sha256(convert_to(jsonb_build_object(
          'version',1,'expected_version',expected,'patch',p_request->'patch')::text,'UTF8'));
    matched:=FOUND;
  ELSIF p_kind='completion' THEN
    IF p_request-ARRAY['expected_version','language_code','topic_id','reset_at','evidence_at']<>'{}'::jsonb
      OR NOT (p_request ?& ARRAY['expected_version','language_code','topic_id','reset_at','evidence_at'])
      OR jsonb_typeof(p_request->'expected_version') IS DISTINCT FROM 'number'
      OR jsonb_typeof(p_request->'language_code') IS DISTINCT FROM 'string'
      OR jsonb_typeof(p_request->'topic_id') IS DISTINCT FROM 'string'
      OR jsonb_typeof(p_request->'reset_at') NOT IN ('string','null')
      OR jsonb_typeof(p_request->'evidence_at') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'F3C invalid completion request' USING ERRCODE='22023';
    END IF;
    expected:=(p_request->>'expected_version')::bigint;
    lang:=p_request->>'language_code'; topic:=p_request->>'topic_id';
    reset_id:=(p_request->>'reset_at')::timestamptz; evidence_id:=(p_request->>'evidence_at')::timestamptz;
    IF expected<0 OR expected=9223372036854775807 OR NOT isfinite(evidence_id)
      OR (reset_id IS NOT NULL AND (NOT isfinite(reset_id) OR evidence_id<=reset_id)) THEN
      RAISE EXCEPTION 'F3C invalid completion chronology' USING ERRCODE='22023';
    END IF;
    PERFORM kg_u4b2b_test_private.f2c_lock_scope(p_current_revision,'completion',lang,NULL,topic);
    req:=jsonb_build_object('operation','completion_upsert','language_code',lang,'target',topic,
      'expected_version',expected,'rating',NULL,'last_reviewed_at',NULL,'updated_at',NULL,'completed_at',evidence_id);
    SELECT c.event_version INTO version_id FROM kg_u4b2b_test_private.f2e2b_completion_events e
      JOIN kg_u4b2b_test_private.f2c_receipts c ON c.owner_id=e.owner_id AND c.event_id=e.event_id
      WHERE e.owner_id=uid AND e.event_id=p_event_id AND e.permission_revision=p_capture_revision
        AND e.reset_at IS NOT DISTINCT FROM reset_id AND e.evidence_at=evidence_id
        AND c.request=req AND c.event_version=expected+1;
    matched:=FOUND;
  ELSIF p_kind='pronunciation' THEN
    IF p_request-ARRAY['language_code','reference_text','vocabulary_id','sentence_id','source','audio_sha256']<>'{}'::jsonb
      OR NOT (p_request ?& ARRAY['language_code','reference_text','vocabulary_id','sentence_id','source','audio_sha256']) THEN
      RAISE EXCEPTION 'F3C invalid pronunciation request' USING ERRCODE='22023';
    END IF;
    IF public.kg_chart_u3b2_can_pronounce(p_request->>'language_code',p_request->>'reference_text',
      (p_request->>'vocabulary_id')::uuid,(p_request->>'sentence_id')::uuid,p_request->>'source') IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'F3C denied current pronunciation scope' USING ERRCODE='42501';
    END IF;
    SELECT t.state INTO outcome FROM kg_u4b2b_test_private.f2d3d2_pronunciation_tickets t
      JOIN kg_u4b2b_test_private.f3a_enrollment e ON e.owner_id=t.owner_id AND e.email=t.owner_email
      WHERE t.owner_id=uid AND t.request_id=p_event_id AND t.revision=p_capture_revision
        AND t.language_code=p_request->>'language_code' AND t.reference_text=p_request->>'reference_text'
        AND t.vocabulary_id IS NOT DISTINCT FROM (p_request->>'vocabulary_id')::uuid
        AND t.sentence_id IS NOT DISTINCT FROM (p_request->>'sentence_id')::uuid
        AND t.source=p_request->>'source' AND t.audio_sha256=p_request->>'audio_sha256'
        AND t.state IN ('saved','failed','no_speech')
        AND (t.state<>'saved' OR EXISTS(SELECT 1 FROM public.kg_chart_pronunciation_attempts a
          WHERE a.id=t.request_id AND a.user_id=t.owner_id));
    matched:=FOUND;
  END IF;
  -- Never expose a foreign event, historical payload, provider result or
  -- current record version. Unknown, missing, partial and mismatched events
  -- are indistinguishable held outcomes; no new write or rebase is attempted.
  RETURN jsonb_build_object('owner_id',uid,'event_id',p_event_id,'kind',p_kind,
    'capture_revision',p_capture_revision,'historical_only',true,
    'status',CASE WHEN matched THEN 'matched' ELSE 'held_unverified' END,
    'event_version',CASE WHEN matched THEN version_id END,'outcome',CASE WHEN matched THEN outcome END);
END $$;

REVOKE ALL ON FUNCTION kg_u4b2b_test_private.f3c_history_gate(),
  kg_u4b2b_test_private.f3c_direct_legacy_guard(),kg_u4b2b_test_private.f3c_manifest(uuid,text),
  kg_u4b2b_test_private.f3c_check_review_target(uuid,text),kg_u4b2b_test_private.f3c_reconciliation_complete(),
  kg_u4b2b_test_private.f3c_hold_quiz(),kg_u4b2b_test_private.f3c_version_guard(),kg_u4b2b_test_private.f3c_ticket_guard()
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.kg_chart_f3c_review_history(uuid,text),
  public.kg_chart_f3c_reconcile_history(uuid,text,text,text,bigint,text[],jsonb,text[]),
  public.kg_chart_f3c_historical_receipt(uuid,bigint,bigint,text,uuid,jsonb),
  public.kg_chart_f3a_enroll_restricted(uuid,text,text[],jsonb,text[])
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_f3c_review_history(uuid,text),
  public.kg_chart_f3c_reconcile_history(uuid,text,text,text,bigint,text[],jsonb,text[]),
  public.kg_chart_f3c_historical_receipt(uuid,bigint,bigint,text,uuid,jsonb),
  public.kg_chart_f3a_enroll_restricted(uuid,text,text[],jsonb,text[]) TO authenticated;
COMMIT;
