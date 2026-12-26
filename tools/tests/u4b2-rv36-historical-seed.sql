-- Fictional pre-F3A legacy identities for revision-limit tests only.
BEGIN;
DO $$ BEGIN
  IF current_database()<>'kg_u4b2_fixture' THEN RAISE EXCEPTION 'Disposable KG fixture required'; END IF;
END $$;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('999f3600-0000-4000-8000-000000000010','rv36-10@example.invalid',now()),
 ('999f3600-0000-4000-8000-000000000011','rv36-11@example.invalid',now());
INSERT INTO public.kg_chart_users(email,role,name) VALUES
 ('rv36-10@example.invalid','operator','Synthetic RV3-6 legacy draft'),
 ('rv36-11@example.invalid','operator','Synthetic RV3-6 historical review');
INSERT INTO public.kg_chart_access_profiles(email,mode,revision) VALUES
 ('rv36-10@example.invalid','legacy',1),('rv36-11@example.invalid','legacy',1);
COMMIT;
