-- OL-2-M1: review-only protected online Chart word media foundation.
-- No activation, Storage creation, object copy or real learner changes.
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('kg_chart_ol2_online_media_v1'));
DO $preflight$
DECLARE e record; proc pg_proc%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.kg_chart_access_profiles'::regclass
    AND conname='kg_ol1a_legacy_only' AND convalidated AND pg_get_constraintdef(oid)='CHECK ((mode = ''legacy''::text))')
 OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners)
 OR to_regprocedure('public.kg_chart_ol2_admin_lifecycle_state(uuid,text)') IS NULL
 OR to_regprocedure('public.kg_chart_ol2_admin_managed_grants(uuid,text)') IS NULL
 OR to_regprocedure('public.kg_chart_ol2_my_chart_catalog()') IS NULL
 OR to_regprocedure('public.kg_chart_ol2_my_chart_topic(bigint,text,text)') IS NULL THEN
   RAISE EXCEPTION 'OL2 media requires inactive reviewed prerequisites' USING ERRCODE='55000'; END IF;
 IF to_regclass('kg_chart_ol1b_private.online_chart_media') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE (n.nspname='public' AND p.proname='kg_chart_ol2_my_chart_media')
  OR (n.nspname='kg_chart_ol1b_private' AND p.proname='online_chart_media_guard')) THEN
   RAISE EXCEPTION 'OL2 media object collision' USING ERRCODE='55000'; END IF;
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
('kg_chart_ol1b_private.source_gate()','v',$body$
BEGIN
  IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'KG authorization truncate is not authorized' USING ERRCODE='42501'; END IF;
  PERFORM epoch FROM kg_chart_ol1b_private.gate WHERE singleton FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authorization gate missing' USING ERRCODE='42501'; END IF;
  RETURN NULL;
END $body$),
('kg_chart_ol1b_private.can_language(text)','s',$body$
DECLARE c jsonb := kg_chart_ol1b_private.caller();
BEGIN
  IF c IS NULL THEN RETURN false; END IF;
  IF c->>'mode'='legacy' THEN RETURN true; END IF;
  RETURN p_lang IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.kg_chart_access_languages a
      JOIN public.kg_chart_languages l ON l.code=a.language_code
    WHERE a.email=c->>'email' AND a.language_code=p_lang AND l.is_active IS TRUE);
END $body$),
('kg_chart_ol1b_private.can_feature(text)','s',$body$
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
('kg_chart_ol1b_private.can_topic(text,text)','s',$body$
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
END $body$),
('kg_chart_ol1b_private.private_visibility_legacy(text)','s',$body$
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
END $body$),
('kg_chart_ol1b_private.require_chart_reader()','v',$body$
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
END $body$)
 ) AS x(signature,volatility,body) LOOP
   SELECT * INTO proc FROM pg_proc WHERE oid=to_regprocedure(e.signature);
   IF NOT FOUND OR proc.prosrc IS DISTINCT FROM e.body OR NOT proc.prosecdef
      OR proc.provolatile::text IS DISTINCT FROM e.volatility
      OR NOT coalesce(proc.proconfig @> ARRAY['search_path=pg_catalog'],false)
      OR proc.proowner IS DISTINCT FROM (SELECT oid FROM pg_roles WHERE rolname=current_user) THEN
     RAISE EXCEPTION 'OL2 media reviewed helper drift: %',e.signature USING ERRCODE='55000'; END IF;
 END LOOP;
END $preflight$;

