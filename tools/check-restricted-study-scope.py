"""Qualify the reviewed study-controls ACL addition for historical UI checks."""

import hashlib
import subprocess
import sys


RELEASE_BASE = "fa9f951f2d18415cad00116e9b83c2f53b8e557a"
SQL_SHA256 = {
    "sql/kg-chart-restricted-study-access.sql":
        "3e42d1ee0c630e6b0baa31afb2e7eceb7f7bd2932efb799b7d657f9c1000cc9f",
    "sql/kg-chart-restricted-study-access-rollback.sql":
        "6c86deb5870c764215f904aa7c449b6440ce9f492872c87ad989dcca12050941",
}
REVIEWED_PATHS = frozenset("""
.github/workflows/kg-restricted-study-controls.yml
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
docs/KG-RESTRICTED-CHART-NAVIGATION-RELEASE.md
docs/KG-RESTRICTED-CHART-STUDY-CONTROLS-RELEASE.md
index.html
sql/kg-chart-restricted-study-access-rollback.sql
sql/kg-chart-restricted-study-access.sql
tools/check-ol2-release-review.py
tools/check-ol2-s2-scope.py
tools/check-ol2-s3-scope.py
tools/check-ol2-s4a-scope.py
tools/check-ol2-s4b-scope.py
tools/check-ol3a1-scope.py
tools/check-ol3a2a-scope.py
tools/check-ol3a2c-scope.py
tools/check-olr1a-scope.py
tools/check-restricted-study-scope.py
tools/ol3a3-local/check_scope.py
tools/tests/kg-friend-hosted-check.test.mjs
tools/tests/kg-restricted-study-access.sql
tools/tests/kg-restricted-study-controls-browser.mjs
tools/tests/kg-restricted-study-integration.py
tools/tests/ol2-m2-online-media-browser.mjs
tools/tests/ol2-online-chart-browser.mjs
tools/tests/ol2-s2-audio-preferences-browser.mjs
tools/tests/ol2-s3-flags-browser.mjs
tools/tests/ol2-s4a-quiz-browser.mjs
""".split())
FORBIDDEN_PREFIXES = ("supabase/", "offline/", "js/")
FORBIDDEN_FILES = {
    "sw.js",
    "tools/build-offline.mjs",
    "js/kg-private-offline-playback.mjs",
}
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
        raise ValueError("Study-controls exception requires the exact reviewed release base")
    sql_changes = {path: status for status, path in changes if path.startswith("sql/")}
    if sql_changes != {path: "A" for path in SQL_SHA256}:
        raise ValueError("Only both reviewed study access SQL additions are permitted")
    forbidden = [path for _, path in changes
                 if path.startswith(FORBIDDEN_PREFIXES) or path in FORBIDDEN_FILES]
    if forbidden:
        raise ValueError("Study controls must preserve Edge, offline and shared JS sources: " + ", ".join(forbidden))
    unreviewed = [path for _, path in changes if path not in REVIEWED_PATHS]
    if unreviewed:
        raise ValueError("Unreviewed study-controls path: " + ", ".join(unreviewed))
    if outside_online_chart(base_index) != outside_online_chart(head_index):
        raise ValueError("index.html must be byte-identical outside the OL-2 online Chart section")
    for path, expected in SQL_SHA256.items():
        if modes.get(path) != "100644":
            raise ValueError("Reviewed SQL must remain an ordinary non-executable file: " + path)
        if hashlib.sha256(blobs[path]).hexdigest() != expected:
            raise ValueError("Reviewed study access SQL bytes changed: " + path)


def main():
    if len(sys.argv) != 2 or sys.argv[1] != RELEASE_BASE:
        raise ValueError("Pass the exact reviewed study-controls base")
    base = git("merge-base", "origin/main", "HEAD").decode().strip()
    if base != sys.argv[1]:
        raise ValueError("The actual merge base differs from the reviewed study-controls base")
    # Read the committed candidate, including status and mode. A rename or
    # deletion cannot masquerade as one of the two approved additions.
    fields = git("diff", "--name-status", "--no-renames", "-z", base, "HEAD").split(b"\0")
    if fields[-1] != b"" or (len(fields) - 1) % 2:
        raise ValueError("Unexpected Git change listing")
    changes = [(fields[i].decode(), fields[i + 1].decode()) for i in range(0, len(fields) - 1, 2)]
    blobs = {path: git("show", "HEAD:" + path) for path in SQL_SHA256}
    modes = {}
    for path in SQL_SHA256:
        entry = git("ls-tree", "HEAD", "--", path).decode().strip()
        metadata, actual_path = entry.split("\t", 1)
        mode, object_type, _ = metadata.split()
        if object_type != "blob" or actual_path != path:
            raise ValueError("Unexpected reviewed SQL tree entry: " + path)
        modes[path] = mode
    check_scope(base, changes, blobs, modes,
                git("show", base + ":index.html"), git("show", "HEAD:index.html"))
    print("RESTRICTED_STUDY_SCOPE_PASS: reviewed paths and exact two SQL additions; "
          "unrelated learner, shared JS, Edge and offline sources preserved")


if __name__ == "__main__":
    main()
