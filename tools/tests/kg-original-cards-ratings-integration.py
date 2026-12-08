#!/usr/bin/env python3
"""C2 real PostgreSQL 17 qualification in a disposable network-isolated container.

No configurable host, database URL, token, credentials or hosted fallback.
The fictional fixture is discarded, including all concurrency test commits.
"""
import hashlib
import importlib.util
import json
import posixpath
from pathlib import Path
import re
import shutil
import subprocess
import time
import uuid

ROOT = Path(__file__).resolve().parents[2]
BUNDLE_SHA256 = "d185d63b1970ebcd223241faab34544db95f355f61d9bd6b54e9b1b7571b850c"
ANCHOR = "-- Both exact canonical feature sets retain the prior language/topic validation."
LEARNER = "10000000-0000-0000-0000-000000000006"
OTHER = "10000000-0000-0000-0000-000000000002"
WORD = "20000000-0000-0000-0000-000000000002"


def run(args, *, data=None, check=True):
    result = subprocess.run(args, input=data, capture_output=True, cwd=ROOT)
    if check and result.returncode:
        raise RuntimeError(result.stdout.decode(errors="replace") + result.stderr.decode(errors="replace"))
    return result


def includes(source):
    return re.sub(r"(?m)^\\ir (?!/)(\S+)$",
                  lambda m: r"\ir /repo/" + posixpath.normpath("tools/tests/" + m.group(1)), source)


def concurrency(container, sql, historical):
    # The historical suite leaves only its committed fictional fasttrack setup.
    # Reuse its unchanged transaction prefix; do not rerun/create global roles.
    start = historical.index("BEGIN;\nCREATE FUNCTION pg_temp.quiz_assert")
    prefix = historical[start:historical.index(ANCHOR)]
    setup = includes(prefix) + r"""
\ir /repo/sql/kg-chart-restricted-cards.sql
\ir /repo/sql/kg-chart-original-cards-ratings.sql
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.kg_chart_ol2_admin_managed_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid');
 PERFORM public.kg_chart_ol1b_replace_grants('10000000-0000-0000-0000-000000000006','outsider@example.invalid',
  (r->>'revision')::bigint,ARRAY['my'],'[{"language_code":"my","topic_id":"food"}]',ARRAY['cards','chart']);
 r:=public.kg_chart_ol1b_review_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid');
 PERFORM public.kg_chart_ol1b_publish_learner('10000000-0000-0000-0000-000000000002','japanese@example.invalid',
  r->>'digest','Fictional Cards concurrent ownership',(r->>'revision')::bigint,ARRAY['my'],
  '[{"language_code":"my","topic_id":"food"}]',ARRAY['cards','chart']);
END $$;
RESET ROLE;
COMMIT;
"""
    sql("postgres", setup.encode())
    spec = importlib.util.spec_from_file_location("cards_concurrent_fixture", ROOT / "tools/tests/ol1b-concurrency.py")
    f = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(f)
    f.CONTAINER, f.DB, f.JAPANESE, f.EMAIL, f.VOCAB = container, "postgres", LEARNER, "outsider@example.invalid", WORD

    def begin(uid, isolation="READ COMMITTED"):
        role = "kg_chart_fasttrack_guest" if uid == LEARNER else "authenticated"
        return (f"BEGIN ISOLATION LEVEL {isolation};\nSET LOCAL ROLE {role};\n"
                f"SET LOCAL request.jwt.claim.sub='{uid}';\nSET LOCAL statement_timeout='20s';\n")

    f.begin = begin

    def state(uid=LEARNER):
        return f.state(uid, "my")

    def save(index, current, rating):
        value = "NULL" if rating is None else str(rating)
        return ("SELECT public.kg_chart_ol2_save_card_rating("
                f"{current['revision']},'{f.event(index)}',{current['version']},'my','{WORD}',{value});")

    def read(current):
        return ("SELECT public.kg_chart_ol2_cards_rating_state("
                f"{current['revision']},'my',ARRAY['{WORD}'::uuid]);")

    try:
        # Actual first insert: second stale insert waits, then conflicts, never 23505/500.
        initial = state()
        assert initial["version"] == 0 and initial["rating"] is None, initial
        first = f.Session("cards-first-insert", LEARNER)
        first.query(save(901, initial, 2))
        stale = f.Session("cards-concurrent-first-insert", LEARNER)
        stale.waiting(save(902, initial, 5))
        f.blocked(stale, first)
        # Another owner's same word and same event UUID proceeds independently.
        f.committed(save(901, state(OTHER), 1), OTHER)
        first.finish(commit=True)
        stale.finish("PT409")
        assert state()["rating"] == 2 and state()["version"] == 1
        assert state(OTHER)["rating"] == 1 and state(OTHER)["version"] == 1
        assert not f.receipt_exists(f.event(902))

        # Two delivery attempts of the identical event have one immutable receipt.
        current = state()
        sender = f.Session("cards-original-delivery", LEARNER)
        original = json.loads(sender.query(save(903, current, 3)))
        retry = f.Session("cards-retry-same-event", LEARNER)
        retry.waiting(save(903, current, 3))
        f.blocked(retry, sender)
        sender.finish(commit=True)
        replay = json.loads(retry.finish())
        assert replay == original and state()["version"] == 2
        assert f.run("SELECT count(*) FROM kg_chart_ol1b_private.save_receipts "
                     f"WHERE uid='{LEARNER}' AND kind='cards.rating' AND event_id='{f.event(903)}'") == "1"

        # An Undo captured before another device writes cannot undo that later write.
        current = state()
        writer = f.Session("cards-newer-rating", LEARNER)
        writer.query(save(904, current, 4))
        undo = f.Session("cards-stale-undo", LEARNER)
        undo.waiting(save(905, current, None))
        f.blocked(undo, writer)
        writer.finish(commit=True)
        undo.finish("PT409")
        assert state()["rating"] == 4 and state()["version"] == 3
        assert not f.receipt_exists(f.event(905))

        # A source/permission revision that commits before a waiting read is observed.
        current = state()
        editor = f.Session("cards-source-first", f.ADMIN)
        assert editor.query("UPDATE public.kg_chart_topic_translations SET title_native=title_native||' C2' "
                            "WHERE topic_id='food' AND language_code='my' RETURNING topic_id;") == "food"
        reader = f.Session("cards-read-after-source", LEARNER)
        reader.waiting(read(current))
        f.blocked(reader, editor)
        editor.finish(commit=True)
        reader.finish("PT409")
        assert state()["version"] == current["version"]
        assert state()["revision"] == current["revision"] + 1

        # Reject transaction snapshots that cannot guarantee fresh post-wait scope.
        reader = f.Session("cards-repeatable-read", LEARNER, "REPEATABLE READ")
        reader.waiting(read(state()))
        reader.finish("PT409")

        # A committed lifecycle close wins over a waiting save and exact old replay.
        current = state()
        closer = f.Session("cards-disable-first", f.ADMIN)
        closer.query(f.lifecycle(current["revision"], "disabled"))
        writer = f.Session("cards-after-disable", LEARNER)
        writer.waiting(save(906, current, 5))
        f.blocked(writer, closer)
        closer.finish(commit=True)
        writer.finish("42501")
        assert state()["rating"] == 4 and not f.receipt_exists(f.event(906))
        retry = f.Session("cards-replay-after-disable", LEARNER)
        retry.waiting(save(903, current, 3))
        retry.finish("42501")
        print("ORIGINAL_CARDS_CONCURRENCY_PASS: simultaneous first insert; independent owners; exact event replay; "
              "stale undo; source revision wait; READ COMMITTED enforcement; lifecycle close before save/replay")
    finally:
        for process in f.PROCESSES:
            if process.poll() is None:
                process.kill()
                process.wait(timeout=5)


