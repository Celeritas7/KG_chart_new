#!/usr/bin/env python3
"""F3B lifecycle tests, after F3A, fixed network-disabled disposable fixture."""
import json
import runpy
from pathlib import Path

root = Path(__file__).parent
a = runpy.run_path(str(root / "u4b2-f3a-atomic-enrollment.py"))
query, value, denied, start, ready, wait_blocked, finish, clean = (
    a[k] for k in ("query", "value", "denied", "start", "ready", "wait_blocked", "finish", "clean"))
uid, email, who, enroll, snapshot, denied_scope = (
    a[k] for k in ("uid", "email", "who", "enroll", "snapshot", "denied_scope"))
ADMIN, IDENTITY, ADMIN_ID, UID, EMAIL, P, U, E, AUDIT, SCOPE, EMPTY = (
    a[k] for k in ("ADMIN", "IDENTITY", "ADMIN_ID", "UID", "EMAIL", "P", "U", "E", "AUDIT", "SCOPE", "EMPTY"))
L = "kg_u4b2b_test_private.f3b_lifecycle"
A = "kg_u4b2b_test_private.f3b_lifecycle_audit"
ANCHOR = "kg_u4b2b_test_private.f3b_profile_anchor"
RPC = "public.kg_chart_f3b_learner_lifecycle"
SIG = RPC + "(uuid,text,bigint,text,text[],jsonb,text[])"
recovery = a["recovery"]


def call(n, revision, state, grants=None, address=None, owner=None):
    selection = "" if grants is None else "," + grants
    return f"SELECT {RPC}('{owner or uid(n)}','{address or email(n)}',{revision},'{state}'{selection});"


def rev(n):
    return int(value(f"SELECT revision FROM {P} WHERE email='{email(n)}';"))


def state(n):
    return value(f"SELECT state FROM {L} WHERE owner_id='{uid(n)}';")


def fingerprint():
    base = a["fingerprint"]()
    tables = (L, A, ANCHOR, "kg_u4b2b_test_private.f2e2b_path_evidence")
    fields = ", ".join(f"'{t}',(SELECT md5(coalesce(jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text)::text,'[]')) FROM {t} x)" for t in tables)
    base.update(json.loads(value(f"SELECT jsonb_build_object({fields});")))
    return base


def unchanged_history(before):
    after = fingerprint()
    allowed = {U, P, AUDIT, L, A, "auth.users", a["GATE"],
               "public.kg_chart_access_languages", "public.kg_chart_access_topics",
               "public.kg_chart_access_features"}
    assert {k: v for k, v in after.items() if k not in allowed} == {
        k: v for k, v in before.items() if k not in allowed}


def assert_transition(n, revision, old, new, grants=None, session=""):
    result = json.loads(value(ADMIN + session + call(n, revision, new, grants)))
    assert result == dict(owner_id=uid(n), email=email(n), actor_id=ADMIN_ID, mode="restricted",
                          previous_state=old, state=new, previous_revision=revision, revision=revision+1), result
    assert rev(n) == revision+1 and state(n) == new
    assert value(f"SELECT count(*) FROM {A} WHERE owner_id='{uid(n)}' AND revision={revision+1} AND from_state='{old}' AND to_state='{new}';") == "1"
    assert value(f"SELECT count(*) FROM {AUDIT} WHERE email='{email(n)}' AND revision={revision+1};") == "1"


def draft_for(n, number):
    d = a["quiz_draft"]()
    d["ownerId"] = uid(n)
    d["id"] = a["b"]["sid"](number)
    d["session"].update(id=d["id"], user_id=uid(n))
    for i, item in enumerate(d["answers"]):
        item.update(id=a["b"]["aid"](number+i), session_id=d["id"])
    return d


