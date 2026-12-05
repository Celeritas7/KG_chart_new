#!/usr/bin/env python3
"""Fictional PostgreSQL integration; run only in the disposable, network-none fixture.

The supplied command is a psql argv prefix, for example docker exec -i NAME psql
-U postgres -d kg_ol3c_scoped_fixture. No shell, provider, or hosted client is used.
"""
import argparse
from copy import deepcopy
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile


HERE = Path(__file__).resolve().parent
TOOLS = HERE.parent
TABLES = ("fixture_private_records", "fixture_secondary_records")
CAPTURE_NAMES = (*TABLES, "fixture_unclassified", "fixture_unmodeled_view")
FIRST_CHANGE = 'REVOKE ALL PRIVILEGES ON TABLE public."fixture_private_records" FROM PUBLIC, anon;\n'
SECOND_CHANGE = 'REVOKE ALL PRIVILEGES ON TABLE public."fixture_secondary_records" FROM PUBLIC, anon;\n'
BEFORE_CHANGE = "OL3C_FIXTURE_BEFORE_FIRST_CHANGE"
PARTIAL_READY = "OL3C_FIXTURE_FIRST_TABLE_CHANGED"
ROLLBACK = "ROLLBACK;\n"


class RehearsalFailure(ValueError):
    pass


def require(condition, label):
    if not condition:
        raise RehearsalFailure(label)


def load_tool(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), TOOLS / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Psql:
    def __init__(self, command):
        require(bool(command), "PSQL_COMMAND_REQUIRED")
        # These options are mandatory even if the caller omitted them. In
        # particular, an injected error must end the connection, not continue.
        self.command = [*command, "-X", "-qAt", "-v", "ON_ERROR_STOP=1"]

    def execute(self, sql, *, failure=False):
        result = subprocess.run(self.command, input=sql, text=True, capture_output=True,
                                check=False, timeout=45)
        require((result.returncode != 0) if failure else (result.returncode == 0),
                "EXPECTED_FIXTURE_FAILURE_MISSING" if failure else "FIXTURE_SQL_FAILED")
        return result

    def query_json(self, sql):
        result = self.execute(sql)
        lines = [line for line in result.stdout.splitlines() if line.strip()]
        require(len(lines) == 1, "EXPECTED_SINGLE_FIXTURE_JSON")
        return json.loads(lines[0])


def snapshot_sql(scoped):
    # All names are fixed fictional fixture identifiers, never private inputs.
    rows = ",".join(
        "'" + name + "',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id),'[]'::jsonb) "
        "FROM public." + scoped.ident(name) + " r)" for name in CAPTURE_NAMES)
    return ("SELECT jsonb_build_object('capture',"
            "(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.name) FROM ("
            + scoped.capture_query(CAPTURE_NAMES) + ") c),"
            "'rows',jsonb_build_object(" + rows + "));\n")


def same_snapshot(actual, expected, label):
    # Exact row values and full captured relation fingerprints are required.
    # Count-only checks miss an overwritten record or a changed surviving ACL.
    require(actual == expected, label)


def with_assertions(sql):
    require(sql.endswith(ROLLBACK), "MANDATORY_ROLLBACK_MISSING")
    require(sql.count(FIRST_CHANGE) == 1, "FIRST_TABLE_CHANGE_NOT_UNIQUE")
    instrumented = sql.replace(FIRST_CHANGE,
                               "SELECT '" + BEFORE_CHANGE + "';\n" + FIRST_CHANGE, 1)
    assertions = (HERE / "ol3c-scoped-table-review-assertions.sql").read_text(encoding="utf-8")
    return instrumented[:-len(ROLLBACK)] + assertions + "\n" + ROLLBACK


def through_first_table(sql):
    require(sql.endswith(ROLLBACK), "MANDATORY_ROLLBACK_MISSING")
    require(sql.count(FIRST_CHANGE) == 1 and sql.count(SECOND_CHANGE) == 1,
            "EXPECTED_TWO_ORDERED_TABLE_CHANGES")
    first, second = sql.index(FIRST_CHANGE), sql.index(SECOND_CHANGE)
    require(first < second, "FIXTURE_TABLE_ORDER_CHANGED")
    prefix = sql[:second]
    require('CREATE POLICY ol3c_anonymous_client_closed ON public."fixture_private_records"' in prefix,
            "FIRST_TABLE_POLICY_NOT_APPLIED")
    require('CREATE POLICY ol3c_trusted_client_gate ON public."fixture_secondary_records"' not in prefix,
            "SECOND_TABLE_CHANGED_TOO_EARLY")
    return prefix


