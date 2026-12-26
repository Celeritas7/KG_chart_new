-- OL-3A3-Z2A additive review overlay AFTER the exact inactive OL-3A2C bundle.
-- Application-level stale/replay conflicts use PostgREST PT409, not the
-- engine's retryable serialization_failure SQLSTATE 40001.
-- No change to conditions, locks, revision arithmetic, grants or activation.
BEGIN;
SET LOCAL search_path = pg_catalog;
SELECT pg_advisory_xact_lock(hashtext('kg_chart_ol3a3_z2a_gateway_conflicts_v1'));
DO $z2a$
DECLARE e record; f pg_proc%ROWTYPE; sig regprocedure; old_definition text;
  expected_body text; prior_attributes jsonb; changed integer:=0; sites integer:=0;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.kg_chart_access_profiles'::regclass
   AND conname='kg_ol1a_legacy_only' AND convalidated AND pg_get_constraintdef(oid)='CHECK ((mode = ''legacy''::text))')
   OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners)
   OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.operation_context)
   OR NOT coalesce(position('OL3 minimum release requires Chart-only grants' in
       (SELECT prosrc FROM pg_proc WHERE oid=to_regprocedure('kg_chart_ol1b_private.validate_grants(text[],jsonb,text[])')))>0,false) THEN
   RAISE EXCEPTION 'Z2A requires the exact inactive OL3A2C release boundary' USING ERRCODE='55000';
 END IF;
 -- Every original body is copied byte-for-byte from the reviewed SQL.
 -- The OL1A draft was renamed original_draft by OL1B. Refuse drift.
 FOR e IN SELECT * FROM (VALUES
  ('kg_chart_ol1b_private.original_draft(text,text[],jsonb,text[],bigint)',1,true,$original$
DECLARE
  v_email text;
  v_role text;
  v_actor uuid;
  v_mode text;
  v_current_revision bigint;
  v_next_revision bigint;
  v_topic_count integer;
  v_language_count integer;
  v_feature_count integer;
BEGIN
  v_actor := auth.uid();
  -- Lock the verified actor's existing identity and allowlist role for this save.
  PERFORM 1 FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=v_actor AND u.email_confirmed_at IS NOT NULL AND k.role='admin'
    FOR SHARE OF u,k;
  IF NOT FOUND OR kg_chart_ol1a_private.verified_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'A verified administrator session is required'
      USING ERRCODE = '42501';
  END IF;

  v_email := lower(btrim(coalesce(p_email, '')));
  IF v_email = '' OR v_email <> p_email THEN
    RAISE EXCEPTION 'A normalized existing learner email is required';
  END IF;
  IF p_expected_revision IS NULL OR p_expected_revision NOT BETWEEN 0 AND 9007199254740990 THEN
    RAISE EXCEPTION 'An explicit expected draft revision is required';
  END IF;

  -- Serialize drafts per email without requiring UPDATE privilege on the
  -- existing allowlist table. This transaction-scoped lock also covers the
  -- first save, when no access profile exists yet.
  PERFORM pg_advisory_xact_lock(hashtext('kg_chart_u2_draft:' || v_email));
  SELECT u.role INTO v_role
    FROM public.kg_chart_users AS u
    WHERE u.email = v_email FOR SHARE;
  IF v_role IS DISTINCT FROM 'operator' THEN
    RAISE EXCEPTION 'U2 drafts are only for existing operator learners';
  END IF;

  SELECT a.mode, a.revision INTO v_mode, v_current_revision
    FROM public.kg_chart_access_profiles AS a
    WHERE a.email = v_email
    FOR UPDATE;
  IF v_mode IS NOT NULL AND v_mode IS DISTINCT FROM 'legacy' THEN
    RAISE EXCEPTION 'OL-1A permits legacy drafts only' USING ERRCODE='42501';
  END IF;
  IF coalesce(v_current_revision, 0) <> p_expected_revision THEN
    RAISE EXCEPTION 'Draft changed since it was opened; reload before saving'
      USING ERRCODE = '40001';
  END IF;

  IF p_languages IS NULL OR p_features IS NULL OR p_topics IS NULL
     OR coalesce(array_ndims(p_languages),1) <> 1 OR coalesce(array_ndims(p_features),1) <> 1
     OR jsonb_typeof(p_topics) <> 'array' THEN
    RAISE EXCEPTION 'Supply complete language, topic and feature selections';
  END IF;
  IF cardinality(p_languages) > 100 OR cardinality(p_features) > 100
     OR jsonb_array_length(p_topics) > 2000 THEN
    RAISE EXCEPTION 'Access draft exceeds safe selection limits';
  END IF;
  IF EXISTS(
    SELECT 1 FROM unnest(p_languages) AS code
    WHERE code IS NULL OR btrim(code) = '' OR code <> btrim(code)
  ) OR EXISTS (
    SELECT 1 FROM unnest(p_features) AS feature
    WHERE feature IS NULL OR btrim(feature) = '' OR feature <> btrim(feature)
  ) THEN
    RAISE EXCEPTION 'Language and feature codes must be nonempty canonical values';
  END IF;
  IF EXISTS(
    SELECT 1 FROM unnest(p_languages) AS code
    GROUP BY code HAVING count(*) > 1
  ) OR EXISTS(
    SELECT 1 FROM unnest(p_features) AS feature
    GROUP BY feature HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate language or feature grant in access draft';
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(p_languages) AS selected_lang(code)
    LEFT JOIN public.kg_chart_languages AS l ON l.code = selected_lang.code
    WHERE l.code IS NULL OR l.is_active IS DISTINCT FROM true
  ) THEN
    RAISE EXCEPTION 'Draft includes a language that is not active in KG Chart';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(p_features) AS selected_feature(feature_key)
    LEFT JOIN public.kg_chart_access_feature_catalog AS f
      ON f.feature_key = selected_feature.feature_key
    WHERE f.feature_key IS NULL OR f.is_active IS DISTINCT FROM true
  ) THEN
    RAISE EXCEPTION 'Draft includes an unavailable learning feature';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_topics) AS item(value)
    WHERE jsonb_typeof(value) IS DISTINCT FROM 'object'
       OR jsonb_typeof(value->'language_code') IS DISTINCT FROM 'string'
       OR jsonb_typeof(value->'topic_id') IS DISTINCT FROM 'string'
       OR coalesce(btrim(value->>'language_code'),'') = ''
       OR coalesce(btrim(value->>'topic_id'),'') = ''
       OR (value->>'language_code') <> btrim(value->>'language_code')
       OR (value->>'topic_id') <> btrim(value->>'topic_id')
  ) THEN
    RAISE EXCEPTION 'Topic grants require valid language_code and topic_id';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_topics) AS item(value)
    GROUP BY value->>'language_code', value->>'topic_id'
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate topic grant in access draft';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_topics) AS item(value)
    LEFT JOIN public.kg_chart_topic_translations AS tt
      ON tt.language_code = value->>'language_code'
      AND tt.topic_id = value->>'topic_id'
    WHERE NOT (value->>'language_code' = ANY(p_languages))
      OR tt.topic_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Topic must have a translation in an explicitly selected language';
  END IF;

  -- RV3-6: the final safe integer is reserved for future audited closure.
  IF coalesce(v_current_revision, 0) >= 9007199254740990 THEN
    RAISE EXCEPTION 'Permission draft revision exhausted' USING ERRCODE='22003';
  END IF;
  v_next_revision := coalesce(v_current_revision, 0) + 1;
  IF v_current_revision IS NULL THEN
    INSERT INTO public.kg_chart_access_profiles(email, mode, revision)
    VALUES (v_email, 'legacy', v_next_revision);
  ELSE
    UPDATE public.kg_chart_access_profiles
    SET revision = v_next_revision, updated_at = now()
    WHERE email = v_email AND mode = 'legacy';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Access profile cannot be updated safely';
    END IF;
  END IF;

  -- Remove dependent rows before the language rows. Reinsert complete selected
  -- grants; an error rolls the ENTIRE RPC back, including the profile revision.
  DELETE FROM public.kg_chart_access_topics WHERE email = v_email;
  DELETE FROM public.kg_chart_access_features WHERE email = v_email;
  DELETE FROM public.kg_chart_access_languages WHERE email = v_email;

  INSERT INTO public.kg_chart_access_languages(email, language_code)
    SELECT v_email, lang FROM unnest(p_languages) AS lang;
  INSERT INTO public.kg_chart_access_topics(email, language_code, topic_id)
    SELECT v_email, value->>'language_code', value->>'topic_id'
    FROM jsonb_array_elements(p_topics) AS item(value);
  INSERT INTO public.kg_chart_access_features(email, feature_key)
    SELECT v_email, feature FROM unnest(p_features) AS feature;

  v_language_count := cardinality(p_languages);
  v_topic_count := jsonb_array_length(p_topics);
  v_feature_count := cardinality(p_features);
  INSERT INTO public.kg_chart_access_draft_audit
    (email, revision, changed_by, snapshot)
  VALUES (v_email, v_next_revision, v_actor, jsonb_build_object(
    'mode', 'legacy', 'languages', to_jsonb(p_languages),
    'topics', p_topics, 'features', to_jsonb(p_features),
    'publication', 'not_authorized'
  ));
  RETURN jsonb_build_object(
    'email', v_email, 'mode', 'legacy', 'revision', v_next_revision,
    'language_count', v_language_count, 'topic_count', v_topic_count,
    'feature_count', v_feature_count, 'applied_to_learners', false
  );
