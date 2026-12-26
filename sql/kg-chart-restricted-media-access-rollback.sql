-- Withdraw only the separately reviewed guest media EXECUTE addition.
-- No account, table, Storage, source, registry, hook or membership changes.
-- This is deliberately independent of media-row state and activation flags.
-- Repeating an already completed rollback is harmless.
DO $restricted_media_access_rollback$
DECLARE
 guest oid:=to_regrole('kg_chart_fasttrack_guest');
 media oid:=to_regprocedure('public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)');
 sig text; other_acl jsonb; after_acl jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('kg_chart_restricted_media_access_v1'));
 IF guest IS NULL OR media IS NULL THEN
  RAISE EXCEPTION 'Existing guest and media RPC required for rollback' USING ERRCODE='55000';
 END IF;
 FOREACH sig IN ARRAY ARRAY['public.kg_chart_is_allowed()',
   'public.kg_chart_u3_my_access_snapshot()',
   'public.kg_chart_ol2_my_chart_catalog()',
   'public.kg_chart_ol2_my_chart_topic(bigint,text,text)'] LOOP
  IF to_regprocedure(sig) IS NULL OR NOT has_function_privilege(guest,sig,'EXECUTE') THEN
   RAISE EXCEPTION 'Original text RPC boundary differs; no rollback performed' USING ERRCODE='42501';
  END IF;
 END LOOP;
 SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]')
  INTO other_acl FROM pg_proc p CROSS JOIN LATERAL
   aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  WHERE p.oid=media AND a.grantee<>guest;
 REVOKE EXECUTE ON FUNCTION public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)
  FROM kg_chart_fasttrack_guest RESTRICT;
 SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]')
  INTO after_acl FROM pg_proc p CROSS JOIN LATERAL
   aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  WHERE p.oid=media AND a.grantee<>guest;
 IF has_function_privilege(guest,media,'EXECUTE') OR after_acl IS DISTINCT FROM other_acl THEN
  RAISE EXCEPTION 'Media remains inherited or unrelated RPC access changed; rollback aborted' USING ERRCODE='42501';
 END IF;
END $restricted_media_access_rollback$;
