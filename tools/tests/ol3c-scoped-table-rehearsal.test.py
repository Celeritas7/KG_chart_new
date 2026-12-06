"""Offline checks for the fictional PostgreSQL integration harness, not a DB pass."""
from copy import deepcopy
import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest


HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("rehearsal", HERE / "ol3c-scoped-table-rehearsal.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
scoped = m.load_tool("ol3c-scoped-table-review")
dependency = m.load_tool("ol3c-dependency-readiness")
bridge = m.load_tool("ol3c-bound-table-rehearsal")


def capture():
    return [{"name": name, "kind": "r", "rls": True, "column_acl": False,
             "inherited": False, "client_owner": False, "fingerprint": digit * 64}
            for name, digit in zip(m.TABLES, ("a", "b"))]


def rendered():
    rows = capture()
    manifest = {"version": 1, "purpose": "local-proposal-only",
                "objects": [{"name": row["name"], "fingerprint": row["fingerprint"],
                             "classification": "trusted-only", "evidence": "fictional test"} for row in rows]}
    return scoped.render_rehearsal(rows, manifest)


def fictional_inventory():
    value = {key: [] for key in dependency.ARRAY_KEYS}
    value.update(scope="private catalog review only", captured_at="2000-01-01T00:00:00+00:00",
                 server_version="17 fictional", gateway_schema_setting=None, limitations="Fictional only",
                 api_schema_usage=[{"schema": "public", "anon_usage": True, "auth_usage": True}])
    value["relations"] = [
        {"schema": "public", "name": name, "kind": "r", "owner": "fixture_owner", "acl": None,
         "rls": True, "force_rls": False, "reloptions": None, "view_definition_sha256": None,
         "effective_access": [{"role": role, "privileges": list(scoped.CRUD)}
                              for role in ("anon", "authenticated", "service_role")], "column_acls": []}
        for name in m.TABLES]
    return value


class RehearsalHarness(unittest.TestCase):
    def test_recovery_comparison_rejects_same_count_record_overwrite_and_out_of_scope_drift(self):
        baseline = {"capture": capture(), "rows": {"fixture_private_records": [{"id": 1, "note": "retained"}],
                                                   "fixture_unclassified": [{"id": 1, "note": "untouched"}]}}
        m.same_snapshot(deepcopy(baseline), baseline, "fixture")
        for change in ("same_count_value", "acl_fingerprint", "out_of_scope", "missing_relation"):
            modified = deepcopy(baseline)
            if change == "same_count_value":
                modified["rows"]["fixture_private_records"][0]["note"] = "overwritten"
            elif change == "acl_fingerprint":
                modified["capture"][0]["fingerprint"] = "c" * 64
            elif change == "out_of_scope":
                modified["rows"]["fixture_unclassified"][0]["note"] = "overwritten"
            else:
                modified["capture"].pop()
            with self.subTest(change=change), self.assertRaisesRegex(m.RehearsalFailure, "fixture"):
                m.same_snapshot(modified, baseline, "fixture")

    def test_partial_failure_point_has_first_table_changes_without_second_or_rollback(self):
        original = rendered()
        partial = m.through_first_table(original)
        self.assertIn(m.FIRST_CHANGE, partial)
        self.assertIn('CREATE POLICY ol3c_anonymous_client_closed ON public."fixture_private_records"', partial)
        self.assertNotIn(m.SECOND_CHANGE, partial)
        self.assertNotIn(m.ROLLBACK, partial)
        self.assertEqual(original, rendered())
        normal = m.with_assertions(original)
        self.assertTrue(normal.endswith(m.ROLLBACK))
        self.assertLess(normal.index(m.BEFORE_CHANGE), normal.index(m.FIRST_CHANGE))
        self.assertGreater(normal.index("OL3C_SCOPED_TABLE_ACCESS_PASS"), normal.index(m.SECOND_CHANGE))

    def test_ambiguous_or_changed_mutation_boundaries_are_refused(self):
        original = rendered()
        for altered in (original.removesuffix(m.ROLLBACK),
                        original.replace(m.SECOND_CHANGE, ""),
                        original.replace(m.FIRST_CHANGE, m.FIRST_CHANGE * 2),
                        original.replace(m.FIRST_CHANGE, "PLACEHOLDER").replace(m.SECOND_CHANGE, m.FIRST_CHANGE).replace("PLACEHOLDER", m.SECOND_CHANGE)):
            with self.subTest(sql_length=len(altered)), self.assertRaises(m.RehearsalFailure):
                m.through_first_table(altered)

    def test_psql_transport_requires_error_stop_and_checks_failed_exit(self):
        # A local inert process substitutes only the transport. No SQL is run.
        process = ("import sys; assert sys.argv[1:]==['-X','-qAt','-v','ON_ERROR_STOP=1']; "
                   "body=sys.stdin.read(); print('{\"fictional\":true}'); sys.exit(7 if body=='fail' else 0)")
        client = m.Psql([sys.executable, "-c", process])
        self.assertEqual(client.query_json("read"), {"fictional": True})
        self.assertEqual(client.execute("fail", failure=True).returncode, 7)
        with self.assertRaisesRegex(m.RehearsalFailure, "FIXTURE_SQL_FAILED"):
            client.execute("fail")
        with self.assertRaisesRegex(m.RehearsalFailure, "EXPECTED_FIXTURE_FAILURE_MISSING"):
            client.execute("read", failure=True)

    def test_checked_in_client_contracts_bind_both_upserts_and_recheck_source(self):
        bundle = {"version": 1, "purpose": "bound-table-capture-only",
                  "inventory": fictional_inventory(), "capture": capture()}
        with tempfile.TemporaryDirectory(prefix="ol3c-harness-unit-") as temporary:
            source, body, binding = m.make_source(Path(temporary), dependency)
            contracts = m.make_contracts(bundle, binding, body, dependency)
            proposal = m.make_proposal(bundle, contracts, bridge)
            roots = {"fixture": source}
            report = dependency.review(bundle["inventory"], contracts, roots)
            self.assertEqual(report["bounded_catalog_checks"], "CLEAR")
            self.assertEqual(report["status"], "HOLD")
            self.assertEqual({(item["object"], item["privilege"]) for item in report["requirements"]},
                             {(dependency.target_key(dependency.relation_target("public", table)), privilege)
                              for table in m.TABLES for privilege in ("INSERT", "UPDATE", "SELECT")})
            sql = bridge.render_bound(bundle, contracts, roots, proposal)
            self.assertTrue(sql.endswith(m.ROLLBACK))
            self.assertIn(m.FIRST_CHANGE, sql)
            self.assertIn(m.SECOND_CHANGE, sql)
            (source / "client.mjs").write_bytes(body + b"// unreviewed edit\n")
            with self.assertRaises(ValueError):
                bridge.render_bound(bundle, contracts, roots, proposal)


if __name__ == "__main__":
    unittest.main()
