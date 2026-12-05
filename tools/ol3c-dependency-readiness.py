#!/usr/bin/env python3
"""Offline OL-3C source/catalog dependency review. Never an installer or approval."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess


NAME = re.compile(r"[a-z][a-z0-9_]{0,62}\Z")
SHA256 = re.compile(r"[0-9a-f]{64}\Z")
COMMIT = re.compile(r"[0-9a-f]{40}\Z")
REPOSITORY = re.compile(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+\Z")
TABLE_PRIVILEGES = {"SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN"}
SEQUENCE_PRIVILEGES = {"USAGE", "SELECT", "UPDATE"}
ROLES = {"anon", "authenticated", "service_role"}
INVENTORY_KEYS = {"scope", "captured_at", "server_version", "relations", "policies", "routines",
                  "view_dependencies", "sequence_dependencies", "default_acl", "api_role_memberships",
                  "api_schema_usage", "publications", "publication_relations", "storage_buckets",
                  "storage_tables", "gateway_schema_setting", "limitations"}
ARRAY_KEYS = INVENTORY_KEYS - {"scope", "captured_at", "server_version", "gateway_schema_setting", "limitations"}
REMAINING_HOLDS = [
    "PRIVATE_IDENTITY_OWNER_DECISION",
    "PUBLIC_CONTENT_OWNER_DECISION",
    "EXACT_RLS_PREDICATES_AND_ORIGINAL_OWNER_COMPATIBILITY",
    "COLUMN_DEFAULTS_CONSTRAINTS_TRIGGERS_AND_INDIRECT_ROUTINES",
    "ROLE_INHERITANCE_DEFAULT_GRANTS_AND_REVIEWED_SERVICE_PATHS",
    "STORAGE_BYTES_GATEWAY_REALTIME_GRAPHQL_AUTH_AND_EDGE_PATHS",
    "EXACT_PROPOSAL_ROLLBACK_REHEARSAL_AND_HOSTED_ACCEPTANCE",
    "SEPARATE_INSTALLATION_DEPLOYMENT_ACTIVATION_AND_ENROLLMENT_APPROVAL",
]


class ReviewInputError(ValueError):
    """Only a fixed error code is safe for the public console."""


class PrivateArgumentParser(argparse.ArgumentParser):
    """Keep malformed CLI arguments out of logs; ordinary help still works."""

    def error(self, _message):
        raise ReviewInputError("CLI_ARGUMENTS_INVALID")


def require(condition, code="INPUT_SHAPE_INVALID"):
    if not condition:
        raise ReviewInputError(code)


def exact(value, keys):
    require(isinstance(value, dict) and set(value) == set(keys))


def name(value):
    require(isinstance(value, str) and NAME.fullmatch(value) is not None, "IDENTIFIER_UNSUPPORTED")
    return value


def digest(value):
    return hashlib.sha256(value).hexdigest()


def inventory_digest(inventory):
    return digest(json.dumps(inventory, ensure_ascii=False, sort_keys=True,
                             separators=(",", ":"), allow_nan=False).encode("utf-8"))


def read_json(path):
    def pairs(entries):
        result = {}
        for key, value in entries:
            require(key not in result, "DUPLICATE_JSON_KEY")
            result[key] = value
        return result

    def constant(_value):
        raise ReviewInputError("NONFINITE_JSON_VALUE")

    return json.loads(Path(path).read_text(encoding="utf-8"), object_pairs_hook=pairs,
                      parse_constant=constant)


def target_key(target):
    require(isinstance(target, dict))
    kind = target.get("kind")
    exact(target, {"kind", "schema", "name"} | ({"args"} if kind == "routine" else set()))
    require(kind in {"relation", "routine"})
    schema, relation = name(target["schema"]), name(target["name"])
    if kind == "routine":
        args = target["args"]
        require(args is None or (isinstance(args, str) and len(args) <= 4096 and "\n" not in args))
        return f"routine:{schema}.{relation}({args if args is not None else '?'})"
    return f"relation:{schema}.{relation}"


def relation_target(schema, relation):
    return {"kind": "relation", "schema": schema, "name": relation}


def relative_path(value):
    require(isinstance(value, str) and value and "\\" not in value and "\0" not in value)
    path = PurePosixPath(value)
    require(not path.is_absolute() and str(path) == value and all(p not in {".", "..", ".git"} for p in path.parts),
            "SOURCE_PATH_INVALID")
    return path


def git(root, *args):
    # A replacement ref must not substitute bytes beneath the pinned commit.
    # An empty transport allowlist also prevents implicit promisor-object fetches
    # on older Git versions, without requiring the newer --no-lazy-fetch option.
    environment = {**os.environ, "GIT_ALLOW_PROTOCOL": ""}
    result = subprocess.run(["git", "--no-replace-objects", "-C", str(root), *args],
                            capture_output=True, check=False, env=environment)
    require(result.returncode == 0, "SOURCE_GIT_UNAVAILABLE")
    return result.stdout


def verify_sources(sources, roots):
    """Read exact committed and worktree bytes; execute no application code or hooks."""
    require(isinstance(sources, list) and sources, "SOURCE_BINDING_REQUIRED")
    ids, files = set(), {}
    for source in sources:
        exact(source, {"id", "repository", "commit", "files"})
        sid = name(source["id"])
        require(sid not in ids and sid in roots, "SOURCE_BINDING_REQUIRED")
        ids.add(sid)
        require(isinstance(source["repository"], str) and REPOSITORY.fullmatch(source["repository"]))
        require(isinstance(source["commit"], str) and COMMIT.fullmatch(source["commit"]), "EXACT_SOURCE_COMMIT_REQUIRED")
        root = Path(roots[sid]).resolve(strict=True)
        require(git(root, "rev-parse", "--show-toplevel").decode().strip() == str(root), "SOURCE_ROOT_INVALID")
        require(git(root, "rev-parse", "HEAD").decode().strip() == source["commit"], "SOURCE_HEAD_CHANGED")
        origin = git(root, "config", "--get", "remote.origin.url").decode().strip()
        require(origin in {"https://github.com/" + source["repository"],
                           "https://github.com/" + source["repository"] + ".git"}, "SOURCE_REPOSITORY_CHANGED")
        require(isinstance(source["files"], list) and source["files"])
        for file in source["files"]:
            exact(file, {"path", "sha256"})
            path = relative_path(file["path"])
            require(isinstance(file["sha256"], str) and SHA256.fullmatch(file["sha256"]))
            key = (sid, str(path))
            require(key not in files, "DUPLICATE_SOURCE_FILE")
            resolved = root.joinpath(*path.parts)
            require(not any(root.joinpath(*path.parts[:i]).is_symlink() for i in range(1, len(path.parts) + 1)),
                    "SOURCE_SYMLINK_UNSUPPORTED")
            require(resolved.is_file(), "SOURCE_FILE_MISSING")
            committed = git(root, "cat-file", "blob", source["commit"] + ":" + str(path))
            working = resolved.read_bytes()
            require(digest(committed) == file["sha256"] and working == committed, "SOURCE_BYTES_CHANGED")
            files[key] = working.splitlines(keepends=True)
    require(set(roots) == ids, "SOURCE_ROOT_SET_CHANGED")
    return files


def validate_inventory(inventory):
    exact(inventory, INVENTORY_KEYS)
    require(inventory["scope"] == "private catalog review only", "INVENTORY_SCOPE_INVALID")
    for key in ARRAY_KEYS:
        require(isinstance(inventory[key], list), "INVENTORY_SECTION_MISSING")
    relations, routines, schemas = {}, {}, {}
    for row in inventory["relations"]:
        exact(row, {"schema", "name", "kind", "owner", "acl", "rls", "force_rls", "reloptions",
                    "view_definition_sha256", "effective_access", "column_acls"})
        key = target_key(relation_target(row["schema"], row["name"]))
        require(key not in relations, "DUPLICATE_CATALOG_OBJECT")
        require(row["kind"] in {"r", "p", "v", "m", "f", "S"})
        require(type(row["rls"]) is bool and type(row["force_rls"]) is bool)
        require(row["reloptions"] is None or (isinstance(row["reloptions"], list) and all(isinstance(x, str) for x in row["reloptions"])))
        require(isinstance(row["column_acls"], list) and isinstance(row["effective_access"], list))
        access = {}
        for grant in row["effective_access"]:
            exact(grant, {"role", "privileges"})
            role, privileges = grant["role"], grant["privileges"]
            require(role in ROLES and role not in access and isinstance(privileges, list))
            require(all(isinstance(p, str) for p in privileges) and len(privileges) == len(set(privileges)))
            require(set(privileges) <= (SEQUENCE_PRIVILEGES if row["kind"] == "S" else TABLE_PRIVILEGES))
            access[role] = set(privileges)
        require(set(access) == ROLES, "ROLE_ACCESS_CAPTURE_INCOMPLETE")
        relations[key] = (row, access)
    for row in inventory["routines"]:
        exact(row, {"schema", "name", "args", "kind", "owner", "acl", "definer", "config",
                    "definition_sha256", "anon_execute", "authenticated_execute", "service_execute"})
        key = target_key({"kind": "routine", "schema": row["schema"], "name": row["name"], "args": row["args"]})
        require(row["args"] is not None and key not in routines, "DUPLICATE_CATALOG_OBJECT")
        require(row["kind"] in {"f", "p"} and all(type(row[k]) is bool for k in ("definer", "anon_execute", "authenticated_execute", "service_execute")))
        require(isinstance(row["definition_sha256"], str) and SHA256.fullmatch(row["definition_sha256"]))
        routines[key] = row
    for row in inventory["api_schema_usage"]:
        exact(row, {"schema", "anon_usage", "auth_usage"})
        schema = name(row["schema"])
        require(schema not in schemas and type(row["anon_usage"]) is bool and type(row["auth_usage"]) is bool)
        schemas[schema] = row["auth_usage"]
    for row in inventory["view_dependencies"]:
        exact(row, {"schema", "view_name", "referenced_schema", "referenced_relation"})
        for value in row.values():
            name(value)
    for row in inventory["sequence_dependencies"]:
        exact(row, {"sequence_name", "table_schema", "table_name", "column_name", "dependency_type"})
        for key in ("sequence_name", "table_schema", "table_name"):
            name(row[key])
        require(row["column_name"] is None or NAME.fullmatch(row["column_name"]))
        require(row["dependency_type"] in {"a", "i"})
    return relations, routines, schemas


def review(inventory, manifest, source_roots):
    relations, routines, schemas = validate_inventory(inventory)
    exact(manifest, {"version", "purpose", "inventory_sha256", "sources", "operations", "review_scope"})
    require(type(manifest["version"]) is int and manifest["version"] == 1 and manifest["purpose"] == "dependency-review-only")
    require(manifest["inventory_sha256"] == inventory_digest(inventory), "INVENTORY_BYTES_CHANGED")
    files = verify_sources(manifest["sources"], source_roots)
    require(isinstance(manifest["review_scope"], list) and manifest["review_scope"])
    scope = [target_key(target) for target in manifest["review_scope"]]
    require(len(scope) == len(set(scope)), "DUPLICATE_REVIEW_SCOPE")
    scope = set(scope)
    require(isinstance(manifest["operations"], list) and manifest["operations"])
    operation_ids, findings, reached, requirements, edges = set(), set(), set(), set(), set()

    def hold(code, operation, obj):
        findings.add((code, operation, obj))

    def include(target, operation):
        key = target_key(target)
        reached.add(key)
        if key not in scope:
            hold("DEPENDENCY_OUTSIDE_REVIEW_SCOPE", operation, key)
        if schemas.get(target["schema"]) is not True:
            hold("AUTHENTICATED_SCHEMA_USAGE_UNCONFIRMED", operation, key)
        return key

    def relation(target, operation, action="select", representation=False, write_columns=None, trail=()):
        key = include(target, operation)
        if key in trail:
            hold("VIEW_DEPENDENCY_CYCLE", operation, key)
            return
        captured = relations.get(key)
        if captured is None:
            hold("RELATION_NOT_CAPTURED", operation, key)
            return
        row, access = captured
        kind = row["kind"]
        if kind == "S":
            # The old inventory captures ownership, not a column default or the
            # exact generation contract. Never invent or propose sequence grants.
            hold("SEQUENCE_DEFAULT_AND_PRIVILEGE_REVIEW_REQUIRED", operation, key)
            return
        required = {"select": {"SELECT"}, "insert": {"INSERT"}, "update": {"UPDATE", "SELECT"},
                    "delete": {"DELETE", "SELECT"}, "upsert": {"INSERT", "UPDATE", "SELECT"}}[action]
        if representation:
            required |= {"SELECT"}
        for privilege in sorted(required):
            present = privilege in access["authenticated"]
            requirements.add((operation, key, privilege, present))
            if not present:
                hold("REQUIRED_TABLE_GRANT_NOT_CAPTURED", operation, key)
        if row["column_acls"]:
            hold("COLUMN_ACL_REVIEW_REQUIRED", operation, key)
        if kind == "r" and not row["rls"]:
            hold("TABLE_RLS_NOT_ENABLED", operation, key)
        if kind in {"p", "f"}:
            hold("PARTITION_OR_FOREIGN_TABLE_REVIEW_REQUIRED", operation, key)
        if kind in {"v", "m"}:
            if kind == "m":
                hold("MATERIALIZED_VIEW_DELIVERY_REVIEW_REQUIRED", operation, key)
            elif "security_invoker=true" not in (row["reloptions"] or []):
                hold("VIEW_OWNER_CONTEXT_REVIEW_REQUIRED", operation, key)
            if action != "select":
                hold("VIEW_MUTATION_CONTRACT_UNMODELED", operation, key)
            hold("VIEW_ROUTINE_DEPENDENCIES_NOT_CAPTURED", operation, key)
            dependencies = [d for d in inventory["view_dependencies"] if d["schema"] == target["schema"] and d["view_name"] == target["name"]]
            if not dependencies:
                hold("VIEW_RELATION_DEPENDENCIES_UNCONFIRMED", operation, key)
            for dep in dependencies:
                child = relation_target(dep["referenced_schema"], dep["referenced_relation"])
                edges.add((operation, key, target_key(child), "view-read"))
                relation(child, operation, trail=(*trail, key))
        if action in {"insert", "upsert"}:
            if write_columns is None:
                hold("PAYLOAD_COLUMNS_UNRESOLVED", operation, key)
            for dep in inventory["sequence_dependencies"]:
                if (dep["table_schema"], dep["table_name"]) != (target["schema"], target["name"]):
                    continue
                if write_columns is not None and dep["column_name"] in write_columns:
                    continue
                # sequence_name is public by the existing inventory query's rel CTE.
                child = relation_target("public", dep["sequence_name"])
                edges.add((operation, key, target_key(child), "potential-generated-column:" + str(dep["column_name"]) + ":" + dep["dependency_type"]))
                relation(child, operation, trail=(*trail, key))

    for operation in manifest["operations"]:
        exact(operation, {"id", "source", "path", "span", "target", "action", "representation", "write_columns", "embeds"})
        oid = name(operation["id"])
        require(oid not in operation_ids, "DUPLICATE_OPERATION")
        operation_ids.add(oid)
        lines = files.get((operation["source"], str(relative_path(operation["path"]))))
        require(lines is not None, "OPERATION_SOURCE_NOT_BOUND")
        span = operation["span"]
        exact(span, {"first_line", "last_line", "sha256"})
        first, last = span["first_line"], span["last_line"]
        require(type(first) is int and type(last) is int and 1 <= first <= last <= len(lines), "SOURCE_SPAN_INVALID")
        span_bytes = b"".join(lines[first - 1:last])
        require(digest(span_bytes) == span["sha256"], "SOURCE_SPAN_CHANGED")
        span_text = span_bytes.decode("utf-8")

        def source_identifier(value):
            require(re.search(r"(?<![A-Za-z0-9_])" + re.escape(value) + r"(?![A-Za-z0-9_])", span_text),
                    "OPERATION_IDENTIFIER_NOT_IN_BOUND_SPAN")

        target, action = operation["target"], operation["action"]
        key = target_key(target)
        source_identifier(target["name"])
        require(type(operation["representation"]) is bool and isinstance(operation["embeds"], list))
        columns = operation["write_columns"]
        require(columns is None or (isinstance(columns, list) and all(isinstance(c, str) and NAME.fullmatch(c) for c in columns) and len(columns) == len(set(columns))))
        for column in columns or []:
            source_identifier(column)
        if target["kind"] == "routine":
            require(action == "call" and columns == [] and operation["embeds"] == [])
            include(target, oid)
            if target["args"] is None:
                hold("EXACT_ROUTINE_SIGNATURE_REQUIRED", oid, key)
            elif key not in routines:
                hold("ROUTINE_NOT_CAPTURED", oid, key)
            else:
                present = routines[key]["authenticated_execute"]
                requirements.add((oid, key, "EXECUTE", present))
                if not present:
                    hold("ROUTINE_EXECUTE_NOT_CAPTURED", oid, key)
            hold("ROUTINE_BODY_DYNAMIC_SQL_AND_SERVICE_PATHS_UNMODELED", oid, key)
        else:
            require(action in {"select", "insert", "update", "delete", "upsert"})
            require(action != "select" or columns == [])
            relation(target, oid, action, operation["representation"], columns)
            for embedded in operation["embeds"]:
                require(isinstance(embedded, dict) and embedded.get("kind") == "relation")
                child = target_key(embedded)
                source_identifier(embedded["name"])
                edges.add((oid, key, child, "source-embedded-read"))
                hold("EMBEDDED_RELATION_JOIN_CONTRACT_UNMODELED", oid, child)
                relation(embedded, oid)
    for key in scope - reached:
        hold("REVIEW_SCOPE_NOT_REACHED_BY_CONTRACT", "", key)
    return {
        "purpose": "dependency-review-only", "status": "HOLD",
        "bounded_catalog_checks": "HOLD" if findings else "CLEAR",
        "inventory_sha256": manifest["inventory_sha256"],
        "source_commits": [{"id": s["id"], "repository": s["repository"], "commit": s["commit"]} for s in manifest["sources"]],
        "operations_checked": len(operation_ids), "required_objects": sorted(reached),
        "requirements": [{"operation": o, "object": k, "privilege": p, "captured_authenticated_grant": present}
                         for o, k, p, present in sorted(requirements)],
        "dependency_edges": [{"operation": o, "from": a, "to": b, "kind": kind} for o, a, b, kind in sorted(edges)],
        "findings": [{"code": code, "operation": o, "object": k} for code, o, k in sorted(findings)],
        "remaining_holds": REMAINING_HOLDS.copy(),
        "installation_authorized": False,
    }


def write_private(path, report):
    path = Path(path)
    parent = path.parent.resolve(strict=True)
    # Public repository output is never a permitted destination for private
    # catalog-derived reports, even when the requested basename is ignored.
    inside = subprocess.run(["git", "-C", str(parent), "rev-parse", "--is-inside-work-tree"], capture_output=True)
    require(inside.returncode != 0 or inside.stdout.strip() != b"true", "REPORT_DESTINATION_IS_REPOSITORY")
    require(not any((p / ".git").exists() for p in (parent, *parent.parents)), "REPORT_DESTINATION_IS_REPOSITORY")
    fd = os.open(parent / path.name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as out:
        json.dump(report, out, ensure_ascii=False, sort_keys=True, indent=2)
        out.write("\n")


def main():
    parser = PrivateArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    fingerprint = modes.add_parser("fingerprint")
    fingerprint.add_argument("--inventory", required=True, type=Path)
    check = modes.add_parser("check")
    check.add_argument("--inventory", required=True, type=Path)
    check.add_argument("--contracts", required=True, type=Path)
    check.add_argument("--source-root", required=True, action="append", metavar="SOURCE_ID=CHECKOUT")
    check.add_argument("--output", required=True, type=Path)
    try:
        args = parser.parse_args()
        inventory = read_json(args.inventory)
        validate_inventory(inventory)
        if args.mode == "fingerprint":
            print(inventory_digest(inventory))
            return 0
        roots = {}
        for binding in args.source_root:
            sid, separator, path = binding.partition("=")
            require(separator and sid not in roots and path, "SOURCE_ROOT_SET_CHANGED")
            roots[name(sid)] = Path(path)
        report = review(inventory, read_json(args.contracts), roots)
        write_private(args.output, report)
        print("OL3C_DEPENDENCY_REVIEW_ONLY", "operations=" + str(report["operations_checked"]),
              "findings=" + str(len(report["findings"])), "authorization=HOLD")
        return 2 if report["findings"] else 0
    except (ReviewInputError, OSError, ValueError, TypeError, KeyError, RecursionError):
        # No input paths, identities, policy expressions, identifiers, or raw
        # parser/git errors enter a public CI log.
        print("OL3C_DEPENDENCY_INPUT_REJECTED; authorization=HOLD")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