def privilege_and_guards():
    # F3A already left several enrolled and several unapproved identities.
    assert state(1) == state(2) == state(3) == "active"
    for role in ("anon", "service_role", "authenticated"):
        for table in (L, A, ANCHOR):
            assert value(f"SELECT has_table_privilege('{role}','{table}','SELECT,INSERT,UPDATE,DELETE,TRUNCATE');") == "f"
        expected = "t" if role == "authenticated" else "f"
        assert value(f"SELECT has_function_privilege('{role}','{SIG}','EXECUTE');") == expected
    n, r = 3, rev(3)
    before = fingerprint()
    for role in ("anon", "service_role"):
        denied(f"SET ROLE {role};" + call(n, r, "disabled"), "42501")
    denied(who(n) + call(n, r, "disabled"), "42501")
    denied(who(n).replace("'no'", "'yes'") + call(n, r, "disabled"), "42501")
    denied(ADMIN.replace("'yes'", "'no'") + call(n, r, "disabled"), "42501")
    denied(ADMIN + call(n, r, "disabled", owner=uid(2)), "42501")
    denied(ADMIN + call(n, r, "disabled", address=EMAIL), "42501")
    denied(ADMIN + call(n, r, "disabled", address=email(n).upper()), "22023")
    denied(ADMIN + call(n, r-1, "disabled"), "40001")
    denied(ADMIN + call(n, r, "legacy"), "22023")
    denied(ADMIN + call(n, r, "active", SCOPE), "22023")
    denied(ADMIN + call(n, r, "disabled", SCOPE), "22023")
    # Unbound pre-existing restricted profiles are not adopted from email.
    denied(ADMIN + call(n, int(a["a"]["revision"](EMAIL)), "revoked", address=EMAIL, owner=UID), "42501")
    for mutation in (
        f"DELETE FROM {P} WHERE email='{email(n)}';",
        f"UPDATE {P} SET mode='legacy' WHERE email='{email(n)}';",
        f"UPDATE {P} SET revision=1 WHERE email='{email(n)}';",
        f"DELETE FROM {U} WHERE email='{email(n)}';",
        f"UPDATE {U} SET role='admin' WHERE email='{email(n)}';",
        f"UPDATE {U} SET email='other@example.invalid' WHERE email='{email(n)}';",
        f"DELETE FROM auth.users WHERE id='{uid(n)}';",
        f"UPDATE auth.users SET email_confirmed_at=NULL WHERE id='{uid(n)}';",
        f"UPDATE auth.users SET email='new@example.invalid' WHERE id='{uid(n)}';",
        f"INSERT INTO auth.users VALUES('{uid(90)}','{email(n).upper()}',now());",
        f"UPDATE {L} SET state='revoked' WHERE owner_id='{uid(n)}';",
        f"DELETE FROM {L} WHERE owner_id='{uid(n)}';",
        f"DELETE FROM {ANCHOR} WHERE email='{email(n)}';",
        f"DELETE FROM {AUDIT} WHERE email='{email(n)}';",
        f"DELETE FROM {P} WHERE email='{EMAIL}';",
        f"DELETE FROM {U} WHERE email='{EMAIL}';",
        f"UPDATE {P} SET mode='legacy' WHERE email='{EMAIL}';",
        f"UPDATE {U} SET role='reviewer' WHERE email='{EMAIL}';",
        f"INSERT INTO auth.users VALUES('{uid(90)}','{EMAIL.upper()}',now());",
        f"TRUNCATE {L} CASCADE;", f"TRUNCATE {A};", f"TRUNCATE {ANCHOR} CASCADE;",
    ):
        denied(mutation, "42501")
    query(ADMIN + "BEGIN;" + call(n, r, "revoked") + "ROLLBACK;")
    assert fingerprint() == before
    reviewer = IDENTITY.replace(UID, "dddddddd-dddd-4ddd-8ddd-dddddddddddd")
    assert value(reviewer + "SELECT public.kg_chart_is_allowed() AND public.kg_chart_u3b2_is_legacy();") == "t"
    assert value(ADMIN + "SELECT public.kg_chart_is_allowed() AND public.kg_chart_is_admin();") == "t"
    print("F3B_PRIVILEGES_EXACT_IDENTITY_LEGACY_COMPATIBILITY_MODE_AND_DELETE_GUARDS_PASS", flush=True)


