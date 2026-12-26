-- RV3-3: disposable database candidate only. Preserve existing ownership,
-- moderation, scope and write policies. Full admission denial is conjunctive
-- even if another permissive SELECT policy is added later.
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'kg_u4b2_fixture' THEN
    RAISE EXCEPTION 'RV3-3 is for the synthetic fixture only';
  END IF;
END $$;
CREATE POLICY kg_chart_rv33_active_admission ON public.kg_chart_quiz_sessions
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT public.kg_chart_is_allowed()) IS TRUE);
CREATE POLICY kg_chart_rv33_active_admission ON public.kg_chart_quiz_answers
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT public.kg_chart_is_allowed()) IS TRUE);
CREATE POLICY kg_chart_rv33_active_admission ON public.kg_chart_user_ratings
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT public.kg_chart_is_allowed()) IS TRUE);
CREATE POLICY kg_chart_rv33_active_admission ON public.kg_chart_topic_completions
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT public.kg_chart_is_allowed()) IS TRUE);
CREATE POLICY kg_chart_rv33_active_admission ON public.kg_chart_flags
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT public.kg_chart_is_allowed()) IS TRUE);
COMMIT;
