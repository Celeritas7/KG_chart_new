-- S3 regression against exact reviewed OL1B/OL2 production-shaped fixture.
-- Never run against a real project; all invented activation and writes roll back.
DO $$ BEGIN IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF; END $$;
BEGIN;
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
  r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
  PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',
    r->>'digest','fixture explicit review',(r->>'revision')::bigint,ARRAY['ja'],
    '[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart']);
END $$;
RESET ROLE;
CREATE TEMP TABLE s3_capture(payload jsonb, ack jsonb);
INSERT INTO s3_capture(payload) VALUES('[{"id":"73000000-0000-0000-0000-000000000001","language_code":"ja",
  "vocabulary_id":"20000000-0000-0000-0000-000000000001","reason":"pronunciation",
  "notes":"Original note","shown_devanagari":"शब्द","suggestion":"संशोधन"}]');
GRANT SELECT,UPDATE ON s3_capture TO authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SET LOCAL ROLE authenticated;
UPDATE s3_capture SET ack=public.kg_chart_ol1b_submit_flags(1,'71000000-0000-0000-0000-000000000091',payload);
DO $$ DECLARE p jsonb; BEGIN
  IF (SELECT count(*) FROM public.kg_chart_flags)<>0 THEN RAISE EXCEPTION 'Managed flag rows exposed'; END IF;
  SELECT payload INTO p FROM s3_capture;
  BEGIN PERFORM public.kg_chart_ol1b_submit_flags(1,'71000000-0000-0000-0000-000000000092',
    jsonb_set(jsonb_set(p,'{0,id}','"73000000-0000-0000-0000-000000000002"'),'{0,language_code}','"my"'));
    RAISE EXCEPTION 'Unassigned language accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.kg_chart_ol1b_submit_flags(1,'71000000-0000-0000-0000-000000000093',
    jsonb_set(p,'{0,status}','"resolved"'));
    RAISE EXCEPTION 'Client status accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
RESET ROLE;
CREATE TEMP TABLE s3_before AS SELECT to_jsonb(f) AS row FROM public.kg_chart_flags f WHERE f.id='73000000-0000-0000-0000-000000000001';
DO $$ BEGIN
 IF (SELECT row->>'status' FROM s3_before) IS DISTINCT FROM 'open' THEN RAISE EXCEPTION 'Original flag missing'; END IF;
END $$;
-- The existing legacy-admin moderation contract must retain the same row.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
UPDATE public.kg_chart_flags SET status='resolved',resolved_at='2026-12-01T02:00:00Z'
 WHERE id='73000000-0000-0000-0000-000000000001';
RESET ROLE;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.kg_chart_flags WHERE id='73000000-0000-0000-0000-000000000001'
   AND status='resolved' AND resolved_at='2026-12-01T02:00:00Z') THEN RAISE EXCEPTION 'Admin resolution not retained'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE old_ack jsonb; new_ack jsonb; p jsonb; BEGIN
 SELECT payload,ack INTO p,old_ack FROM s3_capture;
 new_ack:=public.kg_chart_ol1b_submit_flags(1,'71000000-0000-0000-0000-000000000091',p);
 IF new_ack IS DISTINCT FROM old_ack THEN RAISE EXCEPTION 'Retry did not ACK original event'; END IF;
 BEGIN PERFORM public.kg_chart_ol1b_submit_flags(1,'71000000-0000-0000-0000-000000000091',jsonb_set(p,'{0,notes}','"changed"'));
   RAISE EXCEPTION 'Changed retry accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.kg_chart_ol1b_submit_flags(1,'71000000-0000-0000-0000-000000000094',p);
   RAISE EXCEPTION 'Existing ID reused as new report'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 PERFORM public.kg_chart_ol1b_submit_flags(1,'71000000-0000-0000-0000-000000000095',
   jsonb_set(p,'{0,id}','"73000000-0000-0000-0000-000000000002"'));
 -- No SELECT/update access to either report, even if the current learner authored it.
 IF EXISTS(SELECT 1 FROM public.kg_chart_flags) THEN RAISE EXCEPTION 'Managed flag history exposed'; END IF;
 UPDATE public.kg_chart_flags SET status='open' WHERE id='73000000-0000-0000-0000-000000000001';
END $$;
RESET ROLE;
DO $$ DECLARE actual jsonb; original jsonb; BEGIN
 SELECT to_jsonb(f) INTO actual FROM public.kg_chart_flags f WHERE id='73000000-0000-0000-0000-000000000001';
 SELECT row INTO original FROM s3_before;
 IF actual->>'status' IS DISTINCT FROM 'resolved' OR actual->>'resolved_at' IS NULL
   OR (actual-ARRAY['status','resolved_at']) IS DISTINCT FROM (original-ARRAY['status','resolved_at'])
   OR (SELECT count(*) FROM public.kg_chart_flags WHERE id IN ('73000000-0000-0000-0000-000000000001','73000000-0000-0000-0000-000000000002'))<>2
   OR (SELECT count(*) FROM kg_chart_ol1b_private.save_receipts WHERE kind='flags' AND uid='10000000-0000-0000-0000-000000000002')<>2
 THEN RAISE EXCEPTION 'Resolved history or independent report/receipt changed'; END IF;
END $$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
SELECT 'OL2_S3_FLAG_HISTORY_SQL_PASS';