def lifecycle():
    n = 3
    r = rev(n)
    # Save actual sealed F1 work before any lifecycle change.
    d = draft_for(n, 93200)
    query(who(n) + recovery["call"](d, r))
    recovery["verify"](d)
    # Preserve original allowlist row including its surrogate ID and time.
    query(f"UPDATE {U} SET name='F3B synthetic retained name' WHERE email='{email(n)}';")
    original = value(f"SELECT to_jsonb(k) FROM {U} k WHERE email='{email(n)}';")
    before = fingerprint()
    prior_audit = value(f"SELECT jsonb_agg(to_jsonb(a) ORDER BY revision) FROM {AUDIT} a WHERE email='{email(n)}';")
    original_grants = snapshot(n)
    assert_transition(n, r, "active", "disabled")
    denied_scope(n)
    assert value(f"SELECT to_jsonb(k) FROM {U} k WHERE email='{email(n)}';") == original
    assert value(f"SELECT count(*) FROM public.kg_chart_access_languages WHERE email='{email(n)}';") == str(len(original_grants["languages"]))
    denied(who(n) + recovery["call"](d, r), "42501")
    denied(who(n) + recovery["call"](d, r+1), "42501")
    denied(ADMIN + a["a"]["publish"](r+1, SCOPE, email(n)), "42501")
    # Disabling permits confirmation loss/reconfirmation, not reassignment.
    query(f"UPDATE auth.users SET email_confirmed_at=NULL WHERE id='{uid(n)}';")
    denied(ADMIN + call(n, r+1, "active", SCOPE), "42501")
    denied(f"UPDATE auth.users SET email='new@example.invalid' WHERE id='{uid(n)}';", "42501")
    denied(f"INSERT INTO auth.users VALUES('{uid(91)}','{email(n).upper()}',now());", "42501")
    assert_transition(n, r+1, "disabled", "revoked")
    assert value(f"SELECT count(*) FROM {U} WHERE email='{email(n)}';") == "0"
    assert value(f"SELECT count(*) FROM {P} WHERE email='{email(n)}' AND mode='restricted';") == "1"
    assert value(f"SELECT jsonb_agg(to_jsonb(a) ORDER BY revision) FROM {AUDIT} a WHERE email='{email(n)}' AND revision<={r};") == prior_audit
    denied_scope(n)
    denied(ADMIN + call(n, r+2, "active", SCOPE), "42501")
    denied(f"INSERT INTO {U}(email,role) VALUES('{email(n)}','operator');", "42501")
    denied(f"INSERT INTO auth.users VALUES('{uid(91)}','{email(n).upper()}',now());", "42501")
    denied(f"DELETE FROM auth.users WHERE id='{uid(n)}';", "42501")
    query(f"UPDATE auth.users SET email_confirmed_at=clock_timestamp() WHERE id='{uid(n)}';")
    stable = fingerprint()
    denied(ADMIN + call(n, r+2, "active"), "22023")
    denied(ADMIN + call(n, r+2, "active", "ARRAY['no-such-language'],'[]'::jsonb,ARRAY['chart']"), "P0001")
    denied(ADMIN + call(n, r+2, "active", SCOPE, owner=uid(2)), "42501")
    denied(ADMIN + call(n, r+1, "active", SCOPE), "40001")
    query(ADMIN + "BEGIN;" + call(n, r+2, "active", SCOPE) + "ROLLBACK;")
    assert fingerprint() == stable
    # Exercise the same privileged staged admission failure as F3A, now
    # with a restored allowlist but before grant/state publication. An
    # incomplete lifecycle audit cannot commit even as fixture owner.
    claims = ADMIN.replace("SET ROLE authenticated;", "")
    staged = (f"UPDATE {a['GATE']} SET epoch=epoch WHERE singleton;"
              f"INSERT INTO {A}(owner_id,email,actor_id,from_state,to_state,previous_revision,revision,allowlist_row) "
              f"SELECT owner_id,email,'{ADMIN_ID}','revoked','active',{r+2},{r+3},allowlist_row FROM {A} "
              f"WHERE owner_id='{uid(n)}' AND revision={r+2};"
              f"INSERT INTO {U}(id,email,role,name,created_at) OVERRIDING SYSTEM VALUE "
              f"SELECT k.id,k.email,k.role,k.name,k.created_at FROM {A} intent "
              f"CROSS JOIN LATERAL jsonb_populate_record(NULL::{U},intent.allowlist_row) k "
              f"WHERE intent.owner_id='{uid(n)}' AND intent.revision={r+3};")
    assert value("BEGIN;" + claims + staged + who(n) +
                 "SELECT public.kg_chart_is_allowed() OR public.kg_chart_u3b2_is_legacy();ROLLBACK;") == "f"
    denied("BEGIN;" + claims + staged + "COMMIT;", "23514")
    assert fingerprint() == stable
    # Same owner, explicit EMPTY selection: restricted, no scope. Use a
    # different session timezone to check typed metadata equality.
    assert_transition(n, r+2, "revoked", "active", EMPTY, "SET TIME ZONE 'Asia/Tokyo';")
    assert value(f"SELECT to_jsonb(k) FROM {U} k WHERE email='{email(n)}';") == original
    s = snapshot(n)
    assert s["mode"] == "restricted" and s["revision"] == r+3
    assert s["languages"] == s["topics"] == s["features"] == []
    assert value(who(n) + "SELECT count(*) FROM public.kg_chart_vocabulary;") == "0"
    # Ordinary F2 publication works again only after explicit regrant.
    query(ADMIN + a["a"]["publish"](r+3, SCOPE, email(n)))
    assert snapshot(n)["revision"] == r+4
    denied(who(n) + recovery["call"](d, r), "40001")
    recovery["verify"](d)
    unchanged_history(before)
    new_d = draft_for(n, 93300)
    query(who(n) + recovery["call"](new_d, r+4))
    recovery["verify"](new_d)
    assert value(f"SELECT count(*) FROM {A} WHERE owner_id='{uid(n)}';") == "3"
    print("F3B_DISABLE_REVOKE_EXACT_ROW_REGRANT_EMPTY_SCOPE_REVISION_AND_QUIZ_HISTORY_PASS", flush=True)


