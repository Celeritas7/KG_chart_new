#!/usr/bin/env python3
"""Private exact-definition evidence packet; offline preparation/check only, never an installer."""
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("ol3c_dependency_readiness", ROOT / "ol3c-dependency-readiness.py")
dependency = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dependency)
spec = importlib.util.spec_from_file_location("ol3c_bound_table_rehearsal", ROOT / "ol3c-bound-table-rehearsal.py")
bound = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bound)
require = dependency.require
exact = dependency.exact
digest = dependency.inventory_digest
PURPOSE = "exact-private-catalog-review-only"
REL_FIELDS = {"schema", "name", "kind", "owner", "acl", "rls", "force_rls", "reloptions"}
FUNC_FIELDS = {"schema", "name", "args", "kind", "owner", "acl", "definer", "config"}
REL_DETAIL = REL_FIELDS | {"view_definition", "columns", "constraints", "triggers", "indexes",
                           "sequence_parameters", "dependencies"}
FUNC_DETAIL = FUNC_FIELDS | {"language", "definition", "dependencies"}
EDGE_FIELDS = {"source", "referenced_catalog", "referenced_type", "referenced_schema",
               "referenced_identity", "dependency_type"}
ROLE_FIELDS = {"name", "superuser", "bypass_rls", "inherit", "create_role", "create_db", "login", "replication"}
MEMBER_FIELDS = {"member", "role", "grantor", "admin", "inherit", "set"}


def capture_sql():
    def query(filename):
        sql = (ROOT / filename).read_text(encoding="utf-8").strip()
        require(sql.endswith(";"), "QUERY_BOUNDARY_CHANGED")
        return sql[:-1]
    return (
        "-- PRIVATE DEFINITION CAPTURE. Separate explicit approval required for any hosted use.\n"
        "-- This tool emits SQL only. Definitions can contain sensitive literals. Never publish.\n"
        "BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;\n"
        "SET LOCAL statement_timeout='60s';\nSET LOCAL lock_timeout='2s';\n"
        "SET LOCAL search_path=pg_catalog;\n"
        "SELECT jsonb_build_object('version',1,'purpose','" + PURPOSE + "',\n"
        "'inventory',(\n" + query("ol3c-shared-access-inventory.sql") + "\n),\n"
        "'details',(\n" + query("ol3c-exact-catalog-details.sql") + "\n));\nROLLBACK;\n"
    )


def index_rows(rows, fields, keys):
    require(isinstance(rows, list), "DETAIL_SECTION_MISSING")
    result = {}
    for row in rows:
        exact(row, fields)
        key = tuple(row[k] for k in keys)
        require(all(isinstance(x, str) for x in key) and key not in result, "DUPLICATE_OR_INVALID_DETAIL")
        result[key] = row
    return result


def verify_edges(rows):
    require(isinstance(rows, list))
    seen = set()
    for row in rows:
        exact(row, EDGE_FIELDS)
        require(all(isinstance(row[k], str) for k in EDGE_FIELDS - {"referenced_schema"})
                and (row["referenced_schema"] is None or isinstance(row["referenced_schema"], str)))
        key = digest(row)
        require(key not in seen, "DUPLICATE_DETAIL_EDGE")
        seen.add(key)


