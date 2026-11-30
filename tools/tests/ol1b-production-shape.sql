-- OL-1B isolated production-shape extension; catalog observed read-only 2026-12-01 JST.
-- Load AFTER ol1a-production-shape.sql in a disposable PostgreSQL 17 database.
-- Never execute this fixture on a hosted project. No production rows are copied.
DO $$ BEGIN
  IF current_database() <> 'kg_ol1a_fixture'
     OR to_regclass('public.kg_chart_users') IS NULL THEN
    RAISE EXCEPTION 'OL-1A disposable fixture required';
  END IF;
END $$;
SET search_path = public, pg_catalog;
CREATE SEQUENCE public.kg_chart_progress_resets_id_seq AS bigint;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $function$
  select coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb
$function$;

CREATE TABLE public."kg_chart_colour_phrases" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "language_code" character varying NOT NULL,
  "colour_id" uuid NOT NULL,
  "noun_id" uuid NOT NULL,
  "native_text" text NOT NULL,
  "picture" text DEFAULT ''::text NOT NULL,
  "reviewed" boolean DEFAULT false NOT NULL,
  "notes" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "kg_chart_colour_phrases_language_code_colour_id_noun_id_key" UNIQUE (language_code, colour_id, noun_id),
  CONSTRAINT "kg_chart_colour_phrases_native_text_check" CHECK (length(TRIM(BOTH FROM native_text)) > 0),
  CONSTRAINT "kg_chart_colour_phrases_pkey" PRIMARY KEY (id)
);
ALTER TABLE public."kg_chart_colour_phrases" ENABLE ROW LEVEL SECURITY;
CREATE TABLE public."kg_chart_flags" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "vocabulary_id" uuid,
  "language_code" character varying,
  "reason" character varying NOT NULL,
  "notes" text,
  "status" character varying DEFAULT 'open'::character varying,
  "created_at" timestamp with time zone DEFAULT now(),
  "resolved_at" timestamp with time zone,
  "shown_devanagari" text,
  "suggestion" text,
  "sentence_id" uuid,
  "colour_phrase_id" uuid,
  CONSTRAINT "kg_chart_flags_pkey" PRIMARY KEY (id)
);
ALTER TABLE public."kg_chart_flags" ENABLE ROW LEVEL SECURITY;
CREATE TABLE public."kg_chart_progress_resets" (
  "id" bigint DEFAULT nextval('kg_chart_progress_resets_id_seq'::regclass) NOT NULL,
  "email" text,
  "language_code" text DEFAULT '*'::text NOT NULL,
  "reset_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "kg_chart_progress_resets_email_check" CHECK (email IS NULL OR email = lower(email)),
  CONSTRAINT "kg_chart_progress_resets_pkey" PRIMARY KEY (id)
);
ALTER TABLE public."kg_chart_progress_resets" ENABLE ROW LEVEL SECURITY;
CREATE TABLE public."kg_chart_pronunciation_attempts" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "language_code" text NOT NULL,
  "vocabulary_id" uuid,
  "sentence_id" uuid,
  "source" text DEFAULT 'word'::text NOT NULL,
  "reference_text" text NOT NULL,
  "score" smallint,
  "accuracy" smallint,
  "fluency" smallint,
  "completeness" smallint,
  "words" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "kg_chart_pron_one_item" CHECK (num_nonnulls(vocabulary_id, sentence_id) <= 1),
  CONSTRAINT "kg_chart_pronunciation_attempts_accuracy_check" CHECK (accuracy >= 0 AND accuracy <= 100),
  CONSTRAINT "kg_chart_pronunciation_attempts_completeness_check" CHECK (completeness >= 0 AND completeness <= 100),
  CONSTRAINT "kg_chart_pronunciation_attempts_fluency_check" CHECK (fluency >= 0 AND fluency <= 100),
  CONSTRAINT "kg_chart_pronunciation_attempts_pkey" PRIMARY KEY (id),
  CONSTRAINT "kg_chart_pronunciation_attempts_score_check" CHECK (score >= 0 AND score <= 100),
  CONSTRAINT "kg_chart_pronunciation_attempts_source_check" CHECK (source = ANY (ARRAY['word'::text, 'speak_lines'::text]))
);
ALTER TABLE public."kg_chart_pronunciation_attempts" ENABLE ROW LEVEL SECURITY;
CREATE TABLE public."kg_chart_quiz_answers" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "session_id" uuid,
  "vocabulary_id" uuid,
  "user_answer_vocabulary_id" uuid,
  "is_correct" boolean NOT NULL,
  "response_time_ms" integer,
  "created_at" timestamp with time zone DEFAULT now(),
  "selected_vocabulary_id" text,
  "answer_text" text,
  "answered_at" timestamp with time zone,
  "sentence_id" uuid,
  CONSTRAINT "kg_chart_quiz_answers_pkey" PRIMARY KEY (id)
);
ALTER TABLE public."kg_chart_quiz_answers" ENABLE ROW LEVEL SECURITY;
CREATE TABLE public."kg_chart_quiz_sessions" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid,
  "language_code" character varying(10),
  "topic_id" character varying(50),
  "quiz_type" character varying(50) NOT NULL,
  "total_questions" integer NOT NULL,
  "correct_answers" integer DEFAULT 0,
  "time_spent_seconds" integer,
  "completed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now(),
  "difficulty" smallint,
  CONSTRAINT "kg_chart_quiz_sessions_difficulty_check" CHECK (difficulty >= 1 AND difficulty <= 4),
  CONSTRAINT "kg_chart_quiz_sessions_pkey" PRIMARY KEY (id)
);
ALTER TABLE public."kg_chart_quiz_sessions" ENABLE ROW LEVEL SECURITY;
CREATE TABLE public."kg_chart_reviews" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid DEFAULT auth.uid() NOT NULL,
  "reviewer_email" text,
  "language_code" character varying NOT NULL,
  "item_type" text NOT NULL,
  "item_id" text NOT NULL,
  "field" text NOT NULL,
  "shown_text" text NOT NULL,
  "verdict" text NOT NULL,
  "suggestion" text,
  "comment" text,
  "status" text DEFAULT 'open'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "resolved_at" timestamp with time zone,
  CONSTRAINT "kg_chart_reviews_check" CHECK (verdict = 'ok'::text OR NULLIF(btrim(COALESCE(suggestion, ''::text)), ''::text) IS NOT NULL OR NULLIF(btrim(COALESCE(comment, ''::text)), ''::text) IS NOT NULL),
  CONSTRAINT "kg_chart_reviews_check1" CHECK ((verdict = 'ok'::text) = (status = 'ok'::text)),
  CONSTRAINT "kg_chart_reviews_field_check" CHECK (field = ANY (ARRAY['native_text'::text, 'title_native'::text, 'question_native'::text, 'meaning_text'::text])),
  CONSTRAINT "kg_chart_reviews_item_type_check" CHECK (item_type = ANY (ARRAY['word'::text, 'topic'::text, 'sentence'::text])),
  CONSTRAINT "kg_chart_reviews_pkey" PRIMARY KEY (id),
  CONSTRAINT "kg_chart_reviews_status_check" CHECK (status = ANY (ARRAY['ok'::text, 'open'::text, 'accepted'::text, 'rejected'::text])),
  CONSTRAINT "kg_chart_reviews_user_id_item_type_item_id_field_shown_text_key" UNIQUE (user_id, item_type, item_id, field, shown_text),
  CONSTRAINT "kg_chart_reviews_verdict_check" CHECK (verdict = ANY (ARRAY['ok'::text, 'fix'::text]))
);
ALTER TABLE public."kg_chart_reviews" ENABLE ROW LEVEL SECURITY;
CREATE TABLE public."kg_chart_sentences" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "language_code" text NOT NULL,
  "group_name" text,
  "native_text" text NOT NULL,
  "english_text" text NOT NULL,
  "notes" text,
  "sort_order" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "meaning_text" text,
  CONSTRAINT "kg_chart_sentences_pkey" PRIMARY KEY (id)
);
ALTER TABLE public."kg_chart_sentences" ENABLE ROW LEVEL SECURITY;
CREATE TABLE public."kg_chart_topic_completions" (
  "user_id" uuid NOT NULL,
  "language_code" text NOT NULL,
  "topic_id" text NOT NULL,
  "completed_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "kg_chart_topic_completions_pkey" PRIMARY KEY (user_id, language_code, topic_id)
);
ALTER TABLE public."kg_chart_topic_completions" ENABLE ROW LEVEL SECURITY;
CREATE TABLE public."kg_chart_topic_unlocks" (
  "email" text NOT NULL,
  "topic_id" text NOT NULL,
  "language_code" text DEFAULT '*'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "kg_chart_topic_unlocks_email_check" CHECK (email = lower(email)),
  CONSTRAINT "kg_chart_topic_unlocks_pkey" PRIMARY KEY (email, topic_id, language_code)
);
ALTER TABLE public."kg_chart_topic_unlocks" ENABLE ROW LEVEL SECURITY;
CREATE TABLE public."kg_chart_user_levels" (
  "email" text NOT NULL,
  "language_code" character varying NOT NULL,
  "level" smallint DEFAULT 1 NOT NULL,
  "unlocked" smallint DEFAULT 1 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "kg_chart_user_levels_check" CHECK (level <= unlocked),
  CONSTRAINT "kg_chart_user_levels_level_check" CHECK (level >= 1 AND level <= 4),
  CONSTRAINT "kg_chart_user_levels_pkey" PRIMARY KEY (email, language_code),
  CONSTRAINT "kg_chart_user_levels_unlocked_check" CHECK (unlocked >= 1 AND unlocked <= 4)
);
ALTER TABLE public."kg_chart_user_levels" ENABLE ROW LEVEL SECURITY;
CREATE TABLE public."kg_chart_user_prefs" (
  "user_id" uuid NOT NULL,
  "audio_voice" text DEFAULT 'f'::text NOT NULL,
  "audio_muted" boolean DEFAULT false NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "typing_best" jsonb DEFAULT '{}'::jsonb NOT NULL,
  CONSTRAINT "kg_chart_user_prefs_audio_voice_check" CHECK (audio_voice = ANY (ARRAY['m'::text, 'f'::text])),
  CONSTRAINT "kg_chart_user_prefs_pkey" PRIMARY KEY (user_id)
);
ALTER TABLE public."kg_chart_user_prefs" ENABLE ROW LEVEL SECURITY;
CREATE TABLE public."kg_chart_user_ratings" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid,
  "vocabulary_id" uuid,
  "language_code" character varying(10),
  "rating" integer,
  "review_count" integer DEFAULT 0,
  "last_reviewed_at" timestamp with time zone,
  "next_review_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now(),
  CONSTRAINT "kg_chart_user_ratings_pkey" PRIMARY KEY (id),
  CONSTRAINT "kg_chart_user_ratings_rating_check" CHECK (rating >= 1 AND rating <= 5),
  CONSTRAINT "kg_chart_user_ratings_user_id_vocabulary_id_language_code_key" UNIQUE (user_id, vocabulary_id, language_code)
);
ALTER TABLE public."kg_chart_user_ratings" ENABLE ROW LEVEL SECURITY;
CREATE TABLE public."kg_chart_vocabulary" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "topic_id" character varying(50),
  "english_text" character varying(200) NOT NULL,
  "image_filename" character varying(200),
  "extra_data" jsonb DEFAULT '{}'::jsonb,
  "sort_order" integer DEFAULT 0,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now(),
  CONSTRAINT "kg_chart_vocabulary_pkey" PRIMARY KEY (id)
);
ALTER TABLE public."kg_chart_vocabulary" ENABLE ROW LEVEL SECURITY;
CREATE TABLE public."kg_chart_vocabulary_translations" (
  "vocabulary_id" uuid NOT NULL,
  "language_code" character varying(10) NOT NULL,
  "native_text" text NOT NULL,
  "devanagari" text,
  "pronunciation" jsonb DEFAULT '{}'::jsonb,
  "audio_url" text,
  "notes" text,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now(),
  "pinyin" text,
  CONSTRAINT "kg_chart_vocabulary_translations_pkey" PRIMARY KEY (vocabulary_id, language_code)
);
ALTER TABLE public."kg_chart_vocabulary_translations" ENABLE ROW LEVEL SECURITY;

