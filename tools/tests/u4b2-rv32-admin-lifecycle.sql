-- RV3-2: final assembled disposable fixture only; never a hosted migration.
BEGIN;
DO $$ BEGIN
  IF current_database()<>'kg_u4b2_fixture' THEN RAISE EXCEPTION 'Disposable KG fixture required'; END IF;
END $$;

-- Target admission is distinct from the caller's administrator identity.
-- Both verified path entry points already acquire the common authorization
-- gate and identity row locks, so this private helper reads their current
-- committed target under that same fence. No actor impersonation, roster
-- or new API grant. Unbound, unique existing restricted profiles retain
-- the F2 compatibility path; managed bindings must be complete and active.
CREATE FUNCTION kg_u4b2b_test_private.rv32_require_active_target(p_owner uuid,p_email text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  IF public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true
    OR NOT EXISTS (
      SELECT 1 FROM auth.users u
      JOIN public.kg_chart_users k ON k.email=lower(u.email)
      JOIN public.kg_chart_access_profiles p ON p.email=k.email
      WHERE u.id=p_owner AND k.email=p_email
        AND u.email_confirmed_at IS NOT NULL AND k.role='operator'
        AND p.mode='restricted' AND p.revision>=1
        AND (SELECT count(*) FROM auth.users same_email
             WHERE lower(same_email.email)=k.email)=1
        AND (
          NOT EXISTS (
            SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
            WHERE e.owner_id=u.id OR e.email=k.email
          )
          OR EXISTS (
            SELECT 1 FROM kg_u4b2b_test_private.f3a_enrollment e
            JOIN kg_u4b2b_test_private.f3b_lifecycle l ON l.owner_id=e.owner_id
            WHERE e.owner_id=u.id AND e.email=k.email
              AND e.ready AND l.state='active'
          )
        )
    ) THEN
    RAISE EXCEPTION 'RV3-2 verified active restricted target required' USING ERRCODE='42501';
  END IF;
END $$;
REVOKE ALL ON FUNCTION kg_u4b2b_test_private.rv32_require_active_target(uuid,text)
  FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.kg_chart_f2_admin_path_snapshot(p_email text,p_lang text)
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
  PERFORM kg_u4b2b_test_private.rv32_require_active_target(owner_id,email_id);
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

CREATE OR REPLACE FUNCTION public.kg_chart_f2_admin_path_control(
  p_event_id uuid,p_operation text,p_changes jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  actor uuid:=auth.uid(); item jsonb; owner_id uuid; email_id text;
  rev bigint; profile_mode text; expected_rev bigint; lang text; topic text;
  expected_level_version bigint; desired int; enabled boolean; before_enabled boolean;
  l public.kg_chart_user_levels%ROWTYPE; before_state jsonb; after_state jsonb;
  results jsonb:='[]'::jsonb; hash bytea; old_event kg_u4b2b_test_private.f2d3e2_admin_events%ROWTYPE;
  changed boolean; at_now timestamptz; previous_reset timestamptz; old_setting jsonb; bypass_version bigint;
BEGIN
  IF public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F2D3E2 verified admin required' USING ERRCODE='42501';
  END IF;
  IF p_event_id IS NULL OR p_operation IS NULL OR p_operation NOT IN ('manual_unlock','path_reset','level_override','admin_bypass')
     OR jsonb_typeof(p_changes) IS DISTINCT FROM 'array' OR octet_length(p_changes::text)>65536 THEN
    RAISE EXCEPTION 'F2D3E2 invalid control batch' USING ERRCODE='22023';
  END IF;
  IF jsonb_array_length(p_changes) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'F2D3E2 invalid batch size' USING ERRCODE='22023';
  END IF;
  -- Rare admin actions use the exclusive gate first; no shared-to-exclusive
  -- upgrade when writing the settings row, and no competing learner writes.
  PERFORM 1 FROM kg_u4b2b_test_private.f2d_authorization_gate WHERE singleton FOR UPDATE;
  IF NOT FOUND OR public.kg_chart_f2_verified_path_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F2D3E2 authorization unavailable' USING ERRCODE='42501';
  END IF;
  hash:=sha256(convert_to(jsonb_build_object('version',1,'operation',p_operation,'changes',p_changes)::text,'UTF8'));
  SELECT * INTO old_event FROM kg_u4b2b_test_private.f2d3e2_admin_events WHERE event_id=p_event_id;
  IF FOUND THEN
    IF old_event.actor_id IS DISTINCT FROM actor OR old_event.request_hash IS DISTINCT FROM hash THEN
      RAISE EXCEPTION 'F2D3E2 event identity conflict' USING ERRCODE='23505';
    END IF;
    RETURN jsonb_build_object('event_id',p_event_id,'operation',p_operation,'results',old_event.results,'replayed',true);
  END IF;
  IF p_operation='admin_bypass' THEN
    IF jsonb_array_length(p_changes)<>1 THEN RAISE EXCEPTION 'F2D3E2 single bypass action required' USING ERRCODE='22023'; END IF;
    item:=p_changes->0;
    IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'F2D3E2 invalid bypass object' USING ERRCODE='22023'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_object_keys(item) k WHERE k NOT IN ('expected_version','enabled'))
       OR jsonb_typeof(item->'enabled') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(item->'expected_version') IS DISTINCT FROM 'number'
       OR (item->>'expected_version') !~ '^(0|[1-9][0-9]*)$' THEN
      RAISE EXCEPTION 'F2D3E2 invalid bypass fields' USING ERRCODE='22023';
    END IF;
    SELECT version INTO bypass_version FROM kg_u4b2b_test_private.f2d3e2_bypass_version WHERE singleton FOR UPDATE;
    IF NOT FOUND OR bypass_version IS DISTINCT FROM (item->>'expected_version')::bigint THEN
      RAISE EXCEPTION 'F2D3E2 stale bypass version' USING ERRCODE='40001';
    END IF;
    SELECT value INTO old_setting FROM public.kg_chart_settings WHERE key='admin_bypass_lock';
    old_setting:=coalesce(old_setting,'false'::jsonb);
    IF jsonb_typeof(old_setting) IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'F2D3E2 historical bypass needs reconciliation' USING ERRCODE='22023';
    END IF;
    enabled:=(item->>'enabled')::boolean;
    before_state:=jsonb_build_object('enabled',old_setting,'version',bypass_version);
    changed:=old_setting IS DISTINCT FROM to_jsonb(enabled);
    IF changed THEN
      INSERT INTO public.kg_chart_settings(key,value) VALUES('admin_bypass_lock',to_jsonb(enabled))
        ON CONFLICT(key) DO UPDATE SET value=excluded.value;
      UPDATE kg_u4b2b_test_private.f2d3e2_bypass_version SET version=version+1 WHERE singleton RETURNING version INTO bypass_version;
    END IF;
    results:=jsonb_build_array(jsonb_build_object('changed',changed,'before',before_state,
      'after',jsonb_build_object('enabled',enabled,'version',bypass_version)));
  ELSE
    IF (SELECT count(DISTINCT (value->>'owner_id')::uuid) FROM jsonb_array_elements(p_changes))<>jsonb_array_length(p_changes) THEN
      RAISE EXCEPTION 'F2D3E2 one change per owner required' USING ERRCODE='22023';
    END IF;
    FOR item IN SELECT value FROM jsonb_array_elements(p_changes) ORDER BY (value->>'owner_id')::uuid LOOP
      IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'F2D3E2 invalid target object' USING ERRCODE='22023'; END IF;
      IF jsonb_typeof(item->'owner_id') IS DISTINCT FROM 'string'
         OR jsonb_typeof(item->'expected_revision') IS DISTINCT FROM 'number'
         OR (item->>'expected_revision') !~ '^[1-9][0-9]*$'
         OR jsonb_typeof(item->'language_code') IS DISTINCT FROM 'string'
         OR EXISTS(SELECT 1 FROM jsonb_object_keys(item) k WHERE k NOT IN ('owner_id','expected_revision','language_code')
           AND NOT (p_operation='manual_unlock' AND k IN ('topic_id','enabled'))
           AND NOT (p_operation='level_override' AND k IN ('unlocked','expected_level_version'))) THEN
        RAISE EXCEPTION 'F2D3E2 invalid target fields' USING ERRCODE='22023';
      END IF;
      owner_id:=(item->>'owner_id')::uuid;
      expected_rev:=(item->>'expected_revision')::bigint;
      lang:=item->>'language_code';
      IF lang IS NULL OR (lang<>'*' AND lang !~ '^[a-z]{2,3}$') OR (lang='*' AND p_operation='level_override') THEN
        RAISE EXCEPTION 'F2D3E2 invalid control language' USING ERRCODE='22023';
      END IF;
      SELECT lower(u.email) INTO email_id FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
        WHERE u.id=owner_id AND u.email_confirmed_at IS NOT NULL AND k.role='operator' FOR SHARE OF u,k;
      IF NOT FOUND THEN RAISE EXCEPTION 'F2D3E2 verified target required' USING ERRCODE='42501'; END IF;
      -- The exact existing-event branch above intentionally precedes this
      -- current-target guard. Never mistake a historical ACK for admission.
      PERFORM kg_u4b2b_test_private.rv32_require_active_target(owner_id,email_id);
      SELECT mode,revision INTO profile_mode,rev FROM public.kg_chart_access_profiles WHERE email=email_id FOR UPDATE;
      IF NOT FOUND OR profile_mode IS DISTINCT FROM 'restricted' THEN
        RAISE EXCEPTION 'F2D3E2 existing restricted target required' USING ERRCODE='42501';
      END IF;
      IF rev IS DISTINCT FROM expected_rev THEN RAISE EXCEPTION 'F2D3E2 stale target revision' USING ERRCODE='40001'; END IF;
      at_now:=clock_timestamp();
      changed:=false;
      topic:=NULL;
      IF p_operation='manual_unlock' THEN
        IF jsonb_typeof(item->'topic_id') IS DISTINCT FROM 'string'
           OR btrim(item->>'topic_id')='' OR item->>'topic_id'<>btrim(item->>'topic_id')
           OR length(item->>'topic_id')>200 OR jsonb_typeof(item->'enabled') IS DISTINCT FROM 'boolean' THEN
          RAISE EXCEPTION 'F2D3E2 invalid topic unlock' USING ERRCODE='22023';
        END IF;
        topic:=item->>'topic_id'; enabled:=(item->>'enabled')::boolean;
        IF enabled AND kg_u4b2b_test_private.f2d3e2_target_topic(email_id,lang,topic) IS DISTINCT FROM true THEN
          RAISE EXCEPTION 'F2D3E2 unlock outside granted topic scope' USING ERRCODE='42501';
        END IF;
        SELECT EXISTS(SELECT 1 FROM public.kg_chart_topic_unlocks
          WHERE email=email_id AND language_code=lang AND topic_id=topic) INTO before_enabled;
        changed:=before_enabled IS DISTINCT FROM enabled;
        before_state:=jsonb_build_object('enabled',before_enabled);
        IF changed AND enabled THEN
          INSERT INTO public.kg_chart_topic_unlocks(email,language_code,topic_id) VALUES(email_id,lang,topic);
        ELSIF changed THEN
          DELETE FROM public.kg_chart_topic_unlocks WHERE email=email_id AND language_code=lang AND topic_id=topic;
        END IF;
        after_state:=jsonb_build_object('enabled',enabled);
      ELSE
        IF lang<>'*' AND NOT EXISTS(SELECT 1 FROM public.kg_chart_access_languages al
          JOIN public.kg_chart_languages l2 ON l2.code=al.language_code AND l2.is_active IS TRUE
          WHERE al.email=email_id AND al.language_code=lang) THEN
          RAISE EXCEPTION 'F2D3E2 denied target language' USING ERRCODE='42501';
        END IF;
        IF p_operation='path_reset' THEN
          -- Preserve all historical answers/completions/ratings/manual unlocks.
          -- Reset is an append-only cutoff for topic progression, not a wipe.
          SELECT max(reset_at) INTO previous_reset FROM public.kg_chart_progress_resets
            WHERE (email=email_id OR email IS NULL) AND (lang='*' OR language_code IN (lang,'*'));
          -- Keep the server clock's full precision. Evidence and completion
          -- use timestamptz too: rounding only this cutoff can place a later
          -- reset before an earlier completion within the same millisecond.
          IF previous_reset IS NOT NULL AND at_now<=previous_reset THEN
            RAISE EXCEPTION 'F2D3E2 historical reset cutoff requires reconciliation' USING ERRCODE='22023';
          END IF;
          INSERT INTO public.kg_chart_progress_resets(email,language_code,reset_at) VALUES(email_id,lang,at_now);
          before_state:=jsonb_build_object('reset_at',previous_reset);
          after_state:=jsonb_build_object('reset_at',at_now);
          changed:=true;
        ELSE
          IF NOT EXISTS(SELECT 1 FROM public.kg_chart_access_features g
             JOIN public.kg_chart_access_feature_catalog c ON c.feature_key=g.feature_key AND c.is_active IS TRUE
             WHERE g.email=email_id AND g.feature_key='quiz.words') THEN
            RAISE EXCEPTION 'F2D3E2 denied target word quiz feature' USING ERRCODE='42501';
          END IF;
          IF jsonb_typeof(item->'unlocked') IS DISTINCT FROM 'number' OR (item->>'unlocked') !~ '^[1-4]$'
             OR jsonb_typeof(item->'expected_level_version') IS DISTINCT FROM 'number'
             OR (item->>'expected_level_version') !~ '^(0|[1-9][0-9]*)$' THEN
            RAISE EXCEPTION 'F2D3E2 invalid level override' USING ERRCODE='22023';
          END IF;
          desired:=(item->>'unlocked')::int; expected_level_version:=(item->>'expected_level_version')::bigint;
          SELECT * INTO l FROM public.kg_chart_user_levels WHERE email=email_id AND language_code=lang FOR UPDATE;
          IF NOT FOUND THEN
            l.email:=email_id; l.language_code:=lang; l.level:=1; l.unlocked:=1; l.f2_level_version:=0;
          END IF;
          IF l.level NOT BETWEEN 1 AND 4 OR l.unlocked NOT BETWEEN 1 AND 4 OR l.level>l.unlocked THEN
            RAISE EXCEPTION 'F2D3E2 historical level requires reconciliation' USING ERRCODE='22023';
          END IF;
          IF l.f2_level_version IS DISTINCT FROM expected_level_version THEN
            RAISE EXCEPTION 'F2D3E2 stale level version' USING ERRCODE='40001';
          END IF;
          before_state:=kg_u4b2b_test_private.f2d3c_level_json(l)||
            jsonb_build_object('admin_cutoff_at',l.f2_admin_cutoff_at);
          changed:=desired<>l.unlocked;
          IF changed THEN
            INSERT INTO public.kg_chart_user_levels(email,language_code,level,unlocked,updated_at,f2_level_version,f2_admin_cutoff_at)
              VALUES(email_id,lang,least(l.level,desired),desired,at_now,l.f2_level_version+1,
                CASE WHEN desired<l.unlocked THEN at_now ELSE l.f2_admin_cutoff_at END)
              ON CONFLICT(email,language_code) DO UPDATE SET level=excluded.level,unlocked=excluded.unlocked,
                updated_at=excluded.updated_at,f2_level_version=excluded.f2_level_version,
                f2_admin_cutoff_at=excluded.f2_admin_cutoff_at RETURNING * INTO l;
          END IF;
          after_state:=kg_u4b2b_test_private.f2d3c_level_json(l)||
            jsonb_build_object('admin_cutoff_at',l.f2_admin_cutoff_at);
        END IF;
      END IF;
      IF changed THEN
        UPDATE public.kg_chart_access_profiles SET revision=revision+1,updated_at=now()
          WHERE email=email_id RETURNING revision INTO rev;
      END IF;
      results:=results||jsonb_build_array(jsonb_build_object('owner_id',owner_id,'language_code',lang,
        'topic_id',topic,'changed',changed,'previous_revision',expected_rev,'permission_revision',rev,
        'before',before_state,'after',after_state));
    END LOOP;
  END IF;
  INSERT INTO kg_u4b2b_test_private.f2d3e2_admin_events(event_id,actor_id,operation,request_hash,results)
    VALUES(p_event_id,actor,p_operation,hash,results);
  RETURN jsonb_build_object('event_id',p_event_id,'operation',p_operation,'results',results,'replayed',false);
END $$;

-- Preserve the previous public RPC signatures and grants exactly. No
-- function exposing arbitrary target identity or lifecycle data is added.
REVOKE ALL ON FUNCTION public.kg_chart_f2_admin_path_snapshot(text,text),
  public.kg_chart_f2_admin_path_control(uuid,text,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_f2_admin_path_snapshot(text,text),
  public.kg_chart_f2_admin_path_control(uuid,text,jsonb) TO authenticated;
COMMIT;
