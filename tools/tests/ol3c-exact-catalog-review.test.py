#!/usr/bin/env python3
"""Real disposable PostgreSQL capture plus offline binding/drift regressions."""
from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("existing_fixture", HERE / "ol3c-scoped-table-rehearsal.py")
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)
tool = fixture.load_tool("ol3c-exact-catalog-review")
require = fixture.require

FIXTURE = """
DO $$ BEGIN
 IF current_database()<>'kg_ol3c_scoped_fixture' OR current_user<>'postgres'
    OR inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'Disposable local fixture required'; END IF;
END $$;
CREATE ROLE fixture_parent NOLOGIN;
CREATE ROLE fixture_ancestor NOLOGIN;
GRANT fixture_ancestor TO fixture_parent WITH INHERIT FALSE, SET TRUE;
GRANT fixture_parent TO authenticated WITH INHERIT TRUE, SET FALSE;
CREATE SCHEMA fixture_support;
CREATE FUNCTION fixture_support.allowed(i integer) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT i>0 $$;
CREATE FUNCTION public.fixture_label(i integer) RETURNS text
LANGUAGE sql STABLE AS $$ SELECT i::text $$;
CREATE FUNCTION public.fixture_label(i text) RETURNS text
LANGUAGE sql STABLE AS $$ SELECT i $$;
CREATE FUNCTION public.fixture_trigger() RETURNS trigger LANGUAGE plpgsql
AS $$ BEGIN RETURN NEW; END $$;
CREATE TABLE public.fixture_exact_parent(id int PRIMARY KEY);
CREATE TABLE public.fixture_exact_child(id bigserial PRIMARY KEY,
 parent_id int REFERENCES public.fixture_exact_parent(id),
 note text DEFAULT 'fictional catalog default' CHECK(note<>''));
ALTER TABLE public.fixture_exact_child ENABLE ROW LEVEL SECURITY;
CREATE POLICY exact_policy ON public.fixture_exact_child FOR SELECT TO authenticated
 USING (fixture_support.allowed(parent_id));
CREATE TRIGGER exact_trigger BEFORE UPDATE ON public.fixture_exact_child
 FOR EACH ROW EXECUTE FUNCTION public.fixture_trigger();
CREATE UNIQUE INDEX fixture_exact_note ON public.fixture_exact_child(note);
CREATE VIEW public.fixture_exact_view WITH (security_invoker=true) AS
 SELECT public.fixture_label(parent_id) AS label FROM public.fixture_exact_child;
GRANT SELECT(note) ON public.fixture_exact_child TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO fixture_ancestor;
"""


def rejects(value, label):
    try:
        tool.verify(value)
    except ValueError:
        return
    raise fixture.RehearsalFailure(label)


