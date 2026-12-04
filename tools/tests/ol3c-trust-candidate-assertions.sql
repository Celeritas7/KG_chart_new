-- Assertions for the candidate with deliberately fictional identities.
INSERT INTO kg_chart_shared_trust_private.approved(uid,email,active)
 SELECT ('10000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,
        'fixture'||i||'@example.invalid',true
 FROM generate_series(1,11) AS g(i);
CREATE TABLE public.fixture_existing_private(id int PRIMARY KEY,note text);
INSERT INTO public.fixture_existing_private VALUES(1,'retained fixture');
ALTER TABLE public.fixture_existing_private ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.fixture_existing_private TO authenticated;
CREATE POLICY old_access ON public.fixture_existing_private FOR ALL TO authenticated USING(true) WITH CHECK(true);
CREATE POLICY trusted_access ON public.fixture_existing_private AS RESTRICTIVE FOR ALL TO authenticated
 USING((SELECT kg_chart_shared_trust_private.is_trusted()))
 WITH CHECK((SELECT kg_chart_shared_trust_private.is_trusted()));
BEGIN;
SET LOCAL ROLE authenticated;
DO $$ DECLARE i int; u text; s text; n int; BEGIN
 FOR i IN 1..13 LOOP
   u:='10000000-0000-0000-0000-'||lpad(i::text,12,'0');
   s:='20000000-0000-0000-0000-'||lpad(i::text,12,'0');
   PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',u,'session_id',s)::text,true);
   IF kg_chart_shared_trust_private.is_trusted() IS DISTINCT FROM (i=1)
      OR (SELECT count(*) FROM public.fixture_existing_private)<>(CASE WHEN i=1 THEN 1 ELSE 0 END)
   THEN RAISE EXCEPTION 'Unexpected trust decision: fictional case %',i; END IF;
   IF i<>1 THEN
     UPDATE public.fixture_existing_private SET note='forbidden';
     GET DIAGNOSTICS n=ROW_COUNT;
     IF n<>0 THEN RAISE EXCEPTION 'Unexpected update access'; END IF;
   END IF;
 END LOOP;
 -- No live session, another account's session, malformed ID, wrong JWT role.
 FOREACH s IN ARRAY ARRAY['','not-a-uuid','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000099'] LOOP
   PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated',
    'sub','10000000-0000-0000-0000-000000000001','session_id',s)::text,true);
   IF kg_chart_shared_trust_private.is_trusted() THEN RAISE EXCEPTION 'Session mismatch admitted'; END IF;
 END LOOP;
 PERFORM set_config('request.jwt.claims','{"role":"anon","sub":"10000000-0000-0000-0000-000000000001","session_id":"20000000-0000-0000-0000-000000000001"}',true);
 IF kg_chart_shared_trust_private.is_trusted() THEN RAISE EXCEPTION 'Wrong JWT role admitted'; END IF;
 PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"10000000-0000-0000-0000-000000000001","session_id":"20000000-0000-0000-0000-000000000001"}',true);
 IF NOT kg_chart_shared_trust_private.is_trusted() THEN RAISE EXCEPTION 'Expected trusted account'; END IF;
 INSERT INTO public.fixture_existing_private VALUES(2,'synthetic edit');
 UPDATE public.fixture_existing_private SET note='synthetic update' WHERE id=2;
 DELETE FROM public.fixture_existing_private WHERE id=2;
 IF has_table_privilege(current_user,'kg_chart_shared_trust_private.approved','SELECT,INSERT,UPDATE,DELETE')
 THEN RAISE EXCEPTION 'Registry visible or writable'; END IF;
END $$;
ROLLBACK;
SELECT 'OL3C_SOURCE_SHAPED_TRUST_PASS';
BEGIN;
SELECT set_config('request.jwt.claims','{"role":"authenticated","sub":"10000000-0000-0000-0000-000000000001","session_id":"20000000-0000-0000-0000-000000000001"}',true);
UPDATE kg_chart_shared_trust_private.approved SET active=false WHERE email='fixture1@example.invalid';
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF kg_chart_shared_trust_private.is_trusted() THEN RAISE EXCEPTION 'Disabled membership admitted'; END IF; END $$;
RESET ROLE;
UPDATE kg_chart_shared_trust_private.approved SET active=true WHERE email='fixture1@example.invalid';
UPDATE auth.users SET email='changed@example.invalid' WHERE email='fixture1@example.invalid';
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF kg_chart_shared_trust_private.is_trusted() THEN RAISE EXCEPTION 'Email change admitted'; END IF; END $$;
RESET ROLE;
UPDATE auth.users SET email='fixture1@example.invalid' WHERE email='changed@example.invalid';
DELETE FROM auth.sessions WHERE id='20000000-0000-0000-0000-000000000001';
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF kg_chart_shared_trust_private.is_trusted() THEN RAISE EXCEPTION 'Deleted session admitted'; END IF; END $$;
ROLLBACK;
DO $$ BEGIN
 IF has_schema_privilege('anon','kg_chart_shared_trust_private','USAGE')
 OR has_function_privilege('anon','kg_chart_shared_trust_private.is_trusted()','EXECUTE')
 OR has_function_privilege('service_role','kg_chart_shared_trust_private.is_trusted()','EXECUTE')
 OR has_table_privilege('service_role','kg_chart_shared_trust_private.approved','SELECT,INSERT,UPDATE,DELETE')
 OR (SELECT count(*) FROM public.fixture_existing_private)<>1
 THEN RAISE EXCEPTION 'Unexpected grant or changed retained fixture'; END IF;
END $$;
SELECT 'OL3C_TRUST_REVOCATION_AND_REGISTRY_PASS';
