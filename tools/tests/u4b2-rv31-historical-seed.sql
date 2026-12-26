-- RV3-1: fictional pre-F3A historical ambiguous and unique operators.
-- Run after all earlier administrative tests, never against hosted data.
BEGIN;
DO $$ BEGIN
  IF current_database()<>'kg_u4b2_fixture' THEN RAISE EXCEPTION 'Disposable KG fixture required'; END IF;
END $$;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('999f3100-0000-4000-8000-000000000007','rv31-legacy@example.invalid',now()),
 ('999f3100-0000-4000-8000-000000000008','rv31-ambiguous@example.invalid',now()),
 ('999f3100-0000-4000-8000-000000000009','RV31-AMBIGUOUS@example.invalid',now()),
 ('999f3100-0000-4000-8000-000000000010','rv31-ambiguous-admin@example.invalid',now()),
 ('999f3100-0000-4000-8000-000000000011','RV31-AMBIGUOUS-ADMIN@example.invalid',NULL);
INSERT INTO public.kg_chart_users(email,role,name) VALUES
 ('rv31-legacy@example.invalid','operator','Synthetic unique legacy'),
 ('rv31-ambiguous@example.invalid','operator','Synthetic ambiguous operator'),
 ('rv31-ambiguous-admin@example.invalid','admin','Synthetic ambiguous administrator');
COMMIT;
