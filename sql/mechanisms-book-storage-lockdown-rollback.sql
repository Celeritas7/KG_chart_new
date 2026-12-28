-- Undo mechanisms-book-storage-lockdown.sql: puts back the 5 open write rules
-- exactly as they were (anyone, even signed out, can upload/replace/delete).
-- Safe to run twice.
DO $mechanisms_lockdown_rollback$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('mechanisms_book_storage_lockdown_v1'));
 DROP POLICY IF EXISTS mechanisms_book_anim_insert ON storage.objects;
 DROP POLICY IF EXISTS mechanisms_book_anim_update ON storage.objects;
 DROP POLICY IF EXISTS mechanisms_book_anim_delete ON storage.objects;
 DROP POLICY IF EXISTS mechanisms_book_storage_insert ON storage.objects;
 DROP POLICY IF EXISTS mechanisms_book_storage_update ON storage.objects;
 CREATE POLICY mechanisms_book_anim_insert ON storage.objects FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id='mechanisms-book-animations');
 CREATE POLICY mechanisms_book_anim_update ON storage.objects FOR UPDATE TO anon, authenticated
  USING (bucket_id='mechanisms-book-animations') WITH CHECK (bucket_id='mechanisms-book-animations');
 CREATE POLICY mechanisms_book_anim_delete ON storage.objects FOR DELETE TO anon, authenticated
  USING (bucket_id='mechanisms-book-animations');
 CREATE POLICY mechanisms_book_storage_insert ON storage.objects FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id='mechanisms-book-diagrams');
 CREATE POLICY mechanisms_book_storage_update ON storage.objects FOR UPDATE TO anon, authenticated
  USING (bucket_id='mechanisms-book-diagrams') WITH CHECK (bucket_id='mechanisms-book-diagrams');
END
$mechanisms_lockdown_rollback$;
