-- OL-3C shared boundary demonstration ONLY. Entirely fictional isolated PostgreSQL.
-- Never run against a hosted database. No production names, identities or data.
DO $$ BEGIN
 IF current_database()<>'kg_ol3c_shared_fixture' OR current_user<>'postgres'
 OR inet_server_addr() IS NOT NULL OR to_regclass('public.fixture_private_records') IS NOT NULL
 THEN RAISE EXCEPTION 'Disposable local fixture required'; END IF;
END $$;
BEGIN;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text NOT NULL UNIQUE,confirmed boolean NOT NULL,is_anonymous boolean NOT NULL DEFAULT false);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
 AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
GRANT USAGE ON SCHEMA auth TO anon,authenticated;
CREATE SCHEMA fixture_trust_private;
REVOKE ALL ON SCHEMA fixture_trust_private FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA fixture_trust_private TO authenticated;
CREATE TABLE fixture_trust_private.approved(uid uuid PRIMARY KEY,email text NOT NULL,active boolean NOT NULL);
CREATE TABLE fixture_trust_private.managed(uid uuid PRIMARY KEY,state text NOT NULL);
ALTER TABLE fixture_trust_private.approved ENABLE ROW LEVEL SECURITY;
ALTER TABLE fixture_trust_private.managed ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA fixture_trust_private FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO auth.users VALUES
 ('10000000-0000-0000-0000-000000000001','owner@example.invalid',true,false),
 ('10000000-0000-0000-0000-000000000002','learner@example.invalid',true,false),
 ('10000000-0000-0000-0000-000000000003','outsider@example.invalid',true,false),
 ('10000000-0000-0000-0000-000000000004','held@example.invalid',false,false),
 ('10000000-0000-0000-0000-000000000005','anonymous@example.invalid',true,true),
 ('10000000-0000-0000-0000-000000000006','revoked@example.invalid',true,false),
 ('10000000-0000-0000-0000-000000000007','disabled@example.invalid',true,false),
 ('10000000-0000-0000-0000-000000000008','trusted@example.invalid',true,false);
INSERT INTO fixture_trust_private.approved VALUES
 ('10000000-0000-0000-0000-000000000001','owner@example.invalid',true),
 ('10000000-0000-0000-0000-000000000002','learner@example.invalid',true),
 ('10000000-0000-0000-0000-000000000004','held@example.invalid',true),
 ('10000000-0000-0000-0000-000000000005','anonymous@example.invalid',true),
 ('10000000-0000-0000-0000-000000000006','revoked@example.invalid',true),
 ('10000000-0000-0000-0000-000000000007','disabled@example.invalid',false),
 ('10000000-0000-0000-0000-000000000008','trusted@example.invalid',true);
INSERT INTO fixture_trust_private.managed VALUES
 ('10000000-0000-0000-0000-000000000002','active'),
 ('10000000-0000-0000-0000-000000000006','revoked');
CREATE FUNCTION fixture_trust_private.is_trusted() RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(
  SELECT FROM auth.users u JOIN fixture_trust_private.approved a ON a.uid=u.id
  WHERE u.id=auth.uid() AND a.active AND u.confirmed AND NOT u.is_anonymous
   AND lower(btrim(u.email))=a.email AND u.email=lower(btrim(u.email))
   AND NOT EXISTS(SELECT FROM fixture_trust_private.managed m WHERE m.uid=u.id)
 )
 $$;
REVOKE ALL ON FUNCTION fixture_trust_private.is_trusted() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION fixture_trust_private.is_trusted() TO authenticated;

