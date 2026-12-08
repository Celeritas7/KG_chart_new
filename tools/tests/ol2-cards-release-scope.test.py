import importlib.util
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("p6g_scope", ROOT / "tools/check-restricted-cards-release-scope.py")
scope = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scope)

class ScopeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.before = scope.tree(scope.BASE)
        cls.release = scope.tree(scope.RELEASE)
        cls.actual = scope.tree("HEAD")

    def test_exact_tree(self):
        scope.check_release_trees(self.before, self.release, self.actual)

    def test_refuse_unrelated_changes(self):
        for path in ("offline/runtime.js", "offline/sw.js", "sql/kg-chart-restricted-cards.sql",
                     "index.html", "tools/tests/kg-restricted-cards-ui-browser.mjs"):
            modified = {**self.actual, path: b"100644 blob " + b"0" * 40}
            with self.assertRaises(ValueError, msg=path):
                scope.check_release_trees(self.before, self.release, modified)

    def test_refuse_skipped_or_removed_test(self):
        modified = dict(self.actual)
        path = "tools/tests/ol2-cards-admin.test.mjs"
        modified[path] = self.before[path]
        with self.assertRaises(ValueError):
            scope.check_release_trees(self.before, self.release, modified)
        modified = dict(self.actual)
        del modified[scope.WORKFLOWS[0]]
        with self.assertRaises(ValueError):
            scope.check_release_trees(self.before, self.release, modified)

    def test_production_fences(self):
        before = lambda path: scope.git("show", scope.BASE + ":" + path)
        after = lambda path: scope.git("show", "HEAD:" + path)
        scope.check_production(before, after)
        for path in (*scope.GATES, "tools/build-offline.mjs", "offline/runtime.js"):
            def modified(name):
                value = after(name)
                if name != path:
                    return value
                if name == "offline/runtime.js":
                    return value.replace(b"const U3D1_OFFLINE_ACCESS_ENABLED = false;",
                                         b"const U3D1_OFFLINE_ACCESS_ENABLED = true;")
                return value + b"\n"
            with self.assertRaises(ValueError, msg=path):
                scope.check_production(before, modified)

    def test_exact_workflow_dispatch_and_preserved_legacy_cases(self):
        for path in scope.WORKFLOWS:
            original = scope.git("show", scope.BASE + ":" + path)
            actual = scope.git("show", "HEAD:" + path)
            self.assertEqual(actual, scope.expected_workflow(original))
            self.assertIn(b'node tools/check-f1-review-scope.mjs "$BASE"', actual)
            self.assertIn(b"node --test ", actual)

if __name__ == "__main__":
    unittest.main()
