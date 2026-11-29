#!/usr/bin/env python3
"""RV3-3: real PostgreSQL admission/RLS/learner RPCs in the isolated fixture."""
import json
import re
import runpy
import sys
import subprocess
from pathlib import Path

root = Path(__file__).parent
c = runpy.run_path(str(root / "u4b2-f3c-reconciliation.py"))
progress = runpy.run_path(str(root / "u4b2-f2c-versioned-progress.py"))
flags = runpy.run_path(str(root / "u4b2-f2d3d1-flag-submission.py"))
prefs = runpy.run_path(str(root / "u4b2-f2d3d3-personal-preferences.py"))
pron = runpy.run_path(str(root / "u4b2-f2d3d2-pronunciation-assessment.py"))
query, value, denied, who, rev, history = (
    c[k] for k in ("query", "value", "denied", "who", "rev", "history_only"))
ADMIN = c["ADMIN"]
GRANTS = c["SCOPE"].replace("'quiz.words']", "'quiz.words','quiz.say']")
WORD = progress["WORD"]
GAPS = ("quiz_sessions", "quiz_answers", "user_ratings", "topic_completions", "flags")
GAP_NAMES = {"kg_chart_" + name for name in GAPS}
PATCH = {"audio_muted": True}


def uid(n):
    return f"999f3300-0000-4000-8000-{n:012d}"


def email(n):
    return f"rv33-{n}@example.invalid"


def num(n):
    return 98500 + 10*n


def enroll(n):
    query(f"INSERT INTO auth.users(id,email,email_confirmed_at) VALUES('{uid(n)}','{email(n)}',now());")
    query(ADMIN + f"SELECT public.kg_chart_f3a_enroll_restricted('{uid(n)}','{email(n)}',{GRANTS});")


def lifecycle(n, state):
    r = rev(email(n))
    grants = "," + GRANTS if state == "active" else ""
    out = json.loads(value(ADMIN + f"SELECT public.kg_chart_f3b_learner_lifecycle('{uid(n)}','{email(n)}',{r},'{state}'{grants});"))
    assert out["state"] == state and out["revision"] == r+1, out
    return r+1


def replay_sql(n, r, draft):
    return [
        c["RECOVERY"]["call"](draft, r),
        progress["rate"](num(n), r, 0, 4),
        flags["call"]([flags["report"](num(n))], r, uid(n)),
        prefs["call"](r, num(n), 0, PATCH, uid(n)),
        pron["reserve"](num(n), r),
    ]


def seed(n):
    enroll(n)
    r = rev(email(n))
    d = c["new_draft"](uid(n), num(n))
    requests = replay_sql(n, r, d)
    for req in requests:
        query(who(uid(n)) + req)
    query(pron["SERVICE"] + pron["complete"](num(n), r, owner=uid(n)))
    # Model a historical completion with its original owner and timestamp,
    # not a fabricated evidence receipt. The current completion RPC remains
    # evidence-gated; this is synthetic fixture-owner setup.
    # The real completion trigger still requires the active owner claim.
    # Like the earlier F2E2B historical fixture, retain the fixture-owner
    # role for historical setup while supplying that verified synthetic UID.
    claims = who(uid(n)).replace("SET ROLE authenticated;", "")
    query(claims + f"INSERT INTO public.kg_chart_topic_completions(user_id,language_code,topic_id,completed_at) VALUES('{uid(n)}','my','food','2026-01-01T00:00:00Z');")
    value(who(uid(n)) + f"SELECT public.kg_chart_f2_level_state({r},'my');")
    return r, d


def catalog_query():
    names = json.loads(value("""SELECT coalesce(jsonb_agg(c.relname ORDER BY c.relname),'[]')
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname LIKE 'kg_chart_%'
        AND c.relkind IN ('r','p','v','m')
        AND has_table_privilege('authenticated',c.oid,'SELECT');"""))
    assert GAP_NAMES <= set(names), names
    assert all(re.fullmatch(r"kg_chart_[a-z0-9_]+", name) for name in names), names
    return "SELECT jsonb_build_object(" + ",".join(
        f"'{name}',(SELECT count(*) FROM public.{name})" for name in names) + ");"


def counts(identity, sql):
    return json.loads(value(identity + sql))


def own_counts(identity, n, d):
    owner, sid = uid(n), d["id"]
    filters = {
        "quiz_sessions": f"user_id='{owner}'",
        "quiz_answers": f"session_id='{sid}'",
        "user_ratings": f"user_id='{owner}'",
        "topic_completions": f"user_id='{owner}'",
        "flags": f"reporter_id='{owner}'",
    }
    sql = "SELECT jsonb_build_object(" + ",".join(
        f"'{name}',(SELECT count(*) FROM public.kg_chart_{name} WHERE {condition})"
        for name, condition in filters.items()) + ");"
    return counts(identity, sql)


