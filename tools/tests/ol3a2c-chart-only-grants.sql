-- Disposable production-shaped fixture only. Synthetic activation is rolled back.
DO $$ BEGIN IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF; END $$;
BEGIN;
-- Fixture-only fingerprint of the complete permission/lifecycle state and legacy records.
CREATE FUNCTION public.ol3a2c_fingerprint() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t record; j jsonb; result jsonb:='{}';
BEGIN
 FOR t IN SELECT n.nspname,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relkind='r' AND ((n.nspname='public' AND c.relname LIKE 'kg_chart_%')
    OR n.nspname='kg_chart_ol1b_private' OR (n.nspname='auth' AND c.relname='users'))
  ORDER BY n.nspname,c.relname LOOP
  EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text),''[]'') FROM %I.%I r',t.nspname,t.relname) INTO j;
  result:=result||jsonb_build_object(t.nspname||'.'||t.relname,j);
 END LOOP;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.ol3a2c_fingerprint() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ol3a2c_fingerprint() TO authenticated;
CREATE FUNCTION public.ol3a2c_refuse(p_sql text,p_code text,p_message text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE old jsonb:=public.ol3a2c_fingerprint(); denied boolean:=false;
BEGIN
 BEGIN
  EXECUTE p_sql;
 EXCEPTION WHEN OTHERS THEN
  IF SQLSTATE IS DISTINCT FROM p_code OR (p_message IS NOT NULL AND SQLERRM IS DISTINCT FROM p_message) THEN RAISE; END IF;
  denied:=true;
 END;
 IF NOT denied OR public.ol3a2c_fingerprint() IS DISTINCT FROM old THEN
  RAISE EXCEPTION 'Refused operation succeeded or changed rows: %',p_sql;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.ol3a2c_refuse(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ol3a2c_refuse(text,text,text) TO authenticated;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
-- Existing broad legacy drafts remain editable, audited, and not server-enforced.
SELECT public.kg_chart_u2_save_access_draft('japanese@example.invalid',ARRAY['ja'],
 '[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart','progress','quiz.words','offline.pack'],0);
DO $$ DECLARE r jsonb; u uuid:='10000000-0000-0000-0000-000000000002'; e text:='japanese@example.invalid';
BEGIN
 r:=public.kg_chart_ol1b_review_learner(u,e);
 PERFORM public.ol3a2c_refuse(format('SELECT public.kg_chart_ol1b_publish_learner(%L,%L,%L,%L,%s,ARRAY[''ja''],%L,ARRAY[''chart''])',u,e,r->>'digest','fixture review',r->>'revision','[{"language_code":"ja","topic_id":"food"}]'),'23514');
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
DO $$ BEGIN
 IF public.kg_chart_u3_my_access_snapshot()->>'mode' IS DISTINCT FROM 'legacy'
 OR public.kg_chart_u3_my_access_snapshot()->>'server_enforced' IS DISTINCT FROM 'false'
 OR public.kg_chart_u3_my_access_snapshot()->'features' IS DISTINCT FROM 'null'::jsonb
 THEN RAISE EXCEPTION 'Legacy draft became enforced'; END IF;
END $$;
RESET ROLE;
CREATE TEMP TABLE legacy_audit AS SELECT * FROM public.kg_chart_access_draft_audit WHERE email='japanese@example.invalid';
CREATE TEMP TABLE original_history AS SELECT public.ol3a2c_fingerprint() AS data;
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $test$
DECLARE u uuid:='10000000-0000-0000-0000-000000000002'; e text:='japanese@example.invalid';
 topics text:='[{"language_code":"ja","topic_id":"food"}]'; other text:='[{"language_code":"my","topic_id":"food"}]';
 r jsonb; rev bigint; bad text; feature text; sql text;
 denied constant text:='OL3 minimum release requires Chart-only grants';
 bad_arrays text[]:=ARRAY['NULL::text[]','ARRAY[]::text[]','ARRAY[NULL]::text[]','ARRAY[''chart'',NULL]::text[]',
  'ARRAY[''chart'',''chart'']','ARRAY[[''chart'']]','''[0:0]={chart}''::text[]','ARRAY[''Chart'']','ARRAY[''chart '']'];
BEGIN
 -- Every held catalog feature, both alone and mixed with Chart. Future
 -- catalog/unknown keys, nulls, duplicates and unusual array shapes also fail.
 FOR feature IN SELECT feature_key FROM public.kg_chart_access_feature_catalog WHERE feature_key<>'chart' LOOP
  bad_arrays:=bad_arrays||ARRAY[format('ARRAY[%L]',feature),format('ARRAY[''chart'',%L]',feature)];
 END LOOP;
 bad_arrays:=bad_arrays||ARRAY['ARRAY[''future.feature'']','ARRAY[''chart'',''future.feature'']'];
 r:=public.kg_chart_ol1b_review_learner(u,e);
 rev:=(r->>'revision')::bigint;
 FOREACH bad IN ARRAY bad_arrays LOOP
  sql:=format('SELECT public.kg_chart_ol1b_publish_learner(%L,%L,%L,%L,%s,ARRAY[''ja''],%L,%s)',u,e,r->>'digest','fixture review',rev,topics,bad);
  PERFORM public.ol3a2c_refuse(sql,'22023',denied);
 END LOOP;
 PERFORM public.ol3a2c_refuse(format('SELECT public.kg_chart_ol1b_publish_learner(%L,%L,%L,%L,%s,ARRAY[''ja''],%L,ARRAY[''chart''])',u,e,r->>'digest','fixture review',rev-1,topics),'40001');
 r:=public.kg_chart_ol1b_publish_learner(u,e,r->>'digest','fixture review',rev,ARRAY['ja'],topics::jsonb,ARRAY['chart']);
 rev:=(r->>'revision')::bigint;
 IF r->>'state'<>'active' THEN RAISE EXCEPTION 'Chart adoption failed'; END IF;
 FOREACH bad IN ARRAY bad_arrays LOOP
  PERFORM public.ol3a2c_refuse(format('SELECT public.kg_chart_ol1b_replace_grants(%L,%L,%s,ARRAY[''my''],%L,%s)',u,e,rev,other,bad),'22023',denied);
 END LOOP;
 PERFORM public.ol3a2c_refuse(format('SELECT public.kg_chart_ol1b_replace_grants(%L,%L,%s,ARRAY[''ja''],%L,ARRAY[''chart''])',u,e,rev-1,topics),'40001');
 r:=public.kg_chart_ol1b_replace_grants(u,e,rev,ARRAY['my'],other::jsonb,ARRAY['chart']);
 rev:=(r->>'revision')::bigint;
 -- Close with null grants, then refuse all unsupported restore payloads
 -- from both disabled and revoked states, preserving admission and audits.
 FOREACH feature IN ARRAY ARRAY['disabled','revoked'] LOOP
  r:=public.kg_chart_ol1b_learner_lifecycle(u,e,rev,feature);
  rev:=(r->>'revision')::bigint;
  FOREACH bad IN ARRAY bad_arrays LOOP
   PERFORM public.ol3a2c_refuse(format('SELECT public.kg_chart_ol1b_learner_lifecycle(%L,%L,%s,''active'',ARRAY[''ja''],%L,%s)',u,e,rev,topics,bad),'22023',denied);
  END LOOP;
  PERFORM public.ol3a2c_refuse(format('SELECT public.kg_chart_ol1b_learner_lifecycle(%L,%L,%s,''active'',ARRAY[''ja''],%L,ARRAY[''chart''])',u,e,rev-1,topics),'40001');
  r:=public.kg_chart_ol1b_learner_lifecycle(u,e,rev,'active',ARRAY['ja'],topics::jsonb,ARRAY['chart']);
  rev:=(r->>'revision')::bigint;
  IF r->>'state'<>'active' THEN RAISE EXCEPTION 'Chart restore failed'; END IF;
 END LOOP;
 PERFORM public.ol3a2c_refuse(format('SELECT public.kg_chart_u2_save_access_draft(%L,ARRAY[''ja''],%L,ARRAY[''progress''],%s)',e,topics,rev),'42501');
 PERFORM public.ol3a2c_refuse('INSERT INTO public.kg_chart_access_features VALUES (''japanese@example.invalid'',''progress'')','42501');
 PERFORM public.ol3a2c_refuse('SELECT kg_chart_ol1b_private.validate_grants(ARRAY[''ja''],''[]'',ARRAY[''chart''])','42501');
END $test$;
RESET ROLE;
DO $$ DECLARE before jsonb; after jsonb; key text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM legacy_audit a JOIN public.kg_chart_access_draft_audit b ON a.id=b.id
     WHERE to_jsonb(a)=to_jsonb(b) AND b.snapshot->'features' @> '["progress","quiz.words","offline.pack"]')
 OR EXISTS(SELECT 1 FROM public.kg_chart_access_features f JOIN kg_chart_ol1b_private.learners l USING(email) WHERE f.feature_key<>'chart')
 OR EXISTS(SELECT 1 FROM public.kg_chart_access_draft_audit WHERE email='japanese@example.invalid' AND revision>1
     AND snapshot->'features' IS DISTINCT FROM '["chart"]'::jsonb)
 OR (SELECT count(*) FROM kg_chart_ol1b_private.lifecycle_audit WHERE email='japanese@example.invalid')<>5
 OR EXISTS(SELECT 1 FROM kg_chart_ol1b_private.operation_context)
 THEN RAISE EXCEPTION 'Legacy or managed audit/binding preservation failed'; END IF;
 SELECT data INTO before FROM original_history;
 after:=public.ol3a2c_fingerprint();
 FOREACH key IN ARRAY ARRAY['public.kg_chart_quiz_sessions','public.kg_chart_quiz_answers','public.kg_chart_user_ratings',
  'public.kg_chart_topic_completions','public.kg_chart_user_prefs','public.kg_chart_pronunciation_attempts','auth.users'] LOOP
  IF before->key IS DISTINCT FROM after->key THEN RAISE EXCEPTION 'History changed: %',key; END IF;
 END LOOP;
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF public.kg_chart_u3_my_access_snapshot()->'features' IS DISTINCT FROM '["chart"]'::jsonb
 OR public.kg_chart_u3_my_access_snapshot()->'languages' IS DISTINCT FROM '["ja"]'::jsonb
 THEN RAISE EXCEPTION 'Chart scope readback mismatch'; END IF;
END $$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
SELECT 'OL3A2C_GRANT_BOUNDARY_PASS';
