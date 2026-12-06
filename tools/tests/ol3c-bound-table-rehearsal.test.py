"""Fictional, offline tests of the source/catalog-to-table rehearsal boundary."""
from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


TOOL = Path(__file__).resolve().parents[1] / "ol3c-bound-table-rehearsal.py"
FIXTURE = Path(__file__).resolve().parent / "fixtures" / "ol3c-dependency-client.mjs"
spec = importlib.util.spec_from_file_location("bound_rehearsal", TOOL)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


def table(name, kind="r"):
    return {"schema": "public", "name": name, "kind": kind, "owner": "fictional_owner", "acl": None,
            "rls": kind == "r", "force_rls": False, "reloptions": None,
            "view_definition_sha256": None, "column_acls": [],
            "effective_access": [{"role": role, "privileges": ["SELECT", "INSERT", "UPDATE", "DELETE"]
                                  if role == "authenticated" and kind != "S" else []}
                                 for role in ("anon", "authenticated", "service_role")]}


def capture(name, fingerprint="a" * 64):
    return {"name": name, "kind": "r", "rls": True, "column_acl": False,
            "inherited": False, "client_owner": False, "fingerprint": fingerprint}


class BoundTableRehearsal(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="ol3c-bound-fictional-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.source = self.root / "source"
        self.source.mkdir()
        self.body = FIXTURE.read_bytes()
        (self.source / "client.mjs").write_bytes(self.body)
        self.git("init", "-q")
        self.git("remote", "add", "origin", "https://github.com/fictional/ol3c-fixture.git")
        self.git("add", "client.mjs")
        self.commit("Fictional source only")
        self.head = self.git("rev-parse", "HEAD").decode().strip()
        self.inventory = {key: [] for key in m.dependency.ARRAY_KEYS}
        self.inventory.update(scope="private catalog review only", captured_at="2000-01-01T00:00:00Z",
                              server_version="17.0 fictional", gateway_schema_setting=None,
                              limitations="Fictional inputs only.",
                              relations=[table("fixture_quiz_results"), table("fixture_unrelated")],
                              api_schema_usage=[{"schema": "public", "anon_usage": True, "auth_usage": True}])
        self.contracts = {
            "version": 1, "purpose": "dependency-review-only", "inventory_sha256": "",
            "sources": [{"id": "fixture", "repository": "fictional/ol3c-fixture", "commit": self.head,
                         "files": [{"path": "client.mjs", "sha256": m.dependency.digest(self.body)}]}],
            "operations": [self.operation()],
            "review_scope": [m.dependency.relation_target("public", "fixture_quiz_results")],
        }
        self.capture = [capture("fixture_quiz_results")]
        self.rebind()

    def git(self, *args):
        return subprocess.run(["git", "-C", str(self.source), *args], capture_output=True, check=True).stdout

    def commit(self, message, *extra):
        return self.git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
                        "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null",
                        "commit", "-qm", message, *extra)

    def span(self, function):
        lines = self.body.splitlines(keepends=True)
        first = next(i for i, line in enumerate(lines)
                     if line.startswith(("export function " + function + "(").encode()))
        last = next(i for i in range(first, len(lines)) if lines[i] == b"}\n")
        return {"first_line": first + 1, "last_line": last + 1,
                "sha256": m.dependency.digest(b"".join(lines[first:last + 1]))}

    def operation(self, function="saveQuiz", target="fixture_quiz_results", action="insert", columns=None):
        if columns is None:
            columns = ["user_id", "quiz_mode", "group_id", "total_questions", "correct_answers", "answers"]
        return {"id": "fictional_operation", "source": "fixture", "path": "client.mjs",
                "span": self.span(function), "target": m.dependency.relation_target("public", target),
                "action": action, "representation": action != "select", "write_columns": columns, "embeds": []}

    def rebind(self):
        self.contracts["inventory_sha256"] = m.canonical_digest(self.inventory)
        self.proposal = {
            "version": 1, "purpose": "bound-local-proposal-only",
            "inventory_sha256": m.canonical_digest(self.inventory),
            "contracts_sha256": m.canonical_digest(self.contracts),
            "capture_sha256": m.canonical_digest(self.capture),
            "objects": [{"name": row["name"], "fingerprint": row["fingerprint"], "classification": "trusted-only"}
                        for row in self.capture],
        }

    def bundle(self):
        return {"version": 1, "purpose": "bound-table-capture-only",
                "inventory": self.inventory, "capture": self.capture}

    def render(self):
        return m.render_bound(self.bundle(), self.contracts, {"fixture": self.source}, self.proposal)

    def cli_inputs(self):
        for filename, value in (("bundle.json", self.bundle()), ("contracts.json", self.contracts),
                                ("proposal.json", self.proposal)):
            (self.root / filename).write_text(json.dumps(value), encoding="utf-8")
        return ["render", "--bundle", str(self.root / "bundle.json"), "--contracts", str(self.root / "contracts.json"),
                "--manifest", str(self.root / "proposal.json"), "--source-root", "fixture=" + str(self.source),
                "--output", str(self.root / "private.sql")]

    def run_cli(self, *args):
        return subprocess.run([sys.executable, str(TOOL), *args], capture_output=True, text=True)

    def test_bound_success_retains_original_guard_rollback_and_independent_holds(self):
        before = deepcopy((self.inventory, self.contracts, self.capture, self.proposal))
        sql = self.render()
        self.assertEqual(before, (self.inventory, self.contracts, self.capture, self.proposal))
        self.assertIn("current_database()<>'kg_ol3c_scoped_fixture'", sql)
        self.assertIn("current_user<>'postgres'", sql)
        self.assertIn("inet_server_addr() IS NOT NULL", sql)
        self.assertTrue(sql.endswith("ROLLBACK;\n"))
        self.assertNotIn("\nCOMMIT;", sql)
        self.assertNotIn("\nGRANT ", sql)
        self.assertIn("authorization=HOLD; installation_authorized=false", sql)
        for gate in m.dependency.REMAINING_HOLDS:
            self.assertIn("-- Remaining HOLD: " + gate, sql)
        self.assertIn("render time only", sql)

    def test_required_returned_insert_privileges_are_rechecked_inside_lock_before_changes(self):
        sql = self.render()
        first_check = sql.index("IF NOT has_schema_privilege('authenticated','public','USAGE')")
        self.assertLess(sql.index('LOCK TABLE public."fixture_quiz_results"'), first_check)
        self.assertLess(sql.index("Exact reviewed table scope differs"), first_check)
        self.assertLess(first_check, sql.index("REVOKE ALL PRIVILEGES"))
        self.assertIn("('public.\"fixture_quiz_results\"','INSERT')", sql)
        self.assertIn("('public.\"fixture_quiz_results\"','SELECT')", sql)
        self.assertNotIn("('public.\"fixture_quiz_results\"','DELETE')", sql)
        self.assertIn("Bound client privilege differs", sql)

    def test_canonical_binding_covers_entire_inventory_including_out_of_scope_metadata(self):
        self.inventory["relations"][1]["owner"] = "changed_fictional_owner"
        with self.assertRaises(ValueError):
            self.render()

    def test_stale_contract_and_capture_digests_each_reject_before_render(self):
        for target, key, value in ((self.contracts["operations"][0], "representation", False),
                                   (self.capture[0], "fingerprint", "b" * 64)):
            with self.subTest(key=key):
                original = target[key]
                target[key] = value
                with self.assertRaises(ValueError):
                    self.render()
                target[key] = original

    def test_recomputed_hashes_do_not_bypass_source_worktree_verification(self):
        (self.source / "client.mjs").write_bytes(self.body + b"// changed fictional source\n")
        self.contracts["sources"][0]["files"][0]["sha256"] = m.dependency.digest(
            (self.source / "client.mjs").read_bytes())
        self.rebind()
        with self.assertRaises(ValueError):
            self.render()

    def test_same_file_bytes_at_different_head_require_new_source_review(self):
        self.commit("Fictional head changed", "--allow-empty")
        with self.assertRaises(ValueError):
            self.render()

    def test_recomputed_binding_does_not_bypass_span_or_repository_checks(self):
        self.contracts["operations"][0]["span"]["sha256"] = "f" * 64
        self.rebind()
        with self.assertRaises(ValueError):
            self.render()
        self.contracts["operations"][0]["span"] = self.span("saveQuiz")
        self.rebind()
        self.git("remote", "set-url", "origin", "https://github.com/fictional/different.git")
        with self.assertRaises(ValueError):
            self.render()

    def test_edited_clear_report_cannot_replace_raw_contracts(self):
        report = m.dependency.review(self.inventory, self.contracts, {"fixture": self.source})
        report.update(bounded_catalog_checks="CLEAR", findings=[])
        self.contracts = report
        self.rebind()
        with self.assertRaises(ValueError):
            self.render()

    def test_missing_returned_row_or_schema_grants_remain_held_even_after_rebinding(self):
        self.inventory["relations"][0]["effective_access"][1]["privileges"] = ["INSERT"]
        self.rebind()
        with self.assertRaises(ValueError):
            self.render()
        self.inventory["relations"][0] = table("fixture_quiz_results")
        self.inventory["api_schema_usage"][0]["auth_usage"] = False
        self.rebind()
        with self.assertRaises(ValueError):
            self.render()

    def test_exact_table_set_refuses_unbound_addition_and_captured_extra(self):
        self.capture.append(capture("fixture_unrelated", "b" * 64))
        self.rebind()
        with self.assertRaises(ValueError):
            self.render()
        self.proposal["objects"].pop()
        with self.assertRaises(ValueError):
            self.render()

    def test_exact_table_set_refuses_missing_reached_table(self):
        operation = self.operation("loadGrammar", "fixture_grammar_points", "select", [])
        operation["id"] = "grammar_read"
        self.contracts["operations"].append(operation)
        self.contracts["review_scope"].append(operation["target"])
        self.inventory["relations"].append(table("fixture_grammar_points"))
        self.rebind()
        with self.assertRaises(ValueError):
            self.render()

    def test_matching_hashes_do_not_approve_unsupported_classification_or_legacy_prose(self):
        original = deepcopy(self.proposal)
        for change in (lambda p: p["objects"][0].update(classification="public-read-only"),
                       lambda p: p["objects"][0].update(evidence="owner says approved"),
                       lambda p: p.update(installation_authorized=True),
                       lambda p: p.update(version=True)):
            self.proposal = deepcopy(original)
            change(self.proposal)
            with self.assertRaises(ValueError):
                self.render()
        self.proposal = {"version": 1, "purpose": "local-proposal-only", "objects": [
            {"name": "fixture_quiz_results", "fingerprint": "a" * 64,
             "classification": "trusted-only", "evidence": "arbitrary prose"}]}
        with self.assertRaises(ValueError):
            self.render()

    def test_changed_fingerprint_and_unsupported_capture_shape_are_rejected(self):
        self.capture[0]["fingerprint"] = "b" * 64
        self.proposal["capture_sha256"] = m.canonical_digest(self.capture)
        with self.assertRaises(ValueError):
            self.render()
        for field, value in (("inherited", True), ("client_owner", True), ("column_acl", True),
                             ("rls", False), ("kind", "p")):
            self.capture = [capture("fixture_quiz_results")]
            self.capture[0][field] = value
            self.rebind()
            with self.subTest(field=field), self.assertRaises(ValueError):
                self.render()

    def test_inventory_capture_overlap_disagreement_cannot_be_promoted(self):
        for field, value in (("kind", "v"), ("rls", False), ("column_acls", [{"column": "answers", "acl": "fictional"}])):
            self.inventory["relations"][0] = table("fixture_quiz_results")
            self.inventory["relations"][0][field] = value
            self.rebind()
            with self.subTest(field=field), self.assertRaises(ValueError):
                self.render()

    def test_serial_and_identity_dependencies_stay_held_without_scope_expansion(self):
        self.inventory["relations"].append(table("fixture_quiz_id_seq", "S"))
        for kind in ("a", "i"):
            self.inventory["sequence_dependencies"] = [{"sequence_name": "fixture_quiz_id_seq", "table_schema": "public",
                                                        "table_name": "fixture_quiz_results", "column_name": "id",
                                                        "dependency_type": kind}]
            self.rebind()
            before = deepcopy(self.proposal)
            with self.subTest(kind=kind), self.assertRaises(ValueError):
                self.render()
            self.assertEqual(self.proposal, before)

    def test_unknown_payload_and_explicit_embedded_join_stay_held(self):
        self.contracts["operations"][0]["write_columns"] = None
        self.rebind()
        with self.assertRaises(ValueError):
            self.render()
        operation = self.operation("loadGrammar", "fixture_grammar_points", "select", [])
        operation["embeds"] = [m.dependency.relation_target("public", "fixture_grammar_groups")]
        self.contracts["operations"] = [operation]
        self.contracts["review_scope"] = [operation["target"], *operation["embeds"]]
        self.inventory["relations"] = [table("fixture_grammar_points"), table("fixture_grammar_groups")]
        self.capture = [capture("fixture_grammar_points"), capture("fixture_grammar_groups", "b" * 64)]
        self.rebind()
        with self.assertRaises(ValueError):
            self.render()

    def test_capture_sql_uses_both_existing_queries_and_one_readonly_snapshot(self):
        with patch.object(subprocess, "run", side_effect=AssertionError("must not dispatch")):
            sql = m.capture_bundle_sql(["fixture_quiz_results"])
        inventory_sql = (TOOL.parent / "ol3c-shared-access-inventory.sql").read_text().strip()[:-1]
        self.assertIn(inventory_sql, sql)
        self.assertIn(m.scoped.capture_json_query(["fixture_quiz_results"]).strip()[:-1], sql)
        self.assertIn("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;", sql)
        self.assertTrue(sql.endswith("ROLLBACK;\n"))
        self.assertIn("not provenance or owner approval", sql)
        with self.assertRaises(ValueError):
            m.capture_bundle_sql(["fixture_quiz_results;COMMIT"])
        with self.assertRaises(ValueError):
            m.capture_bundle_sql(["kg_protected"])

    def test_bundle_shape_and_sql_insertion_boundary_fail_closed(self):
        bundle = self.bundle()
        bundle["approved"] = True
        with self.assertRaises(ValueError):
            m.render_bound(bundle, self.contracts, {"fixture": self.source}, self.proposal)
        original = self.render()
        for sql in (original.replace(m.ANCHOR, ""), original + m.ANCHOR,
                    original.replace("ROLLBACK;\n", "COMMIT;\n")):
            with patch.object(m.scoped, "render_rehearsal", return_value=sql):
                with self.assertRaises(ValueError):
                    self.render()

    def test_renderer_commit_or_end_before_final_rollback_is_rejected(self):
        original = self.render()
        for command in ("COMMIT", "COMMIT WORK", "COMMIT TRANSACTION AND CHAIN", "END", "END TRANSACTION",
                        "END WORK", "PREPARE TRANSACTION 'fictional-prepared'", "ABORT", "START TRANSACTION"):
            # Keep the expected final ROLLBACK and insertion anchor intact. A
            # count/end-of-file check alone would accept these early boundaries.
            sql = original.replace("ROLLBACK;\n", "/* fictional boundary change */ " + command + ";\nROLLBACK;\n")
            with self.subTest(command=command), patch.object(m.scoped, "render_rehearsal", return_value=sql):
                with self.assertRaises(ValueError):
                    self.render()

    def test_private_sql_output_permissions_nooverwrite_symlink_and_repository_rejection(self):
        output = self.root / "private.sql"
        m.write_private_sql(output, self.render())
        original = output.read_bytes()
        self.assertEqual(stat.S_IMODE(output.stat().st_mode), 0o600)
        with self.assertRaises(OSError):
            m.write_private_sql(output, "replacement")
        self.assertEqual(output.read_bytes(), original)
        symlink = self.root / "alias.sql"
        symlink.symlink_to(output)
        with self.assertRaises(OSError):
            m.write_private_sql(symlink, "replacement")
        with self.assertRaises(ValueError):
            m.write_private_sql(self.source / "ignored-private.sql", "private")
        self.assertFalse((self.source / "ignored-private.sql").exists())

    def test_cli_success_is_fixed_hold_and_refusal_does_not_leak_private_values(self):
        args = self.cli_inputs()
        result = self.run_cli(*args)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "OL3C_BOUND_LOCAL_PROPOSAL_ONLY; authorization=HOLD; installation_authorized=false")
        self.assertEqual(result.stderr, "")
        result = self.run_cli(*args)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout.strip(), "OL3C_BOUND_PROPOSAL_REJECTED; authorization=HOLD")
        self.assertEqual(result.stderr, "")

    def test_cli_malformed_arguments_and_duplicate_json_are_redacted(self):
        canary = "fictional-private-canary@example.invalid"
        for args in (("render", "--secret=" + canary), (canary,), ("capture-sql", canary)):
            result = self.run_cli(*args)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(result.stdout.strip(), "OL3C_BOUND_PROPOSAL_REJECTED; authorization=HOLD")
            self.assertEqual(result.stderr, "")
        args = self.cli_inputs()
        (self.root / "bundle.json").write_text('{"secret":"' + canary + '","secret":true}')
        result = self.run_cli(*args)
        self.assertEqual(result.returncode, 1)
        self.assertNotIn(canary, result.stdout + result.stderr)
        self.assertFalse((self.root / "private.sql").exists())
        result = self.run_cli("--help")
        self.assertEqual(result.returncode, 0)
        self.assertIn("capture-sql", result.stdout)

    def test_digest_ignores_key_order_but_not_values_and_rejects_nonfinite_values(self):
        self.assertEqual(m.canonical_digest({"a": 1, "b": "fictional"}),
                         m.canonical_digest({"b": "fictional", "a": 1}))
        self.assertNotEqual(m.canonical_digest({"a": 1}), m.canonical_digest({"a": 2}))
        with self.assertRaises(ValueError):
            m.canonical_digest({"a": float("nan")})


if __name__ == "__main__":
    unittest.main()
