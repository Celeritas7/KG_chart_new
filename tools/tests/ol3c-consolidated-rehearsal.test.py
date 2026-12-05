#!/usr/bin/env python3
"""Combine the existing bounded fictional rehearsals in ONE rollback transaction."""
import importlib.util
from pathlib import Path
import sys
import tempfile

HERE = Path(__file__).resolve().parent


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, HERE / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


table = load("table_fixture", "ol3c-scoped-table-rehearsal.py")
routine = load("routine_fixture", "ol3c-routine-rehearsal.test.py")
views = load("views_fixture", "ol3c-view-sequence-rehearsal.test.py")
storage = load("storage_fixture", "ol3c-storage-rehearsal.test.py")
bridge = table.load_tool("ol3c-bound-table-rehearsal")
require = table.require
ROLLBACK = "ROLLBACK;\n"


def body(sql):
    # Only called on the four known fixture renderers, never arbitrary user SQL.
    require(sql.count("BEGIN;\n")==1 and sql.endswith(ROLLBACK)
            and bridge._transaction_boundary_matches(sql), "COMBINED_TRANSACTION_BOUNDARY_DIFFERS")
    return sql[:-len(ROLLBACK)].replace("BEGIN;\n","",1)


def snapshot(psql):
    b = storage.capture(psql)
    return {
        "inventory": {k:v for k,v in b["inventory"].items() if k!="captured_at"},
        "details": b["details"],
        "tables": psql.query_json(table.snapshot_sql(bridge.scoped)),
        "routines": psql.query_json(routine.SNAPSHOT),
        "views": views.snapshot(psql),
        "storage": storage.snapshot(psql),
    }


def run(psql):
    # Existing isolated workflow ran the individual fixtures first. All objects
    # and all rows here are fictional. They coexist in one disposable database.
    baseline = snapshot(psql)
    bundle = storage.capture(psql)
    capture_sql = bridge.capture_bundle_sql(table.TABLES).replace(
        "BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;\n",
        "BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSET LOCAL search_path=pg_catalog;\n",1)
    table_bundle = psql.query_json(capture_sql)
    require({k:v for k,v in table_bundle["inventory"].items() if k!="captured_at"}
            == {k:v for k,v in bundle["inventory"].items() if k!="captured_at"},
            "COMBINED_FIXTURE_CATALOG_DIFFERS")
    require(not(set(table.TABLES) & set(views.TABLES+views.VIEWS+views.SEQUENCES)),
            "COMBINED_FIXTURE_SCOPE_OVERLAPS")
    with tempfile.TemporaryDirectory(prefix="ol3c-combined-fictional-") as directory:
        source, source_bytes, binding = table.make_source(Path(directory),bridge.dependency)
        contracts = table.make_contracts(table_bundle,binding,source_bytes,bridge.dependency)
        proposal = table.make_proposal(table_bundle,contracts,bridge)
        parts = [
            bridge.render_bound(table_bundle,contracts,{"fixture":source},proposal),
            views.tool.render(bundle,views.manifest(bundle)),
            routine.tool.render(bundle,routine.manifest(bundle)),
            storage.tool.render(bundle,storage.manifest(bundle)),
        ]
        transaction = ("BEGIN;\nSET LOCAL search_path=pg_catalog;\n"
                       + "".join(body(sql) for sql in parts))
        require(bridge._transaction_boundary_matches(transaction+ROLLBACK),
                "COMBINED_TRANSACTION_NOT_SINGLE")
        assertions = (
            (HERE/"ol3c-scoped-table-review-assertions.sql").read_text(encoding="utf-8")
            + "\n" + views.ASSERTIONS + "\n" + routine.ASSERTIONS + "\n" + storage.ASSERTIONS
        )
        markers = ["OL3C_SCOPED_TABLE_GRANTS_REHEARSAL_PASS","OL3C_VIEW_SEQUENCE_LOCAL_REHEARSAL_PASS",
                   "OL3C_ROUTINE_LOCAL_GUARD_REHEARSAL_PASS","OL3C_STORAGE_METADATA_LOCAL_REHEARSAL_PASS",
                   "OL3C_SCOPED_TABLE_ACCESS_PASS","OL3C_VIEW_SEQUENCE_OWNER_AND_DENIALS_PASS",
                   "OL3C_ROUTINE_OWNER_CONTRACT_AND_DENIALS_PASS","OL3C_STORAGE_METADATA_OWNER_AND_DENIALS_PASS"]
        def normal():
            r=psql.execute(transaction+assertions+ROLLBACK)
            require(all(m in r.stdout.splitlines() for m in markers),"COMBINED_FIXTURE_MARKER_MISSING")
            require(snapshot(psql)==baseline,"COMBINED_FIXTURE_ROLLBACK_CHANGED_STATE")
        normal()
        print("OL3C_CONSOLIDATED_FOUR_SURFACE_ACCESS_AND_ROLLBACK_PASS")
        # The final Storage preflight fails after earlier components have changed.
        # All earlier table/view/RPC corrections must be rolled back together.
        psql.execute("ALTER POLICY old_storage_access ON storage.objects USING(false);")
        drifted=snapshot(psql)
        r=psql.execute(transaction+ROLLBACK,failure=True)
        require("Exact Storage evidence differs" in r.stderr
                and all(m in r.stdout.splitlines() for m in markers[:3])
                and markers[3] not in r.stdout.splitlines()
                and snapshot(psql)==drifted,"COMBINED_LATE_PREFLIGHT_RECOVERY_FAILED")
        psql.execute("ALTER POLICY old_storage_access ON storage.objects USING(true);")
        require(snapshot(psql)==baseline,"COMBINED_DRIFT_RESTORE_DIFFERS")
        for ending in ("DO $$ BEGIN RAISE EXCEPTION 'Fictional combined interruption'; END $$;\n",
                       "SELECT pg_terminate_backend(pg_backend_pid());\n"):
            r=psql.execute(transaction+ending,failure=True)
            require(all(m in r.stdout.splitlines() for m in markers[:4])
                    and snapshot(psql)==baseline,"COMBINED_INTERRUPTION_RECOVERY_FAILED")
        normal()
        print("OL3C_CONSOLIDATED_LATE_DRIFT_INTERRUPTION_AND_RETRY_PASS; authorization=HOLD")


if __name__=="__main__":
    try:
        require(len(sys.argv)>2 and sys.argv[1]=="--psql","PSQL_COMMAND_REQUIRED")
        run(table.Psql(sys.argv[2:]))
    except table.RehearsalFailure as error:
        print("OL3C_CONSOLIDATED_FIXTURE_FAILED",str(error))
        sys.exit(1)
    except (OSError,ValueError,TypeError,KeyError):
        print("OL3C_CONSOLIDATED_FIXTURE_FAILED; private input or transport")
        sys.exit(1)
