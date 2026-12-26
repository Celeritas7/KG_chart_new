-- KG Chart: stricter admin check for picture/audio uploads (vocabulary-assets).
--
-- WHY
--   Uploading, replacing and deleting files in the vocabulary-assets bucket is
--   guarded only by public.kg_chart_is_admin(). That function does not check
--   that the signed-in email is confirmed, and it also accepts a row in
--   kg_chart_admins alone. Every other KG Chart admin write already uses the
--   stricter kg_chart_ol1b_private.verified_admin(): a confirmed, unique email
--   (via caller()) that is listed in kg_chart_users with role 'admin'.
--   This file makes the three storage policies use that same check.
--
-- WHAT CHANGES
--   Only the three policies vocab_assets_admin_insert / _update / _delete on
--   storage.objects. Same names, roles (authenticated), commands and bucket.
--   Only kg_chart_is_admin() becomes kg_chart_ol1b_private.verified_admin().
--
-- WHAT DOES NOT CHANGE
--   Bucket stays public (reading pictures/audio by URL works as before).
--   No other storage policy, bucket, table, function, grant or account.
--   kg_chart_is_admin() itself is untouched (table policies still use it).
--
-- WHO IS AFFECTED
--   An account that is in kg_chart_admins but NOT in kg_chart_users with role
--   'admin' would lose upload rights. The preflight refuses to run if any
--   such account exists, so today nobody loses access (checked 26 Dec 2026:
--   both admin accounts are confirmed and have role 'admin').
--
-- HOW TO RUN
--   Paste the whole file into the Supabase SQL editor and run it once.
--   It is one DO statement, so it either fully applies or changes nothing.
--   Running it again is harmless. To undo: kg-chart-storage-admin-check-rollback.sql
--   Afterwards, upload one picture from the admin page to confirm it still works.
DO $storage_admin_check$
DECLARE
 verified oid:=to_regprocedure('kg_chart_ol1b_private.verified_admin()');
 others_before text; others_after text; n integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('kg_chart_storage_admin_check_v1'));

 -- Preflight 1: the stricter check exists, is SECURITY DEFINER with a pinned
 -- search_path, and signed-in users may call it (storage policies run as them).
 IF verified IS NULL OR NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=verified
    AND p.prosecdef AND p.prorettype='boolean'::regtype
    AND 'search_path=pg_catalog'=ANY(p.proconfig))
 OR NOT has_function_privilege('authenticated',verified,'EXECUTE')
 OR NOT has_schema_privilege('authenticated','kg_chart_ol1b_private','USAGE') THEN
  RAISE EXCEPTION 'kg_chart_ol1b_private.verified_admin() missing or not callable; nothing changed'
   USING ERRCODE='55000';
 END IF;

 -- Preflight 2: the three policies exist with the expected shape: either the
 -- original kg_chart_is_admin() form or this file's form (re-run).
 SELECT count(*) INTO n FROM pg_policies
  WHERE schemaname='storage' AND tablename='objects' AND permissive='PERMISSIVE'
   AND roles='{authenticated}'
   AND ((policyname='vocab_assets_admin_insert' AND cmd='INSERT' AND qual IS NULL
         AND with_check ~ '^\(\(bucket_id = ''vocabulary-assets''::text\) AND (kg_chart_is_admin|kg_chart_ol1b_private\.verified_admin)\(\)\)$')
     OR (policyname IN ('vocab_assets_admin_update','vocab_assets_admin_delete')
         AND cmd=CASE policyname WHEN 'vocab_assets_admin_update' THEN 'UPDATE' ELSE 'DELETE' END
         AND with_check IS NULL
         AND qual ~ '^\(\(bucket_id = ''vocabulary-assets''::text\) AND (kg_chart_is_admin|kg_chart_ol1b_private\.verified_admin)\(\)\)$'));
 IF n<>3 THEN
  RAISE EXCEPTION 'vocabulary-assets admin policies differ from the reviewed shape (% of 3 match); nothing changed', n
   USING ERRCODE='55000';
 END IF;

 -- Preflight 3: nobody who can upload today would be locked out. Every
 -- kg_chart_admins account and every kg_chart_users admin must be a
 -- confirmed auth user whose email is listed in kg_chart_users as 'admin'.
 IF EXISTS(SELECT FROM public.kg_chart_admins a
    WHERE NOT EXISTS(SELECT FROM auth.users u JOIN public.kg_chart_users k ON k.email=lower(u.email)
      WHERE u.id=a.user_id AND k.role='admin' AND u.email_confirmed_at IS NOT NULL))
 OR EXISTS(SELECT FROM public.kg_chart_users k WHERE k.role='admin'
    AND NOT EXISTS(SELECT FROM auth.users u WHERE lower(u.email)=k.email AND u.email_confirmed_at IS NOT NULL)) THEN
  RAISE EXCEPTION 'An admin account is unconfirmed or missing from kg_chart_users as admin; fix it first. Nothing changed'
   USING ERRCODE='55000';
 END IF;

 -- Fingerprint of every OTHER storage.objects policy, to prove none change.
 SELECT coalesce(string_agg(md5(concat_ws('|',policyname,permissive,roles::text,cmd,qual,with_check)),',' ORDER BY policyname),'')
  INTO others_before FROM pg_policies
  WHERE schemaname='storage' AND tablename='objects' AND policyname NOT LIKE 'vocab\_assets\_admin\_%';

 -- The change: drop and recreate with the same name/role/command/bucket.
 DROP POLICY vocab_assets_admin_insert ON storage.objects;
 DROP POLICY vocab_assets_admin_update ON storage.objects;
 DROP POLICY vocab_assets_admin_delete ON storage.objects;
 CREATE POLICY vocab_assets_admin_insert ON storage.objects AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (bucket_id='vocabulary-assets' AND kg_chart_ol1b_private.verified_admin());
 CREATE POLICY vocab_assets_admin_update ON storage.objects AS PERMISSIVE FOR UPDATE TO authenticated
  USING (bucket_id='vocabulary-assets' AND kg_chart_ol1b_private.verified_admin());
 CREATE POLICY vocab_assets_admin_delete ON storage.objects AS PERMISSIVE FOR DELETE TO authenticated
  USING (bucket_id='vocabulary-assets' AND kg_chart_ol1b_private.verified_admin());

 -- Postflight: exactly the three new policies, and nothing else moved.
 SELECT count(*) INTO n FROM pg_policies
  WHERE schemaname='storage' AND tablename='objects' AND roles='{authenticated}'
   AND policyname IN ('vocab_assets_admin_insert','vocab_assets_admin_update','vocab_assets_admin_delete')
   AND coalesce(qual,with_check)='((bucket_id = ''vocabulary-assets''::text) AND kg_chart_ol1b_private.verified_admin())'
   AND (policyname='vocab_assets_admin_insert')=(qual IS NULL);
 SELECT coalesce(string_agg(md5(concat_ws('|',policyname,permissive,roles::text,cmd,qual,with_check)),',' ORDER BY policyname),'')
  INTO others_after FROM pg_policies
  WHERE schemaname='storage' AND tablename='objects' AND policyname NOT LIKE 'vocab\_assets\_admin\_%';
 IF n<>3 OR others_after IS DISTINCT FROM others_before THEN
  RAISE EXCEPTION 'Postflight failed; everything rolled back' USING ERRCODE='55000';
 END IF;
 IF EXISTS(SELECT FROM storage.buckets WHERE id='vocabulary-assets' AND public IS NOT TRUE) THEN
  RAISE EXCEPTION 'vocabulary-assets is no longer public; this file must not change that' USING ERRCODE='55000';
 END IF;
END
$storage_admin_check$;
