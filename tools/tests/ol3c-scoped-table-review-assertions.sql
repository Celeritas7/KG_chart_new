-- Fictional fixture only; inserted before the generated transaction's rollback.
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.trusted','no',true);
DO $$ BEGIN
 IF EXISTS(SELECT FROM public.fixture_private_records)
 THEN RAISE EXCEPTION 'Nontrusted authenticated read allowed'; END IF;
 UPDATE public.fixture_private_records SET note='denied' WHERE id=1;
 IF FOUND THEN RAISE EXCEPTION 'Nontrusted authenticated update allowed'; END IF;
 DELETE FROM public.fixture_private_records WHERE id=1;
 IF FOUND THEN RAISE EXCEPTION 'Nontrusted authenticated delete allowed'; END IF;
 BEGIN
   INSERT INTO public.fixture_private_records VALUES(2,'denied');
   RAISE EXCEPTION 'Nontrusted authenticated insert allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF has_table_privilege(current_user,'public.fixture_private_records','TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
 THEN RAISE EXCEPTION 'Nontrusted bypass grant'; END IF;
END $$;
SELECT set_config('fixture.trusted','yes',true);
DO $$ BEGIN
 IF (SELECT note FROM public.fixture_private_records WHERE id=1) IS DISTINCT FROM 'retained'
 THEN RAISE EXCEPTION 'Trusted read missing'; END IF;
 INSERT INTO public.fixture_private_records VALUES(2,'allowed');
 UPDATE public.fixture_private_records SET note='updated' WHERE id=2;
 IF NOT FOUND THEN RAISE EXCEPTION 'Trusted update missing'; END IF;
 DELETE FROM public.fixture_private_records WHERE id=2;
 IF NOT FOUND THEN RAISE EXCEPTION 'Trusted delete missing'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$ BEGIN
 BEGIN
   PERFORM * FROM public.fixture_private_records;
   RAISE EXCEPTION 'Anonymous read allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF NOT has_table_privilege(current_user,'public.fixture_unclassified','SELECT')
 THEN RAISE EXCEPTION 'Unclassified object changed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.fixture_private_records)<>1
 OR has_table_privilege(current_user,'public.fixture_private_records','INSERT')
 THEN RAISE EXCEPTION 'Service grants not preserved'; END IF;
END $$;
RESET ROLE;
SELECT 'OL3C_SCOPED_TABLE_ACCESS_PASS';
