-- OL-1B source authorization and coordinated publication candidate.
-- REVIEW ONLY. Load after kg-chart-ol1a-draft-foundation.sql and
-- kg-chart-ol1b-identity-lifecycle.sql. No hosted execution or activation.
-- Retains the OL-1A legacy-only mode constraint. Disposable tests alone may
-- remove that constraint to exercise invented managed learners.
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('kg_chart_ol1b_source_authorization_v1'));

-- Refuse an unknown KG source/view or callable KG function before touching
-- policies. Installation must not bless an unaudited extra bypass surface.
DO $surface$
BEGIN
  IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname LIKE 'kg_chart_%' AND c.relkind IN ('r','p','v','m','f')
      AND NOT (c.relkind='r' AND c.relname=ANY(ARRAY['kg_chart_admins','kg_chart_colour_phrases','kg_chart_flags','kg_chart_languages','kg_chart_progress_resets','kg_chart_pronunciation_attempts','kg_chart_quiz_answers','kg_chart_quiz_sessions','kg_chart_reviews','kg_chart_sentences','kg_chart_settings','kg_chart_topic_completions','kg_chart_topic_translations','kg_chart_topic_unlocks','kg_chart_topics','kg_chart_user_levels','kg_chart_user_prefs','kg_chart_user_ratings','kg_chart_users','kg_chart_vocabulary','kg_chart_vocabulary_translations','kg_chart_access_profiles','kg_chart_access_languages','kg_chart_access_topics','kg_chart_access_feature_catalog','kg_chart_access_features','kg_chart_access_draft_audit']))) THEN
    RAISE EXCEPTION 'Unreviewed KG relation/view surface' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND (p.proname LIKE 'kg_chart_%' OR (p.prosecdef AND p.prosrc ~* 'kg_chart_'))
      AND NOT p.oid=ANY(ARRAY['public.kg_chart_accept_review(uuid,text)'::regprocedure::oid,'public.kg_chart_admin_user_emails()'::regprocedure::oid,'public.kg_chart_can_review(text)'::regprocedure::oid,'public.kg_chart_check_level_up(text)'::regprocedure::oid,'public.kg_chart_is_admin()'::regprocedure::oid,'public.kg_chart_is_allowed()'::regprocedure::oid,'public.kg_chart_my_answers(text)'::regprocedure::oid,'public.kg_chart_my_private_lesson_visibility(text)'::regprocedure::oid,'public.kg_chart_review_langs()'::regprocedure::oid,'public.kg_chart_reviews_stamp()'::regprocedure::oid,'public.kg_chart_rule_int(jsonb,text,text,integer,integer,integer)'::regprocedure::oid,'public.kg_chart_set_reviewer(text,text,text[])'::regprocedure::oid,'public.kg_chart_update_timestamp()'::regprocedure::oid,'public.kg_chart_user_levels_guard()'::regprocedure::oid,'public.kg_chart_u2_save_access_draft(text,text[],jsonb,text[],bigint)'::regprocedure::oid,'public.kg_chart_u3_my_access_snapshot()'::regprocedure::oid,'public.kg_chart_ol1b_review_learner(uuid,text)'::regprocedure::oid,'public.kg_chart_ol1b_publish_learner(uuid,text,text,text,bigint,text[],jsonb,text[])'::regprocedure::oid,'public.kg_chart_ol1b_replace_grants(uuid,text,bigint,text[],jsonb,text[])'::regprocedure::oid,'public.kg_chart_ol1b_learner_lifecycle(uuid,text,bigint,text,text[],jsonb,text[])'::regprocedure::oid])) THEN
    RAISE EXCEPTION 'Unreviewed KG RPC surface' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM pg_class v JOIN pg_namespace nv ON nv.oid=v.relnamespace
    JOIN pg_rewrite r ON r.ev_class=v.oid JOIN pg_depend d ON d.classid='pg_rewrite'::regclass AND d.objid=r.oid
    JOIN pg_class src ON d.refclassid='pg_class'::regclass AND d.refobjid=src.oid
    JOIN pg_namespace ns ON ns.oid=src.relnamespace
    WHERE nv.nspname='public' AND v.relkind IN ('v','m') AND ns.nspname='public' AND src.relname LIKE 'kg_chart_%') THEN
    RAISE EXCEPTION 'Unreviewed public view over KG data' USING ERRCODE='55000'; END IF;

