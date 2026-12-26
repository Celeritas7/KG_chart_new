#!/usr/bin/env python3
"""F2E2g: verified admin snapshots and unchanged E2 mutation/readback contract.

Uses only the fixed, network-disabled disposable Docker fixture inherited
from the historical tests. No arbitrary host, URL, credentials or real data.
"""
import json
import runpy
from pathlib import Path

root = Path(__file__).parent
a = runpy.run_path(str(root / "u4b2-f2a-existing-profile-protocol.py"))
e = runpy.run_path(str(root / "u4b2-f2d3e2-admin-path-controls.py"))
query, value, denied, start, ready, wait_blocked, finish, clean = (
    a[k] for k in ("query", "value", "denied", "start", "ready", "wait_blocked", "finish", "clean"))
UID, OTHER, EMAIL, OTHER_EMAIL, IDENTITY, OTHER_IDENTITY, ADMIN, NONE = (
    a[k] for k in ("UID", "OTHER", "EMAIL", "OTHER_EMAIL", "IDENTITY", "OTHER_IDENTITY", "ADMIN", "NONE"))
revision, publish = a["revision"], a["publish"]
lit, target, history = e["lit"], e["target"], e["history"]
ADMIN_ID = e["ADMIN_ID"]
READ = "public.kg_chart_f2_admin_path_snapshot"
RPC = e["RPC"]
U, R, L, E = (e[k] for k in ("U", "R", "L", "E"))
P = "public.kg_chart_access_profiles"
GATE = "kg_u4b2b_test_private.f2d_authorization_gate"
KEYS = {"actor_id", "owner_id", "email", "mode", "permission_revision", "language_code",
        "language_allowed", "allowed_topics", "manual_unlocks", "applicable_unlocks", "reset_at", "level"}


def read_sql(email=EMAIL, lang="my"):
    return f"SELECT {READ}({lit(email)},{lit(lang)});"


def snapshot(email=EMAIL, lang="my", who=ADMIN):
    result = json.loads(value(who + read_sql(email, lang)))
    assert set(result) == KEYS, result
    assert result["actor_id"] == ADMIN_ID and result["email"] == email.strip().lower()
    assert result["mode"] == "restricted" and result["language_code"] == lang
    assert isinstance(result["permission_revision"], int) and result["permission_revision"] > 0
    assert isinstance(result["language_allowed"], bool)
    for key in ("allowed_topics", "manual_unlocks", "applicable_unlocks"):
        assert result[key] == sorted(set(result[key])), result
        assert all(isinstance(x, str) for x in result[key]), result
    if result["level"] is not None:
        assert set(result["level"]) == {"level", "unlocked", "version", "admin_cutoff_at"}
    return result


def event(n):
    return f"99949700-0000-4000-8000-{n:012d}"


def mutation(n, operation, changes):
    return f"SELECT {RPC}('{event(n)}',{lit(operation)},{lit(json.dumps(changes))}::jsonb);"


def apply(n, operation, changes):
    result = json.loads(value(ADMIN + mutation(n, operation, changes)))
    assert set(result) == {"event_id", "operation", "results", "replayed"}
    assert result["event_id"] == event(n) and result["operation"] == operation and result["replayed"] is False
    return result


def replay(n, operation, changes, original):
    assert json.loads(value(ADMIN + mutation(n, operation, changes))) == dict(original, replayed=True)


def rolled_snapshot(setup, email=EMAIL, lang="my"):
    return json.loads(value("BEGIN;" + setup + ADMIN + read_sql(email, lang) + "ROLLBACK;"))


def fingerprint():
    tables = ("auth.users", "public.kg_chart_users", P, "public.kg_chart_access_languages",
              "public.kg_chart_access_topics", "public.kg_chart_access_features", U, R, L, E,
              "kg_u4b2b_test_private.f2d3e1_global_audit", "kg_u4b2b_test_private.f2d3e2_bypass_version")
    return {t: value(f"SELECT md5(coalesce(jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text)::text,'[]')) FROM {t} x;")
            for t in tables}


