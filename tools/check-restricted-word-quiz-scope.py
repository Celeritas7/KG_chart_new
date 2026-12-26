"""Qualify the optional-word-quiz release without relaxing prior release guards."""

import hashlib
import subprocess
import sys


RELEASE_BASE = "a3f56c2c9e5bf96153fe66abca7aec3384b955bc"
SQL_SHA256 = {
    "sql/kg-chart-restricted-word-quiz.sql": "9a5ff629544f591c537ced96376e7c35644c1039d5015db22d8cfd2e6df33f70",
    "sql/kg-chart-restricted-word-quiz-rollback.sql": "0f83eb2258999ebebcb1db2883621d4cb70c99c2f320d9def76a41a2441026a9",
}
ADMIN_SHA256 = {
    "js/kg-ol2-managed-replacement.js": "0ac395228856b84929ad5989eee7fe2584984c1c127682f65ecac49155b02e7e",
    "js/kg-ol2-lifecycle.js": "5fb6930c3a6e3797ce19f54042393b138d79afbe978c630f660698ae4b4b03fc",
}
REVIEWED_PATHS = frozenset("""
.github/workflows/kg-restricted-word-quiz.yml
.github/workflows/kg-u3c1-learner-access.yml
.github/workflows/kg-u3c2b1-protected-player.yml
.github/workflows/kg-u3c2b2-protected-media.yml
.github/workflows/kg-u3d1-offline-policy.yml
.github/workflows/kg-u3d2a-scoped-pack.yml
.github/workflows/kg-u3d2b1-private-media-stage.yml
.github/workflows/kg-u3d2b2-private-playback.yml
.github/workflows/kg-u3d3a-outbox-hold.yml
.github/workflows/kg-u3d3b-restricted-bundles.yml
.github/workflows/kg-u3d3c-restricted-sync.yml
.github/workflows/kg-u4a-device-acceptance.yml
docs/KG-RESTRICTED-CHART-STUDY-CONTROLS-RELEASE.md
docs/KG-RESTRICTED-WORD-QUIZ-RELEASE.md
index.html
js/kg-ol2-managed-replacement.js
js/kg-ol2-lifecycle.js
sql/kg-chart-restricted-word-quiz.sql
sql/kg-chart-restricted-word-quiz-rollback.sql
tools/check-ol2-release-review.py
tools/check-ol2-managed-replacement-scope.py
tools/check-ol2-lifecycle-scope.py
tools/check-ol2-s4a-scope.py
tools/check-ol2-s4b-scope.py
tools/check-ol3a1-scope.py
tools/check-ol3a2a-scope.py
tools/check-ol3a2c-scope.py
tools/check-olr1a-scope.py
tools/check-restricted-word-quiz-scope.py
tools/ol3a3-local/check_scope.py
tools/tests/kg-friend-hosted-check.test.mjs
tools/tests/kg-restricted-word-quiz.sql
tools/tests/kg-restricted-word-quiz-integration.py
tools/tests/kg-restricted-word-quiz-browser.mjs
tools/tests/kg-restricted-study-controls-browser.mjs
tools/tests/kg-restricted-word-quiz-scope.test.py
tools/tests/ol2-managed-replacement.test.mjs
tools/tests/ol2-managed-replacement-browser.mjs
tools/tests/ol2-lifecycle.test.mjs
tools/tests/ol2-lifecycle-browser.mjs
tools/tests/ol2-m2-online-media-browser.mjs
tools/tests/ol2-online-chart-browser.mjs
tools/tests/ol2-s4a-quiz-browser.mjs
""".split())
ONLINE_CHART_START = b"    // OL-2 online Chart reader: separate from the historical scoped/offline route.\n"
ONLINE_CHART_END = b"    // End OL-2 online Chart reader.\n"


def git(*args):
    return subprocess.check_output(["git", *args])


def outside_online_chart(source):
    if source.count(ONLINE_CHART_START) != 1 or source.count(ONLINE_CHART_END) != 1:
        raise ValueError("Require unique, unchanged OL-2 online Chart boundary comments")
    start = source.index(ONLINE_CHART_START) + len(ONLINE_CHART_START)
    end = source.index(ONLINE_CHART_END)
    if start > end:
        raise ValueError("OL-2 online Chart boundary comments are out of order")
    return source[:start], source[end:]


def check_scope(base, changes, blobs, modes, base_index, head_index):
    if base != RELEASE_BASE:
        raise ValueError("Word-quiz qualification requires its exact reviewed release base")
    if len({path for _, path in changes}) != len(changes):
        raise ValueError("Duplicate changed path")
    sql_changes = {path: status for status, path in changes if path.startswith("sql/")}
    if sql_changes != {path: "A" for path in SQL_SHA256}:
        raise ValueError("Only both reviewed word-quiz SQL additions are permitted")
    admin_changes = {path: status for status, path in changes if path.startswith("js/")}
    if admin_changes != {path: "M" for path in ADMIN_SHA256}:
        raise ValueError("Only the two reviewed existing administrator controllers may change")
    unreviewed = [path for status, path in changes
                 if path not in REVIEWED_PATHS or status not in ("A", "M")]
    if unreviewed:
        raise ValueError("Unreviewed word-quiz path or change type: " + ", ".join(unreviewed))
    if outside_online_chart(base_index) != outside_online_chart(head_index):
        raise ValueError("index.html must be byte-identical outside the OL-2 online Chart section")
    for path, expected in {**SQL_SHA256, **ADMIN_SHA256}.items():
        if modes.get(path) != "100644":
            raise ValueError("Reviewed source must remain an ordinary non-executable file: " + path)
        if hashlib.sha256(blobs[path]).hexdigest() != expected:
            raise ValueError("Reviewed word-quiz source bytes changed: " + path)


def main():
    if len(sys.argv) != 2 or sys.argv[1] != RELEASE_BASE:
        raise ValueError("Pass the exact reviewed word-quiz base")
    base = git("merge-base", "origin/main", "HEAD").decode().strip()
    if base != sys.argv[1]:
        raise ValueError("The actual merge base differs from the reviewed word-quiz base")
    fields = git("diff", "--name-status", "--no-renames", "-z", base, "HEAD").split(b"\0")
    if fields[-1] != b"" or (len(fields) - 1) % 2:
        raise ValueError("Unexpected Git change listing")
    changes = [(fields[i].decode(), fields[i + 1].decode()) for i in range(0, len(fields) - 1, 2)]
    pinned = {**SQL_SHA256, **ADMIN_SHA256}
    blobs = {path: git("show", "HEAD:" + path) for path in pinned}
    modes = {}
    for path in pinned:
        entry = git("ls-tree", "HEAD", "--", path).decode().strip()
        metadata, actual_path = entry.split("\t", 1)
        mode, object_type, _ = metadata.split()
        if object_type != "blob" or actual_path != path:
            raise ValueError("Unexpected reviewed source tree entry: " + path)
        modes[path] = mode
    check_scope(base, changes, blobs, modes,
                git("show", base + ":index.html"), git("show", "HEAD:index.html"))
    print("RESTRICTED_WORD_QUIZ_SCOPE_PASS: reviewed SQL and administrator bytes; "
          "unrelated learner, administrator shell, Edge and offline sources preserved")


if __name__ == "__main__":
    main()
