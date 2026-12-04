-- Synthetic fixture only. Run in the network-disabled CI container, not Technical.
SET search_path = public, pg_catalog;
DO $$ BEGIN
 IF current_database() <> 'kg_ol1a_fixture' OR current_user <> 'postgres'
 OR inet_server_addr() IS NOT NULL
 OR (SELECT count(*) FROM auth.users) <> 9
 OR EXISTS(SELECT FROM auth.users WHERE email NOT LIKE '%@example.invalid')
 OR EXISTS(SELECT FROM pg_namespace WHERE nspname IN ('kg_chart_ol1a_private','kg_chart_ol1b_private'))
 THEN RAISE EXCEPTION 'Exact disposable fictional baseline required'; END IF;
END $$;

-- The minimal Auth fixture does not model the production signup trigger.
-- Add an unrelated fictional trigger to prove preservation, not production equivalence.
CREATE TABLE auth.fixture_signup_log(uid uuid PRIMARY KEY);
CREATE FUNCTION auth.fixture_signup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN INSERT INTO auth.fixture_signup_log VALUES(NEW.id); RETURN NEW; END $$;
CREATE TRIGGER fixture_signup AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION auth.fixture_signup();

CREATE TEMP VIEW rb_rel AS
 SELECT c.oid,n.nspname AS ns,c.relname AS name,c.relkind AS kind,c.relowner AS owner,
 c.relrowsecurity AS rls,c.relforcerowsecurity AS force_rls,
 c.relacl AS raw_acl, array(SELECT a::text FROM unnest(c.relacl) a ORDER BY a::text) AS acl,
 c.relacl IS NULL AS acl_null,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
 'notnull',a.attnotnull,'identity',a.attidentity,'generated',a.attgenerated,
 'default',pg_get_expr(d.adbin,d.adrelid),'acl',a.attacl) ORDER BY a.attnum),'[]'::jsonb)
 FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
 WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns,
 (SELECT coalesce(jsonb_agg(pg_get_constraintdef(k.oid,true) ORDER BY k.conname),'[]'::jsonb)
 FROM pg_constraint k WHERE k.conrelid=c.oid) AS constraints
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname IN ('public','auth','kg_chart_ol1a_private','kg_chart_ol1b_private')
 AND c.relkind IN ('r','S','v','m','p','f');

CREATE TEMP VIEW rb_fn AS
 SELECT p.oid,n.nspname AS ns,p.proname AS name,
 format('%I.%I(%s)',n.nspname,p.proname,oidvectortypes(p.proargtypes)) AS signature,
 p.proowner AS owner,pg_get_functiondef(p.oid) AS definition,p.proacl AS raw_acl,
 array(SELECT a::text FROM unnest(p.proacl) a ORDER BY a::text) AS acl,p.proacl IS NULL AS acl_null
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','auth','kg_chart_ol1a_private','kg_chart_ol1b_private') AND p.prokind='f';

CREATE TEMP VIEW rb_pol AS
 SELECT p.polrelid AS rel,p.polname AS name,p.polpermissive,p.polcmd,p.polroles,
 pg_get_expr(p.polqual,p.polrelid) AS qual,pg_get_expr(p.polwithcheck,p.polrelid) AS withcheck
 FROM pg_policy p JOIN pg_temp.rb_rel r ON r.oid=p.polrelid;
CREATE TEMP VIEW rb_trg AS
 SELECT g.tgrelid AS rel,g.tgname AS name,g.tgenabled,g.tgfoid,pg_get_triggerdef(g.oid,true) AS definition
 FROM pg_trigger g JOIN pg_temp.rb_rel r ON r.oid=g.tgrelid WHERE NOT g.tgisinternal;
CREATE TEMP TABLE rb_original_rel AS SELECT * FROM pg_temp.rb_rel;
CREATE TEMP TABLE rb_original_fn AS SELECT * FROM pg_temp.rb_fn;
CREATE TEMP TABLE rb_original_pol AS SELECT * FROM pg_temp.rb_pol;
CREATE TEMP TABLE rb_original_trg AS SELECT * FROM pg_temp.rb_trg;
CREATE TEMP VIEW rb_defaults AS SELECT oid,defaclrole,defaclnamespace,defaclobjtype,
 array(SELECT a::text FROM unnest(defaclacl) a ORDER BY a::text) AS acl FROM pg_default_acl;
