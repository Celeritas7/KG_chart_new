#!/usr/bin/env python3
"""Offline, source-bound OL-3C table rehearsal preparation. Never an installer."""
import importlib.util
import os
from pathlib import Path
import re
import subprocess


ROOT = Path(__file__).resolve().parent


def _module(name, filename):
    spec = importlib.util.spec_from_file_location(name, ROOT / filename)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


dependency = _module("ol3c_dependency_readiness", "ol3c-dependency-readiness.py")
scoped = _module("ol3c_scoped_table_review", "ol3c-scoped-table-review.py")
require = dependency.require
exact = dependency.exact
ANCHOR = "CREATE TEMP TABLE ol3c_preserve_grants ON COMMIT DROP AS\n"
SQL_QUOTED = re.compile(r"--[^\n]*|/\*.*?\*/|'(?:[^']|'')*'|\"(?:[^\"]|\"\")*\"|"
                       r"\$(?P<tag>[A-Za-z_][A-Za-z0-9_]*|)\$.*?\$(?P=tag)\$", re.DOTALL)


def _transaction_boundary_matches(sql):
    # Examine top-level statements from the controlled renderer. Dollar-quoted
    # DO blocks, quoted identifiers/values and comments are not transactions.
    # ON COMMIT DROP belongs to CREATE TABLE and must remain permitted.
    unquoted = SQL_QUOTED.sub(" ", sql)
    statements = [statement.strip() for statement in unquoted.split(";") if statement.strip()]
    transactions = [re.sub(r"\s+", " ", statement).upper() for statement in statements
                    if re.match(r"(?:BEGIN|START\s+TRANSACTION|COMMIT|END|ROLLBACK|ABORT|PREPARE\s+TRANSACTION)\b",
                                statement, re.IGNORECASE)]
    return transactions == ["BEGIN", "ROLLBACK"]


def canonical_digest(value):
    """Bind every JSON value, including metadata outside the selected table set."""
    return dependency.inventory_digest(value)


def capture_bundle_sql(names):
    """Emit metadata SQL only. This module never executes database commands."""
    capture = scoped.capture_json_query(names).strip().removesuffix(";")
    inventory = (ROOT / "ol3c-shared-access-inventory.sql").read_text(encoding="utf-8").strip()
    require(inventory.endswith(";"), "INVENTORY_QUERY_BOUNDARY_CHANGED")
    inventory = inventory[:-1]
    return """-- PRIVATE METADATA COLLECTION SQL. No database command is executed by the tool.
-- Same-snapshot selection aids review; it is not provenance or owner approval.
-- A hosted capture requires separate authorization. Never publish its result.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT jsonb_build_object(
 'version',1,'purpose','bound-table-capture-only',
 'inventory',(
""" + inventory + "\n),\n 'capture',(\n" + capture + "\n)\n);\nROLLBACK;\n"


def _bundle_parts(bundle):
    exact(bundle, {"version", "purpose", "inventory", "capture"})
    require(type(bundle["version"]) is int and bundle["version"] == 1
            and bundle["purpose"] == "bound-table-capture-only", "CAPTURE_BUNDLE_INVALID")
    return bundle["inventory"], bundle["capture"]


def _required_grants_sql(report, chosen):
    needed = set()
    for row in report["requirements"]:
        require(row["captured_authenticated_grant"] is True, "REQUIRED_GRANT_UNCONFIRMED")
        prefix = "relation:public."
        require(row["object"].startswith(prefix), "NON_TABLE_REQUIREMENT_UNSUPPORTED")
        name = row["object"][len(prefix):]
        require(name in chosen and row["privilege"] in scoped.CRUD, "NON_TABLE_REQUIREMENT_UNSUPPORTED")
        needed.add((name, row["privilege"]))
    require(needed, "CLIENT_REQUIREMENTS_MISSING")
    values = ",\n ".join("(" + scoped.literal("public." + scoped.ident(name)) + ","
                            + scoped.literal(privilege) + ")" for name, privilege in sorted(needed))
    return """-- Check the source-required privileges against this locked local catalog.
-- This detects required-grant mismatch between an inventory and a table capture.
-- It does not infer row compatibility or grant a missing privilege.
DO $$ BEGIN
 IF NOT has_schema_privilege('authenticated','public','USAGE')
 OR EXISTS(SELECT FROM (VALUES
 """ + values + """
 ) AS required_access(relation_name,privilege)
 WHERE NOT has_table_privilege('authenticated',required_access.relation_name,required_access.privilege))
 THEN RAISE EXCEPTION 'Bound client privilege differs'; END IF;
END $$;
"""


