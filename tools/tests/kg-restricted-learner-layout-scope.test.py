"""Reject source and file escapes from the learner presentation boundary."""

import importlib.util
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("learner_layout_scope", ROOT / "tools/check-restricted-learner-layout-scope.py")
scope = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scope)


class LayoutBoundary(unittest.TestCase):
    def setUp(self):
        self.changes = [(scope.REVIEWED_CHANGES[path], path) for path in scope.REQUIRED_PATHS]
        self.modes = {path: "100644" for _, path in self.changes}
        self.before = (
            b"unchanged shared header and authentication\n" + scope.ONLINE_START
            + b"    const KG_OL2_ONLINE_CHART_ENABLED = true;\n\n" + scope.ROUTE_START
            + b"      const owner = verifiedOwner;\n      controller.current = existingController;\n"
            + scope.RENDER_START + b"        <div className=\"old-layout\">\n"
            + b"          <Header currentLanguage={language} onlineChart={{onSignOut:"
            + scope.OWNED_SIGN_OUT + b"}} />\n"
            + b"          <button onClick={()=>c.pickTopic(selected,id)}>Lesson</button>\n"
            + b"          <button onClick={()=>c.saveAudioPrefs(selected,prefs)}>Save</button>\n"
            + b"        </div>\n      );\n    }\n" + scope.ONLINE_END
            + b"unchanged offline and legacy routes\n"
        )
        self.helper = (
            scope.HELPER_START + b"    function AudioDisclosure({children}) {\n"
            + b"      const [open,setOpen]=React.useState(false);\n"
            + b"      return <details open={open}>{children}</details>;\n    }\n"
            + scope.HELPER_END + b"\n"
        )
        self.after = self.before.replace(b"old-layout", b"compact-layout").replace(
            scope.ROUTE_START, self.helper + scope.ROUTE_START)

    def check(self, **edits):
        values = dict(base=scope.RELEASE_BASE, changes=self.changes, modes=self.modes,
                      base_index=self.before, head_index=self.after)
        values.update(edits)
        scope.check_scope(**values)

    def test_presentation_with_or_without_a_local_disclosure(self):
        self.check()
        self.check(head_index=self.before.replace(b"old-layout", b"compact-layout"))

    def test_wrong_base_and_incomplete_validation(self):
        with self.assertRaisesRegex(ValueError, "exact reviewed release base"):
            self.check(base="0" * 40)
        with self.assertRaisesRegex(ValueError, "dedicated validation"):
            self.check(changes=self.changes[1:])

    def test_all_existing_app_and_backend_files_are_excluded(self):
        for path in ("sql/new.sql", "sql/kg-chart-restricted-word-quiz.sql", "kg-chart-admin.html",
                     "js/kg-audio.js", "supabase/functions/kg-ol2-chart-media/core.ts",
                     "offline/runtime.js", "sw.js", "package.json", "package-lock.json",
                     ".github/workflows/kg-u3d1-offline-policy.yml"):
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "Unreviewed"):
                self.check(changes=self.changes + [("M", path)], modes={**self.modes, path: "100644"})

    def test_change_types_duplicates_and_modes(self):
        path = self.changes[0][1]
        for status in ("D", "R100", "C100", "T"):
            with self.subTest(status=status), self.assertRaisesRegex(ValueError, "change type"):
                self.check(changes=[(status, path)] + self.changes[1:])
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            self.check(changes=self.changes + [self.changes[0]])
        for mode in ("100755", "120000", "160000"):
            with self.subTest(mode=mode), self.assertRaisesRegex(ValueError, "ordinary non-executable"):
                self.check(modes={**self.modes, path: mode})

    def test_gates_controller_and_shared_source_are_frozen(self):
        for before, after in (
            (b"CHART_ENABLED = true", b"CHART_ENABLED = false"),
            (b"verifiedOwner", b"unverifiedOwner"),
            (b"existingController", b"replacementController"),
            (b"unchanged shared header", b"modified shared header"),
            (b"unchanged offline", b"modified offline"),
        ):
            with self.subTest(before=before), self.assertRaisesRegex(ValueError, "Preserve all learner source"):
                self.check(head_index=self.after.replace(before, after))

    def test_header_presentation_retains_exact_owned_sign_out(self):
        replacement = self.after.replace(
            b"<Header currentLanguage={language} onlineChart={{onSignOut:" + scope.OWNED_SIGN_OUT + b"}} />",
            b"<header><button onClick={" + scope.OWNED_SIGN_OUT + b"}>Sign out</button></header>",
        )
        self.check(head_index=replacement)
        with self.assertRaisesRegex(ValueError, "unchanged presentation boundary"):
            self.check(head_index=replacement.replace(b"if(isCurrentAuth(owner,authGeneration))", b"if(true)"))

    def test_missing_duplicated_and_reordered_boundaries(self):
        for marker in (scope.ONLINE_START, scope.ONLINE_END, scope.ROUTE_START,
                       scope.RENDER_START, scope.HELPER_START, scope.HELPER_END, scope.OWNED_SIGN_OUT):
            for candidate in (self.after.replace(marker, b""), self.after.replace(marker, marker + marker)):
                with self.subTest(marker=marker, candidate=candidate), self.assertRaises(ValueError):
                    self.check(head_index=candidate)
        with self.assertRaises(ValueError):
            self.check(head_index=scope.ONLINE_END + self.after.replace(scope.ONLINE_END, b""))

    def test_helper_cannot_move_or_swallow_existing_controller(self):
        removed = self.after.replace(self.helper, b"")
        for candidate in (
            removed.replace(scope.ONLINE_START, scope.ONLINE_START + self.helper),
            self.after.replace(b"      controller.current = existingController;\n", b"").replace(
                scope.HELPER_END, b"      controller.current = existingController;\n" + scope.HELPER_END),
            self.after.replace(scope.HELPER_END + b"\n", scope.HELPER_END + b"\n    unreviewed();\n"),
        ):
            with self.subTest(candidate=candidate), self.assertRaises(ValueError):
                self.check(head_index=candidate)

    def test_helper_cannot_add_data_persistence_or_controller_access(self):
        for operation in (b"supabase.rpc('save')", b"fetch('/data')", b"new XMLHttpRequest()",
                          b"new WebSocket('wss://example.invalid')", b"navigator.sendBeacon('/data')",
                          b"localStorage.setItem('key','value')", b"sessionStorage.getItem('key')",
                          b"indexedDB.open('db')", b"caches.open('cache')", b"document.cookie",
                          b"controller.current.save()"):
            with self.subTest(operation=operation), self.assertRaisesRegex(ValueError, "must not introduce"):
                self.check(head_index=self.after.replace(scope.HELPER_END, operation + b";\n" + scope.HELPER_END))

    def test_existing_controller_actions_cannot_be_added_removed_or_replaced(self):
        for candidate in (
            self.after.replace(b"c.pickTopic(selected,id)", b"noop()"),
            self.after.replace(b"c.pickTopic(selected,id)", b"c.pickLanguage(selected,id)"),
            self.after.replace(b"c.saveAudioPrefs(selected,prefs)", b"c.saveAudioPrefs(selected,prefs);c.saveAudioPrefs(selected,prefs)"),
        ):
            with self.subTest(candidate=candidate), self.assertRaisesRegex(ValueError, "existing controller actions"):
                self.check(head_index=candidate)


if __name__ == "__main__":
    unittest.main()