def verify_identity_and_read_only():
    before = fingerprint()
    for role in ("anon", "service_role"):
        assert value(f"SELECT has_function_privilege('{role}','{READ}(text,text)','EXECUTE');") == "f"
        denied(f"SET ROLE {role};" + read_sql(), "42501")
    assert value(f"SELECT has_function_privilege('authenticated','{READ}(text,text)','EXECUTE');") == "t"
    for role in ("anon", "authenticated", "service_role"):
        assert value(f"SELECT has_table_privilege('{role}','auth.users','SELECT,INSERT,UPDATE,DELETE');") == "f"
        for table in (E, "kg_u4b2b_test_private.f2d3e1_global_audit", "kg_u4b2b_test_private.f2d3e2_bypass_version"):
            assert value(f"SELECT has_table_privilege('{role}','{table}','SELECT,INSERT,UPDATE,DELETE');") == "f"
    assert value(f"SELECT prosecdef AND provolatile='v' AND proconfig @> ARRAY['search_path=pg_catalog'] "
                 "AND EXISTS(SELECT 1 FROM unnest(proconfig) setting WHERE lower(setting)='timezone=utc') "
                 f"FROM pg_proc WHERE oid='{READ}(text,text)'::regprocedure;") == "t"
    denied(IDENTITY + read_sql(), "42501")
    denied(IDENTITY.replace("'no'", "'yes'") + read_sql(), "42501")
    denied(ADMIN.replace("'yes'", "'no'") + read_sql(), "42501")
    for uid in ("", "dddddddd-dddd-4ddd-8ddd-dddddddddddd", "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
                "ffffffff-ffff-4fff-8fff-ffffffffffff"):
        denied(ADMIN.replace(ADMIN_ID, uid) + read_sql(), "42501")
    for email in ("missing@example.invalid", "admin@example.invalid", "reviewer@example.invalid",
                  "unapproved@example.invalid", "notconfirmed@example.invalid"):
        denied(ADMIN + read_sql(email), "42501")
    for setup in (
        f"UPDATE auth.users SET email_confirmed_at=NULL WHERE id='{UID}';",
        f"UPDATE public.kg_chart_users SET role='reviewer' WHERE email='{EMAIL}';",
        f"UPDATE {P} SET mode='legacy' WHERE email='{EMAIL}';",
        f"DELETE FROM {P} WHERE email='{EMAIL}';",
    ):
        denied("BEGIN;" + setup + ADMIN + read_sql() + "ROLLBACK;", "42501")
    # A same-email Auth duplicate is unavailable even when only one row is
    # confirmed. It must never silently choose the first or last UUID.
    for confirmed in ("now()", "NULL"):
        setup = ("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES"
                 f"('99949700-0000-4000-9000-000000000001','{EMAIL.upper()}',{confirmed});")
        denied("BEGIN;" + setup + ADMIN + read_sql() + "ROLLBACK;", "42501")
    for email, lang in (("", "my"), ("a", "my"), ("a" * 255 + "@example.invalid", "my"),
                        (EMAIL, ""), (EMAIL, "MY"), (EMAIL, "my,ja"), (EMAIL, "my%")):
        denied(ADMIN + read_sql(email, lang), "22023")
    denied(ADMIN + f"SELECT {READ}(NULL,'my');", "22023")
    denied(ADMIN + f"SELECT {READ}('{EMAIL}',NULL);", "22023")
    # SQL wildcards remain ordinary exact email input, never search terms.
    denied(ADMIN + read_sql("%@example.invalid"), "42501")
    s = snapshot("  " + EMAIL.upper() + "  ")
    assert s["owner_id"] == UID and s["permission_revision"] == int(revision())
    assert snapshot(OTHER_EMAIL)["owner_id"] == OTHER
    assert fingerprint() == before
    print("F2E2G_VERIFIED_ADMIN_TARGET_IDENTITY_PRIVILEGES_AND_READ_ONLY_PASS")