def render_bound_rehearsal(inventory, contracts, capture, proposal, source_roots):
    """Recheck raw evidence, then render the existing guarded rollback-only SQL.

    Source checks apply at render time. An exported SQL file cannot re-read Git
    checkouts; changed source or review inputs require a fresh bound render.
    """
    exact(proposal, {"version", "purpose", "inventory_sha256", "contracts_sha256",
                     "capture_sha256", "objects"})
    require(type(proposal["version"]) is int and proposal["version"] == 1
            and proposal["purpose"] == "bound-local-proposal-only", "BOUND_PROPOSAL_REQUIRED")
    for field, value in (("inventory_sha256", inventory), ("contracts_sha256", contracts),
                         ("capture_sha256", capture)):
        require(isinstance(proposal[field], str) and dependency.SHA256.fullmatch(proposal[field])
                and proposal[field] == canonical_digest(value), "BOUND_REVIEW_BYTES_CHANGED")
    require(isinstance(proposal["objects"], list) and proposal["objects"], "EXPLICIT_TABLE_SCOPE_REQUIRED")
    entries = []
    for item in proposal["objects"]:
        exact(item, {"name", "fingerprint", "classification"})
        # This is a proposed local rehearsal classification, never an owner decision.
        entries.append({**item, "evidence": "Machine-bound local proposal; owner decisions remain HOLD."})
    legacy = {"version": 1, "purpose": "local-proposal-only", "objects": entries}
    chosen = scoped.verified_scope(capture, legacy)
    require(len(capture) == len(chosen), "CAPTURE_SCOPE_DIFFERS")

    # A caller-supplied report is not an input. Always re-read pinned source bytes
    # and recompute all bounded catalog findings from the original contracts.
    report = dependency.review(inventory, contracts, source_roots)
    require(report["bounded_catalog_checks"] == "CLEAR" and not report["findings"],
            "DEPENDENCY_REVIEW_HELD")
    require(report["status"] == "HOLD" and report["installation_authorized"] is False,
            "AUTHORIZATION_BOUNDARY_CHANGED")
    expected = {dependency.target_key(dependency.relation_target("public", name)) for name in chosen}
    reviewed = {dependency.target_key(target) for target in contracts["review_scope"]}
    require(expected == reviewed == set(report["required_objects"]), "BOUND_TABLE_SCOPE_DIFFERS")
    relations, _, _ = dependency.validate_inventory(inventory)
    captured = {row["name"]: row for row in capture}
    for name in chosen:
        key = dependency.target_key(dependency.relation_target("public", name))
        require(key in relations, "BOUND_TABLE_NOT_CAPTURED")
        row, _ = relations[key]
        table = captured[name]
        require(row["kind"] == table["kind"] == "r" and row["rls"] is table["rls"] is True
                and bool(row["column_acls"]) is table["column_acl"] is False,
                "CAPTURE_INVENTORY_MISMATCH")

    sql = scoped.render_rehearsal(capture, legacy)
    # Do not silently move a preflight outside the original guarded transaction
    # if the legacy renderer changes. Its lock and mandatory rollback stay intact.
    require(sql.count(ANCHOR) == 1 and sql.count("BEGIN;\n") == 1
            and sql.count("ROLLBACK;\n") == 1 and sql.endswith("ROLLBACK;\n")
            and sql.index("LOCK TABLE ") < sql.index(ANCHOR)
            and "IF current_database()<>'kg_ol3c_scoped_fixture' OR current_user<>'postgres'\n OR inet_server_addr() IS NOT NULL" in sql
            and _transaction_boundary_matches(sql), "RENDERER_BOUNDARY_CHANGED")
    sql = sql.replace(ANCHOR, _required_grants_sql(report, chosen) + ANCHOR, 1)
    header = [
        "-- BOUND_LOCAL_TABLE_REHEARSAL_ONLY; authorization=HOLD; installation_authorized=false",
        "-- Exact source and review bytes checked at render time only; rerender after any change.",
        "-- Proposed classifications do not satisfy either independent owner decision.",
    ]
    header += ["-- " + field + ": " + proposal[field]
               for field in ("inventory_sha256", "contracts_sha256", "capture_sha256")]
    header += ["-- Remaining HOLD: " + gate for gate in report["remaining_holds"]]
    return "\n".join(header) + "\n" + sql


def render_bound(bundle, contracts, source_roots, manifest):
    inventory, capture = _bundle_parts(bundle)
    return render_bound_rehearsal(inventory, contracts, capture, manifest, source_roots)


# Short alias for the isolated integration harness; neither function executes SQL.
capture_sql = capture_bundle_sql


def write_private_sql(path, value):
    path = Path(path)
    parent = path.parent.resolve(strict=True)
    environment = {**os.environ, "GIT_ALLOW_PROTOCOL": ""}
    inside = subprocess.run(["git", "--no-replace-objects", "-C", str(parent), "rev-parse", "--git-dir"],
                            capture_output=True, env=environment)
    require(inside.returncode != 0, "PROPOSAL_DESTINATION_IS_REPOSITORY")
    require(not any((p / ".git").exists() for p in (parent, *parent.parents)),
            "PROPOSAL_DESTINATION_IS_REPOSITORY")
    fd = os.open(parent / path.name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as out:
        out.write(value)


def main():
    parser = dependency.PrivateArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    collect = modes.add_parser("capture-sql")
    collect.add_argument("names", nargs="+")
    render = modes.add_parser("render")
    render.add_argument("--bundle", required=True, type=Path)
    render.add_argument("--contracts", required=True, type=Path)
    render.add_argument("--manifest", required=True, type=Path)
    render.add_argument("--source-root", required=True, action="append", metavar="SOURCE_ID=CHECKOUT")
    render.add_argument("--output", required=True, type=Path)
    try:
        args = parser.parse_args()
        if args.mode == "capture-sql":
            print(capture_bundle_sql(args.names), end="")
            return 0
        roots = {}
        for binding in args.source_root:
            sid, separator, path = binding.partition("=")
            require(separator and sid not in roots and path, "SOURCE_ROOT_SET_CHANGED")
            roots[dependency.name(sid)] = Path(path)
        sql = render_bound(dependency.read_json(args.bundle), dependency.read_json(args.contracts),
                           roots, dependency.read_json(args.manifest))
        write_private_sql(args.output, sql)
        print("OL3C_BOUND_LOCAL_PROPOSAL_ONLY; authorization=HOLD; installation_authorized=false")
        return 0
    except (dependency.ReviewInputError, OSError, ValueError, TypeError, KeyError, RecursionError):
        print("OL3C_BOUND_PROPOSAL_REJECTED; authorization=HOLD")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