END;
$original$),
  ('kg_chart_ol1b_private.lock_caller(bigint)',1,true,$original$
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
END $original$),
  ('kg_chart_ol1b_private.review_target(uuid,text)',1,true,$original$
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
END $original$),
  ('public.kg_chart_ol1b_publish_learner(uuid,text,text,text,bigint,text[],jsonb,text[])',1,false,$original$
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
END $original$),
  ('public.kg_chart_ol1b_replace_grants(uuid,text,bigint,text[],jsonb,text[])',1,false,$original$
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
END $original$),
  ('public.kg_chart_ol1b_learner_lifecycle(uuid,text,bigint,text,text[],jsonb,text[])',1,false,$original$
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
END $original$),
  ('public.kg_chart_ol1b_save_quiz(bigint,jsonb)',2,false,$original$
DECLARE
  c jsonb; owner_id uuid; s public.kg_chart_quiz_sessions%ROWTYPE;
  a public.kg_chart_quiz_answers%ROWTYPE; item jsonb; answers jsonb:='[]';
  normalized jsonb; prior kg_chart_ol1b_private.save_receipts%ROWTYPE;
  result jsonb; feature text; correct_count integer:=0; source_topic text; selected_id uuid;
BEGIN
  c:=kg_chart_ol1b_private.lock_caller(p_expected_revision);
  IF c->>'mode' IS DISTINCT FROM 'restricted' THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Managed online save required';
  END IF;
  owner_id:=(c->>'uid')::uuid;
  PERFORM kg_chart_ol1b_private.check_object(p_payload,ARRAY['session','answers'],ARRAY[]::text[]);
  PERFORM kg_chart_ol1b_private.check_object(p_payload->'session',
    ARRAY['id','language_code','quiz_type','total_questions','correct_answers','created_at','completed_at'],
    ARRAY['topic_id','time_spent_seconds','difficulty']);
  PERFORM kg_chart_ol1b_private.check_types(p_payload->'session',
    ARRAY['id','language_code','topic_id','quiz_type','created_at','completed_at'],
    ARRAY['total_questions','correct_answers','time_spent_seconds','difficulty'],ARRAY[]::text[]);
  IF jsonb_typeof(p_payload->'answers') IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_payload->'answers') NOT BETWEEN 1 AND 500
     OR octet_length(p_payload::text)>1048576
     OR jsonb_typeof(p_payload->'session'->'total_questions') IS DISTINCT FROM 'number'
     OR jsonb_typeof(p_payload->'session'->'correct_answers') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Bounded quiz and complete answers required';
  END IF;
  s:=jsonb_populate_record(NULL::public.kg_chart_quiz_sessions,p_payload->'session');
  s.user_id:=owner_id;
  feature:=kg_chart_ol1b_private.quiz_feature(s.quiz_type);
  IF s.id IS NULL OR s.language_code IS NULL OR feature IS NULL
     OR s.total_questions<>jsonb_array_length(p_payload->'answers')
     OR s.correct_answers IS NULL OR s.correct_answers NOT BETWEEN 0 AND s.total_questions
     OR s.created_at IS NULL OR s.completed_at IS NULL
     OR NOT isfinite(s.created_at) OR NOT isfinite(s.completed_at) OR s.completed_at<s.created_at
     OR (s.difficulty IS NOT NULL AND s.difficulty NOT BETWEEN 1 AND 4)
     OR (s.time_spent_seconds IS NOT NULL AND s.time_spent_seconds NOT BETWEEN 0 AND 86400) THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid quiz metadata or unsupported evidence contract';
  END IF;
  IF kg_chart_ol1b_private.can_language(s.language_code) IS DISTINCT FROM true
     OR kg_chart_ol1b_private.can_feature(feature) IS DISTINCT FROM true
     OR (s.topic_id IS NOT NULL AND kg_chart_ol1b_private.can_topic(s.language_code,s.topic_id) IS DISTINCT FROM true) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Quiz scope is not authorized';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_payload->'answers') LOOP
    PERFORM kg_chart_ol1b_private.check_object(item,ARRAY['id','is_correct','created_at','answered_at'],
      ARRAY['vocabulary_id','sentence_id','user_answer_vocabulary_id','selected_vocabulary_id','answer_text','response_time_ms']);
    PERFORM kg_chart_ol1b_private.check_types(item,
      ARRAY['id','vocabulary_id','sentence_id','user_answer_vocabulary_id','selected_vocabulary_id','answer_text','created_at','answered_at'],
      ARRAY['response_time_ms'],ARRAY['is_correct']);
    IF jsonb_typeof(item->'is_correct') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Boolean answer required';
    END IF;
    a:=jsonb_populate_record(NULL::public.kg_chart_quiz_answers,item);
    a.session_id:=s.id;
    IF a.id IS NULL OR num_nonnulls(a.vocabulary_id,a.sentence_id)<>1
       OR a.created_at IS NULL OR a.answered_at IS NULL
       OR NOT isfinite(a.created_at) OR NOT isfinite(a.answered_at)
       OR a.answered_at<s.created_at OR a.answered_at>s.completed_at
       OR (a.response_time_ms IS NOT NULL AND a.response_time_ms NOT BETWEEN 0 AND 86400000)
       OR length(coalesce(a.selected_vocabulary_id,''))>512 OR length(coalesce(a.answer_text,''))>10000 THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid typed answer';
    END IF;
    IF feature='quiz.words' THEN
      IF a.vocabulary_id IS NULL OR kg_chart_ol1b_private.can_vocab(s.language_code,a.vocabulary_id) IS DISTINCT FROM true THEN
        RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Question content is not authorized';
      END IF;
      SELECT v.topic_id INTO source_topic FROM public.kg_chart_vocabulary v WHERE v.id=a.vocabulary_id;
      IF s.topic_id IS NOT NULL AND s.topic_id IS DISTINCT FROM source_topic THEN
        RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Question topic differs from session scope';
      END IF;
    ELSE
      IF a.sentence_id IS NULL OR a.user_answer_vocabulary_id IS NOT NULL
         OR kg_chart_ol1b_private.can_sentence(s.language_code,a.sentence_id) IS DISTINCT FROM true THEN
        RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Sentence question is not authorized';
      END IF;
    END IF;
    IF a.user_answer_vocabulary_id IS NOT NULL
       AND kg_chart_ol1b_private.can_vocab(s.language_code,a.user_answer_vocabulary_id) IS DISTINCT FROM true THEN
      RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Selected answer reference is not authorized';
    END IF;
    IF a.selected_vocabulary_id IS NOT NULL THEN
      -- Production stores this choice as text. This scoped contract accepts
      -- exact UUID references only; unsupported polymorphic sentinels stay held.
      BEGIN selected_id:=a.selected_vocabulary_id::uuid;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Selected answer must be a typed content UUID'; END;
      IF (feature='quiz.words' AND kg_chart_ol1b_private.can_vocab(s.language_code,selected_id) IS DISTINCT FROM true)
         OR (feature='quiz.sentences' AND kg_chart_ol1b_private.can_sentence(s.language_code,selected_id) IS DISTINCT FROM true)
         OR (a.user_answer_vocabulary_id IS NOT NULL AND a.user_answer_vocabulary_id<>selected_id) THEN
        RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Selected answer text conflicts with authorized content'; END IF;
    END IF;
    correct_count:=correct_count+CASE WHEN a.is_correct THEN 1 ELSE 0 END;
    answers:=answers||jsonb_build_array(to_jsonb(a));
  END LOOP;
  IF correct_count<>s.correct_answers OR
     (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(answers) x)<>s.total_questions THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Answer count, totals or identifiers conflict';
  END IF;
  SELECT jsonb_agg(x ORDER BY x->>'id') INTO answers FROM jsonb_array_elements(answers) x;
  normalized:=jsonb_build_object('session',to_jsonb(s),'answers',answers);
  PERFORM pg_advisory_xact_lock(hashtextextended('kg_ol1b_quiz:'||s.id::text,0));
  SELECT * INTO prior FROM kg_chart_ol1b_private.save_receipts
    WHERE uid=owner_id AND kind='quiz' AND event_id=s.id;
  IF FOUND THEN
    IF prior.permission_revision<>p_expected_revision OR prior.payload IS DISTINCT FROM normalized
       OR (SELECT to_jsonb(q) FROM public.kg_chart_quiz_sessions q WHERE q.id=s.id) IS DISTINCT FROM normalized->'session'
       OR (SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM public.kg_chart_quiz_answers q WHERE q.session_id=s.id) IS DISTINCT FROM answers THEN
      RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Quiz replay conflicts with original capture';
    END IF;
    RETURN prior.result;
  END IF;
  IF EXISTS(SELECT 1 FROM public.kg_chart_quiz_sessions WHERE id=s.id)
     OR EXISTS(SELECT 1 FROM public.kg_chart_quiz_answers q JOIN jsonb_array_elements(answers) x ON q.id=(x->>'id')::uuid) THEN
    RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Existing history has no matching accepted capture';
  END IF;
  INSERT INTO kg_chart_ol1b_private.write_intents VALUES
    (txid_current(),owner_id,'kg_chart_quiz_sessions'),(txid_current(),owner_id,'kg_chart_quiz_answers');
  INSERT INTO public.kg_chart_quiz_sessions SELECT (jsonb_populate_record(NULL::public.kg_chart_quiz_sessions,to_jsonb(s))).*;
  INSERT INTO public.kg_chart_quiz_answers SELECT * FROM jsonb_populate_recordset(NULL::public.kg_chart_quiz_answers,answers);
  DELETE FROM kg_chart_ol1b_private.write_intents WHERE txid=txid_current() AND uid=owner_id;
  result:=jsonb_build_object('contract',1,'session_id',s.id,'permission_revision',p_expected_revision,
    'answer_count',s.total_questions,'saved',true,'progression_evidence',false);
  INSERT INTO kg_chart_ol1b_private.save_receipts(uid,kind,event_id,permission_revision,payload,result)
    VALUES(owner_id,'quiz',s.id,p_expected_revision,normalized,result);
  RETURN result;
