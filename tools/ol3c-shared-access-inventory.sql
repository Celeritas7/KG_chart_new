-- REVIEW ONLY: capture privately. Never publish the result or use it as a live migration.
-- Metadata only. No app/user rows, secrets, object bytes, or function body text.
WITH rel AS (
 SELECT c.oid,n.nspname,c.relname,c.relkind,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity,c.reloptions
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind IN('r','p','v','m','f','S')
), rdata AS (
 SELECT r.nspname schema,r.relname name,r.relkind kind,pg_get_userbyid(r.relowner) owner,r.relacl::text acl,
 r.relrowsecurity rls,r.relforcerowsecurity force_rls,r.reloptions,
 CASE WHEN r.relkind IN('v','m') THEN encode(sha256(convert_to(pg_get_viewdef(r.oid,true),'UTF8')),'hex') END AS view_definition_sha256,
 (SELECT jsonb_agg(jsonb_build_object('role',v.role,'privileges',
 CASE WHEN r.relkind='S' THEN
 ARRAY(SELECT x FROM unnest(ARRAY['USAGE','SELECT','UPDATE']) x WHERE has_sequence_privilege(v.role,r.oid,x))
 ELSE ARRAY(SELECT x FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) x WHERE has_table_privilege(v.role,r.oid,x)) END
 ) ORDER BY v.role) FROM (VALUES('anon'),('authenticated'),('service_role')) v(role)) AS effective_access,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('column',a.attname,'acl',a.attacl::text) ORDER BY a.attnum),'[]') FROM pg_attribute a WHERE a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped AND a.attacl IS NOT NULL) AS column_acls
 FROM rel r
), policies AS (
 SELECT n.nspname schema,c.relname relation,p.polname name,p.polcmd::text command,p.polpermissive permissive,
 ARRAY(SELECT CASE WHEN x=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x)::text END FROM unnest(p.polroles) x ORDER BY 1) roles,
 pg_get_expr(p.polqual,p.polrelid,true) using_expr,pg_get_expr(p.polwithcheck,p.polrelid,true) check_expr
 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE c.oid IN(SELECT oid FROM rel) OR (n.nspname='storage' AND c.relname IN('objects','buckets'))
), funcs AS (
 SELECT n.nspname schema,p.proname name,pg_get_function_identity_arguments(p.oid) args,p.prokind kind,
 pg_get_userbyid(p.proowner) owner,p.proacl::text acl,p.prosecdef definer,p.proconfig config,
 encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') definition_sha256,
 has_function_privilege('anon',p.oid,'EXECUTE') anon_execute,
 has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated_execute,
 has_function_privilege('service_role',p.oid,'EXECUTE') service_execute
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind IN('f','p')
), deps AS (
 SELECT DISTINCT c.nspname schema,c.relname view_name,ns.nspname referenced_schema,s.relname referenced_relation
 FROM rel c
 JOIN pg_rewrite w ON w.ev_class=c.oid JOIN pg_depend d ON d.classid='pg_rewrite'::regclass AND d.objid=w.oid
 JOIN pg_class s ON d.refclassid='pg_class'::regclass AND s.oid=d.refobjid
 JOIN pg_namespace ns ON ns.oid=s.relnamespace WHERE c.relkind IN('v','m') AND s.oid<>c.oid
), sequence_deps AS (
 SELECT r.relname sequence_name,n.nspname table_schema,c.relname table_name,a.attname column_name,d.deptype::text dependency_type
 FROM rel r JOIN pg_depend d ON d.classid='pg_class'::regclass AND d.objid=r.oid AND d.refclassid='pg_class'::regclass AND d.deptype IN('a','i')
 JOIN pg_class c ON c.oid=d.refobjid JOIN pg_namespace n ON n.oid=c.relnamespace
 LEFT JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=d.refobjsubid WHERE r.relkind='S'
), defaults AS (
 SELECT pg_get_userbyid(d.defaclrole) owner,coalesce(n.nspname,'(global)') schema,d.defaclobjtype kind,d.defaclacl::text acl
 FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace WHERE n.nspname IN('public','storage') OR d.defaclnamespace=0
)
SELECT jsonb_build_object('scope','private catalog review only',
 'captured_at',statement_timestamp(),'server_version',current_setting('server_version'),
 'relations',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY schema,name),'[]') FROM rdata r),
 'policies',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY schema,relation,name),'[]') FROM policies p),
 'routines',(SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY schema,name,args),'[]') FROM funcs f),
 'view_dependencies',(SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY schema,view_name,referenced_schema,referenced_relation),'[]') FROM deps d),
 'sequence_dependencies',(SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY sequence_name,table_schema,table_name,column_name),'[]') FROM sequence_deps d),
 'default_acl',(SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY owner,schema,kind),'[]') FROM defaults d),
 'api_role_memberships',(SELECT coalesce(jsonb_agg(jsonb_build_object('member',pg_get_userbyid(member),'role',pg_get_userbyid(roleid)) ORDER BY member,roleid),'[]') FROM pg_auth_members WHERE member IN('anon'::regrole::oid,'authenticated'::regrole::oid,'service_role'::regrole::oid)),
 'api_schema_usage',(SELECT jsonb_agg(jsonb_build_object('schema',nspname,'anon_usage',has_schema_privilege('anon',oid,'USAGE'),'auth_usage',has_schema_privilege('authenticated',oid,'USAGE')) ORDER BY nspname) FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND nspname<>'information_schema'),
 'publications',(SELECT coalesce(jsonb_agg(jsonb_build_object('publication',pubname,'all_tables',puballtables) ORDER BY pubname),'[]') FROM pg_publication),
 'publication_relations',(SELECT coalesce(jsonb_agg(jsonb_build_object('publication',pubname,'schema',schemaname,'name',tablename) ORDER BY pubname,schemaname,tablename),'[]') FROM pg_publication_tables),
 'storage_buckets',(SELECT coalesce(jsonb_agg(jsonb_build_object('bucket',id,'public',public) ORDER BY id),'[]') FROM storage.buckets),
 'storage_tables',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',c.relname,'rls',c.relrowsecurity,'acl',c.relacl::text) ORDER BY c.relname),'[]') FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='storage' AND c.relname IN('objects','buckets')),
 'gateway_schema_setting',current_setting('pgrst.db_schemas',true),
 'limitations','Catalog dependencies do not resolve dynamic SQL or prove effective hosted API exposure. Public Storage byte delivery is not modeled by RLS.'
) AS private_inventory;
