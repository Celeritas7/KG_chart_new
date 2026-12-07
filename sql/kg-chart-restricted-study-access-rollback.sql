-- Withdraw only the three reviewed guest study-control EXECUTE additions.
-- Keep preference values, reports, versions, receipts and all prior permissions.
-- No profile, account, hook or function-body change. An already withdrawn set
-- is accepted; unrelated or inherited access aborts the whole statement.
DO $restricted_study_access_rollback$
DECLARE guest oid:=to_regrole('kg_chart_fasttrack_guest');
 original oid[]; additions oid[]; actual oid[]; other_acl jsonb; after_acl jsonb;
BEGIN
 IF current_user<>'postgres' OR guest IS NULL THEN
  RAISE EXCEPTION 'Existing guest and owner connection required for study rollback' USING ERRCODE='55000';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('kg_chart_restricted_study_access_v1'));
 SELECT array_agg(p ORDER BY p) INTO original FROM unnest(ARRAY[
  to_regprocedure('public.kg_chart_is_allowed()')::oid,
  to_regprocedure('public.kg_chart_u3_my_access_snapshot()')::oid,
  to_regprocedure('public.kg_chart_ol2_my_chart_catalog()')::oid,
  to_regprocedure('public.kg_chart_ol2_my_chart_topic(bigint,text,text)')::oid,
  to_regprocedure('public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)')::oid
 ]) AS x(p);
 SELECT array_agg(p ORDER BY p) INTO additions FROM unnest(ARRAY[
  to_regprocedure('public.kg_chart_ol1b_progress_state(bigint,text,text,uuid)')::oid,
  to_regprocedure('public.kg_chart_ol1b_save_progress(bigint,uuid,bigint,text,text,uuid,jsonb)')::oid,
  to_regprocedure('public.kg_chart_ol1b_submit_flags(bigint,uuid,jsonb)')::oid
 ]) AS x(p);
 IF array_position(original,NULL) IS NOT NULL OR array_position(additions,NULL) IS NOT NULL
 OR EXISTS(SELECT FROM unnest(original) p WHERE NOT has_function_privilege(guest,p,'EXECUTE'))
 OR EXISTS(SELECT FROM pg_auth_members WHERE member=guest)
 OR NOT EXISTS(SELECT FROM pg_roles WHERE oid=guest
   AND NOT(rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole OR rolcreatedb OR rolinherit OR rolreplication)) THEN
  RAISE EXCEPTION 'Original five-RPC guest boundary differs; no study rollback performed' USING ERRCODE='42501';
 END IF;
 SELECT jsonb_agg(jsonb_build_array(p.oid,a.grantor,a.grantee,a.privilege_type,a.is_grantable)
   ORDER BY p.oid,a.grantor,a.grantee,a.privilege_type,a.is_grantable)
  INTO other_acl FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
  WHERE p.oid=ANY(additions) AND a.grantee<>guest;
 REVOKE EXECUTE ON FUNCTION public.kg_chart_ol1b_progress_state(bigint,text,text,uuid),
  public.kg_chart_ol1b_save_progress(bigint,uuid,bigint,text,text,uuid,jsonb),
  public.kg_chart_ol1b_submit_flags(bigint,uuid,jsonb) FROM kg_chart_fasttrack_guest RESTRICT;
 SELECT jsonb_agg(jsonb_build_array(p.oid,a.grantor,a.grantee,a.privilege_type,a.is_grantable)
   ORDER BY p.oid,a.grantor,a.grantee,a.privilege_type,a.is_grantable)
  INTO after_acl FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
  WHERE p.oid=ANY(additions) AND a.grantee<>guest;
 SELECT array_agg(p.oid ORDER BY p.oid) INTO actual FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname NOT IN('pg_catalog','information_schema')
   AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
   AND has_schema_privilege(guest,n.oid,'USAGE') AND has_function_privilege(guest,p.oid,'EXECUTE');
 IF after_acl IS DISTINCT FROM other_acl OR actual IS DISTINCT FROM original
 OR EXISTS(SELECT FROM unnest(additions) p WHERE has_function_privilege(guest,p,'EXECUTE'))
 OR EXISTS(SELECT FROM pg_namespace n WHERE n.nspname NOT IN('pg_catalog','information_schema')
   AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
   AND has_schema_privilege(guest,n.oid,'CREATE'))
 OR EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname NOT IN('pg_catalog','information_schema')
    AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
    AND has_schema_privilege(guest,n.oid,'USAGE')
    AND CASE WHEN c.relkind IN('r','p','v','m','f') THEN
      has_table_privilege(guest,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      OR has_any_column_privilege(guest,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
     WHEN c.relkind='S' THEN has_sequence_privilege(guest,c.oid,'USAGE,SELECT,UPDATE') ELSE false END) THEN
  RAISE EXCEPTION 'Study rollback did not restore the exact five-RPC boundary' USING ERRCODE='42501';
 END IF;
END $restricted_study_access_rollback$;
