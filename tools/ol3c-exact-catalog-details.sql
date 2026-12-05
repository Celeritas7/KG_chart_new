-- PRIVATE DEFINITION REVIEW ONLY. Never publish output or execute captured definitions.
-- Read catalog metadata, not application rows, Auth identities, sequence state or Storage bytes.
WITH RECURSIVE rel AS (
 SELECT c.*,n.nspname AS schema FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE (n.nspname='public' AND c.relkind IN('r','p','v','m','f','S'))
    OR (n.nspname='storage' AND c.relname IN('objects','buckets') AND c.relkind IN('r','p'))
), funcs AS (
 SELECT p.*,n.nspname AS schema FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.prokind IN('f','p')
), attached AS (
 SELECT r.oid AS root,'pg_class'::regclass AS classid,r.oid AS objid FROM rel r
 UNION SELECT a.adrelid,'pg_attrdef'::regclass,a.oid FROM pg_attrdef a JOIN rel r ON r.oid=a.adrelid
 UNION SELECT p.polrelid,'pg_policy'::regclass,p.oid FROM pg_policy p JOIN rel r ON r.oid=p.polrelid
 UNION SELECT k.conrelid,'pg_constraint'::regclass,k.oid FROM pg_constraint k JOIN rel r ON r.oid=k.conrelid
 UNION SELECT t.tgrelid,'pg_trigger'::regclass,t.oid FROM pg_trigger t JOIN rel r ON r.oid=t.tgrelid
 UNION SELECT w.ev_class,'pg_rewrite'::regclass,w.oid FROM pg_rewrite w JOIN rel r ON r.oid=w.ev_class
 UNION SELECT i.indrelid,'pg_class'::regclass,i.indexrelid FROM pg_index i JOIN rel r ON r.oid=i.indrelid
), relation_edges AS (
 SELECT DISTINCT a.root,pg_describe_object(d.classid,d.objid,d.objsubid) AS source,
 d.refclassid::regclass::text AS referenced_catalog,
 x.type AS referenced_type,x.schema AS referenced_schema,x.identity AS referenced_identity,
 d.deptype::text AS dependency_type
 FROM attached a JOIN pg_depend d ON d.classid=a.classid AND d.objid=a.objid
 CROSS JOIN LATERAL pg_identify_object(d.refclassid,d.refobjid,d.refobjsubid) x
), routine_edges AS (
 SELECT DISTINCT p.oid AS root,pg_describe_object(d.classid,d.objid,d.objsubid) AS source,
 d.refclassid::regclass::text AS referenced_catalog,
 x.type AS referenced_type,x.schema AS referenced_schema,x.identity AS referenced_identity,
 d.deptype::text AS dependency_type
 FROM funcs p JOIN pg_depend d ON d.classid='pg_proc'::regclass AND d.objid=p.oid
 CROSS JOIN LATERAL pg_identify_object(d.refclassid,d.refobjid,d.refobjsubid) x
), role_roots AS (
 SELECT oid FROM pg_roles WHERE rolname IN('anon','authenticated','service_role')
 UNION SELECT relowner FROM rel
 UNION SELECT proowner FROM funcs
 UNION SELECT defaclrole FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
       WHERE d.defaclnamespace=0 OR n.nspname IN('public','storage')
), reachable_roles(oid) AS (
 SELECT oid FROM role_roots
 UNION SELECT m.roleid FROM pg_auth_members m JOIN reachable_roles r ON r.oid=m.member
), rdata AS (
 SELECT r.schema,r.relname::text AS name,r.relkind::text AS kind,pg_get_userbyid(r.relowner) AS owner,
 r.relacl::text AS acl,r.relrowsecurity AS rls,r.relforcerowsecurity AS force_rls,r.reloptions,
 CASE WHEN r.relkind IN('v','m') THEN pg_get_viewdef(r.oid,true) END AS view_definition,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
   'not_null',a.attnotnull,'acl',a.attacl::text,'identity',a.attidentity::text,'generated',a.attgenerated::text,
   'default',pg_get_expr(d.adbin,d.adrelid,false)) ORDER BY a.attnum),'[]')
  FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
  WHERE a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('name',k.conname,'definition',pg_get_constraintdef(k.oid,false),
   'validated',k.convalidated,'deferrable',k.condeferrable,'initially_deferred',k.condeferred) ORDER BY k.conname),'[]')
  FROM pg_constraint k WHERE k.conrelid=r.oid) AS constraints,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled::text,'internal',t.tgisinternal,
   'definition',pg_get_triggerdef(t.oid,false),'routine',t.tgfoid::regprocedure::text) ORDER BY t.tgname),'[]')
  FROM pg_trigger t WHERE t.tgrelid=r.oid) AS triggers,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('name',c.relname,'definition',pg_get_indexdef(i.indexrelid),
   'valid',i.indisvalid,'ready',i.indisready,'unique',i.indisunique) ORDER BY c.relname),'[]')
  FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid=r.oid) AS indexes,
 (SELECT jsonb_build_object('type',format_type(s.seqtypid,NULL),'start',s.seqstart,'increment',s.seqincrement,
   'min',s.seqmin,'max',s.seqmax,'cache',s.seqcache,'cycle',s.seqcycle)
  FROM pg_sequence s WHERE s.seqrelid=r.oid) AS sequence_parameters,
 (SELECT coalesce(jsonb_agg(to_jsonb(e)-'root' ORDER BY source,referenced_catalog,referenced_identity,dependency_type),'[]')
  FROM relation_edges e WHERE e.root=r.oid) AS dependencies
 FROM rel r
), fdata AS (
 SELECT p.schema,p.proname::text AS name,pg_get_function_identity_arguments(p.oid) AS args,p.prokind::text AS kind,
 pg_get_userbyid(p.proowner) AS owner,p.proacl::text AS acl,p.prosecdef AS definer,p.proconfig AS config,
 l.lanname AS language,pg_get_functiondef(p.oid) AS definition,
 (SELECT coalesce(jsonb_agg(to_jsonb(e)-'root' ORDER BY source,referenced_catalog,referenced_identity,dependency_type),'[]')
  FROM routine_edges e WHERE e.root=p.oid) AS dependencies
 FROM funcs p JOIN pg_language l ON l.oid=p.prolang
)
SELECT jsonb_build_object(
 'relations',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY schema,name),'[]') FROM rdata r),
 'routines',(SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY schema,name,args),'[]') FROM fdata f),
 'roles',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',r.rolname,'superuser',r.rolsuper,
    'bypass_rls',r.rolbypassrls,'inherit',r.rolinherit,'create_role',r.rolcreaterole,'create_db',r.rolcreatedb,
    'login',r.rolcanlogin,'replication',r.rolreplication) ORDER BY r.rolname),'[]')
  FROM pg_roles r JOIN reachable_roles rr ON rr.oid=r.oid),
 'memberships',(SELECT coalesce(jsonb_agg(jsonb_build_object('member',pg_get_userbyid(m.member),
    'role',pg_get_userbyid(m.roleid),'grantor',pg_get_userbyid(m.grantor),
    'admin',m.admin_option,'inherit',m.inherit_option,'set',m.set_option)
    ORDER BY pg_get_userbyid(m.member),pg_get_userbyid(m.roleid),pg_get_userbyid(m.grantor)),'[]')
  FROM pg_auth_members m JOIN reachable_roles r ON r.oid=m.member),
 'limitations','Direct catalog dependencies only; dynamic and string-bodied SQL, external execution, role configuration, gateway and actual byte delivery require separate review.'
) AS exact_details;