-- Foreign keys follow all relations so their original dependency order is immaterial.
ALTER TABLE public."kg_chart_colour_phrases" ADD CONSTRAINT "kg_chart_colour_phrases_colour_id_fkey" FOREIGN KEY (colour_id) REFERENCES kg_chart_vocabulary(id) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_colour_phrases" ADD CONSTRAINT "kg_chart_colour_phrases_language_code_fkey" FOREIGN KEY (language_code) REFERENCES kg_chart_languages(code) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_colour_phrases" ADD CONSTRAINT "kg_chart_colour_phrases_noun_id_fkey" FOREIGN KEY (noun_id) REFERENCES kg_chart_vocabulary(id) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_flags" ADD CONSTRAINT "kg_chart_flags_colour_phrase_id_fkey" FOREIGN KEY (colour_phrase_id) REFERENCES kg_chart_colour_phrases(id) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_flags" ADD CONSTRAINT "kg_chart_flags_sentence_id_fkey" FOREIGN KEY (sentence_id) REFERENCES kg_chart_sentences(id) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_flags" ADD CONSTRAINT "kg_chart_flags_vocabulary_id_fkey" FOREIGN KEY (vocabulary_id) REFERENCES kg_chart_vocabulary(id) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_pronunciation_attempts" ADD CONSTRAINT "kg_chart_pronunciation_attempts_sentence_id_fkey" FOREIGN KEY (sentence_id) REFERENCES kg_chart_sentences(id) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_pronunciation_attempts" ADD CONSTRAINT "kg_chart_pronunciation_attempts_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_pronunciation_attempts" ADD CONSTRAINT "kg_chart_pronunciation_attempts_vocabulary_id_fkey" FOREIGN KEY (vocabulary_id) REFERENCES kg_chart_vocabulary(id) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_quiz_answers" ADD CONSTRAINT "kg_chart_quiz_answers_sentence_id_fkey" FOREIGN KEY (sentence_id) REFERENCES kg_chart_sentences(id) ON DELETE SET NULL;
ALTER TABLE public."kg_chart_quiz_answers" ADD CONSTRAINT "kg_chart_quiz_answers_session_id_fkey" FOREIGN KEY (session_id) REFERENCES kg_chart_quiz_sessions(id) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_quiz_answers" ADD CONSTRAINT "kg_chart_quiz_answers_user_answer_vocabulary_id_fkey" FOREIGN KEY (user_answer_vocabulary_id) REFERENCES kg_chart_vocabulary(id);
ALTER TABLE public."kg_chart_quiz_answers" ADD CONSTRAINT "kg_chart_quiz_answers_vocabulary_id_fkey" FOREIGN KEY (vocabulary_id) REFERENCES kg_chart_vocabulary(id) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_quiz_sessions" ADD CONSTRAINT "kg_chart_quiz_sessions_language_code_fkey" FOREIGN KEY (language_code) REFERENCES kg_chart_languages(code);
ALTER TABLE public."kg_chart_quiz_sessions" ADD CONSTRAINT "kg_chart_quiz_sessions_topic_id_fkey" FOREIGN KEY (topic_id) REFERENCES kg_chart_topics(id);
ALTER TABLE public."kg_chart_quiz_sessions" ADD CONSTRAINT "kg_chart_quiz_sessions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_reviews" ADD CONSTRAINT "kg_chart_reviews_language_code_fkey" FOREIGN KEY (language_code) REFERENCES kg_chart_languages(code) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_reviews" ADD CONSTRAINT "kg_chart_reviews_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_sentences" ADD CONSTRAINT "kg_chart_sentences_language_code_fkey" FOREIGN KEY (language_code) REFERENCES kg_chart_languages(code) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_user_levels" ADD CONSTRAINT "kg_chart_user_levels_language_code_fkey" FOREIGN KEY (language_code) REFERENCES kg_chart_languages(code) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_user_ratings" ADD CONSTRAINT "kg_chart_user_ratings_language_code_fkey" FOREIGN KEY (language_code) REFERENCES kg_chart_languages(code) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_user_ratings" ADD CONSTRAINT "kg_chart_user_ratings_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_user_ratings" ADD CONSTRAINT "kg_chart_user_ratings_vocabulary_id_fkey" FOREIGN KEY (vocabulary_id) REFERENCES kg_chart_vocabulary(id) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_vocabulary" ADD CONSTRAINT "kg_chart_vocabulary_topic_id_fkey" FOREIGN KEY (topic_id) REFERENCES kg_chart_topics(id) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_vocabulary_translations" ADD CONSTRAINT "kg_chart_vocabulary_translations_language_code_fkey" FOREIGN KEY (language_code) REFERENCES kg_chart_languages(code) ON DELETE CASCADE;
ALTER TABLE public."kg_chart_vocabulary_translations" ADD CONSTRAINT "kg_chart_vocabulary_translations_vocabulary_id_fkey" FOREIGN KEY (vocabulary_id) REFERENCES kg_chart_vocabulary(id) ON DELETE CASCADE;
ALTER SEQUENCE public.kg_chart_progress_resets_id_seq OWNED BY public.kg_chart_progress_resets.id;

