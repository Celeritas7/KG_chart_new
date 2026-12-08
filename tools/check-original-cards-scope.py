"""Qualify the bounded original-Cards correction without relaxing older gates.

This checks committed source and the exact merge base. It is a review boundary,
not permission to install SQL or evidence of hosted/device acceptance.
"""

import hashlib
import re
import subprocess
import sys


RELEASE_BASE = "519495954cd615b66ac0d7e6c087a3ec9c44d9c6"
SQL_SHA256 = {
    "sql/kg-chart-original-cards-ratings.sql": "d9502363875636ec9b52893d9211a4c9363f32ddf5084e2ce0dcdfda19277eaf",
    "sql/kg-chart-original-cards-ratings-rollback.sql": "14c07ad46ef98a9aa59b6c6054f3aa5056e9544fc3f08b55940113ace0cc1bee",
}
REVIEWED_CHANGES = {
    ".github/workflows/kg-original-cards.yml": "A",
    ".github/workflows/kg-u3c1-learner-access.yml": "M",
    ".github/workflows/kg-u3c2b1-protected-player.yml": "M",
    ".github/workflows/kg-u3c2b2-protected-media.yml": "M",
    ".github/workflows/kg-u3d1-offline-policy.yml": "M",
    ".github/workflows/kg-u3d2a-scoped-pack.yml": "M",
    ".github/workflows/kg-u3d2b1-private-media-stage.yml": "M",
    ".github/workflows/kg-u3d2b2-private-playback.yml": "M",
    ".github/workflows/kg-u3d3a-outbox-hold.yml": "M",
    ".github/workflows/kg-u3d3b-restricted-bundles.yml": "M",
    ".github/workflows/kg-u3d3c-restricted-sync.yml": "M",
    ".github/workflows/kg-u4a-device-acceptance.yml": "M",
    "docs/KG-ORIGINAL-CARDS-RATINGS.md": "A",
    "docs/KG-ORIGINAL-LEARNING-PARITY.md": "M",
    "index.html": "M",
    **{path: "A" for path in SQL_SHA256},
    "tools/check-original-cards-scope.py": "A",
    "tools/tests/kg-original-cards-browser.mjs": "A",
    "tools/tests/kg-original-cards-ratings-integration.py": "A",
    "tools/tests/kg-original-cards-ratings.sql": "A",
    "tools/tests/kg-original-cards-scope.test.py": "A",
    "tools/tests/ol2-m2-online-media-browser.mjs": "M",
}
# Each region is bounded by existing, unique source markers. The final marker
# is not normalized: the next component and every intervening byte stay exact.
# No administrator, legacy loaders, offline engine, quiz or Chart algorithm is
# included in these regions. No full-file hash prevents later browser fixes.
REGIONS = (
    (b"    function OL2ChartPicture(", b"\n    function OL2ChartSpeaker("),
    (b"    function FlagModal(", b"\n    function FlagButton("),
    (b"    function FlashcardView(", b"\n    function ProgressView("),
    (b"    // OL-2 online Chart reader: separate from the historical scoped/offline route.\n",
     b"    // End OL-2 online Chart reader.\n"),
)
BOOLEAN_DECLARATION = re.compile(
    rb"(?m)^[ \t]*(?:const|let|var)\s+([A-Z][A-Z0-9_]*)\s*=\s*(true|false)\s*;"
)
WORKFLOW_PATHS = (
    ".github/workflows/kg-u3c1-learner-access.yml",
    ".github/workflows/kg-u3c2b1-protected-player.yml",
    ".github/workflows/kg-u3c2b2-protected-media.yml",
    ".github/workflows/kg-u3d1-offline-policy.yml",
    ".github/workflows/kg-u3d2a-scoped-pack.yml",
    ".github/workflows/kg-u3d2b1-private-media-stage.yml",
    ".github/workflows/kg-u3d2b2-private-playback.yml",
    ".github/workflows/kg-u3d3a-outbox-hold.yml",
    ".github/workflows/kg-u3d3b-restricted-bundles.yml",
    ".github/workflows/kg-u3d3c-restricted-sync.yml",
    ".github/workflows/kg-u4a-device-acceptance.yml",
)
WORKFLOW_TRIGGER_ANCHOR = b"      - 'tools/tests/kg-restricted-word-quiz-scope.test.py'\n"
WORKFLOW_TRIGGERS = b"""      - 'sql/kg-chart-original-cards-ratings.sql'
      - 'sql/kg-chart-original-cards-ratings-rollback.sql'
      - 'tools/check-original-cards-scope.py'
      - 'tools/tests/kg-original-cards-scope.test.py'
"""
WORKFLOW_OLD_ADMISSION = b"""          # F2E2f: validate the entire bounded change before admitting its new Edge route.
          if [ "$BASE" = "c20024981402b90f215b223143a2fe16a08ab8f4" ]; then
"""
WORKFLOW_NEW_ADMISSION = b"""          # C2 admits only its exact additive SQL pair and bounded original-UI correction.
          # The scope guard checks committed bytes, file modes and unchanged source gates.
          if [ "$BASE" = "519495954cd615b66ac0d7e6c087a3ec9c44d9c6" ] && git diff --name-only --diff-filter=A "$BASE" HEAD -- sql/kg-chart-original-cards-ratings.sql sql/kg-chart-original-cards-ratings-rollback.sql | grep -q .; then
            python3 tools/check-original-cards-scope.py "$BASE"
            python3 tools/tests/kg-original-cards-scope.test.py
          # F2E2f: validate the entire bounded change before admitting its new Edge route.
          elif [ "$BASE" = "c20024981402b90f215b223143a2fe16a08ab8f4" ]; then
"""
OFFLINE_OLD_ADMISSION = b"""          # Each qualified release preserves its reviewed learner, administrator and backend boundary.
          if [ "$BASE" = "ae62b5a17a9c3c7cbc9ee3f76a39b801d37d2292" ]; then
"""
OFFLINE_NEW_ADMISSION = b"""          # Each qualified release preserves its reviewed learner, administrator and backend boundary.
          # C2 admits only its exact additive SQL pair and bounded original-UI correction.
          if [ "$BASE" = "519495954cd615b66ac0d7e6c087a3ec9c44d9c6" ] && git diff --name-only --diff-filter=A "$BASE" HEAD -- sql/kg-chart-original-cards-ratings.sql sql/kg-chart-original-cards-ratings-rollback.sql | grep -q .; then
            python3 tools/check-original-cards-scope.py "$BASE"
            python3 tools/tests/kg-original-cards-scope.test.py
          elif [ "$BASE" = "ae62b5a17a9c3c7cbc9ee3f76a39b801d37d2292" ]; then
"""


