-- Fictional fixture ONLY. Not a migration or production configuration.
BEGIN;
DO $$ BEGIN
  IF current_database()<>'postgres' OR current_user<>'postgres'
     OR (SELECT count(*) FROM auth.users)<>9
     OR EXISTS(SELECT FROM auth.users WHERE email IS NULL OR email NOT LIKE '%@example.invalid')
     OR EXISTS(SELECT FROM kg_chart_ol1b_private.learners)
     OR NOT EXISTS(SELECT FROM pg_constraint WHERE conname='kg_ol1a_legacy_only'
         AND conrelid='public.kg_chart_access_profiles'::regclass AND convalidated)
  THEN RAISE EXCEPTION 'Fresh fictional inactive KG fixture required'; END IF;
END $$;

CREATE ROLE kg_chart_fasttrack_guest NOLOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS;
GRANT kg_chart_fasttrack_guest TO authenticator;
GRANT USAGE ON SCHEMA public TO kg_chart_fasttrack_guest;
GRANT EXECUTE ON FUNCTION public.kg_chart_is_allowed(),
  public.kg_chart_u3_my_access_snapshot(),
  public.kg_chart_ol2_my_chart_catalog(),
  public.kg_chart_ol2_my_chart_topic(bigint,text,text)
  TO kg_chart_fasttrack_guest;

CREATE SCHEMA kg_chart_fasttrack_private;
REVOKE ALL ON SCHEMA kg_chart_fasttrack_private FROM PUBLIC,anon,authenticated,service_role,kg_chart_fasttrack_guest;
CREATE TABLE kg_chart_fasttrack_private.guest_identity(
  email text PRIMARY KEY CHECK(email=lower(btrim(email))),
  uid uuid UNIQUE
);
REVOKE ALL ON kg_chart_fasttrack_private.guest_identity
  FROM PUBLIC,anon,authenticated,service_role,kg_chart_fasttrack_guest;
ALTER TABLE kg_chart_fasttrack_private.guest_identity ENABLE ROW LEVEL SECURITY;
INSERT INTO kg_chart_fasttrack_private.guest_identity(email) VALUES('outsider@example.invalid');

