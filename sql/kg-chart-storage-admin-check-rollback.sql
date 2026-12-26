-- Undo kg-chart-storage-admin-check.sql: put the three vocabulary-assets
-- upload/replace/delete policies back on public.kg_chart_is_admin().
-- Only those three policies change. Running it again is harmless.
DO $storage_admin_check_rollback$
DECLARE
 n integer; others_before text; others_after text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('kg_chart_storage_admin_check_v1'));
 IF to_regprocedure('public.kg_chart_is_admin()') IS NULL THEN
  RAISE EXCEPTION 'public.kg_chart_is_admin() missing; nothing changed' USING ERRCODE='55000';
 END IF;
 SELECT count(*) INTO n FROM pg_policies
  WHERE schemaname='storage' AND tablename='objects'
   AND policyname IN ('vocab_assets_admin_insert','vocab_assets_admin_update','vocab_assets_admin_delete');
 IF n<>3 THEN
  RAISE EXCEPTION 'Expected the three vocab_assets_admin policies, found %; nothing changed', n USING ERRCODE='55000';
 END IF;
 SELECT coalesce(string_agg(md5(concat_ws('|',policyname,permissive,roles::text,cmd,qual,with_check)),',' ORDER BY policyname),'')
  INTO others_before FROM pg_policies
  WHERE schemaname='storage' AND tablename='objects' AND policyname NOT LIKE 'vocab\_assets\_admin\_%';

 DROP POLICY vocab_assets_admin_insert ON storage.objects;
 DROP POLICY vocab_assets_admin_update ON storage.objects;
 DROP POLICY vocab_assets_admin_delete ON storage.objects;
 CREATE POLICY vocab_assets_admin_insert ON storage.objects AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (bucket_id='vocabulary-assets' AND public.kg_chart_is_admin());
 CREATE POLICY vocab_assets_admin_update ON storage.objects AS PERMISSIVE FOR UPDATE TO authenticated
  USING (bucket_id='vocabulary-assets' AND public.kg_chart_is_admin());
 CREATE POLICY vocab_assets_admin_delete ON storage.objects AS PERMISSIVE FOR DELETE TO authenticated
  USING (bucket_id='vocabulary-assets' AND public.kg_chart_is_admin());

 SELECT coalesce(string_agg(md5(concat_ws('|',policyname,permissive,roles::text,cmd,qual,with_check)),',' ORDER BY policyname),'')
  INTO others_after FROM pg_policies
  WHERE schemaname='storage' AND tablename='objects' AND policyname NOT LIKE 'vocab\_assets\_admin\_%';
 IF others_after IS DISTINCT FROM others_before THEN
  RAISE EXCEPTION 'Another storage policy changed; everything rolled back' USING ERRCODE='55000';
 END IF;
END
$storage_admin_check_rollback$;
