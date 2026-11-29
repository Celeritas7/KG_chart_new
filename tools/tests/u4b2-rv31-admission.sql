-- RV3-1: correction to the final assembled F3C disposable candidate.
-- NEVER apply to hosted Supabase; no new API grants or production migrations.
BEGIN;
DO $$ BEGIN
  IF current_database()<>'kg_u4b2_fixture' THEN RAISE EXCEPTION 'Disposable KG fixture required'; END IF;
END $$;

-- Count every matching normalized Auth email, including unconfirmed
-- duplicates. Neither row is entitled to inherit the email's allowlist or
-- administrator authority when the mapping is ambiguous. Keep all rows.
CREATE OR REPLACE FUNCTION public.kg_chart_is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT coalesce(current_setting('kg_u1_test.admin',true)='yes',false)
    AND EXISTS (SELECT 1 FROM auth.users u JOIN public.kg_chart_users k
      ON k.email=lower(u.email) WHERE u.id=auth.uid()
      AND u.email_confirmed_at IS NOT NULL AND k.role='admin'
      AND (SELECT count(*) FROM auth.users same_email WHERE lower(same_email.email)=k.email)=1
      AND NOT EXISTS (SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
        WHERE e.owner_id=u.id OR e.email=lower(u.email)))
$$;

CREATE OR REPLACE FUNCTION public.kg_chart_is_allowed()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=auth.uid() AND u.email_confirmed_at IS NOT NULL
    AND (SELECT count(*) FROM auth.users same_email WHERE lower(same_email.email)=k.email)=1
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

-- Inspect the current protected private_lessons value under the existing
-- authorization gate. Settings already have an exclusive BEFORE STATEMENT
-- fence and revision publication. Return only count/digest/validity to
-- the private manifest helper, never a roster or raw membership.
CREATE FUNCTION kg_u4b2b_test_private.rv31_private_membership(p_email text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE rules jsonb; rule jsonb; member jsonb; group_id jsonb;
  relevant jsonb:='[]'::jsonb; matched boolean; valid boolean:=true;
BEGIN
  SELECT value INTO rules FROM public.kg_chart_settings WHERE key='private_lessons';
  IF NOT FOUND THEN rules:='[]'::jsonb; END IF;
  IF jsonb_typeof(rules) IS DISTINCT FROM 'array' THEN
    valid:=false;
  ELSE
    FOR rule IN SELECT value FROM jsonb_array_elements(rules) LOOP
      IF jsonb_typeof(rule) IS DISTINCT FROM 'object'
        OR (rule ? 'emails' AND jsonb_typeof(rule->'emails') IS DISTINCT FROM 'array')
        OR (rule ? 'sentence_groups' AND jsonb_typeof(rule->'sentence_groups') IS DISTINCT FROM 'array')
        OR (rule ? 'language_code' AND jsonb_typeof(rule->'language_code') NOT IN ('string','null'))
        OR (rule ? 'topic_id' AND jsonb_typeof(rule->'topic_id') NOT IN ('string','null')) THEN
        valid:=false;
        EXIT;
      END IF;
      matched:=false;
      FOR member IN SELECT value FROM jsonb_array_elements(coalesce(rule->'emails','[]'::jsonb)) LOOP
        IF jsonb_typeof(member) IS DISTINCT FROM 'string' THEN
          valid:=false;
          EXIT;
        END IF;
        -- Use the actual visibility predicate's case-folded comparison,
        -- conservatively hold surrounding whitespace variants as well.
        -- Do not normalize stored rules or grant a new membership.
        IF lower(btrim(member #>> '{}'))=p_email THEN matched:=true; END IF;
      END LOOP;
      IF NOT valid THEN EXIT; END IF;
      FOR group_id IN SELECT value FROM jsonb_array_elements(coalesce(rule->'sentence_groups','[]'::jsonb)) LOOP
        IF jsonb_typeof(group_id) IS DISTINCT FROM 'string' THEN
          valid:=false;
          EXIT;
        END IF;
      END LOOP;
      IF NOT valid THEN EXIT; END IF;
      IF matched THEN relevant:=relevant||jsonb_build_array(rule); END IF;
    END LOOP;
  END IF;
  -- Invalid configuration cannot be interpreted as absence of history.
  -- Hash exact matching rules in original order (including duplicates,
  -- wildcard rules and other fields), or the invalid configuration.
  RETURN jsonb_build_object('valid',valid,'count',jsonb_array_length(relevant),
    'digest',encode(sha256(convert_to((CASE WHEN valid THEN relevant ELSE rules END)::text,'UTF8')),'hex'));
END $$;
REVOKE ALL ON FUNCTION kg_u4b2b_test_private.rv31_private_membership(text)
  FROM PUBLIC,anon,authenticated,service_role;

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

CREATE OR REPLACE FUNCTION public.kg_chart_f3a_enroll_restricted(
  p_owner_id uuid,p_email text,p_languages text[],p_topics jsonb,p_features text[]
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE manifest jsonb;
BEGIN
  IF public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F3C verified administrator required' USING ERRCODE='42501';
  END IF;
  -- Historical writers can commit while holding only a shared gate lock.
  -- A same-value exclusive gate update cannot refresh a repeatable-read
  -- transaction snapshot of those history rows. Require READ COMMITTED.
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION 'RV3-1 fresh enrollment requires READ COMMITTED' USING ERRCODE='40001';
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
    IF manifest->'blockers'<>'[]'::jsonb
       OR EXISTS(SELECT 1 FROM jsonb_each(manifest->'sources') x WHERE x.key<>'auth_identity'
      AND (x.value->>'count')::bigint>0) THEN
      RAISE EXCEPTION 'F3C orphan historical state requires ownership reconciliation' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN public.kg_chart_f3c_enroll_internal(p_owner_id,p_email,p_languages,p_topics,p_features);
END $$;

-- Existing functions retain their original execute ACLs. In particular
-- the original F3A internal endpoint stays inaccessible to API roles.
REVOKE ALL ON FUNCTION kg_u4b2b_test_private.f3c_manifest(uuid,text)
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.kg_chart_f3a_enroll_restricted(uuid,text,text[],jsonb,text[])
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_f3a_enroll_restricted(uuid,text,text[],jsonb,text[]) TO authenticated;
COMMIT;