-- Role classification is independent of KG lesson grants and lifecycle:
-- the guest must never be upgraded to authenticated on disable/revoke.
-- Match authoritative Auth identity, not a client-editable metadata claim.
CREATE FUNCTION public.kg_chart_fasttrack_token_hook(event jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE u auth.users%ROWTYPE; g kg_chart_fasttrack_private.guest_identity%ROWTYPE;
        c jsonb:=event->'claims'; ident uuid:=(event->>'user_id')::uuid;
BEGIN
  IF ident IS NULL OR c IS NULL OR jsonb_typeof(c)<>'object'
     OR c->>'sub' IS DISTINCT FROM ident::text THEN
    RAISE EXCEPTION 'Invalid fixture token event' USING ERRCODE='42501';
  END IF;
  SELECT * INTO STRICT u FROM auth.users WHERE id=ident;
  SELECT * INTO g FROM kg_chart_fasttrack_private.guest_identity
    WHERE uid=ident OR email=lower(btrim(u.email)) FOR UPDATE;
  IF NOT FOUND THEN RETURN event; END IF;
  IF g.uid IS NOT NULL AND g.uid<>ident THEN
    RAISE EXCEPTION 'Guest identity conflict' USING ERRCODE='42501';
  END IF;
  IF u.email_confirmed_at IS NULL OR u.is_anonymous OR u.deleted_at IS NOT NULL
     OR c->>'role' IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'Guest identity not verified' USING ERRCODE='42501';
  END IF;
  IF g.uid IS NULL THEN
    UPDATE kg_chart_fasttrack_private.guest_identity SET uid=ident WHERE email=g.email AND uid IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Guest identity binding conflict' USING ERRCODE='42501'; END IF;
  END IF;
  RETURN jsonb_set(event,'{claims,role}',to_jsonb('kg_chart_fasttrack_guest'::text),false);
END $$;
REVOKE ALL ON FUNCTION public.kg_chart_fasttrack_token_hook(jsonb)
  FROM PUBLIC,anon,authenticated,service_role,kg_chart_fasttrack_guest;
GRANT USAGE ON SCHEMA public TO supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.kg_chart_fasttrack_token_hook(jsonb) TO supabase_auth_admin;

-- Synthetic examples represent access classes, not any companion database.
CREATE TABLE public.fasttrack_fixture_auth_only(id int PRIMARY KEY);
CREATE TABLE public.fasttrack_fixture_anon_read(id int PRIMARY KEY);
INSERT INTO public.fasttrack_fixture_auth_only VALUES(1);
INSERT INTO public.fasttrack_fixture_anon_read VALUES(1);
REVOKE ALL ON public.fasttrack_fixture_auth_only,public.fasttrack_fixture_anon_read
  FROM PUBLIC,anon,authenticated,service_role,kg_chart_fasttrack_guest;
GRANT SELECT ON public.fasttrack_fixture_auth_only TO authenticated;
GRANT SELECT ON public.fasttrack_fixture_anon_read TO anon;
ALTER TABLE public.fasttrack_fixture_auth_only ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fasttrack_fixture_anon_read ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_auth_read ON public.fasttrack_fixture_auth_only FOR SELECT TO authenticated USING(true);
CREATE POLICY fixture_anon_read ON public.fasttrack_fixture_anon_read FOR SELECT TO anon USING(true);
CREATE FUNCTION public.fasttrack_fixture_public_report()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT 'fictional'::text $$;
REVOKE ALL ON FUNCTION public.fasttrack_fixture_public_report() FROM anon,authenticated,service_role,kg_chart_fasttrack_guest;
GRANT EXECUTE ON FUNCTION public.fasttrack_fixture_public_report() TO PUBLIC;

-- Explicit independent PUBLIC witnesses exercise all ACL classes.
CREATE TABLE public.fasttrack_fixture_public_rows(id int PRIMARY KEY);
INSERT INTO public.fasttrack_fixture_public_rows VALUES(1);
REVOKE ALL ON public.fasttrack_fixture_public_rows FROM PUBLIC,anon,authenticated,service_role,kg_chart_fasttrack_guest;
GRANT SELECT ON public.fasttrack_fixture_public_rows TO PUBLIC;

CREATE TABLE public.fasttrack_fixture_public_columns(id int PRIMARY KEY, label text);
INSERT INTO public.fasttrack_fixture_public_columns VALUES(1,'fictional');
REVOKE ALL ON public.fasttrack_fixture_public_columns FROM PUBLIC,anon,authenticated,service_role,kg_chart_fasttrack_guest;
GRANT SELECT(id) ON public.fasttrack_fixture_public_columns TO PUBLIC;

CREATE SEQUENCE public.fasttrack_fixture_public_seq;
REVOKE ALL ON SEQUENCE public.fasttrack_fixture_public_seq FROM PUBLIC,anon,authenticated,service_role,kg_chart_fasttrack_guest;
GRANT SELECT ON SEQUENCE public.fasttrack_fixture_public_seq TO PUBLIC;

CREATE FUNCTION public.fasttrack_fixture_public_extra()
RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT 'fictional'::text $$;
REVOKE ALL ON FUNCTION public.fasttrack_fixture_public_extra() FROM anon,authenticated,service_role,kg_chart_fasttrack_guest;
GRANT EXECUTE ON FUNCTION public.fasttrack_fixture_public_extra() TO PUBLIC;

CREATE SCHEMA fasttrack_fixture_other;
GRANT USAGE ON SCHEMA fasttrack_fixture_other TO PUBLIC;
CREATE TABLE fasttrack_fixture_other.sample(id int PRIMARY KEY);
INSERT INTO fasttrack_fixture_other.sample VALUES(1);
GRANT SELECT ON fasttrack_fixture_other.sample TO PUBLIC;
COMMIT;