PARTIAL_ASSERTIONS = """DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_policy WHERE polrelid='public.fixture_private_records'::regclass
               AND polname='ol3c_trusted_client_gate')
    OR EXISTS(SELECT FROM pg_policy WHERE polrelid='public.fixture_secondary_records'::regclass
              AND polname='ol3c_trusted_client_gate')
 THEN RAISE EXCEPTION 'Fictional partial-change point missing'; END IF;
END $$;
UPDATE public.fixture_private_records SET note='fictional interrupted edit' WHERE id=1;
INSERT INTO public.fixture_private_records VALUES(2,'fictional interrupted insertion');
SELECT 'OL3C_FIXTURE_FIRST_TABLE_CHANGED';
"""


def make_source(root, dependency):
    source = root / "fictional-source"
    source.mkdir()
    body = (HERE / "fixtures" / "ol3c-scoped-client.mjs").read_bytes()
    (source / "client.mjs").write_bytes(body)
    environment = {**os.environ, "GIT_ALLOW_PROTOCOL": ""}

    def git(*args):
        result = subprocess.run(["git", "-C", str(source), *args], capture_output=True,
                                check=False, env=environment)
        require(result.returncode == 0, "FICTIONAL_SOURCE_SETUP_FAILED")
        return result.stdout.decode().strip()

    git("init", "-q")
    git("remote", "add", "origin", "https://github.com/fictional/ol3c-scoped-fixture.git")
    git("add", "client.mjs")
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
        "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "commit", "-qm", "Fictional source")
    return source, body, {"id": "fixture", "repository": "fictional/ol3c-scoped-fixture",
                          "commit": git("rev-parse", "HEAD"),
                          "files": [{"path": "client.mjs", "sha256": dependency.digest(body)}]}


def source_operation(body, dependency, function, target, action="upsert"):
    lines = body.splitlines(keepends=True)
    first = next(i for i, line in enumerate(lines) if line.startswith(("export function " + function + "(").encode()))
    last = next(i for i in range(first, len(lines)) if lines[i] == b"}\n")
    return {"id": target, "source": "fixture", "path": "client.mjs",
            "span": {"first_line": first + 1, "last_line": last + 1,
                     "sha256": dependency.digest(b"".join(lines[first:last + 1]))},
            "target": dependency.relation_target("public", target), "action": action,
            "representation": action != "select", "write_columns": [] if action == "select" else ["id", "note"],
            "embeds": []}


def make_contracts(bundle, source, body, dependency):
    operations = [source_operation(body, dependency, function, table)
                  for function, table in zip(("savePrimary", "saveSecondary"), TABLES)]
    return {"version": 1, "purpose": "dependency-review-only",
            "inventory_sha256": dependency.inventory_digest(bundle["inventory"]),
            "sources": [source], "operations": operations,
            "review_scope": [deepcopy(operation["target"]) for operation in operations]}


def make_proposal(bundle, contracts, bridge):
    captured = {row["name"]: row for row in bundle["capture"]}
    return {"version": 1, "purpose": "bound-local-proposal-only",
            "inventory_sha256": bridge.canonical_digest(bundle["inventory"]),
            "contracts_sha256": bridge.canonical_digest(contracts),
            "capture_sha256": bridge.canonical_digest(bundle["capture"]),
            "objects": [{"name": name, "fingerprint": captured[name]["fingerprint"],
                         "classification": "trusted-only"} for name in TABLES]}


