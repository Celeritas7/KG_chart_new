-- P6D forward candidate; review only, NOT release authorization.
-- Requires the installed nine-RPC word-quiz boundary. Exactly two pinned bodies
-- change; no new RPCs, ACL, accounts, stored grants, history or catalog rows.
-- Do not use on a hosted database before isolated qualification and explicit approval.
DO $restricted_cards$
DECLARE
 guest oid:=to_regrole('kg_chart_fasttrack_guest');
 original oid[]; addition oid; expected oid[]; actual oid[];
 other_acl jsonb; after_acl jsonb; e record; f pg_proc%ROWTYPE;
 before_attributes jsonb; definition text; new_body text;
 phase integer; api_role text; relation_id oid; policy_id oid; read_expression text;
BEGIN
 IF current_user<>'postgres' OR current_setting('transaction_isolation')<>'read committed'
 OR current_setting('server_version_num')::integer<170000 THEN
  RAISE EXCEPTION 'Restricted Cards requires PostgreSQL 17+ owner READ COMMITTED' USING ERRCODE='55000';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('kg_chart_restricted_word_quiz_v1'));
 IF guest IS NULL THEN RAISE EXCEPTION 'Existing restricted guest required' USING ERRCODE='55000'; END IF;
 PERFORM kg_chart_ol1b_private.lock_gate_exclusive();
 SELECT array_agg(p ORDER BY p) INTO original FROM unnest(ARRAY[
  to_regprocedure('public.kg_chart_is_allowed()')::oid,
  to_regprocedure('public.kg_chart_u3_my_access_snapshot()')::oid,
  to_regprocedure('public.kg_chart_ol2_my_chart_catalog()')::oid,
  to_regprocedure('public.kg_chart_ol2_my_chart_topic(bigint,text,text)')::oid,
  to_regprocedure('public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)')::oid,
  to_regprocedure('public.kg_chart_ol1b_progress_state(bigint,text,text,uuid)')::oid,
  to_regprocedure('public.kg_chart_ol1b_save_progress(bigint,uuid,bigint,text,text,uuid,jsonb)')::oid,
  to_regprocedure('public.kg_chart_ol1b_submit_flags(bigint,uuid,jsonb)')::oid
 ]) AS x(p);
 addition:=to_regprocedure('public.kg_chart_ol1b_save_quiz(bigint,jsonb)')::oid;
 IF array_position(original,NULL) IS NOT NULL OR addition IS NULL THEN
  RAISE EXCEPTION 'Existing nine RPCs and installed quiz contract required' USING ERRCODE='55000';
 END IF;
 -- Keep the installed PT409 conflicts and public RPC execution attributes.
 FOR e IN SELECT * FROM (VALUES
  ('public.kg_chart_ol1b_progress_state(bigint,text,text,uuid)','2bcc2d063b5ceac4766bac33c6dee606',false,true),
  ('public.kg_chart_ol1b_save_progress(bigint,uuid,bigint,text,text,uuid,jsonb)','f003cb359340c8f35c717ca0dbb4fa2e',false,true),
  ('public.kg_chart_ol1b_submit_flags(bigint,uuid,jsonb)','c38ccf6de40303e6db55e90a25b6fc83',false,true),
  ('public.kg_chart_ol1b_save_quiz(bigint,jsonb)','830ecb4bb200b389484a0a94539cf147',false,true),
  ('public.kg_chart_ol2_admin_lifecycle_state(uuid,text)','5d31c3ea02a6842ec309cb69e1f08106',false,false),
  ('public.kg_chart_ol1b_publish_learner(uuid,text,text,text,bigint,text[],jsonb,text[])','54d00c87759f4d58906a9ca93017a6a9',true,false),
  ('public.kg_chart_ol1b_replace_grants(uuid,text,bigint,text[],jsonb,text[])','4c18784568662db57dd28403fe6115c3',true,false),
  ('public.kg_chart_ol1b_learner_lifecycle(uuid,text,bigint,text,text[],jsonb,text[])','428c15fd07556b490dbe716f89628a6f',true,false),
  ('public.kg_chart_olr1a_enroll_new_learner(uuid,text,text,text,bigint,text[],jsonb)','29013ad8f2623cf0a30d1e159d919e99',true,false)
 ) AS x(signature,digest,utc,guest_execute) LOOP
  SELECT * INTO f FROM pg_proc WHERE oid=to_regprocedure(e.signature);
  IF NOT FOUND OR f.proowner<>'postgres'::regrole OR f.prokind<>'f'
  OR f.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql')
  OR NOT f.prosecdef OR f.proleakproof OR f.proisstrict OR f.provolatile<>'v'
  OR f.prorettype<>'jsonb'::regtype
  OR ARRAY(SELECT lower(setting) FROM unnest(f.proconfig) setting ORDER BY lower(setting))
    IS DISTINCT FROM (CASE WHEN e.utc THEN ARRAY['search_path=pg_catalog','timezone=utc'] ELSE ARRAY['search_path=pg_catalog'] END)
  OR md5(f.prosrc) IS DISTINCT FROM e.digest THEN
   RAISE EXCEPTION 'Installed quiz/public contract drift: %',e.signature USING ERRCODE='55000';
  END IF;
  IF (SELECT count(*) FROM aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))))<>(CASE WHEN e.guest_execute THEN 3 ELSE 2 END)
  OR EXISTS(SELECT FROM aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a
    WHERE a.grantor<>f.proowner OR a.grantee NOT IN(f.proowner,'authenticated'::regrole,CASE WHEN e.guest_execute THEN guest ELSE f.proowner END)
     OR a.privilege_type<>'EXECUTE' OR a.is_grantable)
  OR NOT has_function_privilege('authenticated',f.oid,'EXECUTE')
  OR has_function_privilege('anon',f.oid,'EXECUTE')
  OR has_function_privilege('service_role',f.oid,'EXECUTE')
  OR has_function_privilege(guest,f.oid,'EXECUTE') IS DISTINCT FROM e.guest_execute THEN
   RAISE EXCEPTION 'Existing quiz/public ACL differs: %',e.signature USING ERRCODE='42501';
  END IF;
 END LOOP;
 -- Pin both authorization and the existing authenticated-token history barrier.
 -- The guest receives no helper, table, column, sequence or membership grant.
 FOR e IN SELECT * FROM (VALUES
  ('caller()','92c295a692870cb3d562d669ed4d8f13','plpgsql','s',true,'jsonb',true,true),
  ('lock_caller(bigint)','81b7c307c06d4efdc2ccfe8cdca0b789','plpgsql','v',true,'jsonb',true,false),
  ('lock_gate_shared()','2ac2c5d904aecb23a6e6cb2f375f66c1','plpgsql','v',true,'void',true,false),
  ('validate_grants(text[],jsonb,text[])','c3ada82207695ef84efe2e1e968a343d','plpgsql','s',true,'void',true,false),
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
  ('immutable()','d9850ceeb138500d150f64ba208faeb0','plpgsql','v',true,'trigger',true,false),
  ('require_admin()','ccf8b07d1359114bce520f3e9a7c8e4a','plpgsql','v',true,'uuid',true,false),
  ('verified_admin()','e16c373a9132678b6f78f90239960c73','sql','s',true,'boolean',true,true),
  ('lock_gate_exclusive()','12afd64c870ce2de0a13f1ae8224fca7','plpgsql','v',true,'void',true,false),
  ('is_legacy()','2ef4d7ec8e23d285aa79a18b89b90773','sql','s',true,'boolean',true,true),
  ('quiz_feature(text)','60726ac449be46075ae832d9885da5fb','sql','i',false,'text',false,false),
  ('can_history(uuid,text)','44c6dfc4411f240ca12603378c073b05','plpgsql','s',true,'boolean',false,true),
  ('can_session_history(uuid)','d953936783b9f8b5cee83395fcdd77ac','plpgsql','s',true,'boolean',false,true),
  ('can_answer_history(uuid,uuid,uuid)','213d3b099cbd2d933ea4c4872639cedb','plpgsql','s',true,'boolean',false,true),
  ('replace_grants(text,text[],jsonb,text[])','16784b8c6b2f840a87345591e761ec17','plpgsql','v',true,'void',true,false)
 ) AS x(signature,digest,language,volatility,definer,return_type,utc,authenticated_execute) LOOP
  SELECT * INTO f FROM pg_proc WHERE oid=to_regprocedure('kg_chart_ol1b_private.'||e.signature);
  IF NOT FOUND OR f.proowner<>'postgres'::regrole OR f.prokind<>'f'
  OR f.prolang<>(SELECT oid FROM pg_language WHERE lanname=e.language)
  OR f.prosecdef IS DISTINCT FROM e.definer OR f.proleakproof OR f.proisstrict
  OR f.provolatile::text IS DISTINCT FROM e.volatility OR f.prorettype<>e.return_type::regtype
  OR ARRAY(SELECT lower(setting) FROM unnest(f.proconfig) setting ORDER BY lower(setting))
    IS DISTINCT FROM (CASE WHEN e.utc THEN ARRAY['search_path=pg_catalog','timezone=utc'] ELSE ARRAY['search_path=pg_catalog'] END)
  OR md5(f.prosrc) IS DISTINCT FROM e.digest THEN
   RAISE EXCEPTION 'Installed quiz helper drift: %',e.signature USING ERRCODE='55000';
  END IF;
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role','kg_chart_fasttrack_guest'] LOOP
   IF has_function_privilege(api_role,f.oid,'EXECUTE')
     IS DISTINCT FROM (api_role='authenticated' AND e.authenticated_execute)
   OR has_function_privilege(api_role,f.oid,'EXECUTE WITH GRANT OPTION') THEN
    RAISE EXCEPTION 'Existing quiz helper ACL differs: %',e.signature USING ERRCODE='42501';
   END IF;
  END LOOP;
 END LOOP;

 -- All managed bindings count, including active, disabled, revoked and not-ready rows.
 -- Neither direction may silently remove any retained Cards grant.
 IF EXISTS(SELECT FROM kg_chart_ol1b_private.learners l
   CROSS JOIN LATERAL (SELECT array_agg(a.feature_key::text ORDER BY a.feature_key) AS features
     FROM public.kg_chart_access_features a WHERE a.email=l.email) g
   WHERE g.features IS DISTINCT FROM ARRAY['chart']::text[]
     AND g.features IS DISTINCT FROM ARRAY['chart','quiz.words']::text[]) THEN
  RAISE EXCEPTION 'Cards overlay requires every retained managed profile to have only the previous feature sets' USING ERRCODE='42501';
 END IF;
 IF NOT EXISTS(SELECT FROM public.kg_chart_access_feature_catalog WHERE feature_key='cards' AND is_active)
  OR NOT EXISTS(SELECT FROM public.kg_chart_access_feature_catalog WHERE feature_key='chart' AND is_active) THEN
  RAISE EXCEPTION 'Reviewed active Chart and Cards catalog entries required' USING ERRCODE='55000';
 END IF;
 -- Hold on any other explicit Cards-dependent database routine or policy.
 -- Older U3B2 rating/flag helpers are known from repository history, but their
 -- installed versions and accessibility must be reviewed before any exception.
 IF EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname NOT IN('pg_catalog','information_schema')
     AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
     AND p.oid NOT IN(to_regprocedure('kg_chart_ol1b_private.validate_grants(text[],jsonb,text[])')::oid,
                       to_regprocedure('public.kg_chart_ol2_admin_lifecycle_state(uuid,text)')::oid)
     AND position(quote_literal('cards') in lower(p.prosrc))>0)
 OR EXISTS(SELECT FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
   JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname NOT LIKE 'pg_temp_%'
   AND (position(quote_literal('cards') in lower(coalesce(pg_get_expr(p.polqual,p.polrelid),'')))>0
     OR position(quote_literal('cards') in lower(coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')))>0)) THEN
  RAISE EXCEPTION 'Other Cards-dependent routine or policy requires separate review' USING ERRCODE='55000';
 END IF;
 FOR e IN SELECT * FROM (VALUES
  ('public.kg_chart_quiz_sessions',ARRAY['id'],'kg_chart_ol1b_private.can_session_history(id)'),
  ('public.kg_chart_quiz_answers',ARRAY['id'],'kg_chart_ol1b_private.can_answer_history(session_id, vocabulary_id, sentence_id)'),
  ('public.kg_chart_user_ratings',ARRAY['id'],'(kg_chart_ol1b_private.can_history(user_id, (language_code)::text) AND kg_chart_ol1b_private.can_vocab((language_code)::text, vocabulary_id))'),
  ('public.kg_chart_topic_completions',ARRAY['user_id','language_code','topic_id'],'(kg_chart_ol1b_private.can_history(user_id, language_code) AND kg_chart_ol1b_private.can_topic(language_code, topic_id))'),
  ('public.kg_chart_user_prefs',ARRAY['user_id'],'kg_chart_ol1b_private.is_legacy()'),
  ('public.kg_chart_flags',ARRAY['id'],'kg_chart_ol1b_private.is_legacy()'),
  ('kg_chart_ol1b_private.write_intents',ARRAY['txid','uid','table_name'],NULL),
  ('kg_chart_ol1b_private.save_receipts',ARRAY['uid','kind','event_id'],NULL),
  ('kg_chart_ol1b_private.record_versions',ARRAY['uid','record_key'],NULL)
 ) AS x(relation_name,keys,read_expression) LOOP
  relation_id:=to_regclass(e.relation_name);
  IF NOT EXISTS(SELECT FROM pg_class WHERE oid=relation_id AND relkind='r' AND relrowsecurity AND relowner='postgres'::regrole)
  OR NOT EXISTS(SELECT FROM pg_index i WHERE i.indrelid=relation_id AND i.indisprimary
    AND i.indisunique AND i.indisvalid AND i.indisready
    AND (SELECT array_agg(a.attname::text ORDER BY k.ordinality)
      FROM unnest(i.indkey) WITH ORDINALITY k(attnum,ordinality)
      JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum)=e.keys) THEN
   RAISE EXCEPTION 'Quiz table RLS or identity differs: %',e.relation_name USING ERRCODE='55000';
  END IF;
  IF e.relation_name LIKE 'kg_chart_ol1b_private.%' THEN
   IF EXISTS(SELECT FROM pg_policy WHERE polrelid=relation_id) THEN
    RAISE EXCEPTION 'Private quiz table policy differs' USING ERRCODE='55000';
   END IF;
   FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role','kg_chart_fasttrack_guest'] LOOP
    IF has_table_privilege(api_role,relation_id,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege(api_role,relation_id,'SELECT,INSERT,UPDATE,REFERENCES') THEN
     RAISE EXCEPTION 'Private quiz table API access differs' USING ERRCODE='42501';
    END IF;
   END LOOP;
  ELSE
   FOR phase IN 1..4 LOOP
    SELECT oid INTO policy_id FROM pg_policy WHERE polrelid=relation_id
      AND polname=(ARRAY['ol1b_read','ol1b_insert','ol1b_update','ol1b_delete'])[phase]
      AND NOT polpermissive AND polroles=ARRAY['authenticated'::regrole::oid]
      AND polcmd::text=(ARRAY['r','a','w','d'])[phase]
      AND regexp_replace(pg_get_expr(polqual,polrelid),'\s','','g') IS NOT DISTINCT FROM
        regexp_replace(CASE WHEN phase=1 THEN e.read_expression WHEN phase=2 THEN NULL ELSE 'kg_chart_ol1b_private.is_legacy()' END,'\s','','g')
      AND pg_get_expr(polwithcheck,polrelid) IS NOT DISTINCT FROM
        CASE WHEN phase IN(2,3) THEN 'kg_chart_ol1b_private.is_legacy()' ELSE NULL END;
    IF policy_id IS NULL THEN RAISE EXCEPTION 'Existing history policy differs: %',e.relation_name USING ERRCODE='55000'; END IF;
   END LOOP;
  END IF;
 END LOOP;
 FOR e IN SELECT * FROM (VALUES
  ('public.kg_chart_quiz_sessions','ol1b_history_gate','learner_write_gate()',62),
  ('public.kg_chart_quiz_sessions','ol1b_history_guard','learner_write_guard()',31),
  ('public.kg_chart_quiz_answers','ol1b_history_gate','learner_write_gate()',62),
  ('public.kg_chart_quiz_answers','ol1b_history_guard','learner_write_guard()',31),
  ('public.kg_chart_user_ratings','ol1b_history_gate','learner_write_gate()',62),
  ('public.kg_chart_user_ratings','ol1b_history_guard','learner_write_guard()',31),
  ('public.kg_chart_topic_completions','ol1b_history_gate','learner_write_gate()',62),
  ('public.kg_chart_topic_completions','ol1b_history_guard','learner_write_guard()',31),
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
   RAISE EXCEPTION 'Quiz history guard differs: %',e.trigger_name USING ERRCODE='55000';
  END IF;
 END LOOP;
 SELECT jsonb_agg(jsonb_build_array(a.grantor,a.grantee,a.privilege_type,a.is_grantable)
   ORDER BY a.grantor,a.grantee,a.privilege_type,a.is_grantable)
  INTO other_acl FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
  WHERE p.oid=addition;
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

  SELECT array_agg(p ORDER BY p) INTO expected
   FROM unnest(original||ARRAY[addition]) AS x(p);
  IF actual IS DISTINCT FROM expected THEN
   RAISE EXCEPTION 'Cards overlay requires the exact reviewed nine-RPC boundary' USING ERRCODE='42501';
  END IF;
  IF phase=0 THEN
   -- Alter only the two pinned prosrc values. Preserve every other pg_proc field.
   FOR e IN SELECT * FROM (VALUES
  ('kg_chart_ol1b_private.validate_grants(text[],jsonb,text[])','c3ada82207695ef84efe2e1e968a343d','16ce9e331da1ad88c52bfedb202c01a2',$before$  -- Restricted release: canonical Chart or Chart plus the existing word-quiz API.
  -- Draft selections use original_draft, not this managed validator.
  IF p_features IS DISTINCT FROM ARRAY['chart']::text[]
    AND p_features IS DISTINCT FROM ARRAY['chart','quiz.words']::text[] THEN
    RAISE EXCEPTION 'Restricted release requires Chart with optional word quiz' USING ERRCODE='22023'; END IF;$before$,$after$  -- Restricted release: canonical Chart with independent optional Cards and word quiz.
  -- Draft selections use original_draft, not this managed validator.
  IF p_features IS DISTINCT FROM ARRAY['chart']::text[]
    AND p_features IS DISTINCT FROM ARRAY['chart','quiz.words']::text[]
    AND p_features IS DISTINCT FROM ARRAY['cards','chart']::text[]
    AND p_features IS DISTINCT FROM ARRAY['cards','chart','quiz.words']::text[] THEN
    RAISE EXCEPTION 'Restricted release requires Chart with optional Cards and word quiz' USING ERRCODE='22023'; END IF;$after$),
  ('public.kg_chart_ol2_admin_lifecycle_state(uuid,text)','5d31c3ea02a6842ec309cb69e1f08106','e38ea8953cca83a63543743a22498bbe',$before$   AND features IN ('["chart"]'::jsonb,'["chart","quiz.words"]'::jsonb)$before$,$after$   AND features IN ('["chart"]'::jsonb,'["chart","quiz.words"]'::jsonb,'["cards","chart"]'::jsonb,'["cards","chart","quiz.words"]'::jsonb)$after$)
   ) AS x(signature,before_digest,after_digest,old_fragment,new_fragment) LOOP
    SELECT * INTO f FROM pg_proc WHERE oid=to_regprocedure(e.signature);
    before_attributes:=to_jsonb(f)-'prosrc';
    definition:=pg_get_functiondef(f.oid);
    IF md5(f.prosrc) IS DISTINCT FROM e.before_digest
     OR (length(f.prosrc)-length(replace(f.prosrc,e.old_fragment,'')))/length(e.old_fragment)<>1
     OR (length(definition)-length(replace(definition,f.prosrc,'')))/length(f.prosrc)<>1 THEN
      RAISE EXCEPTION 'Cards body patch target differs: %',e.signature USING ERRCODE='55000';
    END IF;
    new_body:=replace(f.prosrc,e.old_fragment,e.new_fragment);
    IF md5(new_body) IS DISTINCT FROM e.after_digest THEN
      RAISE EXCEPTION 'Cards patch digest differs: %',e.signature USING ERRCODE='55000';
    END IF;
    EXECUTE replace(definition,f.prosrc,new_body);
    SELECT * INTO f FROM pg_proc WHERE oid=to_regprocedure(e.signature);
    IF md5(f.prosrc) IS DISTINCT FROM e.after_digest OR (to_jsonb(f)-'prosrc') IS DISTINCT FROM before_attributes THEN
      RAISE EXCEPTION 'Cards patch changed execution attributes: %',e.signature USING ERRCODE='55000';
    END IF;
   END LOOP;
  END IF;
 END LOOP;
 SELECT jsonb_agg(jsonb_build_array(a.grantor,a.grantee,a.privilege_type,a.is_grantable)
   ORDER BY a.grantor,a.grantee,a.privilege_type,a.is_grantable)
  INTO after_acl FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
  WHERE p.oid=addition;
 IF after_acl IS DISTINCT FROM other_acl
 OR has_function_privilege(guest,addition,'EXECUTE WITH GRANT OPTION')
 OR (SELECT md5(prosrc) FROM pg_proc WHERE oid=addition)<>'830ecb4bb200b389484a0a94539cf147' THEN
  RAISE EXCEPTION 'Existing quiz ACL or body changed' USING ERRCODE='42501';
 END IF;
END $restricted_cards$;