def git(*args):
    return subprocess.check_output(["git", *args])


def outside_reviewed_regions(source):
    spans = []
    for start_marker, end_marker in REGIONS:
        if source.count(start_marker) != 1 or source.count(end_marker) != 1:
            raise ValueError("Require unique, unchanged original-Cards source boundary markers")
        start = source.index(start_marker) + len(start_marker)
        end = source.index(end_marker)
        if start >= end:
            raise ValueError("Original-Cards source boundary markers are out of order")
        spans.append((start, end))
    spans.sort()
    if any(end > next_start for (_, end), (next_start, _) in zip(spans, spans[1:])):
        raise ValueError("Original-Cards source boundary regions must not overlap")
    outside, previous = [], 0
    for start, end in spans:
        outside.append(source[previous:start])
        previous = end
    outside.append(source[previous:])
    return tuple(outside)


def feature_gates(source):
    gates = BOOLEAN_DECLARATION.findall(source)
    if not gates or len({name for name, _ in gates}) != len(gates):
        raise ValueError("Require unique source feature-gate declarations")
    return tuple(gates)


def reviewed_workflow(source):
    admissions = [(old, new) for old, new in ((WORKFLOW_OLD_ADMISSION, WORKFLOW_NEW_ADMISSION),
                                             (OFFLINE_OLD_ADMISSION, OFFLINE_NEW_ADMISSION))
                  if source.count(old) == 1]
    if source.count(WORKFLOW_TRIGGER_ANCHOR) != 1 or len(admissions) != 1:
        raise ValueError("Require the exact historical workflow trigger and admission boundaries")
    old, new = admissions[0]
    return source.replace(WORKFLOW_TRIGGER_ANCHOR, WORKFLOW_TRIGGER_ANCHOR + WORKFLOW_TRIGGERS, 1).replace(
        old, new, 1)