def fresh_and_races():
    # F3A can still enroll a fresh identity after F3B installation, with
    # its original revision-2 contract and no added lifecycle receipt.
    n = 12
    assert json.loads(value(ADMIN + enroll(n)))["revision"] == 2
    assert state(n) == "active" and snapshot(n)["revision"] == 2
    holder = waiter = None
    try:
        holder = start("f3b_revoke_holder", ADMIN + "BEGIN;" + call(n, 2, "revoked") + "SELECT 'f2_ready';", hold=True)
        ready(holder)
        # External observers see the old committed restricted state.
        assert snapshot(n)["revision"] == 2
        d = draft_for(n, 93400)
        waiter = start("f3b_revoke_writer", who(n) + "BEGIN;" + recovery["call"](d, 2) + "COMMIT;")
        wait_blocked("f3b_revoke_writer", "f3b_revoke_holder")
        finish(holder, "COMMIT;")
        finish(waiter, state="42501")
        recovery["absent"](d)
        denied_scope(n)
    finally:
        clean(waiter, holder)

    holder = waiter = None
    try:
        holder = start("f3b_regrant_holder", ADMIN + "BEGIN;" + call(n, 3, "active", SCOPE) + "SELECT 'f2_ready';", hold=True)
        ready(holder)
        denied_scope(n)
        waiter = start("f3b_regrant_duplicate", ADMIN + "BEGIN;" + call(n, 3, "active", EMPTY) + "COMMIT;")
        wait_blocked("f3b_regrant_duplicate", "f3b_regrant_holder")
        finish(holder, "COMMIT;")
        finish(waiter, state="40001")
        assert snapshot(n)["revision"] == 4 and snapshot(n)["languages"] == ["my"]
    finally:
        clean(waiter, holder)

    holder = waiter = None
    try:
        d = draft_for(n, 93500)
        holder = start("f3b_writer_first", who(n) + "BEGIN;" + recovery["call"](d, 4) + "SELECT 'f2_ready';", hold=True)
        ready(holder)
        waiter = start("f3b_disable_waiter", ADMIN + "BEGIN;" + call(n, 4, "disabled") + "COMMIT;")
        wait_blocked("f3b_disable_waiter", "f3b_writer_first")
        finish(holder, "COMMIT;")
        finish(waiter)
        recovery["verify"](d)
        denied_scope(n)
        assert rev(n) == 5
    finally:
        clean(waiter, holder)

    holder = waiter = None
    try:
        holder = start("f3b_restore_rollback", ADMIN + "BEGIN;" + call(n, 5, "active", SCOPE) + "SELECT 'f2_ready';", hold=True)
        ready(holder)
        waiter = start("f3b_restore_after_rollback", ADMIN + "BEGIN;" + call(n, 5, "active", EMPTY) + "COMMIT;")
        wait_blocked("f3b_restore_after_rollback", "f3b_restore_rollback")
        denied_scope(n)
        finish(holder, "ROLLBACK;")
        finish(waiter)
        assert snapshot(n)["revision"] == 6 and snapshot(n)["languages"] == []
    finally:
        clean(waiter, holder)

    holder = waiter = None
    try:
        holder = start("f3b_rr_holder", ADMIN + "BEGIN;" + call(n, 6, "revoked") + "SELECT 'f2_ready';", hold=True)
        ready(holder)
        waiter = start("f3b_rr_stale", ADMIN + "BEGIN ISOLATION LEVEL REPEATABLE READ;SELECT count(*) FROM public.kg_chart_access_profiles;" + call(n, 6, "disabled") + "COMMIT;")
        wait_blocked("f3b_rr_stale", "f3b_rr_holder")
        finish(holder, "COMMIT;")
        finish(waiter, state="40001")
        assert state(n) == "revoked" and rev(n) == 7
        denied_scope(n)
    finally:
        clean(waiter, holder)
    holder = waiter = None
    try:
        # Identity editor wins the common gate: an unconfirmed original
        # account must not be regranted by a waiter with stale identity.
        holder = start("f3b_confirmation_editor", "BEGIN;" +
                       f"UPDATE auth.users SET email_confirmed_at=NULL WHERE id='{uid(n)}';" +
                       "SELECT 'f2_ready';", hold=True)
        ready(holder)
        waiter = start("f3b_confirmation_regrant", ADMIN + "BEGIN;" + call(n, 7, "active", SCOPE) + "COMMIT;")
        wait_blocked("f3b_confirmation_regrant", "f3b_confirmation_editor")
        finish(holder, "COMMIT;")
        finish(waiter, state="42501")
        assert state(n) == "revoked" and rev(n) == 7
        denied_scope(n)
        query(f"UPDATE auth.users SET email_confirmed_at=clock_timestamp() WHERE id='{uid(n)}';")
    finally:
        clean(waiter, holder)
    holder = waiter = None
    try:
        # An administrator who loses authority while waiting cannot
        # complete a previously authorized lifecycle request.
        holder = start("f3b_admin_editor", "BEGIN;" +
                       f"UPDATE {U} SET role='reviewer' WHERE email='admin@example.invalid';" +
                       "SELECT 'f2_ready';", hold=True)
        ready(holder)
        waiter = start("f3b_demoted_admin", ADMIN + "BEGIN;" + call(n, 7, "active", SCOPE) + "COMMIT;")
        wait_blocked("f3b_demoted_admin", "f3b_admin_editor")
        finish(holder, "COMMIT;")
        finish(waiter, state="42501")
        assert state(n) == "revoked" and rev(n) == 7
        denied_scope(n)
    finally:
        clean(waiter, holder)
        query(f"UPDATE {U} SET role='admin' WHERE email='admin@example.invalid';")
    print("F3B_FUTURE_F3A_ENROLLMENT_REVOKER_WRITER_BOTH_ORDERS_CONCURRENT_REGRANT_ROLLBACK_RR_IDENTITY_ADMIN_PASS", flush=True)


def main():
    assert value("SELECT current_database();") == "kg_u4b2_fixture"
    privilege_and_guards()
    lifecycle()
    fresh_and_races()
    print("F3B_FIXTURE_ONLY_PASS: no production lifecycle or activation", flush=True)


if __name__ == "__main__":
    main()