def run(psql):
    # The existing scoped rehearsal initializes the disposable database first.
    psql.execute(FIXTURE)
    captured = psql.query_json(tool.capture_sql())
    report = tool.verify(captured)
    require(report["status"] == "HOLD" and report["installation_authorized"] is False, "REVIEW_AUTHORIZATION_CHANGED")
    rows = {(r["schema"], r["name"]): r for r in captured["details"]["relations"]}
    child = rows["public", "fixture_exact_child"]
    view = rows["public", "fixture_exact_view"]
    sequence = rows["public", "fixture_exact_child_id_seq"]
    require(any(c["name"] == "id" and "nextval" in c["default"] for c in child["columns"]), "SERIAL_DEFAULT_MISSING")
    require(any(c["name"] == "note" and c["acl"] for c in child["columns"]), "COLUMN_ACL_MISSING")
    require(any("FOREIGN KEY" in c["definition"] for c in child["constraints"]), "FOREIGN_KEY_MISSING")
    require(any(t["name"] == "exact_trigger" and "fixture_trigger" in t["routine"] for t in child["triggers"]), "TRIGGER_MISSING")
    require(any(i["name"] == "fixture_exact_note" and i["unique"] for i in child["indexes"]), "UNIQUE_INDEX_MISSING")
    require(any("fixture_support.allowed" in e["referenced_identity"] for e in child["dependencies"]), "POLICY_ROUTINE_EDGE_MISSING")
    require(any("fixture_label" in e["referenced_identity"] for e in view["dependencies"]), "VIEW_ROUTINE_EDGE_MISSING")
    require(any("fixture_trigger" in e["referenced_identity"] for e in child["dependencies"]), "TRIGGER_ROUTINE_EDGE_MISSING")
    require(sequence["sequence_parameters"]["increment"] == 1, "SEQUENCE_METADATA_MISSING")
    funcs = [r for r in captured["details"]["routines"] if r["name"] == "fixture_label"]
    require(len(funcs) == 2 and len({r["args"] for r in funcs}) == 2, "OVERLOAD_CAPTURE_MISSING")
    require(any(r["member"] == "fixture_parent" and r["role"] == "fixture_ancestor" and
                r["inherit"] is False and r["set"] is True for r in captured["details"]["memberships"]), "TRANSITIVE_ROLE_EDGE_MISSING")
    require(any(r["owner"] == "postgres" and r["schema"] == "public" for r in captured["inventory"]["default_acl"]), "DEFAULT_ACL_MISSING")
    require(not tool.compare(captured, psql.query_json(tool.capture_sql()))["drift"], "UNCHANGED_CAPTURE_DRIFTED")
    print("OL3C_EXACT_CATALOG_REAL_CAPTURE_PASS")

    for label, mutate in [
        ("MISSING_RELATION_ACCEPTED", lambda b: b["details"]["relations"].pop()),
        ("MISSING_ROUTINE_ACCEPTED", lambda b: b["details"]["routines"].pop()),
        ("ALTERED_ROUTINE_ACCEPTED", lambda b: b["details"]["routines"][0].update(definition="changed")),
        ("ALTERED_VIEW_ACCEPTED", lambda b: next(r for r in b["details"]["relations"] if r["name"]=="fixture_exact_view").update(view_definition="changed")),
        ("MISSING_ROLE_ACCEPTED", lambda b: b["details"]["roles"].pop()),
        ("DUPLICATE_ROLE_ACCEPTED", lambda b: b["details"]["roles"].append(b["details"]["roles"][0])),
        ("CHANGED_COLUMN_ACL_ACCEPTED", lambda b: next(c for r in b["details"]["relations"] if r["name"]=="fixture_exact_child" for c in r["columns"] if c["name"]=="note").update(acl=None)),
        ("CHANGED_DIRECT_ROLE_EDGE_ACCEPTED", lambda b: b["details"].update(memberships=[r for r in b["details"]["memberships"] if r["member"]!="authenticated"])),
    ]:
        changed = deepcopy(captured)
        mutate(changed)
        rejects(changed, label)
    # A column default changes without changing the old compact inventory.
    psql.execute("ALTER TABLE public.fixture_exact_child ALTER COLUMN note SET DEFAULT 'changed fictional default';")
    changed = psql.query_json(tool.capture_sql())
    drift = tool.compare(captured, changed)
    require(drift["inventory_matches"] and not drift["details_match"] and drift["drift"], "EXACT_DETAIL_DRIFT_NOT_DETECTED")
    psql.execute("ALTER TABLE public.fixture_exact_child ALTER COLUMN note SET DEFAULT 'fictional catalog default';")
    require(not tool.compare(captured, psql.query_json(tool.capture_sql()))["drift"], "DETAIL_RECOVERY_DIFFERS")
    print("OL3C_EXACT_CATALOG_BINDING_AND_DRIFT_PASS")

    # Use only fictional source targets in the matching regression. The shipped
    # companion manifest is a reference index, not a production capture.
    source_index = {"version": 1, "purpose": "documented-companion-references-only",
        "sources": [{"repository": "fictional/client", "commit": "a"*40, "path": "docs/fixture.md",
                     "relations": ["fixture_exact_child", "fixture_missing"], "routines": ["fixture_label"],
                     "buckets": ["fixture_missing_bucket"]}]}
    sheet = tool.worksheet(captured, source_index)
    require(sheet["status"] == "HOLD" and sheet["installation_authorized"] is False
            and sheet["trusted_identity_decision"]["identities"] == []
            and sheet["content_classification_decision"]["status"] == "PENDING_SEPARATE_PER_OBJECT_APPROVAL",
            "WORKSHEET_APPROVAL_INFERRED")
    entries = {tuple(e["key"]): e for e in sheet["objects"]}
    require(len(entries) == len(captured["details"]["relations"]) + len(captured["details"]["routines"])
            + len(captured["inventory"]["storage_buckets"]), "WORKSHEET_OBJECTS_OMITTED")
    require(all(e["classification_decision"] is None and e["owner_compatibility_review"] is None
                and e["exact_correction_review"] is None for e in entries.values()), "WORKSHEET_DEFAULT_APPROVAL")
    child_entry = entries[("relation","public","fixture_exact_child")]
    require(len(child_entry["documented_sources"]) == 1 and child_entry["evidence"]["catalog"] == child
            and any(p["name"] == "exact_policy" for p in child_entry["evidence"]["policies"]),
            "WORKSHEET_ORIGINAL_EVIDENCE_LOST")
    require(entries[("relation","public","fixture_exact_parent")]["documented_sources"] == [],
            "WORKSHEET_UNREFERENCED_INFERRED")
    missing = {r["name"]: r for r in sheet["unresolved_source_targets"]}
    require(missing["fixture_missing"]["candidate_keys"] == []
            and missing["fixture_missing_bucket"]["candidate_keys"] == []
            and len(missing["fixture_label"]["candidate_keys"]) == 2
            and missing["fixture_label"]["reason"] == "EXACT_ROUTINE_SIGNATURE_REQUIRED",
            "WORKSHEET_MISSING_OR_OVERLOADED_TARGET_AUTO_RESOLVED")
    for invalid in ("duplicate-source", "bad-commit", "duplicate-name", "approval"):
        bad = deepcopy(source_index)
        if invalid == "duplicate-source": bad["sources"].append(deepcopy(bad["sources"][0]))
        if invalid == "bad-commit": bad["sources"][0]["commit"] = "main"
        if invalid == "duplicate-name": bad["sources"][0]["relations"].append("fixture_exact_child")
        if invalid == "approval": bad["sources"][0]["approved"] = True
        try:
            tool.worksheet(captured, bad)
        except ValueError:
            pass
        else:
            raise fixture.RehearsalFailure("INVALID_WORKSHEET_SOURCE_ACCEPTED")
    require(tool.worksheet(captured, tool.dependency.read_json(tool.ROOT / "ol3c-reviewed-app-dependencies.json"))
            ["status"] == "HOLD", "SHIPPED_INDEX_INVALID")
    print("OL3C_PRIVATE_WORKSHEET_MATCHING_AND_INDEPENDENT_HOLDS_PASS")

    with tempfile.TemporaryDirectory(prefix="ol3c-private-fixture-") as directory:
        root = Path(directory)
        src, out = root / "bundle.json", root / "report.json"
        src.write_text(json.dumps(captured), encoding="utf-8")
        cmd = [sys.executable, str(HERE.parent / "ol3c-exact-catalog-review.py"), "check", "--bundle", str(src), "--output", str(out)]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=10)
        require(result.returncode == 0 and out.stat().st_mode & 0o777 == 0o600, "PRIVATE_REPORT_FAILED")
        worksheet_path = root / "worksheet.json"
        worksheet_cmd = [sys.executable, str(HERE.parent / "ol3c-exact-catalog-review.py"),
                         "worksheet", "--bundle", str(src), "--output", str(worksheet_path)]
        result = subprocess.run(worksheet_cmd, capture_output=True, text=True, timeout=10)
        require(result.returncode == 0 and worksheet_path.stat().st_mode & 0o777 == 0o600,
                "PRIVATE_WORKSHEET_WRITE_FAILED")
        require(json.loads(worksheet_path.read_text(encoding="utf-8"))["status"] == "HOLD",
                "PRIVATE_WORKSHEET_AUTHORIZATION_CHANGED")
        worksheet_bytes = worksheet_path.read_bytes()
        result = subprocess.run(worksheet_cmd, capture_output=True, text=True, timeout=10)
        require(result.returncode != 0 and worksheet_path.read_bytes() == worksheet_bytes,
                "PRIVATE_WORKSHEET_OVERWRITTEN")
        before = out.read_bytes()
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=10)
        require(result.returncode != 0 and out.read_bytes() == before, "PRIVATE_REPORT_OVERWRITTEN")
        result = subprocess.run([*cmd[:-1], str(HERE / "fictional-private-output.json")], capture_output=True, text=True, timeout=10)
        require(result.returncode != 0 and not (HERE / "fictional-private-output.json").exists(), "REPOSITORY_REPORT_ACCEPTED")
    print("OL3C_EXACT_CATALOG_PRIVATE_OUTPUT_PASS; authorization=HOLD")


if __name__ == "__main__":
    try:
        require(len(sys.argv)>2 and sys.argv[1]=="--psql", "PSQL_COMMAND_REQUIRED")
        run(fixture.Psql(sys.argv[2:]))
    except fixture.RehearsalFailure as error:
        print("OL3C_EXACT_CATALOG_FIXTURE_FAILED", str(error))
        sys.exit(1)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        print("OL3C_EXACT_CATALOG_FIXTURE_FAILED; private input or transport")
        sys.exit(1)
