-- Synthetic source-shaped auth and KG tables for the candidate predicate.
-- Run only in the disposable database, never with real Auth identities.
DO $$ BEGIN
 IF current_database()<>'kg_ol3c_trust_candidate' OR current_user<>'postgres'
 OR inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'Disposable local database required'; END IF;
END $$;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users (
 id uuid PRIMARY KEY,email varchar,email_confirmed_at timestamptz,
 is_anonymous boolean NOT NULL DEFAULT false,deleted_at timestamptz,banned_until timestamptz
);
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,not_after timestamptz);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE
 AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
 AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
CREATE SCHEMA kg_chart_ol1b_private;
CREATE TABLE kg_chart_ol1b_private.learners(uid uuid PRIMARY KEY,email text UNIQUE,state text);
CREATE TABLE public.kg_chart_access_profiles(email text PRIMARY KEY,mode text);
REVOKE ALL ON SCHEMA auth,kg_chart_ol1b_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON public.kg_chart_access_profiles FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO auth.users(id,email,email_confirmed_at)
 SELECT ('10000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,
        'fixture'||i||'@example.invalid',now()
 FROM generate_series(1,13) AS g(i);
INSERT INTO auth.sessions(id,user_id)
 SELECT ('20000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,
        ('10000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid
 FROM generate_series(1,13) AS g(i);
UPDATE auth.users SET email_confirmed_at=NULL WHERE email='fixture4@example.invalid';
UPDATE auth.users SET is_anonymous=true WHERE email='fixture5@example.invalid';
UPDATE auth.users SET deleted_at=now() WHERE email='fixture6@example.invalid';
UPDATE auth.users SET banned_until=now()+interval '1 day' WHERE email='fixture7@example.invalid';
UPDATE auth.sessions SET not_after=now()-interval '1 day' WHERE user_id='10000000-0000-0000-0000-000000000008';
UPDATE auth.users SET email='Fixture9@example.invalid' WHERE email='fixture13@example.invalid';
INSERT INTO kg_chart_ol1b_private.learners VALUES
 ('10000000-0000-0000-0000-000000000002','fixture2@example.invalid','active'),
 ('10000000-0000-0000-0000-000000000003','old-fixture3@example.invalid','revoked'),
 ('10000000-0000-0000-0000-000000000099','fixture10@example.invalid','disabled');
INSERT INTO public.kg_chart_access_profiles VALUES
 ('fixture11@example.invalid','restricted'),('fixture1@example.invalid','legacy');
