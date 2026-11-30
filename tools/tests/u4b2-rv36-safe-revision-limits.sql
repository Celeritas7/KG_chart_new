-- RV3-6: enforce the exact JavaScript-safe permission revision domain in
-- the assembled disposable candidate. NEVER apply to hosted Supabase.
BEGIN;
DO $$ BEGIN
  IF current_database()<>'kg_u4b2_fixture' THEN RAISE EXCEPTION 'Disposable KG fixture required'; END IF;
  -- An unsafe or already-exhausted historical current profile needs a
  -- separately reviewed migration. Never clamp, reset or silently adopt it.
  IF EXISTS(SELECT 1 FROM public.kg_chart_access_profiles
    WHERE revision NOT BETWEEN 1 AND 9007199254740990) THEN
    RAISE EXCEPTION 'RV3-6 current profile revision requires explicit reconciliation'
      USING ERRCODE='22003';
  END IF;
END $$;

-- Permission revision numbers are transmitted as JSON numbers to clients.
-- Validate every stored permission revision, including immutable history.
-- No alteration of independent record versions, IDs or server-only epochs.
ALTER TABLE public.kg_chart_access_profiles ADD CONSTRAINT rv36_safe_permission_revision
  CHECK(revision BETWEEN 1 AND 9007199254740991);
ALTER TABLE public.kg_chart_access_draft_audit ADD CONSTRAINT rv36_safe_permission_revision
  CHECK(revision BETWEEN 1 AND 9007199254740991);
ALTER TABLE kg_u4b2b_test_private.f2d3d2_pronunciation_tickets ADD CONSTRAINT rv36_safe_permission_revision
  CHECK(revision BETWEEN 1 AND 9007199254740991);
ALTER TABLE kg_u4b2b_test_private.f2d3d3_pref_receipts ADD CONSTRAINT rv36_safe_permission_revision
  CHECK(permission_revision BETWEEN 1 AND 9007199254740991);
ALTER TABLE kg_u4b2b_test_private.f2e2b_path_evidence ADD CONSTRAINT rv36_safe_permission_revision
  CHECK(capture_revision BETWEEN 1 AND 9007199254740991);
ALTER TABLE kg_u4b2b_test_private.f2e2b_completion_events ADD CONSTRAINT rv36_safe_permission_revision
  CHECK(permission_revision BETWEEN 1 AND 9007199254740991);
ALTER TABLE kg_u4b2b_test_private.rv35_captures ADD CONSTRAINT rv36_safe_permission_revision
  CHECK(permission_revision BETWEEN 1 AND 9007199254740991);
ALTER TABLE kg_u4b2b_test_private.f3b_lifecycle_audit ADD CONSTRAINT rv36_safe_permission_revision
  CHECK(previous_revision BETWEEN 1 AND 9007199254740990
    AND revision BETWEEN 1 AND 9007199254740991);
ALTER TABLE kg_u4b2b_test_private.f3c_reconciliations ADD CONSTRAINT rv36_safe_permission_revision
  CHECK(prior_revision BETWEEN 0 AND 9007199254740991
    AND revision_floor BETWEEN 1 AND 9007199254740991
    AND revision BETWEEN 2 AND 9007199254740991);

