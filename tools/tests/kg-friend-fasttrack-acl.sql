-- Disposable fictional native Supabase stack only. NOT installation SQL.
-- Keep the existing public RPC signatures. Rehearse exact PUBLIC grant
-- closure on the public application objects and an explicit fictional schema.
-- Preserve every preexisting role's effective rights. All other schema grants
-- and objects outside the current operator's ownership authority stay held.
BEGIN;
SET LOCAL search_path=pg_catalog;
DO $$ BEGIN
  IF current_database()<>'postgres' OR current_user<>'postgres'
     OR (SELECT count(*) FROM auth.users)<>9
     OR EXISTS(SELECT FROM auth.users WHERE email IS NULL OR email NOT LIKE '%@example.invalid')
     OR NOT EXISTS(SELECT FROM public.fasttrack_fixture_public_rows WHERE id=1)
     OR EXISTS(SELECT FROM kg_chart_ol1b_private.learners)
     OR NOT EXISTS(SELECT FROM pg_constraint WHERE conname='kg_ol1a_legacy_only'
                   AND conrelid='public.kg_chart_access_profiles'::regclass AND convalidated)
     OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='kg_chart_fasttrack_guest'
       AND NOT (rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole OR rolcreatedb OR rolinherit))
     OR EXISTS(SELECT FROM pg_auth_members WHERE member='kg_chart_fasttrack_guest'::regrole)
  THEN RAISE EXCEPTION 'Fresh isolated guest fixture required'; END IF;
END $$;

CREATE TEMP TABLE fasttrack_acl_scope(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL, obj oid NOT NULL, col smallint NOT NULL DEFAULT 0,
  ident text NOT NULL, privilege text NOT NULL, grantor oid NOT NULL, owner oid NOT NULL,
  UNIQUE(kind,obj,col,privilege)
) ON COMMIT DROP;
-- Capture possible inherited schema grants. Only the public and explicit
-- fictional schema can be in the correction subset; other namespaces are
-- recorded as held. Do not alter Supabase-managed or system schemas.
INSERT INTO pg_temp.fasttrack_acl_scope(kind,obj,ident,privilege,grantor,owner)
SELECT 'schema',n.oid,format('%I',n.nspname),a.privilege_type,a.grantor,n.nspowner
FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a
WHERE a.grantee=0 AND n.nspname NOT IN('pg_catalog','information_schema')
  AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
  AND (a.privilege_type='CREATE' OR (a.privilege_type='USAGE' AND n.nspname<>'public'));

-- Only PUBLIC grants on the existing public schema's exact objects.
INSERT INTO pg_temp.fasttrack_acl_scope(kind,obj,ident,privilege,grantor,owner)
SELECT CASE WHEN c.relkind='S' THEN 'sequence' ELSE 'table' END,c.oid,
       format('%I.%I',n.nspname,c.relname),a.privilege_type,a.grantor,c.relowner
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
CROSS JOIN LATERAL aclexplode(c.relacl) a
WHERE n.nspname='public' AND c.relkind IN('r','p','v','m','f','S') AND a.grantee=0;

INSERT INTO pg_temp.fasttrack_acl_scope(kind,obj,col,ident,privilege,grantor,owner)
SELECT 'column',c.oid,t.attnum,format('%I.%I',n.nspname,c.relname),
       a.privilege_type,a.grantor,c.relowner
FROM pg_attribute t JOIN pg_class c ON c.oid=t.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
CROSS JOIN LATERAL aclexplode(t.attacl) a
WHERE n.nspname='public' AND c.relkind IN('r','p','v','m','f')
  AND t.attnum>0 AND NOT t.attisdropped AND a.grantee=0;

INSERT INTO pg_temp.fasttrack_acl_scope(kind,obj,ident,privilege,grantor,owner)
SELECT CASE WHEN p.prokind='p' THEN 'procedure' ELSE 'function' END,p.oid,
       format('%I.%I(%s)',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)),
       a.privilege_type,a.grantor,p.proowner
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
WHERE n.nspname='public' AND a.grantee=0 AND p.oid NOT IN(
  'public.kg_chart_is_allowed()'::regprocedure,
  'public.kg_chart_u3_my_access_snapshot()'::regprocedure,
  'public.kg_chart_ol2_my_chart_catalog()'::regprocedure,
  'public.kg_chart_ol2_my_chart_topic(bigint,text,text)'::regprocedure);

