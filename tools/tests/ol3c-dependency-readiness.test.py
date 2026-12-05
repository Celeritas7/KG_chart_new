"""Offline source-shaped dependency checks; all catalogs and Git identities are fictional."""
from copy import deepcopy
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


TOOL = Path(__file__).resolve().parents[1] / "ol3c-dependency-readiness.py"
FIXTURE = Path(__file__).resolve().parent / "fixtures" / "ol3c-dependency-client.mjs"
spec = importlib.util.spec_from_file_location("readiness", TOOL)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


def table(name, privileges=("SELECT", "INSERT", "UPDATE", "DELETE"), kind="r", schema="public"):
    return {"schema": schema, "name": name, "kind": kind, "owner": "fixture_owner", "acl": None,
            "rls": kind == "r", "force_rls": False, "reloptions": None,
            "view_definition_sha256": "b" * 64 if kind in {"v", "m"} else None,
            "effective_access": [{"role": role, "privileges": list(privileges) if role == "authenticated" else []}
                                 for role in ("anon", "authenticated", "service_role")], "column_acls": []}


def inventory(*relations):
    result = {key: [] for key in m.ARRAY_KEYS}
    result.update(scope="private catalog review only", captured_at="2000-01-01T00:00:00+00:00",
                  server_version="17.0 fictional", gateway_schema_setting=None,
                  limitations="Fictional catalog, no hosted access.", relations=list(relations),
                  api_schema_usage=[{"schema": "public", "anon_usage": True, "auth_usage": True}])
    return result


def rpc(args="requested_owner uuid", **changes):
    result = {"schema": "public", "name": "fixture_report", "args": args, "kind": "f",
              "owner": "fixture_owner", "acl": None, "definer": True, "config": ["search_path=pg_catalog"],
              "definition_sha256": "c" * 64, "anon_execute": False,
              "authenticated_execute": True, "service_execute": True}
    result.update(changes)
    return result


