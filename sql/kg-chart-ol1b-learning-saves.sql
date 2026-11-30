-- OL-1B review candidate, module 3. Requires identity/lifecycle + source authorization.
-- No hosted execution or activation. No source columns/history are rewritten.
-- These online contracts deliberately do not mint completion, difficulty,
-- typing-best, pronunciation or colour evidence from a client-supplied score.
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('kg_chart_ol1b_install_v1'));

CREATE TABLE kg_chart_ol1b_private.write_intents (
  txid bigint NOT NULL, uid uuid NOT NULL, table_name text NOT NULL,
  PRIMARY KEY (txid,uid,table_name)
);
CREATE TABLE kg_chart_ol1b_private.save_receipts (
  uid uuid NOT NULL, kind text NOT NULL, event_id uuid NOT NULL,
  permission_revision bigint NOT NULL CHECK (permission_revision BETWEEN 1 AND 9007199254740990),
  payload jsonb NOT NULL, result jsonb NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(uid,kind,event_id)
);
CREATE TABLE kg_chart_ol1b_private.record_versions (
  uid uuid NOT NULL, record_key text NOT NULL,
  version bigint NOT NULL CHECK (version BETWEEN 1 AND 9007199254740990),
  PRIMARY KEY(uid,record_key)
);
ALTER TABLE kg_chart_ol1b_private.write_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE kg_chart_ol1b_private.save_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE kg_chart_ol1b_private.record_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON kg_chart_ol1b_private.write_intents,
  kg_chart_ol1b_private.save_receipts,kg_chart_ol1b_private.record_versions
  FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER ol1b_receipt_immutable BEFORE UPDATE OR DELETE ON kg_chart_ol1b_private.save_receipts
  FOR EACH ROW EXECUTE FUNCTION kg_chart_ol1b_private.immutable();
CREATE TRIGGER ol1b_receipt_no_truncate BEFORE TRUNCATE ON kg_chart_ol1b_private.save_receipts
  FOR EACH STATEMENT EXECUTE FUNCTION kg_chart_ol1b_private.immutable();

CREATE OR REPLACE FUNCTION kg_chart_ol1b_private.write_authorized(p_table text,p_owner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT p_owner IS NOT NULL AND EXISTS (
    SELECT 1 FROM kg_chart_ol1b_private.write_intents
    WHERE txid=txid_current() AND uid=p_owner AND table_name=p_table
  );
$$;

CREATE FUNCTION kg_chart_ol1b_private.check_object(p_value jsonb,p_required text[],p_optional text[])
RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
BEGIN
  IF jsonb_typeof(p_value) IS DISTINCT FROM 'object'
     OR NOT p_value ?& p_required
     OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_value) AS k
       WHERE NOT k=ANY(p_required||p_optional)) THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Malformed or unexpected payload fields';
  END IF;
END $$;

CREATE FUNCTION kg_chart_ol1b_private.check_types(p_value jsonb,p_strings text[],p_numbers text[],p_booleans text[])
RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE k text;
BEGIN
  FOREACH k IN ARRAY p_strings LOOP
    IF p_value ? k AND jsonb_typeof(p_value->k) NOT IN ('string','null') THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Text field has incorrect JSON type: '||k; END IF;
  END LOOP;
  FOREACH k IN ARRAY p_numbers LOOP
    IF p_value ? k AND jsonb_typeof(p_value->k) NOT IN ('number','null') THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Number field has incorrect JSON type: '||k; END IF;
  END LOOP;
  FOREACH k IN ARRAY p_booleans LOOP
    IF p_value ? k AND jsonb_typeof(p_value->k) NOT IN ('boolean','null') THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Boolean field has incorrect JSON type: '||k; END IF;
  END LOOP;
END $$;