END $original$),
  ('public.kg_chart_ol1b_save_progress(bigint,uuid,bigint,text,text,uuid,jsonb)',2,false,$original$
DECLARE c jsonb; owner_id uuid; k text; v bigint; normalized jsonb; result jsonb;
  prior kg_chart_ol1b_private.save_receipts%ROWTYPE; rating_value integer;
BEGIN
  c:=kg_chart_ol1b_private.lock_caller(p_expected_revision);
  IF c->>'mode' IS DISTINCT FROM 'restricted' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Managed online save required'; END IF;
  owner_id:=(c->>'uid')::uuid;
  IF p_event_id IS NULL OR p_expected_version IS NULL OR p_expected_version NOT BETWEEN 0 AND 9007199254740989 THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Safe event and record revision required'; END IF;
  IF p_kind='rating' THEN
    IF kg_chart_ol1b_private.can_vocab(p_language,p_vocabulary) IS DISTINCT FROM true
       OR kg_chart_ol1b_private.can_feature('progress') IS DISTINCT FROM true THEN
      RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Rating scope is not authorized'; END IF;
    PERFORM kg_chart_ol1b_private.check_object(p_value,ARRAY['rating'],ARRAY[]::text[]);
    IF jsonb_typeof(p_value->'rating') NOT IN ('number','null') THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Integer or null rating required'; END IF;
    rating_value:=(p_value->>'rating')::integer;
    IF rating_value IS NOT NULL AND rating_value NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Rating outside range'; END IF;
    k:='rating:'||p_language||':'||p_vocabulary::text;
  ELSIF p_kind='audio' AND p_language IS NULL AND p_vocabulary IS NULL THEN
    PERFORM kg_chart_ol1b_private.check_object(p_value,ARRAY['audio_voice','audio_muted'],ARRAY[]::text[]);
    IF p_value->>'audio_voice' NOT IN ('f','m') OR jsonb_typeof(p_value->'audio_voice') IS DISTINCT FROM 'string'
       OR jsonb_typeof(p_value->'audio_muted') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid audio preferences'; END IF;
    k:='audio';
  ELSE RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Unknown progress contract'; END IF;
  normalized:=jsonb_build_object('record',k,'expected_version',p_expected_version,'value',p_value);
  PERFORM pg_advisory_xact_lock(hashtextextended('kg_ol1b_event:'||owner_id::text||':'||p_event_id::text,0));
  SELECT * INTO prior FROM kg_chart_ol1b_private.save_receipts WHERE uid=owner_id AND kind='progress' AND event_id=p_event_id;
  IF FOUND THEN
    IF prior.permission_revision<>p_expected_revision OR prior.payload IS DISTINCT FROM normalized THEN
      RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Progress replay conflicts with original capture'; END IF;
    RETURN prior.result;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('kg_ol1b_record:'||owner_id::text||':'||k,0));
  SELECT version INTO v FROM kg_chart_ol1b_private.record_versions WHERE uid=owner_id AND record_key=k FOR UPDATE;
  v:=coalesce(v,0);
  IF v<>p_expected_version THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Progress record revision changed'; END IF;
  INSERT INTO kg_chart_ol1b_private.write_intents VALUES(txid_current(),owner_id,
    CASE WHEN p_kind='rating' THEN 'kg_chart_user_ratings' ELSE 'kg_chart_user_prefs' END);
  IF p_kind='rating' THEN
    IF rating_value IS NULL THEN
      DELETE FROM public.kg_chart_user_ratings WHERE user_id=owner_id AND vocabulary_id=p_vocabulary AND language_code=p_language;
    ELSE
      INSERT INTO public.kg_chart_user_ratings(user_id,vocabulary_id,language_code,rating,review_count,last_reviewed_at)
        VALUES(owner_id,p_vocabulary,p_language,rating_value,1,clock_timestamp())
      ON CONFLICT(user_id,vocabulary_id,language_code) DO UPDATE SET
        rating=EXCLUDED.rating,review_count=coalesce(kg_chart_user_ratings.review_count,0)+1,
        last_reviewed_at=EXCLUDED.last_reviewed_at;
    END IF;
  ELSE
    INSERT INTO public.kg_chart_user_prefs(user_id,audio_voice,audio_muted)
      VALUES(owner_id,p_value->>'audio_voice',(p_value->>'audio_muted')::boolean)
    ON CONFLICT(user_id) DO UPDATE SET audio_voice=EXCLUDED.audio_voice,audio_muted=EXCLUDED.audio_muted;
  END IF;
  DELETE FROM kg_chart_ol1b_private.write_intents WHERE txid=txid_current() AND uid=owner_id;
  INSERT INTO kg_chart_ol1b_private.record_versions VALUES(owner_id,k,v+1)
    ON CONFLICT(uid,record_key) DO UPDATE SET version=EXCLUDED.version;
  result:=jsonb_build_object('contract',1,'event_id',p_event_id,'permission_revision',p_expected_revision,'record_version',v+1,'saved',true);
  INSERT INTO kg_chart_ol1b_private.save_receipts(uid,kind,event_id,permission_revision,payload,result)
    VALUES(owner_id,'progress',p_event_id,p_expected_revision,normalized,result);
  RETURN result;
