-- Fictional disposable database only. No application records or real identities.
DO $$ BEGIN
 IF current_database()<>'kg_ol3c_scoped_fixture' OR current_user<>'postgres'
    OR inet_server_addr() IS NOT NULL
 THEN RAISE EXCEPTION 'Disposable local fixture required'; END IF;
 IF EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
           WHERE n.nspname IN('public','storage') AND c.relkind IN('r','p','v','m','f','S'))
 THEN RAISE EXCEPTION 'Empty disposable fixture required'; END IF;
END $$;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA storage;
CREATE TABLE storage.buckets(id text PRIMARY KEY,public boolean NOT NULL);
CREATE SCHEMA kg_chart_shared_trust_private;
REVOKE ALL ON SCHEMA kg_chart_shared_trust_private FROM PUBLIC;
GRANT USAGE ON SCHEMA kg_chart_shared_trust_private TO authenticated;
-- Synthetic predicate only; the source-shaped identity predicate has separate tests.
CREATE FUNCTION kg_chart_shared_trust_private.is_trusted() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$ SELECT coalesce(current_setting('fixture.trusted',true)='yes',false) $$;
REVOKE ALL ON FUNCTION kg_chart_shared_trust_private.is_trusted() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION kg_chart_shared_trust_private.is_trusted() TO authenticated;

CREATE TABLE public.fixture_private_records(id int PRIMARY KEY,note text NOT NULL);
CREATE TABLE public.fixture_secondary_records(id int PRIMARY KEY,note text NOT NULL);
CREATE TABLE public.fixture_unclassified(id int PRIMARY KEY,note text NOT NULL CHECK(note<>''));
INSERT INTO public.fixture_private_records VALUES(1,'retained');
INSERT INTO public.fixture_secondary_records VALUES(1,'retained secondary');
INSERT INTO public.fixture_unclassified VALUES(1,'unclassified one'),(2,'unclassified two');
ALTER TABLE public.fixture_private_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fixture_secondary_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fixture_unclassified ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.fixture_private_records,public.fixture_secondary_records TO anon,authenticated;
GRANT SELECT ON public.fixture_private_records,public.fixture_secondary_records TO service_role;
GRANT SELECT ON public.fixture_unclassified TO anon;
CREATE POLICY old_access ON public.fixture_private_records FOR ALL TO anon,authenticated USING(true) WITH CHECK(true);
CREATE POLICY old_access ON public.fixture_secondary_records FOR ALL TO anon,authenticated USING(true) WITH CHECK(true);
CREATE POLICY old_access ON public.fixture_unclassified FOR SELECT TO anon USING(true);

-- This view remains outside the explicit ordinary-table proposal. Its inventory
-- dependencies must be captured, but their presence is not approval to include it.
CREATE VIEW public.fixture_unmodeled_view WITH(security_invoker=true) AS
 SELECT id,note FROM public.fixture_private_records;
GRANT SELECT ON public.fixture_unmodeled_view TO authenticated;