-- Separate opaque copies, NOT references to old public URLs. No FK that
-- would block legacy source edits/deletions. Stale source matches deny.
-- Only an independently authorized future staging procedure may populate it.
CREATE TABLE kg_chart_ol1b_private.online_chart_media (
 asset_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 word_id uuid NOT NULL,
 language_code text NOT NULL CHECK(language_code ~ '^[a-z]{2,3}$'),
 topic_id text NOT NULL CHECK(length(topic_id) BETWEEN 1 AND 50 AND topic_id=btrim(topic_id)),
 kind text NOT NULL CHECK(kind IN ('image','audio')),
 voice text,
 expected_source text NOT NULL CHECK(length(expected_source) BETWEEN 1 AND 16384 AND btrim(expected_source)<>''),
 mime_type text NOT NULL,
 state text NOT NULL DEFAULT 'staged' CHECK(state IN ('staged','verified','disabled')),
 byte_size integer CHECK(byte_size BETWEEN 1 AND 5242880),
 sha256_hex text CHECK(sha256_hex ~ '^[0-9a-f]{64}$'),
 verified_at timestamptz,
 verification_receipt_sha256 text CHECK(verification_receipt_sha256 ~ '^[0-9a-f]{64}$'),
 CHECK((kind='image' AND voice IS NULL AND mime_type IN ('image/jpeg','image/png','image/webp'))
    OR (kind='audio' AND voice IS NOT NULL AND voice IN ('m','f') AND mime_type='audio/mpeg')),
 CHECK(state<>'verified' OR (byte_size IS NOT NULL AND sha256_hex IS NOT NULL
   AND verified_at IS NOT NULL AND verification_receipt_sha256 IS NOT NULL))
);
CREATE UNIQUE INDEX online_chart_media_one_verified
 ON kg_chart_ol1b_private.online_chart_media(word_id,language_code,topic_id,kind,voice) NULLS NOT DISTINCT WHERE state='verified';
ALTER TABLE kg_chart_ol1b_private.online_chart_media ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE kg_chart_ol1b_private.online_chart_media FROM PUBLIC,anon,authenticated,service_role;

-- Registry identity cannot be repointed or resurrected. Staged proof may be
-- set on verification. Verified proof survives disable. No API writer.
CREATE FUNCTION kg_chart_ol1b_private.online_chart_media_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.state<>'staged' THEN RAISE EXCEPTION 'Stage new media identity first' USING ERRCODE='42501'; END IF;
   RETURN NEW;
 END IF;
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Media identity is retained' USING ERRCODE='42501'; END IF;
 IF (to_jsonb(NEW)-ARRAY['state','byte_size','sha256_hex','verified_at','verification_receipt_sha256'])
    IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','byte_size','sha256_hex','verified_at','verification_receipt_sha256'])
 OR NOT ((OLD.state='staged' AND NEW.state IN ('verified','disabled')) OR (OLD.state='verified' AND NEW.state='disabled'))
 OR (NEW.state='disabled' AND (to_jsonb(NEW)-'state') IS DISTINCT FROM (to_jsonb(OLD)-'state')) THEN
   RAISE EXCEPTION 'Immutable media identity or invalid state transition' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION kg_chart_ol1b_private.online_chart_media_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER online_chart_media_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE
 ON kg_chart_ol1b_private.online_chart_media FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.source_gate();
CREATE TRIGGER online_chart_media_guard BEFORE INSERT OR UPDATE OR DELETE
 ON kg_chart_ol1b_private.online_chart_media FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.online_chart_media_guard();

-- Current managed Chart admission and source revision under the common gate.
-- Disallowed resources raise generic denial before registry lookup. Only
-- a current allowed word with no verified exact-source asset returns NULL.
CREATE FUNCTION public.kg_chart_ol2_my_chart_media(p_expected_revision bigint,p_language text,p_topic text,p_word uuid,p_kind text,p_voice text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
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
END $$;
REVOKE ALL ON FUNCTION public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text) TO authenticated;
DO $acl$
DECLARE role_name text; privilege_name text;
BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   FOREACH privilege_name IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
     IF has_table_privilege(role_name,'kg_chart_ol1b_private.online_chart_media',privilege_name) THEN
       RAISE EXCEPTION 'Unexpected effective OL2 media registry access: % %',role_name,privilege_name USING ERRCODE='42501'; END IF;
   END LOOP;
   FOREACH privilege_name IN ARRAY ARRAY['SELECT','INSERT','UPDATE','REFERENCES'] LOOP
     IF has_any_column_privilege(role_name,'kg_chart_ol1b_private.online_chart_media',privilege_name) THEN
       RAISE EXCEPTION 'Unexpected effective OL2 media column access: % %',role_name,privilege_name USING ERRCODE='42501'; END IF;
   END LOOP;
   IF has_function_privilege(role_name,'kg_chart_ol1b_private.online_chart_media_guard()','EXECUTE')
   OR has_function_privilege(role_name,'public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)','EXECUTE') IS DISTINCT FROM (role_name='authenticated') THEN
     RAISE EXCEPTION 'Unexpected effective OL2 media function access: %',role_name USING ERRCODE='42501'; END IF;
 END LOOP;
END $acl$;
COMMIT;