END $surface$;
DO $$ BEGIN IF md5(regexp_replace(pg_get_functiondef('public.kg_chart_is_admin()'::regprocedure), '\s+', ' ', 'g')) <> '8beb4ededd926f8267b17c6bf33a29a7' THEN RAISE EXCEPTION 'OL1B unchanged source function drift: kg_chart_is_admin()' USING ERRCODE='55000'; END IF; END $$;
DO $$ BEGIN IF md5(regexp_replace(pg_get_functiondef('public.kg_chart_is_allowed()'::regprocedure), '\s+', ' ', 'g')) <> 'b439e1aac993279ccb9d6ed434963bdd' THEN RAISE EXCEPTION 'OL1B unchanged source function drift: kg_chart_is_allowed()' USING ERRCODE='55000'; END IF; END $$;
DO $$ BEGIN IF md5(regexp_replace(pg_get_functiondef('public.kg_chart_my_private_lesson_visibility(text)'::regprocedure), '\s+', ' ', 'g')) <> '45d918cdff8441641f713bb0f517cc18' THEN RAISE EXCEPTION 'OL1B unchanged source function drift: kg_chart_my_private_lesson_visibility(text)' USING ERRCODE='55000'; END IF; END $$;
DO $$ BEGIN IF md5(regexp_replace(pg_get_functiondef('public.kg_chart_reviews_stamp()'::regprocedure), '\s+', ' ', 'g')) <> '7837ecd8692777192ae9ba38f5d1c8ef' THEN RAISE EXCEPTION 'OL1B unchanged source function drift: kg_chart_reviews_stamp()' USING ERRCODE='55000'; END IF; END $$;
DO $$ BEGIN IF md5(regexp_replace(pg_get_functiondef('public.kg_chart_rule_int(jsonb,text,text,integer,integer,integer)'::regprocedure), '\s+', ' ', 'g')) <> 'ece63e4072d0a20ac26a13cea139d277' THEN RAISE EXCEPTION 'OL1B unchanged source function drift: kg_chart_rule_int(jsonb,text,text,integer,integer,integer)' USING ERRCODE='55000'; END IF; END $$;
DO $$ BEGIN IF md5(regexp_replace(pg_get_functiondef('public.kg_chart_update_timestamp()'::regprocedure), '\s+', ' ', 'g')) <> '615b760cb868f932b437d1d2bf205dd1' THEN RAISE EXCEPTION 'OL1B unchanged source function drift: kg_chart_update_timestamp()' USING ERRCODE='55000'; END IF; END $$;
DO $$ BEGIN IF md5(regexp_replace(pg_get_functiondef('public.kg_chart_user_levels_guard()'::regprocedure), '\s+', ' ', 'g')) <> '86e4d30831951fc0592d6357c298ca4d' THEN RAISE EXCEPTION 'OL1B unchanged source function drift: kg_chart_user_levels_guard()' USING ERRCODE='55000'; END IF; END $$;