END $original$),
  ('public.kg_chart_ol1b_submit_flags(bigint,uuid,jsonb)',2,false,$original$
DECLARE c jsonb; owner_id uuid; item jsonb; f public.kg_chart_flags%ROWTYPE;
  normalized jsonb:='[]'; prior kg_chart_ol1b_private.save_receipts%ROWTYPE; result jsonb;
BEGIN
  c:=kg_chart_ol1b_private.lock_caller(p_expected_revision);
  IF c->>'mode' IS DISTINCT FROM 'restricted' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Managed online save required'; END IF;
  owner_id:=(c->>'uid')::uuid;
  IF p_event_id IS NULL OR jsonb_typeof(p_flags) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_flags) NOT BETWEEN 1 AND 100 OR octet_length(p_flags::text)>262144 THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Bounded flag event required'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_flags) LOOP
    PERFORM kg_chart_ol1b_private.check_object(item,ARRAY['id','language_code','reason'],
      ARRAY['vocabulary_id','sentence_id','colour_phrase_id','notes','shown_devanagari','suggestion']);
    PERFORM kg_chart_ol1b_private.check_types(item,
      ARRAY['id','language_code','reason','vocabulary_id','sentence_id','colour_phrase_id','notes','shown_devanagari','suggestion'],
      ARRAY[]::text[],ARRAY[]::text[]);
    f:=jsonb_populate_record(NULL::public.kg_chart_flags,item);
    IF f.id IS NULL OR f.language_code IS NULL OR num_nonnulls(f.vocabulary_id,f.sentence_id,f.colour_phrase_id)<>1
       OR f.reason IS NULL OR btrim(f.reason)='' OR length(f.reason)>100
       OR length(coalesce(f.notes,''))>10000 OR length(coalesce(f.suggestion,''))>10000
       OR length(coalesce(f.shown_devanagari,''))>10000 THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid flag record'; END IF;
    IF kg_chart_ol1b_private.can_language(f.language_code) IS DISTINCT FROM true
       OR (f.vocabulary_id IS NOT NULL AND kg_chart_ol1b_private.can_vocab(f.language_code,f.vocabulary_id) IS DISTINCT FROM true)
       OR (f.sentence_id IS NOT NULL AND kg_chart_ol1b_private.can_sentence(f.language_code,f.sentence_id) IS DISTINCT FROM true)
       OR (f.colour_phrase_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM public.kg_chart_colour_phrases cp WHERE cp.id=f.colour_phrase_id AND cp.language_code=f.language_code
           AND kg_chart_ol1b_private.can_feature('quiz.colours')
           AND kg_chart_ol1b_private.can_vocab(cp.language_code,cp.colour_id)
           AND kg_chart_ol1b_private.can_vocab(cp.language_code,cp.noun_id))) THEN
      RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Flag content is not authorized'; END IF;
    f.status:='open';
    -- Capture only deterministic client fields; server timestamp set on first save.
    normalized:=normalized||jsonb_build_array(to_jsonb(f)-'created_at'-'resolved_at');
  END LOOP;
  IF (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(normalized) x)<>jsonb_array_length(normalized) THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Duplicate flag identifiers'; END IF;
  SELECT jsonb_agg(x ORDER BY x->>'id') INTO normalized FROM jsonb_array_elements(normalized) x;
  PERFORM pg_advisory_xact_lock(hashtextextended('kg_ol1b_flags:'||owner_id::text||':'||p_event_id::text,0));
  SELECT * INTO prior FROM kg_chart_ol1b_private.save_receipts WHERE uid=owner_id AND kind='flags' AND event_id=p_event_id;
  IF FOUND THEN
    IF prior.permission_revision<>p_expected_revision OR prior.payload IS DISTINCT FROM normalized THEN
      RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Flag replay conflicts with original capture'; END IF;
    RETURN prior.result;
  END IF;
  IF EXISTS(SELECT 1 FROM public.kg_chart_flags q JOIN jsonb_array_elements(normalized) x ON q.id=(x->>'id')::uuid) THEN
    RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Existing flag has no matching accepted capture'; END IF;
  INSERT INTO kg_chart_ol1b_private.write_intents VALUES(txid_current(),owner_id,'kg_chart_flags');
  INSERT INTO public.kg_chart_flags(id,vocabulary_id,language_code,reason,notes,status,shown_devanagari,suggestion,sentence_id,colour_phrase_id)
    SELECT x.id,x.vocabulary_id,x.language_code,x.reason,x.notes,'open',x.shown_devanagari,x.suggestion,x.sentence_id,x.colour_phrase_id
    FROM jsonb_populate_recordset(NULL::public.kg_chart_flags,normalized) x;
  DELETE FROM kg_chart_ol1b_private.write_intents WHERE txid=txid_current() AND uid=owner_id;
  result:=jsonb_build_object('contract',1,'event_id',p_event_id,'permission_revision',p_expected_revision,'flag_count',jsonb_array_length(normalized),'saved',true);
  INSERT INTO kg_chart_ol1b_private.save_receipts(uid,kind,event_id,permission_revision,payload,result)
    VALUES(owner_id,'flags',p_event_id,p_expected_revision,normalized,result);
  RETURN result;
