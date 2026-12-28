-- Mechanisms book: stop anyone on the internet uploading, replacing or deleting files.
--
-- WHY: five storage rules let anyone (even signed out) write to the
-- mechanisms-book-diagrams and mechanisms-book-animations buckets.
-- The Mechanisms page (Commonplace/Mechanical/Brown_507_Movements) only
-- READS diagrams through public links; it never uploads.
--
-- WHAT CHANGES: removes these 5 write rules, nothing else:
--   mechanisms_book_anim_insert, mechanisms_book_anim_update, mechanisms_book_anim_delete,
--   mechanisms_book_storage_insert, mechanisms_book_storage_update
-- STILL WORKS: public picture links, the two read rules, every other bucket.
-- Uploading later: use the Supabase dashboard (Storage) or a script with the
-- service-role key; both ignore these rules.
-- Safe to run twice. Undo: mechanisms-book-storage-lockdown-rollback.sql
DO $mechanisms_lockdown$
DECLARE
 n integer; others_before text; others_after text;
 targets text[]:=ARRAY['mechanisms_book_anim_insert','mechanisms_book_anim_update','mechanisms_book_anim_delete',
                       'mechanisms_book_storage_insert','mechanisms_book_storage_update'];
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('mechanisms_book_storage_lockdown_v1'));

 -- Any of the 5 that still exist must be exactly the open shape found on 28 Dec 2026.
 SELECT count(*) INTO n FROM pg_policies
  WHERE schemaname='storage' AND tablename='objects' AND policyname=ANY(targets)
   AND NOT (permissive='PERMISSIVE' AND roles='{anon,authenticated}'
    AND coalesce(qual,with_check) IN ('(bucket_id = ''mechanisms-book-animations''::text)',
                                      '(bucket_id = ''mechanisms-book-diagrams''::text)'));
 IF n>0 THEN
  RAISE EXCEPTION 'A mechanisms storage rule differs from what was reviewed; nothing changed' USING ERRCODE='55000';
 END IF;

 SELECT coalesce(string_agg(md5(concat_ws('|',policyname,permissive,roles::text,cmd,qual,with_check)),',' ORDER BY policyname),'')
  INTO others_before FROM pg_policies
  WHERE schemaname='storage' AND tablename='objects' AND NOT policyname=ANY(targets);

 DROP POLICY IF EXISTS mechanisms_book_anim_insert ON storage.objects;
 DROP POLICY IF EXISTS mechanisms_book_anim_update ON storage.objects;
 DROP POLICY IF EXISTS mechanisms_book_anim_delete ON storage.objects;
 DROP POLICY IF EXISTS mechanisms_book_storage_insert ON storage.objects;
 DROP POLICY IF EXISTS mechanisms_book_storage_update ON storage.objects;

 -- Postflight: no write rule left on either bucket; nothing else changed.
 SELECT count(*) INTO n FROM pg_policies
  WHERE schemaname='storage' AND tablename='objects' AND cmd IN ('INSERT','UPDATE','DELETE','ALL')
   AND coalesce(qual,'')||coalesce(with_check,'') ~ 'mechanisms-book-';
 SELECT coalesce(string_agg(md5(concat_ws('|',policyname,permissive,roles::text,cmd,qual,with_check)),',' ORDER BY policyname),'')
  INTO others_after FROM pg_policies
  WHERE schemaname='storage' AND tablename='objects' AND NOT policyname=ANY(targets);
 IF n>0 OR others_after IS DISTINCT FROM others_before THEN
  RAISE EXCEPTION 'Postflight failed; everything rolled back' USING ERRCODE='55000';
 END IF;
END
$mechanisms_lockdown$;
