-- RV3-4: assembled disposable candidate only. No hosted migration.
BEGIN;
DO $$ BEGIN
  IF current_database()<>'kg_u4b2_fixture' THEN RAISE EXCEPTION 'Disposable KG fixture required'; END IF;
END $$;

-- Service finalization has no learner auth.uid(). Check the actual original
-- target under the existing shared authorization, identity and profile locks.
-- Preserve the old unique unbound restricted compatibility path and all
-- reservation/score/revision behavior.
CREATE OR REPLACE FUNCTION kg_u4b2b_test_private.f2d3d2_lock_identity(p_owner uuid,p_revision bigint)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE email_id text; profile_mode text; current_revision bigint;
BEGIN
  IF p_owner IS NULL THEN
    RAISE EXCEPTION 'F2D3D2 missing owner' USING ERRCODE='42501';
  END IF;
  IF p_revision IS NULL OR p_revision<1 THEN
    RAISE EXCEPTION 'F2D3D2 revision required' USING ERRCODE='40001';
  END IF;
  PERFORM kg_u4b2b_test_private.f2d_lock_shared();
  SELECT lower(u.email) INTO email_id FROM auth.users u
    JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=p_owner AND u.email_confirmed_at IS NOT NULL AND k.role='operator'
      AND (SELECT count(*) FROM auth.users same_email WHERE lower(same_email.email)=k.email)=1
      AND (NOT EXISTS (
        SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
        WHERE e.owner_id=u.id OR e.email=k.email
      ) OR EXISTS (
        SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
        JOIN kg_u4b2b_test_private.f3b_lifecycle l ON l.owner_id=e.owner_id
        WHERE e.owner_id=u.id AND e.email=k.email AND e.ready AND l.state='active'
      ))
    FOR SHARE OF u,k;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'F2D3D2 unverified operator' USING ERRCODE='42501';
  END IF;
  SELECT mode,revision INTO profile_mode,current_revision FROM public.kg_chart_access_profiles
    WHERE email=email_id FOR SHARE;
  IF NOT FOUND OR profile_mode IS DISTINCT FROM 'restricted' THEN
    RAISE EXCEPTION 'F2D3D2 existing restricted profile required' USING ERRCODE='42501';
  END IF;
  IF current_revision IS DISTINCT FROM p_revision THEN
    RAISE EXCEPTION 'F2D3D2 stale permission revision' USING ERRCODE='40001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('kg-pronounce:'||p_owner::text,0));
  RETURN email_id;
END $$;
REVOKE ALL ON FUNCTION kg_u4b2b_test_private.f2d3d2_lock_identity(uuid,bigint)
  FROM PUBLIC,anon,authenticated,service_role;


