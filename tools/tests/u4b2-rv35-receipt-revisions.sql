-- RV3-5: final assembled disposable fixture only; never install on hosted SQL.
BEGIN;
DO $$ BEGIN
  IF current_database()<>'kg_u4b2_fixture' THEN RAISE EXCEPTION 'Disposable KG fixture required'; END IF;
END $$;

-- Preserve every original row, hash, receipt, version and timestamp.
-- A separate immutable fact is written ONLY when an actual new restricted
-- record/event is accepted, in the original transaction. No historical
-- backfill, no caller-writable capture, no use of today's profile as proof.
CREATE TABLE kg_u4b2b_test_private.rv35_captures (
  kind text NOT NULL CHECK(kind IN ('rating','flag','quiz')),
  owner_id uuid NOT NULL,
  event_id uuid NOT NULL,
  permission_revision bigint NOT NULL CHECK(permission_revision>0),
  PRIMARY KEY(kind,owner_id,event_id)
);
-- Rating event IDs were owner-scoped; flags and quizzes were globally unique
-- within their own family. Retain that uniqueness even if source rows vanish.
CREATE UNIQUE INDEX rv35_global_capture_id ON kg_u4b2b_test_private.rv35_captures(kind,event_id)
  WHERE kind IN ('flag','quiz');
ALTER TABLE kg_u4b2b_test_private.rv35_captures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE kg_u4b2b_test_private.rv35_captures FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER f3c_history_gate BEFORE INSERT OR UPDATE OR DELETE
  ON kg_u4b2b_test_private.rv35_captures FOR EACH STATEMENT
  EXECUTE FUNCTION kg_u4b2b_test_private.f3c_history_gate();
CREATE TRIGGER f3c_retain_receipt BEFORE UPDATE OR DELETE
  ON kg_u4b2b_test_private.rv35_captures FOR EACH ROW
  EXECUTE FUNCTION kg_u4b2b_test_private.f3b_immutable();
CREATE TRIGGER f3c_no_truncate BEFORE TRUNCATE ON kg_u4b2b_test_private.rv35_captures
  FOR EACH STATEMENT EXECUTE FUNCTION kg_u4b2b_test_private.f2d_no_truncate();

-- Only reached from existing, authorized definer operations with the
-- shared gate/profile lock and exact existing receipt checks. Distinguish
-- unknown/stale revision from an altered payload; neither can be rebased.
CREATE FUNCTION kg_u4b2b_test_private.rv35_require_capture(
  p_kind text,p_owner uuid,p_event uuid,p_revision bigint
) RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  IF p_owner IS NULL OR p_owner IS DISTINCT FROM auth.uid() OR
     NOT EXISTS (SELECT 1 FROM kg_u4b2b_test_private.rv35_captures c
       WHERE c.kind=p_kind AND c.owner_id=p_owner AND c.event_id=p_event
         AND c.permission_revision=p_revision) THEN
    RAISE EXCEPTION 'RV3-5 original receipt revision unknown or changed; retain original recovery'
      USING ERRCODE='40001';
  END IF;
END $$;
REVOKE ALL ON FUNCTION kg_u4b2b_test_private.rv35_require_capture(text,uuid,uuid,bigint)
  FROM PUBLIC,anon,authenticated,service_role;

-- Parent insertion is determined by the actual INSERT result, not by a
-- pre-insert existence guess. The full original operation must commit for
-- its capture to survive; failed answers/evidence roll back both together.
CREATE FUNCTION kg_u4b2b_test_private.rv35_quiz_capture(
  p_sid uuid,p_owner uuid,p_revision bigint,p_inserted boolean
) RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE q public.kg_chart_quiz_sessions%ROWTYPE;
  e kg_u4b2b_test_private.f2e2b_path_evidence%ROWTYPE;
  ids uuid[]; has_capture boolean; has_evidence boolean;
BEGIN
  IF p_owner IS NULL OR p_owner IS DISTINCT FROM auth.uid() OR p_revision IS NULL
     OR p_revision<1 OR p_inserted IS NULL THEN
    RAISE EXCEPTION 'RV3-5 invalid quiz capture identity' USING ERRCODE='42501';
  END IF;
  SELECT * INTO q FROM public.kg_chart_quiz_sessions
    WHERE id=p_sid AND user_id=p_owner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'RV3-5 unverified quiz parent' USING ERRCODE='42501'; END IF;
  IF p_inserted THEN
    INSERT INTO kg_u4b2b_test_private.rv35_captures(kind,owner_id,event_id,permission_revision)
      VALUES('quiz',p_owner,p_sid,p_revision);
    RETURN;
  END IF;

  SELECT EXISTS(SELECT 1 FROM kg_u4b2b_test_private.rv35_captures c
    WHERE c.kind='quiz' AND c.event_id=p_sid) INTO has_capture;
  IF has_capture THEN
    PERFORM kg_u4b2b_test_private.rv35_require_capture('quiz',p_owner,p_sid,p_revision);
  END IF;

  -- Older qualifying F2E2b word/recall evidence already recorded a real
  -- capture revision at new complete insertion. Reuse only that evidence,
  -- never manufacture a new capture. A summary, MCQ receipt alone, colour
  -- evidence without a revision or ordinary historical row is insufficient.
  SELECT * INTO e FROM kg_u4b2b_test_private.f2e2b_path_evidence WHERE session_id=p_sid;
  has_evidence:=FOUND;
  SELECT array_agg(a.id ORDER BY a.id) INTO ids
    FROM public.kg_chart_quiz_answers a WHERE a.session_id=p_sid;
  IF q.quiz_type<>'colour_phrase' AND
      (q.total_questions IS NULL OR q.total_questions<1 OR cardinality(ids) IS DISTINCT FROM q.total_questions) THEN
    RAISE EXCEPTION 'RV3-5 incomplete historical quiz held' USING ERRCODE='40001';
  END IF;
  IF has_evidence THEN
    IF e.owner_id IS DISTINCT FROM p_owner OR e.language_code IS DISTINCT FROM q.language_code
       OR e.quiz_type IS DISTINCT FROM q.quiz_type OR e.answer_ids IS DISTINCT FROM ids
       OR e.capture_revision IS DISTINCT FROM p_revision
       OR q.quiz_type NOT IN ('native_to_image','image_to_native','devanagari_to_image',
         'english_to_native','listen_to_image','listen_to_native','word_builder','type_word','typing_recall') THEN
      RAISE EXCEPTION 'RV3-5 historical quiz evidence mismatch' USING ERRCODE='40001';
    END IF;
    IF q.quiz_type IN ('native_to_image','image_to_native','devanagari_to_image',
         'english_to_native','listen_to_image','listen_to_native')
       AND NOT EXISTS (SELECT 1 FROM kg_u4b2b_test_private.f2d3c_mcq_receipts m
         WHERE m.session_id=p_sid AND m.user_id=p_owner AND m.language_code=q.language_code
           AND m.difficulty=q.difficulty AND m.answer_ids=ids) THEN
      RAISE EXCEPTION 'RV3-5 missing historical MCQ evidence' USING ERRCODE='40001';
    END IF;
  ELSIF NOT has_capture THEN
    RAISE EXCEPTION 'RV3-5 original quiz revision unknown; retain original recovery' USING ERRCODE='40001';
  END IF;
END $$;
REVOKE ALL ON FUNCTION kg_u4b2b_test_private.rv35_quiz_capture(uuid,uuid,bigint,boolean)
  FROM PUBLIC,anon,authenticated,service_role;