CREATE TABLE kg_chart_ol1b_private.source_audit (
  epoch bigint PRIMARY KEY,
  source_name text NOT NULL,
  operation text NOT NULL CHECK(operation IN ('INSERT','UPDATE','DELETE')),
  removed_rows bigint NOT NULL CHECK(removed_rows>=0),
  added_rows bigint NOT NULL CHECK(added_rows>=0),
  profiles jsonb NOT NULL CHECK(jsonb_typeof(profiles)='array'),
  actor_id uuid,
  actor_kind text NOT NULL,
  transaction_id bigint NOT NULL,
  published_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE kg_chart_ol1b_private.source_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON kg_chart_ol1b_private.source_audit FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER ol1b_source_audit_immutable BEFORE UPDATE OR DELETE ON kg_chart_ol1b_private.source_audit FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.immutable();
CREATE TRIGGER ol1b_source_audit_no_truncate BEFORE TRUNCATE ON kg_chart_ol1b_private.source_audit FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.immutable();

CREATE FUNCTION kg_chart_ol1b_private.can_language(p_lang text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb := kg_chart_ol1b_private.caller();
BEGIN
  IF c IS NULL THEN RETURN false; END IF;
  IF c->>'mode'='legacy' THEN RETURN true; END IF;
  RETURN p_lang IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.kg_chart_access_languages a
      JOIN public.kg_chart_languages l ON l.code=a.language_code
    WHERE a.email=c->>'email' AND a.language_code=p_lang AND l.is_active IS TRUE);
END $$;
CREATE FUNCTION kg_chart_ol1b_private.can_feature(p_feature text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb := kg_chart_ol1b_private.caller();
BEGIN
  IF c IS NULL THEN RETURN false; END IF;
  IF c->>'mode'='legacy' THEN RETURN true; END IF;
  -- Online authorization never depends on, or grants, unfinished restricted packs.
  IF p_feature IS NULL OR p_feature='offline.pack' THEN RETURN false; END IF;
  RETURN EXISTS(SELECT 1 FROM public.kg_chart_access_features a
    JOIN public.kg_chart_access_feature_catalog f ON f.feature_key=a.feature_key
    WHERE a.email=c->>'email' AND a.feature_key=p_feature AND f.is_active);
END $$;
CREATE FUNCTION kg_chart_ol1b_private.private_rules_valid()
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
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
END $$;
CREATE FUNCTION kg_chart_ol1b_private.can_topic(p_lang text,p_topic text)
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
  v:=public.kg_chart_my_private_lesson_visibility(p_lang);
  RETURN NOT ((v->'topics') @> jsonb_build_array(p_topic));
EXCEPTION WHEN invalid_parameter_value THEN RETURN false;
END $$;
CREATE FUNCTION kg_chart_ol1b_private.can_topic_any(p_topic text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb := kg_chart_ol1b_private.caller();
BEGIN
  IF c IS NULL THEN RETURN false; END IF;
  IF c->>'mode'='legacy' THEN RETURN true; END IF;
  RETURN EXISTS(SELECT 1 FROM public.kg_chart_access_topics a WHERE a.email=c->>'email'
    AND a.topic_id=p_topic AND kg_chart_ol1b_private.can_topic(a.language_code::text,a.topic_id::text));
END $$;
CREATE FUNCTION kg_chart_ol1b_private.can_vocab(p_lang text,p_vocab uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb := kg_chart_ol1b_private.caller();
BEGIN
  IF c IS NULL THEN RETURN false; END IF;
  IF c->>'mode'='legacy' THEN RETURN true; END IF;
  RETURN EXISTS(SELECT 1 FROM public.kg_chart_vocabulary v
    JOIN public.kg_chart_vocabulary_translations t ON t.vocabulary_id=v.id
    WHERE v.id=p_vocab AND t.language_code=p_lang
      AND kg_chart_ol1b_private.can_topic(p_lang,v.topic_id::text));
END $$;
CREATE FUNCTION kg_chart_ol1b_private.can_sentence(p_lang text,p_sentence uuid)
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
  v:=public.kg_chart_my_private_lesson_visibility(p_lang);
  RETURN NOT ((v->'groups') @> jsonb_build_array(grp));
EXCEPTION WHEN invalid_parameter_value THEN RETURN false;
END $$;
CREATE FUNCTION kg_chart_ol1b_private.can_setting(p_key text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb := kg_chart_ol1b_private.caller();
BEGIN
  IF c IS NULL THEN RETURN false; END IF;
  IF c->>'mode'='legacy' THEN RETURN true; END IF;
  RETURN p_key IN ('unlock_rules','pronunciation_daily_limit','admin_bypass_lock')
    AND EXISTS(SELECT 1 FROM public.kg_chart_access_languages a WHERE a.email=c->>'email'
      AND kg_chart_ol1b_private.can_language(a.language_code::text));
END $$;
CREATE FUNCTION kg_chart_ol1b_private.can_history(p_owner uuid,p_lang text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb := kg_chart_ol1b_private.caller();
BEGIN
  IF c IS NULL THEN RETURN false; END IF;
  IF c->>'mode'='legacy' THEN RETURN true; END IF;
  RETURN p_owner=(c->>'uid')::uuid AND kg_chart_ol1b_private.can_language(p_lang)
    AND kg_chart_ol1b_private.can_feature('progress');
END $$;
CREATE FUNCTION kg_chart_ol1b_private.can_session_history(p_session uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb:=kg_chart_ol1b_private.caller(); s public.kg_chart_quiz_sessions;
BEGIN
  IF c IS NULL THEN RETURN false; END IF;
  IF c->>'mode'='legacy' THEN RETURN true; END IF;
  SELECT * INTO s FROM public.kg_chart_quiz_sessions WHERE id=p_session;
  IF NOT FOUND OR NOT kg_chart_ol1b_private.can_history(s.user_id,s.language_code::text) THEN RETURN false; END IF;
  IF s.topic_id IS NOT NULL THEN RETURN kg_chart_ol1b_private.can_topic(s.language_code::text,s.topic_id::text); END IF;
  RETURN EXISTS(SELECT 1 FROM public.kg_chart_quiz_answers a WHERE a.session_id=s.id)
    AND NOT EXISTS(SELECT 1 FROM public.kg_chart_quiz_answers a WHERE a.session_id=s.id
      AND NOT ((a.vocabulary_id IS NOT NULL AND a.sentence_id IS NULL AND kg_chart_ol1b_private.can_vocab(s.language_code::text,a.vocabulary_id))
        OR (a.sentence_id IS NOT NULL AND a.vocabulary_id IS NULL AND kg_chart_ol1b_private.can_sentence(s.language_code::text,a.sentence_id))));
END $$;
CREATE FUNCTION kg_chart_ol1b_private.can_answer_history(p_session uuid,p_vocab uuid,p_sentence uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb := kg_chart_ol1b_private.caller(); s public.kg_chart_quiz_sessions;
BEGIN
  IF c IS NULL THEN RETURN false; END IF;
  IF c->>'mode'='legacy' THEN RETURN true; END IF;
  SELECT * INTO s FROM public.kg_chart_quiz_sessions WHERE id=p_session;
  RETURN FOUND AND kg_chart_ol1b_private.can_history(s.user_id,s.language_code::text)
    AND ((p_vocab IS NOT NULL AND kg_chart_ol1b_private.can_vocab(s.language_code::text,p_vocab))
      OR (p_sentence IS NOT NULL AND kg_chart_ol1b_private.can_sentence(s.language_code::text,p_sentence)));
END $$;

-- Identity-bound current snapshot. The install remains unactivatable under
-- kg_ol1a_legacy_only; server_enforced applies only to a managed profile after
-- separately reviewed activation (or fictional owner setup in isolated tests).
CREATE OR REPLACE FUNCTION public.kg_chart_u3_my_access_snapshot()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb:=kg_chart_ol1b_private.caller(); langs jsonb; topics jsonb; features jsonb;
BEGIN
  IF c IS NULL THEN RAISE EXCEPTION 'Current verified admission required' USING ERRCODE='42501'; END IF;
  IF c->>'mode'='legacy' THEN
    RETURN jsonb_build_object('contract',1,'mode','legacy','revision',(c->>'revision')::bigint,
      'languages',NULL,'topics',NULL,'features',NULL,'server_enforced',false);
  END IF;
  SELECT coalesce(jsonb_agg(a.language_code ORDER BY l.sort_order,a.language_code),'[]'::jsonb) INTO langs
    FROM public.kg_chart_access_languages a JOIN public.kg_chart_languages l ON l.code=a.language_code
    WHERE a.email=c->>'email' AND kg_chart_ol1b_private.can_language(a.language_code::text);
  SELECT coalesce(jsonb_agg(jsonb_build_object('language_code',a.language_code,'topic_id',a.topic_id)
    ORDER BY a.language_code,a.topic_id),'[]'::jsonb) INTO topics
    FROM public.kg_chart_access_topics a WHERE a.email=c->>'email'
      AND kg_chart_ol1b_private.can_topic(a.language_code::text,a.topic_id::text);
  SELECT coalesce(jsonb_agg(a.feature_key ORDER BY a.feature_key),'[]'::jsonb) INTO features
    FROM public.kg_chart_access_features a WHERE a.email=c->>'email' AND kg_chart_ol1b_private.can_feature(a.feature_key);
  RETURN jsonb_build_object('contract',1,'mode','restricted','revision',(c->>'revision')::bigint,
    'languages',langs,'topics',topics,'features',features,'server_enforced',true);
END $$;
REVOKE ALL ON FUNCTION public.kg_chart_u3_my_access_snapshot() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_u3_my_access_snapshot() TO authenticated;

-- Closed until the final save module installs its private transaction intent.
-- No caller-controlled GUC or exposed role switch authorizes a managed write.
CREATE FUNCTION kg_chart_ol1b_private.write_authorized(p_table text,p_owner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT false $$;
CREATE FUNCTION kg_chart_ol1b_private.learner_write_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM kg_chart_ol1b_private.lock_gate_shared();
  IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'KG history truncate is not authorized' USING ERRCODE='42501'; END IF;
  RETURN NULL;
END $$;
CREATE FUNCTION kg_chart_ol1b_private.learner_write_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE before_row jsonb; after_row jsonb; r jsonb; owner_id uuid; owner_email text;
BEGIN
  IF TG_OP<>'INSERT' THEN before_row:=to_jsonb(OLD); END IF;
  IF TG_OP<>'DELETE' THEN after_row:=to_jsonb(NEW); END IF;
  FOR r IN SELECT x FROM (VALUES(before_row),(after_row)) rows(x) WHERE x IS NOT NULL LOOP
    owner_id:=NULL; owner_email:=NULL;
    IF r ? 'user_id' THEN owner_id:=(r->>'user_id')::uuid;
    ELSIF TG_TABLE_NAME='kg_chart_quiz_answers' THEN
      SELECT user_id INTO owner_id FROM public.kg_chart_quiz_sessions WHERE id=(r->>'session_id')::uuid;
    ELSIF r ? 'email' THEN
      owner_email:=r->>'email';
      SELECT uid INTO owner_id FROM kg_chart_ol1b_private.learners WHERE email=owner_email;
    ELSIF TG_TABLE_NAME='kg_chart_flags' THEN owner_id:=auth.uid();
    END IF;
    -- Global resets affect all retained managed learners, even if issuer is a
    -- legacy administrator; a later reviewed admin operation must own this path.
    IF TG_TABLE_NAME='kg_chart_progress_resets' AND owner_email IS NULL
       AND EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners) THEN
      RAISE EXCEPTION 'Managed global reset requires reviewed path control' USING ERRCODE='42501';
    END IF;
    IF EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners WHERE uid=owner_id)
       AND NOT kg_chart_ol1b_private.write_authorized(TG_TABLE_NAME,owner_id) THEN
      RAISE EXCEPTION 'Managed learner write requires its versioned endpoint' USING ERRCODE='42501';
    END IF;
  END LOOP;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;

-- Source editors acquire the exclusive gate before row locks. The existing
-- identity module owns BEFORE hooks for Auth/users/admins. Actual source
-- mutations publish a physical gate version, fencing stale REPEATABLE READ.
CREATE FUNCTION kg_chart_ol1b_private.source_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'KG authorization truncate is not authorized' USING ERRCODE='42501'; END IF;
  PERFORM epoch FROM kg_chart_ol1b_private.gate WHERE singleton FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authorization gate missing' USING ERRCODE='42501'; END IF;
  RETURN NULL;
END $$;
CREATE FUNCTION kg_chart_ol1b_private.source_image(p_table text,p_row jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
  SELECT CASE p_table
    WHEN 'users' THEN jsonb_build_object('id',p_row->'id','email',p_row->'email','confirmed',p_row->'email_confirmed_at')
    WHEN 'kg_chart_users' THEN p_row-ARRAY['name','created_at']
    WHEN 'kg_chart_settings' THEN CASE WHEN p_row->>'key' IN
      ('private_lessons','unlock_rules','pronunciation_daily_limit','admin_bypass_lock') THEN p_row-'updated_at' ELSE NULL END
    ELSE p_row-ARRAY['updated_at','created_at'] END;
$$;
CREATE FUNCTION kg_chart_ol1b_private.publish_source()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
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
END $$;

-- Every source relation keeps its prior permissive policies and adds a caller-bound restriction.
CREATE POLICY ol1b_read ON public.kg_chart_admins AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_insert ON public.kg_chart_admins AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_admins AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_admins AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_users AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_insert ON public.kg_chart_users AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_users AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_users AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_languages AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.can_language(code::text));
CREATE POLICY ol1b_insert ON public.kg_chart_languages AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_languages AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_languages AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_topics AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.can_topic_any(id::text));
CREATE POLICY ol1b_insert ON public.kg_chart_topics AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_topics AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_topics AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_topic_translations AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.can_topic(language_code::text,topic_id::text));
CREATE POLICY ol1b_insert ON public.kg_chart_topic_translations AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_topic_translations AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_topic_translations AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_vocabulary AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.can_topic_any(topic_id::text));
CREATE POLICY ol1b_insert ON public.kg_chart_vocabulary AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_vocabulary AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_vocabulary AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_vocabulary_translations AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.can_vocab(language_code::text,vocabulary_id));
CREATE POLICY ol1b_insert ON public.kg_chart_vocabulary_translations AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_vocabulary_translations AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_vocabulary_translations AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_sentences AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.can_sentence(language_code,id));
CREATE POLICY ol1b_insert ON public.kg_chart_sentences AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_sentences AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_sentences AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_colour_phrases AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.can_feature('quiz.colours') AND kg_chart_ol1b_private.can_vocab(language_code::text,colour_id) AND kg_chart_ol1b_private.can_vocab(language_code::text,noun_id));
CREATE POLICY ol1b_insert ON public.kg_chart_colour_phrases AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_colour_phrases AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_colour_phrases AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_settings AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.can_setting(key));
CREATE POLICY ol1b_insert ON public.kg_chart_settings AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_settings AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_settings AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_flags AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_insert ON public.kg_chart_flags AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_flags AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_flags AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_reviews AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_insert ON public.kg_chart_reviews AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_reviews AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_reviews AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_user_prefs AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_insert ON public.kg_chart_user_prefs AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_user_prefs AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_user_prefs AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_quiz_sessions AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.can_session_history(id));
CREATE POLICY ol1b_insert ON public.kg_chart_quiz_sessions AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_quiz_sessions AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_quiz_sessions AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_quiz_answers AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.can_answer_history(session_id,vocabulary_id,sentence_id));
CREATE POLICY ol1b_insert ON public.kg_chart_quiz_answers AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_quiz_answers AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_quiz_answers AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_user_ratings AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.can_history(user_id,language_code::text) AND kg_chart_ol1b_private.can_vocab(language_code::text,vocabulary_id));
CREATE POLICY ol1b_insert ON public.kg_chart_user_ratings AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_user_ratings AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_user_ratings AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_topic_completions AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.can_history(user_id,language_code) AND kg_chart_ol1b_private.can_topic(language_code,topic_id));
CREATE POLICY ol1b_insert ON public.kg_chart_topic_completions AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_topic_completions AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_topic_completions AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_pronunciation_attempts AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.can_history(user_id,language_code) AND (kg_chart_ol1b_private.is_legacy() OR (vocabulary_id IS NOT NULL AND kg_chart_ol1b_private.can_vocab(language_code,vocabulary_id)) OR (sentence_id IS NOT NULL AND kg_chart_ol1b_private.can_sentence(language_code,sentence_id))));
CREATE POLICY ol1b_insert ON public.kg_chart_pronunciation_attempts AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_pronunciation_attempts AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_pronunciation_attempts AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_topic_unlocks AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.is_legacy() OR (email=kg_chart_ol1b_private.caller()->>'email' AND kg_chart_ol1b_private.can_topic(language_code,topic_id)));
CREATE POLICY ol1b_insert ON public.kg_chart_topic_unlocks AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_topic_unlocks AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_topic_unlocks AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_user_levels AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.is_legacy() OR (email=kg_chart_ol1b_private.caller()->>'email' AND kg_chart_ol1b_private.can_language(language_code::text)));
CREATE POLICY ol1b_insert ON public.kg_chart_user_levels AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_user_levels AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_user_levels AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE POLICY ol1b_read ON public.kg_chart_progress_resets AS RESTRICTIVE FOR SELECT TO authenticated USING (kg_chart_ol1b_private.is_legacy() OR ((email IS NULL OR email=kg_chart_ol1b_private.caller()->>'email') AND kg_chart_ol1b_private.can_language(language_code)));
CREATE POLICY ol1b_insert ON public.kg_chart_progress_resets AS RESTRICTIVE FOR INSERT TO authenticated  WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_update ON public.kg_chart_progress_resets AS RESTRICTIVE FOR UPDATE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) WITH CHECK (kg_chart_ol1b_private.is_legacy());
CREATE POLICY ol1b_delete ON public.kg_chart_progress_resets AS RESTRICTIVE FOR DELETE TO authenticated USING (kg_chart_ol1b_private.is_legacy()) ;
CREATE TRIGGER ol1b_history_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_quiz_sessions FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_gate();
CREATE TRIGGER ol1b_history_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_quiz_sessions FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_guard();
CREATE TRIGGER ol1b_history_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_quiz_answers FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_gate();
CREATE TRIGGER ol1b_history_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_quiz_answers FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_guard();
CREATE TRIGGER ol1b_history_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_user_ratings FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_gate();
CREATE TRIGGER ol1b_history_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_user_ratings FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_guard();
CREATE TRIGGER ol1b_history_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_topic_completions FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_gate();
CREATE TRIGGER ol1b_history_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_topic_completions FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_guard();
CREATE TRIGGER ol1b_history_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_user_prefs FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_gate();
CREATE TRIGGER ol1b_history_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_user_prefs FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_guard();
CREATE TRIGGER ol1b_history_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_flags FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_gate();
CREATE TRIGGER ol1b_history_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_flags FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_guard();
CREATE TRIGGER ol1b_history_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_pronunciation_attempts FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_gate();
CREATE TRIGGER ol1b_history_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_pronunciation_attempts FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_guard();
CREATE TRIGGER ol1b_history_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_user_levels FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_gate();
CREATE TRIGGER ol1b_history_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_user_levels FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_guard();
CREATE TRIGGER ol1b_history_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_topic_unlocks FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_gate();
CREATE TRIGGER ol1b_history_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_topic_unlocks FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_guard();
CREATE TRIGGER ol1b_history_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_progress_resets FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_gate();
CREATE TRIGGER ol1b_history_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_progress_resets FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_guard();
CREATE TRIGGER ol1b_history_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_reviews FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_gate();
CREATE TRIGGER ol1b_history_guard BEFORE INSERT OR UPDATE OR DELETE ON public.kg_chart_reviews FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.learner_write_guard();
CREATE TRIGGER ol1b_source_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_settings FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.source_gate();
CREATE TRIGGER ol1b_source_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_access_feature_catalog FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.source_gate();
CREATE TRIGGER ol1b_source_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_languages FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.source_gate();
CREATE TRIGGER ol1b_source_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_topics FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.source_gate();
CREATE TRIGGER ol1b_source_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_topic_translations FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.source_gate();
CREATE TRIGGER ol1b_source_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_vocabulary FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.source_gate();
CREATE TRIGGER ol1b_source_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_vocabulary_translations FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.source_gate();
CREATE TRIGGER ol1b_source_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_sentences FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.source_gate();
CREATE TRIGGER ol1b_source_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.kg_chart_colour_phrases FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.source_gate();
CREATE TRIGGER ol1b_publish_insert AFTER INSERT ON public.kg_chart_settings REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_update AFTER UPDATE ON public.kg_chart_settings REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_delete AFTER DELETE ON public.kg_chart_settings REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_insert AFTER INSERT ON public.kg_chart_access_feature_catalog REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_update AFTER UPDATE ON public.kg_chart_access_feature_catalog REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_delete AFTER DELETE ON public.kg_chart_access_feature_catalog REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_insert AFTER INSERT ON public.kg_chart_languages REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_update AFTER UPDATE ON public.kg_chart_languages REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_delete AFTER DELETE ON public.kg_chart_languages REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_insert AFTER INSERT ON public.kg_chart_topics REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_update AFTER UPDATE ON public.kg_chart_topics REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_delete AFTER DELETE ON public.kg_chart_topics REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_insert AFTER INSERT ON public.kg_chart_topic_translations REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_update AFTER UPDATE ON public.kg_chart_topic_translations REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_delete AFTER DELETE ON public.kg_chart_topic_translations REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_insert AFTER INSERT ON public.kg_chart_vocabulary REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_update AFTER UPDATE ON public.kg_chart_vocabulary REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_delete AFTER DELETE ON public.kg_chart_vocabulary REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_insert AFTER INSERT ON public.kg_chart_vocabulary_translations REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_update AFTER UPDATE ON public.kg_chart_vocabulary_translations REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_delete AFTER DELETE ON public.kg_chart_vocabulary_translations REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_insert AFTER INSERT ON public.kg_chart_sentences REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_update AFTER UPDATE ON public.kg_chart_sentences REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_delete AFTER DELETE ON public.kg_chart_sentences REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_insert AFTER INSERT ON public.kg_chart_colour_phrases REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_update AFTER UPDATE ON public.kg_chart_colour_phrases REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_delete AFTER DELETE ON public.kg_chart_colour_phrases REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_insert AFTER INSERT ON public.kg_chart_users REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_update AFTER UPDATE ON public.kg_chart_users REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_delete AFTER DELETE ON public.kg_chart_users REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_insert AFTER INSERT ON public.kg_chart_admins REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_update AFTER UPDATE ON public.kg_chart_admins REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_delete AFTER DELETE ON public.kg_chart_admins REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_insert AFTER INSERT ON auth.users REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_update AFTER UPDATE ON auth.users REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();
CREATE TRIGGER ol1b_publish_delete AFTER DELETE ON auth.users REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.publish_source();

