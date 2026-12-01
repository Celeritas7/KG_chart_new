-- OL-R1A review-only overlay after exact OL1A/OL1B and all OL2 overlays.
-- No hosted installation or activation authorized. Original artifacts stay intact.
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('kg_chart_olr1a_new_learner_v1'));
DO $preflight$
DECLARE e record; f pg_proc%ROWTYPE; sig regprocedure;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.kg_chart_access_profiles'::regclass
   AND conname='kg_ol1a_legacy_only' AND convalidated AND pg_get_constraintdef(oid)='CHECK ((mode = ''legacy''::text))')
 OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners)
 OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.operation_context)
 OR to_regprocedure('public.kg_chart_ol2_admin_lifecycle_state(uuid,text)') IS NULL
 OR to_regprocedure('public.kg_chart_ol2_admin_managed_grants(uuid,text)') IS NULL
 OR to_regprocedure('public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)') IS NULL
 OR to_regclass(pg_get_serial_sequence('public.kg_chart_users','id')) IS DISTINCT FROM 'public.kg_chart_users_id_seq'::regclass THEN
  RAISE EXCEPTION 'OL-R1A requires the reviewed inactive identity and OL2 overlays' USING ERRCODE='55000';
 END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE (n.nspname='public' AND p.proname IN ('kg_chart_olr1a_review_new_learner','kg_chart_olr1a_enroll_new_learner'))
     OR (n.nspname='kg_chart_ol1b_private' AND p.proname IN ('olr1a_fresh_target','olr1a_chart_selection'))) THEN
  RAISE EXCEPTION 'OL-R1A object collision' USING ERRCODE='55000';
 END IF;
 -- The reviewed public history inventory is explicit. An unexpected new KG
 -- table needs an ownership/history review rather than assuming it is empty.
 IF (SELECT array_agg(c.relname::text ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname LIKE 'kg\_chart\_%' ESCAPE '\')
    IS DISTINCT FROM ARRAY[
      'kg_chart_access_draft_audit','kg_chart_access_feature_catalog','kg_chart_access_features','kg_chart_access_languages',
      'kg_chart_access_profiles','kg_chart_access_topics','kg_chart_admins','kg_chart_colour_phrases','kg_chart_flags',
      'kg_chart_languages','kg_chart_progress_resets','kg_chart_pronunciation_attempts','kg_chart_quiz_answers',
      'kg_chart_quiz_sessions','kg_chart_reviews','kg_chart_sentences','kg_chart_settings','kg_chart_topic_completions',
      'kg_chart_topic_translations','kg_chart_topic_unlocks','kg_chart_topics','kg_chart_user_levels','kg_chart_user_prefs',
      'kg_chart_user_ratings','kg_chart_users','kg_chart_vocabulary','kg_chart_vocabulary_translations']::text[] THEN
  RAISE EXCEPTION 'OL-R1A reviewed KG history table inventory drift' USING ERRCODE='55000';
 END IF;
 IF (SELECT array_agg(attname::text ORDER BY attname) FROM pg_attribute
    WHERE attrelid='public.kg_chart_users'::regclass AND attnum>0 AND NOT attisdropped)
    IS DISTINCT FROM ARRAY['created_at','email','id','name','review_languages','role']::text[] THEN
  RAISE EXCEPTION 'OL-R1A allowlist row shape drift' USING ERRCODE='55000';
 END IF;
 FOR e IN SELECT * FROM (VALUES
 ('kg_chart_ol1b_private.identity_guard()','v',$body$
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
END $body$),
 ('kg_chart_ol1b_private.identity_gate()','v',$body$
BEGIN PERFORM kg_chart_ol1b_private.lock_gate_exclusive(); RETURN NULL; END $body$),
 ('kg_chart_ol1b_private.profile_guard()','v',$body$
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
END $body$),
 ('kg_chart_ol1b_private.learner_guard()','v',$body$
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
END $body$),
 ('kg_chart_ol1b_private.complete_binding()','v',$body$
DECLARE l record;
BEGIN
  SELECT * INTO l FROM kg_chart_ol1b_private.learners WHERE uid=NEW.uid;
  IF NOT l.ready OR NOT EXISTS(SELECT 1 FROM public.kg_chart_access_profiles WHERE email=l.email AND mode='restricted')
    OR (l.state='revoked' AND EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email=l.email))
    OR (l.state<>'revoked' AND NOT EXISTS(SELECT 1 FROM public.kg_chart_users k WHERE email=l.email AND to_jsonb(k)=l.allowlist_row)) THEN
    RAISE EXCEPTION 'Incomplete managed binding' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $body$),
 ('kg_chart_ol1b_private.lock_gate_exclusive()','v',$body$
BEGIN
  -- Physical row version fences a waiting repeatable-read identity publisher.
  UPDATE kg_chart_ol1b_private.gate SET epoch=epoch WHERE singleton;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authorization gate unavailable' USING ERRCODE='42501'; END IF;
END $body$),
 ('kg_chart_ol1b_private.require_admin()','v',$body$
BEGIN
  PERFORM 1 FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=auth.uid() FOR SHARE OF u,k;
  IF kg_chart_ol1b_private.verified_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Verified allowlist administrator required' USING ERRCODE='42501';
  END IF;
  RETURN auth.uid();
END $body$),
 ('kg_chart_ol1b_private.caller()','s',$body$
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
END $body$),
 ('kg_chart_ol1b_private.verified_admin()','s',$body$
  SELECT coalesce((kg_chart_ol1b_private.caller()->>'role'='admin')
    AND EXISTS(SELECT 1 FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
      WHERE u.id=auth.uid() AND k.role='admin'),false)
$body$),
 ('kg_chart_ol1b_private.manifest(uuid,text)','s',$body$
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
END $body$),
 ('kg_chart_ol1b_private.validate_grants(text[],jsonb,text[])','s',$body$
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
END $body$),
 ('kg_chart_ol1b_private.replace_grants(text,text[],jsonb,text[])','v',$body$
BEGIN
  PERFORM kg_chart_ol1b_private.validate_grants(p_languages,p_topics,p_features);
  DELETE FROM public.kg_chart_access_topics WHERE email=p_email;
  DELETE FROM public.kg_chart_access_features WHERE email=p_email;
  DELETE FROM public.kg_chart_access_languages WHERE email=p_email;
  INSERT INTO public.kg_chart_access_languages SELECT p_email,x FROM unnest(p_languages) x;
  INSERT INTO public.kg_chart_access_topics SELECT p_email,x->>'language_code',x->>'topic_id' FROM jsonb_array_elements(p_topics) x;
  INSERT INTO public.kg_chart_access_features SELECT p_email,x FROM unnest(p_features) x;
END $body$),
 ('kg_chart_ol1b_private.audit_grants(text,bigint,text)','v',$body$
BEGIN
  INSERT INTO public.kg_chart_access_draft_audit(email,revision,changed_by,snapshot)
  SELECT p_email,p_revision,auth.uid(),jsonb_build_object('mode',p.mode,'publication',p_action,
    'languages',coalesce((SELECT jsonb_agg(language_code ORDER BY language_code) FROM public.kg_chart_access_languages WHERE email=p_email),'[]'),
    'topics',coalesce((SELECT jsonb_agg(jsonb_build_object('language_code',language_code,'topic_id',topic_id) ORDER BY language_code,topic_id) FROM public.kg_chart_access_topics WHERE email=p_email),'[]'),
    'features',coalesce((SELECT jsonb_agg(feature_key ORDER BY feature_key) FROM public.kg_chart_access_features WHERE email=p_email),'[]'))
  FROM public.kg_chart_access_profiles p WHERE p.email=p_email;
END $body$),
 ('kg_chart_ol1b_private.private_rules_valid()','s',$body$
DECLARE rules jsonb; r jsonb; x jsonb;
BEGIN
  SELECT value INTO rules FROM public.kg_chart_settings WHERE key='private_lessons';
  IF NOT FOUND THEN RETURN true; END IF;
  IF jsonb_typeof(rules) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(rules) LOOP
    IF jsonb_typeof(r) IS DISTINCT FROM 'object'
      OR (r ? 'emails' AND jsonb_typeof(r->'emails') IS DISTINCT FROM 'array')
      OR (r ? 'sentence_groups' AND jsonb_typeof(r->'sentence_groups') IS DISTINCT FROM 'array')
      OR (r ? 'topic_id' AND r->'topic_id'<>'null'::jsonb AND (jsonb_typeof(r->'topic_id')<>'string' OR nullif(btrim(r->>'topic_id'),'') IS NULL))
      OR (r ? 'language_code' AND r->'language_code'<>'null'::jsonb AND (jsonb_typeof(r->'language_code')<>'string' OR r->>'language_code' !~ '^[a-z]{2,3}$'))
    THEN RETURN false; END IF;
    FOR x IN SELECT value FROM jsonb_array_elements(coalesce(r->'emails','[]'::jsonb)) LOOP
      IF jsonb_typeof(x)<>'string' OR nullif(btrim(x#>>'{}'),'') IS NULL THEN RETURN false; END IF;
    END LOOP;
    FOR x IN SELECT value FROM jsonb_array_elements(coalesce(r->'sentence_groups','[]'::jsonb)) LOOP
      IF jsonb_typeof(x)<>'string' OR nullif(btrim(x#>>'{}'),'') IS NULL THEN RETURN false; END IF;
    END LOOP;
  END LOOP;
  RETURN true;
END $body$),
 ('kg_chart_ol1b_private.publish_source()','v',$body$
DECLARE removed bigint:=0; added bigint:=0; next_epoch bigint; p record;
  affected jsonb:='[]'::jsonb; snap jsonb; c jsonb; actor uuid; actor_kind text;
BEGIN
  IF TG_WHEN<>'AFTER' OR TG_LEVEL<>'STATEMENT' THEN
    RAISE EXCEPTION 'Invalid authorization publication trigger' USING ERRCODE='42501'; END IF;
  IF TG_OP='INSERT' THEN
    SELECT count(*) INTO added FROM new_rows n WHERE kg_chart_ol1b_private.source_image(TG_TABLE_NAME,to_jsonb(n)) IS NOT NULL;
  ELSIF TG_OP='DELETE' THEN
    SELECT count(*) INTO removed FROM old_rows o WHERE kg_chart_ol1b_private.source_image(TG_TABLE_NAME,to_jsonb(o)) IS NOT NULL;
  ELSE
    SELECT count(*) INTO removed FROM (
      SELECT kg_chart_ol1b_private.source_image(TG_TABLE_NAME,to_jsonb(o)) value FROM old_rows o
      EXCEPT ALL SELECT kg_chart_ol1b_private.source_image(TG_TABLE_NAME,to_jsonb(n)) FROM new_rows n
    ) d WHERE value IS NOT NULL;
    SELECT count(*) INTO added FROM (
      SELECT kg_chart_ol1b_private.source_image(TG_TABLE_NAME,to_jsonb(n)) value FROM new_rows n
      EXCEPT ALL SELECT kg_chart_ol1b_private.source_image(TG_TABLE_NAME,to_jsonb(o)) FROM old_rows o
    ) d WHERE value IS NOT NULL;
  END IF;
  IF removed=0 AND added=0 THEN RETURN NULL; END IF;
  UPDATE kg_chart_ol1b_private.gate SET epoch=epoch+1 WHERE singleton RETURNING epoch INTO next_epoch;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authorization gate missing' USING ERRCODE='42501'; END IF;
  FOR p IN SELECT x.* FROM public.kg_chart_access_profiles x
    WHERE NOT EXISTS(SELECT 1 FROM kg_chart_ol1b_private.operation_context z
      WHERE z.transaction_id=txid_current() AND z.email=x.email AND z.kind IN ('lifecycle','adopt'))
    ORDER BY email FOR UPDATE LOOP
    IF p.revision=9007199254740991 AND EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners l
       WHERE l.email=p.email AND l.state IN ('disabled','revoked')) THEN CONTINUE; END IF;
    IF p.revision>=9007199254740990 THEN
      RAISE EXCEPTION 'Permission publication revision exhausted' USING ERRCODE='22003'; END IF;
    UPDATE public.kg_chart_access_profiles SET revision=revision+1,updated_at=now() WHERE email=p.email;
    snap:=jsonb_build_object('email',p.email,'mode',p.mode,'revision',p.revision+1,
      'languages',coalesce((SELECT jsonb_agg(language_code ORDER BY language_code) FROM public.kg_chart_access_languages WHERE email=p.email),'[]'::jsonb),
      'topics',coalesce((SELECT jsonb_agg(jsonb_build_object('language_code',language_code,'topic_id',topic_id) ORDER BY language_code,topic_id)
        FROM public.kg_chart_access_topics WHERE email=p.email),'[]'::jsonb),
      'features',coalesce((SELECT jsonb_agg(feature_key ORDER BY feature_key) FROM public.kg_chart_access_features WHERE email=p.email),'[]'::jsonb));
    affected:=affected||jsonb_build_array(snap);
  END LOOP;
  c:=kg_chart_ol1b_private.caller();
  actor:=CASE WHEN c IS NOT NULL THEN (c->>'uid')::uuid END;
  actor_kind:=CASE WHEN c IS NULL THEN 'maintenance_or_unverified' WHEN kg_chart_ol1b_private.verified_admin() THEN 'verified_admin' ELSE 'verified_account' END;
  INSERT INTO kg_chart_ol1b_private.source_audit(epoch,source_name,operation,removed_rows,added_rows,profiles,actor_id,actor_kind,transaction_id)
    VALUES(next_epoch,TG_TABLE_SCHEMA||'.'||TG_TABLE_NAME,TG_OP,removed,added,affected,actor,actor_kind,txid_current());
  RETURN NULL;
END $body$),
 ('kg_chart_ol1b_private.source_image(text,jsonb)','i',$body$
  SELECT CASE p_table
    WHEN 'users' THEN jsonb_build_object('id',p_row->'id','email',p_row->'email','confirmed',p_row->'email_confirmed_at')
    WHEN 'kg_chart_users' THEN p_row-ARRAY['name','created_at']
    WHEN 'kg_chart_settings' THEN CASE WHEN p_row->>'key' IN
      ('private_lessons','unlock_rules','pronunciation_daily_limit','admin_bypass_lock') THEN p_row-'updated_at' ELSE NULL END
    ELSE p_row-ARRAY['updated_at','created_at'] END;
$body$),
 ('kg_chart_ol1b_private.learner_write_gate()','v',$body$
BEGIN
  PERFORM kg_chart_ol1b_private.lock_gate_shared();
  IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'KG history truncate is not authorized' USING ERRCODE='42501'; END IF;
  RETURN NULL;
END $body$)
 ) AS x(signature,volatility,body) LOOP
  sig:=to_regprocedure(e.signature);
  SELECT * INTO f FROM pg_proc WHERE oid=sig;
  IF NOT FOUND OR f.prosrc IS DISTINCT FROM e.body
    OR f.prosecdef IS DISTINCT FROM (e.signature<>'kg_chart_ol1b_private.source_image(text,jsonb)')
    OR f.provolatile::text IS DISTINCT FROM e.volatility
    OR NOT coalesce(f.proconfig @> ARRAY['search_path=pg_catalog'],false)
    OR f.proowner IS DISTINCT FROM (SELECT oid FROM pg_roles WHERE rolname=current_user) THEN
   RAISE EXCEPTION 'OL-R1A reviewed helper drift: %',e.signature USING ERRCODE='55000';
  END IF;
 END LOOP;
 FOR e IN SELECT * FROM (VALUES
  ('auth.users','kg_ol1b_identity_gate','kg_chart_ol1b_private.identity_gate()'),
  ('auth.users','kg_ol1b_identity_guard','kg_chart_ol1b_private.identity_guard()'),
  ('public.kg_chart_users','kg_ol1b_identity_gate','kg_chart_ol1b_private.identity_gate()'),
  ('public.kg_chart_users','kg_ol1b_identity_guard','kg_chart_ol1b_private.identity_guard()'),
  ('public.kg_chart_users','ol1b_publish_insert','kg_chart_ol1b_private.publish_source()'),
  ('public.kg_chart_admins','kg_ol1b_identity_guard','kg_chart_ol1b_private.identity_guard()'),
  ('public.kg_chart_access_profiles','kg_ol1b_profile_guard','kg_chart_ol1b_private.profile_guard()'),
  ('kg_chart_ol1b_private.learners','kg_ol1b_learner_guard','kg_chart_ol1b_private.learner_guard()'),
  ('kg_chart_ol1b_private.learners','kg_ol1b_complete_binding','kg_chart_ol1b_private.complete_binding()')
 ) AS x(relation,trigger_name,signature) LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass(e.relation)
      AND tgname=e.trigger_name AND tgfoid=to_regprocedure(e.signature) AND tgenabled='O') THEN
   RAISE EXCEPTION 'OL-R1A required trigger drift: %.%',e.relation,e.trigger_name USING ERRCODE='55000';
  END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='kg_chart_ol1b_private.learners'::regclass
   AND tgname='kg_ol1b_complete_binding' AND tgdeferrable AND tginitdeferred) THEN
  RAISE EXCEPTION 'OL-R1A binding constraint drift' USING ERRCODE='55000';
 END IF;
END $preflight$;

-- The only existing helper change: permit the exact staged, not-ready
-- first-admission row in addition to the unchanged lifecycle restore.
-- No caller-controlled flag, public write or altered legacy admission path.
CREATE OR REPLACE FUNCTION kg_chart_ol1b_private.identity_guard()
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
        WHERE transaction_id=txid_current() AND email=l.email AND uid=l.uid
          AND (kind='lifecycle' OR (TG_OP='INSERT' AND kind='adopt' AND previous_revision=0 AND revision=1
            AND actor=auth.uid() AND NOT l.ready AND l.state='active'
            AND NOT EXISTS(SELECT 1 FROM public.kg_chart_access_profiles WHERE email=l.email)));
      IF TG_OP='DELETE' THEN
        IF ctx.uid IS NULL OR newj IS NOT NULL THEN RAISE EXCEPTION 'Use managed lifecycle removal' USING ERRCODE='42501'; END IF;
      ELSIF TG_OP='INSERT' THEN
        IF ctx.uid IS NULL OR newj IS DISTINCT FROM l.allowlist_row THEN
          RAISE EXCEPTION 'Exact managed lifecycle restoration or staged first enrollment required' USING ERRCODE='42501'; END IF;
      ELSIF newj->>'email' IS DISTINCT FROM oldj->>'email' OR newj->>'role' IS DISTINCT FROM 'operator'
        OR newj IS DISTINCT FROM oldj THEN
        RAISE EXCEPTION 'Managed allowlist metadata is retained' USING ERRCODE='42501';
      END IF;
    END LOOP;
    IF TG_OP<>'DELETE' THEN INSERT INTO kg_chart_ol1b_private.anchors(email) VALUES(NEW.email) ON CONFLICT DO NOTHING; END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;

CREATE FUNCTION kg_chart_ol1b_private.olr1a_fresh_target(p_uid uuid,p_email text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE actor uuid;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN
  RAISE EXCEPTION 'First enrollment requires READ COMMITTED' USING ERRCODE='40001'; END IF;
 PERFORM kg_chart_ol1b_private.lock_gate_exclusive();
 actor:=kg_chart_ol1b_private.require_admin();
 IF p_uid IS NULL OR p_email IS NULL OR p_email<>lower(btrim(p_email)) OR length(p_email)>254
   OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+$' THEN
  RAISE EXCEPTION 'Explicit canonical UID/email required' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM auth.users u WHERE u.id=p_uid AND lower(u.email)=p_email AND u.email_confirmed_at IS NOT NULL FOR SHARE;
 IF NOT FOUND OR (SELECT count(*) FROM auth.users WHERE lower(email)=p_email)<>1
   OR EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email=p_email)
   OR EXISTS(SELECT 1 FROM public.kg_chart_admins WHERE user_id=p_uid)
   OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.anchors WHERE email=p_email)
   OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners WHERE uid=p_uid OR email=p_email OR enrolled_by=p_uid)
   OR EXISTS(SELECT 1 FROM public.kg_chart_access_profiles WHERE email=p_email)
   OR EXISTS(SELECT 1 FROM public.kg_chart_access_draft_audit WHERE email=p_email OR changed_by=p_uid)
   OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.lifecycle_audit l WHERE l.uid=p_uid OR l.email=p_email OR l.actor=p_uid)
   OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.source_audit WHERE actor_id=p_uid)
   OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.save_receipts WHERE uid=p_uid)
   OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.record_versions WHERE uid=p_uid)
   OR EXISTS(SELECT 1 FROM public.kg_chart_quiz_sessions WHERE user_id=p_uid)
   OR EXISTS(SELECT 1 FROM public.kg_chart_user_ratings WHERE user_id=p_uid)
   OR EXISTS(SELECT 1 FROM public.kg_chart_topic_completions WHERE user_id=p_uid)
   OR EXISTS(SELECT 1 FROM public.kg_chart_user_prefs WHERE user_id=p_uid)
   OR EXISTS(SELECT 1 FROM public.kg_chart_pronunciation_attempts WHERE user_id=p_uid)
   OR EXISTS(SELECT 1 FROM public.kg_chart_reviews WHERE user_id=p_uid OR lower(reviewer_email)=p_email)
   OR EXISTS(SELECT 1 FROM public.kg_chart_user_levels WHERE lower(email)=p_email)
   OR EXISTS(SELECT 1 FROM public.kg_chart_topic_unlocks WHERE lower(email)=p_email)
   OR EXISTS(SELECT 1 FROM public.kg_chart_progress_resets WHERE lower(email)=p_email) THEN
  RAISE EXCEPTION 'Unique confirmed previously unadmitted identity without known history required; use reviewed existing-user path for historical accounts' USING ERRCODE='42501';
 END IF;
 RETURN actor;