-- A validated start acknowledgement is still required in Edge; this caller-
-- only check cannot create a ticket or dispatch work. Revalidate the exact
-- original running reservation immediately before each provider attempt.
CREATE FUNCTION public.kg_chart_rv34_dispatch_pronunciation(
  p_expected_revision bigint,p_request_id uuid,p_lang text,p_text text,
  p_vocabulary_id uuid,p_sentence_id uuid,p_source text,p_audio_sha256 text
) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid uuid:=auth.uid(); email_id text;
BEGIN
  IF uid IS NULL OR public.kg_chart_is_allowed() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'RV3-4 unverified learner' USING ERRCODE='42501';
  END IF;
  email_id:=kg_u4b2b_test_private.f2d3d2_lock_identity(uid,p_expected_revision);
  IF public.kg_chart_u3b2_can_pronounce(p_lang,p_text,p_vocabulary_id,p_sentence_id,p_source) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'RV3-4 denied pronunciation scope' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM kg_u4b2b_test_private.f2d3d2_pronunciation_tickets t
    WHERE t.request_id=p_request_id AND t.owner_id=uid AND t.owner_email=email_id
      AND t.revision=p_expected_revision AND t.state='running' AND t.expires_at>clock_timestamp()
      AND t.language_code=p_lang AND t.reference_text=p_text
      AND t.vocabulary_id IS NOT DISTINCT FROM p_vocabulary_id
      AND t.sentence_id IS NOT DISTINCT FROM p_sentence_id
      AND t.source=p_source AND t.audio_sha256=p_audio_sha256
  ) THEN
    RAISE EXCEPTION 'RV3-4 original running reservation required' USING ERRCODE='40001';
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.kg_chart_rv34_dispatch_pronunciation(bigint,uuid,text,text,uuid,uuid,text,text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_rv34_dispatch_pronunciation(bigint,uuid,text,text,uuid,uuid,text,text)
  TO authenticated;

-- Scoped LEGACY continuity only. A short transaction holds the existing
-- gate exclusively (no lock across provider I/O). This also fences a
-- previously missing profile against concurrent legacy draft creation.
-- The epoch covers content/private-rule/quota publications. The exact
-- original identity, profile and scope (including audio hash) are bound
-- into a deterministic stamp; this is NOT a secret bearer credential.
-- Only the authenticated caller may obtain it through the verified
-- preflight, and only the trusted service can commit a score.
CREATE FUNCTION kg_u4b2b_test_private.rv34_legacy_stamp(
  p_owner uuid,p_expected_revision bigint,p_lang text,p_text text,
  p_vocabulary_id uuid,p_sentence_id uuid,p_source text,p_audio_sha256 text
) RETURNS text LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE gate_epoch bigint; email_id text; role_id text; confirmation timestamptz;
  allowlist_id integer; allowlist_created timestamptz; mode_id text; rev bigint; effective_rev bigint;
BEGIN
  IF p_owner IS NULL OR p_expected_revision IS NULL OR p_expected_revision<0
    OR p_lang IS NULL OR p_lang !~ '^[a-z]{2,3}$'
    OR p_text IS NULL OR btrim(p_text)='' OR char_length(p_text)>300
    OR p_audio_sha256 IS NULL OR p_audio_sha256 !~ '^[0-9a-f]{64}$'
    OR p_source IS NULL OR NOT ((p_source='word' AND p_vocabulary_id IS NOT NULL AND p_sentence_id IS NULL)
      OR (p_source='speak_lines' AND p_sentence_id IS NOT NULL AND p_vocabulary_id IS NULL)) THEN
    RAISE EXCEPTION 'RV3-4 invalid legacy reference' USING ERRCODE='22023';
  END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'RV3-4 current authorization snapshot required' USING ERRCODE='40001';
  END IF;
  SELECT g.epoch INTO gate_epoch FROM kg_u4b2b_test_private.f2d_authorization_gate g
    WHERE g.singleton FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'RV3-4 authorization gate unavailable' USING ERRCODE='42501'; END IF;
  SELECT k.email,k.role,u.email_confirmed_at,k.id,k.created_at
    INTO email_id,role_id,confirmation,allowlist_id,allowlist_created
    FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=p_owner AND u.email_confirmed_at IS NOT NULL
      AND (SELECT count(*) FROM auth.users same_email WHERE lower(same_email.email)=k.email)=1
      AND NOT EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
        WHERE e.owner_id=u.id OR e.email=k.email)
    FOR SHARE OF u,k;
  IF NOT FOUND THEN RAISE EXCEPTION 'RV3-4 verified unbound legacy identity required' USING ERRCODE='42501'; END IF;
  SELECT p.mode,p.revision INTO mode_id,rev FROM public.kg_chart_access_profiles p
    WHERE p.email=email_id FOR SHARE;
  IF mode_id IS NOT NULL AND mode_id<>'legacy' THEN
    RAISE EXCEPTION 'RV3-4 no restricted legacy fallback' USING ERRCODE='42501';
  END IF;
  effective_rev:=CASE WHEN role_id='operator' THEN coalesce(rev,0) ELSE 0 END;
  IF effective_rev IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'RV3-4 legacy revision changed' USING ERRCODE='40001';
  END IF;
  RETURN encode(sha256(convert_to(jsonb_build_array('rv34-legacy-v1',gate_epoch,
    p_owner,email_id,role_id,confirmation,allowlist_id,allowlist_created,mode_id,rev,effective_rev,
    p_lang,p_text,p_vocabulary_id,p_sentence_id,p_source,p_audio_sha256)::text,'UTF8')),'hex');
