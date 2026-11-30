#!/usr/bin/env python3
"""Real concurrent saves against the network-disabled OL-1A CI fixture."""
import json
import subprocess
import time

DB = "kg_ol1a_fixture"
CONTAINER = "kg-ol1a-test-db"
ADMIN = "10000000-0000-0000-0000-000000000001"


def command(app):
    return ["docker", "exec", "-i", "-e", f"PGAPPNAME={app}", CONTAINER,
            "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", DB]


def run(sql, app="ol1a-observer"):
    return subprocess.check_output(command(app), input=sql, text=True, timeout=15).strip()


def save(email, language, expected):
    return (f"BEGIN;\nSET LOCAL ROLE authenticated;\n"
            f"SET LOCAL request.jwt.claim.sub='{ADMIN}';\n"
            f"SELECT public.kg_chart_u2_save_access_draft('{email}',ARRAY['{language}'],"
            f"'[]',ARRAY['chart'],{expected});\n")


def check_race(expected, winner, loser, independent=False):
    first = subprocess.Popen(command("ol1a-first"), stdin=subprocess.PIPE,
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    second = None
    try:
        first.stdin.write(save("race@example.invalid", winner, expected))
        first.stdin.flush()
        first_result = json.loads(first.stdout.readline())
        assert first_result["revision"] == expected + 1, first_result
        assert first_result["applied_to_learners"] is False, first_result
        second = subprocess.Popen(command("ol1a-second"), stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        second.stdin.write("\\set VERBOSITY verbose\n" + save("race@example.invalid", loser, expected) + "COMMIT;\n")
        second.stdin.close()
        second.stdin = None
        for _ in range(60):
            waiting = run("""SELECT EXISTS (
              SELECT 1 FROM pg_stat_activity w, pg_stat_activity b
              WHERE w.application_name='ol1a-second' AND b.application_name='ol1a-first'
                AND b.pid=ANY(pg_blocking_pids(w.pid)));""")
            if waiting == "t":
                break
            assert second.poll() is None, "Second save did not block behind the first"
            time.sleep(0.1)
        else:
            raise AssertionError("No real lock dependency observed")
        if independent:
            result = json.loads(run(save("burmese@example.invalid", "my", 0) + "COMMIT;\n", "ol1a-independent"))
            assert result["revision"] == 1, result
        first.stdin.write("COMMIT;\n")
        first.stdin.close()
        first.stdin = None
        _, err = first.communicate(timeout=15)
        assert first.returncode == 0, err
        _, err = second.communicate(timeout=15)
        assert second.returncode != 0 and "40001" in err, err
        result = json.loads(run("""SELECT jsonb_build_object(
          'revision',(SELECT revision FROM public.kg_chart_access_profiles WHERE email='race@example.invalid'),
          'languages',(SELECT jsonb_agg(language_code ORDER BY language_code) FROM public.kg_chart_access_languages WHERE email='race@example.invalid'),
          'audits',(SELECT count(*) FROM public.kg_chart_access_draft_audit WHERE email='race@example.invalid'));"""))
        assert result == {"revision": expected + 1, "languages": [winner], "audits": expected + 1}, result
    finally:
        for p in (first, second):
            if p is not None and p.poll() is None:
                p.kill()
                p.wait(timeout=5)


if __name__ == "__main__":
    assert run("SELECT current_database()") == DB
    check_race(0, "ja", "my", independent=True)
    check_race(1, "my", "ja")
    print("OL1A_CONCURRENT_SAVES_PASS: first insert, existing replacement, independent learner, stale rollback")
