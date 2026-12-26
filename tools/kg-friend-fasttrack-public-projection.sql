-- Read-only projection for a fresh guest role with no role memberships.
-- This is NOT an installation or authorization to connect to Technical.
-- Run only in the separately approved targeted session. Output is metadata
-- only; keep object/ACL identities private. No application or Auth rows.
BEGIN TRANSACTION READ ONLY;
SET LOCAL search_path=pg_catalog;
WITH reachable AS (
 SELECT n.oid,n.nspname,n.nspowner,n.nspacl FROM pg_namespace n
 WHERE n.nspname NOT IN('pg_catalog','information_schema')
 AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
 AND (n.nspname='public' OR EXISTS(SELECT FROM aclexplode(n.nspacl) a WHERE a.grantee=0 AND a.privilege_type='USAGE'))
), scopes AS (
 SELECT n.nspname AS schema_name,'schema'::text AS kind,n.nspname::text AS object_name,
        a.privilege_type,pg_get_userbyid(a.grantor) AS grantor,
        pg_get_userbyid(n.nspowner) AS owner
 FROM reachable n CROSS JOIN LATERAL aclexplode(n.nspacl) a
 WHERE a.grantee=0 AND (a.privilege_type='CREATE' OR (a.privilege_type='USAGE' AND n.nspname<>'public'))
 UNION ALL
 SELECT n.nspname,CASE WHEN c.relkind='S' THEN 'sequence' ELSE 'table' END,c.relname,
        a.privilege_type,pg_get_userbyid(a.grantor),pg_get_userbyid(c.relowner)
 FROM reachable n JOIN pg_class c ON c.relnamespace=n.oid CROSS JOIN LATERAL aclexplode(c.relacl) a
 WHERE n.nspname='public' AND c.relkind IN('r','p','v','m','f','S') AND a.grantee=0
 UNION ALL
 SELECT n.nspname,'column',format('%I.%I',c.relname,t.attname),a.privilege_type,
        pg_get_userbyid(a.grantor),pg_get_userbyid(c.relowner)
 FROM reachable n JOIN pg_class c ON c.relnamespace=n.oid JOIN pg_attribute t ON t.attrelid=c.oid
 CROSS JOIN LATERAL aclexplode(t.attacl) a
 WHERE n.nspname='public' AND c.relkind IN('r','p','v','m','f') AND t.attnum>0 AND NOT t.attisdropped AND a.grantee=0
 UNION ALL
 SELECT n.nspname,'routine',format('%I(%s)',p.proname,pg_get_function_identity_arguments(p.oid)),
        a.privilege_type,pg_get_userbyid(a.grantor),pg_get_userbyid(p.proowner)
 FROM reachable n JOIN pg_proc p ON p.pronamespace=n.oid
 CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 WHERE n.nspname='public' AND a.grantee=0
 AND NOT (p.oid = ANY(ARRAY[to_regprocedure('public.kg_chart_is_allowed()'),
   to_regprocedure('public.kg_chart_u3_my_access_snapshot()'),
   to_regprocedure('public.kg_chart_ol2_my_chart_catalog()'),
   to_regprocedure('public.kg_chart_ol2_my_chart_topic(bigint,text,text)')]::oid[])
   IS TRUE)
)
SELECT jsonb_build_object(
 'status','READ_ONLY_PROJECTED_SCOPE_NOT_AUTHORIZATION',
 'read_only',current_setting('transaction_read_only')='on',
 'guest_role_exists',to_regrole('kg_chart_fasttrack_guest') IS NOT NULL,
 'allowed_rpc_presence',jsonb_build_array(
   to_regprocedure('public.kg_chart_is_allowed()') IS NOT NULL,
   to_regprocedure('public.kg_chart_u3_my_access_snapshot()') IS NOT NULL,
   to_regprocedure('public.kg_chart_ol2_my_chart_catalog()') IS NOT NULL,
   to_regprocedure('public.kg_chart_ol2_my_chart_topic(bigint,text,text)') IS NOT NULL),
 'public_acl_scope_count',(SELECT count(*) FROM scopes),
 'nonowner_grantor_count',(SELECT count(*) FROM scopes WHERE grantor<>owner),
 'scope',(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY schema_name,kind,object_name,privilege_type,grantor),'[]') FROM scopes s));
ROLLBACK;
