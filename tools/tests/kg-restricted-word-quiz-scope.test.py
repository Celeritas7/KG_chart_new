"""Reject scope escape attempts at the new release qualification boundary."""

import hashlib
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("word_quiz_scope", ROOT / "tools/check-restricted-word-quiz-scope.py")
scope = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scope)


class ScopeBoundary(unittest.TestCase):
    def setUp(self):
        # Synthetic candidate bytes exercise the guard independently of later
        # approved releases which may legitimately change the admin UI again.
        self.blobs = {path: ("reviewed " + path).encode() for path in {**scope.SQL_SHA256, **scope.ADMIN_SHA256}}
        self.sql = {path: hashlib.sha256(self.blobs[path]).hexdigest() for path in scope.SQL_SHA256}
        self.admin = {path: hashlib.sha256(self.blobs[path]).hexdigest() for path in scope.ADMIN_SHA256}
        self.changes = [("A", path) for path in self.sql] + [("M", path) for path in self.admin] + [("M", "index.html")]
        self.modes = {path: "100644" for path in self.blobs}
        self.before = b"unchanged learner\n" + scope.ONLINE_CHART_START + b"old OL2\n" + scope.ONLINE_CHART_END + b"unchanged footer\n"
        self.after = self.before.replace(b"old OL2", b"reviewed OL2")

    def check(self, **changes):
        values = dict(base=scope.RELEASE_BASE, changes=self.changes, blobs=self.blobs,
                      modes=self.modes, base_index=self.before, head_index=self.after)
        values.update(changes)
        with patch.dict(scope.SQL_SHA256, self.sql, clear=True), patch.dict(scope.ADMIN_SHA256, self.admin, clear=True):
            scope.check_scope(**values)

    def test_reviewed_candidate(self):
        self.check()

    def test_wrong_predecessor(self):
        with self.assertRaisesRegex(ValueError, "exact reviewed release base"):
            self.check(base="0" * 40)

    def test_missing_inverse_or_modified_historical_sql(self):
        for candidate in (self.changes[1:], self.changes + [("M", "sql/kg-chart-ol1b-learning-saves.sql")]):
            with self.subTest(candidate=candidate), self.assertRaisesRegex(ValueError, "SQL additions"):
                self.check(changes=candidate)

    def test_unrelated_runtime_and_administrator_changes(self):
        for path in ("offline/runtime.js", "supabase/functions/kg-ol2-chart-media/core.ts", "kg-chart-admin.html", "js/kg-audio.js"):
            with self.subTest(path=path), self.assertRaises(ValueError):
                self.check(changes=self.changes + [("M", path)])

    def test_changed_reviewed_source_or_file_mode(self):
        for path in self.blobs:
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "source bytes changed"):
                self.check(blobs={**self.blobs, path: self.blobs[path] + b"unreviewed"})
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "ordinary non-executable"):
                self.check(modes={**self.modes, path: "120000"})

    def test_unrelated_learner_regions(self):
        for candidate in (b"unreviewed\n" + self.after, self.after + b"unreviewed\n",
                          self.after + scope.ONLINE_CHART_START, self.after.replace(scope.ONLINE_CHART_END, b"")):
            with self.subTest(candidate=candidate), self.assertRaises(ValueError):
                self.check(head_index=candidate)

    def test_renames_deletions_duplicates_and_missing_admin_changes(self):
        for candidate in (self.changes + [("D", "tools/check-ol2-release-review.py")],
                          self.changes + [("R100", "tools/check-ol2-release-review.py")],
                          self.changes + [self.changes[0]],
                          [item for item in self.changes if item[1] != "js/kg-ol2-lifecycle.js"]):
            with self.subTest(candidate=candidate), self.assertRaises(ValueError):
                self.check(changes=candidate)


if __name__ == "__main__":
    unittest.main()