-- Fictional old anonymous clients, intentionally overbroad grants and RLS.
CREATE TABLE public.fixture_private_records(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,note text NOT NULL);
CREATE TABLE public.fixture_public_reference(id integer PRIMARY KEY,label text NOT NULL);
CREATE TABLE public.fixture_storage_metadata(id integer PRIMARY KEY,bucket text NOT NULL,label text NOT NULL);
CREATE TABLE public.fixture_kg_chart_only(id integer PRIMARY KEY,learner_id uuid,word text NOT NULL);
INSERT INTO public.fixture_private_records(note) VALUES('fictional retained history');
INSERT INTO public.fixture_public_reference VALUES(1,'fictional public reference');
INSERT INTO public.fixture_storage_metadata VALUES(1,'private','fictional private metadata'),(2,'public_reference','fictional public metadata');
INSERT INTO public.fixture_kg_chart_only VALUES(1,'10000000-0000-0000-0000-000000000002','fictional assigned word');
ALTER TABLE public.fixture_private_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fixture_public_reference ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fixture_storage_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fixture_kg_chart_only ENABLE ROW LEVEL SECURITY;
CREATE POLICY old_private ON public.fixture_private_records FOR ALL TO anon,authenticated USING(true) WITH CHECK(true);
CREATE POLICY old_reference ON public.fixture_public_reference FOR ALL TO anon,authenticated USING(true) WITH CHECK(true);
CREATE POLICY old_storage ON public.fixture_storage_metadata FOR ALL TO anon,authenticated USING(true) WITH CHECK(true);
CREATE POLICY chart_scope ON public.fixture_kg_chart_only FOR SELECT TO authenticated USING(learner_id=auth.uid());
GRANT ALL ON public.fixture_private_records,public.fixture_public_reference,public.fixture_storage_metadata TO anon,authenticated;
GRANT ALL ON SEQUENCE public.fixture_private_records_id_seq TO anon,authenticated;
GRANT SELECT ON public.fixture_kg_chart_only TO authenticated;
-- Exactly one reviewed internal service dependency.
GRANT SELECT ON public.fixture_private_records TO service_role;
CREATE VIEW public.fixture_private_view AS SELECT id,note FROM public.fixture_private_records;
GRANT SELECT ON public.fixture_private_view TO anon,authenticated;
CREATE MATERIALIZED VIEW public.fixture_private_summary AS SELECT count(*) AS total FROM public.fixture_private_records;
GRANT SELECT ON public.fixture_private_summary TO anon,authenticated;
CREATE FUNCTION public.fixture_private_report() RETURNS bigint
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT count(*) FROM public.fixture_private_records
 $$;
GRANT EXECUTE ON FUNCTION public.fixture_private_report() TO anon,authenticated;
SET LOCAL ROLE anon;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.fixture_private_records)<>1
 OR public.fixture_private_report()<>1 THEN RAISE EXCEPTION 'Fictional old baseline differs'; END IF;
END $$;
RESET ROLE;

-- Candidate pattern: preserve old policy predicates but AND the trusted boundary.
-- No new privilege for public or service roles.
REVOKE ALL ON public.fixture_private_records FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.fixture_private_records TO authenticated;
CREATE POLICY trusted_private ON public.fixture_private_records AS RESTRICTIVE
 FOR ALL TO authenticated USING((SELECT fixture_trust_private.is_trusted()))
 WITH CHECK((SELECT fixture_trust_private.is_trusted()));
CREATE POLICY denied_anon_private ON public.fixture_private_records AS RESTRICTIVE
 FOR ALL TO anon USING(false) WITH CHECK(false);
-- The fixture uses identity, not a legacy serial sequence. Review actual serial needs separately.
REVOKE ALL ON SEQUENCE public.fixture_private_records_id_seq FROM PUBLIC,anon,authenticated;
ALTER VIEW public.fixture_private_view SET (security_invoker=true,security_barrier=true);
REVOKE ALL ON public.fixture_private_view,public.fixture_private_summary FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.fixture_private_view TO authenticated;
-- Materialized views have no RLS; do not leave the original direct client grant.
-- This fictional replacement preserves a reviewed RPC contract with an explicit guard.
CREATE OR REPLACE FUNCTION public.fixture_private_report() RETURNS bigint
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 BEGIN
 IF NOT fixture_trust_private.is_trusted() THEN RAISE EXCEPTION 'Trusted access required' USING ERRCODE='42501'; END IF;
 RETURN (SELECT count(*) FROM public.fixture_private_records);
 END $$;
REVOKE ALL ON FUNCTION public.fixture_private_report() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fixture_private_report() TO authenticated;

-- Only the explicitly designated fictional reference is public read-only.
REVOKE ALL ON public.fixture_public_reference FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.fixture_public_reference TO anon,authenticated;
GRANT INSERT,UPDATE,DELETE ON public.fixture_public_reference TO authenticated;
CREATE POLICY trusted_reference_insert ON public.fixture_public_reference AS RESTRICTIVE
 FOR INSERT TO authenticated WITH CHECK((SELECT fixture_trust_private.is_trusted()));
