-- Disposable fixture only. All activation and media staging below roll back.
DO $$ BEGIN IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF; END $$;
BEGIN;
CREATE FUNCTION public.ol2_media_expect(p_sql text,p_state text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN IF SQLSTATE=p_state THEN RETURN; END IF; RAISE; END;
 RAISE EXCEPTION 'Unexpected successful request: %',p_sql;
END $$;
GRANT EXECUTE ON FUNCTION public.ol2_media_expect(text,text) TO authenticated,anon,service_role;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
SELECT public.ol2_media_expect('SELECT public.kg_chart_ol2_my_chart_media(1,''ja'',''food'',''20000000-0000-0000-0000-000000000001'',''image'',NULL)','42501');
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
 BEGIN
  PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',r->>'digest','fixture review',(r->>'revision')::bigint,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"}]',ARRAY['chart']);
  RAISE EXCEPTION 'Production activation constraint bypassed';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;
UPDATE public.kg_chart_vocabulary SET image_filename='fictional-rice.png' WHERE id='20000000-0000-0000-0000-000000000001';
INSERT INTO kg_chart_ol1b_private.online_chart_media(asset_id,word_id,language_code,topic_id,kind,voice,expected_source,mime_type)
VALUES
 ('e2000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','ja','food','image',NULL,'fictional-rice.png','image/png'),
 ('e2000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','ja','food','audio','f','Rice Japanese','audio/mpeg'),
 ('e2000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001','ja','food','audio','m','Rice Japanese','audio/mpeg'),
 ('e2000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000001','my','food','audio','f','Rice Burmese','audio/mpeg'),
 ('e2000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000003','my','friends','audio','f','Friend Burmese','audio/mpeg'),
 ('e2000000-0000-0000-0000-000000000006','20000000-0000-0000-0000-000000000004','ja','hidden','audio','f','Hidden Japanese','audio/mpeg'),
 ('e2000000-0000-0000-0000-000000000007','20000000-0000-0000-0000-000000000002','ja','food','audio','f','Old source text','audio/mpeg'),
 ('e2000000-0000-0000-0000-000000000008','20000000-0000-0000-0000-000000000001','ja','food','image',NULL,'fictional-rice.png','image/png');
SELECT public.ol2_media_expect('UPDATE kg_chart_ol1b_private.online_chart_media SET state=''verified'' WHERE asset_id=''e2000000-0000-0000-0000-000000000001''','23514');
UPDATE kg_chart_ol1b_private.online_chart_media SET state='verified',byte_size=11,sha256_hex=repeat('a',64),
 verified_at=now(),verification_receipt_sha256=repeat('b',64) WHERE asset_id NOT IN ('e2000000-0000-0000-0000-000000000003','e2000000-0000-0000-0000-000000000008');
SELECT public.ol2_media_expect('UPDATE kg_chart_ol1b_private.online_chart_media SET state=''verified'',byte_size=11,sha256_hex=repeat(''a'',64),verified_at=now(),verification_receipt_sha256=repeat(''b'',64) WHERE asset_id=''e2000000-0000-0000-0000-000000000008''','23505');
SELECT public.ol2_media_expect('UPDATE kg_chart_ol1b_private.online_chart_media SET expected_source=''repointed'' WHERE asset_id=''e2000000-0000-0000-0000-000000000002''','42501');
SELECT public.ol2_media_expect('DELETE FROM kg_chart_ol1b_private.online_chart_media','42501');
SELECT public.ol2_media_expect('TRUNCATE kg_chart_ol1b_private.online_chart_media','42501');
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
 PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',r->>'digest','fixture',(r->>'revision')::bigint,ARRAY['ja'],'[{"language_code":"ja","topic_id":"food"},{"language_code":"ja","topic_id":"hidden"}]',ARRAY['chart']);
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000003','burmese@example.invalid');
 PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000003','burmese@example.invalid',r->>'digest','fixture',(r->>'revision')::bigint,ARRAY['my'],'[{"language_code":"my","topic_id":"food"},{"language_code":"my","topic_id":"friends"}]',ARRAY['chart']);
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000009','race@example.invalid');
 PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000009','race@example.invalid',r->>'digest','fixture',(r->>'revision')::bigint,ARRAY['my'],'[{"language_code":"my","topic_id":"food"},{"language_code":"my","topic_id":"friends"}]',ARRAY['chart']);
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
DO $$ DECLARE r jsonb; rev bigint; w uuid:='20000000-0000-0000-0000-000000000001'; BEGIN
 rev:=(public.kg_chart_ol2_my_chart_catalog()->>'permission_revision')::bigint;
 r:=public.kg_chart_ol2_my_chart_media(rev,'ja','food',w,'image',NULL);
 IF r IS DISTINCT FROM jsonb_build_object('contract',1,'owner_id','10000000-0000-0000-0000-000000000002','permission_revision',rev,
  'word_id',w,'language_code','ja','topic_id','food','kind','image','voice',NULL,
  'asset_id','e2000000-0000-0000-0000-000000000001','mime_type','image/png','byte_size',11,'sha256_hex',repeat('a',64)) THEN RAISE EXCEPTION 'Wrong image projection %',r; END IF;
 r:=public.kg_chart_ol2_my_chart_media(rev,'ja','food',w,'audio','f');
 IF r->>'asset_id' IS DISTINCT FROM 'e2000000-0000-0000-0000-000000000002' OR r->>'voice' IS DISTINCT FROM 'f' THEN RAISE EXCEPTION 'Wrong audio'; END IF;
 IF public.kg_chart_ol2_my_chart_media(rev,'ja','food',w,'audio','m') IS NOT NULL
 OR public.kg_chart_ol2_my_chart_media(rev,'ja','food','20000000-0000-0000-0000-000000000002','audio','f') IS NOT NULL THEN RAISE EXCEPTION 'Staged/stale asset exposed'; END IF;
 PERFORM public.ol2_media_expect(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''my'',''food'',%L,''audio'',''f'')',rev,w),'42501');
 PERFORM public.ol2_media_expect(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''ja'',''food'',''20000000-0000-0000-0000-000000000004'',''audio'',''f'')',rev),'42501');
 PERFORM public.ol2_media_expect(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''ja'',''hidden'',''20000000-0000-0000-0000-000000000004'',''audio'',''f'')',rev),'42501');
 PERFORM public.ol2_media_expect(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''ja'',''food'',%L,''audio'',NULL)',rev,w),'22023');
 PERFORM public.ol2_media_expect(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''ja'',''food'',%L,''image'',''m'')',rev,w),'22023');
 PERFORM public.ol2_media_expect(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''ja'',''food'',%L,''image'',NULL)',rev-1,w),'40001');
 PERFORM public.ol2_media_expect('SELECT * FROM kg_chart_ol1b_private.online_chart_media','42501');
 PERFORM public.ol2_media_expect('UPDATE kg_chart_ol1b_private.online_chart_media SET state=''disabled''','42501');
 PERFORM set_config('ol2.media_rev',rev::text,true);
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
DO $$ DECLARE rev bigint; BEGIN
 rev:=(public.kg_chart_ol2_my_chart_catalog()->>'permission_revision')::bigint;
 IF public.kg_chart_ol2_my_chart_media(rev,'my','food','20000000-0000-0000-0000-000000000001','audio','f')->>'asset_id' IS DISTINCT FROM 'e2000000-0000-0000-0000-000000000004'
 OR public.kg_chart_ol2_my_chart_media(rev,'my','friends','20000000-0000-0000-0000-000000000003','audio','f')->>'asset_id' IS DISTINCT FROM 'e2000000-0000-0000-0000-000000000005'
 THEN RAISE EXCEPTION 'Wrong member media'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000009',true);
