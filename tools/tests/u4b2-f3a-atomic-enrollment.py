#!/usr/bin/env python3
"""F3A atomic initial enrollment; fixed network-disabled Docker fixture only."""
import json
import runpy
import subprocess
from pathlib import Path

root = Path(__file__).parent
a = runpy.run_path(str(root / "u4b2-f2a-existing-profile-protocol.py"))
b = runpy.run_path(str(root / "u4b2-f2b-atomic-quiz.py"))
recovery = runpy.run_path(str(root / "u4b2-f2d3a-recovery-contract.py"))
query, value, denied, start, ready, wait_blocked, finish, clean = (
    a[k] for k in ("query", "value", "denied", "start", "ready", "wait_blocked", "finish", "clean"))
ADMIN, IDENTITY, UID, EMAIL, OTHER_EMAIL = (
    a[k] for k in ("ADMIN", "IDENTITY", "UID", "EMAIL", "OTHER_EMAIL"))
ADMIN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
P = "public.kg_chart_access_profiles"
U = "public.kg_chart_users"
E = "kg_u4b2b_test_private.f3a_enrollment"
GATE = "kg_u4b2b_test_private.f2d_authorization_gate"
AUDIT = "public.kg_chart_access_draft_audit"
RPC = "public.kg_chart_f3a_enroll_restricted"
SIG = RPC + "(uuid,text,text[],jsonb,text[])"
SCOPE = "ARRAY['my'],'[{\"language_code\":\"my\",\"topic_id\":\"food\"}]'::jsonb,ARRAY['chart','quiz.words']"
EMPTY = a["NONE"]


def uid(n):
    return f"999f3a00-0000-4000-8000-{n:012d}"


def email(n):
    return f"f3a-{n}@example.invalid"


def who(n):
    return IDENTITY.replace(UID, uid(n))


def enroll(n, grants=SCOPE, target=None, address=None):
    return f"SELECT {RPC}('{target or uid(n)}','{address or email(n)}',{grants});"


def denied_scope(n):
    assert value(who(n) + "SELECT public.kg_chart_is_allowed();") == "f"
    assert value(who(n) + "SELECT public.kg_chart_u3b2_is_legacy();") == "f"
    assert value(who(n) + "SELECT public.kg_chart_u3b1_can_language('my');") == "f"
    assert value(who(n) + "SELECT count(*) FROM public.kg_chart_vocabulary;") == "0"
    denied(who(n) + "SELECT public.kg_chart_u3_my_access_snapshot();", "42501")


def snapshot(n):
    return json.loads(value(who(n) + "SELECT public.kg_chart_u3_my_access_snapshot();"))


def absent(n):
    assert value(f"""SELECT (
      NOT EXISTS(SELECT 1 FROM {U} WHERE email='{email(n)}')
      AND NOT EXISTS(SELECT 1 FROM {P} WHERE email='{email(n)}')
      AND NOT EXISTS(SELECT 1 FROM {E} WHERE owner_id='{uid(n)}' OR email='{email(n)}')
      AND NOT EXISTS(SELECT 1 FROM {AUDIT} WHERE email='{email(n)}')
      AND NOT EXISTS(SELECT 1 FROM public.kg_chart_access_languages WHERE email='{email(n)}')
      AND NOT EXISTS(SELECT 1 FROM public.kg_chart_access_topics WHERE email='{email(n)}')
      AND NOT EXISTS(SELECT 1 FROM public.kg_chart_access_features WHERE email='{email(n)}'));""") == "t"


