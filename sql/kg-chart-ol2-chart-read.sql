-- OL-2 review-only incremental Chart read contract. No activation authorized.
-- Prerequisite: exact OL-1A + OL-1B candidate, verified separately. Keep old
-- artifacts byte-identical. This is not an independently deployable migration.
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('kg_chart_ol2_chart_read_v1'));
DO $preflight$
DECLARE e record; p pg_proc%ROWTYPE; sig regprocedure;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint
    WHERE conrelid='public.kg_chart_access_profiles'::regclass
      AND conname='kg_ol1a_legacy_only' AND convalidated
      AND pg_get_constraintdef(oid)='CHECK ((mode = ''legacy''::text))')
    OR to_regclass('kg_chart_ol1b_private.save_receipts') IS NULL
    OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners) THEN
    RAISE EXCEPTION 'OL2 exact inactive OL1B prerequisite required' USING ERRCODE='55000';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_proc f JOIN pg_namespace n ON n.oid=f.pronamespace
      WHERE (n.nspname='public' AND f.proname IN ('kg_chart_ol2_my_chart_catalog','kg_chart_ol2_my_chart_topic'))
      OR (n.nspname='kg_chart_ol1b_private' AND f.proname IN ('private_visibility_legacy','require_chart_reader'))) THEN
    RAISE EXCEPTION 'OL2 read contract object collision' USING ERRCODE='55000';
  END IF;
  IF md5(regexp_replace(pg_get_functiondef('public.kg_chart_my_private_lesson_visibility(text)'::regprocedure), '\s+', ' ', 'g'))
      <> '45d918cdff8441641f713bb0f517cc18' THEN
    RAISE EXCEPTION 'OL2 visibility hotfix drift' USING ERRCODE='55000';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid='public.kg_chart_my_private_lesson_visibility(text)'::regprocedure
      AND proowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)) THEN
    RAISE EXCEPTION 'OL2 visibility owner drift' USING ERRCODE='55000';
  END IF;
  -- These exact function bodies are taken from the reviewed OL1B source.
  -- Verify signature, owner, definer/search path and volatility before replacement.
  FOR e IN SELECT * FROM (VALUES
    ('kg_chart_ol1b_private.caller()', 's', $body$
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
    ('kg_chart_ol1b_private.lock_gate_shared()', 'v', $body$
BEGIN
  PERFORM 1 FROM kg_chart_ol1b_private.gate WHERE singleton FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authorization gate unavailable' USING ERRCODE='42501'; END IF;
END $body$),
    ('kg_chart_ol1b_private.can_language(text)', 's', $body$
DECLARE c jsonb := kg_chart_ol1b_private.caller();
BEGIN
  IF c IS NULL THEN RETURN false; END IF;
  IF c->>'mode'='legacy' THEN RETURN true; END IF;
  RETURN p_lang IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.kg_chart_access_languages a
      JOIN public.kg_chart_languages l ON l.code=a.language_code
    WHERE a.email=c->>'email' AND a.language_code=p_lang AND l.is_active IS TRUE);
END $body$),
    ('kg_chart_ol1b_private.can_feature(text)', 's', $body$
DECLARE c jsonb := kg_chart_ol1b_private.caller();
BEGIN
  IF c IS NULL THEN RETURN false; END IF;
  IF c->>'mode'='legacy' THEN RETURN true; END IF;
  -- Online authorization never depends on, or grants, unfinished restricted packs.
  IF p_feature IS NULL OR p_feature='offline.pack' THEN RETURN false; END IF;
  RETURN EXISTS(SELECT 1 FROM public.kg_chart_access_features a
    JOIN public.kg_chart_access_feature_catalog f ON f.feature_key=a.feature_key
    WHERE a.email=c->>'email' AND a.feature_key=p_feature AND f.is_active);
END $body$),
    ('kg_chart_ol1b_private.private_rules_valid()', 's', $body$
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
    ('kg_chart_ol1b_private.can_topic(text,text)', 's', $body$
DECLARE c jsonb := kg_chart_ol1b_private.caller(); v jsonb;
BEGIN
  IF c IS NULL OR NOT kg_chart_ol1b_private.can_language(p_lang) THEN RETURN false; END IF;
  IF c->>'mode'='legacy' THEN RETURN true; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.kg_chart_access_topics a
    JOIN public.kg_chart_topic_translations x ON x.topic_id=a.topic_id AND x.language_code=a.language_code
    JOIN public.kg_chart_topics t ON t.id=a.topic_id
    WHERE a.email=c->>'email' AND a.language_code=p_lang AND a.topic_id=p_topic AND NOT t.is_hidden)
  THEN RETURN false; END IF;
  -- Reuse the installed, unchanged compatibility hotfix; malformed rules fail closed.
  IF NOT kg_chart_ol1b_private.private_rules_valid() THEN RETURN false; END IF;
  v:=public.kg_chart_my_private_lesson_visibility(p_lang);
  RETURN NOT ((v->'topics') @> jsonb_build_array(p_topic));
EXCEPTION WHEN invalid_parameter_value THEN RETURN false;
END $body$),
    ('kg_chart_ol1b_private.can_sentence(text,uuid)', 's', $body$
DECLARE c jsonb := kg_chart_ol1b_private.caller(); v jsonb; grp text;
BEGIN
  IF c IS NULL OR NOT kg_chart_ol1b_private.can_language(p_lang) THEN RETURN false; END IF;
  IF c->>'mode'='legacy' THEN RETURN true; END IF;
  IF NOT (kg_chart_ol1b_private.can_feature('quiz.sentences') OR kg_chart_ol1b_private.can_feature('quiz.typing')
    OR kg_chart_ol1b_private.can_feature('quiz.speak') OR kg_chart_ol1b_private.can_feature('quiz.say'))
  THEN RETURN false; END IF;
  SELECT group_name INTO grp FROM public.kg_chart_sentences WHERE id=p_sentence AND language_code=p_lang;
  IF NOT FOUND THEN RETURN false; END IF;
  -- Production has language/group but no reviewed sentence-to-topic mapping.
  -- Sentence access is language + feature + private-group scope. Topic grants
  -- apply to vocabulary/chart; no inferred sentence topic or offline mapping.
  IF NOT kg_chart_ol1b_private.private_rules_valid() THEN RETURN false; END IF;
  v:=public.kg_chart_my_private_lesson_visibility(p_lang);
  RETURN NOT ((v->'groups') @> jsonb_build_array(grp));
EXCEPTION WHEN invalid_parameter_value THEN RETURN false;
END $body$)
  ) AS x(signature,volatility,body) LOOP
    sig:=to_regprocedure(e.signature);
    SELECT * INTO p FROM pg_proc WHERE oid=sig;
    IF NOT FOUND OR p.prosrc IS DISTINCT FROM e.body OR NOT p.prosecdef
       OR p.provolatile::text IS DISTINCT FROM e.volatility
       OR NOT coalesce(p.proconfig @> ARRAY['search_path=pg_catalog'],false)
       OR p.proowner IS DISTINCT FROM (SELECT oid FROM pg_roles WHERE rolname=current_user) THEN
      RAISE EXCEPTION 'OL2 reviewed helper drift: %',e.signature USING ERRCODE='55000';
    END IF;
  END LOOP;