CREATE POLICY trusted_reference_update ON public.fixture_public_reference AS RESTRICTIVE
 FOR UPDATE TO authenticated USING((SELECT fixture_trust_private.is_trusted())) WITH CHECK((SELECT fixture_trust_private.is_trusted()));
CREATE POLICY trusted_reference_delete ON public.fixture_public_reference AS RESTRICTIVE
 FOR DELETE TO authenticated USING((SELECT fixture_trust_private.is_trusted()));

-- Fictional Storage metadata policy example. This does NOT model public URL delivery.
REVOKE ALL ON public.fixture_storage_metadata FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.fixture_storage_metadata TO anon,authenticated;
GRANT INSERT,UPDATE,DELETE ON public.fixture_storage_metadata TO authenticated;
CREATE POLICY anon_public_metadata ON public.fixture_storage_metadata AS RESTRICTIVE
 FOR SELECT TO anon USING(bucket='public_reference');
CREATE POLICY trusted_metadata_read ON public.fixture_storage_metadata AS RESTRICTIVE
 FOR SELECT TO authenticated USING(bucket='public_reference' OR (SELECT fixture_trust_private.is_trusted()));
CREATE POLICY trusted_metadata_insert ON public.fixture_storage_metadata AS RESTRICTIVE
 FOR INSERT TO authenticated WITH CHECK((SELECT fixture_trust_private.is_trusted()));
CREATE POLICY trusted_metadata_update ON public.fixture_storage_metadata AS RESTRICTIVE
 FOR UPDATE TO authenticated USING((SELECT fixture_trust_private.is_trusted())) WITH CHECK((SELECT fixture_trust_private.is_trusted()));
CREATE POLICY trusted_metadata_delete ON public.fixture_storage_metadata AS RESTRICTIVE
 FOR DELETE TO authenticated USING((SELECT fixture_trust_private.is_trusted()));
COMMIT;

-- Trusted legacy account keeps functional reads, edits, identity inserts and RPC.
BEGIN;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE n bigint; i bigint; BEGIN
 IF NOT fixture_trust_private.is_trusted() OR public.fixture_private_report()<>1
 OR (SELECT count(*) FROM public.fixture_private_view)<>1
 OR (SELECT count(*) FROM public.fixture_storage_metadata)<>2 THEN RAISE EXCEPTION 'Trusted reads failed'; END IF;
 INSERT INTO public.fixture_private_records(note) VALUES('fictional new row') RETURNING id INTO i;
 UPDATE public.fixture_private_records SET note='fictional edit' WHERE id=i;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'Trusted update failed'; END IF;
 DELETE FROM public.fixture_private_records WHERE id=i;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'Trusted delete failed'; END IF;
 UPDATE public.fixture_public_reference SET label='fictional edited reference' WHERE id=1;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'Trusted reference update failed'; END IF;
 UPDATE public.fixture_storage_metadata SET label='fictional edited metadata' WHERE id=1;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'Trusted metadata update failed'; END IF;
END $$;
ROLLBACK;
SELECT 'OL3C_TRUSTED_COMPATIBILITY_PASS';