def check_scope(base, changes, blobs, modes, base_index, head_index, base_workflows, head_workflows):
    if base != RELEASE_BASE:
        raise ValueError("Original-Cards qualification requires its exact reviewed release base")
    if len({path for _, path in changes}) != len(changes):
        raise ValueError("Duplicate changed path")
    sql_changes = {path: status for status, path in changes if path.startswith("sql/")}
    if sql_changes != {path: "A" for path in SQL_SHA256}:
        raise ValueError("Only both reviewed original-Cards SQL additions are permitted")
    unreviewed = [path for status, path in changes if REVIEWED_CHANGES.get(path) != status]
    if unreviewed:
        raise ValueError("Unreviewed original-Cards path or change type: " + ", ".join(unreviewed))
    for _, path in changes:
        if modes.get(path) != "100644":
            raise ValueError("Reviewed paths must be ordinary non-executable files: " + path)
    for path in WORKFLOW_PATHS:
        before, after = base_workflows.get(path), head_workflows.get(path)
        if before is None or after is None or reviewed_workflow(before) != after:
            raise ValueError("Historical workflow rules may change only by the exact C2 admission and triggers: " + path)
    if outside_reviewed_regions(base_index) != outside_reviewed_regions(head_index):
        raise ValueError("index.html must be byte-identical outside the four reviewed original-Cards regions")
    if feature_gates(base_index) != feature_gates(head_index):
        raise ValueError("Source feature gates must remain unchanged")
    # Also reject a later assignment to an existing gate inside an otherwise
    # editable region. Renaming/removing/changing a gate declaration fails above.
    for name, _ in feature_gates(base_index):
        assignment = re.compile(rb"\b" + re.escape(name) + rb"\s*=(?!=)[^;\r\n]*[;\r\n]")
        if assignment.findall(base_index) != assignment.findall(head_index):
            raise ValueError("Source feature-gate assignments must remain unchanged")
    for path, expected in SQL_SHA256.items():
        content = blobs.get(path)
        if content is None or hashlib.sha256(content).hexdigest() != expected:
            raise ValueError("Reviewed original-Cards SQL bytes changed: " + path)


def main():
    if len(sys.argv) != 2 or sys.argv[1] != RELEASE_BASE:
        raise ValueError("Pass the exact reviewed original-Cards base")
    base = git("merge-base", "origin/main", "HEAD").decode().strip()
    if base != sys.argv[1]:
        raise ValueError("The actual merge base differs from the reviewed original-Cards base")
    fields = git("diff", "--name-status", "--no-renames", "-z", base, "HEAD").split(b"\0")
    if fields[-1] != b"" or (len(fields) - 1) % 2:
        raise ValueError("Unexpected Git change listing")
    changes = [(fields[i].decode(), fields[i + 1].decode()) for i in range(0, len(fields) - 1, 2)]
    blobs = {path: git("show", "HEAD:" + path) for path in SQL_SHA256}
    modes = {}
    for _, path in changes:
        entry = git("ls-tree", "HEAD", "--", path).decode().strip()
        if not entry or "\t" not in entry:
            raise ValueError("Missing reviewed source tree entry: " + path)
        metadata, actual_path = entry.split("\t", 1)
        mode, object_type, _ = metadata.split()
        if object_type != "blob" or actual_path != path:
            raise ValueError("Unexpected reviewed source tree entry: " + path)
        modes[path] = mode
    check_scope(base, changes, blobs, modes,
                git("show", base + ":index.html"), git("show", "HEAD:index.html"),
                {path: git("show", base + ":" + path) for path in WORKFLOW_PATHS},
                {path: git("show", "HEAD:" + path) for path in WORKFLOW_PATHS})
    print("ORIGINAL_CARDS_SCOPE_PASS: exact base, additive reviewed SQL pair, four bounded learner regions; "
          "source gates, administrator, Edge, installed offline and unrelated application sources preserved")


if __name__ == "__main__":
    main()
