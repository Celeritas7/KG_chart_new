#!/usr/bin/env python3
"""Exact P6G release boundary for historical offline safety workflows.

The old F1 validator describes a different source generation. Admit this
release only against its pinned predecessor, while keeping every offline
synthetic test, source gate check, and historical release branch intact.
"""
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
BASE = "ae62b5a17a9c3c7cbc9ee3f76a39b801d37d2292"
RELEASE = "64838b79fb588378c62a9682969e5bf25c3bcc1e"
GUARD = "tools/check-restricted-cards-release-scope.py"
TEST = "tools/tests/ol2-cards-release-scope.test.py"
WORKFLOWS = (
    ".github/workflows/kg-u3d1-offline-policy.yml",
    ".github/workflows/kg-u3d2a-scoped-pack.yml",
    ".github/workflows/kg-u3d2b1-private-media-stage.yml",
    ".github/workflows/kg-u3d2b2-private-playback.yml",
    ".github/workflows/kg-u3d3a-outbox-hold.yml",
    ".github/workflows/kg-u3d3b-restricted-bundles.yml",
    ".github/workflows/kg-u3d3c-restricted-sync.yml",
    ".github/workflows/kg-u4a-device-acceptance.yml",
)
RELEASE_PATHS = frozenset((
    ".github/workflows/kg-cards-release-preflight.yml",
    "docs/OL2-CARDS-RELEASE.md",
    "index.html",
    "js/kg-ol2-lifecycle.js",
    "js/kg-ol2-managed-replacement.js",
    "tools/build-offline.mjs",
    "tools/cards-release/preflight.py",
    "tools/check-ol2-lifecycle-scope.py",
    "tools/check-ol2-managed-replacement-scope.py",
    "tools/tests/kg-restricted-cards-ui-browser.mjs",
    "tools/tests/ol2-cards-admin.test.mjs",
    "tools/tests/ol2-cards-release-preflight.test.py",
    "tools/tests/ol2-lifecycle-browser.mjs",
    "tools/tests/ol2-lifecycle.test.mjs",
    "tools/tests/ol2-m2-online-media-browser.mjs",
    "tools/tests/ol2-managed-replacement-browser.mjs",
    "tools/tests/ol2-managed-replacement.test.mjs",
    "tools/tests/unified-artifacts.test.mjs",
))
GATES = {
    "index.html": "KG_OL2_ONLINE_CARDS_ENABLED",
    "js/kg-ol2-lifecycle.js": "KG_OL2_ADMIN_CARDS_ENABLED",
    "js/kg-ol2-managed-replacement.js": "KG_OL2_ADMIN_CARDS_ENABLED",
}

def require(ok, message):
    if not ok:
        raise ValueError(message)

def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)

def tree(ref):
    out = {}
    for record in git("ls-tree", "-r", "-z", ref).split(b"\0"):
        if record:
            entry, name = record.split(b"\t", 1)
            out[name.decode("utf-8")] = entry
    return out

def changes(before, after):
    return {p for p in before.keys() | after.keys()
            if before.get(p) != after.get(p)}

def exact_replace(data, before, after):
    require(data.count(before) == 1, "Missing or ambiguous reviewed anchor")
    return data.replace(before, after, 1)

def expected_workflow(old):
    old = exact_replace(old,
        b"      - 'tools/check-restricted-word-quiz-scope.py'\n",
        b"      - 'tools/check-restricted-word-quiz-scope.py'\n"
        + f"      - '{GUARD}'\n      - '{TEST}'\n".encode())
    anchor = b'          if [ "$BASE" = "a3f56c2c9e5bf96153fe66abca7aec3384b955bc" ]'
    return exact_replace(old, anchor,
        f'          if [ "$BASE" = "{BASE}" ]; then\n'
        f'            python3 {GUARD} "$BASE"\n'
        f'            python3 {TEST}\n'.encode()
        + anchor.replace(b"if [", b"elif [", 1))

def check_release_trees(before, release, actual):
    require(changes(before, release) == RELEASE_PATHS,
            "Pinned initial release contains unexpected paths")
    allowed = set(WORKFLOWS) | {GUARD, TEST}
    require(changes(release, actual) == allowed,
            "Fix changed application, existing tests, or unexpected paths")
    require(changes(before, actual) == RELEASE_PATHS | allowed,
            "Complete release path boundary differs")
    for p in changes(before, actual):
        require(actual.get(p, b"").startswith(b"100644 blob "),
                "Unexpected mode or non-regular file: " + p)

def check_production(before, after):
    for path, flag in GATES.items():
        old = before(path)
        expected = exact_replace(old, f"const {flag} = false;".encode(),
                                 f"const {flag} = true;".encode())
        require(after(path) == expected, "Unexpected source change: " + path)
    path = "tools/build-offline.mjs"
    line = b"  ['js/kg-quiz-save.js', 'js/kg-quiz-save.js'],\n"
    added = b"  ['js/kg-ol2-card-practice.mjs', 'js/kg-ol2-card-practice.mjs'],\n"
    require(after(path) == exact_replace(before(path), line, line + added),
            "Unexpected offline build change")
    runtime = after("offline/runtime.js")
    for flag in ("U3D1_OFFLINE_ACCESS_ENABLED", "U3D2_SCOPED_PACK_PREVIEW_ENABLED",
                 "U3D2B1_PRIVATE_MEDIA_STAGE_ENABLED", "U3D2B2_PRIVATE_OFFLINE_PLAYBACK_ENABLED",
                 "U3D3A_OUTBOX_HOLD_ENABLED", "U3D3B_RESTRICTED_PACKS_ENABLED",
                 "U3D3C_RESTRICTED_SYNC_ENABLED"):
        require(runtime.count(f"const {flag} = false;".encode()) == 1,
                "Restricted offline flag changed: " + flag)
    source = after("index.html")
    require(source.count(b"const U3C1_SCOPED_UI_ENABLED = false;") == 1,
            "Historical scoped UI gate changed")
    require(source.count(b"KG_OL2_ONLINE_CHART_ENABLED && !window.KGOffline") == 2,
            "Online-only restricted route fence changed")

def main():
    require(len(sys.argv) == 2 and sys.argv[1] == BASE, "Wrong P6G release base")
    require(git("merge-base", "origin/main", "HEAD").decode().strip() == BASE,
            "Unexpected merge base")
    before, release, actual = tree(BASE), tree(RELEASE), tree("HEAD")
    check_release_trees(before, release, actual)
    read_before = lambda path: git("show", BASE + ":" + path)
    read_after = lambda path: git("show", "HEAD:" + path)
    check_production(read_before, read_after)
    for path in WORKFLOWS:
        require(read_after(path) == expected_workflow(read_before(path)),
                "Unexpected changes to offline verification: " + path)
    subprocess.run(["git", "diff", "--check", BASE, "HEAD"], cwd=ROOT, check=True)
    print("P6G_SCOPE_PASS: exact three gates, one shell code asset, original offline tests and all offline restrictions preserved")

if __name__ == "__main__":
    main()