DO $$ DECLARE rev bigint; BEGIN
 rev:=(public.kg_chart_ol2_my_chart_catalog()->>'permission_revision')::bigint;
 PERFORM public.ol2_media_expect(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''my'',''friends'',''20000000-0000-0000-0000-000000000003'',''audio'',''f'')',rev),'42501');
END $$;
RESET ROLE;
UPDATE kg_chart_ol1b_private.online_chart_media SET state='disabled' WHERE asset_id='e2000000-0000-0000-0000-000000000001';
SELECT public.ol2_media_expect('UPDATE kg_chart_ol1b_private.online_chart_media SET state=''verified'' WHERE asset_id=''e2000000-0000-0000-0000-000000000001''','42501');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF public.kg_chart_ol2_my_chart_media(current_setting('ol2.media_rev')::bigint,'ja','food','20000000-0000-0000-0000-000000000001','image',NULL) IS NOT NULL
 THEN RAISE EXCEPTION 'Disabled media exposed'; END IF;
END $$;
RESET ROLE;
UPDATE public.kg_chart_vocabulary_translations SET native_text='Changed synthetic Japanese' WHERE vocabulary_id='20000000-0000-0000-0000-000000000001' AND language_code='ja';
SET LOCAL ROLE authenticated;
DO $$ DECLARE rev bigint; BEGIN
 rev:=(public.kg_chart_ol2_my_chart_catalog()->>'permission_revision')::bigint;
 PERFORM public.ol2_media_expect(format('SELECT public.kg_chart_ol2_my_chart_media(%s,''ja'',''food'',''20000000-0000-0000-0000-000000000001'',''audio'',''f'')',current_setting('ol2.media_rev')),'40001');
 IF public.kg_chart_ol2_my_chart_media(rev,'ja','food','20000000-0000-0000-0000-000000000001','audio','f') IS NOT NULL THEN RAISE EXCEPTION 'Stale source exposed'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
DO $$ BEGIN
 PERFORM public.kg_chart_ol1b_learner_lifecycle('10000000-0000-0000-0000-000000000003','burmese@example.invalid',(SELECT revision FROM public.kg_chart_access_profiles WHERE email='burmese@example.invalid'),'revoked');
 PERFORM public.kg_chart_ol1b_replace_grants('10000000-0000-0000-0000-000000000009','race@example.invalid',(SELECT revision FROM public.kg_chart_access_profiles WHERE email='race@example.invalid'),ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['quiz.sentences']);
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
SELECT public.ol2_media_expect('SELECT public.kg_chart_ol2_my_chart_media(1,''my'',''food'',''20000000-0000-0000-0000-000000000001'',''audio'',''f'')','42501');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000009',true);
SELECT public.ol2_media_expect('SELECT public.kg_chart_ol2_my_chart_media(1,''my'',''food'',''20000000-0000-0000-0000-000000000001'',''audio'',''f'')','42501');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT public.ol2_media_expect('SELECT public.kg_chart_ol2_my_chart_media(1,''ja'',''food'',''20000000-0000-0000-0000-000000000001'',''audio'',''f'')','42501');
SELECT public.ol2_media_expect('SELECT * FROM kg_chart_ol1b_private.online_chart_media','42501');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT public.ol2_media_expect('SELECT public.kg_chart_ol2_my_chart_media(1,''ja'',''food'',''20000000-0000-0000-0000-000000000001'',''audio'',''f'')','42501');
SELECT public.ol2_media_expect('SELECT * FROM kg_chart_ol1b_private.online_chart_media','42501');
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM public.kg_chart_ol2_my_chart_media(1,'ja','food','20000000-0000-0000-0000-000000000001','audio','f');
 RAISE EXCEPTION 'Old snapshot accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;
ROLLBACK;
SELECT 'OL2_MEDIA_SQL_PASS';