def fingerprint():
    # All pre-existing learner records, versions and audit rows. No volatile
    # statistics or surrogate sequence values: PostgreSQL sequences are not
    # transactional, and an aborted insert may consume an unused ID.
    tables = (
        "auth.users", U, P, E, GATE, AUDIT,
        "public.kg_chart_access_languages", "public.kg_chart_access_topics",
        "public.kg_chart_access_features", "public.kg_chart_quiz_sessions",
        "public.kg_chart_quiz_answers", "public.kg_chart_user_ratings",
        "public.kg_chart_topic_completions", "public.kg_chart_user_levels",
        "public.kg_chart_topic_unlocks", "public.kg_chart_progress_resets",
        "public.kg_chart_flags", "public.kg_chart_pronunciation_attempts",
        "public.kg_chart_user_prefs", "kg_u4b2b_test_private.f2c_versions",
        "kg_u4b2b_test_private.f2c_receipts",
        "kg_u4b2b_test_private.f2d3d1_flag_receipts",
        "kg_u4b2b_test_private.f2d3d2_pronunciation_tickets",
        "kg_u4b2b_test_private.f2d3d3_pref_versions",
        "kg_u4b2b_test_private.f2d3d3_pref_receipts",
        "kg_u4b2b_test_private.f2e2b_completion_events",
        "kg_u4b2b_test_private.f2d3e1_global_audit",
    )
    fields = ", ".join(f"'{t}',(SELECT md5(coalesce(jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text)::text,'[]')) FROM {t} x)" for t in tables)
    return json.loads(value(f"SELECT jsonb_build_object({fields});"))


def seed():
    rows = ",".join(
        f"('{uid(n)}','{email(n)}',{'NULL' if n == 6 else 'now()'})"
        for n in range(1, 13))
    query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES" + rows +
          f",('{uid(50)}','{email(5).upper()}',NULL);")
    assert value("SELECT current_database();") == "kg_u4b2_fixture"