END $$;

-- Validate the deliberately narrow initial release. A private exclusion is
-- checked against the exact current target email, not the administrator.
CREATE FUNCTION kg_chart_ol1b_private.olr1a_chart_selection(p_email text,p_languages text[],p_topics jsonb)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE rules jsonb; t jsonb;
BEGIN
 PERFORM kg_chart_ol1b_private.validate_grants(p_languages,p_topics,ARRAY['chart']);
 IF cardinality(p_languages)=0 OR jsonb_array_length(p_topics)=0
    OR EXISTS(SELECT 1 FROM unnest(p_languages) l WHERE l !~ '^[a-z]{2,3}$'
         OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_topics) x WHERE x->>'language_code'=l))
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_topics) x
      WHERE (SELECT count(*) FROM jsonb_object_keys(x))<>2
       OR length(x->>'topic_id') NOT BETWEEN 1 AND 50
       OR NOT EXISTS(SELECT 1 FROM public.kg_chart_topics k WHERE k.id=x->>'topic_id' AND k.is_hidden IS FALSE)) THEN
  RAISE EXCEPTION 'Complete visible translated Chart selection required' USING ERRCODE='22023'; END IF;
 IF NOT kg_chart_ol1b_private.private_rules_valid() THEN
  RAISE EXCEPTION 'Private lesson configuration unavailable' USING ERRCODE='42501'; END IF;
 SELECT value INTO rules FROM public.kg_chart_settings WHERE key='private_lessons';
 FOR t IN SELECT value FROM jsonb_array_elements(p_topics) LOOP
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(rules,'[]'::jsonb)) r
   WHERE coalesce(r->>'language_code',t->>'language_code')=t->>'language_code' AND r->>'topic_id'=t->>'topic_id'
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(coalesce(r->'emails','[]'::jsonb)) m WHERE lower(m)=p_email)) THEN
   RAISE EXCEPTION 'Selected Chart topic is unavailable to this learner' USING ERRCODE='42501'; END IF;
 END LOOP;