def verify_scope_and_history():
    before = history()
    query(f"INSERT INTO {U}(email,language_code,topic_id) VALUES"
          f"('{EMAIL}','my','retired_topic'),('{EMAIL}','my','friends_names'),('{EMAIL}','*','food') "
          "ON CONFLICT DO NOTHING;")
    s = snapshot()
    assert s["language_allowed"] and s["allowed_topics"] == ["colours", "food"], s
    assert {"retired_topic", "friends_names"} <= set(s["manual_unlocks"])
    assert "food" in s["applicable_unlocks"] and "friends_names" not in s["applicable_unlocks"]
    assert "retired_topic" not in s["allowed_topics"] and "retired_topic" not in s["applicable_unlocks"]
    assert "friends_names" in snapshot(OTHER_EMAIL)["allowed_topics"]
    wildcard = snapshot(lang="*")
    assert wildcard["language_allowed"] and wildcard["level"] is None
    assert "food" in wildcard["manual_unlocks"] and "retired_topic" not in wildcard["manual_unlocks"]
    denied_language = snapshot(lang="ja")
    assert denied_language["language_allowed"] is False and denied_language["level"] is None
    assert denied_language["allowed_topics"] == [] and denied_language["applicable_unlocks"] == []
    # Exact wildcard control readback excludes concrete-only stored overrides.
    raw = rolled_snapshot(f"INSERT INTO {U} VALUES('{EMAIL}','ja','retired_ja');", lang="ja")
    assert raw["manual_unlocks"] == ["retired_ja"] and not raw["language_allowed"]
    no_grants = rolled_snapshot(ADMIN + publish(int(revision()), NONE), lang="*")
    assert no_grants["language_allowed"] is True and no_grants["allowed_topics"] == []
    assert no_grants["applicable_unlocks"] == [] and no_grants["level"] is None
    assert "food" in no_grants["manual_unlocks"]
    no_quiz = rolled_snapshot(f"DELETE FROM public.kg_chart_access_features WHERE email='{EMAIL}' AND feature_key='quiz.words';")
    assert no_quiz["language_allowed"] and no_quiz["level"] is None
    no_catalog = rolled_snapshot("UPDATE public.kg_chart_access_feature_catalog SET is_active=false WHERE feature_key='quiz.words';")
    assert no_catalog["level"] is None
    hidden = rolled_snapshot("UPDATE public.kg_chart_topics SET is_hidden=true WHERE id='food';")
    assert "food" not in hidden["allowed_topics"] and "food" not in hidden["applicable_unlocks"]
    inactive = rolled_snapshot("UPDATE public.kg_chart_languages SET is_active=false WHERE code='my';")
    assert not inactive["language_allowed"] and inactive["allowed_topics"] == [] and inactive["level"] is None
    # Default baseline is projected, never inserted by a supposedly read API.
    query(f"""BEGIN; DELETE FROM {L} WHERE email='{EMAIL}' AND language_code='my';
      {ADMIN} DO $$ DECLARE s jsonb; BEGIN
        s:={READ}('{EMAIL}','my');
        IF s->'level'<>'{{"level":1,"unlocked":1,"version":0,"admin_cutoff_at":null}}'::jsonb
           OR EXISTS(SELECT 1 FROM {L} WHERE email='{EMAIL}' AND language_code='my') THEN
          RAISE EXCEPTION 'Snapshot inserted or changed absent level'; END IF;
      END $$; ROLLBACK;""")
    # Applicable reset cutoff exactly follows E2: concrete language plus
    # wildcard/global rows; wildcard snapshot takes the max across languages.
    for lang, expected in (("my", "2020-01-03"), ("ja", "2020-01-05"), ("*", "2020-01-05")):
        setup = (f"DELETE FROM {R} WHERE email='{EMAIL}' OR email IS NULL;"
                 f"INSERT INTO {R}(email,language_code,reset_at) VALUES"
                 "(NULL,'*','2020-01-01'),(NULL,'my','2020-01-03'),"
                 f"('{EMAIL}','my','2020-01-02'),('{EMAIL}','ja','2020-01-05');")
        assert rolled_snapshot(setup, lang=lang)["reset_at"].startswith(expected)
    for bad in ({}, [None], [{"emails": None}], [{"emails": [1]}], [{"sentence_groups": {}}],
                [{"sentence_groups": [None]}], [{"topic_id": 9}], [{"language_code": {}}]):
        setup = f"UPDATE public.kg_chart_settings SET value={lit(json.dumps(bad))}::jsonb WHERE key='private_lessons';"
        denied("BEGIN;" + setup + ADMIN + read_sql() + "ROLLBACK;", "22023")
    for bad in ("level=0", "unlocked=5", "level=4,unlocked=1", "f2_admin_cutoff_at='infinity'"):
        denied("BEGIN;" + f"UPDATE {L} SET {bad} WHERE email='{EMAIL}' AND language_code='my';" +
               ADMIN + read_sql() + "ROLLBACK;", "22023")
    assert history() == before
    print("F2E2G_PRIVATE_SCOPE_WILDCARD_REVOKED_BASELINE_AND_NO_DEFAULT_WRITE_PASS")


