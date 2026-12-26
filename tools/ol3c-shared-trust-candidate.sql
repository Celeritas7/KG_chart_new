-- OL-3C candidate trusted-account predicate, based on checked-in KG identity contracts.
-- Local rehearsal only. This is NOT a production migration or an enrollment mechanism.
-- The exact per-object correction and actual registry membership require separate approval.
DO $$ BEGIN
 IF current_database()<>'kg_ol3c_trust_candidate' OR current_user<>'postgres'
 OR inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'Disposable local database required'; END IF;
END $$;
BEGIN;
CREATE SCHEMA kg_chart_shared_trust_private;
REVOKE ALL ON SCHEMA kg_chart_shared_trust_private FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA kg_chart_shared_trust_private TO authenticated;
CREATE TABLE kg_chart_shared_trust_private.approved (
 uid uuid PRIMARY KEY,
 email text UNIQUE NOT NULL CHECK(email<>'' AND email=lower(btrim(email))),
 active boolean NOT NULL DEFAULT false
);
ALTER TABLE kg_chart_shared_trust_private.approved ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON kg_chart_shared_trust_private.approved FROM PUBLIC,anon,authenticated,service_role;

-- No client-supplied role/email; session and membership verified from live authoritative tables.
-- No KG legacy allowlist is copied. Even a mistakenly trusted managed UID/email is denied.
CREATE FUNCTION kg_chart_shared_trust_private.is_trusted()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(
   SELECT 1 FROM auth.users u
   JOIN kg_chart_shared_trust_private.approved a ON a.uid=u.id
   JOIN auth.sessions s ON s.user_id=u.id AND s.id::text=auth.jwt()->>'session_id'
   WHERE u.id=auth.uid() AND auth.jwt()->>'role'='authenticated'
     AND a.active AND u.email_confirmed_at IS NOT NULL AND NOT u.is_anonymous
     AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp())
     AND (s.not_after IS NULL OR s.not_after>statement_timestamp())
     AND u.email=btrim(u.email) AND lower(u.email)=a.email
     AND (SELECT count(*) FROM auth.users x WHERE lower(btrim(x.email))=a.email)=1
     AND NOT EXISTS(SELECT FROM kg_chart_ol1b_private.learners l
                     WHERE l.uid=u.id OR l.email=a.email)
     AND NOT EXISTS(SELECT FROM public.kg_chart_access_profiles p
                     WHERE p.email=a.email AND p.mode IS DISTINCT FROM 'legacy')
 );
$$;
REVOKE ALL ON FUNCTION kg_chart_shared_trust_private.is_trusted() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION kg_chart_shared_trust_private.is_trusted() TO authenticated;
COMMIT;
