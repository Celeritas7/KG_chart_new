-- Reviewed guest study-control increment. This file does not authorize release.
-- Reuse installed OL1B audio preference/report contracts and their PT409 overlay.
-- Only three EXECUTE grants persist. No account, record, feature, membership,
-- table privilege, function body, Auth hook, Storage or Edge changes occur.
-- The report API retains its existing 1..100-record bound; the UI submits one.
DO $restricted_study_access$
DECLARE
 guest oid:=to_regrole('kg_chart_fasttrack_guest');
 original oid[]; additions oid[]; expected oid[]; actual oid[];
 other_acl jsonb; after_acl jsonb; e record; f pg_proc%ROWTYPE;
 phase integer; api_role text; relation_id oid; policy_id oid;
BEGIN
 IF current_user<>'postgres' OR current_setting('transaction_isolation')<>'read committed'
 OR current_setting('server_version_num')::integer<170000 THEN
  RAISE EXCEPTION 'Restricted study access requires PostgreSQL 17+ owner READ COMMITTED' USING ERRCODE='55000';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('kg_chart_restricted_study_access_v1'));
 IF guest IS NULL THEN RAISE EXCEPTION 'Existing restricted guest required' USING ERRCODE='55000'; END IF;
 SELECT array_agg(p ORDER BY p) INTO original FROM unnest(ARRAY[
  to_regprocedure('public.kg_chart_is_allowed()')::oid,
  to_regprocedure('public.kg_chart_u3_my_access_snapshot()')::oid,
  to_regprocedure('public.kg_chart_ol2_my_chart_catalog()')::oid,
  to_regprocedure('public.kg_chart_ol2_my_chart_topic(bigint,text,text)')::oid,
  to_regprocedure('public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)')::oid
 ]) AS x(p);
 SELECT array_agg(p ORDER BY p) INTO additions FROM unnest(ARRAY[
  to_regprocedure('public.kg_chart_ol1b_progress_state(bigint,text,text,uuid)')::oid,
  to_regprocedure('public.kg_chart_ol1b_save_progress(bigint,uuid,bigint,text,text,uuid,jsonb)')::oid,
  to_regprocedure('public.kg_chart_ol1b_submit_flags(bigint,uuid,jsonb)')::oid
 ]) AS x(p);
 IF array_position(original,NULL) IS NOT NULL OR array_position(additions,NULL) IS NOT NULL THEN
  RAISE EXCEPTION 'Existing five RPCs and installed study contracts required' USING ERRCODE='55000';
 END IF;
 -- Detect body and execution-attribute drift. State delegates stale revision
 -- conflicts to lock_caller; save/report retain the installed PT409 mapping.
 FOR e IN SELECT * FROM (VALUES
  ('public.kg_chart_ol1b_progress_state(bigint,text,text,uuid)','2bcc2d063b5ceac4766bac33c6dee606'),
  ('public.kg_chart_ol1b_save_progress(bigint,uuid,bigint,text,text,uuid,jsonb)','f003cb359340c8f35c717ca0dbb4fa2e'),
  ('public.kg_chart_ol1b_submit_flags(bigint,uuid,jsonb)','c38ccf6de40303e6db55e90a25b6fc83')
 ) AS x(signature,digest) LOOP
  SELECT * INTO f FROM pg_proc WHERE oid=to_regprocedure(e.signature);
  IF NOT FOUND OR f.proowner<>'postgres'::regrole OR f.prokind<>'f'
  OR f.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql')
  OR NOT f.prosecdef OR f.proleakproof OR f.proisstrict OR f.provolatile<>'v'
  OR f.prorettype<>'jsonb'::regtype OR f.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']
  OR md5(f.prosrc) IS DISTINCT FROM e.digest THEN
   RAISE EXCEPTION 'Installed study RPC drift: %',e.signature USING ERRCODE='55000';
  END IF;
  IF (SELECT count(*) FROM aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))))<>2
  OR EXISTS(SELECT FROM aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a
    WHERE a.grantor<>f.proowner OR a.grantee NOT IN(f.proowner,'authenticated'::regrole)
     OR a.privilege_type<>'EXECUTE' OR a.is_grantable)
  OR NOT has_function_privilege('authenticated',f.oid,'EXECUTE')
  OR has_function_privilege('anon',f.oid,'EXECUTE')
  OR has_function_privilege('service_role',f.oid,'EXECUTE') THEN
   RAISE EXCEPTION 'Existing study RPC ACL differs: %',e.signature USING ERRCODE='42501';
  END IF;
 END LOOP;
 -- Pin the actual authorization, validation, write-intent and history guards.
 -- Preserve the existing authenticated caller/can_* RLS access. The other
 -- helpers stay private; the guest receives no helper grant or membership.
 FOR e IN SELECT * FROM (VALUES
  ('caller()','92c295a692870cb3d562d669ed4d8f13','plpgsql','s',true,'jsonb',true,true),
  ('lock_caller(bigint)','81b7c307c06d4efdc2ccfe8cdca0b789','plpgsql','v',true,'jsonb',true,false),
  ('lock_gate_shared()','2ac2c5d904aecb23a6e6cb2f375f66c1','plpgsql','v',true,'void',true,false),
  ('validate_grants(text[],jsonb,text[])','eb6dd2dc5fbdeaa67655709320c9c684','plpgsql','s',true,'void',true,false),
  ('can_language(text)','ab01a856d96bca37869e86a4ab96b244','plpgsql','s',true,'boolean',false,true),
  ('can_feature(text)','6e7fb0f4879a05b1df9e10928cf8daec','plpgsql','s',true,'boolean',false,true),
  ('can_topic(text,text)','379a6d8ddab55c92665516fb054e85ce','plpgsql','s',true,'boolean',false,true),
  ('can_vocab(text,uuid)','540d1c0e4605bd71da31640da5d24fdc','plpgsql','s',true,'boolean',false,true),
  ('can_sentence(text,uuid)','6b2310fcb88f3a21b089825404eba216','plpgsql','s',true,'boolean',false,true),
  ('check_object(jsonb,text[],text[])','709f1d6c10f477da569de60af576f3d4','plpgsql','i',false,'void',false,false),
  ('check_types(jsonb,text[],text[],text[])','f4653e68bd279cb7fe20689ef2110bf9','plpgsql','i',false,'void',false,false),
  ('write_authorized(text,uuid)','278506b9cd6a2c9e186ad55cb5f22a1a','sql','s',true,'boolean',false,false),
  ('learner_write_gate()','12d3f4529e3e9e54bcf3430dbad828ac','plpgsql','v',true,'trigger',false,false),
  ('learner_write_guard()','23d365ed9a9d44211d7a8e87677ad3b1','plpgsql','v',true,'trigger',false,false),
  ('immutable()','d9850ceeb138500d150f64ba208faeb0','plpgsql','v',true,'trigger',true,false)
 ) AS x(signature,digest,language,volatility,definer,return_type,utc,authenticated_execute) LOOP
  SELECT * INTO f FROM pg_proc WHERE oid=to_regprocedure('kg_chart_ol1b_private.'||e.signature);
  IF NOT FOUND OR f.proowner<>'postgres'::regrole OR f.prokind<>'f'
  OR f.prolang<>(SELECT oid FROM pg_language WHERE lanname=e.language)
  OR f.prosecdef IS DISTINCT FROM e.definer OR f.proleakproof OR f.proisstrict
  OR f.provolatile::text IS DISTINCT FROM e.volatility OR f.prorettype<>e.return_type::regtype
  OR ARRAY(SELECT lower(setting) FROM unnest(f.proconfig) setting ORDER BY lower(setting))
    IS DISTINCT FROM (CASE WHEN e.utc THEN ARRAY['search_path=pg_catalog','timezone=utc'] ELSE ARRAY['search_path=pg_catalog'] END)
  OR md5(f.prosrc) IS DISTINCT FROM e.digest THEN
   RAISE EXCEPTION 'Installed study helper drift: %',e.signature USING ERRCODE='55000';
  END IF;
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role','kg_chart_fasttrack_guest'] LOOP
   IF has_function_privilege(api_role,f.oid,'EXECUTE')
     IS DISTINCT FROM (api_role='authenticated' AND e.authenticated_execute)
   OR has_function_privilege(api_role,f.oid,'EXECUTE WITH GRANT OPTION') THEN
    RAISE EXCEPTION 'Existing study helper ACL differs: %',e.signature USING ERRCODE='42501';
   END IF;
  END LOOP;
 END LOOP;
 -- These generic progress RPCs also contain a rating branch. The existing
 -- server validator and every active managed profile must remain Chart-only.
 PERFORM kg_chart_ol1b_private.lock_gate_shared();
 IF EXISTS(SELECT FROM kg_chart_ol1b_private.learners l WHERE l.ready AND l.state='active'
   AND (SELECT array_agg(a.feature_key::text ORDER BY a.feature_key) FROM public.kg_chart_access_features a
     WHERE a.email=l.email) IS DISTINCT FROM ARRAY['chart']::text[]) THEN
  RAISE EXCEPTION 'Study release requires existing Chart-only active grants' USING ERRCODE='42501';
 END IF;
 FOR e IN SELECT * FROM (VALUES
  ('public.kg_chart_user_prefs',ARRAY['user_id']),
  ('public.kg_chart_flags',ARRAY['id']),
  ('kg_chart_ol1b_private.write_intents',ARRAY['txid','uid','table_name']),
  ('kg_chart_ol1b_private.save_receipts',ARRAY['uid','kind','event_id']),
  ('kg_chart_ol1b_private.record_versions',ARRAY['uid','record_key'])
 ) AS x(relation_name,keys) LOOP
  relation_id:=to_regclass(e.relation_name);
  IF NOT EXISTS(SELECT FROM pg_class WHERE oid=relation_id AND relkind='r' AND relrowsecurity AND relowner='postgres'::regrole)
  OR NOT EXISTS(SELECT FROM pg_index i WHERE i.indrelid=relation_id AND i.indisprimary
    AND i.indisunique AND i.indisvalid AND i.indisready
    AND (SELECT array_agg(a.attname::text ORDER BY k.ordinality)
      FROM unnest(i.indkey) WITH ORDINALITY k(attnum,ordinality)
      JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum)=e.keys) THEN
   RAISE EXCEPTION 'Study table RLS or identity differs: %',e.relation_name USING ERRCODE='55000';
  END IF;
  IF e.relation_name LIKE 'kg_chart_ol1b_private.%' THEN
   IF EXISTS(SELECT FROM pg_policy WHERE polrelid=relation_id) THEN
    RAISE EXCEPTION 'Private study table policy differs' USING ERRCODE='55000';
   END IF;
   FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role','kg_chart_fasttrack_guest'] LOOP
    IF has_table_privilege(api_role,relation_id,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege(api_role,relation_id,'SELECT,INSERT,UPDATE,REFERENCES') THEN
     RAISE EXCEPTION 'Private study table API access differs' USING ERRCODE='42501';
    END IF;
   END LOOP;
  ELSE
   FOR phase IN 1..4 LOOP
    SELECT oid INTO policy_id FROM pg_policy WHERE polrelid=relation_id
      AND polname=(ARRAY['ol1b_read','ol1b_insert','ol1b_update','ol1b_delete'])[phase]
      AND NOT polpermissive AND polroles=ARRAY['authenticated'::regrole::oid]
      AND polcmd::text=(ARRAY['r','a','w','d'])[phase]
      AND pg_get_expr(polqual,polrelid) IS NOT DISTINCT FROM CASE WHEN phase=2 THEN NULL ELSE 'kg_chart_ol1b_private.is_legacy()' END
      AND pg_get_expr(polwithcheck,polrelid) IS NOT DISTINCT FROM CASE WHEN phase IN(2,3) THEN 'kg_chart_ol1b_private.is_legacy()' ELSE NULL END;
    IF policy_id IS NULL THEN RAISE EXCEPTION 'Existing preference/report policy differs' USING ERRCODE='55000'; END IF;
   END LOOP;
  END IF;
 END LOOP;
 FOR e IN SELECT * FROM (VALUES
  ('public.kg_chart_user_prefs','ol1b_history_gate','learner_write_gate()',62),
  ('public.kg_chart_user_prefs','ol1b_history_guard','learner_write_guard()',31),
  ('public.kg_chart_flags','ol1b_history_gate','learner_write_gate()',62),
  ('public.kg_chart_flags','ol1b_history_guard','learner_write_guard()',31),
  ('kg_chart_ol1b_private.save_receipts','ol1b_receipt_immutable','immutable()',27),
  ('kg_chart_ol1b_private.save_receipts','ol1b_receipt_no_truncate','immutable()',34)
 ) AS x(relation_name,trigger_name,function_name,trigger_type) LOOP
  IF NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid=to_regclass(e.relation_name)
    AND tgname=e.trigger_name AND tgfoid=to_regprocedure('kg_chart_ol1b_private.'||e.function_name)
    AND tgtype=e.trigger_type AND tgenabled='O' AND NOT tgisinternal
    AND tgqual IS NULL AND tgnargs=0 AND tgargs=''::bytea AND tgattr=''::int2vector
    AND tgconstraint=0 AND tgconstrrelid=0 AND tgconstrindid=0
    AND NOT tgdeferrable AND NOT tginitdeferred
    AND tgoldtable IS NULL AND tgnewtable IS NULL) THEN
   RAISE EXCEPTION 'Study history guard differs: %',e.trigger_name USING ERRCODE='55000';
  END IF;
 END LOOP;
 SELECT jsonb_agg(jsonb_build_array(p.oid,a.grantor,a.grantee,a.privilege_type,a.is_grantable)
   ORDER BY p.oid,a.grantor,a.grantee,a.privilege_type,a.is_grantable)
  INTO other_acl FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
  WHERE p.oid=ANY(additions) AND a.grantee<>guest;
 FOR phase IN 0..1 LOOP
  IF NOT EXISTS(SELECT FROM pg_roles WHERE oid=guest
    AND NOT(rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole OR rolcreatedb OR rolinherit OR rolreplication))
  OR EXISTS(SELECT FROM pg_auth_members WHERE member=guest)
  OR NOT has_schema_privilege(guest,'public','USAGE')
  OR EXISTS(SELECT FROM pg_namespace n WHERE n.nspname NOT IN('pg_catalog','information_schema')
    AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
    AND has_schema_privilege(guest,n.oid,'CREATE')) THEN
   RAISE EXCEPTION 'Restricted guest role boundary differs' USING ERRCODE='42501';
  END IF;
  IF EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname NOT IN('pg_catalog','information_schema')
    AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
    AND has_schema_privilege(guest,n.oid,'USAGE')
    AND CASE WHEN c.relkind IN('r','p','v','m','f') THEN
      has_table_privilege(guest,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      OR has_any_column_privilege(guest,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
     WHEN c.relkind='S' THEN has_sequence_privilege(guest,c.oid,'USAGE,SELECT,UPDATE') ELSE false END) THEN
   RAISE EXCEPTION 'Guest has direct relation, column or sequence access' USING ERRCODE='42501';
  END IF;
  SELECT array_agg(p.oid ORDER BY p.oid) INTO actual FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname NOT IN('pg_catalog','information_schema')
    AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
    AND has_schema_privilege(guest,n.oid,'USAGE') AND has_function_privilege(guest,p.oid,'EXECUTE');
  SELECT array_agg(p ORDER BY p) INTO expected FROM unnest(CASE WHEN phase=0 THEN original ELSE original||additions END) AS x(p);
  IF actual IS DISTINCT FROM expected THEN
   RAISE EXCEPTION 'Study access requires exactly the original five RPCs plus its three additions' USING ERRCODE='42501';
  END IF;
  IF phase=0 THEN
   GRANT EXECUTE ON FUNCTION public.kg_chart_ol1b_progress_state(bigint,text,text,uuid),
    public.kg_chart_ol1b_save_progress(bigint,uuid,bigint,text,text,uuid,jsonb),
    public.kg_chart_ol1b_submit_flags(bigint,uuid,jsonb) TO kg_chart_fasttrack_guest;
  END IF;
 END LOOP;
 SELECT jsonb_agg(jsonb_build_array(p.oid,a.grantor,a.grantee,a.privilege_type,a.is_grantable)
   ORDER BY p.oid,a.grantor,a.grantee,a.privilege_type,a.is_grantable)
  INTO after_acl FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
  WHERE p.oid=ANY(additions) AND a.grantee<>guest;
 IF after_acl IS DISTINCT FROM other_acl
 OR EXISTS(SELECT FROM unnest(additions) x(id) WHERE
   has_function_privilege(guest,x.id,'EXECUTE WITH GRANT OPTION')
   OR NOT EXISTS(SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
     WHERE p.oid=x.id AND a.grantee=guest AND a.grantor=p.proowner
      AND a.privilege_type='EXECUTE' AND NOT a.is_grantable)) THEN
  RAISE EXCEPTION 'Study grant postflight differs' USING ERRCODE='42501';
 END IF;
END $restricted_study_access$;
