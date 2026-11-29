-- Fictional pre-F3A historical accounts for F3C only. No bypassed triggers.
-- Run after the completed F2E2g tests and before F3A installs its admission guard.
BEGIN;
DO $$ BEGIN
  IF current_database()<>'kg_u4b2_fixture' THEN RAISE EXCEPTION 'Disposable KG fixture required'; END IF;
END $$;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('999f3c00-0000-4000-8000-000000000001','f3c-legacy@example.invalid',now()),
 ('999f3c00-0000-4000-8000-000000000002','f3c-no-profile@example.invalid',now()),
 ('999f3c00-0000-4000-8000-000000000003','f3c-orphan@example.invalid',now()),
 ('999f3c00-0000-4000-8000-000000000004','f3c-conflict@example.invalid',now()),
 ('999f3c00-0000-4000-8000-000000000005','f3c-race@example.invalid',now());
INSERT INTO public.kg_chart_users(email,role,name) VALUES
 ('f3c-legacy@example.invalid','operator','Historical legacy fixture'),
 ('f3c-no-profile@example.invalid','operator','Historical missing profile fixture'),
 ('f3c-conflict@example.invalid','operator','Historical conflicted fixture'),
 ('f3c-race@example.invalid','operator','Historical race fixture');
INSERT INTO public.kg_chart_access_profiles(email,mode,revision)
 VALUES('f3c-legacy@example.invalid','legacy',7);
-- A surviving audit can be newer than the historical profile. Do not
-- pretend that the absent revisions were delivered or manufacture receipts.
INSERT INTO public.kg_chart_access_draft_audit(email,revision,changed_by,snapshot)
 VALUES('f3c-legacy@example.invalid',9,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','{"mode":"legacy","publication":"synthetic_prior_history"}');
-- A retained admin event, without any profile/allowlist, must prevent
-- first-time enrollment even when other historical tables are empty.
INSERT INTO kg_u4b2b_test_private.f2d3e2_admin_events(event_id,actor_id,operation,request_hash,results)
 VALUES('999f3c00-0000-4000-9000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
 'path_reset',sha256(convert_to('fictional orphan event','UTF8')),
 '[{"owner_id":"999f3c00-0000-4000-8000-000000000003","previous_revision":21,"permission_revision":22}]');
-- Conflicting UID/email evidence is not resolved just by current email.
INSERT INTO kg_u4b2b_test_private.f2d3d2_pronunciation_tickets
 (request_id,owner_id,owner_email,revision,language_code,reference_text,vocabulary_id,sentence_id,source,audio_sha256,state,started_at,expires_at)
 VALUES('999f3c00-0000-4000-9000-000000000004','999f3c00-0000-4000-8000-000000000003',
 'f3c-conflict@example.invalid',4,'my','synthetic historical reference',
 '10000000-0000-4000-8000-000000000001',NULL,'word',repeat('0',64),'failed',
 '2026-01-01T00:00:00Z','2026-01-01T00:03:00Z');
COMMIT;
