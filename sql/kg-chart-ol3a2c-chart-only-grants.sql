-- OL-3A2C source-reviewed additive overlay, after OL-R1A.
-- Inactive review only. No production installation, activation, or grant migration.
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('kg_chart_ol3a2c_chart_only_v1'));
DO $preflight$
DECLARE e record; f pg_proc%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.kg_chart_access_profiles'::regclass
   AND conname='kg_ol1a_legacy_only' AND convalidated AND pg_get_constraintdef(oid)='CHECK ((mode = ''legacy''::text))')
 OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners)
 OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.operation_context)
 OR to_regprocedure('public.kg_chart_ol2_admin_lifecycle_state(uuid,text)') IS NULL
 OR to_regprocedure('public.kg_chart_ol2_admin_managed_grants(uuid,text)') IS NULL THEN
   RAISE EXCEPTION 'OL3A2C requires inactive reviewed predecessors' USING ERRCODE='55000';
 END IF;
 -- Exact reviewed managed call graph. Refuse drift, including a repeated overlay.
 FOR e IN SELECT * FROM (VALUES
  ('kg_chart_ol1b_private.validate_grants(text[],jsonb,text[])','s',true,$expected$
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
END $expected$),
  ('kg_chart_ol1b_private.replace_grants(text,text[],jsonb,text[])','v',true,$expected$
BEGIN
  PERFORM kg_chart_ol1b_private.validate_grants(p_languages,p_topics,p_features);
  DELETE FROM public.kg_chart_access_topics WHERE email=p_email;
  DELETE FROM public.kg_chart_access_features WHERE email=p_email;
  DELETE FROM public.kg_chart_access_languages WHERE email=p_email;
  INSERT INTO public.kg_chart_access_languages SELECT p_email,x FROM unnest(p_languages) x;
  INSERT INTO public.kg_chart_access_topics SELECT p_email,x->>'language_code',x->>'topic_id' FROM jsonb_array_elements(p_topics) x;
  INSERT INTO public.kg_chart_access_features SELECT p_email,x FROM unnest(p_features) x;
END $expected$),
  ('public.kg_chart_ol1b_publish_learner(uuid,text,text,text,bigint,text[],jsonb,text[])','v',false,$expected$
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
END $expected$),
  ('public.kg_chart_ol1b_replace_grants(uuid,text,bigint,text[],jsonb,text[])','v',false,$expected$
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
END $expected$),
  ('public.kg_chart_ol1b_learner_lifecycle(uuid,text,bigint,text,text[],jsonb,text[])','v',false,$expected$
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
END $expected$),
  ('public.kg_chart_olr1a_enroll_new_learner(uuid,text,text,text,bigint,text[],jsonb)','v',false,$expected$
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
END $expected$)
 ) AS x(signature,volatility,private_helper,body) LOOP
  SELECT * INTO f FROM pg_proc WHERE oid=to_regprocedure(e.signature);
  IF NOT FOUND OR f.prosrc IS DISTINCT FROM e.body OR NOT f.prosecdef
    OR f.provolatile::text IS DISTINCT FROM e.volatility
    OR NOT coalesce(f.proconfig @> ARRAY['search_path=pg_catalog'],false)
    OR f.proowner IS DISTINCT FROM (SELECT oid FROM pg_roles WHERE rolname=current_user)
    OR has_function_privilege('anon',f.oid,'EXECUTE')
    OR has_function_privilege('service_role',f.oid,'EXECUTE')
    OR has_function_privilege('authenticated',f.oid,'EXECUTE') IS DISTINCT FROM NOT e.private_helper THEN
   RAISE EXCEPTION 'OL3A2C reviewed grant contract drift: %',e.signature USING ERRCODE='55000';
  END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS r(role)
   CROSS JOIN (VALUES ('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE')) AS p(priv)
   WHERE has_table_privilege(r.role,'public.kg_chart_access_features',p.priv)
      OR has_table_privilege(r.role,'public.kg_chart_access_feature_catalog',p.priv)) THEN
   RAISE EXCEPTION 'OL3A2C grant table ACL drift' USING ERRCODE='55000';
 END IF;
END $preflight$;

-- Same identity, signature, ACL, search path, volatility and existing validations.
-- Runs before managed grant deletion/insertion; also before adoption/restore mutations.
CREATE OR REPLACE FUNCTION kg_chart_ol1b_private.validate_grants(p_languages text[],p_topics jsonb,p_features text[])
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
BEGIN
  -- Minimum release: only the canonical singleton Chart feature may be published.
  -- Draft selections use original_draft, not this managed validator.
  IF p_features IS DISTINCT FROM ARRAY['chart']::text[] THEN
    RAISE EXCEPTION 'OL3 minimum release requires Chart-only grants' USING ERRCODE='22023'; END IF;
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
REVOKE ALL ON FUNCTION kg_chart_ol1b_private.validate_grants(text[],jsonb,text[]) FROM PUBLIC,anon,authenticated,service_role;

COMMIT;
