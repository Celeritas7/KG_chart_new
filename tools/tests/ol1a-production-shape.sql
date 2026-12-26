-- OL-1A fixture only. Production catalog metadata captured 2026-12-01 JST.
-- Only the six source relations required by this increment are represented.
-- All rows invented; auth.users is a minimal stand-in, NOT a hosted migration.
DO $$ BEGIN IF current_database()<>'kg_ol1a_fixture' THEN
  RAISE EXCEPTION 'Disposable OL-1A database required'; END IF; END $$;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
GRANT USAGE ON SCHEMA auth TO anon,authenticated,service_role;
CREATE SEQUENCE public.kg_chart_users_id_seq AS integer;
CREATE TABLE public.kg_chart_users (
  "id" integer DEFAULT nextval('kg_chart_users_id_seq'::regclass) NOT NULL,
  "email" text NOT NULL,
  "role" text DEFAULT 'operator'::text NOT NULL,
  "name" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "review_languages" text[] DEFAULT '{}'::text[] NOT NULL,
  CONSTRAINT "kg_chart_users_email_check" CHECK ((email = lower(email))),
  CONSTRAINT "kg_chart_users_email_key" UNIQUE (email),
  CONSTRAINT "kg_chart_users_pkey" PRIMARY KEY (id),
  CONSTRAINT "kg_chart_users_role_check" CHECK ((role = ANY (ARRAY['admin'::text, 'operator'::text, 'reviewer'::text])))
);
ALTER TABLE public.kg_chart_users ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.kg_chart_admins (
  "user_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "kg_chart_admins_pkey" PRIMARY KEY (user_id)
);
ALTER TABLE public.kg_chart_admins ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.kg_chart_languages (
  "code" character varying(10) NOT NULL,
  "name_english" character varying(100) NOT NULL,
  "name_native" character varying(100),
  "flag_emoji" character varying(10),
  "is_active" boolean DEFAULT true,
  "sort_order" integer DEFAULT 0,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now(),
  CONSTRAINT "kg_chart_languages_pkey" PRIMARY KEY (code)
);
ALTER TABLE public.kg_chart_languages ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.kg_chart_topics (
  "id" character varying(50) NOT NULL,
  "icon" character varying(50),
  "image_folder" character varying(100),
  "sort_order" integer DEFAULT 0,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now(),
  "is_hidden" boolean DEFAULT false NOT NULL,
  CONSTRAINT "kg_chart_topics_pkey" PRIMARY KEY (id)
);
ALTER TABLE public.kg_chart_topics ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.kg_chart_topic_translations (
  "topic_id" character varying(50) NOT NULL,
  "language_code" character varying(10) NOT NULL,
  "title_native" text NOT NULL,
  "title_devanagari" text,
  "question_english" text,
  "question_native" text,
  "question_devanagari" text,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now(),
  "pinyin" text,
  "question_pinyin" text,
  CONSTRAINT "kg_chart_topic_translations_language_code_fkey" FOREIGN KEY (language_code) REFERENCES kg_chart_languages(code) ON DELETE CASCADE,
  CONSTRAINT "kg_chart_topic_translations_pkey" PRIMARY KEY (topic_id, language_code),
  CONSTRAINT "kg_chart_topic_translations_topic_id_fkey" FOREIGN KEY (topic_id) REFERENCES kg_chart_topics(id) ON DELETE CASCADE
);
ALTER TABLE public.kg_chart_topic_translations ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.kg_chart_settings (
  "key" text NOT NULL,
  "value" jsonb NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "kg_chart_settings_pkey" PRIMARY KEY (key)
);
ALTER TABLE public.kg_chart_settings ENABLE ROW LEVEL SECURITY;
ALTER SEQUENCE public.kg_chart_users_id_seq OWNED BY public.kg_chart_users.id;
CREATE OR REPLACE FUNCTION auth.uid()
 RETURNS uuid
 LANGUAGE sql
 STABLE
AS $function$
  select 
  coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$function$;
CREATE OR REPLACE FUNCTION public.kg_chart_is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from public.kg_chart_admins a where a.user_id = auth.uid())
      or exists (
        select 1 from auth.users u
        join public.kg_chart_users k on k.email = lower(u.email)
        where u.id = auth.uid() and k.role = 'admin'
      );
$function$;
CREATE OR REPLACE FUNCTION public.kg_chart_is_allowed()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.kg_chart_is_admin() or exists (
    select 1 from auth.users u
    join public.kg_chart_users k on k.email = lower(u.email)
    where u.id = auth.uid() and u.email_confirmed_at is not null
  );