def verify(bundle):
    exact(bundle, {"version", "purpose", "inventory", "details"})
    require(type(bundle["version"]) is int and bundle["version"] == 1 and bundle["purpose"] == PURPOSE)
    inventory, details = bundle["inventory"], bundle["details"]
    dependency.validate_inventory(inventory)
    exact(details, {"relations", "routines", "roles", "memberships", "limitations"})
    require(isinstance(details["limitations"], str) and details["limitations"])
    relations = index_rows(details["relations"], REL_DETAIL, ("schema", "name"))
    routines = index_rows(details["routines"], FUNC_DETAIL, ("schema", "name", "args"))
    public = {(r["schema"], r["name"]): r for r in inventory["relations"]}
    storage = {("storage", r["name"]): r for r in inventory["storage_tables"]}
    require(len(public) == len(inventory["relations"]) and len(storage) == len(inventory["storage_tables"])
            and set(relations) == set(public) | set(storage), "RELATION_DETAIL_SCOPE_DIFFERS")
    original_routines = {(r["schema"], r["name"], r["args"]): r for r in inventory["routines"]}
    require(set(routines) == set(original_routines), "ROUTINE_DETAIL_SCOPE_DIFFERS")
    owners = set()
    for key, row in relations.items():
        owners.add(row["owner"])
        columns = index_rows(row["columns"], {"name", "type", "not_null", "acl", "identity", "generated", "default"}, ("name",))
        index_rows(row["constraints"], {"name", "definition", "validated", "deferrable", "initially_deferred"}, ("name",))
        index_rows(row["triggers"], {"name", "enabled", "internal", "definition", "routine"}, ("name",))
        index_rows(row["indexes"], {"name", "definition", "valid", "ready", "unique"}, ("name",))
        verify_edges(row["dependencies"])
        if key in public:
            original = public[key]
            require(all(row[k] == original[k] for k in REL_FIELDS), "RELATION_DETAIL_METADATA_DIFFERS")
            acl = [{"column": c["name"], "acl": c["acl"]} for c in columns.values() if c["acl"] is not None]
            require(acl == original["column_acls"], "COLUMN_ACL_DETAIL_DIFFERS")
            if row["kind"] in ("v", "m"):
                require(isinstance(row["view_definition"], str) and
                        dependency.digest(row["view_definition"].encode("utf-8")) == original["view_definition_sha256"],
                        "VIEW_DEFINITION_DIFFERS")
            else:
                require(row["view_definition"] is None)
        else:
            require(row["kind"] in ("r", "p") and all(row[k] == storage[key][k] for k in ("name", "rls", "acl")),
                    "STORAGE_DETAIL_METADATA_DIFFERS")
        if row["kind"] == "S":
            exact(row["sequence_parameters"], {"type", "start", "increment", "min", "max", "cache", "cycle"})
        else:
            require(row["sequence_parameters"] is None)
    for key, row in routines.items():
        owners.add(row["owner"])
        original = original_routines[key]
        require(all(row[k] == original[k] for k in FUNC_FIELDS), "ROUTINE_DETAIL_METADATA_DIFFERS")
        require(isinstance(row["definition"], str) and
                dependency.digest(row["definition"].encode("utf-8")) == original["definition_sha256"],
                "ROUTINE_DEFINITION_DIFFERS")
        require(isinstance(row["language"], str) and row["language"])
        verify_edges(row["dependencies"])
    roles = index_rows(details["roles"], ROLE_FIELDS, ("name",))
    members = index_rows(details["memberships"], MEMBER_FIELDS, ("member", "role", "grantor"))
    role_names = {k[0] for k in roles}
    roots = dependency.ROLES | owners | {r["owner"] for r in inventory["default_acl"]}
    require(roots <= role_names, "ROLE_ROOT_MISSING")
    require(all(type(row[k]) is bool for row in roles.values() for k in ROLE_FIELDS - {"name"}))
    require(all(type(row[k]) is bool for row in members.values() for k in ("admin", "inherit", "set")))
    require(all(row["member"] in role_names and row["role"] in role_names for row in members.values()),
            "ROLE_DEPENDENCY_MISSING")
    immediate = {(row["member"], row["role"]) for row in members.values() if row["member"] in dependency.ROLES}
    require(immediate == {(row["member"], row["role"]) for row in inventory["api_role_memberships"]},
            "API_MEMBERSHIP_DETAIL_DIFFERS")
    reached = set(roots)
    while True:
        expanded = reached | {row["role"] for row in members.values() if row["member"] in reached}
        if expanded == reached:
            break
        reached = expanded
    require(reached == role_names, "ROLE_SCOPE_DIFFERS")
    return {
        "purpose": PURPOSE, "status": "HOLD", "installation_authorized": False,
        "bundle_sha256": digest(bundle), "inventory_sha256": digest(inventory), "details_sha256": digest(details),
        "counts": {"relations": len(relations), "routines": len(routines), "roles": len(roles),
                   "memberships": len(members), "direct_dependency_edges": sum(len(r["dependencies"]) for r in
                       [*relations.values(), *routines.values()])},
        "remaining_holds": dependency.REMAINING_HOLDS.copy() +
            ["EXACT_DEFINITIONS_REQUIRE_PRIVATE_SEMANTIC_REVIEW",
             "CATALOG_EDGES_DO_NOT_PROVE_COMPLETE_DYNAMIC_OR_EXTERNAL_DEPENDENCIES"],
    }


