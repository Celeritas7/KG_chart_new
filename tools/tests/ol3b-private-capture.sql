-- OL-3B private metadata capture. SELECT only. Never publish its result.
-- The owner retains the result in the existing private recovery directory.
WITH r AS (
 SELECT c.oid,n.nspname ns,c.relname name,c.relkind kind,pg_get_userbyid(c.relowner) owner,c.relacl::text acl,c.relrowsecurity rls,c.relforcerowsecurity force_rls
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND (
 (c.relkind='r' AND c.relname IN (
 'kg_chart_admins','kg_chart_colour_phrases','kg_chart_flags','kg_chart_languages','kg_chart_progress_resets',
 'kg_chart_pronunciation_attempts','kg_chart_quiz_answers','kg_chart_quiz_sessions','kg_chart_reviews',
 'kg_chart_sentences','kg_chart_settings','kg_chart_topic_completions','kg_chart_topic_translations',
 'kg_chart_topic_unlocks','kg_chart_topics','kg_chart_user_levels','kg_chart_user_prefs','kg_chart_user_ratings',
 'kg_chart_users','kg_chart_vocabulary','kg_chart_vocabulary_translations'))
 OR (c.relkind='S' AND c.relname IN ('kg_chart_users_id_seq','kg_chart_progress_resets_id_seq')))
), f AS (
 SELECT p.oid,p.proname name,oidvectortypes(p.proargtypes) args,pg_get_userbyid(p.proowner) owner,p.proacl::text acl,
 pg_get_functiondef(p.oid) def
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.prokind='f' AND p.proname IN (
 'kg_chart_accept_review','kg_chart_admin_user_emails','kg_chart_can_review','kg_chart_check_level_up',
 'kg_chart_is_admin','kg_chart_is_allowed','kg_chart_my_answers','kg_chart_my_private_lesson_visibility',
 'kg_chart_review_langs','kg_chart_reviews_stamp','kg_chart_rule_int','kg_chart_set_reviewer',
 'kg_chart_update_timestamp','kg_chart_user_levels_guard')
), affected AS (
 SELECT * FROM f WHERE name IN ('kg_chart_my_answers','kg_chart_review_langs','kg_chart_can_review',
 'kg_chart_admin_user_emails','kg_chart_accept_review','kg_chart_set_reviewer','kg_chart_check_level_up',
 'kg_chart_my_private_lesson_visibility')
), pol AS (
 SELECT c.name,p.polname,p.polcmd,p.polpermissive,
 ARRAY(SELECT CASE WHEN x=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x)::text END FROM unnest(p.polroles) x ORDER BY 1) roles,
 pg_get_expr(p.polqual,p.polrelid,true) qual,pg_get_expr(p.polwithcheck,p.polrelid,true) check_expr
 FROM r c JOIN pg_policy p ON p.polrelid=c.oid
), trg AS (
 SELECT n.nspname ns,c.relname name,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid,true) def,
 pg_get_userbyid(p.proowner) routine_owner,encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') routine_definition_sha256
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid
 WHERE NOT t.tgisinternal AND (c.oid IN (SELECT oid FROM r) OR c.oid='auth.users'::regclass)
), ca AS (
 SELECT c.name,a.attname,a.attacl::text acl FROM r c JOIN pg_attribute a ON a.attrelid=c.oid WHERE a.attnum>0 AND a.attacl IS NOT NULL
), roles AS (
 SELECT rolname,rolinherit,rolsuper,rolbypassrls,rolcreaterole FROM pg_roles WHERE rolname IN('postgres','anon','authenticated','service_role')
), defaults AS (
 SELECT pg_get_userbyid(d.defaclrole) owner,coalesce(n.nspname,'(global)') ns,d.defaclobjtype kind,d.defaclacl::text acl
 FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace WHERE (n.nspname='public' OR d.defaclnamespace=0) AND d.defaclrole='postgres'::regrole
), dep AS (
 SELECT n.nspname ns,p.proname name,oidvectortypes(p.proargtypes) args,pg_get_userbyid(p.proowner) owner,
 p.prosecdef,p.proacl::text acl,encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') definition_sha256
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE p.prokind='f' AND n.nspname='public' AND p.proname NOT LIKE 'kg\_chart\_%' ESCAPE '\' AND p.prosrc ILIKE '%kg_chart_%'
), fk AS (
 SELECT conrelid::regclass::text source,confrelid::regclass::text target,conname,pg_get_constraintdef(oid,true) def
 FROM pg_constraint WHERE contype='f' AND (conrelid IN(SELECT oid FROM r) OR confrelid IN(SELECT oid FROM r))
), schema_dep AS (
 SELECT DISTINCT pg_describe_object(d.classid,d.objid,d.objsubid) dependent,
 pg_describe_object(d.refclassid,d.refobjid,d.refobjsubid) referenced,d.deptype::text
 FROM pg_depend d WHERE d.refclassid='pg_proc'::regclass AND d.refobjid IN(SELECT oid FROM affected)
), acl_anomaly AS (
 SELECT count(*) n FROM (
 SELECT c.relowner owner,c.relacl acl FROM pg_class c WHERE c.oid IN(SELECT oid FROM r)
 UNION ALL SELECT p.proowner,p.proacl FROM pg_proc p WHERE p.oid IN(SELECT oid FROM affected)
 ) s CROSS JOIN LATERAL aclexplode(s.acl) a
 WHERE a.grantor<>s.owner OR (a.grantee<>s.owner AND a.is_grantable)
 OR a.grantee NOT IN (0,s.owner,'anon'::regrole::oid,'authenticated'::regrole::oid,'service_role'::regrole::oid)
), data AS (
 SELECT jsonb_build_object('captured_at',statement_timestamp(),'server_version',current_setting('server_version'),
 'executor',current_user,'database',current_database(),
 'relations',(SELECT jsonb_agg(to_jsonb(r)-'oid' ORDER BY name) FROM r),
 'affected_functions',(SELECT jsonb_agg(to_jsonb(f)-'oid' ORDER BY name,args) FROM affected f),
 'original_function_hashes',(SELECT jsonb_agg(jsonb_build_object('name',name,'args',args,'owner',owner,'acl',acl,
 'definition_sha256',encode(sha256(convert_to(def,'UTF8')),'hex')) ORDER BY name,args) FROM f),
 'policies',(SELECT jsonb_agg(to_jsonb(pol) ORDER BY name,polname) FROM pol),
 'triggers',(SELECT jsonb_agg(to_jsonb(trg) ORDER BY ns,name,tgname) FROM trg),
 'column_acls',(SELECT coalesce(jsonb_agg(to_jsonb(ca) ORDER BY name,attname),'[]'::jsonb) FROM ca),
 'roles',(SELECT jsonb_agg(to_jsonb(roles) ORDER BY rolname) FROM roles),
 'role_memberships',(SELECT count(*) FROM pg_auth_members m JOIN pg_roles rr ON rr.oid=m.member WHERE rr.rolname IN ('anon','authenticated','service_role')),
 'default_acls',(SELECT coalesce(jsonb_agg(to_jsonb(defaults) ORDER BY owner,ns,kind),'[]'::jsonb) FROM defaults),
 'external_function_dependencies',(SELECT coalesce(jsonb_agg(to_jsonb(dep) ORDER BY ns,name,args),'[]'::jsonb) FROM dep),
 'foreign_keys',(SELECT coalesce(jsonb_agg(to_jsonb(fk) ORDER BY source,target,conname),'[]'::jsonb) FROM fk),
 'external_inbound_fk_count',(SELECT count(*) FROM pg_constraint WHERE contype='f' AND confrelid IN(SELECT oid FROM r) AND conrelid NOT IN(SELECT oid FROM r)),
 'routine_catalog_dependencies',(SELECT coalesce(jsonb_agg(to_jsonb(schema_dep) ORDER BY dependent,referenced,deptype),'[]'::jsonb) FROM schema_dep),
 'acl_anomalies',(SELECT n FROM acl_anomaly),
 'scope','Catalog metadata only; no application or Auth rows, secret values or Edge package fingerprints.') AS b
)
SELECT jsonb_build_object('baseline',b::text,'sha256',encode(sha256(convert_to(b::text,'UTF8')),'hex'))::text FROM data;