CREATE INDEX kg_chart_flags_colour_phrase_idx ON public.kg_chart_flags USING btree (colour_phrase_id) WHERE (colour_phrase_id IS NOT NULL);
CREATE INDEX kg_chart_flags_sentence_idx ON public.kg_chart_flags USING btree (sentence_id) WHERE (sentence_id IS NOT NULL);
CREATE INDEX kg_chart_pron_user_day_idx ON public.kg_chart_pronunciation_attempts USING btree (user_id, created_at DESC);
CREATE INDEX idx_kg_chart_quiz_answers_session ON public.kg_chart_quiz_answers USING btree (session_id);
CREATE INDEX idx_quiz_answers_session ON public.kg_chart_quiz_answers USING btree (session_id);
CREATE INDEX idx_kg_chart_quiz_sessions_user ON public.kg_chart_quiz_sessions USING btree (user_id);
CREATE INDEX idx_quiz_sessions_user ON public.kg_chart_quiz_sessions USING btree (user_id, language_code);
CREATE INDEX kg_chart_reviews_open_idx ON public.kg_chart_reviews USING btree (status) WHERE (status = 'open'::text);
CREATE INDEX kg_chart_sentences_lang_idx ON public.kg_chart_sentences USING btree (language_code, sort_order);
CREATE INDEX idx_kg_chart_user_ratings_user ON public.kg_chart_user_ratings USING btree (user_id);
CREATE INDEX idx_kg_chart_user_ratings_user_lang ON public.kg_chart_user_ratings USING btree (user_id, language_code);
CREATE INDEX idx_kg_chart_vocabulary_topic ON public.kg_chart_vocabulary USING btree (topic_id);
CREATE INDEX idx_kg_chart_vocab_trans_lang ON public.kg_chart_vocabulary_translations USING btree (language_code);
CREATE INDEX idx_kg_chart_vocab_trans_vocab ON public.kg_chart_vocabulary_translations USING btree (vocabulary_id);