-- Admin result receipts contain these permission revisions inside JSON.
-- Validate exact integer numbers, not numeric strings, fractions or
-- independent bypass/level record versions. Preserve the original JSON.
CREATE FUNCTION kg_u4b2b_test_private.rv36_safe_admin_revisions(p_results jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE item jsonb; key_name text; field jsonb;
BEGIN
  IF jsonb_typeof(p_results) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_results) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
    IF item ? 'owner_id' OR item ? 'previous_revision' OR item ? 'permission_revision' THEN
      IF NOT (item ?& ARRAY['owner_id','previous_revision','permission_revision']) THEN RETURN false; END IF;
      FOREACH key_name IN ARRAY ARRAY['previous_revision','permission_revision'] LOOP
        field:=item->key_name;
        IF jsonb_typeof(field) IS DISTINCT FROM 'number'
          OR (field#>>'{}') !~ '^[1-9][0-9]*$' THEN RETURN false; END IF;
        IF (field#>>'{}')::numeric>9007199254740991 THEN RETURN false; END IF;
      END LOOP;
    END IF;
  END LOOP;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION kg_u4b2b_test_private.rv36_safe_admin_revisions(jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE kg_u4b2b_test_private.f2d3e2_admin_events ADD CONSTRAINT rv36_safe_permission_revision
  CHECK(kg_u4b2b_test_private.rv36_safe_admin_revisions(results));

-- Reserve MAX_SAFE_INTEGER for the original, fully audited closing
-- lifecycle transaction. All ordinary publications stop one earlier.
-- This preserves a final revocation even at the otherwise exhausted bound.
-- No caller flag, GUC, bypass role, revision reset, or grant widening.
CREATE FUNCTION kg_u4b2b_test_private.rv36_guard_profile_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.revision IS NULL OR NEW.revision<1 OR NEW.revision>9007199254740991 THEN
    RAISE EXCEPTION 'RV3-6 permission revision outside safe integer domain' USING ERRCODE='22003';
  END IF;
  IF NEW.revision=9007199254740991 THEN
    IF TG_OP<>'UPDATE' THEN
      RAISE EXCEPTION 'RV3-6 final safe revision reserved for lifecycle closure' USING ERRCODE='22003';
    END IF;
    IF OLD.revision IS DISTINCT FROM 9007199254740990::bigint
       OR NEW.mode IS DISTINCT FROM 'restricted'
       OR public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true
       OR NOT EXISTS (
         SELECT 1 FROM kg_u4b2b_test_private.f3b_lifecycle_audit a
         JOIN kg_u4b2b_test_private.f3a_enrollment e ON e.owner_id=a.owner_id AND e.email=a.email
         JOIN kg_u4b2b_test_private.f3b_lifecycle l ON l.owner_id=e.owner_id AND l.state=a.from_state
         WHERE a.email=NEW.email AND e.ready AND a.actor_id=auth.uid()
           AND a.transaction_id=txid_current()
           AND a.previous_revision=OLD.revision AND a.revision=NEW.revision
           AND a.to_state IN ('disabled','revoked')
       ) THEN
      RAISE EXCEPTION 'RV3-6 final safe revision reserved for lifecycle closure' USING ERRCODE='22003';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION kg_u4b2b_test_private.rv36_guard_profile_revision()
  FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER rv36_safe_profile_revision BEFORE INSERT OR UPDATE
  ON public.kg_chart_access_profiles FOR EACH ROW
  EXECUTE FUNCTION kg_u4b2b_test_private.rv36_guard_profile_revision();

-- Same previously reviewed implementations; only terminal bounds and
-- terminal-inactive exclusion are changed. Existing lock order, identity,
-- complete audit intent, deferred consistency and grants remain intact.
CREATE OR REPLACE FUNCTION kg_u4b2b_test_private.f2d3e1_publish_transition()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  old_n bigint:=0;
  new_n bigint:=0;
  next_epoch bigint;
  profiles bigint;
  actor uuid;
  actor_role text;
  actor_kind text;
  invoker text:=coalesce(nullif(current_setting('role',true),'none'),session_user::text);
BEGIN
  IF TG_TABLE_SCHEMA<>'public' OR TG_TABLE_NAME NOT IN (
    'kg_chart_settings','kg_chart_sentence_group_topic_map',
    'kg_chart_access_feature_catalog','kg_chart_languages','kg_chart_topics',
    'kg_chart_topic_translations','kg_chart_vocabulary','kg_chart_vocabulary_translations',
    'kg_chart_sentences','kg_chart_colour_phrases','kg_chart_private_media_assets')
    OR TG_WHEN<>'AFTER' OR TG_LEVEL<>'STATEMENT' THEN
    RAISE EXCEPTION 'F2D3E1 unexpected publication source' USING ERRCODE='42501';
  END IF;

  -- Transition relations are statement-local and include only actually
  -- modified rows. Use whole-row JSONB multiset differences rather than
  -- positional pairing or an assumed immutable primary key. A key rename
  -- counts as a change. Empty/RLS-denied/no-op groups do not publish.
  -- For settings preserve the previously reviewed sensitive-key scope
  -- on BOTH sides, including renames into or out of that scope.
  IF TG_TABLE_NAME='kg_chart_settings' THEN
    IF TG_OP='INSERT' THEN
      SELECT count(*) INTO new_n FROM new_rows
        WHERE key IN ('private_lessons','unlock_rules','pronunciation_daily_limit');
    ELSIF TG_OP='DELETE' THEN
      SELECT count(*) INTO old_n FROM old_rows
        WHERE key IN ('private_lessons','unlock_rules','pronunciation_daily_limit');
    ELSIF TG_OP='UPDATE' THEN
      SELECT count(*) INTO old_n FROM (
        SELECT to_jsonb(o) FROM old_rows o WHERE key IN ('private_lessons','unlock_rules','pronunciation_daily_limit')
        EXCEPT ALL
        SELECT to_jsonb(n) FROM new_rows n WHERE key IN ('private_lessons','unlock_rules','pronunciation_daily_limit')
      ) AS difference;
      SELECT count(*) INTO new_n FROM (
        SELECT to_jsonb(n) FROM new_rows n WHERE key IN ('private_lessons','unlock_rules','pronunciation_daily_limit')
        EXCEPT ALL
        SELECT to_jsonb(o) FROM old_rows o WHERE key IN ('private_lessons','unlock_rules','pronunciation_daily_limit')
      ) AS difference;
    ELSE
      RAISE EXCEPTION 'F2D3E1 unsupported operation' USING ERRCODE='42501';
    END IF;
  ELSE
    IF TG_OP='INSERT' THEN
      SELECT count(*) INTO new_n FROM new_rows;
    ELSIF TG_OP='DELETE' THEN
      SELECT count(*) INTO old_n FROM old_rows;
    ELSIF TG_OP='UPDATE' THEN
      SELECT count(*) INTO old_n FROM (
        SELECT to_jsonb(o) FROM old_rows o
        EXCEPT ALL
        SELECT to_jsonb(n) FROM new_rows n
      ) AS difference;
      SELECT count(*) INTO new_n FROM (
        SELECT to_jsonb(n) FROM new_rows n
        EXCEPT ALL
        SELECT to_jsonb(o) FROM old_rows o
      ) AS difference;
    ELSE
      RAISE EXCEPTION 'F2D3E1 unsupported operation' USING ERRCODE='42501';
    END IF;
  END IF;
  IF old_n=0 AND new_n=0 THEN RETURN NULL; END IF;

  UPDATE kg_u4b2b_test_private.f2d_authorization_gate
    SET epoch=epoch+1 WHERE singleton RETURNING epoch INTO next_epoch;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'F2D3E1 authorization gate unavailable' USING ERRCODE='42501';
  END IF;
  UPDATE public.kg_chart_access_profiles SET revision=revision+1,updated_at=now()
    WHERE mode='restricted' AND revision<9007199254740991;
  -- Only a fully suspended/revoked managed identity may reach the terminal
  -- revision. It cannot be regranted. Keep its exact history and do not
  -- prevent unrelated content publication after terminal closure.
  GET DIAGNOSTICS profiles=ROW_COUNT;

  -- SECURITY DEFINER changes current_user, so record the invoking SQL role
  -- and verified account separately. Never invent an admin for a service
  -- or trusted maintenance statement with no verified authenticated actor.
  actor_kind:='maintenance';
  IF invoker='authenticated' THEN
    SELECT u.id,k.role INTO actor,actor_role
      FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
      WHERE u.id=auth.uid() AND u.email_confirmed_at IS NOT NULL;
    actor_kind:=CASE WHEN actor IS NULL THEN 'unverified_api'
      WHEN actor_role='admin' AND public.kg_chart_is_admin() IS TRUE THEN 'verified_admin'
      ELSE 'verified_account' END;
  END IF;
  INSERT INTO kg_u4b2b_test_private.f2d3e1_global_audit
    (epoch,source_name,operation,removed_rows,added_rows,affected_profiles,
     actor_id,actor_kind,invoker_role,transaction_id)
  VALUES(next_epoch,TG_TABLE_NAME,TG_OP,old_n,new_n,profiles,
     actor,actor_kind,invoker,txid_current());
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.kg_chart_f3b_learner_lifecycle(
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
  IF prior_revision>=9007199254740991
     OR (prior_revision>=9007199254740990 AND p_to_state='active') THEN
    RAISE EXCEPTION 'RV3-6 permission revision exhausted; retain original account history'
      USING ERRCODE='22003';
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

CREATE OR REPLACE FUNCTION public.kg_chart_f3c_reconcile_history(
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
  -- A reviewed floor is a proposed permission revision, not an independent
  -- history counter. Leave room for the active publication and final denial.
  IF p_reviewed_floor>=9007199254740990 THEN
    RAISE EXCEPTION 'RV3-6 reviewed floor has no safe active publication room'
      USING ERRCODE='22003';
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

CREATE OR REPLACE FUNCTION kg_u4b2b_test_private.f3c_manifest(p_owner uuid,p_email text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE src record; part jsonb; sources jsonb:='{}'; mode_id text; rev bigint;
  floor_id bigint; partial_n bigint; blockers jsonb:='[]'; review jsonb; membership jsonb;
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
      ('receipt_captures','kg_u4b2b_test_private.rv35_captures'::regclass,'x.owner_id=$1'),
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
  -- Private rules are email-keyed historical authorization, not account proof.
  membership:=kg_u4b2b_test_private.rv31_private_membership(p_email);
  sources:=sources||jsonb_build_object('private_memberships',membership-'valid');
  IF (membership->>'valid')::boolean IS DISTINCT FROM true THEN
    blockers:=blockers||jsonb_build_array('malformed_private_membership');
  END IF;
  SELECT mode,revision INTO mode_id,rev FROM public.kg_chart_access_profiles WHERE email=p_email;
  -- Revision floor includes only values actually recorded as permission
  -- revisions; independent record versions, sequence IDs and epochs are
  -- NOT permission revisions. Unknown capture revisions remain unknown.
  SELECT greatest(1,coalesce(rev,0),
    coalesce((SELECT max(revision) FROM public.kg_chart_access_draft_audit WHERE email=p_email),0),
    coalesce((SELECT max(revision) FROM kg_u4b2b_test_private.f2d3d2_pronunciation_tickets WHERE owner_id=p_owner),0),
    coalesce((SELECT max(permission_revision) FROM kg_u4b2b_test_private.f2d3d3_pref_receipts WHERE owner_id=p_owner),0),
    coalesce((SELECT max(permission_revision) FROM kg_u4b2b_test_private.rv35_captures WHERE owner_id=p_owner),0),
    coalesce((SELECT max(capture_revision) FROM kg_u4b2b_test_private.f2e2b_path_evidence WHERE owner_id=p_owner),0),
    coalesce((SELECT max(permission_revision) FROM kg_u4b2b_test_private.f2e2b_completion_events WHERE owner_id=p_owner),0),
    coalesce((SELECT max(greatest((e->>'previous_revision')::bigint,(e->>'permission_revision')::bigint))
      FROM kg_u4b2b_test_private.f2d3e2_admin_events a CROSS JOIN LATERAL jsonb_array_elements(a.results) e
      WHERE e->>'owner_id'=p_owner::text),0),
    coalesce((SELECT max(revision) FROM kg_u4b2b_test_private.f3b_lifecycle_audit WHERE owner_id=p_owner OR email=p_email),0))
    INTO floor_id;
  IF floor_id>=9007199254740990 THEN
    blockers:=blockers||jsonb_build_array('permission_revision_exhausted');
  END IF;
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

REVOKE ALL ON FUNCTION kg_u4b2b_test_private.f2d3e1_publish_transition(),
  kg_u4b2b_test_private.f3c_manifest(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.kg_chart_f3b_learner_lifecycle(uuid,text,bigint,text,text[],jsonb,text[]),
  public.kg_chart_f3c_reconcile_history(uuid,text,text,text,bigint,text[],jsonb,text[])
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_f3b_learner_lifecycle(uuid,text,bigint,text,text[],jsonb,text[]),
  public.kg_chart_f3c_reconcile_history(uuid,text,text,text,bigint,text[],jsonb,text[]) TO authenticated;
COMMIT;