def compare(baseline, fresh):
    first, second = verify(baseline), verify(fresh)
    # A fresh collection has a new statement timestamp. All other inventory
    # fields and every definition/detail value must match for this comparison.
    old_inventory = {k: v for k, v in baseline["inventory"].items() if k != "captured_at"}
    new_inventory = {k: v for k, v in fresh["inventory"].items() if k != "captured_at"}
    same_inventory = old_inventory == new_inventory
    same_details = baseline["details"] == fresh["details"]
    return {"purpose": PURPOSE, "status": "HOLD", "installation_authorized": False,
            "baseline_sha256": first["bundle_sha256"], "fresh_sha256": second["bundle_sha256"],
            "inventory_matches": same_inventory, "details_match": same_details,
            "drift": not (same_inventory and same_details)}


def worksheet(bundle, source_index):
    """Private evidence worksheet, never an access classification or proposal."""
    review = verify(bundle)
    exact(source_index, {"version", "purpose", "sources"})
    require(type(source_index["version"]) is int and source_index["version"] == 1
            and source_index["purpose"] == "documented-companion-references-only")
    require(isinstance(source_index["sources"], list) and source_index["sources"])
    inventory, details = bundle["inventory"], bundle["details"]
    public = {(r["schema"], r["name"]): r for r in inventory["relations"]}
    storage = {("storage", r["name"]): r for r in inventory["storage_tables"]}
    functions = {(r["schema"], r["name"], r["args"]): r for r in inventory["routines"]}
    relations = {(r["schema"], r["name"]): r for r in details["relations"]}
    routines = {(r["schema"], r["name"], r["args"]): r for r in details["routines"]}
    buckets = index_rows(inventory["storage_buckets"], {"bucket", "public"}, ("bucket",))
    policy_map = {}
    policy_keys = set()
    for p in inventory["policies"]:
        exact(p, {"schema", "relation", "name", "command", "permissive", "roles", "using_expr", "check_expr"})
        key = (p["schema"], p["relation"])
        identity = (*key, p["name"])
        require(key in relations and identity not in policy_keys, "POLICY_SCOPE_INVALID")
        policy_keys.add(identity)
        policy_map.setdefault(key, []).append(p)

    matches, unresolved, seen = {}, [], set()
    for source in source_index["sources"]:
        exact(source, {"repository", "commit", "path", "relations", "routines", "buckets"})
        repository, commit, path = (source[k] for k in ("repository", "commit", "path"))
        require(isinstance(repository, str) and dependency.REPOSITORY.fullmatch(repository)
                and isinstance(commit, str) and dependency.COMMIT.fullmatch(commit)
                and isinstance(path, str), "SOURCE_REFERENCE_INVALID")
        dependency.relative_path(path)
        require(repository not in seen, "DUPLICATE_SOURCE_REPOSITORY")
        seen.add(repository)
        provenance = {"repository": repository, "commit": commit, "path": path}
        for field, kind in (("relations", "relation"), ("routines", "routine"), ("buckets", "bucket")):
            names = source[field]
            require(isinstance(names, list) and all(isinstance(n, str) and n for n in names)
                    and len(names) == len(set(names)), "SOURCE_NAMES_INVALID")
            for name in names:
                if kind != "bucket":
                    dependency.name(name)
                # Name-only lookup. In particular, never infer an overload or a
                # missing relation's replacement from a similarly named object.
                if kind == "relation":
                    candidates = [("relation", "public", name)] if ("public", name) in relations else []
                elif kind == "routine":
                    candidates = [("routine", *k) for k in routines if k[:2] == ("public", name)]
                else:
                    candidates = [("bucket", name)] if (name,) in buckets else []
                if not candidates or kind == "routine":
                    unresolved.append({"source": provenance, "kind": kind, "name": name,
                        "candidate_keys": [list(k) for k in candidates],
                        "reason": "EXACT_ROUTINE_SIGNATURE_REQUIRED" if candidates else "DOCUMENTED_TARGET_NOT_CAPTURED"})
                for key in candidates:
                    matches.setdefault(key, []).append(provenance)

    entries = []
    def entry(key, evidence):
        entries.append({"key": list(key), "documented_sources": matches.get(key, []),
                        "source_match_is_not_operation_binding": True,
                        "classification_decision": None, "owner_compatibility_review": None,
                        "exact_correction_review": None, "evidence": evidence})
    for key, row in sorted(relations.items()):
        entry(("relation", *key), {"catalog": row, "inventory": public.get(key, storage.get(key)),
                                   "policies": policy_map.get(key, [])})
    for key, row in sorted(routines.items()):
        entry(("routine", *key), {"catalog": row, "inventory": functions[key]})
    for key, row in sorted(buckets.items()):
        entry(("bucket", *key), {"bucket_metadata": row, "byte_delivery_verified": False})
    return {
        "version": 1, "purpose": "private-owner-decision-and-exact-correction-worksheet-only",
        "status": "HOLD", "installation_authorized": False,
        "bundle_sha256": review["bundle_sha256"], "source_index_sha256": digest(source_index),
        "source_evidence_level": "documented-direct-references-not-complete-operation-contracts",
        "trusted_identity_decision": {"status": "PENDING_SEPARATE_PRIVATE_APPROVAL", "identities": []},
        "content_classification_decision": {"status": "PENDING_SEPARATE_PER_OBJECT_APPROVAL",
            "choices_for_review": ["trusted-only", "public-reference-read-only", "internal-service", "hold"]},
        "objects": entries, "unresolved_source_targets": unresolved,
        "global_evidence": {k: inventory[k] for k in ("default_acl", "api_role_memberships",
            "api_schema_usage", "publications", "publication_relations", "view_dependencies",
            "sequence_dependencies", "gateway_schema_setting")},
        "role_details": {"roles": details["roles"], "memberships": details["memberships"]},
        "remaining_holds": review["remaining_holds"] + [
            "SOURCE_DOCUMENTATION_NOT_EXACT_OPERATION_CONTRACT",
            "MISSING_OR_OVERLOADED_TARGETS_REQUIRE_SOURCE_AND_HOSTED_ROUTE_REVIEW",
            "UNREFERENCED_OBJECTS_ARE_NOT_APPROVED_FOR_PUBLIC_ACCESS_OR_EXCLUSION"],
    }


