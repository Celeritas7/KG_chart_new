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

    with tempfile.TemporaryDirectory(prefix="ol3c-private-fixture-") as directory:
        root = Path(directory)
        src, out = root / "bundle.json", root / "report.json"
        src.write_text(json.dumps(captured), encoding="utf-8")
        cmd = [sys.executable, str(HERE.parent / "ol3c-exact-catalog-review.py"), "check", "--bundle", str(src), "--output", str(out)]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=10)
        require(result.returncode == 0 and out.stat().st_mode & 0o777 == 0o600, "PRIVATE_REPORT_FAILED")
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
