-- OL-1B preservation fingerprint: invented rows only; no production connection.
-- Run before candidate installation, after installation, and after rollback-based tests.
-- Table ACLs and additive ol1b_ policies/triggers intentionally change and are
-- checked by the final authorization assertions, not masked as preservation.
-- Source sequence VALUES are not compared: nextval is nontransactional even
-- in rolled-back tests. Their structural definitions and ownership are compared.
-- Exact managed old-RPC definition whitelist (signatures remain compared):
-- kg_chart_my_answers, kg_chart_check_level_up, kg_chart_set_reviewer, kg_chart_accept_review, kg_chart_review_langs, kg_chart_can_review, kg_chart_admin_user_emails.
DO $$ BEGIN
  IF current_database()<>'kg_ol1a_fixture' THEN
    RAISE EXCEPTION 'OL-1A disposable fixture required';
  END IF;
END $$;
WITH source_names(schema_name,relation_name) AS (VALUES
    ('public','kg_chart_admins'),
    ('public','kg_chart_colour_phrases'),
    ('public','kg_chart_flags'),
    ('public','kg_chart_languages'),
    ('public','kg_chart_progress_resets'),
    ('public','kg_chart_pronunciation_attempts'),
    ('public','kg_chart_quiz_answers'),
    ('public','kg_chart_quiz_sessions'),
    ('public','kg_chart_reviews'),
    ('public','kg_chart_sentences'),
    ('public','kg_chart_settings'),
    ('public','kg_chart_topic_completions'),
    ('public','kg_chart_topic_translations'),
    ('public','kg_chart_topic_unlocks'),
    ('public','kg_chart_topics'),
    ('public','kg_chart_user_levels'),
    ('public','kg_chart_user_prefs'),
    ('public','kg_chart_user_ratings'),
    ('public','kg_chart_users'),
    ('public','kg_chart_vocabulary'),
    ('public','kg_chart_vocabulary_translations'),
    ('auth','users')
), source_relations AS (
  SELECT c.oid,c.relname,n.nspname,c.relrowsecurity,c.relforcerowsecurity,
         pg_get_userbyid(c.relowner) AS owner,c.relkind,c.relpersistence
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  JOIN source_names s ON (s.schema_name,s.relation_name)=(n.nspname,c.relname)
), original_policies(relation_name,policy_name) AS (VALUES
    ('kg_chart_admins','admins_read'),
    ('kg_chart_colour_phrases','colour_phrases_admin'),
    ('kg_chart_colour_phrases','colour_phrases_read'),
    ('kg_chart_flags','flags_admin_delete'),
    ('kg_chart_flags','flags_admin_update'),
    ('kg_chart_flags','flags_read'),
    ('kg_chart_flags','flags_report'),
    ('kg_chart_languages','admin_delete'),
    ('kg_chart_languages','admin_insert'),
    ('kg_chart_languages','admin_update'),
    ('kg_chart_languages','allowed_read'),
    ('kg_chart_progress_resets','resets_admin'),
    ('kg_chart_progress_resets','resets_read'),
    ('kg_chart_pronunciation_attempts','pron_admin_delete'),
    ('kg_chart_pronunciation_attempts','pron_read_own'),
    ('kg_chart_quiz_answers','answers_insert'),
    ('kg_chart_quiz_answers','answers_read'),
    ('kg_chart_quiz_sessions','sessions_insert'),
    ('kg_chart_quiz_sessions','sessions_read'),
    ('kg_chart_reviews','reviews_admin_update'),
    ('kg_chart_reviews','reviews_delete'),
    ('kg_chart_reviews','reviews_insert'),
    ('kg_chart_reviews','reviews_read'),
    ('kg_chart_reviews','reviews_update_own'),
    ('kg_chart_sentences','admin_delete'),
    ('kg_chart_sentences','admin_insert'),
    ('kg_chart_sentences','admin_update'),
    ('kg_chart_sentences','allowed_read'),
    ('kg_chart_settings','settings_admin'),
    ('kg_chart_settings','settings_read'),
    ('kg_chart_topic_completions','completions_admin_delete'),
    ('kg_chart_topic_completions','completions_insert'),
    ('kg_chart_topic_completions','completions_read'),
    ('kg_chart_topic_completions','completions_update'),
    ('kg_chart_topic_translations','admin_delete'),
    ('kg_chart_topic_translations','admin_insert'),
    ('kg_chart_topic_translations','admin_update'),
    ('kg_chart_topic_translations','allowed_read'),
    ('kg_chart_topic_unlocks','unlocks_admin'),
    ('kg_chart_topic_unlocks','unlocks_read'),
    ('kg_chart_topics','admin_delete'),
    ('kg_chart_topics','admin_insert'),
    ('kg_chart_topics','admin_update'),
    ('kg_chart_topics','allowed_read'),
    ('kg_chart_user_levels','levels_admin'),
    ('kg_chart_user_levels','levels_own_insert'),
    ('kg_chart_user_levels','levels_own_update'),
    ('kg_chart_user_levels','levels_read'),
    ('kg_chart_user_prefs','prefs_insert'),
    ('kg_chart_user_prefs','prefs_read'),
    ('kg_chart_user_prefs','prefs_update'),
    ('kg_chart_user_ratings','ratings_delete'),
    ('kg_chart_user_ratings','ratings_insert'),
    ('kg_chart_user_ratings','ratings_read'),
    ('kg_chart_user_ratings','ratings_update'),
    ('kg_chart_users','users_admin_read'),
    ('kg_chart_vocabulary','admin_delete'),
    ('kg_chart_vocabulary','admin_insert'),
    ('kg_chart_vocabulary','admin_update'),
    ('kg_chart_vocabulary','allowed_read'),
    ('kg_chart_vocabulary_translations','admin_delete'),
    ('kg_chart_vocabulary_translations','admin_insert'),
    ('kg_chart_vocabulary_translations','admin_update'),
    ('kg_chart_vocabulary_translations','allowed_read')
), original_triggers(relation_name,trigger_name) AS (VALUES
    ('kg_chart_languages','kg_chart_languages_updated'),
    ('kg_chart_reviews','kg_chart_reviews_stamp'),
    ('kg_chart_topic_translations','kg_chart_topic_translations_updated'),
    ('kg_chart_topics','kg_chart_topics_updated'),
    ('kg_chart_user_levels','kg_chart_user_levels_guard'),
    ('kg_chart_user_ratings','kg_chart_user_ratings_updated'),
    ('kg_chart_vocabulary','kg_chart_vocabulary_updated'),
    ('kg_chart_vocabulary_translations','kg_chart_vocabulary_translations_updated')
), row_data(name,rows) AS (VALUES
    ('kg_chart_admins',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_admins t)),
    ('kg_chart_colour_phrases',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_colour_phrases t)),
    ('kg_chart_flags',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_flags t)),
    ('kg_chart_languages',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_languages t)),
    ('kg_chart_progress_resets',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_progress_resets t)),
    ('kg_chart_pronunciation_attempts',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_pronunciation_attempts t)),
    ('kg_chart_quiz_answers',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_quiz_answers t)),
    ('kg_chart_quiz_sessions',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_quiz_sessions t)),
    ('kg_chart_reviews',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_reviews t)),
    ('kg_chart_sentences',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_sentences t)),
    ('kg_chart_settings',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_settings t)),
    ('kg_chart_topic_completions',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_topic_completions t)),
    ('kg_chart_topic_translations',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_topic_translations t)),
    ('kg_chart_topic_unlocks',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_topic_unlocks t)),
    ('kg_chart_topics',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_topics t)),
    ('kg_chart_user_levels',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_user_levels t)),
    ('kg_chart_user_prefs',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_user_prefs t)),
    ('kg_chart_user_ratings',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_user_ratings t)),
    ('kg_chart_users',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_users t)),
    ('kg_chart_vocabulary',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_vocabulary t)),
    ('kg_chart_vocabulary_translations',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM public.kg_chart_vocabulary_translations t)),
    ('auth.users',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM auth.users t))
)
SELECT jsonb_build_object(
 'rows',md5((SELECT jsonb_object_agg(name,rows ORDER BY name) FROM row_data)::text),
 'relations',md5((SELECT jsonb_agg(jsonb_build_array(nspname,relname,owner,relkind,relpersistence,relrowsecurity,relforcerowsecurity) ORDER BY nspname,relname) FROM source_relations)::text),
 'columns',md5((SELECT jsonb_agg(jsonb_build_array(n.nspname,n.relname,a.attname,
    format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,
    a.attacl::text,pg_get_expr(d.adbin,d.adrelid)) ORDER BY n.nspname,n.relname,a.attnum)
    FROM pg_attribute a JOIN source_relations n ON n.oid=a.attrelid
    LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    WHERE a.attnum>0 AND NOT a.attisdropped)::text),
 'constraints',md5((SELECT jsonb_agg(jsonb_build_array(n.nspname,n.relname,k.conname,
    k.contype,k.condeferrable,k.condeferred,k.convalidated,pg_get_constraintdef(k.oid))
    ORDER BY n.nspname,n.relname,k.conname)
    FROM pg_constraint k JOIN source_relations n ON n.oid=k.conrelid)::text),
 'indexes',md5((SELECT jsonb_agg(jsonb_build_array(n.nspname,n.relname,
    pg_get_indexdef(i.indexrelid),i.indisvalid,i.indisready,i.indisunique,i.indisprimary)
    ORDER BY n.nspname,n.relname,pg_get_indexdef(i.indexrelid))
    FROM pg_index i JOIN source_relations n ON n.oid=i.indrelid)::text),
 'original_policies',md5((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.tablename,p.policyname)
    FROM pg_policies p JOIN original_policies o
      ON (o.relation_name,o.policy_name)=(p.tablename,p.policyname)
    WHERE p.schemaname='public')::text),
 'original_triggers',md5((SELECT jsonb_agg(jsonb_build_array(n.nspname,n.relname,t.tgname,
    pg_get_triggerdef(t.oid),t.tgenabled) ORDER BY n.nspname,n.relname,t.tgname)
    FROM pg_trigger t JOIN source_relations n ON n.oid=t.tgrelid
    JOIN original_triggers o ON (o.relation_name,o.trigger_name)=(n.relname,t.tgname)
    WHERE NOT t.tgisinternal)::text),
 'preserved_functions',md5((SELECT jsonb_agg(jsonb_build_array(n.nspname,p.oid::regprocedure::text,
    pg_get_functiondef(p.oid),pg_get_userbyid(p.proowner)) ORDER BY n.nspname,p.proname)
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE (n.nspname='public' AND p.proname IN (
      'kg_chart_is_admin',
      'kg_chart_is_allowed',
      'kg_chart_my_private_lesson_visibility',
      'kg_chart_update_timestamp',
      'kg_chart_reviews_stamp',
      'kg_chart_user_levels_guard',
      'kg_chart_rule_int'))
      OR (n.nspname='auth' AND p.proname IN ('uid','jwt')))::text),
 'source_function_signatures',md5((SELECT jsonb_agg(jsonb_build_array(n.nspname,p.proname,
    pg_get_function_arguments(p.oid),pg_get_function_result(p.oid))
    ORDER BY n.nspname,p.proname,pg_get_function_arguments(p.oid))
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname IN (
      'kg_chart_accept_review',
      'kg_chart_admin_user_emails',
      'kg_chart_can_review',
      'kg_chart_check_level_up',
      'kg_chart_is_admin',
      'kg_chart_is_allowed',
      'kg_chart_my_answers',
      'kg_chart_my_private_lesson_visibility',
      'kg_chart_review_langs',
      'kg_chart_reviews_stamp',
      'kg_chart_rule_int',
      'kg_chart_set_reviewer',
      'kg_chart_update_timestamp',
      'kg_chart_user_levels_guard'))::text),
 'source_sequences',md5((SELECT jsonb_agg(jsonb_build_array(c.relname,s.seqtypid::regtype::text,
    s.seqstart,s.seqincrement,s.seqmax,s.seqmin,s.seqcache,s.seqcycle,
    pg_get_userbyid(c.relowner),
    (SELECT jsonb_agg(jsonb_build_array(d.refobjid::regclass::text,d.refobjsubid,d.deptype)
       ORDER BY d.refobjid::regclass::text,d.refobjsubid)
       FROM pg_depend d WHERE d.objid=c.oid AND d.classid='pg_class'::regclass
         AND d.refclassid='pg_class'::regclass AND d.deptype IN ('a','i')))
    ORDER BY c.relname)
    FROM pg_sequence s JOIN pg_class c ON c.oid=s.seqrelid
    WHERE c.oid IN ('public.kg_chart_users_id_seq'::regclass,
                    'public.kg_chart_progress_resets_id_seq'::regclass))::text)
)::text;