def run_rehearsal(psql):
    scoped = load_tool("ol3c-scoped-table-review")
    dependency = load_tool("ol3c-dependency-readiness")
    bridge = load_tool("ol3c-bound-table-rehearsal")
    psql.execute((HERE / "ol3c-scoped-table-rehearsal-bootstrap.sql").read_text(encoding="utf-8"))
    state_sql = snapshot_sql(scoped)
    baseline = psql.query_json(state_sql)
    require({row["name"] for row in baseline["capture"]} == set(CAPTURE_NAMES), "FIXTURE_CAPTURE_INCOMPLETE")

    # This invokes the unchanged inventory query and table capture in the
    # bridge's one read-only repeatable-read transaction, not synthetic JSON.
    bundle = psql.query_json(bridge.capture_bundle_sql(TABLES))
    require(bundle["capture"] == [row for row in baseline["capture"] if row["name"] in TABLES],
            "BOUND_CAPTURE_DIFFERS_FROM_FIXTURE")
    require(bundle["inventory"]["view_dependencies"], "ACTUAL_VIEW_DEPENDENCY_MISSING")
    same_snapshot(psql.query_json(state_sql), baseline, "READ_ONLY_CAPTURE_CHANGED_STATE")

    with tempfile.TemporaryDirectory(prefix="ol3c-bound-fictional-") as temporary:
        source, body, source_binding = make_source(Path(temporary), dependency)
        roots = {"fixture": source}
        contracts = make_contracts(bundle, source_binding, body, dependency)
        proposal = make_proposal(bundle, contracts, bridge)
        report = dependency.review(bundle["inventory"], contracts, roots)
        require(report["bounded_catalog_checks"] == "CLEAR" and report["status"] == "HOLD"
                and report["installation_authorized"] is False, "DEPENDENCY_AUTHORIZATION_CHANGED")

        def render():
            # Recheck the local source/contract binding for every attempt.
            return bridge.render_bound(bundle, contracts, roots, proposal)

        def normal(label):
            output = psql.execute(with_assertions(render())).stdout.splitlines()
            require(BEFORE_CHANGE in output and "OL3C_SCOPED_TABLE_GRANTS_REHEARSAL_PASS" in output
                    and "OL3C_SCOPED_TABLE_ACCESS_PASS" in output, "ACCESS_ASSERTIONS_NOT_REACHED")
            same_snapshot(psql.query_json(state_sql), baseline, label)

        normal("NORMAL_ROLLBACK_CHANGED_STATE")
        print("OL3C_BOUND_TABLE_NORMAL_ROLLBACK_PASS")

        for label, ending, required_error in (
            ("MID_PLAN_ERROR", "DO $$ BEGIN RAISE EXCEPTION 'OL3C_FIXTURE_INJECTED_FAILURE'; END $$;\n",
             "OL3C_FIXTURE_INJECTED_FAILURE"),
            ("SESSION_DISCONNECT", "SELECT pg_terminate_backend(pg_backend_pid());\n", None),
        ):
            result = psql.execute(through_first_table(render()) + PARTIAL_ASSERTIONS + ending, failure=True)
            require(PARTIAL_READY in result.stdout.splitlines(), "PARTIAL_MUTATION_NOT_REACHED")
            if required_error:
                require(required_error in result.stderr, "UNEXPECTED_FIXTURE_ERROR")
            same_snapshot(psql.query_json(state_sql), baseline, label + "_RECOVERY_CHANGED_STATE")
            normal(label + "_CLEAN_RETRY_CHANGED_STATE")
            print("OL3C_BOUND_TABLE_" + label + "_RECOVERY_AND_RETRY_PASS")

        drift_cases = (
            ("ACL", "REVOKE UPDATE ON public.fixture_secondary_records FROM authenticated;",
             "GRANT UPDATE ON public.fixture_secondary_records TO authenticated;"),
            ("POLICY", "ALTER POLICY old_access ON public.fixture_secondary_records USING(false);",
             "ALTER POLICY old_access ON public.fixture_secondary_records USING(true);"),
            ("COLUMN", "ALTER TABLE public.fixture_secondary_records ALTER COLUMN note SET DEFAULT 'fictional drift';",
             "ALTER TABLE public.fixture_secondary_records ALTER COLUMN note DROP DEFAULT;"),
        )
        for label, drift, restore in drift_cases:
            psql.execute(drift)
            drifted = psql.query_json(state_sql)
            require(drifted != baseline, "DRIFT_FIXTURE_DID_NOT_CHANGE_CAPTURE")
            try:
                result = psql.execute(with_assertions(render()), failure=True)
                require("Exact reviewed table scope differs" in result.stderr, "DRIFT_NOT_REJECTED_BY_EXACT_SCOPE")
                require(BEFORE_CHANGE not in result.stdout.splitlines(), "DRIFT_REACHED_FIRST_TABLE_CHANGE")
                same_snapshot(psql.query_json(state_sql), drifted, label + "_DRIFT_ATTEMPT_CHANGED_STATE")
            finally:
                psql.execute(restore)
            same_snapshot(psql.query_json(state_sql), baseline, label + "_RESTORATION_CHANGED_STATE")
            normal(label + "_DRIFT_CLEAN_RETRY_CHANGED_STATE")
            print("OL3C_BOUND_TABLE_" + label + "_DRIFT_DENIED_AND_RETRY_PASS")

        # A fabricated/mismatched inventory can claim a required grant even
        # when the separately supplied table capture correctly reflects its
        # absence. The live privilege guard must reject this before mutation.
        psql.execute("REVOKE UPDATE ON public.fixture_secondary_records FROM authenticated;")
        missing_grant = psql.query_json(state_sql)
        try:
            mismatched_bundle = psql.query_json(bridge.capture_bundle_sql(TABLES))
            relation = next(row for row in mismatched_bundle["inventory"]["relations"]
                            if row["name"] == "fixture_secondary_records")
            privileges = next(row["privileges"] for row in relation["effective_access"]
                              if row["role"] == "authenticated")
            require("UPDATE" not in privileges, "MISSING_GRANT_FIXTURE_NOT_CAPTURED")
            privileges.append("UPDATE")
            mismatched_contracts = make_contracts(mismatched_bundle, source_binding, body, dependency)
            mismatched_proposal = make_proposal(mismatched_bundle, mismatched_contracts, bridge)
            mismatched_sql = bridge.render_bound(mismatched_bundle, mismatched_contracts, roots, mismatched_proposal)
            result = psql.execute(with_assertions(mismatched_sql), failure=True)
            require("Bound client privilege differs" in result.stderr, "LIVE_REQUIRED_GRANT_NOT_RECHECKED")
            require(BEFORE_CHANGE not in result.stdout.splitlines(), "MISSING_GRANT_REACHED_FIRST_CHANGE")
            same_snapshot(psql.query_json(state_sql), missing_grant, "MISSING_GRANT_ATTEMPT_CHANGED_STATE")
        finally:
            psql.execute("GRANT UPDATE ON public.fixture_secondary_records TO authenticated;")
        same_snapshot(psql.query_json(state_sql), baseline, "MISSING_GRANT_RESTORATION_CHANGED_STATE")
        normal("MISSING_GRANT_CLEAN_RETRY_CHANGED_STATE")
        print("OL3C_BOUND_TABLE_LIVE_PRIVILEGE_DENIED_AND_RETRY_PASS")

        # Actual inventory view dependencies are observable but remain unsupported
        # by the ordinary-table correction. No scope or grant is invented.
        held_contracts = deepcopy(contracts)
        view = source_operation(body, dependency, "readUnmodeledView", "fixture_unmodeled_view", "select")
        held_contracts["operations"].append(view)
        held_contracts["review_scope"].append(deepcopy(view["target"]))
        held_report = dependency.review(bundle["inventory"], held_contracts, roots)
        require(held_report["bounded_catalog_checks"] == "HOLD"
                and any(f["code"] == "VIEW_ROUTINE_DEPENDENCIES_NOT_CAPTURED" for f in held_report["findings"]),
                "UNSUPPORTED_VIEW_HOLD_MISSING")
        held_proposal = make_proposal(bundle, held_contracts, bridge)
        try:
            bridge.render_bound(bundle, held_contracts, roots, held_proposal)
        except ValueError:
            pass
        else:
            raise RehearsalFailure("UNSUPPORTED_DEPENDENCY_RENDERED_SQL")
        same_snapshot(psql.query_json(state_sql), baseline, "UNSUPPORTED_HOLD_CHANGED_STATE")
        print("OL3C_BOUND_TABLE_UNSUPPORTED_DEPENDENCY_HOLD_PASS")
    print("OL3C_BOUND_TABLE_FICTIONAL_REHEARSAL_PASS; authorization=HOLD")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--psql", required=True, nargs=argparse.REMAINDER)
    args = parser.parse_args()
    try:
        run_rehearsal(Psql(args.psql))
        return 0
    except RehearsalFailure as error:
        print("OL3C_BOUND_TABLE_FICTIONAL_REHEARSAL_FAILED", str(error))
        return 1
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        # Fixed labels only: neither catalog rows nor command exception output is
        # printed, even if someone incorrectly supplies a nonfixture transport.
        print("OL3C_BOUND_TABLE_FICTIONAL_REHEARSAL_FAILED; fixture_input_or_transport")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
