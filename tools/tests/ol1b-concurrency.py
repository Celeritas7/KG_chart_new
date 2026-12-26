#!/usr/bin/env python3
"""Real lock-order acceptance in the disposable, network-disabled CI database.

Run AFTER preservation checks: this harness deliberately commits invented
managed setup, source edits and learner work, then CI destroys the container.
No configurable host, credentials, project or production target is accepted.
"""
import json
import selectors
import subprocess
import time

DB = "kg_ol1a_fixture"
CONTAINER = "kg-ol1b-test-db"
ADMIN = "10000000-0000-0000-0000-000000000001"
JAPANESE = "10000000-0000-0000-0000-000000000002"
BURMESE = "10000000-0000-0000-0000-000000000003"
VOCAB = "20000000-0000-0000-0000-000000000001"
EMAIL = "japanese@example.invalid"
PROCESSES = []


def command(app):
    return ["docker", "exec", "-i", "-e", f"PGAPPNAME={app}", CONTAINER,
            "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", DB]


def run(sql, app="ol1b-observer"):
    return subprocess.check_output(command(app), input=sql, text=True, timeout=20).strip()


def begin(uid, isolation="READ COMMITTED"):
    return (f"BEGIN ISOLATION LEVEL {isolation};\nSET LOCAL ROLE authenticated;\n"
            f"SET LOCAL request.jwt.claim.sub='{uid}';\nSET LOCAL statement_timeout='20s';\n")


def committed(sql, uid=ADMIN):
    return run(begin(uid) + sql + "\nCOMMIT;\n")


def state(uid=JAPANESE, language="ja"):
    return json.loads(run(f"""SELECT jsonb_build_object(
      'revision',(SELECT p.revision FROM public.kg_chart_access_profiles p
        JOIN kg_chart_ol1b_private.learners l USING(email) WHERE l.uid='{uid}'),
      'version',coalesce((SELECT version FROM kg_chart_ol1b_private.record_versions
        WHERE uid='{uid}' AND record_key='rating:{language}:{VOCAB}'),0),
      'state',(SELECT state FROM kg_chart_ol1b_private.learners WHERE uid='{uid}'),
      'rating',(SELECT rating FROM public.kg_chart_user_ratings
        WHERE user_id='{uid}' AND vocabulary_id='{VOCAB}' AND language_code='{language}'))"""))


def save(event, current, rating=4, language="ja"):
    return ("SELECT public.kg_chart_ol1b_save_progress("
            f"{current['revision']},'{event}',{current['version']},'rating','{language}',"
            f"'{VOCAB}','{{\"rating\":{rating}}}');")


def event(index):
    return f"e1000000-0000-0000-0000-{index:012d}"


def lifecycle(revision, destination):
    return ("SELECT public.kg_chart_ol1b_learner_lifecycle("
            f"'{JAPANESE}','{EMAIL}',{revision},'{destination}');")


def regrant():
    current = state()
    return json.loads(committed(
        "SELECT public.kg_chart_ol1b_learner_lifecycle("
        f"'{JAPANESE}','{EMAIL}',{current['revision']},'active',ARRAY['ja'],"
        "'[{\"language_code\":\"ja\",\"topic_id\":\"food\"}]',ARRAY['chart','progress','quiz.words']);"))


def receipt_exists(eid):
    return run(f"SELECT EXISTS(SELECT 1 FROM kg_chart_ol1b_private.save_receipts WHERE event_id='{eid}')") == "t"


class Session:
    def __init__(self, name, uid, isolation="READ COMMITTED"):
        self.proc = subprocess.Popen(command("ol1b-" + name), stdin=subprocess.PIPE,
                                     stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                     text=True, bufsize=1)
        PROCESSES.append(self.proc)
        self.send("\\set VERBOSITY verbose\n" + begin(uid, isolation) + "SELECT pg_backend_pid();\n")
        self.pid = int(self.line())

    def send(self, sql):
        self.proc.stdin.write(sql + "\n")
        self.proc.stdin.flush()

    def line(self):
        with selectors.DefaultSelector() as watch:
            watch.register(self.proc.stdout, selectors.EVENT_READ)
            if not watch.select(20):
                raise AssertionError("Timed out waiting for database result")
            result = self.proc.stdout.readline().strip()
        if not result:
            self.proc.wait(timeout=5)
            raise AssertionError(self.proc.stderr.read() or "Unexpected empty database result")
        return result

    def query(self, sql):
        self.send(sql)
        return self.line()

    def waiting(self, sql):
        self.send(sql + "\nCOMMIT;\n")
        self.proc.stdin.close()
        self.proc.stdin = None

    def finish(self, expected_error=None, commit=False):
        if commit:
            self.send("COMMIT;\n")
            self.proc.stdin.close()
            self.proc.stdin = None
        out, error = self.proc.communicate(timeout=25)
        if expected_error is None:
            assert self.proc.returncode == 0, error
        else:
            assert self.proc.returncode != 0 and expected_error in error, (out, error)
        return out.strip()


def blocked(waiter, blocker):
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        if run(f"SELECT {blocker.pid}=ANY(pg_blocking_pids({waiter.pid}))") == "t":
            return
        assert waiter.proc.poll() is None, "Waiter exited without acquiring the required lock dependency"
        time.sleep(0.05)
    raise AssertionError("Actual pg_blocking_pids dependency not observed")