END $$;
REVOKE ALL ON FUNCTION kg_u4b2b_test_private.rv34_legacy_stamp(uuid,bigint,text,text,uuid,uuid,text,text)
  FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.kg_chart_rv34_legacy_pronunciation_stamp(
  p_owner uuid,p_expected_revision bigint,p_lang text,p_text text,
  p_vocabulary_id uuid,p_sentence_id uuid,p_source text,p_audio_sha256 text
) RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE stamp text;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_owner THEN
    RAISE EXCEPTION 'RV3-4 wrong caller' USING ERRCODE='42501';
  END IF;
  stamp:=kg_u4b2b_test_private.rv34_legacy_stamp(p_owner,p_expected_revision,p_lang,p_text,
    p_vocabulary_id,p_sentence_id,p_source,p_audio_sha256);
  IF public.kg_chart_u3b2_is_legacy() IS DISTINCT FROM true OR
     public.kg_chart_u3b2_can_pronounce(p_lang,p_text,p_vocabulary_id,p_sentence_id,p_source) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'RV3-4 denied current legacy scope' USING ERRCODE='42501';
  END IF;
  RETURN stamp;
END $$;
REVOKE ALL ON FUNCTION public.kg_chart_rv34_legacy_pronunciation_stamp(uuid,bigint,text,text,uuid,uuid,text,text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_rv34_legacy_pronunciation_stamp(uuid,bigint,text,text,uuid,uuid,text,text)
  TO authenticated;

CREATE FUNCTION public.kg_chart_rv34_finish_legacy_pronunciation(
  p_owner uuid,p_expected_revision bigint,p_lang text,p_text text,
  p_vocabulary_id uuid,p_sentence_id uuid,p_source text,p_audio_sha256 text,
  p_stamp text,p_result jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE current_stamp text; usage jsonb; at_now timestamptz;
BEGIN
  IF p_stamp IS NULL OR p_stamp !~ '^[0-9a-f]{64}$'
    OR kg_u4b2b_test_private.f2d3d2_score_valid(p_result) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'RV3-4 invalid legacy commit' USING ERRCODE='22023';
  END IF;
  current_stamp:=kg_u4b2b_test_private.rv34_legacy_stamp(p_owner,p_expected_revision,p_lang,p_text,
    p_vocabulary_id,p_sentence_id,p_source,p_audio_sha256);
  IF current_stamp IS DISTINCT FROM p_stamp THEN
    RAISE EXCEPTION 'RV3-4 legacy authorization changed' USING ERRCODE='40001';
  END IF;
  -- The trusted Edge caller already proved exact resource permission
  -- through the caller RPC. The same gate and stamp fence the commit.
  PERFORM pg_advisory_xact_lock(hashtextextended('kg-pronounce:'||p_owner::text,0));
  at_now:=clock_timestamp();
  usage:=kg_u4b2b_test_private.f2d3d2_usage(p_owner,at_now);
  IF (usage->>'used')::bigint+(usage->>'reserved')::bigint >= (usage->>'limit')::int THEN
    RETURN jsonb_build_object('saved',false,'used',usage->'used','limit',usage->'limit');
  END IF;
  INSERT INTO public.kg_chart_pronunciation_attempts
    (id,user_id,language_code,vocabulary_id,sentence_id,source,reference_text,score,accuracy,
     fluency,completeness,words,created_at)
  VALUES(gen_random_uuid(),p_owner,p_lang,p_vocabulary_id,p_sentence_id,p_source,p_text,
    (p_result->>'score')::integer,(p_result->>'accuracy')::integer,(p_result->>'fluency')::integer,
    (p_result->>'completeness')::integer,p_result->'words',at_now);
  RETURN jsonb_build_object('saved',true,'used',(usage->>'used')::bigint+1,'limit',usage->'limit');
END $$;
REVOKE ALL ON FUNCTION public.kg_chart_rv34_finish_legacy_pronunciation(uuid,bigint,text,text,uuid,uuid,text,text,text,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_rv34_finish_legacy_pronunciation(uuid,bigint,text,text,uuid,uuid,text,text,text,jsonb)
  TO service_role;
COMMIT;
