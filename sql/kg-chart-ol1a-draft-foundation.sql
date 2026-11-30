-- OL-1A: review-only production-compatible, UNENFORCED permission foundation.
-- Standalone alternative to U1/U2/U3A historical proposals, not an overlay.
-- Never auto-apply; only separately approved hosted integration in OL-3.
-- Deliberately fails closed if any candidate object already exists. No existing
-- source table/function/policy is altered. No synthetic Auth implementation here.
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('kg_chart_ol1a_foundation_v1'));

CREATE SCHEMA kg_chart_ol1a_private;
REVOKE ALL ON SCHEMA kg_chart_ol1a_private FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA kg_chart_ol1a_private TO authenticated;

-- The F2A verified-admin contract is stricter than the old admin registry.
CREATE FUNCTION kg_chart_ol1a_private.verified_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
  SELECT auth.uid() IS NOT NULL
    AND public.kg_chart_is_admin() IS TRUE
    AND EXISTS (SELECT 1 FROM auth.users u JOIN public.kg_chart_users k
      ON k.email=lower(u.email)
      WHERE u.id=auth.uid() AND u.email_confirmed_at IS NOT NULL AND k.role='admin');
$$;
REVOKE ALL ON FUNCTION kg_chart_ol1a_private.verified_admin() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION kg_chart_ol1a_private.verified_admin() TO authenticated;

CREATE TABLE public.kg_chart_access_profiles (
  email text PRIMARY KEY REFERENCES public.kg_chart_users(email)
    ON UPDATE CASCADE ON DELETE CASCADE,
  mode text NOT NULL DEFAULT 'legacy' CONSTRAINT kg_ol1a_legacy_only CHECK (mode = 'legacy'),
  revision bigint NOT NULL DEFAULT 1 CONSTRAINT kg_ol1a_ordinary_revision CHECK (revision BETWEEN 1 AND 9007199254740990),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kg_chart_access_profiles_lower_email CHECK (email = lower(btrim(email)))
);

CREATE TABLE public.kg_chart_access_languages (
  email text NOT NULL REFERENCES public.kg_chart_access_profiles(email)
    ON UPDATE CASCADE ON DELETE CASCADE,
  language_code varchar(10) NOT NULL REFERENCES public.kg_chart_languages(code)
    ON UPDATE CASCADE ON DELETE CASCADE,
  PRIMARY KEY (email, language_code)
);

CREATE TABLE public.kg_chart_access_topics (
  email text NOT NULL,
  language_code varchar(10) NOT NULL,
  topic_id varchar(50) NOT NULL,
  PRIMARY KEY (email, language_code, topic_id),
  CONSTRAINT kg_u1_topics_selected_language_fk
    FOREIGN KEY (email, language_code)
    REFERENCES public.kg_chart_access_languages(email, language_code)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT kg_u1_topics_translation_fk
    FOREIGN KEY (topic_id, language_code)
    REFERENCES public.kg_chart_topic_translations(topic_id, language_code)
    ON UPDATE CASCADE ON DELETE CASCADE
);

-- Stable, explicit feature keys matching the *current* app surfaces.
-- U2 may show human-readable labels. Future feature keys require review.
CREATE TABLE public.kg_chart_access_feature_catalog (
  feature_key text PRIMARY KEY
    CHECK (feature_key ~ '^[a-z][a-z0-9_.]*$'),
  family text NOT NULL CHECK (family IN ('navigation','quiz','offline')),
  label text NOT NULL CHECK (btrim(label) <> ''),
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true
);

INSERT INTO public.kg_chart_access_feature_catalog
  (feature_key, family, label, sort_order)
VALUES
  ('chart', 'navigation', 'Chart lessons', 10),
  ('cards', 'navigation', 'Flashcards', 20),
  ('progress', 'navigation', 'Progress', 30),
  ('quiz.words', 'quiz', 'Words quiz', 40),
  ('quiz.sentences', 'quiz', 'Sentences quiz', 50),
  ('quiz.typing', 'quiz', 'Typing practice', 60),
  ('quiz.speak', 'quiz', 'Speak / listen practice', 70),
  ('quiz.say', 'quiz', 'Pronunciation assessment', 80),
  ('quiz.colours', 'quiz', 'Colours quiz', 90),
  ('offline.pack', 'offline', 'Download/update offline language pack', 100)
ON CONFLICT (feature_key) DO NOTHING;

CREATE TABLE public.kg_chart_access_features (
  email text NOT NULL REFERENCES public.kg_chart_access_profiles(email)
    ON UPDATE CASCADE ON DELETE CASCADE,
  feature_key text NOT NULL REFERENCES public.kg_chart_access_feature_catalog(feature_key)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  PRIMARY KEY (email, feature_key)
);

CREATE TABLE public.kg_chart_access_draft_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL REFERENCES public.kg_chart_users(email)
    ON UPDATE CASCADE ON DELETE CASCADE,
  revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740990),
  changed_by uuid NOT NULL,
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(email,revision)
);

ALTER TABLE public.kg_chart_access_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.kg_chart_access_profiles FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON TABLE public.kg_chart_access_profiles TO authenticated;
CREATE POLICY kg_ol1a_verified_admin_read ON public.kg_chart_access_profiles
  FOR SELECT TO authenticated USING ((SELECT kg_chart_ol1a_private.verified_admin()));

ALTER TABLE public.kg_chart_access_languages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.kg_chart_access_languages FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON TABLE public.kg_chart_access_languages TO authenticated;
CREATE POLICY kg_ol1a_verified_admin_read ON public.kg_chart_access_languages
  FOR SELECT TO authenticated USING ((SELECT kg_chart_ol1a_private.verified_admin()));

