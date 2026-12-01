-- Compare the exact installed OL1B schema and data before/after the overlay
-- and rolled-back tests. Only the three explicitly replaced functions and
-- four new read helpers/endpoints may differ. No real database or rows.
DO $$ BEGIN IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF; END $$;
CREATE TEMP VIEW ol2_tables AS SELECT c.oid,n.nspname,c.relname,c.relacl,c.relowner,c.relrowsecurity,c.relforcerowsecurity
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relkind='r' AND ((n.nspname='public' AND c.relname LIKE 'kg_chart_%')
     OR n.nspname IN ('kg_chart_ol1a_private','kg_chart_ol1b_private')
     OR (n.nspname='auth' AND c.relname='users'));
SELECT format('SELECT %L || md5(coalesce(string_agg(md5(to_jsonb(t)::text),'''' ORDER BY md5(to_jsonb(t)::text)),'''')) FROM %I.%I t;',
  nspname||'.'||relname||':',nspname,relname)
  FROM ol2_tables ORDER BY nspname,relname
\gexec
SELECT 'table-metadata:'||md5(jsonb_agg(to_jsonb(t) ORDER BY nspname,relname)::text) FROM ol2_tables t;
SELECT 'columns:'||md5(jsonb_agg(jsonb_build_array(t.nspname,t.relname,a.attname,format_type(a.atttypid,a.atttypmod),
 a.attnotnull,a.attacl,pg_get_expr(d.adbin,d.adrelid)) ORDER BY t.nspname,t.relname,a.attnum)::text)
 FROM ol2_tables t JOIN pg_attribute a ON a.attrelid=t.oid LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
 WHERE a.attnum>0 AND NOT a.attisdropped;
SELECT 'constraints:'||md5(jsonb_agg(jsonb_build_array(t.nspname,t.relname,k.conname,pg_get_constraintdef(k.oid),k.convalidated)
 ORDER BY t.nspname,t.relname,k.conname)::text) FROM ol2_tables t JOIN pg_constraint k ON k.conrelid=t.oid;
SELECT 'policies:'||md5(jsonb_agg(to_jsonb(p) ORDER BY p.schemaname,p.tablename,p.policyname)::text)
 FROM pg_policies p JOIN ol2_tables t ON t.nspname=p.schemaname AND t.relname=p.tablename;
SELECT 'triggers:'||md5(jsonb_agg(jsonb_build_array(t.nspname,t.relname,g.tgname,pg_get_triggerdef(g.oid),g.tgenabled)
 ORDER BY t.nspname,t.relname,g.tgname)::text) FROM ol2_tables t JOIN pg_trigger g ON g.tgrelid=t.oid WHERE NOT g.tgisinternal;
SELECT 'indexes:'||md5(jsonb_agg(jsonb_build_array(t.nspname,t.relname,pg_get_indexdef(i.indexrelid),i.indisvalid,i.indisready)
 ORDER BY t.nspname,t.relname,pg_get_indexdef(i.indexrelid))::text) FROM ol2_tables t JOIN pg_index i ON i.indrelid=t.oid;
SELECT 'unchanged-functions:'||md5(jsonb_agg(jsonb_build_array(n.nspname,p.proname,pg_get_functiondef(p.oid),p.proowner,p.proacl)
 ORDER BY n.nspname,p.proname,pg_get_function_identity_arguments(p.oid))::text)
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE ((n.nspname='public' AND p.proname LIKE 'kg_chart_%') OR n.nspname IN ('kg_chart_ol1a_private','kg_chart_ol1b_private','auth'))
 AND NOT ((n.nspname='public' AND p.proname IN ('kg_chart_my_private_lesson_visibility','kg_chart_ol2_my_chart_catalog','kg_chart_ol2_my_chart_topic'))
 OR (n.nspname='kg_chart_ol1b_private' AND p.proname IN ('can_topic','can_sentence','private_visibility_legacy','require_chart_reader')));
SELECT 'retained-signatures:'||md5(jsonb_agg(jsonb_build_array(n.nspname,p.oid::regprocedure::text,pg_get_function_result(p.oid),p.proowner,p.proacl)
 ORDER BY n.nspname,p.proname)::text) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE (n.nspname='public' AND p.proname='kg_chart_my_private_lesson_visibility')
 OR (n.nspname='kg_chart_ol1b_private' AND p.proname IN ('can_topic','can_sentence'));
SELECT 'sequences:'||md5(jsonb_agg(jsonb_build_array(c.relname,to_jsonb(s),c.relowner,c.relacl)
 ORDER BY c.relname)::text) FROM pg_sequence s JOIN pg_class c ON c.oid=s.seqrelid WHERE c.relname IN ('kg_chart_users_id_seq','kg_chart_progress_resets_id_seq');