-- Signed-in nonmembers, wrong identity, managed (even if mistakenly trusted),
-- revoked, unconfirmed, anonymous-authenticated and suspended identities.
BEGIN;
SET LOCAL ROLE authenticated;
DO $$ DECLARE ident text; n bigint; BEGIN
 FOREACH ident IN ARRAY ARRAY[
  '10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003',
  '10000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000005',
  '10000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000007',''] LOOP
  PERFORM set_config('request.jwt.claim.sub',ident,true);
  IF fixture_trust_private.is_trusted() OR EXISTS(SELECT FROM public.fixture_private_records)
    OR EXISTS(SELECT FROM public.fixture_private_view)
    OR EXISTS(SELECT FROM public.fixture_storage_metadata WHERE bucket='private')
    OR (SELECT count(*) FROM public.fixture_public_reference)<>1
    OR has_table_privilege(current_user,'public.fixture_private_summary','SELECT')
    OR has_table_privilege(current_user,'public.fixture_private_records','TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_sequence_privilege(current_user,'public.fixture_private_records_id_seq','USAGE,SELECT,UPDATE')
    OR has_table_privilege(current_user,'fixture_trust_private.approved','SELECT,INSERT,UPDATE,DELETE')
  THEN RAISE EXCEPTION 'Nonmember boundary failed'; END IF;
  BEGIN PERFORM public.fixture_private_report(); RAISE EXCEPTION 'Definer bypass';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.fixture_private_records(note) VALUES('forbidden'); RAISE EXCEPTION 'Private INSERT bypass';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public.fixture_private_records SET note='forbidden';
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'Private UPDATE bypass'; END IF;
  DELETE FROM public.fixture_private_records;
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'Private DELETE bypass'; END IF;
  BEGIN INSERT INTO public.fixture_public_reference VALUES(99,'forbidden'); RAISE EXCEPTION 'Public-reference INSERT bypass';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public.fixture_public_reference SET label='forbidden';
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'Reference UPDATE bypass'; END IF;
  DELETE FROM public.fixture_public_reference;
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'Reference DELETE bypass'; END IF;
  BEGIN INSERT INTO public.fixture_storage_metadata VALUES(99,'private','forbidden'); RAISE EXCEPTION 'Storage INSERT bypass';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public.fixture_storage_metadata SET label='forbidden';
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'Storage UPDATE bypass'; END IF;
  DELETE FROM public.fixture_storage_metadata;
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'Storage DELETE bypass'; END IF;
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
 IF (SELECT count(*) FROM public.fixture_kg_chart_only)<>1 THEN RAISE EXCEPTION 'Separate Chart permission lost'; END IF;
END $$;
ROLLBACK;
SELECT 'OL3C_NONMEMBER_BOUNDARY_PASS';

BEGIN;
SELECT set_config('request.jwt.claim.sub','',true);
SET LOCAL ROLE anon;
DO $$ BEGIN
 IF has_table_privilege(current_user,'public.fixture_private_records','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
 OR has_table_privilege(current_user,'public.fixture_private_view','SELECT')
 OR has_table_privilege(current_user,'public.fixture_private_summary','SELECT')
 OR has_function_privilege(current_user,'public.fixture_private_report()','EXECUTE')
 OR has_sequence_privilege(current_user,'public.fixture_private_records_id_seq','USAGE,SELECT,UPDATE')
 OR has_table_privilege(current_user,'public.fixture_public_reference','INSERT,UPDATE,DELETE')
 OR has_table_privilege(current_user,'public.fixture_storage_metadata','INSERT,UPDATE,DELETE')
 OR (SELECT count(*) FROM public.fixture_public_reference)<>1
 OR (SELECT count(*) FROM public.fixture_storage_metadata)<>1
 THEN RAISE EXCEPTION 'Anonymous boundary failed'; END IF;
END $$;
ROLLBACK;
SELECT 'OL3C_ANONYMOUS_BOUNDARY_PASS';

-- Fresh checks deny even an old session after registry disable or email drift.
BEGIN;
UPDATE fixture_trust_private.approved SET active=false WHERE uid='10000000-0000-0000-0000-000000000008';
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000008',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF fixture_trust_private.is_trusted() OR EXISTS(SELECT FROM public.fixture_private_records)
 THEN RAISE EXCEPTION 'Disabled trusted identity still admitted'; END IF; END $$;
RESET ROLE;
UPDATE auth.users SET email='changed@example.invalid' WHERE id='10000000-0000-0000-0000-000000000001';
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF fixture_trust_private.is_trusted() THEN RAISE EXCEPTION 'Email binding drift admitted'; END IF; END $$;
ROLLBACK;
BEGIN;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.fixture_private_records)<>1
 OR has_table_privilege(current_user,'public.fixture_private_records','INSERT,UPDATE,DELETE')
 OR has_function_privilege(current_user,'public.fixture_private_report()','EXECUTE')
 THEN RAISE EXCEPTION 'Service compatibility scope changed'; END IF;
END $$;
ROLLBACK;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.fixture_private_records)<>1
 OR (SELECT note FROM public.fixture_private_records WHERE id=1)<>'fictional retained history'
 OR (SELECT count(*) FROM public.fixture_storage_metadata)<>2
 OR (SELECT label FROM public.fixture_public_reference WHERE id=1)<>'fictional public reference'
 THEN RAISE EXCEPTION 'Retained fixture data mismatch'; END IF;
END $$;
SELECT 'OL3C_SHARED_BOUNDARY_FIXTURE_PASS';