END $original$),
  ('public.kg_chart_ol2_my_chart_topic(bigint,text,text)',1,false,$original$
DECLARE c jsonb; header jsonb; words jsonb; result jsonb;
BEGIN
  c:=kg_chart_ol1b_private.require_chart_reader();
  IF p_expected_revision IS NULL OR p_expected_revision NOT BETWEEN 1 AND 9007199254740990
     OR (c->>'revision')::bigint IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'Permission revision changed' USING ERRCODE='40001';
  END IF;
  IF p_language IS NULL OR p_language !~ '^[a-z]{2,3}$'
     OR p_topic IS NULL OR length(p_topic) NOT BETWEEN 1 AND 50 OR p_topic<>btrim(p_topic)
     OR kg_chart_ol1b_private.can_topic(p_language,p_topic) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Chart topic unavailable' USING ERRCODE='42501';
  END IF;
  SELECT jsonb_build_object('topic_id',tt.topic_id,'language_code',tt.language_code,
      'title_native',tt.title_native,'title_devanagari',tt.title_devanagari,'pinyin',tt.pinyin,
      'question_english',tt.question_english,'question_native',tt.question_native,
      'question_devanagari',tt.question_devanagari,'question_pinyin',tt.question_pinyin)
    INTO header FROM public.kg_chart_topic_translations tt
    WHERE tt.language_code=p_language AND tt.topic_id=p_topic;
  IF header IS NULL THEN RAISE EXCEPTION 'Chart topic unavailable' USING ERRCODE='42501'; END IF;
  -- The shared gate holds the authorized topic and its source translations
  -- stable until this transaction ends. No limit/offset silently drops words.
  IF (SELECT count(*) FROM public.kg_chart_vocabulary v
      JOIN public.kg_chart_vocabulary_translations tt ON tt.vocabulary_id=v.id
      WHERE v.topic_id=p_topic AND tt.language_code=p_language)>2000 THEN
    RAISE EXCEPTION 'Chart topic exceeds reviewed row bound' USING ERRCODE='54000';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',v.id,'topic_id',v.topic_id,
      'language_code',tt.language_code,'english_text',v.english_text,'native_text',tt.native_text,
      'devanagari',tt.devanagari,'pinyin',tt.pinyin) ORDER BY v.sort_order NULLS LAST,v.id),'[]'::jsonb)
    INTO words FROM public.kg_chart_vocabulary v
    JOIN public.kg_chart_vocabulary_translations tt ON tt.vocabulary_id=v.id
    WHERE v.topic_id=p_topic AND tt.language_code=p_language;
  result:=jsonb_build_object('contract',1,'mode','restricted','server_enforced',true,
      'owner_id',c->>'uid','permission_revision',p_expected_revision,
      'language_code',p_language,'topic',header,'words',words);
  IF octet_length(result::text)>2097152 THEN RAISE EXCEPTION 'Chart topic exceeds reviewed byte bound' USING ERRCODE='54000'; END IF;
  RETURN result;