-- Observed existing function definitions, only in this disposable fixture.
CREATE FUNCTION public.kg_chart_rule_int(p_rules jsonb, p_lang text, p_field text, p_default integer, p_lo integer, p_hi integer)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select least(greatest(coalesce(
    (select (v #>> '{}')::numeric from (select p_rules -> 'languages' -> p_lang -> 'level_up' -> p_field as v) x
      where jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric = trunc((v #>> '{}')::numeric)),
    (select (v #>> '{}')::numeric from (select p_rules -> 'level_up' -> p_field as v) x
      where jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric = trunc((v #>> '{}')::numeric)),
    p_default), p_lo), p_hi)::int
$function$;

CREATE FUNCTION public.kg_chart_review_langs()
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when public.kg_chart_is_admin()
    then coalesce((select array_agg(l.code::text order by l.sort_order) from public.kg_chart_languages l), '{}')
    else coalesce((select k.review_languages from auth.users u join public.kg_chart_users k on k.email = lower(u.email)
                   where u.id = auth.uid() and u.email_confirmed_at is not null), '{}')
  end;
$function$;

CREATE FUNCTION public.kg_chart_can_review(p_lang text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select p_lang = any (public.kg_chart_review_langs());
$function$;

CREATE FUNCTION public.kg_chart_reviews_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  new.reviewer_email := (select lower(u.email) from auth.users u where u.id = new.user_id);
  new.updated_at := now();
  return new;
end;
$function$;

CREATE FUNCTION public.kg_chart_user_levels_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if public.kg_chart_is_admin() or coalesce(current_setting('kg.level_up', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.unlocked := 1;
    new.level := 1;
  elsif new.unlocked is distinct from old.unlocked then
    new.unlocked := old.unlocked;
  end if;
  if new.level > new.unlocked then new.level := new.unlocked; end if;
  return new;
end $function$;

CREATE FUNCTION public.kg_chart_admin_user_emails()
 RETURNS TABLE(user_id uuid, email text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select u.id, lower(u.email)::text from auth.users u where public.kg_chart_is_admin();
$function$;

CREATE FUNCTION public.kg_chart_my_answers(p_lang text)
 RETURNS TABLE(vocabulary_id text, quiz_type text, is_correct boolean, answered_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select a.vocabulary_id::text, s.quiz_type, a.is_correct,
         coalesce(a.answered_at, s.completed_at, s.created_at)
  from public.kg_chart_quiz_answers a
  join public.kg_chart_quiz_sessions s on s.id = a.session_id
  where s.user_id = auth.uid()
    and s.language_code = p_lang
    and a.vocabulary_id is not null
    and public.kg_chart_is_allowed()
  order by 4, a.id;
$function$;

CREATE FUNCTION public.kg_chart_check_level_up(p_lang text)
 RETURNS smallint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_email text := lower(auth.jwt() ->> 'email');
  v_unlocked smallint;
  v_total int := 0;
  v_correct int := 0;
  v_rules jsonb;
  v_answers int;
  v_pct int;
  s record;
begin
  if auth.uid() is null or v_email is null or not public.kg_chart_is_allowed() then return null; end if;
  select value into v_rules from kg_chart_settings where key = 'unlock_rules';
  v_answers := public.kg_chart_rule_int(v_rules, p_lang, 'answers', 40, 10, 200);
  v_pct := public.kg_chart_rule_int(v_rules, p_lang, 'pct', 85, 50, 100);
  perform set_config('kg.level_up', 'on', true);
  insert into kg_chart_user_levels (email, language_code) values (v_email, p_lang) on conflict do nothing;
  select unlocked into v_unlocked from kg_chart_user_levels where email = v_email and language_code = p_lang for update;
  if v_unlocked >= 4 then return v_unlocked; end if;
  -- most recent quizzes at the highest unlocked level, until they cover v_answers answers (older results count as Easy)
  for s in
    select total_questions, correct_answers from kg_chart_quiz_sessions
    where user_id = auth.uid() and language_code = p_lang and coalesce(difficulty, 1) = v_unlocked
      and quiz_type in ('native_to_image', 'image_to_native', 'devanagari_to_image', 'english_to_native', 'listen_to_image', 'listen_to_native')
    order by created_at desc
  loop
    v_total := v_total + coalesce(s.total_questions, 0);
    v_correct := v_correct + coalesce(s.correct_answers, 0);
    exit when v_total >= v_answers;
  end loop;
  if v_total >= v_answers and v_correct * 100 >= v_pct * v_total then
    update kg_chart_user_levels set unlocked = unlocked + 1, updated_at = now()
    where email = v_email and language_code = p_lang;
    return v_unlocked + 1;
  end if;
  return v_unlocked;
end $function$;

CREATE FUNCTION public.kg_chart_accept_review(p_id uuid, p_text text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.kg_chart_reviews; t text := btrim(coalesce(p_text, '')); n int;
begin
  if not public.kg_chart_is_admin() then raise exception 'admins only'; end if;
  select * into r from public.kg_chart_reviews where id = p_id for update;
  if r.id is null then raise exception 'review not found'; end if;
  if r.status <> 'open' then raise exception 'this review is already %', r.status; end if;
  if t = '' then raise exception 'the new text is empty'; end if;
  if r.item_type = 'word' then
    update public.kg_chart_vocabulary_translations set native_text = t, updated_at = now()
      where vocabulary_id = r.item_id::uuid and language_code = r.language_code;
  elsif r.item_type = 'topic' and r.field = 'title_native' then
    update public.kg_chart_topic_translations set title_native = t, updated_at = now()
      where topic_id = r.item_id and language_code = r.language_code;
  elsif r.item_type = 'topic' and r.field = 'question_native' then
    update public.kg_chart_topic_translations set question_native = t, updated_at = now()
      where topic_id = r.item_id and language_code = r.language_code;
  elsif r.item_type = 'sentence' and r.field = 'native_text' then
    update public.kg_chart_sentences set native_text = t, updated_at = now() where id = r.item_id::uuid;
  elsif r.item_type = 'sentence' and r.field = 'meaning_text' then
    update public.kg_chart_sentences set meaning_text = t, updated_at = now() where id = r.item_id::uuid;
  else
    raise exception 'unknown item % / %', r.item_type, r.field;
  end if;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'the % no longer exists', r.item_type; end if;
  update public.kg_chart_reviews set status = 'accepted', suggestion = t, resolved_at = now() where id = p_id;
end;
$function$;

CREATE FUNCTION public.kg_chart_set_reviewer(p_email text, p_name text, p_languages text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare e text := lower(btrim(p_email));
begin
  if not public.kg_chart_is_admin() then raise exception 'admins only'; end if;
  if e is null or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'not an email address: %', p_email; end if;
  if coalesce(cardinality(p_languages), 0) = 0 then
    delete from public.kg_chart_users where email = e and role = 'reviewer';
    update public.kg_chart_users set review_languages = '{}' where email = e;
    return;
  end if;
  insert into public.kg_chart_users (email, role, name, review_languages)
  values (e, 'reviewer', nullif(btrim(p_name), ''), p_languages)
  on conflict (email) do update
    set review_languages = excluded.review_languages,
        name = coalesce(excluded.name, public.kg_chart_users.name);
end;
$function$;

CREATE POLICY "colour_phrases_admin" ON public."kg_chart_colour_phrases" AS PERMISSIVE FOR ALL TO PUBLIC USING (kg_chart_is_admin()) WITH CHECK (kg_chart_is_admin());
CREATE POLICY "colour_phrases_read" ON public."kg_chart_colour_phrases" AS PERMISSIVE FOR SELECT TO PUBLIC USING (kg_chart_is_allowed());
GRANT ALL ON TABLE public."kg_chart_colour_phrases" TO anon,authenticated,service_role;
CREATE POLICY "flags_admin_delete" ON public."kg_chart_flags" AS PERMISSIVE FOR DELETE TO "authenticated" USING (kg_chart_is_admin());
CREATE POLICY "flags_admin_update" ON public."kg_chart_flags" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (kg_chart_is_admin()) WITH CHECK (kg_chart_is_admin());
CREATE POLICY "flags_read" ON public."kg_chart_flags" AS PERMISSIVE FOR SELECT TO "authenticated" USING (kg_chart_is_allowed());
CREATE POLICY "flags_report" ON public."kg_chart_flags" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((((status)::text = 'open'::text) AND kg_chart_is_allowed()));
GRANT ALL ON TABLE public."kg_chart_flags" TO anon,authenticated,service_role;
CREATE POLICY "resets_admin" ON public."kg_chart_progress_resets" AS PERMISSIVE FOR ALL TO "authenticated" USING (kg_chart_is_admin()) WITH CHECK (kg_chart_is_admin());
CREATE POLICY "resets_read" ON public."kg_chart_progress_resets" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((kg_chart_is_admin() OR (email IS NULL) OR (email = lower((auth.jwt() ->> 'email'::text)))));
GRANT ALL ON TABLE public."kg_chart_progress_resets" TO anon,authenticated,service_role;
CREATE POLICY "pron_admin_delete" ON public."kg_chart_pronunciation_attempts" AS PERMISSIVE FOR DELETE TO "authenticated" USING (kg_chart_is_admin());
CREATE POLICY "pron_read_own" ON public."kg_chart_pronunciation_attempts" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((user_id = auth.uid()) OR kg_chart_is_admin()));
GRANT ALL ON TABLE public."kg_chart_pronunciation_attempts" TO anon,authenticated,service_role;
CREATE POLICY "answers_insert" ON public."kg_chart_quiz_answers" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((kg_chart_is_allowed() AND (EXISTS ( SELECT 1
   FROM kg_chart_quiz_sessions s
  WHERE ((s.id = kg_chart_quiz_answers.session_id) AND (s.user_id = auth.uid()))))));
CREATE POLICY "answers_read" ON public."kg_chart_quiz_answers" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((kg_chart_is_admin() OR (EXISTS ( SELECT 1
   FROM kg_chart_quiz_sessions s
  WHERE ((s.id = kg_chart_quiz_answers.session_id) AND (s.user_id = auth.uid()))))));
GRANT ALL ON TABLE public."kg_chart_quiz_answers" TO anon,authenticated,service_role;
CREATE POLICY "sessions_insert" ON public."kg_chart_quiz_sessions" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((user_id = auth.uid()) AND kg_chart_is_allowed()));
CREATE POLICY "sessions_read" ON public."kg_chart_quiz_sessions" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((user_id = auth.uid()) OR kg_chart_is_admin()));
GRANT ALL ON TABLE public."kg_chart_quiz_sessions" TO anon,authenticated,service_role;
CREATE TRIGGER kg_chart_reviews_stamp BEFORE INSERT OR UPDATE ON kg_chart_reviews FOR EACH ROW EXECUTE FUNCTION kg_chart_reviews_stamp();
CREATE POLICY "reviews_admin_update" ON public."kg_chart_reviews" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (kg_chart_is_admin()) WITH CHECK (kg_chart_is_admin());
CREATE POLICY "reviews_delete" ON public."kg_chart_reviews" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((((user_id = auth.uid()) AND (status = ANY (ARRAY['ok'::text, 'open'::text]))) OR kg_chart_is_admin()));
CREATE POLICY "reviews_insert" ON public."kg_chart_reviews" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((user_id = auth.uid()) AND kg_chart_can_review((language_code)::text) AND (status = ANY (ARRAY['ok'::text, 'open'::text])) AND (resolved_at IS NULL)));
CREATE POLICY "reviews_read" ON public."kg_chart_reviews" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((user_id = auth.uid()) OR kg_chart_is_admin()));
CREATE POLICY "reviews_update_own" ON public."kg_chart_reviews" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (((user_id = auth.uid()) AND (status = ANY (ARRAY['ok'::text, 'open'::text])))) WITH CHECK (((user_id = auth.uid()) AND kg_chart_can_review((language_code)::text) AND (status = ANY (ARRAY['ok'::text, 'open'::text])) AND (resolved_at IS NULL)));
GRANT ALL ON TABLE public."kg_chart_reviews" TO anon,authenticated,service_role;
CREATE POLICY "admin_delete" ON public."kg_chart_sentences" AS PERMISSIVE FOR DELETE TO "authenticated" USING (kg_chart_is_admin());
CREATE POLICY "admin_insert" ON public."kg_chart_sentences" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (kg_chart_is_admin());
CREATE POLICY "admin_update" ON public."kg_chart_sentences" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (kg_chart_is_admin()) WITH CHECK (kg_chart_is_admin());
CREATE POLICY "allowed_read" ON public."kg_chart_sentences" AS PERMISSIVE FOR SELECT TO "authenticated" USING (kg_chart_is_allowed());
GRANT ALL ON TABLE public."kg_chart_sentences" TO anon,authenticated,service_role;
CREATE POLICY "completions_admin_delete" ON public."kg_chart_topic_completions" AS PERMISSIVE FOR DELETE TO "authenticated" USING (kg_chart_is_admin());
CREATE POLICY "completions_insert" ON public."kg_chart_topic_completions" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((user_id = auth.uid()) AND kg_chart_is_allowed()));
CREATE POLICY "completions_read" ON public."kg_chart_topic_completions" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((user_id = auth.uid()) OR kg_chart_is_admin()));
CREATE POLICY "completions_update" ON public."kg_chart_topic_completions" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((user_id = auth.uid())) WITH CHECK (((user_id = auth.uid()) AND kg_chart_is_allowed()));
GRANT ALL ON TABLE public."kg_chart_topic_completions" TO anon,authenticated,service_role;
CREATE POLICY "unlocks_admin" ON public."kg_chart_topic_unlocks" AS PERMISSIVE FOR ALL TO "authenticated" USING (kg_chart_is_admin()) WITH CHECK (kg_chart_is_admin());
CREATE POLICY "unlocks_read" ON public."kg_chart_topic_unlocks" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((kg_chart_is_admin() OR (email = lower((auth.jwt() ->> 'email'::text)))));
GRANT ALL ON TABLE public."kg_chart_topic_unlocks" TO anon,authenticated,service_role;
CREATE TRIGGER kg_chart_user_levels_guard BEFORE INSERT OR UPDATE ON kg_chart_user_levels FOR EACH ROW EXECUTE FUNCTION kg_chart_user_levels_guard();
CREATE POLICY "levels_admin" ON public."kg_chart_user_levels" AS PERMISSIVE FOR ALL TO "authenticated" USING (kg_chart_is_admin()) WITH CHECK (kg_chart_is_admin());
CREATE POLICY "levels_own_insert" ON public."kg_chart_user_levels" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((email = lower((auth.jwt() ->> 'email'::text))) AND kg_chart_is_allowed()));
CREATE POLICY "levels_own_update" ON public."kg_chart_user_levels" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((email = lower((auth.jwt() ->> 'email'::text)))) WITH CHECK (((email = lower((auth.jwt() ->> 'email'::text))) AND kg_chart_is_allowed()));
CREATE POLICY "levels_read" ON public."kg_chart_user_levels" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((kg_chart_is_admin() OR (email = lower((auth.jwt() ->> 'email'::text)))));
GRANT ALL ON TABLE public."kg_chart_user_levels" TO anon,authenticated,service_role;
CREATE POLICY "prefs_insert" ON public."kg_chart_user_prefs" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((user_id = auth.uid()) AND kg_chart_is_allowed()));
CREATE POLICY "prefs_read" ON public."kg_chart_user_prefs" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = auth.uid()));
CREATE POLICY "prefs_update" ON public."kg_chart_user_prefs" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((user_id = auth.uid())) WITH CHECK (((user_id = auth.uid()) AND kg_chart_is_allowed()));
GRANT ALL ON TABLE public."kg_chart_user_prefs" TO anon,authenticated,service_role;
CREATE TRIGGER kg_chart_user_ratings_updated BEFORE UPDATE ON kg_chart_user_ratings FOR EACH ROW EXECUTE FUNCTION kg_chart_update_timestamp();
CREATE POLICY "ratings_delete" ON public."kg_chart_user_ratings" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((user_id = auth.uid()));
CREATE POLICY "ratings_insert" ON public."kg_chart_user_ratings" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((user_id = auth.uid()) AND kg_chart_is_allowed()));
CREATE POLICY "ratings_read" ON public."kg_chart_user_ratings" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((user_id = auth.uid()) OR kg_chart_is_admin()));
CREATE POLICY "ratings_update" ON public."kg_chart_user_ratings" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((user_id = auth.uid())) WITH CHECK (((user_id = auth.uid()) AND kg_chart_is_allowed()));
GRANT ALL ON TABLE public."kg_chart_user_ratings" TO anon,authenticated,service_role;
CREATE TRIGGER kg_chart_vocabulary_updated BEFORE UPDATE ON kg_chart_vocabulary FOR EACH ROW EXECUTE FUNCTION kg_chart_update_timestamp();
CREATE POLICY "admin_delete" ON public."kg_chart_vocabulary" AS PERMISSIVE FOR DELETE TO "authenticated" USING (kg_chart_is_admin());
CREATE POLICY "admin_insert" ON public."kg_chart_vocabulary" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (kg_chart_is_admin());
CREATE POLICY "admin_update" ON public."kg_chart_vocabulary" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (kg_chart_is_admin()) WITH CHECK (kg_chart_is_admin());
CREATE POLICY "allowed_read" ON public."kg_chart_vocabulary" AS PERMISSIVE FOR SELECT TO "authenticated" USING (kg_chart_is_allowed());
GRANT ALL ON TABLE public."kg_chart_vocabulary" TO anon,authenticated,service_role;
CREATE TRIGGER kg_chart_vocabulary_translations_updated BEFORE UPDATE ON kg_chart_vocabulary_translations FOR EACH ROW EXECUTE FUNCTION kg_chart_update_timestamp();
CREATE POLICY "admin_delete" ON public."kg_chart_vocabulary_translations" AS PERMISSIVE FOR DELETE TO "authenticated" USING (kg_chart_is_admin());
CREATE POLICY "admin_insert" ON public."kg_chart_vocabulary_translations" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (kg_chart_is_admin());
CREATE POLICY "admin_update" ON public."kg_chart_vocabulary_translations" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (kg_chart_is_admin()) WITH CHECK (kg_chart_is_admin());
CREATE POLICY "allowed_read" ON public."kg_chart_vocabulary_translations" AS PERMISSIVE FOR SELECT TO "authenticated" USING (kg_chart_is_allowed());
GRANT ALL ON TABLE public."kg_chart_vocabulary_translations" TO anon,authenticated,service_role;

-- Explicit effective source privileges, including TRUNCATE and sequence mutation.
GRANT ALL ON SEQUENCE public.kg_chart_users_id_seq,public.kg_chart_progress_resets_id_seq TO anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.kg_chart_accept_review(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_accept_review(uuid,text) TO "authenticated";
GRANT EXECUTE ON FUNCTION public.kg_chart_accept_review(uuid,text) TO "service_role";
REVOKE ALL ON FUNCTION public.kg_chart_admin_user_emails() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_admin_user_emails() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.kg_chart_admin_user_emails() TO "service_role";
REVOKE ALL ON FUNCTION public.kg_chart_can_review(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_can_review(text) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.kg_chart_can_review(text) TO "anon";
GRANT EXECUTE ON FUNCTION public.kg_chart_can_review(text) TO "authenticated";
GRANT EXECUTE ON FUNCTION public.kg_chart_can_review(text) TO "service_role";
REVOKE ALL ON FUNCTION public.kg_chart_check_level_up(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_check_level_up(text) TO "authenticated";
GRANT EXECUTE ON FUNCTION public.kg_chart_check_level_up(text) TO "service_role";
REVOKE ALL ON FUNCTION public.kg_chart_is_admin() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_is_admin() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.kg_chart_is_admin() TO "anon";
GRANT EXECUTE ON FUNCTION public.kg_chart_is_admin() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.kg_chart_is_admin() TO "service_role";
REVOKE ALL ON FUNCTION public.kg_chart_is_allowed() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_is_allowed() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.kg_chart_is_allowed() TO "service_role";
REVOKE ALL ON FUNCTION public.kg_chart_my_answers(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_my_answers(text) TO "authenticated";
GRANT EXECUTE ON FUNCTION public.kg_chart_my_answers(text) TO "service_role";
REVOKE ALL ON FUNCTION public.kg_chart_my_private_lesson_visibility(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_my_private_lesson_visibility(text) TO "authenticated";
REVOKE ALL ON FUNCTION public.kg_chart_review_langs() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_review_langs() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.kg_chart_review_langs() TO "anon";
GRANT EXECUTE ON FUNCTION public.kg_chart_review_langs() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.kg_chart_review_langs() TO "service_role";
REVOKE ALL ON FUNCTION public.kg_chart_reviews_stamp() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_reviews_stamp() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.kg_chart_reviews_stamp() TO "anon";
GRANT EXECUTE ON FUNCTION public.kg_chart_reviews_stamp() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.kg_chart_reviews_stamp() TO "service_role";
REVOKE ALL ON FUNCTION public.kg_chart_rule_int(jsonb,text,text,integer,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_rule_int(jsonb,text,text,integer,integer,integer) TO "authenticated";
GRANT EXECUTE ON FUNCTION public.kg_chart_rule_int(jsonb,text,text,integer,integer,integer) TO "service_role";
REVOKE ALL ON FUNCTION public.kg_chart_set_reviewer(text,text,text[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_set_reviewer(text,text,text[]) TO "authenticated";
GRANT EXECUTE ON FUNCTION public.kg_chart_set_reviewer(text,text,text[]) TO "service_role";
REVOKE ALL ON FUNCTION public.kg_chart_update_timestamp() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_update_timestamp() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.kg_chart_update_timestamp() TO "anon";
GRANT EXECUTE ON FUNCTION public.kg_chart_update_timestamp() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.kg_chart_update_timestamp() TO "service_role";
REVOKE ALL ON FUNCTION public.kg_chart_user_levels_guard() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.kg_chart_user_levels_guard() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.kg_chart_user_levels_guard() TO "anon";
GRANT EXECUTE ON FUNCTION public.kg_chart_user_levels_guard() TO "authenticated";
GRANT EXECUTE ON FUNCTION public.kg_chart_user_levels_guard() TO "service_role";

-- Fictional source history covers all fifteen additional tables.
-- UUID prefixes: 20 vocabulary, 30 sentences, 40 quizzes, 50 answers,
-- 60 colours, 70 flags, 80 pronunciation, 90 ratings, a0 reviews.
INSERT INTO public.kg_chart_vocabulary(id,topic_id,english_text,extra_data) VALUES
 ('20000000-0000-0000-0000-000000000001','food','Rice','{"fixture":"preserve"}'),
 ('20000000-0000-0000-0000-000000000002','food','Red','{}'),
 ('20000000-0000-0000-0000-000000000003','friends','Friend','{}'),
 ('20000000-0000-0000-0000-000000000004','hidden','Hidden word','{}');
INSERT INTO public.kg_chart_vocabulary_translations(vocabulary_id,language_code,native_text) VALUES
 ('20000000-0000-0000-0000-000000000001','ja','Rice Japanese'),
 ('20000000-0000-0000-0000-000000000001','my','Rice Burmese'),
 ('20000000-0000-0000-0000-000000000002','ja','Red Japanese'),
 ('20000000-0000-0000-0000-000000000002','my','Red Burmese'),
 ('20000000-0000-0000-0000-000000000003','my','Friend Burmese'),
 ('20000000-0000-0000-0000-000000000004','ja','Hidden Japanese');
INSERT INTO public.kg_chart_sentences(id,language_code,group_name,native_text,english_text) VALUES
 ('30000000-0000-0000-0000-000000000001','ja','food-group','Japanese sentence','Japanese example'),
 ('30000000-0000-0000-0000-000000000002','my','food-group','Burmese sentence','Burmese example'),
 ('30000000-0000-0000-0000-000000000003','my','friends-group','Private sentence','Private example');
INSERT INTO public.kg_chart_colour_phrases(id,language_code,colour_id,noun_id,native_text) VALUES
 ('60000000-0000-0000-0000-000000000001','ja','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','Japanese red rice'),
 ('60000000-0000-0000-0000-000000000002','my','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','Burmese red rice');
INSERT INTO public.kg_chart_quiz_sessions(id,user_id,language_code,topic_id,quiz_type,total_questions,correct_answers,difficulty,completed_at) VALUES
 ('40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','ja','food','native_to_image',1,1,1,now()),
 ('40000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','my','food','native_to_image',1,0,1,now());
INSERT INTO public.kg_chart_quiz_answers(id,session_id,vocabulary_id,user_answer_vocabulary_id,selected_vocabulary_id,answer_text,is_correct,answered_at) VALUES
 ('50000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Japanese answer',true,now()),
 ('50000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001',NULL,'20000000-0000-0000-0000-000000000002','Burmese answer',false,now());
INSERT INTO public.kg_chart_user_ratings(id,user_id,vocabulary_id,language_code,rating,review_count) VALUES
 ('90000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','ja',4,3);
INSERT INTO public.kg_chart_topic_completions(user_id,language_code,topic_id) VALUES
 ('10000000-0000-0000-0000-000000000002','ja','food');
INSERT INTO public.kg_chart_topic_unlocks(email,topic_id,language_code) VALUES
 ('japanese@example.invalid','food','ja');
INSERT INTO public.kg_chart_user_levels(email,language_code,level,unlocked) VALUES
 ('japanese@example.invalid','ja',1,1);
INSERT INTO public.kg_chart_progress_resets(email,language_code) VALUES
 ('japanese@example.invalid','ja'),(NULL,'*');
INSERT INTO public.kg_chart_flags(id,vocabulary_id,language_code,reason,notes) VALUES
 ('70000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','ja','fixture','Existing report');
INSERT INTO public.kg_chart_pronunciation_attempts(id,user_id,language_code,vocabulary_id,source,reference_text,score,words) VALUES
 ('80000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','ja','20000000-0000-0000-0000-000000000001','word','Japanese pronunciation',85,'[]');
INSERT INTO public.kg_chart_user_prefs(user_id,audio_voice,audio_muted,typing_best) VALUES
 ('10000000-0000-0000-0000-000000000002','m',true,'{"ja":{"food":7},"my":{"food":2}}');
INSERT INTO public.kg_chart_reviews(id,user_id,language_code,item_type,item_id,field,shown_text,verdict,suggestion,status) VALUES
 ('a0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004','ja','word','20000000-0000-0000-0000-000000000001','native_text','Rice Japanese','fix','Rice Japanese revised','open');