def verify_mutation_readback():
    before, other = history(), snapshot(OTHER_EMAIL)
    s = snapshot()
    # A revoked/private historical exact row can be removed, never re-added.
    changes = [target(s["permission_revision"], topic_id="friends_names", enabled=False)]
    original = apply(1, "manual_unlock", changes)
    s = snapshot()
    assert s["permission_revision"] == original["results"][0]["permission_revision"]
    assert "friends_names" not in s["manual_unlocks"]
    replay(1, "manual_unlock", changes, original)
    denied(ADMIN + mutation(2, "manual_unlock", [target(s["permission_revision"], topic_id="friends_names", enabled=True)]), "42501")
    # Reset is append-only and acknowledges its original exact request after
    # its own revision increment. A later reset does not rewrite that receipt.
    changes = [target(s["permission_revision"], lang="*")]
    reset = apply(3, "path_reset", changes)
    state = snapshot()
    assert state["reset_at"] == reset["results"][0]["after"]["reset_at"]
    assert state["permission_revision"] == s["permission_revision"] + 1
    count = value(f"SELECT count(*) FROM {R};")
    replay(3, "path_reset", changes, reset)
    assert value(f"SELECT count(*) FROM {R};") == count
    later = apply(4, "path_reset", [target(state["permission_revision"])])
    replay(3, "path_reset", changes, reset)
    assert snapshot()["reset_at"] == later["results"][0]["after"]["reset_at"]
    assert snapshot()["reset_at"] != reset["results"][0]["after"]["reset_at"]
    denied(ADMIN + mutation(3, "path_reset", [target(snapshot()["permission_revision"], lang="*")]), "23505")
    # Level baseline includes its independent version. Permission revision
    # alone must not conceal concurrent learner difficulty changes.
    s = snapshot()
    ceiling = 1 if s["level"]["unlocked"] != 1 else 3
    changes = [target(s["permission_revision"], unlocked=ceiling, expected_level_version=s["level"]["version"])]
    override = apply(5, "level_override", changes)
    new = snapshot()
    assert new["level"] == override["results"][0]["after"]
    assert new["permission_revision"] == s["permission_revision"] + 1
    assert new["level"]["version"] == s["level"]["version"] + 1
    replay(5, "level_override", changes, override)
    denied(ADMIN + mutation(6, "level_override", [target(new["permission_revision"], unlocked=4,
           expected_level_version=s["level"]["version"])]), "40001")
    unchanged = apply(7, "level_override", [target(new["permission_revision"], unlocked=ceiling,
                      expected_level_version=new["level"]["version"])])
    assert unchanged["results"][0]["changed"] is False and snapshot() == new
    # Exact replay is historical acknowledgement, not a new authorization
    # projection: target lookup occurs after replay in the reviewed E2 RPC.
    historical = json.loads(value(f"BEGIN; UPDATE {P} SET mode='legacy' WHERE email='{EMAIL}';" +
                                 ADMIN + mutation(5, "level_override", changes) + "ROLLBACK;"))
    assert historical == dict(override, replayed=True)
    denied(f"BEGIN; UPDATE {P} SET mode='legacy' WHERE email='{EMAIL}';" + ADMIN + read_sql() + "ROLLBACK;", "42501")
    assert snapshot(OTHER_EMAIL) == other and history() == before
    print("F2E2G_EXACT_REPLAY_HISTORICAL_RECEIPTS_CURRENT_READBACK_AND_HISTORY_PASS")