def privileges_and_rollback():
    before = fingerprint()
    for role in ("anon", "service_role"):
        assert value(f"SELECT has_function_privilege('{role}','{SIG}','EXECUTE');") == "f"
        denied(f"SET ROLE {role};" + enroll(1), "42501")
    assert value(f"SELECT has_function_privilege('authenticated','{SIG}','EXECUTE');") == "t"
    assert value(f"SELECT prosecdef AND provolatile='v' AND proconfig @> ARRAY['search_path=pg_catalog'] "
                 f"FROM pg_proc WHERE oid='{SIG}'::regprocedure;") == "t"
    for role in ("anon", "authenticated", "service_role"):
        for table in (E, "auth.users", U):
            assert value(f"SELECT has_table_privilege('{role}','{table}','INSERT,UPDATE,DELETE,TRUNCATE');") == "f"
        assert value(f"SELECT has_table_privilege('{role}','{E}','SELECT');") == "f"
    denied(IDENTITY + enroll(1), "42501")
    denied(IDENTITY.replace("'no'", "'yes'") + enroll(1), "42501")
    denied(who(1).replace("'no'", "'yes'") + enroll(1), "42501")
    denied(ADMIN.replace(ADMIN_ID, "") + enroll(1), "42501")
    denied(ADMIN.replace("'yes'", "'no'") + enroll(1), "42501")
    denied(ADMIN + enroll(1, target=uid(2)), "42501")
    denied(ADMIN + enroll(1, address=email(1).upper()), "22023")
    denied(ADMIN + enroll(5), "42501")
    denied(ADMIN + enroll(6), "42501")
    denied(ADMIN + enroll(99), "42501")
    denied(ADMIN + enroll(1, target=UID, address=EMAIL), "23505")
    # A valid legacy account cannot be silently converted by this endpoint.
    denied(ADMIN + enroll(1, target=ADMIN_ID, address="admin@example.invalid"), "23505")
    for role in ("operator", "reviewer", "admin"):
        raw = f"INSERT INTO {U}(email,role) VALUES('{email(1)}','{role}');"
        denied(raw, "42501")  # even fixture-owner direct insertion is blocked
        denied(ADMIN + raw, "42501")
    denied(f"UPDATE {U} SET email='{email(1)}' WHERE email='{OTHER_EMAIL}';", "42501")
    for grants, state in (
        ("NULL,'[]'::jsonb,ARRAY['chart']", "22023"),
        ("ARRAY['my'],'{}'::jsonb,ARRAY['chart']", "22023"),
        ("ARRAY['my'],'[null]'::jsonb,ARRAY['chart']", "22023"),
        ("ARRAY['my'],'[{\"language_code\":\"my\",\"topic_id\":\"food\",\"owner_id\":\"injected\"}]'::jsonb,ARRAY['chart']", "22023"),
        ("ARRAY[['my'],['ja']],'[]'::jsonb,ARRAY['chart']", "22023"),
        ("ARRAY['my','my'],'[]'::jsonb,ARRAY['chart']", "P0001"),
        ("ARRAY['not-a-language'],'[]'::jsonb,ARRAY['chart']", "P0001"),
        ("ARRAY['my'],'[]'::jsonb,ARRAY['not-a-feature']", "P0001"),
        ("ARRAY['my'],'[{\"language_code\":\"ja\",\"topic_id\":\"animals\"}]'::jsonb,ARRAY['chart']", "P0001"),
        ("ARRAY['my'],'[{\"language_code\":\"my\",\"topic_id\":\"food\"},{\"language_code\":\"my\",\"topic_id\":\"food\"}]'::jsonb,ARRAY['chart']", "P0001"),
        ("ARRAY(SELECT 'my' FROM generate_series(1,101)),'[]'::jsonb,ARRAY['chart']", "22023"),
    ):
        denied(ADMIN + enroll(1, grants), state)
        absent(1)
    # Full transaction rollback, including grants and audit, after valid RPC.
    query("BEGIN;" + ADMIN + enroll(1) + "ROLLBACK;")
    absent(1)
    # Existing historical email- or UUID-bound state is not adopted.
    denied("BEGIN;" + f"INSERT INTO public.kg_chart_user_levels(email,language_code) VALUES('{email(7)}','my');" +
           ADMIN + enroll(7) + "COMMIT;", "42501")
    denied("BEGIN;" + f"INSERT INTO public.kg_chart_user_prefs(user_id) VALUES('{uid(7)}');" +
           ADMIN + enroll(7) + "COMMIT;", "42501")
    denied("BEGIN;" + f"INSERT INTO kg_u4b2b_test_private.f2c_versions VALUES('{uid(7)}','rating','my','historical',1);" +
           ADMIN + enroll(7) + "COMMIT;", "42501")
    absent(7)
    assert fingerprint() == before
    print("F3A_VERIFIED_ADMIN_EXPLICIT_TARGET_INPUT_BOUNDS_ATOMIC_ROLLBACK_HISTORY_PASS", flush=True)


def staged_and_legacy():
    before = fingerprint()
    staged = (f"INSERT INTO {E}(owner_id,email,enrolled_by) VALUES('{uid(8)}','{email(8)}','{ADMIN_ID}');"
              f"INSERT INTO {U}(email,role) VALUES('{email(8)}','operator');")
    # Reproduce the dangerous allowlist-present/profile-absent intermediate
    # state as fixture owner in an uncommitted transaction. Its own learner
    # view must deny it, not merely depend on external MVCC invisibility.
    result = value("BEGIN;" + staged + who(8) + "SELECT public.kg_chart_is_allowed() OR public.kg_chart_u3b2_is_legacy();ROLLBACK;")
    assert result == "f", result
    denied("BEGIN;" + staged + who(8) + "SELECT public.kg_chart_u3_my_access_snapshot();", "42501")
    denied("BEGIN;" + staged + "COMMIT;", "23514")
    absent(8)
    reviewer = IDENTITY.replace(UID, "dddddddd-dddd-4ddd-8ddd-dddddddddddd")
    assert value(reviewer + "SELECT public.kg_chart_is_allowed() AND public.kg_chart_u3b2_is_legacy();") == "t"
    assert json.loads(value(reviewer + "SELECT public.kg_chart_u3_my_access_snapshot();"))["mode"] == "legacy"
    assert value(ADMIN + "SELECT public.kg_chart_is_allowed() AND public.kg_chart_is_admin();") == "t"
    # Existing operator compatibility is not converted, even without a
    # profile. Roll back this simulated historical state afterwards.
    assert value("BEGIN;" + f"UPDATE {P} SET mode='legacy' WHERE email='{EMAIL}';" +
                 IDENTITY + "SELECT public.kg_chart_is_allowed() AND public.kg_chart_u3b2_is_legacy();ROLLBACK;") == "t"
    assert value("BEGIN;" + f"DELETE FROM {P} WHERE email='{EMAIL}';" +
                 IDENTITY + "SELECT public.kg_chart_is_allowed() AND public.kg_chart_u3b2_is_legacy();ROLLBACK;") == "t"
    assert fingerprint() == before
    print("F3A_STAGED_MISSING_PROFILE_FAILS_CLOSED_AND_EXISTING_LEGACY_PRESERVED_PASS", flush=True)