END $original$),
  ('public.kg_chart_ol2_admin_managed_grants(uuid,text)',1,false,$original$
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
END $original$),
  ('public.kg_chart_ol2_admin_lifecycle_state(uuid,text)',1,false,$original$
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
END $original$),
  ('public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)',2,false,$original$
DECLARE c jsonb; source_value text; a record;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN
   RAISE EXCEPTION 'Media authorization requires READ COMMITTED' USING ERRCODE='40001'; END IF;
 c:=kg_chart_ol1b_private.require_chart_reader();
 IF p_expected_revision IS NULL OR p_expected_revision NOT BETWEEN 1 AND 9007199254740990
 OR (c->>'revision')::bigint IS DISTINCT FROM p_expected_revision THEN
   RAISE EXCEPTION 'Permission revision changed' USING ERRCODE='40001'; END IF;
 IF p_language IS NULL OR p_language !~ '^[a-z]{2,3}$' OR p_topic IS NULL
 OR length(p_topic) NOT BETWEEN 1 AND 50 OR p_topic<>btrim(p_topic) OR p_word IS NULL
 OR p_kind IS NULL OR p_kind NOT IN ('image','audio')
 OR (p_kind='image' AND p_voice IS NOT NULL)
 OR (p_kind='audio' AND (p_voice IS NULL OR p_voice NOT IN ('m','f'))) THEN
   RAISE EXCEPTION 'Invalid Chart media request' USING ERRCODE='22023'; END IF;
 IF kg_chart_ol1b_private.can_topic(p_language,p_topic) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'Chart media unavailable' USING ERRCODE='42501'; END IF;
 SELECT CASE WHEN p_kind='image' THEN v.image_filename ELSE t.native_text END INTO source_value
 FROM public.kg_chart_vocabulary v JOIN public.kg_chart_vocabulary_translations t ON t.vocabulary_id=v.id
 WHERE v.id=p_word AND v.topic_id=p_topic AND t.language_code=p_language;
 IF NOT FOUND THEN RAISE EXCEPTION 'Chart media unavailable' USING ERRCODE='42501'; END IF;
 IF source_value IS NULL OR btrim(source_value)='' THEN RETURN NULL; END IF;
 SELECT m.* INTO a FROM kg_chart_ol1b_private.online_chart_media m
 WHERE m.word_id=p_word AND m.language_code=p_language AND m.topic_id=p_topic
   AND m.kind=p_kind AND m.voice IS NOT DISTINCT FROM p_voice AND m.state='verified'
   AND m.expected_source=source_value AND m.byte_size BETWEEN 1 AND 5242880
   AND m.sha256_hex ~ '^[0-9a-f]{64}$' AND m.verified_at IS NOT NULL
   AND m.verification_receipt_sha256 ~ '^[0-9a-f]{64}$';
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('contract',1,'owner_id',c->>'uid','permission_revision',p_expected_revision,
   'word_id',p_word,'language_code',p_language,'topic_id',p_topic,'kind',p_kind,'voice',p_voice,
   'asset_id',a.asset_id,'mime_type',a.mime_type,'byte_size',a.byte_size,'sha256_hex',a.sha256_hex);
END $original$),
  ('kg_chart_ol1b_private.olr1a_fresh_target(uuid,text)',1,true,$original$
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
END $original$),
  ('public.kg_chart_olr1a_review_new_learner(uuid,text)',1,false,$original$
DECLARE actor uuid; review jsonb;
BEGIN
 actor:=kg_chart_ol1b_private.olr1a_fresh_target(p_uid,p_email);
 review:=kg_chart_ol1b_private.manifest(p_uid,p_email);
 IF (review->>'revision')::bigint IS DISTINCT FROM 0 OR (review->>'revision_floor')::bigint IS DISTINCT FROM 0 THEN
  RAISE EXCEPTION 'Fresh identity review changed' USING ERRCODE='40001'; END IF;
 RETURN jsonb_build_object('contract',1,'actor_id',actor,'uid',p_uid,'email',p_email,
   'expected_revision',0,'review_digest',review->>'digest','feature','chart');
END $original$),
  ('public.kg_chart_olr1a_enroll_new_learner(uuid,text,text,text,bigint,text[],jsonb)',4,false,$original$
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
END $original$)
 ) AS x(signature,site_count,private_helper,original_body) LOOP
   sig:=to_regprocedure(e.signature);
   SELECT * INTO f FROM pg_proc WHERE oid=sig;
   IF NOT FOUND OR f.prosrc IS DISTINCT FROM e.original_body OR NOT f.prosecdef
     OR f.provolatile<>'v' OR f.prokind<>'f'
     OR f.proowner IS DISTINCT FROM (SELECT oid FROM pg_roles WHERE rolname=current_user)
     OR NOT coalesce(f.proconfig @> ARRAY['search_path=pg_catalog'],false)
     OR has_function_privilege('anon',f.oid,'EXECUTE')
     OR has_function_privilege('service_role',f.oid,'EXECUTE')
     OR has_function_privilege('authenticated',f.oid,'EXECUTE') IS DISTINCT FROM NOT e.private_helper
     OR (length(f.prosrc)-length(replace(f.prosrc,quote_literal('40001'),'')))/7 IS DISTINCT FROM e.site_count THEN
     RAISE EXCEPTION 'Z2A reviewed predecessor drift: %',e.signature USING ERRCODE='55000';
   END IF;
   prior_attributes:=to_jsonb(f)-'prosrc';
   old_definition:=pg_get_functiondef(sig);
   IF (length(old_definition)-length(replace(old_definition,quote_literal('40001'),'')))/7
       IS DISTINCT FROM e.site_count THEN
     RAISE EXCEPTION 'Z2A definition replacement boundary drift: %',e.signature USING ERRCODE='55000';
   END IF;
   expected_body:=replace(e.original_body,quote_literal('40001'),quote_literal('PT409'));
   EXECUTE replace(old_definition,quote_literal('40001'),quote_literal('PT409'));
   SELECT * INTO f FROM pg_proc WHERE oid=sig;
   IF NOT FOUND OR f.prosrc IS DISTINCT FROM expected_body OR (to_jsonb(f)-'prosrc') IS DISTINCT FROM prior_attributes THEN
     RAISE EXCEPTION 'Z2A function identity/attributes or body changed unexpectedly: %',e.signature USING ERRCODE='55000';
   END IF;
   changed:=changed+1; sites:=sites+e.site_count;
 END LOOP;
 IF changed<>16 OR sites<>23 OR EXISTS(
   SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE (n.nspname IN ('kg_chart_ol1a_private','kg_chart_ol1b_private')
      OR (n.nspname='public' AND p.proname LIKE 'kg_chart_%'))
      AND (position(quote_literal('40001') in p.prosrc)>0 OR p.prosrc ~* 'RAISE[[:space:]]+serialization_failure')
 ) THEN RAISE EXCEPTION 'Unreviewed explicit retryable SQLSTATE remains' USING ERRCODE='55000'; END IF;
END $z2a$;
COMMIT;