ALTER TABLE public.kg_chart_access_topics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.kg_chart_access_topics FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON TABLE public.kg_chart_access_topics TO authenticated;
CREATE POLICY kg_ol1a_verified_admin_read ON public.kg_chart_access_topics
  FOR SELECT TO authenticated USING ((SELECT kg_chart_ol1a_private.verified_admin()));

ALTER TABLE public.kg_chart_access_feature_catalog ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.kg_chart_access_feature_catalog FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON TABLE public.kg_chart_access_feature_catalog TO authenticated;
CREATE POLICY kg_ol1a_verified_admin_read ON public.kg_chart_access_feature_catalog
  FOR SELECT TO authenticated USING ((SELECT kg_chart_ol1a_private.verified_admin()));

ALTER TABLE public.kg_chart_access_features ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.kg_chart_access_features FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON TABLE public.kg_chart_access_features TO authenticated;
CREATE POLICY kg_ol1a_verified_admin_read ON public.kg_chart_access_features
  FOR SELECT TO authenticated USING ((SELECT kg_chart_ol1a_private.verified_admin()));

ALTER TABLE public.kg_chart_access_draft_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.kg_chart_access_draft_audit FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON TABLE public.kg_chart_access_draft_audit TO authenticated;
CREATE POLICY kg_ol1a_verified_admin_read ON public.kg_chart_access_draft_audit
  FOR SELECT TO authenticated USING ((SELECT kg_chart_ol1a_private.verified_admin()));
REVOKE ALL ON SEQUENCE public.kg_chart_access_draft_audit_id_seq FROM PUBLIC,anon,authenticated,service_role;

-- Reviewed F2A selection validation, legacy-only mode and atomic audit.
CREATE FUNCTION public.kg_chart_u2_save_access_draft(
  p_email text,
  p_languages text[],
  p_topics jsonb,
  p_features text[],
  p_expected_revision bigint
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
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
$function$;
REVOKE ALL ON FUNCTION public.kg_chart_u2_save_access_draft(text,text[],jsonb,text[],bigint)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_u2_save_access_draft(text,text[],jsonb,text[],bigint)
  TO authenticated;

-- U3A identity-bound snapshot; there is NO restricted branch in OL-1A.
-- Do not expose draft language/topic/feature selections to learners.
CREATE FUNCTION public.kg_chart_u3_my_access_snapshot()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_role text;
  v_mode text;
  v_revision bigint;
BEGIN
  IF v_uid IS NULL OR public.kg_chart_is_allowed() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'KG Chart account access is not approved' USING ERRCODE='42501';
  END IF;
  SELECT lower(u.email) INTO v_email FROM auth.users u
    WHERE u.id=v_uid AND u.email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'Verified KG Chart account required' USING ERRCODE='42501';
  END IF;
  IF public.kg_chart_is_admin() IS NOT TRUE THEN
    SELECT k.role INTO v_role FROM public.kg_chart_users k WHERE k.email=v_email;
    IF v_role IS NULL THEN
      RAISE EXCEPTION 'KG Chart account access is not approved' USING ERRCODE='42501';
    END IF;
    IF v_role='operator' THEN
      SELECT p.mode,p.revision INTO v_mode,v_revision
        FROM public.kg_chart_access_profiles p WHERE p.email=v_email;
      IF v_mode IS NOT NULL AND v_mode IS DISTINCT FROM 'legacy' THEN
        RAISE EXCEPTION 'Restricted activation unavailable' USING ERRCODE='42501';
      END IF;
    END IF;
  END IF;
  RETURN jsonb_build_object('contract',1,'mode','legacy','revision',coalesce(v_revision,0),
    'languages',NULL,'topics',NULL,'features',NULL,'server_enforced',false);
END;
$$;
REVOKE ALL ON FUNCTION public.kg_chart_u3_my_access_snapshot() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_u3_my_access_snapshot() TO authenticated;

-- Fail installation if an unexpected inherited/default ACL undermines the
-- candidate. Source ACLs are not changed in this phase.
DO $$
DECLARE
  v_role text;
  v_table text;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    FOREACH v_table IN ARRAY ARRAY['public.kg_chart_access_profiles','public.kg_chart_access_languages','public.kg_chart_access_topics','public.kg_chart_access_feature_catalog','public.kg_chart_access_features','public.kg_chart_access_draft_audit'] LOOP
      IF has_table_privilege(v_role,v_table,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         OR has_any_column_privilege(v_role,v_table,'INSERT,UPDATE,REFERENCES')
         OR (v_role<>'authenticated' AND has_table_privilege(v_role,v_table,'SELECT')) THEN
        RAISE EXCEPTION 'Unexpected permission table API privilege: % %',v_role,v_table;
      END IF;
    END LOOP;
    IF has_sequence_privilege(v_role,'public.kg_chart_access_draft_audit_id_seq','USAGE,SELECT,UPDATE')
      OR (v_role<>'authenticated' AND (
        has_function_privilege(v_role,'public.kg_chart_u2_save_access_draft(text,text[],jsonb,text[],bigint)','EXECUTE')
        OR has_function_privilege(v_role,'public.kg_chart_u3_my_access_snapshot()','EXECUTE')
        OR has_function_privilege(v_role,'kg_chart_ol1a_private.verified_admin()','EXECUTE'))) THEN
      RAISE EXCEPTION 'Unexpected permission RPC/sequence API privilege: %',v_role;
    END IF;
  END LOOP;
END;
$$;
COMMIT;