def quiz_draft():
    # Construct from the established real F1 store output, rebinding every
    # owner and record identifier to the synthetic newly enrolled learner.
    d = json.loads(subprocess.check_output(
        ["node", str(root / "u4b2-f2d3a-recovery-drafts.mjs")], text=True))["word"]
    d["ownerId"] = uid(1)
    d["id"] = b["sid"](93101)
    d["session"].update(id=d["id"], user_id=uid(1))
    for i, item in enumerate(d["answers"]):
        item.update(id=b["aid"](93101+i), session_id=d["id"])
    return d


def initial_enrollment():
    denied_scope(1)
    prior = {e: a["revision"](e) for e in (EMAIL, OTHER_EMAIL)}
    epoch = value(f"SELECT epoch FROM {GATE} WHERE singleton;")
    result = json.loads(value(ADMIN + enroll(1)))
    assert result == dict(email=email(1), mode="restricted", revision=2, language_count=1,
                          topic_count=1, feature_count=2, applied_to_learners=True,
                          owner_id=uid(1), actor_id=ADMIN_ID), result
    assert value(who(1) + "SELECT public.kg_chart_is_allowed() AND NOT public.kg_chart_u3b2_is_legacy();") == "t"
    assert value(who(1).replace("'no'", "'yes'") + "SELECT public.kg_chart_is_admin();") == "f"
    s = snapshot(1)
    assert s["mode"] == "restricted" and s["revision"] == 2
    assert s["languages"] == ["my"] and s["topics"] == [{"language_code": "my", "topic_id": "food"}]
    assert set(s["features"]) == {"chart", "quiz.words"}
    assert value(who(1) + "SELECT public.kg_chart_u3b1_can_topic('my','food') AND NOT public.kg_chart_u3b1_can_topic('my','friends_names') AND NOT public.kg_chart_u3b1_can_language('ja');") == "t"
    assert value(who(1) + "SELECT count(*) FROM public.kg_chart_vocabulary;") == "1"
    assert value(f"SELECT count(*) FROM {AUDIT} WHERE email='{email(1)}' AND revision=2 AND changed_by='{ADMIN_ID}';") == "1"
    assert value(f"SELECT ready FROM {E} WHERE owner_id='{uid(1)}' AND email='{email(1)}';") == "t"
    # A repeat is an explicit conflict, not an invented success or grant replacement.
    before = fingerprint()
    denied(ADMIN + enroll(1), "23505")
    denied(ADMIN + enroll(1, EMPTY), "23505")
    assert fingerprint() == before
    # Old draft API cannot demote a newly enrolled operator.
    denied(ADMIN + a["draft"](2, email(1)), "42501")
    # Use the current public recovery facade, not the closed F2B signature.
    draft = quiz_draft()
    parent = draft["id"]
    denied(who(1) + recovery["call"](draft, 1), "40001")
    foreign = quiz_draft()
    foreign["session"]["topic_id"] = "friends_names"
    denied(who(1) + recovery["call"](foreign, 2), "42501")
    recovery["absent"](draft)
    denied(who(1) + f"INSERT INTO public.kg_chart_quiz_sessions(id,user_id,language_code,topic_id,quiz_type) VALUES('{parent}',auth.uid(),'my','food','native_to_image');", "42501")
    recovery["absent"](draft)
    ack = json.loads(value(who(1) + recovery["call"](draft, 2)))
    assert ack == dict(session_id=parent, answer_count=len(draft["answers"]), expected_revision=2), ack
    recovery["verify"](draft)
    # Empty grants still have a positive restricted profile, never legacy.
    query(ADMIN + enroll(2, EMPTY))
    s = snapshot(2)
    assert s["mode"] == "restricted" and s["revision"] == 2
    assert s["languages"] == s["topics"] == s["features"] == []
    assert value(who(2) + "SELECT public.kg_chart_is_allowed() AND NOT public.kg_chart_u3b2_is_legacy();") == "t"
    assert value(who(2) + "SELECT count(*) FROM public.kg_chart_vocabulary;") == "0"
    assert value(f"SELECT epoch FROM {GATE} WHERE singleton;") == epoch
    assert {e: a["revision"](e) for e in prior} == prior
    print("F3A_NEW_RESTRICTED_AND_EMPTY_GRANTS_CURRENT_REVISION_REAL_RLS_QUIZ_PASS", flush=True)