def verify_concurrency():
    before = history()
    rev = int(revision())
    holder = waiter = None
    try:
        holder = start("f2e2g_reader", ADMIN + "BEGIN;" + read_sql() + "SELECT 'f2_ready';", hold=True)
        ready(holder)
        waiter = start("f2e2g_admin", ADMIN + "BEGIN;" + mutation(20, "path_reset", [target(rev)]) + "COMMIT;")
        wait_blocked("f2e2g_admin", "f2e2g_reader")
        assert int(revision()) == rev
        finish(holder, "COMMIT;")
        finish(waiter)
    finally:
        clean(waiter, holder)
    assert snapshot()["permission_revision"] == rev + 1
    rev += 1
    holder = waiter = None
    try:
        holder = start("f2e2g_admin", ADMIN + "BEGIN;" + mutation(21, "path_reset", [target(rev)]) +
                       "SELECT 'f2_ready';", hold=True)
        ready(holder)
        check = (f"DO $$ DECLARE s jsonb; BEGIN s:={READ}('{EMAIL}','my');"
                 f"IF (s->>'permission_revision')::bigint<>{rev + 1} OR s->>'reset_at' IS NULL THEN "
                 "RAISE EXCEPTION 'Reader retained stale state across admin gate'; END IF; END $$;")
        waiter = start("f2e2g_reader", ADMIN + "BEGIN;" + check + "COMMIT;")
        wait_blocked("f2e2g_reader", "f2e2g_admin")
        finish(holder, "COMMIT;")
        finish(waiter)
    finally:
        clean(waiter, holder)
    # Grant publication holds the same shared gate but an exclusive target
    # profile lock. The waiting read must see its newly revoked baseline.
    rev = int(revision())
    holder = waiter = None
    try:
        holder = start("f2e2g_grants", ADMIN + "BEGIN;" + publish(rev, NONE) + "SELECT 'f2_ready';", hold=True)
        ready(holder)
        check = (f"DO $$ DECLARE s jsonb; BEGIN s:={READ}('{EMAIL}','my');"
                 f"IF (s->>'permission_revision')::bigint<>{rev + 1} OR (s->>'language_allowed')::boolean "
                 "OR s->'allowed_topics'<>'[]'::jsonb OR s->'level'<>'null'::jsonb THEN "
                 "RAISE EXCEPTION 'Reader retained stale grant projection'; END IF; END $$;")
        waiter = start("f2e2g_reader", ADMIN + "BEGIN;" + check + "COMMIT;")
        wait_blocked("f2e2g_reader", "f2e2g_grants")
        finish(holder, "COMMIT;")
        finish(waiter)
    finally:
        clean(waiter, holder)
    assert not snapshot()["language_allowed"]
    query(ADMIN + publish(int(revision()), e["GRANTS"]))
    # A reader that passed its initial check still verifies admin authority
    # after the gate. This is a temporary fixture probe, not F3 activation.
    holder = waiter = None
    try:
        holder = start("f2e2g_admin_identity", "BEGIN;" + f"SELECT 1 FROM {GATE} WHERE singleton FOR UPDATE;"
                       "UPDATE public.kg_chart_users SET role='operator' WHERE email='admin@example.invalid';"
                       "SELECT 'f2_ready';", hold=True)
        ready(holder)
        waiter = start("f2e2g_reader", ADMIN + read_sql())
        wait_blocked("f2e2g_reader", "f2e2g_admin_identity")
        finish(holder, "COMMIT;")
        finish(waiter, state="42501")
    finally:
        clean(waiter, holder)
        query("UPDATE public.kg_chart_users SET role='admin' WHERE email='admin@example.invalid';")
    assert snapshot()["owner_id"] == UID and history() == before
    print("F2E2G_SHARED_GATE_PROFILE_LOCK_ADMIN_RECHECK_AND_CONCURRENT_READBACK_PASS")


def main():
    assert value("SELECT current_database();") == "kg_u4b2_fixture"
    # Only existing fictional learners are used; no enrollment or new profile.
    private = [{"topic_id": "friends_names", "language_code": "my", "emails": [OTHER_EMAIL]}]
    query(ADMIN + "UPDATE public.kg_chart_settings SET value=" + lit(json.dumps(private)) +
          "::jsonb WHERE key='private_lessons';")
    query(ADMIN + publish(int(revision()), e["GRANTS"]) +
          publish(int(revision(OTHER_EMAIL)), e["GRANTS"], OTHER_EMAIL))
    verify_identity_and_read_only()
    verify_scope_and_history()
    verify_mutation_readback()
    verify_concurrency()
    print("F2E2G_FIXTURE_ONLY_PASS: no live data, raw identity grants, deployment or gate activation")


if __name__ == "__main__":
    main()