class DependencyReadiness(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(prefix="ol3c-fictional-")
        cls.root = Path(cls.temporary.name)
        cls.source = cls.root / "source"
        cls.source.mkdir()
        cls.body = FIXTURE.read_bytes()
        (cls.source / "client.mjs").write_bytes(cls.body)
        cls.git("init", "-q")
        cls.git("remote", "add", "origin", "https://github.com/fictional/ol3c-fixture.git")
        cls.git("add", "client.mjs")
        cls.git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
                "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "commit", "-qm", "Fictional client fixture")
        cls.head = cls.git("rev-parse", "HEAD").decode().strip()

    @classmethod
    def tearDownClass(cls):
        cls.temporary.cleanup()

    @classmethod
    def git(cls, *args):
        result = subprocess.run(["git", "-C", str(cls.source), *args], capture_output=True, check=True)
        return result.stdout

    def span(self, function):
        lines = self.body.splitlines(keepends=True)
        first = next(i for i, line in enumerate(lines) if line.startswith(("export function " + function + "(").encode()))
        last = next(i for i in range(first, len(lines)) if lines[i] == b"}\n")
        return {"first_line": first + 1, "last_line": last + 1, "sha256": m.digest(b"".join(lines[first:last + 1]))}

    def operation(self, shape="quiz"):
        options = {
            "quiz": ("saveQuiz", "fixture_quiz_results", "insert", True,
                     ["user_id", "quiz_mode", "group_id", "total_questions", "correct_answers", "answers"]),
            "mechanism": ("saveMechanism", "fixture_mechanism_state", "upsert", True, None),
            "view": ("readNestedView", "fixture_outer_view", "select", False, []),
            "grammar": ("loadGrammar", "fixture_grammar_points", "select", False, []),
            "rpc": ("callReviewedRoutine", "fixture_report", "call", False, []),
        }
        function, relation, action, representation, columns = options[shape]
        target = m.relation_target("public", relation)
        if shape == "rpc":
            target = {"kind": "routine", "schema": "public", "name": relation, "args": "requested_owner uuid"}
        return {"id": shape, "source": "fixture", "path": "client.mjs", "span": self.span(function),
                "target": target, "action": action, "representation": representation,
                "write_columns": columns, "embeds": []}

    def manifest(self, data, operations=None, scope=None):
        operations = operations or [self.operation()]
        return {"version": 1, "purpose": "dependency-review-only", "inventory_sha256": m.inventory_digest(data),
                "sources": [{"id": "fixture", "repository": "fictional/ol3c-fixture", "commit": self.head,
                             "files": [{"path": "client.mjs", "sha256": m.digest(self.body)}]}],
                "operations": operations,
                "review_scope": scope or [deepcopy(operation["target"]) for operation in operations]}

    def check(self, data, manifest=None):
        return m.review(data, manifest or self.manifest(data), {"fixture": self.source})

    def codes(self, report):
        return {entry["code"] for entry in report["findings"]}

    def test_matched_insert_contract_is_still_held_for_independent_owner_and_server_gates(self):
        report = self.check(inventory(table("fixture_quiz_results")))
        self.assertEqual(report["bounded_catalog_checks"], "CLEAR")
        self.assertEqual(report["status"], "HOLD")
        self.assertFalse(report["installation_authorized"])
        self.assertIn("PRIVATE_IDENTITY_OWNER_DECISION", report["remaining_holds"])
        self.assertIn("PUBLIC_CONTENT_OWNER_DECISION", report["remaining_holds"])
        self.assertIn("EXACT_RLS_PREDICATES_AND_ORIGINAL_OWNER_COMPATIBILITY", report["remaining_holds"])
        self.assertEqual({r["privilege"] for r in report["requirements"]}, {"INSERT", "SELECT"})

    def test_returned_insert_requires_select_not_just_insert(self):
        report = self.check(inventory(table("fixture_quiz_results", ("INSERT",))))
        denied = [r["privilege"] for r in report["requirements"] if not r["captured_authenticated_grant"]]
        self.assertEqual(denied, ["SELECT"])
        self.assertIn("REQUIRED_TABLE_GRANT_NOT_CAPTURED", self.codes(report))

    def test_upsert_requires_update_and_select_and_keeps_dynamic_payload_hold(self):
        data = inventory(table("fixture_mechanism_state", ("INSERT",)))
        report = self.check(data, self.manifest(data, [self.operation("mechanism")]))
        self.assertEqual({r["privilege"] for r in report["requirements"] if not r["captured_authenticated_grant"]}, {"SELECT", "UPDATE"})
        self.assertIn("PAYLOAD_COLUMNS_UNRESOLVED", self.codes(report))

    def nested_views(self):
        data = inventory(table("fixture_outer_view", ("SELECT",), "v"),
                         table("fixture_inner_view", ("SELECT",), "v"),
                         table("fixture_base_records", ("SELECT",)))
        for row in data["relations"][:2]:
            row["reloptions"] = ["security_invoker=true"]
        data["view_dependencies"] = [
            {"schema": "public", "view_name": "fixture_outer_view", "referenced_schema": "public", "referenced_relation": "fixture_inner_view"},
            {"schema": "public", "view_name": "fixture_inner_view", "referenced_schema": "public", "referenced_relation": "fixture_base_records"},
        ]
        return data

    def test_nested_view_closure_does_not_silently_expand_approved_review_scope(self):
        data = self.nested_views()
        manifest = self.manifest(data, [self.operation("view")])
        before = deepcopy(manifest)
        report = self.check(data, manifest)
        self.assertEqual(manifest, before)
        self.assertEqual(set(report["required_objects"]), {
            "relation:public.fixture_outer_view", "relation:public.fixture_inner_view", "relation:public.fixture_base_records"})
        missing = {r["object"] for r in report["findings"] if r["code"] == "DEPENDENCY_OUTSIDE_REVIEW_SCOPE"}
        self.assertEqual(missing, {"relation:public.fixture_inner_view", "relation:public.fixture_base_records"})
        self.assertIn("VIEW_ROUTINE_DEPENDENCIES_NOT_CAPTURED", self.codes(report))

    def test_complete_invoker_graph_still_checks_underlying_privilege(self):
        data = self.nested_views()
        data["relations"][2]["effective_access"][1]["privileges"] = []
        scope = [m.relation_target(row["schema"], row["name"]) for row in data["relations"]]
        report = self.check(data, self.manifest(data, [self.operation("view")], scope))
        self.assertNotIn("DEPENDENCY_OUTSIDE_REVIEW_SCOPE", self.codes(report))
        self.assertTrue(any(r["object"].endswith("fixture_base_records") and not r["captured_authenticated_grant"] for r in report["requirements"]))

    def test_owner_views_materialized_views_and_empty_dependency_lists_stay_held(self):
        for kind, code in [("v", "VIEW_OWNER_CONTEXT_REVIEW_REQUIRED"), ("m", "MATERIALIZED_VIEW_DELIVERY_REVIEW_REQUIRED")]:
            with self.subTest(kind=kind):
                data = inventory(table("fixture_outer_view", ("SELECT",), kind))
                report = self.check(data, self.manifest(data, [self.operation("view")]))
                self.assertIn(code, self.codes(report))
                self.assertIn("VIEW_RELATION_DEPENDENCIES_UNCONFIRMED", self.codes(report))

    def test_cycle_and_uncaptured_cross_schema_dependency_are_reported(self):
        for cycle in (True, False):
            data = self.nested_views()
            data["view_dependencies"][1].update(referenced_schema="public" if cycle else "fixture_private",
                                                 referenced_relation="fixture_outer_view" if cycle else "fixture_missing")
            report = self.check(data, self.manifest(data, [self.operation("view")]))
            self.assertIn("VIEW_DEPENDENCY_CYCLE" if cycle else "RELATION_NOT_CAPTURED", self.codes(report))

    def test_serial_and_identity_defaults_are_included_and_not_invented_as_safe_grants(self):
        for dependency_type in ("a", "i"):
            with self.subTest(dependency_type=dependency_type):
                data = inventory(table("fixture_quiz_results"), table("fixture_quiz_id_seq", (), "S"))
                data["sequence_dependencies"] = [{"sequence_name": "fixture_quiz_id_seq", "table_schema": "public",
                                                  "table_name": "fixture_quiz_results", "column_name": "id", "dependency_type": dependency_type}]
                report = self.check(data)
                self.assertIn("relation:public.fixture_quiz_id_seq", report["required_objects"])
                self.assertIn("SEQUENCE_DEFAULT_AND_PRIVILEGE_REVIEW_REQUIRED", self.codes(report))
                self.assertIn("DEPENDENCY_OUTSIDE_REVIEW_SCOPE", self.codes(report))
                self.assertFalse(any(r["privilege"] == "USAGE" for r in report["requirements"]))

    def test_embedded_reads_require_separate_relation_scope_and_select(self):
        data = inventory(table("fixture_grammar_points", ("SELECT",)), table("fixture_grammar_groups", ()))
        operation = self.operation("grammar")
        operation["embeds"] = [m.relation_target("public", "fixture_grammar_groups")]
        report = self.check(data, self.manifest(data, [operation]))
        self.assertIn("EMBEDDED_RELATION_JOIN_CONTRACT_UNMODELED", self.codes(report))
        self.assertIn("DEPENDENCY_OUTSIDE_REVIEW_SCOPE", self.codes(report))
        self.assertTrue(any(r["object"].endswith("fixture_grammar_groups") and not r["captured_authenticated_grant"] for r in report["requirements"]))

    def test_routine_overloads_require_exact_signature_and_never_certify_bodies(self):
        data = inventory()
        data["routines"] = [rpc(), rpc("requested_owner text", authenticated_execute=False)]
        operation = self.operation("rpc")
        for args, expected in [(None, "EXACT_ROUTINE_SIGNATURE_REQUIRED"),
                               ("requested_owner integer", "ROUTINE_NOT_CAPTURED"),
                               ("requested_owner text", "ROUTINE_EXECUTE_NOT_CAPTURED"),
                               ("requested_owner uuid", None)]:
            with self.subTest(args=args):
                operation["target"]["args"] = args
                report = self.check(data, self.manifest(data, [operation]))
                if expected:
                    self.assertIn(expected, self.codes(report))
                self.assertIn("ROUTINE_BODY_DYNAMIC_SQL_AND_SERVICE_PATHS_UNMODELED", self.codes(report))

    def test_unreached_scope_not_silently_accepted(self):
        data = inventory(table("fixture_quiz_results"), table("fixture_unrelated"))
        manifest = self.manifest(data)
        manifest["review_scope"].append(m.relation_target("public", "fixture_unrelated"))
        report = self.check(data, manifest)
        self.assertIn("REVIEW_SCOPE_NOT_REACHED_BY_CONTRACT", self.codes(report))
        self.assertNotIn("relation:public.fixture_unrelated", report["required_objects"])

    def test_rls_column_acl_partition_and_schema_usage_cannot_be_overlooked(self):
        changes = [("rls", False, "TABLE_RLS_NOT_ENABLED"),
                   ("column_acls", [{"column": "answers", "acl": "fictional"}], "COLUMN_ACL_REVIEW_REQUIRED"),
                   ("kind", "p", "PARTITION_OR_FOREIGN_TABLE_REVIEW_REQUIRED")]
        for key, value, expected in changes:
            data = inventory(table("fixture_quiz_results"))
            data["relations"][0][key] = value
            self.assertIn(expected, self.codes(self.check(data)))
        data = inventory(table("fixture_quiz_results"))
        data["api_schema_usage"][0]["auth_usage"] = False
        self.assertIn("AUTHENTICATED_SCHEMA_USAGE_UNCONFIRMED", self.codes(self.check(data)))

    def test_whole_catalog_binding_catches_policy_and_unrelated_metadata_drift(self):
        data = inventory(table("fixture_quiz_results"))
        manifest = self.manifest(data)
        for key, value in [("policies", [{"using_expr": "fictional changed predicate"}]),
                           ("storage_buckets", [{"bucket": "fictional", "public": True}]),
                           ("captured_at", "2001-01-01T00:00:00+00:00")]:
            changed = deepcopy(data)
            changed[key] = value
            with self.subTest(key=key), self.assertRaisesRegex(m.ReviewInputError, "INVENTORY_BYTES_CHANGED"):
                self.check(changed, manifest)

    def test_exact_source_commit_repository_span_and_identifier_are_required(self):
        data = inventory(table("fixture_quiz_results"))
        for change in ("commit", "repository", "span", "file_hash", "target", "column"):
            manifest = self.manifest(data)
            if change == "commit": manifest["sources"][0]["commit"] = "f" * 40
            elif change == "repository": manifest["sources"][0]["repository"] = "fictional/other"
            elif change == "span": manifest["operations"][0]["span"]["sha256"] = "f" * 64
            elif change == "file_hash": manifest["sources"][0]["files"][0]["sha256"] = "f" * 64
            elif change == "target": manifest["operations"][0]["target"]["name"] = "fixture_unreviewed"
            elif change == "column": manifest["operations"][0]["write_columns"].append("id")
            with self.subTest(change=change), self.assertRaises(m.ReviewInputError):
                self.check(data, manifest)

    def test_worktree_edits_and_symlinks_do_not_satisfy_committed_source_binding(self):
        data = inventory(table("fixture_quiz_results"))
        path = self.source / "client.mjs"
        try:
            path.write_bytes(self.body + b"// unreviewed edit\n")
            with self.assertRaisesRegex(m.ReviewInputError, "SOURCE_BYTES_CHANGED"):
                self.check(data)
            path.unlink()
            outside = self.root / "outside.mjs"
            outside.write_bytes(self.body)
            path.symlink_to(outside)
            with self.assertRaisesRegex(m.ReviewInputError, "SOURCE_SYMLINK_UNSUPPORTED"):
                self.check(data)
        finally:
            path.unlink()
            path.write_bytes(self.body)

    def test_replacement_refs_cannot_rebind_source_bytes_under_the_original_commit(self):
        data = inventory(table("fixture_quiz_results"))
        manifest = self.manifest(data)
        original_blob = self.git("rev-parse", self.head + ":client.mjs").decode().strip()
        replacement = self.body.replace(b"correct_answers: 1", b"correct_answers: 0")
        replacement_blob = subprocess.run(
            ["git", "-C", str(self.source), "hash-object", "-w", "--stdin"],
            input=replacement, capture_output=True, check=True).stdout.decode().strip()
        self.git("replace", original_blob, replacement_blob)
        path = self.source / "client.mjs"
        try:
            path.write_bytes(replacement)
            manifest["sources"][0]["files"][0]["sha256"] = m.digest(replacement)
            span = manifest["operations"][0]["span"]
            span["sha256"] = m.digest(b"".join(replacement.splitlines(keepends=True)
                                               [span["first_line"] - 1:span["last_line"]]))
            self.assertEqual(self.git("rev-parse", "HEAD").decode().strip(), self.head)
            self.assertEqual(self.git("cat-file", "blob", self.head + ":client.mjs"), replacement)
            self.assertEqual(m.git(self.source, "cat-file", "blob", self.head + ":client.mjs"), self.body)
            with self.assertRaisesRegex(m.ReviewInputError, "SOURCE_BYTES_CHANGED"):
                self.check(data, manifest)
            path.write_bytes(self.body)
            self.assertEqual(self.check(data)["bounded_catalog_checks"], "CLEAR")
        finally:
            self.git("replace", "-d", original_blob)
            path.write_bytes(self.body)

    def test_missing_promisor_blob_cannot_dispatch_a_transport_or_fetch_source(self):
        data = inventory(table("fixture_quiz_results"))
        manifest = self.manifest(data)
        original_blob = self.git("rev-parse", self.head + ":client.mjs").decode().strip()
        blob_path = self.source / ".git" / "objects" / original_blob[:2] / original_blob[2:]
        original_bytes = blob_path.read_bytes()
        with tempfile.TemporaryDirectory(prefix="local-transport-", dir=self.root) as directory:
            helper_root = Path(directory)
            marker = helper_root / "transport-dispatched"
            helper = helper_root / "git-remote-ol3cfixture"
            # This helper only writes a local marker and exits. Even the baseline
            # allows no network protocol, file transport or external service.
            helper.write_text("#!" + sys.executable + "\nfrom pathlib import Path\nPath(" +
                              repr(str(marker)) + ").write_text('local fixture only')\nraise SystemExit(1)\n")
            helper.chmod(0o700)
            rewrite = "url.ol3cfixture::local.insteadOf"
            self.git("config", "remote.origin.promisor", "true")
            self.git("config", rewrite, "https://github.com/fictional/ol3c-fixture.git")
            try:
                blob_path.unlink()
                environment = {"PATH": str(helper_root) + os.pathsep + os.environ["PATH"],
                               "GIT_ALLOW_PROTOCOL": "ol3cfixture", "GIT_NO_LAZY_FETCH": "0"}
                with patch.dict(os.environ, environment):
                    ordinary = subprocess.run(["git", "-C", str(self.source), "cat-file", "blob",
                                               self.head + ":client.mjs"], capture_output=True, timeout=10)
                    self.assertNotEqual(ordinary.returncode, 0)
                    self.assertTrue(marker.exists(), "Baseline must exercise implicit local transport dispatch")
                    marker.unlink()
                    with self.assertRaisesRegex(m.ReviewInputError, "SOURCE_GIT_UNAVAILABLE"):
                        self.check(data, manifest)
                    self.assertFalse(marker.exists(), "Checker must override a permissive caller allowlist")
                    self.assertFalse(blob_path.exists())
            finally:
                blob_path.write_bytes(original_bytes)
                self.git("config", "--unset", "remote.origin.promisor")
                self.git("config", "--unset", rewrite)

    def test_duplicate_objects_grants_json_and_scope_are_rejected(self):
        for change in ("object", "grant", "scope", "json", "missing_array"):
            data = inventory(table("fixture_quiz_results"))
            manifest = self.manifest(data)
            with self.subTest(change=change), self.assertRaises((m.ReviewInputError, ValueError)):
                if change == "json":
                    path = self.root / "duplicate.json"
                    path.write_text('{"scope":"one","scope":"two"}')
                    m.read_json(path)
                    continue
                if change == "object": data["relations"].append(deepcopy(data["relations"][0]))
                elif change == "grant": data["relations"][0]["effective_access"].append(deepcopy(data["relations"][0]["effective_access"][0]))
                elif change == "scope": manifest["review_scope"] *= 2
                elif change == "missing_array": del data["view_dependencies"]
                manifest["inventory_sha256"] = m.inventory_digest(data)
                self.check(data, manifest)

    def test_arbitrary_evidence_or_approval_fields_do_not_replace_binding(self):
        data = inventory(table("fixture_quiz_results"))
        for key in ("evidence", "identity_approved", "public_approved", "install"):
            manifest = self.manifest(data)
            manifest[key] = "approved in prose"
            with self.subTest(key=key), self.assertRaises(m.ReviewInputError):
                self.check(data, manifest)

    def test_private_report_refuses_repositories_overwrite_and_symlinks(self):
        report = self.check(inventory(table("fixture_quiz_results")))
        target = self.root / "private-report.json"
        m.write_private(target, report)
        self.assertEqual(target.stat().st_mode & 0o777, 0o600)
        with self.assertRaises(FileExistsError):
            m.write_private(target, report)
        link = self.root / "private-report-link.json"
        link.symlink_to(target)
        with self.assertRaises(FileExistsError):
            m.write_private(link, report)
        with self.assertRaisesRegex(m.ReviewInputError, "REPORT_DESTINATION_IS_REPOSITORY"):
            m.write_private(self.source / "private-report.json", report)
        self.assertEqual(json.loads(target.read_text()), report)

    def test_cli_redacts_identifiers_and_keeps_success_exit_distinct_from_approval(self):
        with tempfile.TemporaryDirectory(prefix="ol3c-cli-fictional-") as directory:
            path = Path(directory)
            data = inventory(table("fixture_quiz_results"))
            capture, contract, output = path / "inventory.json", path / "contract.json", path / "report.json"
            capture.write_text(json.dumps(data))
            contract.write_text(json.dumps(self.manifest(data)))
            args = [sys.executable, str(TOOL), "check", "--inventory", str(capture), "--contracts", str(contract),
                    "--source-root", "fixture=" + str(self.source), "--output", str(output)]
            result = subprocess.run(args, text=True, capture_output=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("authorization=HOLD", result.stdout)
            self.assertNotIn("fixture_quiz_results", result.stdout + result.stderr)
            self.assertEqual(json.loads(output.read_text())["status"], "HOLD")
            output.unlink()
            data["relations"][0]["effective_access"][1]["privileges"] = ["INSERT"]
            capture.write_text(json.dumps(data)); contract.write_text(json.dumps(self.manifest(data)))
            result = subprocess.run(args, text=True, capture_output=True)
            self.assertEqual(result.returncode, 2)
            self.assertIn("authorization=HOLD", result.stdout)
            output.unlink()
            capture.write_text('{"private-secret-marker": invalid json}')
            result = subprocess.run(args, text=True, capture_output=True)
            self.assertEqual(result.returncode, 1)
            self.assertNotIn("private-secret-marker", result.stdout + result.stderr)
            self.assertFalse(output.exists())

    def test_root_and_subparser_argument_errors_never_echo_private_values(self):
        cases = [
            ["PRIVATE_ROOT_MODE_MARKER"],
            ["check", "--inventory", "/fictional/PRIVATE_PATH_MARKER.json",
             "--contracts", "/fictional/contract.json", "--source-root"],
            ["check", "--inventory", "/fictional/PRIVATE_PATH_MARKER.json",
             "--contracts", "/fictional/contract.json", "--source-root", "fixture=/fictional/source",
             "--output", "/fictional/report.json", "--unexpected", "PRIVATE_VALUE_MARKER"],
            ["fingerprint", "--inventory"],
        ]
        for arguments in cases:
            with self.subTest(arguments=arguments):
                result = subprocess.run([sys.executable, str(TOOL), *arguments],
                                        text=True, capture_output=True)
                self.assertEqual(result.returncode, 1)
                self.assertEqual(result.stdout, "OL3C_DEPENDENCY_INPUT_REJECTED; authorization=HOLD\n")
                self.assertEqual(result.stderr, "")

    def test_root_and_subparser_help_remains_available(self):
        for arguments in (["--help"], ["check", "--help"], ["fingerprint", "--help"]):
            with self.subTest(arguments=arguments):
                result = subprocess.run([sys.executable, str(TOOL), *arguments],
                                        text=True, capture_output=True)
                self.assertEqual(result.returncode, 0)
                self.assertIn("usage:", result.stdout)
                self.assertIn("--help", result.stdout)
                self.assertNotIn("OL3C_DEPENDENCY_INPUT_REJECTED", result.stdout)
                self.assertEqual(result.stderr, "")


if __name__ == "__main__":
    unittest.main()
