-- F2E2g: one verified existing learner's administrative path snapshot.
-- Disposable fixture only, installed after all historical backend tests.
-- No production migration, enrollment, raw identity grant or activation.
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'kg_u4b2_fixture' THEN
    RAISE EXCEPTION 'Disposable KG fixture required';
  END IF;
END $$;

CREATE FUNCTION public.kg_chart_f2_admin_path_snapshot(p_email text,p_lang text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE
  actor uuid:=auth.uid(); email_id text:=lower(btrim(p_email));
  target record; owner_id uuid; identities integer:=0; confirmed boolean:=false;
  profile_mode text; rev bigint; language_allowed boolean;
  rules jsonb; entry jsonb; allowed_topics jsonb; manual_unlocks jsonb;
  applicable_unlocks jsonb; cutoff timestamptz;
  l public.kg_chart_user_levels%ROWTYPE; level_state jsonb:='null'::jsonb;
BEGIN
  IF public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F2E2g verified admin required' USING ERRCODE='42501';
  END IF;
  -- Exact, bounded lookup only. Email is an input selector, never proof of
  -- ownership; the response binds the confirmed Auth UUID and revision.
  IF email_id IS NULL OR length(email_id)>254
     OR email_id !~ '^[^[:space:]@]+@[^[:space:]@]+$'
     OR p_lang IS NULL OR (p_lang<>'*' AND p_lang !~ '^[a-z]{2,3}$') THEN
    RAISE EXCEPTION 'F2E2g one target and language required' USING ERRCODE='22023';
  END IF;
  -- Same global -> identity -> profile -> level order as the existing
  -- protocols. Administrative mutations and global publications wait for
  -- this read; a read arriving after their lock observes their committed
  -- revision/state. Lifecycle creation remains a separate F3 boundary.
  PERFORM kg_u4b2b_test_private.f2d_lock_shared();
  PERFORM 1 FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=actor AND u.email_confirmed_at IS NOT NULL AND k.role='admin'
    FOR SHARE OF u,k;
  IF NOT FOUND OR public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F2E2g verified admin required' USING ERRCODE='42501';
  END IF;
  FOR target IN
    SELECT u.id,u.email_confirmed_at FROM auth.users u
    JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE k.email=email_id AND k.role='operator'
    ORDER BY u.id FOR SHARE OF u,k
  LOOP
    identities:=identities+1;
    owner_id:=target.id;
    confirmed:=target.email_confirmed_at IS NOT NULL;
  END LOOP;
  -- Reject ambiguous email mappings, including an unconfirmed duplicate.
  -- There is no first-row choice, roster enumeration or Auth data exposure.
  IF identities<>1 OR NOT confirmed THEN
    RAISE EXCEPTION 'F2E2g verified restricted target required' USING ERRCODE='42501';
  END IF;
  SELECT mode,revision INTO profile_mode,rev FROM public.kg_chart_access_profiles
    WHERE email=email_id FOR SHARE;
  IF NOT FOUND OR profile_mode IS DISTINCT FROM 'restricted' OR rev IS NULL OR rev<1 THEN
    RAISE EXCEPTION 'F2E2g verified restricted target required' USING ERRCODE='42501';
  END IF;
  IF public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F2E2g verified admin required' USING ERRCODE='42501';
  END IF;

  -- Do not turn malformed private rules into an apparently empty baseline.
  -- The authorization decision itself still uses the reviewed E2 helper.
  SELECT value INTO rules FROM public.kg_chart_settings WHERE key='private_lessons';
  rules:=coalesce(rules,'[]'::jsonb);
  IF jsonb_typeof(rules) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'F2E2g private rules require reconciliation' USING ERRCODE='22023';
  END IF;
  FOR entry IN SELECT value FROM jsonb_array_elements(rules) LOOP
    IF jsonb_typeof(entry) IS DISTINCT FROM 'object'
       OR (entry ? 'emails' AND jsonb_typeof(entry->'emails') IS DISTINCT FROM 'array')
       OR (entry ? 'sentence_groups' AND jsonb_typeof(entry->'sentence_groups') IS DISTINCT FROM 'array')
       OR (entry ? 'topic_id' AND jsonb_typeof(entry->'topic_id') NOT IN ('string','null'))
       OR (entry ? 'language_code' AND jsonb_typeof(entry->'language_code') NOT IN ('string','null')) THEN
      RAISE EXCEPTION 'F2E2g private rules require reconciliation' USING ERRCODE='22023';
    END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(entry->'emails','[]'::jsonb)) member
        WHERE jsonb_typeof(member) IS DISTINCT FROM 'string')
       OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(entry->'sentence_groups','[]'::jsonb)) item
        WHERE jsonb_typeof(item) IS DISTINCT FROM 'string') THEN
      RAISE EXCEPTION 'F2E2g private rules require reconciliation' USING ERRCODE='22023';
    END IF;
  END LOOP;

  -- Wildcard is an owner-scoped administrative control, not a new language
  -- grant. E2 permits wildcard reset even when no concrete grant remains.
  language_allowed:=p_lang='*' OR EXISTS(
    SELECT 1 FROM public.kg_chart_access_languages g
    JOIN public.kg_chart_languages c ON c.code=g.language_code AND c.is_active IS TRUE
    WHERE g.email=email_id AND g.language_code=p_lang);
  SELECT coalesce(jsonb_agg(x.topic_id ORDER BY x.topic_id),'[]'::jsonb) INTO allowed_topics FROM (
    SELECT DISTINCT g.topic_id FROM public.kg_chart_access_topics g
    WHERE g.email=email_id AND (p_lang='*' OR g.language_code=p_lang)
      AND kg_u4b2b_test_private.f2d3e2_target_topic(email_id,p_lang,g.topic_id) IS TRUE
  ) x;
  -- Exact stored rows remain removable after permission/private revocation.
  -- Keep them distinct from currently applicable exact/wildcard overrides.
  SELECT coalesce(jsonb_agg(u.topic_id ORDER BY u.topic_id),'[]'::jsonb) INTO manual_unlocks
    FROM public.kg_chart_topic_unlocks u WHERE u.email=email_id AND u.language_code=p_lang;
  SELECT coalesce(jsonb_agg(x.topic_id ORDER BY x.topic_id),'[]'::jsonb) INTO applicable_unlocks FROM (
    SELECT DISTINCT u.topic_id FROM public.kg_chart_topic_unlocks u
    WHERE u.email=email_id AND u.language_code IN (p_lang,'*')
      AND kg_u4b2b_test_private.f2d3e2_target_topic(email_id,p_lang,u.topic_id) IS TRUE
  ) x;
  SELECT max(reset_at) INTO cutoff FROM public.kg_chart_progress_resets
    WHERE (email=email_id OR email IS NULL) AND (p_lang='*' OR language_code IN (p_lang,'*'));

  IF p_lang<>'*' AND language_allowed AND EXISTS(
    SELECT 1 FROM public.kg_chart_access_features g
    JOIN public.kg_chart_access_feature_catalog c ON c.feature_key=g.feature_key AND c.is_active IS TRUE
    WHERE g.email=email_id AND g.feature_key='quiz.words') THEN
    SELECT * INTO l FROM public.kg_chart_user_levels
      WHERE email=email_id AND language_code=p_lang FOR SHARE;
    IF NOT FOUND THEN
      -- Unlike the learner state RPC this read never inserts a default row.
      level_state:=jsonb_build_object('level',1,'unlocked',1,'version',0,'admin_cutoff_at',NULL);
    ELSE
      IF l.level IS NULL OR l.unlocked IS NULL OR l.level NOT BETWEEN 1 AND 4
         OR l.unlocked NOT BETWEEN 1 AND 4 OR l.level>l.unlocked
         OR l.f2_level_version IS NULL OR l.f2_level_version<0
         OR (l.f2_admin_cutoff_at IS NOT NULL AND NOT isfinite(l.f2_admin_cutoff_at)) THEN
        RAISE EXCEPTION 'F2E2g historical level requires reconciliation' USING ERRCODE='22023';
      END IF;
      level_state:=kg_u4b2b_test_private.f2d3c_level_json(l)||
        jsonb_build_object('admin_cutoff_at',l.f2_admin_cutoff_at);
    END IF;
  END IF;
  RETURN jsonb_build_object('actor_id',actor,'owner_id',owner_id,'email',email_id,
    'mode','restricted','permission_revision',rev,'language_code',p_lang,
    'language_allowed',language_allowed,'allowed_topics',allowed_topics,
    'manual_unlocks',manual_unlocks,'applicable_unlocks',applicable_unlocks,
    'reset_at',cutoff,'level',level_state);
END $$;

REVOKE ALL ON FUNCTION public.kg_chart_f2_admin_path_snapshot(text,text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_f2_admin_path_snapshot(text,text) TO authenticated;
COMMIT;