def freeze_managed():
    before = fingerprint()
    for mutation in (
        f"DELETE FROM {P} WHERE email='{email(1)}';",
        f"UPDATE {P} SET mode='legacy' WHERE email='{email(1)}';",
        f"UPDATE {P} SET revision=1 WHERE email='{email(1)}';",
        f"DELETE FROM {U} WHERE email='{email(1)}';",
        f"UPDATE {U} SET role='admin' WHERE email='{email(1)}';",
        f"DELETE FROM auth.users WHERE id='{uid(1)}';",
        f"UPDATE auth.users SET email_confirmed_at=NULL WHERE id='{uid(1)}';",
        f"UPDATE auth.users SET email='{email(99)}' WHERE id='{uid(1)}';",
        f"INSERT INTO auth.users VALUES('{uid(51)}','{email(1).upper()}',now());",
        f"DELETE FROM {E} WHERE owner_id='{uid(1)}';",
        f"UPDATE {E} SET ready=false WHERE owner_id='{uid(1)}';",
        f"TRUNCATE {E};",
    ):
        denied(mutation, "42501")
    assert fingerprint() == before
    # Normal authorized grant replacement remains available, does not touch
    # the immutable identity binding, and rejects the old revision.
    query(ADMIN + a["publish"](2, EMPTY, email(1)))
    assert snapshot(1)["revision"] == 3 and snapshot(1)["languages"] == []
    draft = quiz_draft()
    # The final F2E2b facade denies missing language scope before testing
    # revisions. Both the old and current revision must fail after revoke.
    denied(who(1) + recovery["call"](draft, 2), "42501")
    denied(who(1) + recovery["call"](draft, 3), "42501")
    recovery["verify"](draft)
    assert value(f"SELECT ready FROM {E} WHERE owner_id='{uid(1)}';") == "t"
    print("F3A_MANAGED_DESTRUCTIVE_SHORTCUTS_BLOCKED_NORMAL_F2_GRANTS_HISTORY_PRESERVED_PASS", flush=True)


