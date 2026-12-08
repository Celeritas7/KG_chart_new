"""Negative qualification tests for the exact original-Cards review boundary."""

import contextlib
import fnmatch
import importlib.util
import io
from pathlib import Path
import re
import subprocess
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("original_cards_scope", ROOT / "tools/check-original-cards-scope.py")
scope = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scope)


class OriginalCardsScope(unittest.TestCase):
    def setUp(self):
        # SQL remains the actual reviewed candidate; no patched hash or
        # replacement function is used to make a candidate pass.
        self.blobs = {path: (ROOT / path).read_bytes() for path in scope.SQL_SHA256}
        self.changes = [("A", path) for path in scope.SQL_SHA256] + [("M", "index.html")]
        self.modes = {path: "100644" for _, path in self.changes}
        # Small source fixtures make each scope-escape test independent of
        # later approved changes to the live application.
        self.before = b"original prefix\n    const U3C1_SCOPED_UI_ENABLED = false;\n"
        for i, (start, end) in enumerate(scope.REGIONS):
            self.before += start + b"old region " + str(i).encode() + b"\n"
            if i == len(scope.REGIONS) - 1:
                self.before += b"    const KG_OL2_ONLINE_CARDS_ENABLED = true;\n"
            self.before += end + b"original separator " + str(i).encode() + b"\n"
        self.after = self.before.replace(b"old region", b"reviewed region")
        self.base_workflows = {path: b"original jobs\n" + scope.WORKFLOW_TRIGGER_ANCHOR +
                               (scope.WORKFLOW_OLD_ADMISSION if path in scope.WORKFLOW_PATHS[:3] else scope.OFFLINE_OLD_ADMISSION) +
                               b"original fallback and tests\n"
                               for path in scope.WORKFLOW_PATHS}
        self.head_workflows = {path: scope.reviewed_workflow(source) for path, source in self.base_workflows.items()}

    def check(self, **changes):
        args = dict(base=scope.RELEASE_BASE, changes=self.changes, blobs=self.blobs,
                    modes=self.modes, base_index=self.before, head_index=self.after,
                    base_workflows=self.base_workflows, head_workflows=self.head_workflows)
        args.update(changes)
        scope.check_scope(**args)

    def test_reviewed_pair_and_only_four_source_regions(self):
        self.check()

    def test_wrong_base(self):
        with self.assertRaisesRegex(ValueError, "exact reviewed release base"):
            self.check(base="0" * 40)

    def test_both_sql_additions_required(self):
        for path in scope.SQL_SHA256:
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "SQL additions"):
                self.check(changes=[item for item in self.changes if item[1] != path])
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "SQL additions"):
                self.check(changes=[("M" if name == path else status, name) for status, name in self.changes])
        with self.assertRaisesRegex(ValueError, "SQL additions"):
            self.check(changes=self.changes + [("M", "sql/kg-chart-ol1b-learning-saves.sql")])

    def test_sql_tamper_and_missing_reviewed_bytes(self):
        for path in self.blobs:
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "SQL bytes changed"):
                self.check(blobs={**self.blobs, path: self.blobs[path] + b"\n-- unreviewed change\n"})
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "SQL bytes changed"):
                self.check(blobs={name: content for name, content in self.blobs.items() if name != path})

    def test_unrelated_runtime_administrator_edge_offline_and_tools(self):
        for path in ("js/kg-audio.js", "js/kg-ol2-managed-replacement.js", "kg-chart-admin.html",
                     "offline/runtime.js", "offline/sw.js", "supabase/functions/kg-ol2-chart-media/core.ts",
                     "tools/build-offline.mjs", "tools/check-restricted-word-quiz-scope.py", "docs/UNREVIEWED.md"):
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "Unreviewed"):
                self.check(changes=self.changes + [("M", path)], modes={**self.modes, path: "100644"})

    def test_every_changed_path_must_be_an_ordinary_file(self):
        for path in self.modes:
            for mode in ("100755", "120000", "160000", "040000"):
                with self.subTest(path=path, mode=mode), self.assertRaisesRegex(ValueError, "ordinary non-executable"):
                    self.check(modes={**self.modes, path: mode})
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "ordinary non-executable"):
                self.check(modes={name: mode for name, mode in self.modes.items() if name != path})

    def test_renames_deletions_duplicate_paths_and_wrong_addition_type(self):
        for status in ("D", "R100", "C100", "T", "A"):
            with self.subTest(status=status), self.assertRaises(ValueError):
                self.check(changes=[(status if path == "index.html" else old, path) for old, path in self.changes])
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            self.check(changes=self.changes + [self.changes[0]])
        path = ".github/workflows/kg-original-cards.yml"
        with self.assertRaisesRegex(ValueError, "Unreviewed"):
            self.check(changes=self.changes + [("M", path)], modes={**self.modes, path: "100644"})

    def test_unrelated_index_prefix_suffix_and_intervening_source(self):
        for candidate in (b"unreviewed\n" + self.after, self.after + b"unreviewed\n",
                          self.after.replace(b"original separator 1", b"edited administrator loader")):
            with self.subTest(candidate=candidate), self.assertRaisesRegex(ValueError, "byte-identical outside"):
                self.check(head_index=candidate)

    def test_missing_duplicate_and_reversed_boundaries(self):
        for start, end in scope.REGIONS:
            candidates = (self.after.replace(start, b"", 1), self.after + start,
                          self.after.replace(end, b"", 1), self.after + end)
            for candidate in candidates:
                with self.subTest(marker=start), self.assertRaisesRegex(ValueError, "boundary markers"):
                    self.check(head_index=candidate)
        start, end = scope.REGIONS[0]
        reversed_source = self.after.replace(start, b"temporary-boundary", 1).replace(end, start, 1).replace(b"temporary-boundary", end, 1)
        with self.assertRaisesRegex(ValueError, "out of order"):
            self.check(head_index=reversed_source)

    def test_gate_flip_within_allowed_reader_is_rejected(self):
        candidate = self.after.replace(b"KG_OL2_ONLINE_CARDS_ENABLED = true", b"KG_OL2_ONLINE_CARDS_ENABLED = false")
        with self.assertRaisesRegex(ValueError, "feature gates"):
            self.check(head_index=candidate)
        candidate = self.after.replace(b"KG_OL2_ONLINE_CARDS_ENABLED = true;", b"KG_OL2_ONLINE_CARDS_ENABLED = !false;")
        with self.assertRaisesRegex(ValueError, "feature gates"):
            self.check(head_index=candidate)

    def test_new_duplicate_and_later_gate_assignments_are_rejected(self):
        end = scope.REGIONS[-1][1]
        for declaration in (b"    const KG_UNREVIEWED_ENABLED = true;\n",
                            b"    const KG_OL2_ONLINE_CARDS_ENABLED = true;\n",
                            b"    KG_OL2_ONLINE_CARDS_ENABLED = false;\n"):
            with self.subTest(declaration=declaration), self.assertRaisesRegex(ValueError, "feature.gate"):
                self.check(head_index=self.after.replace(end, declaration + end))

    def test_historical_rules_are_not_disabled_or_replaced(self):
        for path, source in self.head_workflows.items():
            for altered in (source.replace(b"original fallback and tests", b"true # disabled checks"),
                            source.replace(scope.RELEASE_BASE.encode(), b"0" * 40),
                            source.replace(b"--diff-filter=A", b"--diff-filter=AM"),
                            source.replace(b"python3 tools/check-original-cards-scope.py", b"echo bypass"),
                            source.replace(b"python3 tools/tests/kg-original-cards-scope.test.py", b"true"),
                            source + b"unreviewed job\n"):
                with self.subTest(path=path), self.assertRaisesRegex(ValueError, "Historical workflow rules"):
                    self.check(head_workflows={**self.head_workflows, path: altered})
        with self.assertRaisesRegex(ValueError, "Historical workflow rules"):
            self.check(head_workflows={})

    def test_real_source_and_pinned_base_when_reviewing_c2(self):
        # Only this source fixture keys off the tracked review target. The CLI
        # separately requires the actual merge base (and has rejection tests).
        # This also works in a connector-hydrated snapshot without older parents.
        review_target = subprocess.check_output(["git", "rev-parse", "origin/main"], cwd=ROOT).decode().strip()
        if review_target != scope.RELEASE_BASE:
            self.skipTest("A later review base uses its own source qualification; historical negative fixtures still apply")
        base_index = subprocess.check_output(["git", "show", scope.RELEASE_BASE + ":index.html"], cwd=ROOT)
        self.check(base_index=base_index, head_index=(ROOT / "index.html").read_bytes(),
                   base_workflows={path: subprocess.check_output(["git", "show", scope.RELEASE_BASE + ":" + path], cwd=ROOT)
                                   for path in scope.WORKFLOW_PATHS},
                   head_workflows={path: (ROOT / path).read_bytes() for path in scope.WORKFLOW_PATHS})

    def test_historical_workflow_trigger_dependencies_are_fully_qualified(self):
        review_target = subprocess.check_output(["git", "rev-parse", "origin/main"], cwd=ROOT).decode().strip()
        if review_target != scope.RELEASE_BASE:
            self.skipTest("Workflow dependency closure is qualified for the pinned C2 review target")
        triggers = {}
        for file in (ROOT / ".github/workflows").glob("*.yml"):
            source = file.read_text()
            section = re.search(r"(?ms)^  pull_request:\n(.*?)(?=^  [^ \n]|^[^ \n]|\Z)", source)
            if section:
                triggers[str(file.relative_to(ROOT))] = re.findall(r"(?m)^      - ['\"]([^'\"]+)['\"]\s*$", section[1])

        def matches(path, patterns):
            matched = False
            for pattern in patterns:
                if fnmatch.fnmatchcase(path, pattern.removeprefix("!")):
                    matched = not pattern.startswith("!")
            return matched

        closure = set(scope.WORKFLOW_PATHS[:3])
        while True:
            reached = {workflow for workflow, patterns in triggers.items()
                       if any(matches(path, patterns) for path in closure)}
            if reached <= closure:
                break
            closure.update(reached)
        c2_workflow = ".github/workflows/kg-original-cards.yml"
        self.assertTrue(set(scope.WORKFLOW_PATHS) <= set(triggers[c2_workflow]),
                        "Every qualified historical workflow must directly trigger the C2 scope tests")
        self.assertEqual(closure, set(scope.WORKFLOW_PATHS) | {c2_workflow},
                         "Every historical workflow triggered transitively by this correction needs the bounded C2 guard")

    def test_command_checks_actual_merge_base_before_reading_candidate(self):
        with patch.object(scope, "git", return_value=b"0" * 40 + b"\n") as call:
            with patch.object(scope.sys, "argv", ["scope.py", scope.RELEASE_BASE]):
                with self.assertRaisesRegex(ValueError, "actual merge base"):
                    scope.main()
            call.assert_called_once_with("merge-base", "origin/main", "HEAD")

    def test_command_reads_committed_blobs_modes_and_index(self):
        def source(*args):
            if args == ("merge-base", "origin/main", "HEAD"):
                return scope.RELEASE_BASE.encode() + b"\n"
            if args == ("diff", "--name-status", "--no-renames", "-z", scope.RELEASE_BASE, "HEAD"):
                return b"".join(status.encode() + b"\0" + path.encode() + b"\0" for status, path in self.changes)
            if args == ("show", scope.RELEASE_BASE + ":index.html"):
                return self.before
            if args == ("show", "HEAD:index.html"):
                return self.after
            if args[0] == "show" and args[1].startswith(scope.RELEASE_BASE + ":"):
                return self.base_workflows[args[1][len(scope.RELEASE_BASE) + 1:]]
            if args[0] == "show" and args[1].startswith("HEAD:"):
                path = args[1][5:]
                return self.head_workflows[path] if path in self.head_workflows else self.blobs[path]
            if args[:3] == ("ls-tree", "HEAD", "--"):
                return b"100644 blob " + b"1" * 40 + b"\t" + args[3].encode() + b"\n"
            raise AssertionError("Unexpected Git read: " + repr(args))
        output = io.StringIO()
        with patch.object(scope, "git", side_effect=source) as calls:
            with patch.object(scope.sys, "argv", ["scope.py", scope.RELEASE_BASE]), contextlib.redirect_stdout(output):
                scope.main()
            calls.assert_any_call("show", "HEAD:index.html")
        self.assertIn("ORIGINAL_CARDS_SCOPE_PASS", output.getvalue())


if __name__ == "__main__":
    unittest.main()