-- Original mutation implementations with only capture insertion/check seams.
CREATE OR REPLACE FUNCTION public.kg_chart_f2_save_restricted_session(
  p_expected_revision bigint,p_session_id uuid,p_language_code text,
  p_topic_id text,p_quiz_type text,p_total_questions int,p_correct_answers int,
  p_difficulty smallint,p_completed_at timestamptz,p_created_at timestamptz,
  p_quiz_level text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_mode text;
  v_revision bigint;
  v_saved uuid;
  inserted boolean;
BEGIN
  IF v_uid IS NULL OR public.kg_chart_is_allowed() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F2 unverified learner' USING ERRCODE='42501';
  END IF;
  SELECT lower(u.email) INTO v_email FROM auth.users u
    JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=v_uid AND u.email_confirmed_at IS NOT NULL AND k.role='operator';
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'F2 unverified operator' USING ERRCODE='42501';
  END IF;
  IF p_expected_revision IS NULL OR p_expected_revision < 1 THEN
    RAISE EXCEPTION 'F2 explicit revision required' USING ERRCODE='40001';
  END IF;
  -- This shares the same existing profile row that grant publication updates.
  -- At READ COMMITTED, subsequent statements observe the post-lock snapshot.
  -- At REPEATABLE READ PostgreSQL can reject a concurrently updated row.
  PERFORM kg_u4b2b_test_private.f2d_lock_shared();
  SELECT mode,revision INTO v_mode,v_revision FROM public.kg_chart_access_profiles
    WHERE email=v_email FOR SHARE;
  IF NOT FOUND OR v_mode IS DISTINCT FROM 'restricted' THEN
    RAISE EXCEPTION 'F2 existing restricted profile required' USING ERRCODE='42501';
  END IF;
  IF v_revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'F2 stale permission revision' USING ERRCODE='40001';
  END IF;
  IF p_session_id IS NULL OR p_created_at IS NULL OR p_total_questions IS NULL
     OR p_correct_answers IS NULL OR p_total_questions < 0
     OR p_correct_answers < 0 OR p_correct_answers > p_total_questions
     OR NOT isfinite(p_created_at)
     OR (p_completed_at IS NOT NULL AND NOT isfinite(p_completed_at))
     OR (p_quiz_level IS NOT NULL AND (p_quiz_type IS DISTINCT FROM 'type_word'
          OR p_quiz_level NOT IN ('copy','dev','memory'))) THEN
    RAISE EXCEPTION 'F2 invalid session payload' USING ERRCODE='22023';
  END IF;
  -- SECURITY DEFINER bypasses RLS: explicitly require all current session
  -- scope predicates and derive the owner from auth.uid(), never the payload.
  IF public.kg_chart_is_allowed() IS DISTINCT FROM true
     OR public.kg_chart_u3b2_can_quiz_session(p_language_code,p_topic_id,p_quiz_type) IS DISTINCT FROM true
     OR public.kg_chart_u3b3b1_can_private_session(p_language_code,p_topic_id) IS DISTINCT FROM true
     OR public.kg_chart_u3c2_can_sentence_session(p_language_code,p_topic_id,p_quiz_type) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F2 revoked session scope' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.kg_chart_quiz_sessions
    (id,user_id,language_code,topic_id,quiz_type,total_questions,correct_answers,difficulty,completed_at,created_at,quiz_level)
    VALUES (p_session_id,v_uid,p_language_code,p_topic_id,p_quiz_type,p_total_questions,p_correct_answers,p_difficulty,p_completed_at,p_created_at,p_quiz_level)
    ON CONFLICT(id) DO NOTHING RETURNING id INTO v_saved;
  inserted:=FOUND;
  IF NOT inserted THEN
    -- Exact immutable replay only; do not disclose a different owner's row.
    SELECT s.id INTO v_saved FROM public.kg_chart_quiz_sessions s
      WHERE s.id=p_session_id AND s.user_id=v_uid
        AND s.language_code IS NOT DISTINCT FROM p_language_code
        AND s.topic_id IS NOT DISTINCT FROM p_topic_id
        AND s.quiz_type IS NOT DISTINCT FROM p_quiz_type
        AND s.total_questions IS NOT DISTINCT FROM p_total_questions
        AND s.correct_answers IS NOT DISTINCT FROM p_correct_answers
        AND s.difficulty IS NOT DISTINCT FROM p_difficulty
        AND s.quiz_level IS NOT DISTINCT FROM p_quiz_level
        AND s.completed_at IS NOT DISTINCT FROM p_completed_at
        AND s.created_at IS NOT DISTINCT FROM p_created_at;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'F2 session identity conflict' USING ERRCODE='23505';
    END IF;
  END IF;
  PERFORM kg_u4b2b_test_private.rv35_quiz_capture(v_saved,v_uid,p_expected_revision,inserted);
  RETURN v_saved;
END $$;

CREATE OR REPLACE FUNCTION public.kg_chart_f2e2b_progress_internal(
  p_expected_revision bigint,p_event_id uuid,p_expected_version bigint,
  p_operation text,p_language_code text,p_vocabulary_id uuid,p_topic_id text,
  p_rating int,p_last_reviewed_at timestamptz,p_updated_at timestamptz,p_completed_at timestamptz
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog SET timezone='UTC'
AS $$
DECLARE
  v_uid uuid; v_kind text; v_target text; v_request jsonb; v_prior jsonb;
  v_version bigint; v_event_version bigint;
BEGIN
  v_kind := CASE p_operation WHEN 'rating_upsert' THEN 'rating'
    WHEN 'rating_delete' THEN 'rating' WHEN 'completion_upsert' THEN 'completion' END;
  -- Check current permission even on a previously recorded event.
  v_uid := kg_u4b2b_test_private.f2c_lock_scope(
    p_expected_revision,v_kind,p_language_code,p_vocabulary_id,p_topic_id);
  IF p_event_id IS NULL OR p_expected_version IS NULL OR p_expected_version < 0 THEN
    RAISE EXCEPTION 'F2C event ID and baseline version required' USING ERRCODE='22023';
  END IF;
  IF p_operation='rating_upsert' THEN
    IF p_rating IS NULL OR p_rating NOT BETWEEN 1 AND 5
       OR p_updated_at IS NULL OR NOT isfinite(p_updated_at)
       OR (p_last_reviewed_at IS NOT NULL AND NOT isfinite(p_last_reviewed_at))
       OR p_completed_at IS NOT NULL THEN
      RAISE EXCEPTION 'F2C invalid rating payload' USING ERRCODE='22023';
    END IF;
  ELSIF p_operation='rating_delete' THEN
    IF p_rating IS NOT NULL OR p_last_reviewed_at IS NOT NULL
       OR p_updated_at IS NOT NULL OR p_completed_at IS NOT NULL THEN
      RAISE EXCEPTION 'F2C invalid delete payload' USING ERRCODE='22023';
    END IF;
  ELSIF p_operation='completion_upsert' THEN
    IF p_completed_at IS NULL OR NOT isfinite(p_completed_at)
       OR p_rating IS NOT NULL OR p_last_reviewed_at IS NOT NULL OR p_updated_at IS NOT NULL THEN
      RAISE EXCEPTION 'F2C invalid completion payload' USING ERRCODE='22023';
    END IF;
  ELSE
    RAISE EXCEPTION 'F2C invalid operation' USING ERRCODE='22023';
  END IF;
  v_target := coalesce(p_vocabulary_id::text,p_topic_id);
  v_request := jsonb_build_object('operation',p_operation,'language_code',p_language_code,
    'target',v_target,'expected_version',p_expected_version,'rating',p_rating,
    'last_reviewed_at',p_last_reviewed_at,'updated_at',p_updated_at,'completed_at',p_completed_at);
  SELECT version INTO v_version FROM kg_u4b2b_test_private.f2c_versions
    WHERE owner_id=v_uid AND kind=v_kind AND language_code=p_language_code AND target=v_target;
  v_version := coalesce(v_version,0);
  SELECT request,event_version INTO v_prior,v_event_version
    FROM kg_u4b2b_test_private.f2c_receipts WHERE owner_id=v_uid AND event_id=p_event_id;
  IF FOUND THEN
    IF v_prior IS DISTINCT FROM v_request THEN
      RAISE EXCEPTION 'F2C event identity conflict' USING ERRCODE='23505';
    END IF;
    IF v_kind='rating' THEN
      PERFORM kg_u4b2b_test_private.rv35_require_capture('rating',v_uid,p_event_id,p_expected_revision);
    END IF;
    -- Historical ACK, not an assertion that its old value is still current.
    RETURN jsonb_build_object('event_id',p_event_id,'event_version',v_event_version,
      'current_version',v_version,'replayed',true);
  END IF;
  IF p_expected_version IS DISTINCT FROM v_version THEN
    RAISE EXCEPTION 'F2C stale progress baseline' USING ERRCODE='40001';
  END IF;
  -- The owner is always the verified auth.uid(), never a supplied user ID.
  IF p_operation='rating_upsert' THEN
    INSERT INTO public.kg_chart_user_ratings
      (user_id,vocabulary_id,language_code,rating,last_reviewed_at,updated_at)
    VALUES(v_uid,p_vocabulary_id,p_language_code,p_rating,p_last_reviewed_at,p_updated_at)
    ON CONFLICT(user_id,vocabulary_id,language_code) DO UPDATE
      SET rating=excluded.rating,last_reviewed_at=excluded.last_reviewed_at,updated_at=excluded.updated_at;
  ELSIF p_operation='rating_delete' THEN
    DELETE FROM public.kg_chart_user_ratings
      WHERE user_id=v_uid AND vocabulary_id=p_vocabulary_id AND language_code=p_language_code;
  ELSE
    INSERT INTO public.kg_chart_topic_completions(user_id,language_code,topic_id,completed_at)
    VALUES(v_uid,p_language_code,p_topic_id,p_completed_at)
    ON CONFLICT(user_id,language_code,topic_id) DO UPDATE SET completed_at=excluded.completed_at;
  END IF;
  v_event_version := v_version+1;
  INSERT INTO kg_u4b2b_test_private.f2c_versions(owner_id,kind,language_code,target,version)
    VALUES(v_uid,v_kind,p_language_code,v_target,v_event_version)
    ON CONFLICT(owner_id,kind,language_code,target) DO UPDATE SET version=excluded.version;
  INSERT INTO kg_u4b2b_test_private.f2c_receipts(owner_id,event_id,request,event_version)
    VALUES(v_uid,p_event_id,v_request,v_event_version);
  IF v_kind='rating' THEN
    INSERT INTO kg_u4b2b_test_private.rv35_captures(kind,owner_id,event_id,permission_revision)
      VALUES('rating',v_uid,p_event_id,p_expected_revision);
  END IF;
  RETURN jsonb_build_object('event_id',p_event_id,'event_version',v_event_version,
    'current_version',v_event_version,'replayed',false);
END $$;

CREATE OR REPLACE FUNCTION public.kg_chart_f2_submit_flags(
  p_expected_revision bigint,p_owner_id uuid,p_flags jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  uid uuid := auth.uid();
  email_id text;
  profile_mode text;
  rev bigint;
  item jsonb;
  f public.kg_chart_flags%ROWTYPE;
  previous public.kg_chart_flags%ROWTYPE;
  hash bytea;
  saved uuid;
  ids uuid[] := ARRAY[]::uuid[];
BEGIN
  IF uid IS NULL OR p_owner_id IS DISTINCT FROM uid
     OR public.kg_chart_is_allowed() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F2D3D1 wrong or unverified reporter' USING ERRCODE='42501';
  END IF;
  SELECT lower(u.email) INTO email_id FROM auth.users u
    JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=uid AND u.email_confirmed_at IS NOT NULL AND k.role='operator';
  IF email_id IS NULL THEN
    RAISE EXCEPTION 'F2D3D1 unverified operator' USING ERRCODE='42501';
  END IF;
  IF p_expected_revision IS NULL OR p_expected_revision<1 THEN
    RAISE EXCEPTION 'F2D3D1 revision required' USING ERRCODE='40001';
  END IF;
  IF jsonb_typeof(p_flags) IS DISTINCT FROM 'array'
     OR octet_length(p_flags::text)>262144 THEN
    RAISE EXCEPTION 'F2D3D1 malformed batch' USING ERRCODE='22023';
  END IF;
  IF jsonb_array_length(p_flags) NOT BETWEEN 1 AND 10 THEN
    RAISE EXCEPTION 'F2D3D1 invalid batch size' USING ERRCODE='22023';
  END IF;
  PERFORM kg_u4b2b_test_private.f2d_lock_shared();
  SELECT mode,revision INTO profile_mode,rev FROM public.kg_chart_access_profiles
    WHERE email=email_id FOR SHARE;
  IF NOT FOUND OR profile_mode IS DISTINCT FROM 'restricted'
     OR public.kg_chart_is_allowed() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F2D3D1 existing restricted profile required' USING ERRCODE='42501';
  END IF;
  IF rev IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'F2D3D1 stale permission revision' USING ERRCODE='40001';
  END IF;

  -- Sort by parsed UUID to use the same row/receipt lock order across
  -- overlapping batches, even when input order or UUID case differs.
  FOR item IN SELECT value FROM jsonb_array_elements(p_flags)
     ORDER BY (value->>'id')::uuid LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'F2D3D1 invalid flag object' USING ERRCODE='22023';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(item) k WHERE k NOT IN
       ('id','language_code','vocabulary_id','sentence_id','colour_phrase_id',
        'reason','notes','status','shown_devanagari','suggestion'))
       OR EXISTS (SELECT 1 FROM unnest(ARRAY['id','language_code','reason','status']) k
         WHERE jsonb_typeof(item->k) IS DISTINCT FROM 'string')
       OR EXISTS (SELECT 1 FROM jsonb_each(item) e
         WHERE jsonb_typeof(e.value) NOT IN ('string','null')) THEN
      RAISE EXCEPTION 'F2D3D1 invalid flag fields' USING ERRCODE='22023';
    END IF;
    SELECT * INTO f FROM jsonb_populate_record(NULL::public.kg_chart_flags,item);
    IF f.id IS NULL OR f.id=ANY(ids) OR f.status IS DISTINCT FROM 'open'
       OR f.language_code IS NULL OR btrim(f.language_code)='' OR length(f.language_code)>32
       OR ((f.vocabulary_id IS NOT NULL)::int+(f.sentence_id IS NOT NULL)::int+
           (f.colour_phrase_id IS NOT NULL)::int)<>1
       OR f.reason NOT IN ('pronunciation','wrong_word','missing_image','missing_translation','needs_review')
       OR (f.sentence_id IS NOT NULL AND f.reason='missing_image')
       OR (f.colour_phrase_id IS NOT NULL AND f.reason='missing_translation')
       OR (f.suggestion IS NOT NULL AND f.reason<>'pronunciation')
       OR octet_length(f.notes)>16384 OR octet_length(f.shown_devanagari)>8192
       OR octet_length(f.suggestion)>8192 THEN
      RAISE EXCEPTION 'F2D3D1 invalid report' USING ERRCODE='22023';
    END IF;
    IF public.kg_chart_u3b2_can_flag(f.language_code,f.vocabulary_id,f.sentence_id,f.colour_phrase_id) IS DISTINCT FROM true
       OR public.kg_chart_u3b3b1_can_private_flag(f.language_code,f.vocabulary_id,f.sentence_id,f.colour_phrase_id) IS DISTINCT FROM true
       OR (f.colour_phrase_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM public.kg_chart_colour_phrases c
         JOIN public.kg_chart_vocabulary_translations ct
           ON ct.vocabulary_id=c.colour_id AND ct.language_code=c.language_code
         JOIN public.kg_chart_vocabulary_translations nt
           ON nt.vocabulary_id=c.noun_id AND nt.language_code=c.language_code
         WHERE c.id=f.colour_phrase_id AND c.language_code=f.language_code
       )) THEN
      RAISE EXCEPTION 'F2D3D1 denied flag scope' USING ERRCODE='42501';
    END IF;

    -- Authoritative permission check precedes even an exact retry ACK.
    hash := kg_u4b2b_test_private.f2d3d1_flag_hash(f);
    INSERT INTO kg_u4b2b_test_private.f2d3d1_flag_receipts(flag_id,reporter_id,payload_hash)
      VALUES(f.id,uid,hash) ON CONFLICT(flag_id) DO NOTHING RETURNING flag_id INTO saved;
    IF FOUND THEN
      -- A historical flag without a receipt cannot be silently adopted.
      -- Its collision rolls back the whole new batch, including receipts.
      INSERT INTO public.kg_chart_flags(id,reporter_id,language_code,vocabulary_id,sentence_id,
         colour_phrase_id,reason,notes,shown_devanagari,suggestion,status)
        VALUES(f.id,uid,f.language_code,f.vocabulary_id,f.sentence_id,
          f.colour_phrase_id,f.reason,f.notes,f.shown_devanagari,f.suggestion,'open');
      INSERT INTO kg_u4b2b_test_private.rv35_captures(kind,owner_id,event_id,permission_revision)
        VALUES('flag',uid,f.id,p_expected_revision);
    ELSE
      IF NOT EXISTS (SELECT 1 FROM kg_u4b2b_test_private.f2d3d1_flag_receipts r
        WHERE r.flag_id=f.id AND r.reporter_id=uid AND r.payload_hash=hash) THEN
        RAISE EXCEPTION 'F2D3D1 report identity conflict' USING ERRCODE='23505';
      END IF;
      SELECT * INTO previous FROM public.kg_chart_flags x
        WHERE x.id=f.id AND x.reporter_id=uid FOR SHARE;
      IF NOT FOUND OR kg_u4b2b_test_private.f2d3d1_flag_hash(previous) IS DISTINCT FROM hash THEN
        RAISE EXCEPTION 'F2D3D1 unconfirmed historical report' USING ERRCODE='23505';
      END IF;
      PERFORM kg_u4b2b_test_private.rv35_require_capture('flag',uid,f.id,p_expected_revision);
      -- Deliberately do not reset a moderator's status or resolved_at.
    END IF;
    ids := array_append(ids,f.id);
  END LOOP;
  RETURN jsonb_build_object('flag_ids',to_jsonb(ids),'count',cardinality(ids),
    'expected_revision',p_expected_revision);
END $$;

CREATE OR REPLACE FUNCTION public.kg_chart_f2e2b_timed_internal(
  p_expected_revision bigint,p_session jsonb,p_answers jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog AS $$
DECLARE
  uid uuid := auth.uid();
  email_id text;
  profile_mode text;
  rev bigint;
  s public.kg_chart_quiz_sessions%ROWTYPE;
  a public.kg_chart_quiz_answers%ROWTYPE;
  item jsonb;
  saved uuid;
  inserted boolean;
  ids uuid[] := ARRAY[]::uuid[];
  tally integer := 0;
  actual_count integer;
  typing boolean;
BEGIN
  IF uid IS NULL OR public.kg_chart_is_allowed() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F2D3B1 unverified learner' USING ERRCODE='42501';
  END IF;
  SELECT lower(u.email) INTO email_id FROM auth.users u
    JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=uid AND u.email_confirmed_at IS NOT NULL AND k.role='operator';
  IF email_id IS NULL THEN
    RAISE EXCEPTION 'F2D3B1 unverified operator' USING ERRCODE='42501';
  END IF;
  IF p_expected_revision IS NULL OR p_expected_revision<1 THEN
    RAISE EXCEPTION 'F2D3B1 revision required' USING ERRCODE='40001';
  END IF;
  IF jsonb_typeof(p_session) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_answers) IS DISTINCT FROM 'array'
    OR octet_length(p_session::text)>8192 OR octet_length(p_answers::text)>2097152 THEN
    RAISE EXCEPTION 'F2D3B1 malformed payload' USING ERRCODE='22023';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_session) k WHERE k NOT IN
    ('id','user_id','language_code','topic_id','quiz_type','total_questions',
     'correct_answers','time_spent_seconds','created_at','completed_at'))
    OR EXISTS (SELECT 1 FROM unnest(ARRAY['id','user_id','language_code','quiz_type',
      'created_at','completed_at']) k WHERE jsonb_typeof(p_session->k) IS DISTINCT FROM 'string')
    OR EXISTS (SELECT 1 FROM unnest(ARRAY['total_questions','correct_answers',
      'time_spent_seconds']) k WHERE jsonb_typeof(p_session->k) IS DISTINCT FROM 'number'
      OR (p_session->>k) !~ '^(0|[1-9][0-9]*)$')
    OR (p_session ? 'topic_id' AND jsonb_typeof(p_session->'topic_id') NOT IN ('string','null')) THEN
    RAISE EXCEPTION 'F2D3B1 invalid session fields' USING ERRCODE='22023';
  END IF;
  SELECT * INTO s FROM jsonb_populate_record(NULL::public.kg_chart_quiz_sessions,p_session);
  IF s.user_id IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'F2D3B1 wrong owner' USING ERRCODE='42501';
  END IF;
  IF s.quiz_type NOT IN ('typing_copy','typing_recall','speak_lines','speak_paragraph')
    OR s.total_questions NOT BETWEEN 1 AND 500
    OR s.correct_answers NOT BETWEEN 0 AND s.total_questions
    OR jsonb_array_length(p_answers)<>s.total_questions
    OR s.time_spent_seconds<0 OR NOT isfinite(s.created_at) OR NOT isfinite(s.completed_at)
    OR s.completed_at<s.created_at THEN
    RAISE EXCEPTION 'F2D3B1 invalid timed session' USING ERRCODE='22023';
  END IF;
  typing := s.quiz_type IN ('typing_copy','typing_recall');
  -- Same shared authorization gate and profile-before-data lock order as F2A.
  PERFORM kg_u4b2b_test_private.f2d_lock_shared();
  SELECT mode,revision INTO profile_mode,rev FROM public.kg_chart_access_profiles
    WHERE email=email_id FOR SHARE;
  IF NOT FOUND OR profile_mode IS DISTINCT FROM 'restricted'
    OR public.kg_chart_is_allowed() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F2D3B1 existing restricted profile required' USING ERRCODE='42501';
  END IF;
  IF rev IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'F2D3B1 stale permission revision' USING ERRCODE='40001';
  END IF;
  IF public.kg_chart_u3b2_can_quiz_session(s.language_code,s.topic_id,s.quiz_type) IS DISTINCT FROM true
    OR public.kg_chart_u3b3b1_can_private_session(s.language_code,s.topic_id) IS DISTINCT FROM true
    OR public.kg_chart_u3c2_can_sentence_session(s.language_code,s.topic_id,s.quiz_type) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F2D3B1 denied session scope' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.kg_chart_quiz_sessions
    (id,user_id,language_code,topic_id,quiz_type,total_questions,correct_answers,
     created_at,completed_at,time_spent_seconds)
  VALUES(s.id,uid,s.language_code,s.topic_id,s.quiz_type,s.total_questions,s.correct_answers,
     s.created_at,s.completed_at,s.time_spent_seconds)
  ON CONFLICT(id) DO NOTHING;
  inserted:=FOUND;
  -- Exact immutable session replay. A historical unknown duration cannot
  -- silently become a new asserted duration. Lock before answer mutations.
  PERFORM 1 FROM public.kg_chart_quiz_sessions q WHERE q.id=s.id AND q.user_id=uid
    AND q.language_code=s.language_code AND q.topic_id IS NOT DISTINCT FROM s.topic_id
    AND q.quiz_type=s.quiz_type AND q.total_questions=s.total_questions
    AND q.correct_answers=s.correct_answers AND q.created_at=s.created_at
    AND q.completed_at=s.completed_at AND q.time_spent_seconds=s.time_spent_seconds
    AND q.difficulty IS NULL AND q.quiz_level IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'F2D3B1 session identity conflict' USING ERRCODE='23505';
  END IF;
  PERFORM kg_u4b2b_test_private.rv35_quiz_capture(s.id,uid,p_expected_revision,inserted);
  FOR item IN SELECT value FROM jsonb_array_elements(p_answers) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'F2D3B1 invalid answer object' USING ERRCODE='22023';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(item) k WHERE k NOT IN
        ('id','session_id','vocabulary_id','sentence_id','selected_vocabulary_id',
         'is_correct','answer_text','answered_at'))
      OR EXISTS (SELECT 1 FROM unnest(ARRAY['id','session_id','answered_at']) k
          WHERE jsonb_typeof(item->k) IS DISTINCT FROM 'string')
      OR jsonb_typeof(item->'is_correct') IS DISTINCT FROM 'boolean'
      OR EXISTS (SELECT 1 FROM jsonb_each(item) e WHERE e.key<>'is_correct'
          AND jsonb_typeof(e.value) NOT IN ('string','null')) THEN
      RAISE EXCEPTION 'F2D3B1 invalid answer fields' USING ERRCODE='22023';
    END IF;
    SELECT * INTO a FROM jsonb_populate_record(NULL::public.kg_chart_quiz_answers,item);
    IF a.session_id IS DISTINCT FROM s.id OR a.id=s.id OR a.id=ANY(ids)
      OR NOT isfinite(a.answered_at) THEN
      RAISE EXCEPTION 'F2D3B1 invalid answer identity' USING ERRCODE='22023';
    END IF;
    IF typing THEN
      -- Restricted typing is word-only in the actual learner UI. A completed
      -- word can have is_correct=false in copy mode (first attempt was wrong).
      IF a.vocabulary_id IS NULL OR a.sentence_id IS NOT NULL THEN
        RAISE EXCEPTION 'F2D3B1 restricted typing requires a word' USING ERRCODE='42501';
      END IF;
      IF (a.selected_vocabulary_id IS NOT NULL AND a.selected_vocabulary_id<>a.vocabulary_id::text)
         OR (a.is_correct AND a.selected_vocabulary_id IS NULL)
         OR (s.quiz_type='typing_recall' AND a.is_correct IS DISTINCT FROM
           (a.selected_vocabulary_id IS NOT NULL)) THEN
        RAISE EXCEPTION 'F2D3B1 inconsistent typing result' USING ERRCODE='22023';
      END IF;
      IF a.selected_vocabulary_id IS NOT NULL THEN tally := tally+1; END IF;
    ELSE
      IF a.sentence_id IS NULL OR a.vocabulary_id IS NOT NULL
         OR a.selected_vocabulary_id IS NOT NULL OR a.answer_text IS NOT NULL THEN
        RAISE EXCEPTION 'F2D3B1 invalid speaking result' USING ERRCODE='22023';
      END IF;
      IF a.is_correct THEN tally := tally+1; END IF;
      -- In topic-specific future requests bind every sentence to that topic.
      IF NOT EXISTS (
        SELECT 1 FROM public.kg_chart_sentences st
        JOIN public.kg_chart_sentence_group_topic_map m
          ON m.language_code=st.language_code AND m.group_name=st.group_name
        WHERE st.id=a.sentence_id AND st.language_code=s.language_code
          AND m.review_status='verified' AND m.reviewed_by IS NOT NULL
          AND m.reviewed_at IS NOT NULL AND m.evidence_sha256 IS NOT NULL
          AND (s.topic_id IS NULL OR m.topic_id=s.topic_id)
          AND public.kg_chart_u3c2_can_sentence_group(st.language_code,st.group_name) IS TRUE
      ) THEN
        RAISE EXCEPTION 'F2D3B1 denied speaking group' USING ERRCODE='42501';
      END IF;
    END IF;
    IF public.kg_chart_u3b2_can_answer(s.id,a.vocabulary_id,a.sentence_id) IS DISTINCT FROM true
      OR public.kg_chart_u3b3b1_can_private_answer(s.id,a.vocabulary_id,a.sentence_id) IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'F2D3B1 denied answer scope' USING ERRCODE='42501';
    END IF;
    ids := array_append(ids,a.id);
    INSERT INTO public.kg_chart_quiz_answers
      (id,session_id,vocabulary_id,sentence_id,selected_vocabulary_id,is_correct,
       answer_text,answered_at,created_at)
    VALUES(a.id,s.id,a.vocabulary_id,a.sentence_id,a.selected_vocabulary_id,a.is_correct,
      a.answer_text,a.answered_at,a.answered_at)
    ON CONFLICT(id) DO NOTHING RETURNING id INTO saved;
    IF NOT FOUND THEN
      PERFORM 1 FROM public.kg_chart_quiz_answers q
      WHERE q.id=a.id AND q.session_id=s.id
        AND q.vocabulary_id IS NOT DISTINCT FROM a.vocabulary_id
        AND q.sentence_id IS NOT DISTINCT FROM a.sentence_id
        AND q.selected_vocabulary_id IS NOT DISTINCT FROM a.selected_vocabulary_id
        AND q.is_correct=a.is_correct AND q.answer_text IS NOT DISTINCT FROM a.answer_text
        AND q.answered_at=a.answered_at AND q.completed_at IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'F2D3B1 answer identity conflict' USING ERRCODE='23505';
      END IF;
    END IF;
  END LOOP;
  SELECT count(*) INTO actual_count FROM public.kg_chart_quiz_answers WHERE session_id=s.id;
  IF tally<>s.correct_answers OR actual_count<>s.total_questions
    OR EXISTS (SELECT 1 FROM public.kg_chart_quiz_answers
      WHERE session_id=s.id AND NOT(id=ANY(ids))) THEN
    RAISE EXCEPTION 'F2D3B1 inconsistent score or answer set' USING ERRCODE='22023';
  END IF;
  RETURN jsonb_build_object('session_id',s.id,'answer_count',actual_count,
    'expected_revision',p_expected_revision,'time_spent_seconds',s.time_spent_seconds);