def concurrent_enrollment():
    holder = retry = None
    try:
        holder = start("f3a_enroll_holder", ADMIN + "BEGIN;" + enroll(3) +
                       "SELECT 'f2_ready';", hold=True)
        ready(holder)
        # A separate connection sees no partially approved account or grant.
        absent(3)
        denied_scope(3)
        retry = start("f3a_enroll_retry", ADMIN + "BEGIN;" + enroll(3) + "COMMIT;")
        wait_blocked("f3a_enroll_retry", "f3a_enroll_holder")
        finish(holder, "COMMIT;")
        finish(retry, state="23505")
        assert snapshot(3)["revision"] == 2
        assert value(f"SELECT count(*) FROM {AUDIT} WHERE email='{email(3)}';") == "1"
    finally:
        clean(retry, holder)

    holder = retry = None
    try:
        holder = start("f3a_rollback_holder", ADMIN + "BEGIN;" + enroll(4) +
                       "SELECT 'f2_ready';", hold=True)
        ready(holder)
        retry = start("f3a_rollback_retry", ADMIN + "BEGIN;" + enroll(4, EMPTY) + "COMMIT;")
        wait_blocked("f3a_rollback_retry", "f3a_rollback_holder")
        absent(4)
        denied_scope(4)
        finish(holder, "ROLLBACK;")
        finish(retry)
        assert snapshot(4)["languages"] == []
        assert snapshot(4)["revision"] == 2
        assert value(f"SELECT count(*) FROM {AUDIT} WHERE email='{email(4)}';") == "1"
    finally:
        clean(retry, holder)
    print("F3A_CONCURRENT_ENROLLMENT_COMMIT_ROLLBACK_AND_NO_VISIBLE_LEGACY_WINDOW_PASS", flush=True)


def concurrent_identity():
    holder = waiter = None
    try:
        # Identity editor first: after it commits, fresh enrollment must
        # observe the unconfirmed account and leave all grant tables empty.
        holder = start("f3a_identity_first", "BEGIN;" +
                       f"UPDATE auth.users SET email_confirmed_at=NULL WHERE id='{uid(9)}';" +
                       "SELECT 'f2_ready';", hold=True)
        ready(holder)
        waiter = start("f3a_identity_enroller", ADMIN + "BEGIN;" + enroll(9) + "COMMIT;")
        wait_blocked("f3a_identity_enroller", "f3a_identity_first")
        finish(holder, "COMMIT;")
        finish(waiter, state="42501")
        absent(9)
        denied_scope(9)
    finally:
        clean(waiter, holder)

    for n, isolation, state in ((10, "READ COMMITTED", "42501"), (11, "REPEATABLE READ", "40001")):
        holder = waiter = None
        h, w = f"f3a_enroll_{n}", f"f3a_identity_{n}"
        try:
            holder = start(h, ADMIN + "BEGIN;" + enroll(n) + "SELECT 'f2_ready';", hold=True)
            ready(holder)
            # Race a new duplicate of the same email with enrollment. The
            # pre-commit RR snapshot cannot insert a stale identity afterward.
            waiter = start(w, f"BEGIN ISOLATION LEVEL {isolation};SELECT count(*) FROM auth.users;" +
                           f"INSERT INTO auth.users VALUES('{uid(n+50)}','{email(n).upper()}',NULL);COMMIT;")
            wait_blocked(w, h)
            denied_scope(n)
            finish(holder, "COMMIT;")
            finish(waiter, state=state)
            assert snapshot(n)["revision"] == 2
            assert value(f"SELECT count(*) FROM auth.users WHERE lower(email)='{email(n)}';") == "1"
        finally:
            clean(waiter, holder)
    print("F3A_IDENTITY_EDITOR_FIRST_ENROLLMENT_FIRST_AND_STALE_REPEATABLE_READ_PASS", flush=True)


def main():
    assert value("SELECT current_database();") == "kg_u4b2_fixture"
    seed()
    privileges_and_rollback()
    staged_and_legacy()
    initial_enrollment()
    freeze_managed()
    concurrent_enrollment()
    concurrent_identity()
    print("F3A_FIXTURE_ONLY_PASS: no hosted identity, profile, grant, Edge, device or activation changes", flush=True)


if __name__ == "__main__":
    main()
