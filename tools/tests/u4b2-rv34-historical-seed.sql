-- Invented, pre-F3A legacy identities for RV3-4 only.
BEGIN;
DO $$ BEGIN
  IF current_database()<>'kg_u4b2_fixture' THEN RAISE EXCEPTION 'Disposable KG fixture required'; END IF;
END $$;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('999f3400-0000-4000-8000-000000000010','rv34-10@example.invalid',now()),
 ('999f3400-0000-4000-8000-000000000011','rv34-11@example.invalid',now()),
 ('999f3400-0000-4000-8000-000000000012','rv34-12@example.invalid',now()),
 ('999f3400-0000-4000-8000-000000000013','rv34-13@example.invalid',now());
INSERT INTO public.kg_chart_users(email,role,name) VALUES
 ('rv34-10@example.invalid','operator','Synthetic legacy 10'),
 ('rv34-11@example.invalid','operator','Synthetic legacy 11'),
 ('rv34-12@example.invalid','operator','Synthetic legacy 12'),
 ('rv34-13@example.invalid','operator','Synthetic legacy 13');
INSERT INTO public.kg_chart_access_profiles(email,mode,revision) VALUES
 ('rv34-10@example.invalid','legacy',1),('rv34-11@example.invalid','legacy',1),
 ('rv34-12@example.invalid','legacy',1);
COMMIT;