END $$;

CREATE OR REPLACE FUNCTION public.kg_chart_f2_save_colour_quiz(
  p_expected_revision bigint,p_session jsonb,p_mode text,p_questions jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE
  uid uuid := auth.uid();
  email_id text;
  profile_mode text;
  rev bigint;
  s public.kg_chart_quiz_sessions%ROWTYPE;
  item jsonb;
  phrase_id uuid;
  choice_id uuid;
  option_id uuid;
  options uuid[];
  seen uuid[] := ARRAY[]::uuid[];
  at_time timestamptz;
  correct_count int := 0;
  normalized jsonb := '[]'::jsonb;
  inserted uuid;
BEGIN
  IF uid IS NULL OR public.kg_chart_is_allowed() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F2D3B2 unverified learner' USING ERRCODE='42501';
  END IF;
  SELECT lower(u.email) INTO email_id FROM auth.users u
    JOIN public.kg_chart_users k ON k.email=lower(u.email)
    WHERE u.id=uid AND u.email_confirmed_at IS NOT NULL AND k.role='operator';
  IF email_id IS NULL THEN
    RAISE EXCEPTION 'F2D3B2 unverified operator' USING ERRCODE='42501';
  END IF;
  IF p_expected_revision IS NULL OR p_expected_revision<1 THEN
    RAISE EXCEPTION 'F2D3B2 revision required' USING ERRCODE='40001';
  END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('phrase_to_picture','listen_to_picture','picture_to_phrase')
    OR jsonb_typeof(p_session) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_questions) IS DISTINCT FROM 'array'
    OR octet_length(p_session::text)>8192 OR octet_length(p_questions::text)>2097152 THEN
    RAISE EXCEPTION 'F2D3B2 malformed payload' USING ERRCODE='22023';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_session) k WHERE k NOT IN
    ('id','user_id','language_code','topic_id','quiz_type','total_questions',
     'correct_answers','time_spent_seconds','created_at','completed_at'))
    OR EXISTS (SELECT 1 FROM unnest(ARRAY['id','user_id','language_code','quiz_type',
      'created_at','completed_at']) k WHERE jsonb_typeof(p_session->k) IS DISTINCT FROM 'string')
    OR EXISTS (SELECT 1 FROM unnest(ARRAY['total_questions','correct_answers',
      'time_spent_seconds']) k WHERE jsonb_typeof(p_session->k) IS DISTINCT FROM 'number'
      OR (p_session->>k) !~ '^(0|[1-9][0-9]*)$')
    OR (p_session ? 'topic_id' AND p_session->'topic_id' IS DISTINCT FROM 'null'::jsonb) THEN
    RAISE EXCEPTION 'F2D3B2 invalid session fields' USING ERRCODE='22023';
  END IF;
  SELECT * INTO s FROM jsonb_populate_record(NULL::public.kg_chart_quiz_sessions,p_session);
  IF s.user_id IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'F2D3B2 wrong owner' USING ERRCODE='42501';
  END IF;
  IF s.quiz_type IS DISTINCT FROM 'colour_phrase'
    OR s.total_questions NOT BETWEEN 1 AND 500
    OR s.correct_answers NOT BETWEEN 0 AND s.total_questions
    OR jsonb_array_length(p_questions)<>s.total_questions
    OR s.time_spent_seconds<0 OR NOT isfinite(s.created_at) OR NOT isfinite(s.completed_at)
    OR s.completed_at<s.created_at THEN
    RAISE EXCEPTION 'F2D3B2 invalid colour session' USING ERRCODE='22023';
  END IF;

  -- All permission-changing content/catalog/rule edits share this gate.
  -- Lock profile before any quiz records. Recheck even exact retries.
  PERFORM kg_u4b2b_test_private.f2d_lock_shared();
  SELECT mode,revision INTO profile_mode,rev FROM public.kg_chart_access_profiles
    WHERE email=email_id FOR SHARE;
  IF NOT FOUND OR profile_mode IS DISTINCT FROM 'restricted'
    OR public.kg_chart_is_allowed() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F2D3B2 existing restricted profile required' USING ERRCODE='42501';
  END IF;
  IF rev IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'F2D3B2 stale permission revision' USING ERRCODE='40001';
  END IF;
  IF public.kg_chart_u3b2_can_quiz_session(s.language_code,NULL,s.quiz_type) IS DISTINCT FROM true
    OR public.kg_chart_u3b3b1_can_private_session(s.language_code,NULL) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'F2D3B2 denied session scope' USING ERRCODE='42501';
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(p_questions) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'F2D3B2 invalid question' USING ERRCODE='22023';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(item) k WHERE k NOT IN
        ('phrase_id','selected_phrase_id','option_ids','answered_at'))
      OR EXISTS (SELECT 1 FROM unnest(ARRAY['phrase_id','selected_phrase_id','answered_at']) k
        WHERE jsonb_typeof(item->k) IS DISTINCT FROM 'string')
      OR jsonb_typeof(item->'option_ids') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'F2D3B2 invalid evidence fields' USING ERRCODE='22023';
    END IF;
    IF jsonb_array_length(item->'option_ids') NOT BETWEEN 1 AND 4
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(item->'option_ids') v
        WHERE jsonb_typeof(v) IS DISTINCT FROM 'string') THEN
      RAISE EXCEPTION 'F2D3B2 invalid option list' USING ERRCODE='22023';
    END IF;
    phrase_id := (item->>'phrase_id')::uuid;
    choice_id := (item->>'selected_phrase_id')::uuid;
    at_time := (item->>'answered_at')::timestamptz;
    SELECT array_agg(value::uuid ORDER BY ordinality) INTO options
      FROM jsonb_array_elements_text(item->'option_ids') WITH ORDINALITY;
    IF phrase_id=ANY(seen) OR NOT (phrase_id=ANY(options)) OR NOT (choice_id=ANY(options))
      OR cardinality(options)<>(SELECT count(DISTINCT x) FROM unnest(options) x)
      OR NOT isfinite(at_time) OR at_time<s.created_at OR at_time>s.completed_at THEN
      RAISE EXCEPTION 'F2D3B2 inconsistent question evidence' USING ERRCODE='22023';
    END IF;
    -- Verify the target, the selected phrase AND every claimed distractor.
    -- Both vocabulary topics/translations and old private rules must allow
    -- each current same-language phrase; existence alone is insufficient.
    FOREACH option_id IN ARRAY options LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.kg_chart_colour_phrases c
        WHERE c.id=option_id AND c.language_code=s.language_code
          AND nullif(btrim(c.native_text),'') IS NOT NULL
          AND EXISTS (SELECT 1 FROM public.kg_chart_vocabulary_translations vt
            WHERE vt.vocabulary_id=c.colour_id AND vt.language_code=s.language_code)
          AND EXISTS (SELECT 1 FROM public.kg_chart_vocabulary_translations vt
            WHERE vt.vocabulary_id=c.noun_id AND vt.language_code=s.language_code)
          AND public.kg_chart_u3b1_can_colour_phrase(c.language_code,c.colour_id,c.noun_id) IS TRUE
          AND public.kg_chart_u3b3a_private_colour(c.language_code,c.colour_id,c.noun_id) IS TRUE
      ) THEN
        RAISE EXCEPTION 'F2D3B2 denied phrase scope' USING ERRCODE='42501';
      END IF;
    END LOOP;
    seen := array_append(seen,phrase_id);
    IF phrase_id=choice_id THEN correct_count := correct_count+1; END IF;
    normalized := normalized || jsonb_build_array(jsonb_build_object(
      'phrase_id',phrase_id,'selected_phrase_id',choice_id,
      'option_ids',options,'answered_at',at_time));
  END LOOP;
  IF correct_count<>s.correct_answers THEN
    RAISE EXCEPTION 'F2D3B2 inconsistent derived score' USING ERRCODE='22023';
  END IF;

  -- Session and private evidence are atomic. A summary predating this
  -- candidate cannot acquire invented evidence even if all fields match.
  INSERT INTO public.kg_chart_quiz_sessions
    (id,user_id,language_code,topic_id,quiz_type,total_questions,correct_answers,
     created_at,completed_at,time_spent_seconds)
  VALUES(s.id,uid,s.language_code,NULL,s.quiz_type,s.total_questions,s.correct_answers,
     s.created_at,s.completed_at,s.time_spent_seconds)
  ON CONFLICT(id) DO NOTHING RETURNING id INTO inserted;
  PERFORM 1 FROM public.kg_chart_quiz_sessions q
    WHERE q.id=s.id AND q.user_id=uid AND q.language_code=s.language_code
      AND q.topic_id IS NULL AND q.quiz_type=s.quiz_type
      AND q.total_questions=s.total_questions AND q.correct_answers=s.correct_answers
      AND q.created_at=s.created_at AND q.completed_at=s.completed_at
      AND q.time_spent_seconds=s.time_spent_seconds
      AND q.difficulty IS NULL AND q.quiz_level IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'F2D3B2 session identity conflict' USING ERRCODE='23505';
  END IF;
  PERFORM kg_u4b2b_test_private.rv35_quiz_capture(s.id,uid,p_expected_revision,inserted IS NOT NULL);
  IF inserted IS NOT NULL THEN
    INSERT INTO kg_u4b2b_test_private.f2d3b2_colour_receipts(session_id,mode,questions)
      VALUES(s.id,p_mode,normalized);
  ELSIF NOT EXISTS (
    SELECT 1 FROM kg_u4b2b_test_private.f2d3b2_colour_receipts r
    WHERE r.session_id=s.id AND r.mode=p_mode AND r.questions=normalized
  ) THEN
    RAISE EXCEPTION 'F2D3B2 unknown or conflicting historical evidence' USING ERRCODE='23505';
  END IF;
  IF EXISTS (SELECT 1 FROM public.kg_chart_quiz_answers WHERE session_id=s.id) THEN
    RAISE EXCEPTION 'F2D3B2 unexpected ordinary answers' USING ERRCODE='23505';
  END IF;
  RETURN jsonb_build_object('session_id',s.id,'question_count',s.total_questions,
    'correct_answers',correct_count,'expected_revision',p_expected_revision,
    'time_spent_seconds',s.time_spent_seconds);