def setup():
    assert run("SELECT current_database()") == DB
    assert run("SELECT count(*) FROM kg_chart_ol1b_private.learners") == "0", "Fresh fixture required"
    run("""DO $$ BEGIN
      IF current_database()<>'kg_ol1a_fixture' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF;
      END $$;
      ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;""")
    for uid, email, language in [(JAPANESE, EMAIL, "ja"), (BURMESE, "burmese@example.invalid", "my")]:
        result = json.loads(committed(f"""WITH review AS MATERIALIZED (
          SELECT public.kg_chart_ol1b_review_learner('{uid}','{email}') AS body)
          SELECT public.kg_chart_ol1b_publish_learner('{uid}','{email}',body->>'digest',
            'isolated concurrency ownership review',(body->>'revision')::bigint,
            ARRAY['{language}'],'[{{"language_code":"{language}","topic_id":"food"}}]',
            ARRAY['chart','progress','quiz.words']) FROM review;"""))
        assert result["mode"] == "restricted" and result["state"] == "active", result


def independent_and_same_owner():
    current = state()
    first = Session("owner-first", JAPANESE)
    accepted = json.loads(first.query(save(event(1), current, 4)))
    second = Session("owner-second", JAPANESE)
    second.waiting(save(event(2), current, 5))
    blocked(second, first)
    # Both operations share the authorization gate. A different owner's row
    # remains available while the first owner holds its progress/profile locks.
    other = state(BURMESE, "my")
    committed(save(event(3), other, 3, "my"), BURMESE)
    assert receipt_exists(event(3))
    first.finish(commit=True)
    second.finish("40001")
    after = state()
    assert after["version"] == current["version"] + 1 and after["rating"] == 4, after
    assert receipt_exists(event(1)) and not receipt_exists(event(2)), accepted


def source_first(isolation, index):
    current = state()
    editor = Session("source-first-" + str(index), ADMIN)
    assert editor.query("UPDATE public.kg_chart_topic_translations SET title_native=title_native||' source-"
                        + str(index) + "' WHERE topic_id='food' AND language_code='ja' RETURNING topic_id;") == "food"
    writer = Session("source-writer-" + str(index), JAPANESE, isolation)
    # Explicit snapshot before the editor commits exercises stale RR behavior.
    assert int(writer.query("SELECT count(*) FROM public.kg_chart_access_profiles;")) >= 0
    writer.waiting(save(event(index), current, 5))
    blocked(writer, editor)
    editor.finish(commit=True)
    writer.finish("40001")
    after = state()
    assert after["revision"] == current["revision"] + 1, after
    assert after["version"] == current["version"] and after["rating"] == current["rating"], after
    assert not receipt_exists(event(index))


def writer_first_source():
    current = state()
    writer = Session("writer-before-source", JAPANESE)
    writer.query(save(event(6), current, 5))
    editor = Session("source-after-writer", ADMIN)
    editor.waiting("UPDATE public.kg_chart_topic_translations SET title_native=title_native||' writer-first' "
                   "WHERE topic_id='food' AND language_code='ja';")
    blocked(editor, writer)
    writer.finish(commit=True)
    editor.finish()
    after = state()
    assert after["revision"] == current["revision"] + 1 and after["version"] == current["version"] + 1, after
    assert after["rating"] == 5 and receipt_exists(event(6))
    # A preserved old receipt cannot be reissued as capture at the new revision.
    replay = Session("cross-revision-replay", JAPANESE)
    revised = dict(current, revision=after["revision"])
    replay.waiting(save(event(6), revised, 5))
    replay.finish("40001")


def lifecycle_first():
    current = state()
    closer = Session("disable-before-writer", ADMIN)
    result = json.loads(closer.query(lifecycle(current["revision"], "disabled")))
    writer = Session("writer-after-disable", JAPANESE)
    writer.waiting(save(event(7), current, 4))
    blocked(writer, closer)
    closer.finish(commit=True)
    writer.finish("42501")
    after = state()
    assert after["state"] == "disabled" and after["revision"] == current["revision"] + 1, (after, result)
    assert after["version"] == current["version"] and not receipt_exists(event(7))
    regrant()


def writer_first_revoke():
    current = state()
    writer = Session("writer-before-revoke", JAPANESE)
    writer.query(save(event(8), current, 2))
    closer = Session("revoke-after-writer", ADMIN)
    closer.waiting(lifecycle(current["revision"], "revoked"))
    blocked(closer, writer)
    writer.finish(commit=True)
    closer.finish()
    after = state()
    assert after["state"] == "revoked" and after["revision"] == current["revision"] + 1, after
    assert after["version"] == current["version"] + 1 and after["rating"] == 2, after
    assert receipt_exists(event(8))
    assert run(f"SELECT count(*) FROM public.kg_chart_users WHERE email='{EMAIL}'") == "0"
    assert committed("SELECT kg_chart_ol1b_private.caller() IS NULL;", JAPANESE) == "t"
    regrant()


if __name__ == "__main__":
    try:
        setup()
        independent_and_same_owner()
        source_first("READ COMMITTED", 4)
        source_first("REPEATABLE READ", 5)
        writer_first_source()
        lifecycle_first()
        writer_first_revoke()
        print("OL1B_CONCURRENCY_PASS: same-owner conflict, independent owner, source/writer both orders, "
              "RC/RR fence, lifecycle/writer both orders, preserved receipts")
    finally:
        for process in PROCESSES:
            if process.poll() is None:
                process.kill()
                process.wait(timeout=5)