$function$;
CREATE OR REPLACE FUNCTION public.kg_chart_update_timestamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.kg_chart_my_private_lesson_visibility(p_language text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  v_email text;
  v_rules jsonb;
  v_rule jsonb;
  v_member jsonb;
  v_groups jsonb;
  v_group text;
  v_topics jsonb := '[]'::jsonb;
  v_hidden_groups jsonb := '[]'::jsonb;
  v_authorized boolean := false;
BEGIN
  IF auth.uid() IS NULL
      OR public.kg_chart_is_allowed() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Verified KG Chart account required'
      USING ERRCODE = '42501';
  END IF;
  IF p_language IS NULL OR p_language !~ '^[a-z]{2,3}$' THEN
    RAISE EXCEPTION 'Invalid language' USING ERRCODE='22023';
  END IF;
  IF public.kg_chart_is_admin() THEN
    RETURN jsonb_build_object('contract',1,'topics','[]'::jsonb,'groups','[]'::jsonb);
  END IF;
  SELECT lower(u.email) INTO v_email
    FROM auth.users AS u
    JOIN public.kg_chart_users AS k ON k.email=lower(u.email)
    WHERE u.id=auth.uid() AND u.email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'Verified KG Chart account required'
      USING ERRCODE='42501';
  END IF;

  SELECT s.value INTO v_rules FROM public.kg_chart_settings AS s
    WHERE s.key='private_lessons';
  IF v_rules IS NULL THEN
    RETURN jsonb_build_object('contract',1,'topics','[]'::jsonb,'groups','[]'::jsonb);
  END IF;
  IF jsonb_typeof(v_rules)<>'array' THEN
    RAISE EXCEPTION 'Private lessons configuration is unavailable'
      USING ERRCODE='22023';
  END IF;

  FOR v_rule IN SELECT elem.value FROM jsonb_array_elements(v_rules) AS elem(value)
  LOOP
    IF jsonb_typeof(v_rule)<>'object'
       OR (v_rule ? 'emails' AND jsonb_typeof(v_rule->'emails')<>'array')
       OR (v_rule ? 'sentence_groups' AND jsonb_typeof(v_rule->'sentence_groups')<>'array')
    THEN
      RAISE EXCEPTION 'Invalid private lesson configuration'
        USING ERRCODE='22023';
    END IF;
    IF coalesce(v_rule->>'language_code',p_language) <> p_language THEN
      CONTINUE;
    END IF;
    v_authorized := false;
    FOR v_member IN
      SELECT member.value
        FROM jsonb_array_elements(
          coalesce(v_rule->'emails','[]'::jsonb)
        ) AS member(value)
    LOOP
      IF jsonb_typeof(v_member)<>'string' THEN
        RAISE EXCEPTION 'Invalid private lesson membership'
          USING ERRCODE='22023';
      END IF;
      IF lower(v_member #>> '{}')=v_email THEN v_authorized:=true; END IF;
    END LOOP;
    IF v_authorized THEN CONTINUE; END IF;

    IF nullif(btrim(v_rule->>'topic_id'),'') IS NOT NULL
      AND NOT (v_topics @> jsonb_build_array(v_rule->>'topic_id')) THEN
      v_topics := v_topics || jsonb_build_array(v_rule->>'topic_id');
    END IF;
    v_groups:=coalesce(v_rule->'sentence_groups','[]'::jsonb);
    FOR v_group IN SELECT value FROM jsonb_array_elements_text(v_groups)
    LOOP
      IF nullif(btrim(v_group),'') IS NOT NULL
         AND NOT (v_hidden_groups @> jsonb_build_array(v_group)) THEN
        v_hidden_groups := v_hidden_groups || jsonb_build_array(v_group);
      END IF;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object(
    'contract',1,'topics',v_topics,'groups',v_hidden_groups
  );
END $function$;
GRANT ALL ON TABLE public.kg_chart_admins TO anon,authenticated,service_role;
CREATE TRIGGER kg_chart_languages_updated BEFORE UPDATE ON public.kg_chart_languages FOR EACH ROW EXECUTE FUNCTION kg_chart_update_timestamp();
GRANT ALL ON TABLE public.kg_chart_languages TO anon,authenticated,service_role;
GRANT ALL ON TABLE public.kg_chart_settings TO anon,authenticated,service_role;
CREATE TRIGGER kg_chart_topic_translations_updated BEFORE UPDATE ON public.kg_chart_topic_translations FOR EACH ROW EXECUTE FUNCTION kg_chart_update_timestamp();
GRANT ALL ON TABLE public.kg_chart_topic_translations TO anon,authenticated,service_role;
CREATE TRIGGER kg_chart_topics_updated BEFORE UPDATE ON public.kg_chart_topics FOR EACH ROW EXECUTE FUNCTION kg_chart_update_timestamp();
GRANT ALL ON TABLE public.kg_chart_topics TO anon,authenticated,service_role;
GRANT ALL ON TABLE public.kg_chart_users TO anon,authenticated,service_role;
CREATE POLICY "admins_read" ON public.kg_chart_admins AS PERMISSIVE FOR SELECT TO PUBLIC USING (kg_chart_is_admin());
CREATE POLICY "admin_delete" ON public.kg_chart_languages AS PERMISSIVE FOR DELETE TO "authenticated" USING (kg_chart_is_admin());
CREATE POLICY "admin_insert" ON public.kg_chart_languages AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (kg_chart_is_admin());
CREATE POLICY "admin_update" ON public.kg_chart_languages AS PERMISSIVE FOR UPDATE TO "authenticated" USING (kg_chart_is_admin()) WITH CHECK (kg_chart_is_admin());
CREATE POLICY "allowed_read" ON public.kg_chart_languages AS PERMISSIVE FOR SELECT TO "authenticated" USING (kg_chart_is_allowed());
CREATE POLICY "settings_admin" ON public.kg_chart_settings AS PERMISSIVE FOR ALL TO "authenticated" USING (kg_chart_is_admin()) WITH CHECK (kg_chart_is_admin());
CREATE POLICY "settings_read" ON public.kg_chart_settings AS PERMISSIVE FOR SELECT TO "authenticated" USING (kg_chart_is_allowed());
CREATE POLICY "admin_delete" ON public.kg_chart_topic_translations AS PERMISSIVE FOR DELETE TO "authenticated" USING (kg_chart_is_admin());
CREATE POLICY "admin_insert" ON public.kg_chart_topic_translations AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (kg_chart_is_admin());
CREATE POLICY "admin_update" ON public.kg_chart_topic_translations AS PERMISSIVE FOR UPDATE TO "authenticated" USING (kg_chart_is_admin()) WITH CHECK (kg_chart_is_admin());
CREATE POLICY "allowed_read" ON public.kg_chart_topic_translations AS PERMISSIVE FOR SELECT TO "authenticated" USING (kg_chart_is_allowed());
CREATE POLICY "admin_delete" ON public.kg_chart_topics AS PERMISSIVE FOR DELETE TO "authenticated" USING (kg_chart_is_admin());
CREATE POLICY "admin_insert" ON public.kg_chart_topics AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (kg_chart_is_admin());
CREATE POLICY "admin_update" ON public.kg_chart_topics AS PERMISSIVE FOR UPDATE TO "authenticated" USING (kg_chart_is_admin()) WITH CHECK (kg_chart_is_admin());
CREATE POLICY "allowed_read" ON public.kg_chart_topics AS PERMISSIVE FOR SELECT TO "authenticated" USING (kg_chart_is_allowed());
CREATE POLICY "users_admin_read" ON public.kg_chart_users AS PERMISSIVE FOR SELECT TO "authenticated" USING (kg_chart_is_admin());

REVOKE ALL ON FUNCTION public.kg_chart_is_allowed() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.kg_chart_is_allowed() TO authenticated,service_role;
REVOKE ALL ON FUNCTION public.kg_chart_my_private_lesson_visibility(text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_my_private_lesson_visibility(text) TO authenticated;
-- Exercise explicit revocation of Supabase-style broad defaults on NEW objects.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('10000000-0000-0000-0000-000000000001','admin@example.invalid',now()),
 ('10000000-0000-0000-0000-000000000002','japanese@example.invalid',now()),
 ('10000000-0000-0000-0000-000000000003','burmese@example.invalid',now()),
 ('10000000-0000-0000-0000-000000000004','reviewer@example.invalid',now()),
 ('10000000-0000-0000-0000-000000000005','unconfirmed@example.invalid',NULL),
 ('10000000-0000-0000-0000-000000000006','outsider@example.invalid',now()),
 ('10000000-0000-0000-0000-000000000007','registry@example.invalid',now()),
 ('10000000-0000-0000-0000-000000000008','unconfirmed-admin@example.invalid',NULL),
 ('10000000-0000-0000-0000-000000000009','race@example.invalid',now());
INSERT INTO public.kg_chart_users(email,role,review_languages) VALUES
 ('admin@example.invalid','admin','{}'),
 ('japanese@example.invalid','operator','{}'),
 ('burmese@example.invalid','operator','{}'),
 ('reviewer@example.invalid','reviewer','{ja}'),
 ('unconfirmed@example.invalid','operator','{}'),
 ('unconfirmed-admin@example.invalid','admin','{}'),
 ('race@example.invalid','operator','{}');
INSERT INTO public.kg_chart_admins(user_id) VALUES
 ('10000000-0000-0000-0000-000000000007');
INSERT INTO public.kg_chart_languages(code,name_english,is_active) VALUES
 ('ja','Japanese',true),('my','Burmese',true),('te','Telugu',false);
INSERT INTO public.kg_chart_topics(id,is_hidden) VALUES ('food',false),('friends',false),('hidden',true);
INSERT INTO public.kg_chart_topic_translations(topic_id,language_code,title_native) VALUES
 ('food','ja','Japanese food'),('food','my','Burmese food'),('friends','my','Burmese friends'),('hidden','ja','Hidden');
INSERT INTO public.kg_chart_settings(key,value) VALUES
 ('private_lessons','[{"language_code":"my","topic_id":"friends","emails":["burmese@example.invalid"],"sentence_groups":["friends-group"]}]');