END $$;

-- Preserve the current review manifest and include all newly proved capture floors.
CREATE OR REPLACE FUNCTION kg_u4b2b_test_private.f3c_manifest(p_owner uuid,p_email text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE src record; part jsonb; sources jsonb:='{}'; mode_id text; rev bigint;
  floor_id bigint; partial_n bigint; blockers jsonb:='[]'; review jsonb; membership jsonb;
BEGIN
  FOR src IN SELECT * FROM (VALUES
      ('auth_identity','auth.users'::regclass,'x.id=$1 OR lower(x.email)=$2'),
      ('allowlist','public.kg_chart_users'::regclass,'x.email=$2'),
      ('anchor','kg_u4b2b_test_private.f3b_profile_anchor'::regclass,'x.email=$2'),
      ('binding','kg_u4b2b_test_private.f3a_enrollment'::regclass,'x.owner_id=$1 OR x.email=$2'),
      ('profile','public.kg_chart_access_profiles'::regclass,'x.email=$2'),
      ('access_audit','public.kg_chart_access_draft_audit'::regclass,'x.email=$2'),
      ('languages','public.kg_chart_access_languages'::regclass,'x.email=$2'),
      ('topics','public.kg_chart_access_topics'::regclass,'x.email=$2'),
      ('features','public.kg_chart_access_features'::regclass,'x.email=$2'),
      ('sessions','public.kg_chart_quiz_sessions'::regclass,'x.user_id=$1'),
      ('answers','public.kg_chart_quiz_answers'::regclass,'EXISTS(SELECT 1 FROM public.kg_chart_quiz_sessions q WHERE q.id=x.session_id AND q.user_id=$1)'),
      ('ratings','public.kg_chart_user_ratings'::regclass,'x.user_id=$1'),
      ('completions','public.kg_chart_topic_completions'::regclass,'x.user_id=$1'),
      ('levels','public.kg_chart_user_levels'::regclass,'x.email=$2'),
      ('unlocks','public.kg_chart_topic_unlocks'::regclass,'x.email=$2'),
      ('resets','public.kg_chart_progress_resets'::regclass,'x.email=$2'),
      ('flags','public.kg_chart_flags'::regclass,'x.reporter_id=$1'),
      ('attempts','public.kg_chart_pronunciation_attempts'::regclass,'x.user_id=$1'),
      ('prefs','public.kg_chart_user_prefs'::regclass,'x.user_id=$1'),
      ('versions','kg_u4b2b_test_private.f2c_versions'::regclass,'x.owner_id=$1'),
      ('progress_receipts','kg_u4b2b_test_private.f2c_receipts'::regclass,'x.owner_id=$1'),
      ('receipt_captures','kg_u4b2b_test_private.rv35_captures'::regclass,'x.owner_id=$1'),
      ('colour_receipts','kg_u4b2b_test_private.f2d3b2_colour_receipts'::regclass,'EXISTS(SELECT 1 FROM public.kg_chart_quiz_sessions q WHERE q.id=x.session_id AND q.user_id=$1)'),
      ('mcq_receipts','kg_u4b2b_test_private.f2d3c_mcq_receipts'::regclass,'x.user_id=$1 OR EXISTS(SELECT 1 FROM public.kg_chart_quiz_sessions q WHERE q.id=x.session_id AND q.user_id=$1)'),
      ('flag_receipts','kg_u4b2b_test_private.f2d3d1_flag_receipts'::regclass,'x.reporter_id=$1'),
      ('tickets','kg_u4b2b_test_private.f2d3d2_pronunciation_tickets'::regclass,'x.owner_id=$1 OR x.owner_email=$2'),
      ('pref_versions','kg_u4b2b_test_private.f2d3d3_pref_versions'::regclass,'x.owner_id=$1'),
      ('pref_receipts','kg_u4b2b_test_private.f2d3d3_pref_receipts'::regclass,'x.owner_id=$1'),
      ('path_evidence','kg_u4b2b_test_private.f2e2b_path_evidence'::regclass,'x.owner_id=$1 OR EXISTS(SELECT 1 FROM public.kg_chart_quiz_sessions q WHERE q.id=x.session_id AND q.user_id=$1)'),
      ('completion_events','kg_u4b2b_test_private.f2e2b_completion_events'::regclass,'x.owner_id=$1'),
      ('admin_events','kg_u4b2b_test_private.f2d3e2_admin_events'::regclass,'EXISTS(SELECT 1 FROM jsonb_array_elements(x.results) e WHERE e->>''owner_id''=$1::text)'),
      ('lifecycle','kg_u4b2b_test_private.f3b_lifecycle'::regclass,'x.owner_id=$1'),
      ('lifecycle_audit','kg_u4b2b_test_private.f3b_lifecycle_audit'::regclass,'x.owner_id=$1 OR x.email=$2')
  ) AS v(name,relation,predicate) LOOP
    EXECUTE format('SELECT jsonb_build_object(''count'',count(*),''digest'',encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text)::text,''[]''),''UTF8'')),''hex'')) FROM %s x WHERE %s',
      src.relation,src.predicate) INTO part USING p_owner,p_email;
    sources:=sources||jsonb_build_object(src.name,part);
  END LOOP;
  -- Private rules are email-keyed historical authorization, not account proof.
  membership:=kg_u4b2b_test_private.rv31_private_membership(p_email);
  sources:=sources||jsonb_build_object('private_memberships',membership-'valid');
  IF (membership->>'valid')::boolean IS DISTINCT FROM true THEN
    blockers:=blockers||jsonb_build_array('malformed_private_membership');
  END IF;
  SELECT mode,revision INTO mode_id,rev FROM public.kg_chart_access_profiles WHERE email=p_email;
  -- Revision floor includes only values actually recorded as permission
  -- revisions; independent record versions, sequence IDs and epochs are
  -- NOT permission revisions. Unknown capture revisions remain unknown.
  SELECT greatest(1,coalesce(rev,0),
    coalesce((SELECT max(revision) FROM public.kg_chart_access_draft_audit WHERE email=p_email),0),
    coalesce((SELECT max(revision) FROM kg_u4b2b_test_private.f2d3d2_pronunciation_tickets WHERE owner_id=p_owner),0),
    coalesce((SELECT max(permission_revision) FROM kg_u4b2b_test_private.f2d3d3_pref_receipts WHERE owner_id=p_owner),0),
    coalesce((SELECT max(permission_revision) FROM kg_u4b2b_test_private.rv35_captures WHERE owner_id=p_owner),0),
    coalesce((SELECT max(capture_revision) FROM kg_u4b2b_test_private.f2e2b_path_evidence WHERE owner_id=p_owner),0),
    coalesce((SELECT max(permission_revision) FROM kg_u4b2b_test_private.f2e2b_completion_events WHERE owner_id=p_owner),0),
    coalesce((SELECT max(greatest((e->>'previous_revision')::bigint,(e->>'permission_revision')::bigint))
      FROM kg_u4b2b_test_private.f2d3e2_admin_events a CROSS JOIN LATERAL jsonb_array_elements(a.results) e
      WHERE e->>'owner_id'=p_owner::text),0),
    coalesce((SELECT max(revision) FROM kg_u4b2b_test_private.f3b_lifecycle_audit WHERE owner_id=p_owner OR email=p_email),0))
    INTO floor_id;
  SELECT count(*) INTO partial_n FROM public.kg_chart_quiz_sessions q
    WHERE q.user_id=p_owner AND q.quiz_type<>'colour_phrase' AND q.total_questions>0
    AND (SELECT count(*) FROM public.kg_chart_quiz_answers a WHERE a.session_id=q.id)<>q.total_questions;
  IF EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2d3d2_pronunciation_tickets t
    WHERE (t.owner_id=p_owner OR t.owner_email=p_email)
      AND (t.owner_id IS DISTINCT FROM p_owner OR t.owner_email IS DISTINCT FROM p_email)) THEN
    blockers:=blockers||jsonb_build_array('conflicting_uid_email_ticket');
  END IF;
  IF EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2d3c_mcq_receipts m
      JOIN public.kg_chart_quiz_sessions q ON q.id=m.session_id
      WHERE (m.user_id=p_owner OR q.user_id=p_owner) AND m.user_id<>q.user_id)
    OR EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2e2b_path_evidence e
      JOIN public.kg_chart_quiz_sessions q ON q.id=e.session_id
      WHERE (e.owner_id=p_owner OR q.user_id=p_owner) AND e.owner_id<>q.user_id) THEN
    blockers:=blockers||jsonb_build_array('conflicting_quiz_owner');
  END IF;
  -- An absent or regressed version/tombstone cannot be invented from an
  -- arbitrary current row. Report it as a blocker, not an adoption.
  IF EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2c_receipts a
    LEFT JOIN kg_u4b2b_test_private.f2c_versions v ON v.owner_id=a.owner_id
      AND v.kind=CASE WHEN a.request->>'operation' IN ('rating_upsert','rating_delete') THEN 'rating'
                      WHEN a.request->>'operation'='completion_upsert' THEN 'completion' END
      AND v.language_code=a.request->>'language_code' AND v.target=a.request->>'target'
    WHERE a.owner_id=p_owner AND (v.version IS NULL OR v.version<a.event_version))
    OR EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2d3d3_pref_receipts a
      LEFT JOIN kg_u4b2b_test_private.f2d3d3_pref_versions v ON v.owner_id=a.owner_id
      WHERE a.owner_id=p_owner AND (v.version IS NULL OR v.version<a.event_version))
    OR EXISTS(SELECT 1 FROM kg_u4b2b_test_private.f2e2b_completion_events a
      LEFT JOIN kg_u4b2b_test_private.f2c_receipts c ON c.owner_id=a.owner_id AND c.event_id=a.event_id
      WHERE a.owner_id=p_owner AND (c.event_id IS NULL OR c.request->>'operation' IS DISTINCT FROM 'completion_upsert')) THEN
    blockers:=blockers||jsonb_build_array('incomplete_receipt_version_chain');
  END IF;
  review:=jsonb_build_object('owner_id',p_owner,'email',p_email,
    'prior_mode',coalesce(mode_id,'legacy_without_profile'),'prior_revision',coalesce(rev,0),
    'observed_revision_floor',floor_id,'partial_quiz_count',partial_n,'sources',sources,'blockers',blockers);
  RETURN review||jsonb_build_object('digest',encode(sha256(convert_to(review::text,'UTF8')),'hex'));
END $$;

-- Explicitly retain all public and internal execution boundaries. The
-- CREATE OR REPLACE statements do not replace or relax any existing RLS.
REVOKE ALL ON FUNCTION public.kg_chart_f2_save_restricted_session(bigint,uuid,text,text,text,int,int,smallint,timestamptz,timestamptz,text),
  public.kg_chart_f2e2b_progress_internal(bigint,uuid,bigint,text,text,uuid,text,int,timestamptz,timestamptz,timestamptz),
  public.kg_chart_f2e2b_timed_internal(bigint,jsonb,jsonb),kg_u4b2b_test_private.f3c_manifest(uuid,text)
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.kg_chart_f2_submit_flags(bigint,uuid,jsonb),
  public.kg_chart_f2_save_colour_quiz(bigint,jsonb,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_f2_submit_flags(bigint,uuid,jsonb),
  public.kg_chart_f2_save_colour_quiz(bigint,jsonb,text,jsonb) TO authenticated;
COMMIT;