def main():
    parser = dependency.PrivateArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("capture-sql")
    check = commands.add_parser("check")
    check.add_argument("--bundle", required=True, type=Path)
    check.add_argument("--output", required=True, type=Path)
    sheet = commands.add_parser("worksheet")
    sheet.add_argument("--bundle", required=True, type=Path)
    sheet.add_argument("--output", required=True, type=Path)
    drift = commands.add_parser("compare")
    drift.add_argument("--baseline", required=True, type=Path)
    drift.add_argument("--fresh", required=True, type=Path)
    drift.add_argument("--output", required=True, type=Path)
    try:
        args = parser.parse_args()
        if args.command == "capture-sql":
            print(capture_sql(), end="")
            return 0
        if args.command == "worksheet":
            report = worksheet(dependency.read_json(args.bundle),
                               dependency.read_json(ROOT / "ol3c-reviewed-app-dependencies.json"))
        elif args.command == "check":
            report = verify(dependency.read_json(args.bundle))
        else:
            report = compare(dependency.read_json(args.baseline), dependency.read_json(args.fresh))
        import json
        bound.write_private_sql(args.output, json.dumps(report, sort_keys=True, indent=2) + "\n")
        print("OL3C_EXACT_CATALOG_REVIEW_ONLY; authorization=HOLD" +
              ("; drift=true" if report.get("drift") else ""))
        return 2 if report.get("drift") else 0
    except (OSError, ValueError, KeyError, TypeError, RecursionError):
        print("OL3C_EXACT_CATALOG_INPUT_REJECTED; authorization=HOLD")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