CREATE FUNCTION kg_chart_ol1b_private.quiz_feature(p_type text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
  SELECT CASE
    WHEN p_type=ANY(ARRAY['native_to_image','image_to_native','devanagari_to_image',
      'english_to_native','listen_to_image','listen_to_native','word_builder','type_word']) THEN 'quiz.words'
    WHEN p_type=ANY(ARRAY['sentence_to_meaning','meaning_to_sentence','build_sentence']) THEN 'quiz.sentences'
    ELSE NULL END;
$$;

-- Session and all answers share one transaction and one immutable capture.
-- The caller's identity is derived; no owner or elevated actor parameter exists.
CREATE FUNCTION public.kg_chart_ol1b_save_quiz(p_expected_revision bigint,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  c jsonb; owner_id uuid; s public.kg_chart_quiz_sessions%ROWTYPE;
  a public.kg_chart_quiz_answers%ROWTYPE; item jsonb; answers jsonb:='[]';
  normalized jsonb; prior kg_chart_ol1b_private.save_receipts%ROWTYPE;
  result jsonb; feature text; correct_count integer:=0; source_topic text; selected_id uuid;
BEGIN
  c:=kg_chart_ol1b_private.lock_caller(p_expected_revision);
  IF c->>'mode' IS DISTINCT FROM 'restricted' THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Managed online save required';
  END IF;
  owner_id:=(c->>'uid')::uuid;
  PERFORM kg_chart_ol1b_private.check_object(p_payload,ARRAY['session','answers'],ARRAY[]::text[]);
  PERFORM kg_chart_ol1b_private.check_object(p_payload->'session',
    ARRAY['id','language_code','quiz_type','total_questions','correct_answers','created_at','completed_at'],
    ARRAY['topic_id','time_spent_seconds','difficulty']);
  PERFORM kg_chart_ol1b_private.check_types(p_payload->'session',
    ARRAY['id','language_code','topic_id','quiz_type','created_at','completed_at'],
    ARRAY['total_questions','correct_answers','time_spent_seconds','difficulty'],ARRAY[]::text[]);
  IF jsonb_typeof(p_payload->'answers') IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_payload->'answers') NOT BETWEEN 1 AND 500
     OR octet_length(p_payload::text)>1048576
     OR jsonb_typeof(p_payload->'session'->'total_questions') IS DISTINCT FROM 'number'
     OR jsonb_typeof(p_payload->'session'->'correct_answers') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Bounded quiz and complete answers required';
  END IF;
  s:=jsonb_populate_record(NULL::public.kg_chart_quiz_sessions,p_payload->'session');
  s.user_id:=owner_id;
  feature:=kg_chart_ol1b_private.quiz_feature(s.quiz_type);
  IF s.id IS NULL OR s.language_code IS NULL OR feature IS NULL
     OR s.total_questions<>jsonb_array_length(p_payload->'answers')
     OR s.correct_answers IS NULL OR s.correct_answers NOT BETWEEN 0 AND s.total_questions
     OR s.created_at IS NULL OR s.completed_at IS NULL
     OR NOT isfinite(s.created_at) OR NOT isfinite(s.completed_at) OR s.completed_at<s.created_at
     OR (s.difficulty IS NOT NULL AND s.difficulty NOT BETWEEN 1 AND 4)
     OR (s.time_spent_seconds IS NOT NULL AND s.time_spent_seconds NOT BETWEEN 0 AND 86400) THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid quiz metadata or unsupported evidence contract';
  END IF;
  IF kg_chart_ol1b_private.can_language(s.language_code) IS DISTINCT FROM true
     OR kg_chart_ol1b_private.can_feature(feature) IS DISTINCT FROM true
     OR (s.topic_id IS NOT NULL AND kg_chart_ol1b_private.can_topic(s.language_code,s.topic_id) IS DISTINCT FROM true) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Quiz scope is not authorized';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_payload->'answers') LOOP
    PERFORM kg_chart_ol1b_private.check_object(item,ARRAY['id','is_correct','created_at','answered_at'],
      ARRAY['vocabulary_id','sentence_id','user_answer_vocabulary_id','selected_vocabulary_id','answer_text','response_time_ms']);
    PERFORM kg_chart_ol1b_private.check_types(item,
      ARRAY['id','vocabulary_id','sentence_id','user_answer_vocabulary_id','selected_vocabulary_id','answer_text','created_at','answered_at'],
      ARRAY['response_time_ms'],ARRAY['is_correct']);
    IF jsonb_typeof(item->'is_correct') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Boolean answer required';
    END IF;
    a:=jsonb_populate_record(NULL::public.kg_chart_quiz_answers,item);
    a.session_id:=s.id;
    IF a.id IS NULL OR num_nonnulls(a.vocabulary_id,a.sentence_id)<>1
       OR a.created_at IS NULL OR a.answered_at IS NULL
       OR NOT isfinite(a.created_at) OR NOT isfinite(a.answered_at)
       OR a.answered_at<s.created_at OR a.answered_at>s.completed_at
       OR (a.response_time_ms IS NOT NULL AND a.response_time_ms NOT BETWEEN 0 AND 86400000)
       OR length(coalesce(a.selected_vocabulary_id,''))>512 OR length(coalesce(a.answer_text,''))>10000 THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid typed answer';
    END IF;
    IF feature='quiz.words' THEN
      IF a.vocabulary_id IS NULL OR kg_chart_ol1b_private.can_vocab(s.language_code,a.vocabulary_id) IS DISTINCT FROM true THEN
        RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Question content is not authorized';
      END IF;
      SELECT v.topic_id INTO source_topic FROM public.kg_chart_vocabulary v WHERE v.id=a.vocabulary_id;
      IF s.topic_id IS NOT NULL AND s.topic_id IS DISTINCT FROM source_topic THEN
        RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Question topic differs from session scope';
      END IF;
    ELSE
      IF a.sentence_id IS NULL OR a.user_answer_vocabulary_id IS NOT NULL
         OR kg_chart_ol1b_private.can_sentence(s.language_code,a.sentence_id) IS DISTINCT FROM true THEN
        RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Sentence question is not authorized';
      END IF;
    END IF;
    IF a.user_answer_vocabulary_id IS NOT NULL
       AND kg_chart_ol1b_private.can_vocab(s.language_code,a.user_answer_vocabulary_id) IS DISTINCT FROM true THEN
      RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Selected answer reference is not authorized';
    END IF;
    IF a.selected_vocabulary_id IS NOT NULL THEN
      -- Production stores this choice as text. This scoped contract accepts
      -- exact UUID references only; unsupported polymorphic sentinels stay held.
      BEGIN selected_id:=a.selected_vocabulary_id::uuid;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Selected answer must be a typed content UUID'; END;
      IF (feature='quiz.words' AND kg_chart_ol1b_private.can_vocab(s.language_code,selected_id) IS DISTINCT FROM true)
         OR (feature='quiz.sentences' AND kg_chart_ol1b_private.can_sentence(s.language_code,selected_id) IS DISTINCT FROM true)
         OR (a.user_answer_vocabulary_id IS NOT NULL AND a.user_answer_vocabulary_id<>selected_id) THEN
        RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Selected answer text conflicts with authorized content'; END IF;
    END IF;
    correct_count:=correct_count+CASE WHEN a.is_correct THEN 1 ELSE 0 END;
    answers:=answers||jsonb_build_array(to_jsonb(a));
  END LOOP;
  IF correct_count<>s.correct_answers OR
     (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(answers) x)<>s.total_questions THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Answer count, totals or identifiers conflict';
  END IF;
  SELECT jsonb_agg(x ORDER BY x->>'id') INTO answers FROM jsonb_array_elements(answers) x;
  normalized:=jsonb_build_object('session',to_jsonb(s),'answers',answers);
  PERFORM pg_advisory_xact_lock(hashtextextended('kg_ol1b_quiz:'||s.id::text,0));
  SELECT * INTO prior FROM kg_chart_ol1b_private.save_receipts
    WHERE uid=owner_id AND kind='quiz' AND event_id=s.id;
  IF FOUND THEN
    IF prior.permission_revision<>p_expected_revision OR prior.payload IS DISTINCT FROM normalized
       OR (SELECT to_jsonb(q) FROM public.kg_chart_quiz_sessions q WHERE q.id=s.id) IS DISTINCT FROM normalized->'session'
       OR (SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM public.kg_chart_quiz_answers q WHERE q.session_id=s.id) IS DISTINCT FROM answers THEN
      RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Quiz replay conflicts with original capture';
    END IF;
    RETURN prior.result;
  END IF;
  IF EXISTS(SELECT 1 FROM public.kg_chart_quiz_sessions WHERE id=s.id)
     OR EXISTS(SELECT 1 FROM public.kg_chart_quiz_answers q JOIN jsonb_array_elements(answers) x ON q.id=(x->>'id')::uuid) THEN
    RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Existing history has no matching accepted capture';
  END IF;
  INSERT INTO kg_chart_ol1b_private.write_intents VALUES
    (txid_current(),owner_id,'kg_chart_quiz_sessions'),(txid_current(),owner_id,'kg_chart_quiz_answers');
  INSERT INTO public.kg_chart_quiz_sessions SELECT (jsonb_populate_record(NULL::public.kg_chart_quiz_sessions,to_jsonb(s))).*;
  INSERT INTO public.kg_chart_quiz_answers SELECT * FROM jsonb_populate_recordset(NULL::public.kg_chart_quiz_answers,answers);
  DELETE FROM kg_chart_ol1b_private.write_intents WHERE txid=txid_current() AND uid=owner_id;
  result:=jsonb_build_object('contract',1,'session_id',s.id,'permission_revision',p_expected_revision,
    'answer_count',s.total_questions,'saved',true,'progression_evidence',false);
  INSERT INTO kg_chart_ol1b_private.save_receipts(uid,kind,event_id,permission_revision,payload,result)
    VALUES(owner_id,'quiz',s.id,p_expected_revision,normalized,result);
  RETURN result;
END $$;

-- Read an exact editable baseline. Audio never exposes/replaces typing_best,
-- which can contain history for languages outside the current assignment.
CREATE FUNCTION public.kg_chart_ol1b_progress_state(
  p_expected_revision bigint,p_kind text,p_language text,p_vocabulary uuid
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb; owner_id uuid; k text; v bigint; payload jsonb;
BEGIN
  c:=kg_chart_ol1b_private.lock_caller(p_expected_revision);
  IF c->>'mode' IS DISTINCT FROM 'restricted' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Managed online state required'; END IF;
  owner_id:=(c->>'uid')::uuid;
  IF p_kind='rating' THEN
    IF kg_chart_ol1b_private.can_vocab(p_language,p_vocabulary) IS DISTINCT FROM true
       OR kg_chart_ol1b_private.can_feature('progress') IS DISTINCT FROM true THEN
      RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Rating scope is not authorized'; END IF;
    k:='rating:'||p_language||':'||p_vocabulary::text;
    SELECT jsonb_build_object('rating',r.rating,'review_count',r.review_count,
      'last_reviewed_at',r.last_reviewed_at,'next_review_at',r.next_review_at)
      INTO payload FROM public.kg_chart_user_ratings r
      WHERE user_id=owner_id AND vocabulary_id=p_vocabulary AND language_code=p_language;
  ELSIF p_kind='audio' AND p_language IS NULL AND p_vocabulary IS NULL THEN
    k:='audio';
    SELECT jsonb_build_object('audio_voice',audio_voice,'audio_muted',audio_muted) INTO payload
      FROM public.kg_chart_user_prefs WHERE user_id=owner_id;
    payload:=coalesce(payload,'{"audio_voice":"f","audio_muted":false}'::jsonb);
  ELSE RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Unknown progress contract'; END IF;
  SELECT version INTO v FROM kg_chart_ol1b_private.record_versions WHERE uid=owner_id AND record_key=k;
  RETURN jsonb_build_object('contract',1,'permission_revision',p_expected_revision,'record_version',coalesce(v,0),'value',payload);
END $$;

-- Stable event + permission CAS + per-record CAS. Version tombstones survive
-- rating deletion; exact receipt replay precedes the record-version check.
CREATE FUNCTION public.kg_chart_ol1b_save_progress(
  p_expected_revision bigint,p_event_id uuid,p_expected_version bigint,
  p_kind text,p_language text,p_vocabulary uuid,p_value jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb; owner_id uuid; k text; v bigint; normalized jsonb; result jsonb;
  prior kg_chart_ol1b_private.save_receipts%ROWTYPE; rating_value integer;
BEGIN
  c:=kg_chart_ol1b_private.lock_caller(p_expected_revision);
  IF c->>'mode' IS DISTINCT FROM 'restricted' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Managed online save required'; END IF;
  owner_id:=(c->>'uid')::uuid;
  IF p_event_id IS NULL OR p_expected_version IS NULL OR p_expected_version NOT BETWEEN 0 AND 9007199254740989 THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Safe event and record revision required'; END IF;
  IF p_kind='rating' THEN
    IF kg_chart_ol1b_private.can_vocab(p_language,p_vocabulary) IS DISTINCT FROM true
       OR kg_chart_ol1b_private.can_feature('progress') IS DISTINCT FROM true THEN
      RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Rating scope is not authorized'; END IF;
    PERFORM kg_chart_ol1b_private.check_object(p_value,ARRAY['rating'],ARRAY[]::text[]);
    IF jsonb_typeof(p_value->'rating') NOT IN ('number','null') THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Integer or null rating required'; END IF;
    rating_value:=(p_value->>'rating')::integer;
    IF rating_value IS NOT NULL AND rating_value NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Rating outside range'; END IF;
    k:='rating:'||p_language||':'||p_vocabulary::text;
  ELSIF p_kind='audio' AND p_language IS NULL AND p_vocabulary IS NULL THEN
    PERFORM kg_chart_ol1b_private.check_object(p_value,ARRAY['audio_voice','audio_muted'],ARRAY[]::text[]);
    IF p_value->>'audio_voice' NOT IN ('f','m') OR jsonb_typeof(p_value->'audio_voice') IS DISTINCT FROM 'string'
       OR jsonb_typeof(p_value->'audio_muted') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid audio preferences'; END IF;
    k:='audio';
  ELSE RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Unknown progress contract'; END IF;
  normalized:=jsonb_build_object('record',k,'expected_version',p_expected_version,'value',p_value);
  PERFORM pg_advisory_xact_lock(hashtextextended('kg_ol1b_event:'||owner_id::text||':'||p_event_id::text,0));
  SELECT * INTO prior FROM kg_chart_ol1b_private.save_receipts WHERE uid=owner_id AND kind='progress' AND event_id=p_event_id;
  IF FOUND THEN
    IF prior.permission_revision<>p_expected_revision OR prior.payload IS DISTINCT FROM normalized THEN
      RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Progress replay conflicts with original capture'; END IF;
    RETURN prior.result;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('kg_ol1b_record:'||owner_id::text||':'||k,0));
  SELECT version INTO v FROM kg_chart_ol1b_private.record_versions WHERE uid=owner_id AND record_key=k FOR UPDATE;
  v:=coalesce(v,0);
  IF v<>p_expected_version THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Progress record revision changed'; END IF;
  INSERT INTO kg_chart_ol1b_private.write_intents VALUES(txid_current(),owner_id,
    CASE WHEN p_kind='rating' THEN 'kg_chart_user_ratings' ELSE 'kg_chart_user_prefs' END);
  IF p_kind='rating' THEN
    IF rating_value IS NULL THEN
      DELETE FROM public.kg_chart_user_ratings WHERE user_id=owner_id AND vocabulary_id=p_vocabulary AND language_code=p_language;
    ELSE
      INSERT INTO public.kg_chart_user_ratings(user_id,vocabulary_id,language_code,rating,review_count,last_reviewed_at)
        VALUES(owner_id,p_vocabulary,p_language,rating_value,1,clock_timestamp())
      ON CONFLICT(user_id,vocabulary_id,language_code) DO UPDATE SET
        rating=EXCLUDED.rating,review_count=coalesce(kg_chart_user_ratings.review_count,0)+1,
        last_reviewed_at=EXCLUDED.last_reviewed_at;
    END IF;
  ELSE
    INSERT INTO public.kg_chart_user_prefs(user_id,audio_voice,audio_muted)
      VALUES(owner_id,p_value->>'audio_voice',(p_value->>'audio_muted')::boolean)
    ON CONFLICT(user_id) DO UPDATE SET audio_voice=EXCLUDED.audio_voice,audio_muted=EXCLUDED.audio_muted;
  END IF;
  DELETE FROM kg_chart_ol1b_private.write_intents WHERE txid=txid_current() AND uid=owner_id;
  INSERT INTO kg_chart_ol1b_private.record_versions VALUES(owner_id,k,v+1)
    ON CONFLICT(uid,record_key) DO UPDATE SET version=EXCLUDED.version;
  result:=jsonb_build_object('contract',1,'event_id',p_event_id,'permission_revision',p_expected_revision,'record_version',v+1,'saved',true);
  INSERT INTO kg_chart_ol1b_private.save_receipts(uid,kind,event_id,permission_revision,payload,result)
    VALUES(owner_id,'progress',p_event_id,p_expected_revision,normalized,result);
  RETURN result;
END $$;

CREATE FUNCTION public.kg_chart_ol1b_submit_flags(p_expected_revision bigint,p_event_id uuid,p_flags jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb; owner_id uuid; item jsonb; f public.kg_chart_flags%ROWTYPE;
  normalized jsonb:='[]'; prior kg_chart_ol1b_private.save_receipts%ROWTYPE; result jsonb;
BEGIN
  c:=kg_chart_ol1b_private.lock_caller(p_expected_revision);
  IF c->>'mode' IS DISTINCT FROM 'restricted' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Managed online save required'; END IF;
  owner_id:=(c->>'uid')::uuid;
  IF p_event_id IS NULL OR jsonb_typeof(p_flags) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_flags) NOT BETWEEN 1 AND 100 OR octet_length(p_flags::text)>262144 THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Bounded flag event required'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_flags) LOOP
    PERFORM kg_chart_ol1b_private.check_object(item,ARRAY['id','language_code','reason'],
      ARRAY['vocabulary_id','sentence_id','colour_phrase_id','notes','shown_devanagari','suggestion']);
    PERFORM kg_chart_ol1b_private.check_types(item,
      ARRAY['id','language_code','reason','vocabulary_id','sentence_id','colour_phrase_id','notes','shown_devanagari','suggestion'],
      ARRAY[]::text[],ARRAY[]::text[]);
    f:=jsonb_populate_record(NULL::public.kg_chart_flags,item);
    IF f.id IS NULL OR f.language_code IS NULL OR num_nonnulls(f.vocabulary_id,f.sentence_id,f.colour_phrase_id)<>1
       OR f.reason IS NULL OR btrim(f.reason)='' OR length(f.reason)>100
       OR length(coalesce(f.notes,''))>10000 OR length(coalesce(f.suggestion,''))>10000
       OR length(coalesce(f.shown_devanagari,''))>10000 THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid flag record'; END IF;
    IF kg_chart_ol1b_private.can_language(f.language_code) IS DISTINCT FROM true
       OR (f.vocabulary_id IS NOT NULL AND kg_chart_ol1b_private.can_vocab(f.language_code,f.vocabulary_id) IS DISTINCT FROM true)
       OR (f.sentence_id IS NOT NULL AND kg_chart_ol1b_private.can_sentence(f.language_code,f.sentence_id) IS DISTINCT FROM true)
       OR (f.colour_phrase_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM public.kg_chart_colour_phrases cp WHERE cp.id=f.colour_phrase_id AND cp.language_code=f.language_code
           AND kg_chart_ol1b_private.can_feature('quiz.colours')
           AND kg_chart_ol1b_private.can_vocab(cp.language_code,cp.colour_id)
           AND kg_chart_ol1b_private.can_vocab(cp.language_code,cp.noun_id))) THEN
      RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Flag content is not authorized'; END IF;
    f.status:='open';
    -- Capture only deterministic client fields; server timestamp set on first save.
    normalized:=normalized||jsonb_build_array(to_jsonb(f)-'created_at'-'resolved_at');
  END LOOP;
  IF (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(normalized) x)<>jsonb_array_length(normalized) THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Duplicate flag identifiers'; END IF;
  SELECT jsonb_agg(x ORDER BY x->>'id') INTO normalized FROM jsonb_array_elements(normalized) x;
  PERFORM pg_advisory_xact_lock(hashtextextended('kg_ol1b_flags:'||owner_id::text||':'||p_event_id::text,0));
  SELECT * INTO prior FROM kg_chart_ol1b_private.save_receipts WHERE uid=owner_id AND kind='flags' AND event_id=p_event_id;
  IF FOUND THEN
    IF prior.permission_revision<>p_expected_revision OR prior.payload IS DISTINCT FROM normalized THEN
      RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Flag replay conflicts with original capture'; END IF;
    RETURN prior.result;
  END IF;
  IF EXISTS(SELECT 1 FROM public.kg_chart_flags q JOIN jsonb_array_elements(normalized) x ON q.id=(x->>'id')::uuid) THEN
    RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Existing flag has no matching accepted capture'; END IF;
  INSERT INTO kg_chart_ol1b_private.write_intents VALUES(txid_current(),owner_id,'kg_chart_flags');
  INSERT INTO public.kg_chart_flags(id,vocabulary_id,language_code,reason,notes,status,shown_devanagari,suggestion,sentence_id,colour_phrase_id)
    SELECT x.id,x.vocabulary_id,x.language_code,x.reason,x.notes,'open',x.shown_devanagari,x.suggestion,x.sentence_id,x.colour_phrase_id
    FROM jsonb_populate_recordset(NULL::public.kg_chart_flags,normalized) x;
  DELETE FROM kg_chart_ol1b_private.write_intents WHERE txid=txid_current() AND uid=owner_id;
  result:=jsonb_build_object('contract',1,'event_id',p_event_id,'permission_revision',p_expected_revision,'flag_count',jsonb_array_length(normalized),'saved',true);
  INSERT INTO kg_chart_ol1b_private.save_receipts(uid,kind,event_id,permission_revision,payload,result)
    VALUES(owner_id,'flags',p_event_id,p_expected_revision,normalized,result);
  RETURN result;
END $$;

REVOKE ALL ON FUNCTION kg_chart_ol1b_private.write_authorized(text,uuid),
  kg_chart_ol1b_private.check_object(jsonb,text[],text[]),kg_chart_ol1b_private.check_types(jsonb,text[],text[],text[]),
  kg_chart_ol1b_private.quiz_feature(text)
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.kg_chart_ol1b_save_quiz(bigint,jsonb),
  public.kg_chart_ol1b_progress_state(bigint,text,text,uuid),
  public.kg_chart_ol1b_save_progress(bigint,uuid,bigint,text,text,uuid,jsonb),
  public.kg_chart_ol1b_submit_flags(bigint,uuid,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_ol1b_save_quiz(bigint,jsonb),
  public.kg_chart_ol1b_progress_state(bigint,text,text,uuid),
  public.kg_chart_ol1b_save_progress(bigint,uuid,bigint,text,text,uuid,jsonb),
  public.kg_chart_ol1b_submit_flags(bigint,uuid,jsonb) TO authenticated;
-- Verify the assembled candidate's effective privileges, including grants
-- inherited through a role or supplied by pre-existing default privileges.
DO $acl$
DECLARE t record; f record; r text; permitted boolean;
BEGIN
  FOR t IN SELECT c.oid,c.relname,c.relrowsecurity FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='kg_chart_ol1b_private' AND c.relkind='r' LOOP
    IF NOT t.relrowsecurity THEN RAISE EXCEPTION 'Private table lacks RLS: %',t.relname; END IF;
    FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF has_table_privilege(r,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        OR has_any_column_privilege(r,t.oid,'SELECT,INSERT,UPDATE,REFERENCES') THEN
        RAISE EXCEPTION 'Inherited private access: % %',r,t.relname USING ERRCODE='42501'; END IF;
    END LOOP;
  END LOOP;
  FOR f IN SELECT p.oid,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='kg_chart_ol1b_private' LOOP
    FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      permitted:=r='authenticated' AND (f.proname IN ('caller','is_legacy','verified_admin') OR f.proname LIKE 'can_%');
      IF has_function_privilege(r,f.oid,'EXECUTE') IS DISTINCT FROM permitted THEN
        RAISE EXCEPTION 'Unexpected effective private function access: % %',r,f.proname USING ERRCODE='42501'; END IF;
    END LOOP;
  END LOOP;
END $acl$;
COMMIT;