CREATE TEMP TABLE rb_original_defaults AS SELECT * FROM rb_defaults;
CREATE TEMP TABLE rb_affected_fn(signature text PRIMARY KEY);
INSERT INTO rb_affected_fn VALUES
 ('public.kg_chart_my_answers(text)'),('public.kg_chart_review_langs()'),('public.kg_chart_can_review(text)'),
 ('public.kg_chart_admin_user_emails()'),('public.kg_chart_accept_review(uuid, text)'),
 ('public.kg_chart_set_reviewer(text, text, text[])'),('public.kg_chart_check_level_up(text)'),
 ('public.kg_chart_my_private_lesson_visibility(text)');
CREATE TEMP TABLE rb_affected_rel AS SELECT * FROM rb_original_rel WHERE ns='public' AND kind IN ('r','S');
-- Exact policy/trigger targets from the pinned source-authorization and identity modules.
CREATE TEMP TABLE rb_expected_pol AS
 SELECT r.oid AS rel,v.name::name AS name FROM rb_affected_rel r
 CROSS JOIN (VALUES('ol1b_read'),('ol1b_insert'),('ol1b_update'),('ol1b_delete')) v(name) WHERE r.kind='r';
CREATE TEMP TABLE rb_expected_trg(rel oid,name name,PRIMARY KEY(rel,name));
INSERT INTO rb_expected_trg
 SELECT ('public.kg_chart_'||r)::regclass,n::name
 FROM unnest(ARRAY['quiz_sessions','quiz_answers','user_ratings','topic_completions','user_prefs','flags',
 'pronunciation_attempts','user_levels','topic_unlocks','progress_resets','reviews']) r
 CROSS JOIN unnest(ARRAY['ol1b_history_gate','ol1b_history_guard']) n;
INSERT INTO rb_expected_trg
 SELECT ('public.kg_chart_'||r)::regclass,n::name
 FROM unnest(ARRAY['settings','languages','topics','topic_translations','vocabulary','vocabulary_translations',
 'sentences','colour_phrases']) r
 CROSS JOIN unnest(ARRAY['ol1b_source_gate','ol1b_publish_insert','ol1b_publish_update','ol1b_publish_delete']) n;
INSERT INTO rb_expected_trg
 SELECT r::regclass,n::name
 FROM unnest(ARRAY['public.kg_chart_users','public.kg_chart_admins','auth.users']) r
 CROSS JOIN unnest(ARRAY['kg_ol1b_identity_gate','kg_ol1b_identity_guard','kg_ol1b_no_truncate',
 'ol1b_publish_insert','ol1b_publish_update','ol1b_publish_delete']) n;

CREATE FUNCTION pg_temp.rb_rows() RETURNS TABLE(object_oid oid, payload jsonb)
 LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM pg_temp.rb_rel WHERE kind IN ('r','S') LOOP
   object_oid:=r.oid;
   IF r.kind='S' THEN
     EXECUTE format('SELECT jsonb_build_object(''last_value'',last_value,''is_called'',is_called) FROM %I.%I',r.ns,r.name) INTO payload;
   ELSE
   EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)),''[]''::jsonb) FROM %I.%I t',r.ns,r.name) INTO payload;
   END IF;
   RETURN NEXT;
 END LOOP;
END $$;
CREATE TEMP TABLE rb_original_rows AS SELECT * FROM pg_temp.rb_rows();

DO $$ BEGIN
 IF (SELECT count(*) FROM rb_affected_rel WHERE kind='r')<>21
 OR (SELECT count(*) FROM rb_affected_rel WHERE kind='S')<>2
 OR (SELECT count(*) FROM rb_original_fn f JOIN rb_affected_fn a USING(signature))<>8
 OR (SELECT count(*) FROM rb_expected_pol)<>84 OR (SELECT count(*) FROM rb_expected_trg)<>72
 OR EXISTS(SELECT FROM rb_affected_rel WHERE acl_null OR owner<>'postgres'::regrole)
 OR EXISTS(SELECT FROM rb_original_fn f JOIN rb_affected_fn a USING(signature) WHERE acl_null OR owner<>'postgres'::regrole)
 THEN RAISE EXCEPTION 'Unexpected fixture recovery surface'; END IF;
END $$;
-- Keep session search_path identical to existing fixture rehearsal when the bundle begins.
SELECT 'OL3B_ROLLBACK_BASELINE_PASS';