-- Restrict existing SECURITY DEFINER endpoints explicitly. The exact installed
-- Auth predicates, timestamp/level triggers, and private-lesson hotfix survive.
-- Definition guards reject unexpected RPC drift instead of overwriting it.
DO $$ BEGIN IF md5(regexp_replace(pg_get_functiondef('public.kg_chart_my_answers(text)'::regprocedure), '\s+', ' ', 'g')) <> 'e7f0e9967a36562a4ab243ee97583eef' THEN RAISE EXCEPTION 'OL1B existing RPC drift: kg_chart_my_answers(text)' USING ERRCODE='55000'; END IF; END $$;
DO $$ BEGIN IF md5(regexp_replace(pg_get_functiondef('public.kg_chart_check_level_up(text)'::regprocedure), '\s+', ' ', 'g')) <> '5c951dc4f74d84b3bed4cbe9176e7a8b' THEN RAISE EXCEPTION 'OL1B existing RPC drift: kg_chart_check_level_up(text)' USING ERRCODE='55000'; END IF; END $$;
DO $$ BEGIN IF md5(regexp_replace(pg_get_functiondef('public.kg_chart_set_reviewer(text,text,text[])'::regprocedure), '\s+', ' ', 'g')) <> 'a012e9db704b632e1a3a62ff2b7c6e98' THEN RAISE EXCEPTION 'OL1B existing RPC drift: kg_chart_set_reviewer(text,text,text[])' USING ERRCODE='55000'; END IF; END $$;
DO $$ BEGIN IF md5(regexp_replace(pg_get_functiondef('public.kg_chart_accept_review(uuid,text)'::regprocedure), '\s+', ' ', 'g')) <> '67568083d32887413ad27f5700c492e4' THEN RAISE EXCEPTION 'OL1B existing RPC drift: kg_chart_accept_review(uuid,text)' USING ERRCODE='55000'; END IF; END $$;
DO $$ BEGIN IF md5(regexp_replace(pg_get_functiondef('public.kg_chart_review_langs()'::regprocedure), '\s+', ' ', 'g')) <> 'a0b4edb0c05930f2d330543e4c144e50' THEN RAISE EXCEPTION 'OL1B existing RPC drift: kg_chart_review_langs()' USING ERRCODE='55000'; END IF; END $$;
DO $$ BEGIN IF md5(regexp_replace(pg_get_functiondef('public.kg_chart_can_review(text)'::regprocedure), '\s+', ' ', 'g')) <> '20f77c4dc52e0f27d5b0dface8175a82' THEN RAISE EXCEPTION 'OL1B existing RPC drift: kg_chart_can_review(text)' USING ERRCODE='55000'; END IF; END $$;
DO $$ BEGIN IF md5(regexp_replace(pg_get_functiondef('public.kg_chart_admin_user_emails()'::regprocedure), '\s+', ' ', 'g')) <> '7a5b937f1a0c795988deede0170dcc0a' THEN RAISE EXCEPTION 'OL1B existing RPC drift: kg_chart_admin_user_emails()' USING ERRCODE='55000'; END IF; END $$;