def rpc_denials(n, r, old, d):
    identity = who(uid(n))
    assert value(identity + "SELECT public.kg_chart_is_allowed();") == "f"
    assert value(identity + "SELECT public.kg_chart_u3b2_is_legacy();") == "f"
    assert value(identity + "SELECT public.kg_chart_u3b1_can_language('my');") == "f"
    assert value(identity + "SELECT count(*) FROM public.kg_chart_my_answers('my');") == "0"
    for call in [
        "SELECT public.kg_chart_u3_my_access_snapshot();",
        "SELECT public.kg_chart_my_private_lesson_visibility('my');",
        "SELECT public.kg_chart_u3c2_my_sentence_groups('my');",
        f"SELECT public.kg_chart_f2_my_progress_state({r},'rating','my','{WORD}',NULL);",
        f"SELECT public.kg_chart_f2_my_progress_state({r},'completion','my',NULL,'food');",
        f"SELECT public.kg_chart_f2_level_state({r},'my');",
        f"SELECT public.kg_chart_f2_my_path_controls({r},'my');",
        f"SELECT public.kg_chart_f2_my_completion_path({r},'my');",
        f"SELECT public.kg_chart_f2_my_preferences({r},'{uid(n)}');",
        c["proof"](uid(n), r, old, "preference", prefs["event"](num(n)),
                   {"expected_version": 0, "patch": PATCH}),
    ] + replay_sql(n, old, d) + replay_sql(n, r, d):
        denied(identity + call, "42501")


def main(stage):
    assert stage in ("before", "after")
    assert value("SELECT current_database();") == "kg_u4b2_fixture"
    # Separate synthetic identities for the two stages; no cleanup deletion.
    first, second = (1, 2) if stage == "before" else (3, 4)
    old, d = seed(first)
    _, other = seed(second)
    identity = who(uid(first))
    expected = dict.fromkeys(GAPS, 1)
    expected["quiz_answers"] = len(d["answers"])
    assert own_counts(identity, first, d) == expected
    assert own_counts(ADMIN, first, d) == expected
    assert own_counts(who(uid(second)), first, d) == dict.fromkeys(GAPS, 0)
    assert own_counts(identity, second, other) == dict.fromkeys(GAPS, 0)
    assert int(value(identity+"SELECT count(*) FROM public.kg_chart_my_answers('my');")) > 0
    assert value(identity+f"SELECT count(*) FROM public.kg_chart_pronunciation_attempts WHERE id='{pron['rid'](num(first))}';") == "1"
    sql = catalog_query()
    saved = history()
    for state in ("disabled", "revoked"):
        r = lifecycle(first, state)
        seen = counts(identity, sql)
        nonzero = {name for name, count in seen.items() if count}
        if stage == "before":
            assert nonzero == GAP_NAMES, (state, seen)
            print("RV33_REPRODUCED", state, sorted(nonzero), flush=True)
        else:
            assert not nonzero, (state, seen)
            print("RV33_DIRECT_READ_DENIED", state, len(seen), "relations", flush=True)
        rpc_denials(first, r, old, d)
        assert history() == saved, ("history changed", state)
        assert own_counts(ADMIN, first, d) == expected
        assert own_counts(who(uid(second)), second, other) == expected
        assert own_counts(who(uid(second)), first, d) == dict.fromkeys(GAPS, 0)
        if stage == "after":
            # A permissive policy cannot reopen suspended access.
            broad = "".join(
                f"CREATE POLICY rv33_fixture_broad_read ON public.kg_chart_{name} FOR SELECT TO authenticated USING (true);"
                for name in GAPS)
            assert not any(counts("BEGIN;" + broad + identity, sql + "ROLLBACK;").values())
    r = lifecycle(first, "active")
    assert own_counts(identity, first, d) == expected
    assert value(identity+"SELECT public.kg_chart_is_allowed();") == "t"
    proof = json.loads(value(identity+c["proof"](
        uid(first), r, old, "preference", prefs["event"](num(first)),
        {"expected_version": 0, "patch": PATCH})))
    assert proof["status"] == "matched" and proof["historical_only"] is True, proof
    denied(identity+c["RECOVERY"]["call"](d, old), "40001")
    assert history() == saved
    print("RV33_" + stage.upper() + "_RPC_AND_HISTORY_PASS", flush=True)


if __name__ == "__main__":
    try:
        main(sys.argv[1])
    except subprocess.CalledProcessError as error:
        print(error.stderr, file=sys.stderr)
        raise