-- Record excluded entries without attempting to revoke or re-grant them.
-- An object owned by another role (including a managed role) is not deemed
-- mutable merely because a metadata query can see its ACL.
CREATE TEMP TABLE fasttrack_acl_held ON COMMIT DROP AS
SELECT sc.*, CASE
  WHEN sc.kind='schema' AND sc.obj NOT IN (
    'public'::regnamespace::oid,'fasttrack_fixture_other'::regnamespace::oid)
    THEN 'NON_FIXTURE_SCHEMA_NOT_MUTATED'
  WHEN sc.grantor<>sc.owner THEN 'NONOWNER_GRANTOR_NOT_MUTATED'
  ELSE 'OPERATOR_OWNERSHIP_NOT_ESTABLISHED' END AS reason
FROM pg_temp.fasttrack_acl_scope sc
WHERE (sc.kind='schema' AND sc.obj NOT IN (
         'public'::regnamespace::oid,'fasttrack_fixture_other'::regnamespace::oid))
   OR sc.grantor<>sc.owner
   OR NOT pg_has_role(current_user::regrole::oid,sc.owner,'USAGE');

CREATE FUNCTION pg_temp.fasttrack_priv(r oid,k text,o oid,c smallint,p text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT CASE k WHEN 'schema' THEN has_schema_privilege(r,o,p)
    WHEN 'table' THEN has_table_privilege(r,o,p)
    WHEN 'sequence' THEN has_sequence_privilege(r,o,p)
    WHEN 'column' THEN has_column_privilege(r,o,c,p)
    WHEN 'function' THEN has_function_privilege(r,o,p)
    WHEN 'procedure' THEN has_function_privilege(r,o,p)
    ELSE false END
$$;

-- Exact role set, not a hard-coded list of presumed client roles.
-- Existing users already inherit the removed PUBLIC privilege; never add a
-- privilege that they did not have before. No grant options are copied.
CREATE TEMP TABLE fasttrack_acl_before ON COMMIT DROP AS
SELECT s.id,r.oid AS role_oid,r.rolname,
       pg_temp.fasttrack_priv(r.oid,s.kind,s.obj,s.col,s.privilege) AS allowed,
       pg_temp.fasttrack_priv(r.oid,s.kind,s.obj,s.col,s.privilege||' WITH GRANT OPTION') AS grantable
FROM pg_temp.fasttrack_acl_scope s CROSS JOIN pg_roles r
WHERE r.rolname<>'kg_chart_fasttrack_guest';

DO $fixture$
DECLARE entry record; prior_role record; clause text; colname text;
BEGIN
 IF EXISTS(SELECT FROM pg_temp.fasttrack_acl_before WHERE allowed IS DISTINCT FROM true)
 OR EXISTS(SELECT FROM pg_temp.fasttrack_acl_held h
   WHERE h.kind='schema' AND h.obj='fasttrack_fixture_other'::regnamespace::oid)
 OR EXISTS(SELECT FROM pg_temp.fasttrack_acl_held h
   WHERE h.ident LIKE 'public.fasttrack_fixture_%')
 OR EXISTS(SELECT 1 FROM (VALUES('table'),('sequence'),('column'),('function'),('schema')) AS k(kind)
   WHERE NOT EXISTS(SELECT FROM pg_temp.fasttrack_acl_scope sc
      WHERE sc.kind=k.kind AND NOT EXISTS(SELECT FROM pg_temp.fasttrack_acl_held h WHERE h.id=sc.id)))
 THEN RAISE EXCEPTION 'Fictional correction coverage or baseline differs'; END IF;

 FOR entry IN SELECT sc.* FROM pg_temp.fasttrack_acl_scope sc
      WHERE NOT EXISTS(SELECT FROM pg_temp.fasttrack_acl_held h WHERE h.id=sc.id)
      ORDER BY CASE sc.kind WHEN 'schema' THEN 1 WHEN 'table' THEN 2 WHEN 'column' THEN 3 ELSE 4 END,sc.id LOOP
   IF NOT ((entry.kind='schema' AND entry.privilege IN('CREATE','USAGE'))
       OR (entry.kind='table' AND entry.privilege IN('SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'))
       OR (entry.kind='column' AND entry.privilege IN('SELECT','INSERT','UPDATE','REFERENCES'))
       OR (entry.kind='sequence' AND entry.privilege IN('SELECT','UPDATE','USAGE'))
       OR (entry.kind IN('function','procedure') AND entry.privilege='EXECUTE'))
   THEN RAISE EXCEPTION 'Unsupported PUBLIC privilege'; END IF;
   IF entry.kind='column' THEN
     SELECT attname INTO STRICT colname FROM pg_attribute WHERE attrelid=entry.obj AND attnum=entry.col AND NOT attisdropped;
     clause:=format('%s (%I) ON TABLE %s',entry.privilege,colname,entry.ident);
   ELSE
     clause:=format('%s ON %s %s',entry.privilege,upper(entry.kind),entry.ident);
   END IF;
   EXECUTE 'REVOKE '||clause||' FROM PUBLIC RESTRICT';
   -- A warning or ineffective revoke is not success, even in the fixture.
   IF pg_temp.fasttrack_priv('kg_chart_fasttrack_guest'::regrole::oid,
          entry.kind,entry.obj,entry.col,entry.privilege)
   THEN RAISE EXCEPTION 'Targeted PUBLIC grant not removed: %',entry.ident; END IF;
   FOR prior_role IN SELECT b.* FROM pg_temp.fasttrack_acl_before b
        WHERE b.id=entry.id ORDER BY b.role_oid LOOP
     IF prior_role.allowed AND NOT pg_temp.fasttrack_priv(prior_role.role_oid,
          entry.kind,entry.obj,entry.col,entry.privilege) THEN
       EXECUTE 'GRANT '||clause||format(' TO %I',prior_role.rolname);
     END IF;
   END LOOP;
 END LOOP;

 -- Distinct aliases from PL/pgSQL records avoid ambiguous column references.
 IF EXISTS(SELECT FROM pg_temp.fasttrack_acl_before b JOIN pg_temp.fasttrack_acl_scope sc USING(id)
    WHERE pg_temp.fasttrack_priv(b.role_oid,sc.kind,sc.obj,sc.col,sc.privilege) IS DISTINCT FROM b.allowed
       OR pg_temp.fasttrack_priv(b.role_oid,sc.kind,sc.obj,sc.col,sc.privilege||' WITH GRANT OPTION') IS DISTINCT FROM b.grantable)
 THEN RAISE EXCEPTION 'Existing effective permissions changed'; END IF;
 IF EXISTS(SELECT FROM pg_temp.fasttrack_acl_scope sc
    WHERE NOT EXISTS(SELECT FROM pg_temp.fasttrack_acl_held h WHERE h.id=sc.id)
    AND pg_temp.fasttrack_priv('kg_chart_fasttrack_guest'::regrole::oid,sc.kind,sc.obj,sc.col,sc.privilege))
 THEN RAISE EXCEPTION 'Guest still inherits targeted privilege'; END IF;
 -- The explicit non-fixture schema usage and other held entries remain
 -- observable. Do not mistake a held entry for a completed correction.
 IF EXISTS(SELECT FROM pg_temp.fasttrack_acl_held h WHERE
    NOT pg_temp.fasttrack_priv('kg_chart_fasttrack_guest'::regrole::oid,h.kind,h.obj,h.col,h.privilege))
 THEN RAISE EXCEPTION 'Held grant unexpectedly changed'; END IF;
END $fixture$;

SELECT jsonb_build_object(
  'scope_entries',(SELECT count(*) FROM pg_temp.fasttrack_acl_scope),
  'held_scope_entries',(SELECT count(*) FROM pg_temp.fasttrack_acl_held),
  'corrected_scope_entries',(SELECT count(*) FROM pg_temp.fasttrack_acl_scope sc
     WHERE NOT EXISTS(SELECT FROM pg_temp.fasttrack_acl_held h WHERE h.id=sc.id)),
  'held_schema_entries',(SELECT count(*) FROM pg_temp.fasttrack_acl_held WHERE kind='schema'),
  'held_public_object_entries',(SELECT count(*) FROM pg_temp.fasttrack_acl_held WHERE kind<>'schema'),
  'preserved_role_privilege_checks',(SELECT count(*) FROM pg_temp.fasttrack_acl_before),
  'schema_entries',(SELECT count(*) FROM pg_temp.fasttrack_acl_scope WHERE kind='schema'),
  'object_entries',(SELECT count(*) FROM pg_temp.fasttrack_acl_scope WHERE kind<>'schema'),
  'fixture_only',true);
DROP FUNCTION pg_temp.fasttrack_priv(oid,text,oid,smallint,text);
COMMIT;
