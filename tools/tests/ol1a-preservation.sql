-- Hash only INVENTED source rows and catalog definitions before/after installation/tests.
SELECT md5(jsonb_build_object(
 'rows',jsonb_build_array(
   (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.kg_chart_users t),
   (SELECT jsonb_agg(to_jsonb(t) ORDER BY user_id) FROM public.kg_chart_admins t),
   (SELECT jsonb_agg(to_jsonb(t) ORDER BY code) FROM public.kg_chart_languages t),
   (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.kg_chart_topics t),
   (SELECT jsonb_agg(to_jsonb(t) ORDER BY topic_id,language_code) FROM public.kg_chart_topic_translations t),
   (SELECT jsonb_agg(to_jsonb(t) ORDER BY key) FROM public.kg_chart_settings t),
   (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM auth.users t)),
 'columns',(SELECT jsonb_agg(jsonb_build_array(attrelid::regclass::text,attname,format_type(atttypid,atttypmod),attnotnull,attacl::text,pg_get_expr(d.adbin,d.adrelid)) ORDER BY attrelid,attnum)
   FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
   WHERE attrelid IN ('public.kg_chart_users'::regclass,'public.kg_chart_admins'::regclass,'public.kg_chart_languages'::regclass,'public.kg_chart_topics'::regclass,'public.kg_chart_topic_translations'::regclass,'public.kg_chart_settings'::regclass,'auth.users'::regclass) AND attnum>0 AND NOT attisdropped),
 'constraints',(SELECT jsonb_agg(jsonb_build_array(conrelid::regclass::text,conname,pg_get_constraintdef(oid)) ORDER BY conrelid,conname)
   FROM pg_constraint WHERE conrelid IN ('public.kg_chart_users'::regclass,'public.kg_chart_admins'::regclass,'public.kg_chart_languages'::regclass,'public.kg_chart_topics'::regclass,'public.kg_chart_topic_translations'::regclass,'public.kg_chart_settings'::regclass,'auth.users'::regclass)),
 'table_acl',(SELECT jsonb_agg(jsonb_build_array(relname,relacl::text,relrowsecurity,relforcerowsecurity) ORDER BY relname)
   FROM pg_class WHERE oid IN ('public.kg_chart_users'::regclass,'public.kg_chart_admins'::regclass,'public.kg_chart_languages'::regclass,'public.kg_chart_topics'::regclass,'public.kg_chart_topic_translations'::regclass,'public.kg_chart_settings'::regclass,'auth.users'::regclass)),
 'policies',(SELECT jsonb_agg(to_jsonb(p) ORDER BY tablename,policyname) FROM pg_policies p
   WHERE schemaname='public' AND tablename IN ('kg_chart_users','kg_chart_admins','kg_chart_languages','kg_chart_topics','kg_chart_topic_translations','kg_chart_settings')),
 'triggers',(SELECT jsonb_agg(pg_get_triggerdef(oid) ORDER BY tgrelid,tgname) FROM pg_trigger WHERE tgrelid IN ('public.kg_chart_users'::regclass,'public.kg_chart_admins'::regclass,'public.kg_chart_languages'::regclass,'public.kg_chart_topics'::regclass,'public.kg_chart_topic_translations'::regclass,'public.kg_chart_settings'::regclass) AND NOT tgisinternal),
 'functions',(SELECT jsonb_agg(jsonb_build_array(p.oid::regprocedure::text,pg_get_functiondef(p.oid),proacl::text) ORDER BY proname)
   FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid
   WHERE (n.nspname='public' AND proname IN ('kg_chart_is_admin','kg_chart_is_allowed','kg_chart_update_timestamp','kg_chart_my_private_lesson_visibility'))
      OR (n.nspname='auth' AND proname='uid'))
)::text);
