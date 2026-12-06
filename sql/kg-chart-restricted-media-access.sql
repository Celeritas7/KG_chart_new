-- Prepared release step, not authorization to enable hosted media.
-- Uses the already installed OL2 media contract and the existing guest role.
-- The only lasting change is one EXECUTE grant. No account, source, registry,
-- Storage, role-membership or activation changes. Do not reinstall OL2 SQL.
-- One DO statement is atomic, including its preflight and postflight checks.
DO $restricted_media_access$
DECLARE
 guest oid:=to_regrole('kg_chart_fasttrack_guest');
 media oid:=to_regprocedure('public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)');
 registry oid:=to_regclass('kg_chart_ol1b_private.online_chart_media');
 guard oid:=to_regprocedure('kg_chart_ol1b_private.online_chart_media_guard()');
 original oid[]; expected oid[]; actual oid[]; other_acl jsonb; after_acl jsonb;
 phase integer; api_role text;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed'
 OR current_setting('server_version_num')::integer<170000 THEN
  RAISE EXCEPTION 'Restricted media access requires PostgreSQL 17+ READ COMMITTED' USING ERRCODE='55000';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('kg_chart_restricted_media_access_v1'));
 IF guest IS NULL OR media IS NULL OR registry IS NULL OR guard IS NULL THEN
  RAISE EXCEPTION 'Existing guest and installed media contract required' USING ERRCODE='55000';
 END IF;
 SELECT array_agg(p ORDER BY p) INTO original FROM unnest(ARRAY[
  to_regprocedure('public.kg_chart_is_allowed()')::oid,
  to_regprocedure('public.kg_chart_u3_my_access_snapshot()')::oid,
  to_regprocedure('public.kg_chart_ol2_my_chart_catalog()')::oid,
  to_regprocedure('public.kg_chart_ol2_my_chart_topic(bigint,text,text)')::oid
 ]) AS x(p);
 IF array_position(original,NULL) IS NOT NULL THEN
  RAISE EXCEPTION 'Original four guest RPCs required' USING ERRCODE='55000';
 END IF;
 -- Exact installed bodies: OL2 media plus the reviewed PT409 gateway mapping
 -- in kg-chart-ol3a3-z2a-gateway-conflicts.sql. Hashes detect drift; they are
 -- not a credential or a byte-verification proof. Do not replace live bodies.
 IF NOT EXISTS(SELECT FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
   WHERE p.oid=media AND p.prokind='f' AND l.lanname='plpgsql'
    AND p.prosecdef AND NOT p.proleakproof AND p.provolatile='v'
    AND p.prorettype='jsonb'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog']
    AND md5(p.prosrc)='a4c7895264d1ced9f0c52c9044af5362')
 OR NOT EXISTS(SELECT FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
   WHERE p.oid=guard AND p.prokind='f' AND l.lanname='plpgsql'
    AND p.prosecdef AND p.prorettype='trigger'::regtype
    AND p.proconfig=ARRAY['search_path=pg_catalog']
    AND md5(p.prosrc)='3a782edf03f6b054cba7505e2d3db70a')
 OR NOT EXISTS(SELECT FROM pg_class WHERE oid=registry AND relkind='r' AND relrowsecurity)
 OR NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid=registry
   AND tgname='online_chart_media_guard' AND tgfoid=guard
   AND tgtype=31 AND tgenabled='O' AND NOT tgisinternal)
 OR NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid=registry
   AND tgname='online_chart_media_gate'
   AND tgfoid=to_regprocedure('kg_chart_ol1b_private.source_gate()')
   AND tgtype=62 AND tgenabled='O' AND NOT tgisinternal)
 OR NOT EXISTS(SELECT FROM pg_index WHERE indrelid=registry
   AND indexrelid=to_regclass('kg_chart_ol1b_private.online_chart_media_one_verified')
   AND indisunique AND indisvalid AND indisready AND indnullsnotdistinct
   AND pg_get_expr(indpred,indrelid)='(state = ''verified''::text)') THEN
  RAISE EXCEPTION 'Installed media contract differs from reviewed contract' USING ERRCODE='55000';
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]')
  INTO other_acl FROM pg_proc p CROSS JOIN LATERAL
   aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  WHERE p.oid=media AND a.grantee<>guest;
 FOR phase IN 0..1 LOOP
  IF NOT EXISTS(SELECT FROM pg_roles WHERE oid=guest
    AND NOT(rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole OR rolcreatedb OR rolinherit OR rolreplication))
  OR EXISTS(SELECT FROM pg_auth_members WHERE member=guest)
  OR NOT has_schema_privilege(guest,'public','USAGE')
  OR EXISTS(SELECT FROM pg_namespace n WHERE n.nspname NOT IN('pg_catalog','information_schema')
    AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
    AND has_schema_privilege(guest,n.oid,'CREATE')) THEN
   RAISE EXCEPTION 'Existing restricted guest role boundary differs' USING ERRCODE='42501';
  END IF;
  -- Check effective rights, including PUBLIC grants. CASE prevents applying
  -- a sequence privilege function to another relation kind during planning.
  IF EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname NOT IN('pg_catalog','information_schema')
     AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
     AND has_schema_privilege(guest,n.oid,'USAGE')
     AND CASE WHEN c.relkind IN('r','p','v','m','f') THEN
       has_table_privilege(guest,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
       OR has_any_column_privilege(guest,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
      WHEN c.relkind='S' THEN has_sequence_privilege(guest,c.oid,'USAGE,SELECT,UPDATE') ELSE false END) THEN
   RAISE EXCEPTION 'Guest has direct relation, column or sequence access' USING ERRCODE='42501';
  END IF;
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role','kg_chart_fasttrack_guest'] LOOP
   IF has_table_privilege(api_role,registry,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
   OR has_any_column_privilege(api_role,registry,'SELECT,INSERT,UPDATE,REFERENCES')
   OR has_function_privilege(api_role,guard,'EXECUTE') THEN
    RAISE EXCEPTION 'Media registry API boundary differs' USING ERRCODE='42501';
   END IF;
  END LOOP;
  IF NOT has_function_privilege('authenticated',media,'EXECUTE')
  OR has_function_privilege('anon',media,'EXECUTE')
  OR has_function_privilege('service_role',media,'EXECUTE') THEN
   RAISE EXCEPTION 'Existing media RPC API boundary differs' USING ERRCODE='42501';
  END IF;
  SELECT array_agg(p.oid ORDER BY p.oid) INTO actual
   FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname NOT IN('pg_catalog','information_schema')
    AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
    AND has_schema_privilege(guest,n.oid,'USAGE')
    AND has_function_privilege(guest,p.oid,'EXECUTE');
  SELECT array_agg(p ORDER BY p) INTO expected
   FROM unnest(CASE WHEN phase=0 THEN original ELSE original||media END) AS x(p);
  IF actual IS DISTINCT FROM expected THEN
   RAISE EXCEPTION 'Guest must have exactly the original four RPCs plus only the requested media increment' USING ERRCODE='42501';
  END IF;
  IF phase=0 THEN
   GRANT EXECUTE ON FUNCTION public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)
    TO kg_chart_fasttrack_guest;
  END IF;
 END LOOP;
 SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]')
  INTO after_acl FROM pg_proc p CROSS JOIN LATERAL
   aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  WHERE p.oid=media AND a.grantee<>guest;
 IF after_acl IS DISTINCT FROM other_acl
 OR NOT EXISTS(SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
   WHERE p.oid=media AND a.grantee=guest AND a.privilege_type='EXECUTE' AND NOT a.is_grantable)
 OR has_function_privilege(guest,media,'EXECUTE WITH GRANT OPTION') THEN
  RAISE EXCEPTION 'Media grant postflight differs' USING ERRCODE='42501';
 END IF;
END $restricted_media_access$;