CREATE OR REPLACE FUNCTION public.kg_chart_my_answers(p_lang text)
RETURNS TABLE(vocabulary_id text,quiz_type text,is_correct boolean,answered_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.vocabulary_id::text,s.quiz_type::text,a.is_correct,coalesce(a.answered_at,s.completed_at,s.created_at)
 FROM public.kg_chart_quiz_answers a JOIN public.kg_chart_quiz_sessions s ON s.id=a.session_id
 WHERE s.user_id=auth.uid() AND s.language_code=p_lang AND a.vocabulary_id IS NOT NULL
   AND kg_chart_ol1b_private.can_session_history(s.id)
   AND kg_chart_ol1b_private.can_vocab(p_lang,a.vocabulary_id)
 ORDER BY 4,a.id;
$$;
CREATE OR REPLACE FUNCTION public.kg_chart_review_langs()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN NOT kg_chart_ol1b_private.is_legacy() THEN '{}'::text[]
  WHEN public.kg_chart_is_admin() THEN coalesce((SELECT array_agg(l.code::text ORDER BY l.sort_order) FROM public.kg_chart_languages l),'{}'::text[])
  ELSE coalesce((SELECT k.review_languages FROM public.kg_chart_users k
    WHERE k.email=kg_chart_ol1b_private.caller()->>'email'),'{}'::text[]) END;
$$;
CREATE OR REPLACE FUNCTION public.kg_chart_can_review(p_lang text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT kg_chart_ol1b_private.is_legacy() AND p_lang=ANY(public.kg_chart_review_langs());
$$;
CREATE OR REPLACE FUNCTION public.kg_chart_admin_user_emails()
RETURNS TABLE(user_id uuid,email text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT u.id,lower(u.email)::text FROM auth.users u
 WHERE kg_chart_ol1b_private.is_legacy() AND public.kg_chart_is_admin();
$$;
CREATE OR REPLACE FUNCTION public.kg_chart_accept_review(p_id uuid, p_text text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare r public.kg_chart_reviews; t text := btrim(coalesce(p_text, '')); n int;
begin
  perform epoch from kg_chart_ol1b_private.gate where singleton for update;
  if not kg_chart_ol1b_private.is_legacy() then raise exception 'Verified legacy administrator required' using errcode='42501'; end if;
  if not public.kg_chart_is_admin() then raise exception 'admins only'; end if;
  select * into r from public.kg_chart_reviews where id = p_id for update;
  if r.id is null then raise exception 'review not found'; end if;
  if r.status <> 'open' then raise exception 'this review is already %', r.status; end if;
  if t = '' then raise exception 'the new text is empty'; end if;
  if r.item_type = 'word' then
    update public.kg_chart_vocabulary_translations set native_text = t, updated_at = now()
      where vocabulary_id = r.item_id::uuid and language_code = r.language_code;
  elsif r.item_type = 'topic' and r.field = 'title_native' then
    update public.kg_chart_topic_translations set title_native = t, updated_at = now()
      where topic_id = r.item_id and language_code = r.language_code;
  elsif r.item_type = 'topic' and r.field = 'question_native' then
    update public.kg_chart_topic_translations set question_native = t, updated_at = now()
      where topic_id = r.item_id and language_code = r.language_code;
  elsif r.item_type = 'sentence' and r.field = 'native_text' then
    update public.kg_chart_sentences set native_text = t, updated_at = now() where id = r.item_id::uuid;
  elsif r.item_type = 'sentence' and r.field = 'meaning_text' then
    update public.kg_chart_sentences set meaning_text = t, updated_at = now() where id = r.item_id::uuid;
  else
    raise exception 'unknown item % / %', r.item_type, r.field;
  end if;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'the % no longer exists', r.item_type; end if;
  update public.kg_chart_reviews set status = 'accepted', suggestion = t, resolved_at = now() where id = p_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.kg_chart_set_reviewer(p_email text, p_name text, p_languages text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare e text := lower(btrim(p_email));
begin
  perform epoch from kg_chart_ol1b_private.gate where singleton for update;
  if not kg_chart_ol1b_private.is_legacy() then raise exception 'Verified legacy administrator required' using errcode='42501'; end if;
  if not public.kg_chart_is_admin() then raise exception 'admins only'; end if;
  if e is null or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'not an email address: %', p_email; end if;
  if exists(select 1 from kg_chart_ol1b_private.learners where email=e) then raise exception 'Managed learner reviewer changes are not authorized' using errcode='42501'; end if;
  if coalesce(cardinality(p_languages), 0) = 0 then
    delete from public.kg_chart_users where email = e and role = 'reviewer';
    update public.kg_chart_users set review_languages = '{}' where email = e;
    return;
  end if;
  insert into public.kg_chart_users (email, role, name, review_languages)
  values (e, 'reviewer', nullif(btrim(p_name), ''), p_languages)
  on conflict (email) do update
    set review_languages = excluded.review_languages,
        name = coalesce(excluded.name, public.kg_chart_users.name);
end;
$function$;

CREATE OR REPLACE FUNCTION public.kg_chart_check_level_up(p_lang text)
 RETURNS smallint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
  v_email text;
  v_unlocked smallint;
  v_total int := 0;
  v_correct int := 0;
  v_rules jsonb;
  v_answers int;
  v_pct int;
  s record;
begin
  perform kg_chart_ol1b_private.lock_gate_shared();
  if not kg_chart_ol1b_private.is_legacy() then raise exception 'Managed level progression requires reviewed evidence' using errcode='42501'; end if;
  v_email:=kg_chart_ol1b_private.caller()->>'email';
  if auth.uid() is null or v_email is null or not public.kg_chart_is_allowed() then return null; end if;
  select value into v_rules from public.kg_chart_settings where key = 'unlock_rules';
  v_answers := public.kg_chart_rule_int(v_rules, p_lang, 'answers', 40, 10, 200);
  v_pct := public.kg_chart_rule_int(v_rules, p_lang, 'pct', 85, 50, 100);
  perform set_config('kg.level_up', 'on', true);
  insert into public.kg_chart_user_levels (email, language_code) values (v_email, p_lang) on conflict do nothing;
  select unlocked into v_unlocked from public.kg_chart_user_levels where email = v_email and language_code = p_lang for update;
  if v_unlocked >= 4 then return v_unlocked; end if;
  -- most recent quizzes at the highest unlocked level, until they cover v_answers answers (older results count as Easy)
  for s in
    select total_questions, correct_answers from public.kg_chart_quiz_sessions
    where user_id = auth.uid() and language_code = p_lang and coalesce(difficulty, 1) = v_unlocked
      and quiz_type in ('native_to_image', 'image_to_native', 'devanagari_to_image', 'english_to_native', 'listen_to_image', 'listen_to_native')
    order by created_at desc
  loop
    v_total := v_total + coalesce(s.total_questions, 0);
    v_correct := v_correct + coalesce(s.correct_answers, 0);
    exit when v_total >= v_answers;
  end loop;
  if v_total >= v_answers and v_correct * 100 >= v_pct * v_total then
    update public.kg_chart_user_levels set unlocked = unlocked + 1, updated_at = now()
    where email = v_email and language_code = p_lang;
    return v_unlocked + 1;
  end if;
  return v_unlocked;
end $function$;

REVOKE ALL ON FUNCTION public.kg_chart_my_answers(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_my_answers(text) TO authenticated;
REVOKE ALL ON FUNCTION public.kg_chart_check_level_up(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_check_level_up(text) TO authenticated;
REVOKE ALL ON FUNCTION public.kg_chart_set_reviewer(text,text,text[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_set_reviewer(text,text,text[]) TO authenticated;
REVOKE ALL ON FUNCTION public.kg_chart_accept_review(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_accept_review(uuid,text) TO authenticated;
REVOKE ALL ON FUNCTION public.kg_chart_review_langs() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_review_langs() TO authenticated;
REVOKE ALL ON FUNCTION public.kg_chart_can_review(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_can_review(text) TO authenticated;
REVOKE ALL ON FUNCTION public.kg_chart_admin_user_emails() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_admin_user_emails() TO authenticated;

-- Supabase's broad source defaults included TRUNCATE (which bypasses RLS),
-- TRIGGER and REFERENCES. Narrow table AND column grants; inherited leakage
-- fails the effective-privilege check instead of silently weakening the gate.
DO $acl$
DECLARE t text; cols text; role_name text; privilege_name text;
BEGIN
  FOREACH t IN ARRAY ARRAY['kg_chart_admins','kg_chart_colour_phrases','kg_chart_flags','kg_chart_languages','kg_chart_progress_resets','kg_chart_pronunciation_attempts','kg_chart_quiz_answers','kg_chart_quiz_sessions','kg_chart_reviews','kg_chart_sentences','kg_chart_settings','kg_chart_topic_completions','kg_chart_topic_translations','kg_chart_topic_unlocks','kg_chart_topics','kg_chart_user_levels','kg_chart_user_prefs','kg_chart_user_ratings','kg_chart_users','kg_chart_vocabulary','kg_chart_vocabulary_translations'] LOOP
    SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid=('public.'||t)::regclass AND attnum>0 AND NOT attisdropped;
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated,service_role',t);
    EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC,anon,authenticated,service_role',cols,t);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.%I TO authenticated',t);
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      FOREACH privilege_name IN ARRAY ARRAY['TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
        IF has_table_privilege(role_name,'public.'||t,privilege_name) THEN
          RAISE EXCEPTION 'Unexpected inherited source privilege: % %.%',role_name,t,privilege_name USING ERRCODE='42501'; END IF;
      END LOOP;
      IF role_name<>'authenticated' AND (has_table_privilege(role_name,'public.'||t,'SELECT,INSERT,UPDATE,DELETE')
        OR has_any_column_privilege(role_name,'public.'||t,'SELECT,INSERT,UPDATE,REFERENCES')) THEN
        RAISE EXCEPTION 'Unexpected inherited source access: % %',role_name,t USING ERRCODE='42501'; END IF;
    END LOOP;
  END LOOP;
END $acl$;
REVOKE ALL ON SEQUENCE public.kg_chart_users_id_seq,public.kg_chart_progress_resets_id_seq FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SEQUENCE public.kg_chart_users_id_seq,public.kg_chart_progress_resets_id_seq TO authenticated;
-- Existing Catalyst limit checks and legacy pronunciation service path only.
GRANT SELECT ON public.kg_chart_settings,public.kg_chart_pronunciation_attempts TO service_role;
GRANT INSERT ON public.kg_chart_pronunciation_attempts TO service_role;

DO $helpers$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure sig,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='kg_chart_ol1b_private' AND p.proname IN (
      'can_language','can_feature','can_topic','can_topic_any','can_vocab','can_sentence',
      'private_rules_valid','can_setting','can_history','can_session_history','can_answer_history','write_authorized','learner_write_gate',
      'learner_write_guard','source_gate','source_image','publish_source') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f.sig);
    IF f.proname LIKE 'can_%' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.sig); END IF;
  END LOOP;
END $helpers$;
COMMIT;