END $$;

-- Read-only preparation; never add an Auth identity or an allowlist row.
-- The consistency digest is opaque and is not independent ownership proof.
CREATE FUNCTION public.kg_chart_olr1a_review_new_learner(p_uid uuid,p_email text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE actor uuid; review jsonb;
BEGIN
 actor:=kg_chart_ol1b_private.olr1a_fresh_target(p_uid,p_email);
 review:=kg_chart_ol1b_private.manifest(p_uid,p_email);
 IF (review->>'revision')::bigint IS DISTINCT FROM 0 OR (review->>'revision_floor')::bigint IS DISTINCT FROM 0 THEN
  RAISE EXCEPTION 'Fresh identity review changed' USING ERRCODE='40001'; END IF;
 RETURN jsonb_build_object('contract',1,'actor_id',actor,'uid',p_uid,'email',p_email,
   'expected_revision',0,'review_digest',review->>'digest','feature','chart');
END $$;

CREATE FUNCTION public.kg_chart_olr1a_enroll_new_learner(
 p_uid uuid,p_email text,p_review_digest text,p_review_reference text,p_expected_revision bigint,
 p_languages text[],p_topics jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE actor uuid; review jsonb; allowrow public.kg_chart_users%ROWTYPE; savedrow jsonb; insertedrow jsonb;
BEGIN
 actor:=kg_chart_ol1b_private.olr1a_fresh_target(p_uid,p_email);
 IF p_expected_revision IS DISTINCT FROM 0 THEN
  RAISE EXCEPTION 'First enrollment expects revision zero' USING ERRCODE='40001'; END IF;
 IF p_review_digest IS NULL OR p_review_digest !~ '^[0-9a-f]{64}$'
   OR p_review_reference IS NULL OR length(btrim(p_review_reference)) NOT BETWEEN 1 AND 500 THEN
  RAISE EXCEPTION 'Exact review digest and independent identity/ownership review reference required' USING ERRCODE='22023'; END IF;
 review:=kg_chart_ol1b_private.manifest(p_uid,p_email);
 IF p_review_digest IS DISTINCT FROM review->>'digest' OR (review->>'revision')::bigint IS DISTINCT FROM 0
   OR (review->>'revision_floor')::bigint IS DISTINCT FROM 0 THEN
  RAISE EXCEPTION 'First enrollment review changed' USING ERRCODE='40001'; END IF;
 PERFORM kg_chart_ol1b_private.olr1a_chart_selection(p_email,p_languages,p_topics);

 -- Binding FIRST. The existing caller() treats a not-ready binding as denied,
 -- even within the enclosing transaction. No new observable legacy account.
 -- Sequence consumption on rollback is normal; no existing IDs are changed.
 allowrow.id:=nextval('public.kg_chart_users_id_seq'::regclass);
 allowrow.email:=p_email; allowrow.role:='operator'; allowrow.name:=NULL;
 allowrow.created_at:=now(); allowrow.review_languages:=ARRAY[]::text[];
 savedrow:=to_jsonb(allowrow);
 INSERT INTO kg_chart_ol1b_private.anchors(email) VALUES(p_email);
 INSERT INTO kg_chart_ol1b_private.operation_context(transaction_id,email,kind,uid,actor,previous_revision,revision)
   VALUES(txid_current(),p_email,'adopt',p_uid,actor,0,1);
 INSERT INTO kg_chart_ol1b_private.learners(uid,email,state,ready,allowlist_row,enrolled_by)
   VALUES(p_uid,p_email,'active',false,savedrow,actor);
 INSERT INTO public.kg_chart_users AS k(id,email,role,name,created_at,review_languages)
   VALUES(allowrow.id,allowrow.email,allowrow.role,allowrow.name,allowrow.created_at,allowrow.review_languages)
   RETURNING to_jsonb(k) INTO insertedrow;
 IF insertedrow IS DISTINCT FROM savedrow THEN RAISE EXCEPTION 'Staged allowlist row changed' USING ERRCODE='40001'; END IF;

 -- The retained legacy-only CHECK deliberately rejects this insertion until
 -- a separately authorized activation. That failure rolls back all prior rows.
 INSERT INTO public.kg_chart_access_profiles(email,mode,revision) VALUES(p_email,'restricted',1);
 PERFORM kg_chart_ol1b_private.replace_grants(p_email,p_languages,p_topics,ARRAY['chart']);
 PERFORM kg_chart_ol1b_private.audit_grants(p_email,1,'atomic_first_enrollment');
 INSERT INTO kg_chart_ol1b_private.lifecycle_audit(uid,email,revision,previous_revision,from_state,to_state,actor,details)
   VALUES(p_uid,p_email,1,0,'unbound','active',actor,jsonb_build_object(
    'enrollment','atomic_first_enrollment','review',review,'review_reference',btrim(p_review_reference)));
 UPDATE kg_chart_ol1b_private.learners SET ready=true WHERE uid=p_uid AND email=p_email AND NOT ready;
 IF NOT FOUND THEN RAISE EXCEPTION 'Staged binding disappeared' USING ERRCODE='40001'; END IF;
 DELETE FROM kg_chart_ol1b_private.operation_context WHERE transaction_id=txid_current() AND email=p_email;
 RETURN jsonb_build_object('contract',1,'actor_id',actor,'uid',p_uid,'email',p_email,
   'mode','restricted','state','active','revision',1,'review_digest',p_review_digest);
END $$;

REVOKE ALL ON FUNCTION kg_chart_ol1b_private.olr1a_fresh_target(uuid,text),
 kg_chart_ol1b_private.olr1a_chart_selection(text,text[],jsonb),
 public.kg_chart_olr1a_review_new_learner(uuid,text),
 public.kg_chart_olr1a_enroll_new_learner(uuid,text,text,text,bigint,text[],jsonb)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_olr1a_review_new_learner(uuid,text),
 public.kg_chart_olr1a_enroll_new_learner(uuid,text,text,text,bigint,text[],jsonb) TO authenticated;
DO $acl$
DECLARE sig text; role_name text; allowed boolean;
BEGIN
 FOREACH sig IN ARRAY ARRAY['kg_chart_ol1b_private.identity_guard()','kg_chart_ol1b_private.olr1a_fresh_target(uuid,text)',
    'kg_chart_ol1b_private.olr1a_chart_selection(text,text[],jsonb)','public.kg_chart_olr1a_review_new_learner(uuid,text)',
    'public.kg_chart_olr1a_enroll_new_learner(uuid,text,text,text,bigint,text[],jsonb)'] LOOP
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   allowed:=role_name='authenticated' AND sig LIKE 'public.%';
   IF has_function_privilege(role_name,sig,'EXECUTE') IS DISTINCT FROM allowed THEN
    RAISE EXCEPTION 'OL-R1A inherited execution privilege mismatch: % %',role_name,sig USING ERRCODE='55000';
   END IF;
  END LOOP;
 END LOOP;
END $acl$;
COMMIT;