END $preflight$;

-- Preserve the exact old exclusion computation behind a non-callable boundary.
CREATE FUNCTION kg_chart_ol1b_private.private_visibility_legacy(p_language text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  v_email text;
  v_rules jsonb;
  v_rule jsonb;
  v_member jsonb;
  v_groups jsonb;
  v_group text;
  v_topics jsonb := '[]'::jsonb;
  v_hidden_groups jsonb := '[]'::jsonb;
  v_authorized boolean := false;
BEGIN
  IF auth.uid() IS NULL
      OR public.kg_chart_is_allowed() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Verified KG Chart account required'
      USING ERRCODE = '42501';
  END IF;
  IF p_language IS NULL OR p_language !~ '^[a-z]{2,3}$' THEN
    RAISE EXCEPTION 'Invalid language' USING ERRCODE='22023';
  END IF;
  IF public.kg_chart_is_admin() THEN
    RETURN jsonb_build_object('contract',1,'topics','[]'::jsonb,'groups','[]'::jsonb);
  END IF;
  SELECT lower(u.email) INTO v_email
    FROM auth.users AS u
    JOIN public.kg_chart_users AS k ON k.email=lower(u.email)
    WHERE u.id=auth.uid() AND u.email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'Verified KG Chart account required'
      USING ERRCODE='42501';
  END IF;

  SELECT s.value INTO v_rules FROM public.kg_chart_settings AS s
    WHERE s.key='private_lessons';
  IF v_rules IS NULL THEN
    RETURN jsonb_build_object('contract',1,'topics','[]'::jsonb,'groups','[]'::jsonb);
  END IF;
  IF jsonb_typeof(v_rules)<>'array' THEN
    RAISE EXCEPTION 'Private lessons configuration is unavailable'
      USING ERRCODE='22023';
  END IF;

  FOR v_rule IN SELECT elem.value FROM jsonb_array_elements(v_rules) AS elem(value)
  LOOP
    IF jsonb_typeof(v_rule)<>'object'
       OR (v_rule ? 'emails' AND jsonb_typeof(v_rule->'emails')<>'array')
       OR (v_rule ? 'sentence_groups' AND jsonb_typeof(v_rule->'sentence_groups')<>'array')
    THEN
      RAISE EXCEPTION 'Invalid private lesson configuration'
        USING ERRCODE='22023';
    END IF;
    IF coalesce(v_rule->>'language_code',p_language) <> p_language THEN
      CONTINUE;
    END IF;
    v_authorized := false;
    FOR v_member IN
      SELECT member.value
        FROM jsonb_array_elements(
          coalesce(v_rule->'emails','[]'::jsonb)
        ) AS member(value)
    LOOP
      IF jsonb_typeof(v_member)<>'string' THEN
        RAISE EXCEPTION 'Invalid private lesson membership'
          USING ERRCODE='22023';
      END IF;
      IF lower(v_member #>> '{}')=v_email THEN v_authorized:=true; END IF;
    END LOOP;
    IF v_authorized THEN CONTINUE; END IF;

    IF nullif(btrim(v_rule->>'topic_id'),'') IS NOT NULL
      AND NOT (v_topics @> jsonb_build_array(v_rule->>'topic_id')) THEN
      v_topics := v_topics || jsonb_build_array(v_rule->>'topic_id');
    END IF;
    v_groups:=coalesce(v_rule->'sentence_groups','[]'::jsonb);
    FOR v_group IN SELECT value FROM jsonb_array_elements_text(v_groups)
    LOOP
      IF nullif(btrim(v_group),'') IS NOT NULL
         AND NOT (v_hidden_groups @> jsonb_build_array(v_group)) THEN
        v_hidden_groups := v_hidden_groups || jsonb_build_array(v_group);
      END IF;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object(
    'contract',1,'topics',v_topics,'groups',v_hidden_groups
  );
END $function$;

REVOKE ALL ON FUNCTION kg_chart_ol1b_private.private_visibility_legacy(text)
  FROM PUBLIC,anon,authenticated,service_role;

-- Keep the existing public name/signature for verified legacy clients. A
-- managed learner gets no exclusion IDs, even for a selected language.
CREATE OR REPLACE FUNCTION public.kg_chart_my_private_lesson_visibility(p_language text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF kg_chart_ol1b_private.caller()->>'mode' IS DISTINCT FROM 'legacy' THEN
    RAISE EXCEPTION 'Legacy visibility endpoint unavailable' USING ERRCODE='42501';
  END IF;
  RETURN kg_chart_ol1b_private.private_visibility_legacy(p_language);
END $$;
REVOKE ALL ON FUNCTION public.kg_chart_my_private_lesson_visibility(text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_my_private_lesson_visibility(text) TO authenticated;

-- The existing internal topic/sentence enforcement continues to use the exact
-- exclusion algorithm. No new sentence-to-topic mapping or changed grant logic.
CREATE OR REPLACE FUNCTION kg_chart_ol1b_private.can_topic(p_lang text,p_topic text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb := kg_chart_ol1b_private.caller(); v jsonb;
BEGIN
  IF c IS NULL OR NOT kg_chart_ol1b_private.can_language(p_lang) THEN RETURN false; END IF;
  IF c->>'mode'='legacy' THEN RETURN true; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.kg_chart_access_topics a
    JOIN public.kg_chart_topic_translations x ON x.topic_id=a.topic_id AND x.language_code=a.language_code
    JOIN public.kg_chart_topics t ON t.id=a.topic_id
    WHERE a.email=c->>'email' AND a.language_code=p_lang AND a.topic_id=p_topic AND NOT t.is_hidden)
  THEN RETURN false; END IF;
  -- Reuse the installed, unchanged compatibility hotfix; malformed rules fail closed.
  IF NOT kg_chart_ol1b_private.private_rules_valid() THEN RETURN false; END IF;
  v:=kg_chart_ol1b_private.private_visibility_legacy(p_lang);
  RETURN NOT ((v->'topics') @> jsonb_build_array(p_topic));
EXCEPTION WHEN invalid_parameter_value THEN RETURN false;
END $$;

CREATE OR REPLACE FUNCTION kg_chart_ol1b_private.can_sentence(p_lang text,p_sentence uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb := kg_chart_ol1b_private.caller(); v jsonb; grp text;
BEGIN
  IF c IS NULL OR NOT kg_chart_ol1b_private.can_language(p_lang) THEN RETURN false; END IF;
  IF c->>'mode'='legacy' THEN RETURN true; END IF;
  IF NOT (kg_chart_ol1b_private.can_feature('quiz.sentences') OR kg_chart_ol1b_private.can_feature('quiz.typing')
    OR kg_chart_ol1b_private.can_feature('quiz.speak') OR kg_chart_ol1b_private.can_feature('quiz.say'))
  THEN RETURN false; END IF;
  SELECT group_name INTO grp FROM public.kg_chart_sentences WHERE id=p_sentence AND language_code=p_lang;
  IF NOT FOUND THEN RETURN false; END IF;
  -- Production has language/group but no reviewed sentence-to-topic mapping.
  -- Sentence access is language + feature + private-group scope. Topic grants
  -- apply to vocabulary/chart; no inferred sentence topic or offline mapping.
  IF NOT kg_chart_ol1b_private.private_rules_valid() THEN RETURN false; END IF;
  v:=kg_chart_ol1b_private.private_visibility_legacy(p_lang);
  RETURN NOT ((v->'groups') @> jsonb_build_array(grp));
EXCEPTION WHEN invalid_parameter_value THEN RETURN false;
END $$;

-- Same authorization gate as OL1B saves/publication. VOLATILE intentionally:
-- after waiting in READ COMMITTED, subsequent reads observe the current state.
-- A repeatable-read stale snapshot is fenced by OL1B's physical gate update.
-- Call via POST in a normal transaction; this acquires a row lock, not DML.
CREATE FUNCTION kg_chart_ol1b_private.require_chart_reader()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb;
BEGIN
  PERFORM kg_chart_ol1b_private.lock_gate_shared();
  c:=kg_chart_ol1b_private.caller();
  IF c IS NULL OR c->>'mode' IS DISTINCT FROM 'restricted'
    OR NOT kg_chart_ol1b_private.can_feature('chart')
    OR NOT kg_chart_ol1b_private.private_rules_valid() THEN
    RAISE EXCEPTION 'Current managed Chart admission required' USING ERRCODE='42501';
  END IF;
  RETURN c;
END $$;

-- Positive grants only, with explicit text projection. No raw settings,
-- denied identifiers, media paths, membership lists, preferences or history.
CREATE FUNCTION public.kg_chart_ol2_my_chart_catalog()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb; langs jsonb; topics jsonb; result jsonb;
BEGIN
  c:=kg_chart_ol1b_private.require_chart_reader();
  SELECT coalesce(jsonb_agg(jsonb_build_object('code',l.code,'name_english',l.name_english,
      'name_native',l.name_native,'flag_emoji',l.flag_emoji) ORDER BY l.sort_order NULLS LAST,l.code),'[]'::jsonb)
    INTO langs
    FROM public.kg_chart_access_languages a JOIN public.kg_chart_languages l ON l.code=a.language_code
    WHERE a.email=c->>'email' AND kg_chart_ol1b_private.can_language(l.code::text);
  SELECT coalesce(jsonb_agg(jsonb_build_object('language_code',a.language_code,'topic_id',a.topic_id,
      'title_native',tt.title_native,'title_devanagari',tt.title_devanagari,'pinyin',tt.pinyin)
      ORDER BY a.language_code,t.sort_order NULLS LAST,a.topic_id),'[]'::jsonb)
    INTO topics
    FROM public.kg_chart_access_topics a JOIN public.kg_chart_topics t ON t.id=a.topic_id
      JOIN public.kg_chart_topic_translations tt ON tt.topic_id=a.topic_id AND tt.language_code=a.language_code
    WHERE a.email=c->>'email' AND kg_chart_ol1b_private.can_topic(a.language_code::text,a.topic_id::text);
  IF jsonb_array_length(langs)>100 OR jsonb_array_length(topics)>2000 THEN
    RAISE EXCEPTION 'Chart catalog exceeds reviewed bounds' USING ERRCODE='54000';
  END IF;
  result:=jsonb_build_object('contract',1,'mode','restricted','server_enforced',true,
      'owner_id',c->>'uid','permission_revision',(c->>'revision')::bigint,
      'languages',langs,'topics',topics);
  IF octet_length(result::text)>2097152 THEN RAISE EXCEPTION 'Chart catalog exceeds reviewed byte bound' USING ERRCODE='54000'; END IF;
  RETURN result;
END $$;

CREATE FUNCTION public.kg_chart_ol2_my_chart_topic(p_expected_revision bigint,p_language text,p_topic text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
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
END $$;

REVOKE ALL ON FUNCTION kg_chart_ol1b_private.require_chart_reader()
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.kg_chart_ol2_my_chart_catalog(),public.kg_chart_ol2_my_chart_topic(bigint,text,text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_ol2_my_chart_catalog(),public.kg_chart_ol2_my_chart_topic(bigint,text,text)
  TO authenticated;
DO $acl$
DECLARE role_name text; signature text; permitted boolean;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    FOREACH signature IN ARRAY ARRAY[
      'kg_chart_ol1b_private.private_visibility_legacy(text)',
      'kg_chart_ol1b_private.require_chart_reader()',
      'kg_chart_ol1b_private.can_topic(text,text)',
      'kg_chart_ol1b_private.can_sentence(text,uuid)',
      'public.kg_chart_my_private_lesson_visibility(text)',
      'public.kg_chart_ol2_my_chart_catalog()',
      'public.kg_chart_ol2_my_chart_topic(bigint,text,text)'
    ] LOOP
      permitted:=role_name='authenticated' AND signature NOT IN (
        'kg_chart_ol1b_private.private_visibility_legacy(text)','kg_chart_ol1b_private.require_chart_reader()');
      IF has_function_privilege(role_name,signature,'EXECUTE') IS DISTINCT FROM permitted THEN
        RAISE EXCEPTION 'Unexpected effective OL2 function access: % %',role_name,signature USING ERRCODE='42501';
      END IF;
    END LOOP;
  END LOOP;
END $acl$;
COMMIT;
