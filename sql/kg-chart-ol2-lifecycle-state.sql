-- Review-only additive OL-2 lifecycle state read. No hosted installation or activation.
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('kg_chart_ol2_admin_lifecycle_state_v1'));
DO $preflight$
DECLARE e record; proc pg_proc%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.kg_chart_access_profiles'::regclass
    AND conname='kg_ol1a_legacy_only' AND convalidated AND pg_get_constraintdef(oid)='CHECK ((mode = ''legacy''::text))')
 OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners)
 OR to_regprocedure('public.kg_chart_ol2_admin_managed_grants(uuid,text)') IS NULL
 OR to_regprocedure('public.kg_chart_ol2_my_chart_catalog()') IS NULL
 OR to_regprocedure('public.kg_chart_ol2_my_chart_topic(bigint,text,text)') IS NULL THEN
   RAISE EXCEPTION 'OL2 lifecycle requires inactive reviewed prerequisites' USING ERRCODE='55000'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc q JOIN pg_namespace n ON n.oid=q.pronamespace
    WHERE n.nspname='public' AND q.proname='kg_chart_ol2_admin_lifecycle_state') THEN
   RAISE EXCEPTION 'OL2 admin read object collision' USING ERRCODE='55000'; END IF;
 FOR e IN SELECT * FROM (VALUES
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
('kg_chart_ol1b_private.require_admin()','v',$body$
BEGIN
  PERFORM 1 FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=auth.uid() FOR SHARE OF u,k;
  IF kg_chart_ol1b_private.verified_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Verified allowlist administrator required' USING ERRCODE='42501';
  END IF;
  RETURN auth.uid();
END $body$),
('kg_chart_ol1b_private.lock_gate_shared()','v',$body$
BEGIN
  PERFORM 1 FROM kg_chart_ol1b_private.gate WHERE singleton FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authorization gate unavailable' USING ERRCODE='42501'; END IF;
END $body$),
('kg_chart_ol1b_private.lock_gate_exclusive()','v',$body$
BEGIN
  -- Physical row version fences a waiting repeatable-read identity publisher.
  UPDATE kg_chart_ol1b_private.gate SET epoch=epoch WHERE singleton;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authorization gate unavailable' USING ERRCODE='42501'; END IF;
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
('public.kg_chart_ol1b_replace_grants(uuid,text,bigint,text[],jsonb,text[])','v',$body$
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
('kg_chart_ol1b_private.source_gate()','v',$body$
BEGIN
  IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'KG authorization truncate is not authorized' USING ERRCODE='42501'; END IF;
  PERFORM epoch FROM kg_chart_ol1b_private.gate WHERE singleton FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authorization gate missing' USING ERRCODE='42501'; END IF;
  RETURN NULL;
END $body$)
,
('public.kg_chart_ol1b_learner_lifecycle(uuid,text,bigint,text,text[],jsonb,text[])','v',$body$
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
END $body$),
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
('public.kg_chart_ol2_admin_managed_grants(uuid,text)','v',$body$
DECLARE actor uuid; rev bigint; langs jsonb; topics jsonb; features jsonb;
 available_languages jsonb; available_topics jsonb; chart_available boolean; result jsonb;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN
   RAISE EXCEPTION 'Managed administrator read requires READ COMMITTED' USING ERRCODE='40001'; END IF;
 PERFORM kg_chart_ol1b_private.lock_gate_shared();
 actor:=kg_chart_ol1b_private.require_admin();
 IF p_uid IS NULL OR p_email IS NULL OR p_email<>lower(btrim(p_email))
    OR length(p_email)>254 OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+$' THEN
   RAISE EXCEPTION 'Explicit canonical UID/email required' USING ERRCODE='22023'; END IF;
 SELECT p.revision INTO rev FROM kg_chart_ol1b_private.learners l
   JOIN public.kg_chart_access_profiles p ON p.email=l.email
   JOIN public.kg_chart_users k ON k.email=l.email
   JOIN auth.users u ON u.id=l.uid AND lower(u.email)=l.email
   WHERE l.uid=p_uid AND l.email=p_email AND l.ready AND l.state='active'
     AND p.mode='restricted' AND k.role='operator' AND u.email_confirmed_at IS NOT NULL
     AND (SELECT count(*) FROM auth.users a WHERE lower(a.email)=p_email)=1
     AND NOT EXISTS(SELECT 1 FROM public.kg_chart_admins a WHERE a.user_id=l.uid);
 IF NOT FOUND OR rev NOT BETWEEN 1 AND 9007199254740990 THEN
   RAISE EXCEPTION 'Active exact managed learner required' USING ERRCODE='42501'; END IF;
 -- Complete stored grants, not effective scope. Preserve visibility of held
 -- features and unavailable stored choices, without private membership data.
 SELECT coalesce(jsonb_agg(language_code ORDER BY language_code),'[]') INTO langs FROM public.kg_chart_access_languages WHERE email=p_email;
 SELECT coalesce(jsonb_agg(jsonb_build_object('language_code',language_code,'topic_id',topic_id)
   ORDER BY language_code,topic_id),'[]') INTO topics FROM public.kg_chart_access_topics WHERE email=p_email;
 SELECT coalesce(jsonb_agg(feature_key ORDER BY feature_key),'[]') INTO features FROM public.kg_chart_access_features WHERE email=p_email;
 SELECT coalesce(jsonb_agg(code ORDER BY code),'[]') INTO available_languages FROM public.kg_chart_languages WHERE is_active IS TRUE;
 SELECT coalesce(jsonb_agg(jsonb_build_object('language_code',tt.language_code,'topic_id',tt.topic_id)
   ORDER BY tt.language_code,tt.topic_id),'[]') INTO available_topics
   FROM public.kg_chart_topic_translations tt JOIN public.kg_chart_topics t ON t.id=tt.topic_id
   JOIN public.kg_chart_languages l ON l.code=tt.language_code
   WHERE t.is_hidden IS FALSE AND l.is_active IS TRUE;
 SELECT EXISTS(SELECT 1 FROM public.kg_chart_access_feature_catalog WHERE feature_key='chart' AND is_active) INTO chart_available;
 IF jsonb_array_length(langs)>100 OR jsonb_array_length(topics)>2000 OR jsonb_array_length(features)>100
 OR jsonb_array_length(available_languages)>100 OR jsonb_array_length(available_topics)>2000 THEN
   RAISE EXCEPTION 'Managed grant projection exceeds reviewed bounds' USING ERRCODE='54000'; END IF;
 result:=jsonb_build_object('contract',1,'actor_id',actor,'uid',p_uid,'email',p_email,
   'mode','restricted','state','active','revision',rev,'languages',langs,'topics',topics,'features',features,
   'available_languages',available_languages,'available_topics',available_topics,'chart_available',chart_available);
 IF octet_length(result::text)>2097152 THEN RAISE EXCEPTION 'Managed grant projection exceeds reviewed byte bound' USING ERRCODE='54000'; END IF;
 RETURN result;
END $body$)
 ) AS x(signature,volatility,body) LOOP
   SELECT * INTO proc FROM pg_proc WHERE oid=to_regprocedure(e.signature);
   IF NOT FOUND OR proc.prosrc IS DISTINCT FROM e.body OR NOT proc.prosecdef
      OR proc.provolatile::text IS DISTINCT FROM e.volatility
      OR NOT coalesce(proc.proconfig @> ARRAY['search_path=pg_catalog'],false)
      OR proc.proowner IS DISTINCT FROM (SELECT oid FROM pg_roles WHERE rolname=current_user) THEN
     RAISE EXCEPTION 'OL2 admin reviewed helper drift: %',e.signature USING ERRCODE='55000'; END IF;
 END LOOP;
END $preflight$;

-- Exact retained UID/email, including revoked accounts absent from allowlist.
-- This projection does not expose an Auth roster or the retained raw row.
-- Closing remains possible for an unconfirmed retained identity; restoration
-- requires current confirmed identity and the reviewed Chart-only selection.
CREATE FUNCTION public.kg_chart_ol2_admin_lifecycle_state(p_uid uuid,p_email text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; l record; rev bigint; langs jsonb; topics jsonb; features jsonb;
 available_languages jsonb:='[]'; available_topics jsonb:='[]'; identity_verified boolean;
 restore_available boolean:=false; last_transition jsonb; result jsonb;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN
   RAISE EXCEPTION 'Lifecycle read requires READ COMMITTED' USING ERRCODE='40001'; END IF;
 PERFORM kg_chart_ol1b_private.lock_gate_shared();
 actor:=kg_chart_ol1b_private.require_admin();
 IF p_uid IS NULL OR p_email IS NULL OR p_email<>lower(btrim(p_email))
    OR length(p_email)>254 OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+$' THEN
   RAISE EXCEPTION 'Explicit canonical UID/email required' USING ERRCODE='22023'; END IF;
 SELECT x.* INTO l FROM kg_chart_ol1b_private.learners x WHERE x.uid=p_uid AND x.email=p_email AND x.ready;
 IF NOT FOUND OR l.state NOT IN ('active','disabled','revoked')
   OR l.allowlist_row->>'email' IS DISTINCT FROM p_email OR l.allowlist_row->>'role' IS DISTINCT FROM 'operator'
   OR (l.state='revoked' AND EXISTS(SELECT 1 FROM public.kg_chart_users k WHERE k.email=p_email))
   OR (l.state<>'revoked' AND NOT EXISTS(SELECT 1 FROM public.kg_chart_users k WHERE k.email=p_email AND to_jsonb(k)=l.allowlist_row))
   OR EXISTS(SELECT 1 FROM public.kg_chart_admins a WHERE a.user_id=p_uid) THEN
   RAISE EXCEPTION 'Exact retained managed binding required' USING ERRCODE='42501'; END IF;
 SELECT p.revision INTO rev FROM public.kg_chart_access_profiles p WHERE p.email=p_email AND p.mode='restricted';
 IF NOT FOUND OR rev NOT BETWEEN 1 AND 9007199254740991 OR (rev=9007199254740991 AND l.state='active') THEN
   RAISE EXCEPTION 'Valid managed lifecycle revision required' USING ERRCODE='42501'; END IF;
 SELECT jsonb_build_object('actor_id',a.actor,'revision',a.revision,'previous_revision',a.previous_revision,
   'from_state',a.from_state,'to_state',a.to_state) INTO last_transition
   FROM kg_chart_ol1b_private.lifecycle_audit a WHERE a.uid=p_uid AND a.email=p_email ORDER BY a.revision DESC LIMIT 1;
 IF last_transition IS NULL OR (last_transition->>'revision')::bigint>rev
   OR last_transition->>'to_state' IS DISTINCT FROM l.state
   OR (rev=9007199254740991 AND (last_transition->>'revision')::bigint<>rev) THEN
   RAISE EXCEPTION 'Retained lifecycle audit inconsistent' USING ERRCODE='42501'; END IF;
 SELECT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p_uid AND lower(u.email)=p_email AND u.email_confirmed_at IS NOT NULL)
   AND (SELECT count(*) FROM auth.users u WHERE lower(u.email)=p_email)=1 INTO identity_verified;
 SELECT coalesce(jsonb_agg(language_code ORDER BY language_code),'[]') INTO langs FROM public.kg_chart_access_languages WHERE email=p_email;
 SELECT coalesce(jsonb_agg(jsonb_build_object('language_code',language_code,'topic_id',topic_id)
   ORDER BY language_code,topic_id),'[]') INTO topics FROM public.kg_chart_access_topics WHERE email=p_email;
 SELECT coalesce(jsonb_agg(feature_key ORDER BY feature_key),'[]') INTO features FROM public.kg_chart_access_features WHERE email=p_email;
 IF jsonb_array_length(langs)>100 OR jsonb_array_length(topics)>2000 OR jsonb_array_length(features)>100 THEN
   RAISE EXCEPTION 'Stored lifecycle grants exceed reviewed bounds' USING ERRCODE='54000'; END IF;
 -- Optional catalog is only for a potentially restorable closed learner.
 -- Oversize or empty catalogs withhold restoration, not emergency closure.
 IF l.state IN ('disabled','revoked') AND identity_verified AND rev<9007199254740990
   AND features='["chart"]'::jsonb
   AND EXISTS(SELECT 1 FROM public.kg_chart_access_feature_catalog WHERE feature_key='chart' AND is_active) THEN
   SELECT coalesce(jsonb_agg(code ORDER BY code),'[]') INTO available_languages
     FROM (SELECT code FROM public.kg_chart_languages WHERE is_active IS TRUE ORDER BY code LIMIT 101) s;
   SELECT coalesce(jsonb_agg(jsonb_build_object('language_code',language_code,'topic_id',topic_id)
     ORDER BY language_code,topic_id),'[]') INTO available_topics
     FROM (SELECT tt.language_code,tt.topic_id FROM public.kg_chart_topic_translations tt
       JOIN public.kg_chart_topics t ON t.id=tt.topic_id JOIN public.kg_chart_languages g ON g.code=tt.language_code
       WHERE t.is_hidden IS FALSE AND g.is_active IS TRUE ORDER BY tt.language_code,tt.topic_id LIMIT 2001) s;
   restore_available:=jsonb_array_length(available_languages) BETWEEN 1 AND 100
     AND jsonb_array_length(available_topics) BETWEEN 1 AND 2000;
   IF NOT restore_available THEN available_languages:='[]';available_topics:='[]'; END IF;
 END IF;
 result:=jsonb_build_object('contract',1,'actor_id',actor,'uid',p_uid,'email',p_email,
   'mode','restricted','state',l.state,'revision',rev,'languages',langs,'topics',topics,'features',features,
   'available_languages',available_languages,'available_topics',available_topics,'identity_verified',identity_verified,
   'restore_available',restore_available,'last_transition',last_transition);
 IF octet_length(result::text)>2097152 THEN
   RAISE EXCEPTION 'Lifecycle projection exceeds reviewed byte bound' USING ERRCODE='54000'; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.kg_chart_ol2_admin_lifecycle_state(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_ol2_admin_lifecycle_state(uuid,text) TO authenticated;
DO $acl$
DECLARE role_name text;
BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(role_name,'public.kg_chart_ol2_admin_lifecycle_state(uuid,text)','EXECUTE') IS DISTINCT FROM (role_name='authenticated') THEN
     RAISE EXCEPTION 'Unexpected effective OL2 lifecycle read access: %',role_name USING ERRCODE='42501'; END IF;
 END LOOP;
END $acl$;
COMMIT;