def main():
    if not shutil.which("docker"):
        raise SystemExit("Docker is required for this disposable PG17 fixture; no hosted fallback exists.")
    bundle = run(["python3", "tools/build-ol3a2c-review.py", "--bundle"]).stdout
    if hashlib.sha256(bundle).hexdigest() != BUNDLE_SHA256:
        raise SystemExit("Unchanged predecessor fixture bundle differs.")
    historical = (ROOT / "tools/tests/kg-restricted-word-quiz.sql").read_text()
    if historical.count(ANCHOR) != 1:
        raise SystemExit("Historical fixture insertion point differs.")
    source = historical.replace(ANCHOR, r"\ir /repo/tools/tests/kg-restricted-cards.sql" + "\n" +
                                r"\ir /repo/tools/tests/kg-original-cards-ratings.sql" + "\n" + ANCHOR)
    name = "kg-original-cards-test-" + uuid.uuid4().hex[:12]
    created = False
    try:
        run(["docker", "run", "-d", "--name", name, "--network", "none",
             "-e", "POSTGRES_PASSWORD=synthetic-ci-only", "-e", "POSTGRES_DB=kg_ol1a_fixture",
             "--mount", f"type=bind,source={ROOT},target=/repo,readonly", "postgres:17-alpine"])
        created = True

        def sql(database, data=None, *, check=True):
            return run(["docker", "exec", "-i", name, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1",
                        "-U", "postgres", "-d", database], data=data, check=check)

        for _ in range(50):
            if sql("kg_ol1a_fixture", b"SELECT 1;", check=False).returncode == 0:
                break
            time.sleep(1)
        else:
            raise RuntimeError("Disposable PostgreSQL did not become ready.")
        for path in ["tools/tests/ol1a-production-shape.sql", "tools/tests/ol1b-production-shape.sql"]:
            sql("kg_ol1a_fixture", (ROOT / path).read_bytes())
        sql("kg_ol1a_fixture", bundle)
        sql("kg_ol1a_fixture", (ROOT / "sql/kg-chart-ol3a3-z2a-gateway-conflicts.sql").read_bytes())
        sql("kg_ol1a_fixture", b"""CREATE ROLE authenticator NOLOGIN NOINHERIT;
CREATE ROLE supabase_auth_admin NOLOGIN;
ALTER TABLE auth.users ADD COLUMN is_anonymous boolean NOT NULL DEFAULT false;
ALTER TABLE auth.users ADD COLUMN deleted_at timestamptz;
DROP DATABASE postgres;
CREATE DATABASE postgres TEMPLATE kg_ol1a_fixture;
""")
        result = sql("postgres", includes(source).encode())
        lines = result.stdout.decode().splitlines()
        for marker in ["RESTRICTED_CARDS_PASS:", "ORIGINAL_CARDS_RATINGS_PASS:", "RESTRICTED_WORD_QUIZ_PASS:"]:
            matches = [line for line in lines if line.startswith(marker)]
            if len(matches) != 1:
                raise RuntimeError("Missing or duplicate completion marker: " + marker)
            print(matches[0])
        concurrency(name, sql, historical)
    finally:
        if created:
            run(["docker", "rm", "-f", name])


if __name__ == "__main__":
    main()
