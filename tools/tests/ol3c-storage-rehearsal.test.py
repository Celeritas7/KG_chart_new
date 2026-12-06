#!/usr/bin/env python3
"""Fictional Storage metadata access, classification and rollback assertions."""
from copy import deepcopy
import importlib.util
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("existing_fixture", HERE / "ol3c-scoped-table-rehearsal.py")
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)
tool = fixture.load_tool("ol3c-storage-rehearsal")
require = fixture.require

FIXTURE = """
DO $$ BEGIN
 IF current_database()<>'kg_ol3c_scoped_fixture' OR current_user<>'postgres'
 OR inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'Disposable local fixture required'; END IF;
END $$;
ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
INSERT INTO storage.buckets VALUES('fictional-public',true),('fictional-private',false);
CREATE TABLE storage.objects(id int PRIMARY KEY,bucket_id text REFERENCES storage.buckets(id),name text NOT NULL);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
INSERT INTO storage.objects VALUES(1,'fictional-public','fictional reference'),(2,'fictional-private','fictional private');
GRANT USAGE ON SCHEMA storage TO anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects,storage.buckets TO anon,authenticated,service_role;
CREATE POLICY old_storage_access ON storage.objects FOR ALL TO anon,authenticated USING(true) WITH CHECK(true);
"""
ASSERTIONS = """
SELECT set_config('fixture.trusted','no',true);
SET LOCAL ROLE anon;
DO $$ BEGIN
 IF EXISTS(SELECT FROM storage.objects) OR EXISTS(SELECT FROM storage.objects WHERE id=1)
 THEN RAISE EXCEPTION 'Anonymous metadata read scope differs'; END IF;
 BEGIN INSERT INTO storage.objects VALUES(3,'fictional-public','forbidden');
 RAISE EXCEPTION 'Anonymous insert admitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE storage.objects SET name='forbidden' WHERE id=1;
 IF FOUND THEN RAISE EXCEPTION 'Anonymous update admitted'; END IF;
 DELETE FROM storage.objects WHERE id=1;
 IF FOUND THEN RAISE EXCEPTION 'Anonymous delete admitted'; END IF;
 UPDATE storage.buckets SET public=false WHERE id='fictional-public';
 IF FOUND THEN RAISE EXCEPTION 'Anonymous bucket management admitted'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF EXISTS(SELECT FROM storage.objects) OR EXISTS(SELECT FROM storage.objects WHERE id=1)
 THEN RAISE EXCEPTION 'Nontrusted metadata read scope differs'; END IF;
 BEGIN INSERT INTO storage.objects VALUES(3,'fictional-public','forbidden');
 RAISE EXCEPTION 'Nontrusted insert admitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE storage.objects SET name='forbidden' WHERE id=1;
 IF FOUND THEN RAISE EXCEPTION 'Nontrusted update admitted'; END IF;
 DELETE FROM storage.objects WHERE id=1;
 IF FOUND THEN RAISE EXCEPTION 'Nontrusted delete admitted'; END IF;
END $$;
SELECT set_config('fixture.trusted','yes',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM storage.objects)<>2 THEN RAISE EXCEPTION 'Trusted metadata reads lost'; END IF;
 INSERT INTO storage.objects VALUES(3,'fictional-private','fictional new')
 ON CONFLICT(id) DO UPDATE SET name=excluded.name;
 INSERT INTO storage.objects VALUES(3,'fictional-private','fictional update')
 ON CONFLICT(id) DO UPDATE SET name=excluded.name;
 IF (SELECT name FROM storage.objects WHERE id=3)<>'fictional update'
 THEN RAISE EXCEPTION 'Trusted upsert lost'; END IF;
 DELETE FROM storage.objects WHERE id=3;
 IF NOT FOUND THEN RAISE EXCEPTION 'Trusted delete lost'; END IF;
 UPDATE storage.buckets SET public=false WHERE id='fictional-public';
 IF FOUND THEN RAISE EXCEPTION 'Client bucket management changed'; END IF;
END $$;
RESET ROLE;
-- A newly added/unclassified bucket must not acquire the client policy by
-- default; the fixture does not actually create a hosted bucket or byte.
INSERT INTO storage.buckets VALUES('fictional-new',true);
INSERT INTO storage.objects VALUES(4,'fictional-new','fictional unclassified');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF EXISTS(SELECT FROM storage.objects WHERE id=4)
 THEN RAISE EXCEPTION 'Unclassified metadata admitted'; END IF;
 BEGIN INSERT INTO storage.objects VALUES(5,'fictional-new','forbidden');
 RAISE EXCEPTION 'Unclassified insert admitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE storage.objects SET bucket_id='fictional-new' WHERE id=1;
 RAISE EXCEPTION 'Unclassified move admitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF (SELECT count(*) FROM storage.objects)<>3
 OR (SELECT count(*) FROM storage.buckets)<>3
 OR (SELECT public FROM storage.buckets WHERE id='fictional-public') IS DISTINCT FROM true
 OR (SELECT public FROM storage.buckets WHERE id='fictional-private') IS DISTINCT FROM false
 OR NOT EXISTS(SELECT FROM storage.objects WHERE id=1 AND name='fictional reference')
 THEN RAISE EXCEPTION 'Fictional service metadata read changed'; END IF;
END $$;
RESET ROLE;
SELECT 'OL3C_STORAGE_METADATA_OWNER_AND_DENIALS_PASS';
"""


def capture(psql):
    return psql.query_json(tool.catalog.capture_sql())


def snapshot(psql):
    bundle = capture(psql)
    return {"evidence": tool.evidence(bundle),
            "rows": psql.query_json("""SELECT jsonb_build_object(
            'objects',(SELECT jsonb_agg(to_jsonb(o) ORDER BY id) FROM storage.objects o),
            'buckets',(SELECT jsonb_agg(to_jsonb(b) ORDER BY id) FROM storage.buckets b));""")}


def manifest(bundle):
    return {"version": 1, "purpose": tool.PURPOSE, "bundle_sha256": tool.catalog.verify(bundle)["bundle_sha256"],
            "service_path": "hold", "buckets": [
                {"bucket":"fictional-public","classification":"public-reference-read-only"},
                {"bucket":"fictional-private","classification":"trusted-only"}]}


def reject(bundle, proposal):
    try:
        tool.render(bundle, proposal)
    except ValueError:
        return
    raise fixture.RehearsalFailure("UNSUPPORTED_STORAGE_PROPOSAL_ACCEPTED")


def run(psql):
    psql.execute(FIXTURE)
    baseline = snapshot(psql)
    bundle = capture(psql)
    proposal = manifest(bundle)
    sql = tool.render(bundle, proposal)
    require(sql.endswith(tool.ROLLBACK), "STORAGE_ROLLBACK_REQUIRED")
    result = psql.execute(sql[:-len(tool.ROLLBACK)] + ASSERTIONS + tool.ROLLBACK)
    require("OL3C_STORAGE_METADATA_LOCAL_REHEARSAL_PASS" in result.stdout.splitlines()
            and "OL3C_STORAGE_METADATA_OWNER_AND_DENIALS_PASS" in result.stdout.splitlines(),
            "STORAGE_ASSERTIONS_NOT_REACHED")
    require(snapshot(psql)==baseline, "STORAGE_ROLLBACK_CHANGED_STATE")
    print("OL3C_STORAGE_METADATA_ACCESS_AND_ROLLBACK_PASS")
    for mode in ("digest","missing","duplicate","visibility","service","unknown"):
        bad = deepcopy(proposal)
        if mode=="digest": bad["bundle_sha256"]="0"*64
        if mode=="missing": bad["buckets"].pop()
        if mode=="duplicate": bad["buckets"].append(deepcopy(bad["buckets"][0]))
        if mode=="visibility": bad["buckets"][0]["classification"]="trusted-only"
        if mode=="service": bad["service_path"]="approved"
        if mode=="unknown": bad["buckets"][0]["bucket"]="unknown"
        reject(bundle,bad)
    psql.execute("ALTER POLICY old_storage_access ON storage.objects USING(false);")
    drifted = snapshot(psql)
    result = psql.execute(sql,failure=True)
    require("Exact Storage evidence differs" in result.stderr
            and "OL3C_STORAGE_PREFLIGHT_PASS" not in result.stdout.splitlines()
            and snapshot(psql)==drifted,"STORAGE_DRIFT_NOT_HELD")
    psql.execute("ALTER POLICY old_storage_access ON storage.objects USING(true);")
    psql.execute("CREATE POLICY fixture_bucket_management ON storage.buckets FOR ALL TO authenticated USING(true) WITH CHECK(true);")
    fresh = capture(psql)
    reject(fresh,manifest(fresh))
    psql.execute("DROP POLICY fixture_bucket_management ON storage.buckets;")
    require(snapshot(psql)==baseline,"STORAGE_DRIFT_RESTORE_DIFFERS")
    result = psql.execute(sql[:-len(tool.ROLLBACK)] + ASSERTIONS + tool.ROLLBACK)
    require("OL3C_STORAGE_METADATA_OWNER_AND_DENIALS_PASS" in result.stdout.splitlines()
            and snapshot(psql)==baseline,"STORAGE_RETRY_DIFFERS")
    print("OL3C_STORAGE_EXACT_SCOPE_AND_DELIVERY_HOLD_PASS; byte_delivery=HOLD")


if __name__ == "__main__":
    try:
        require(len(sys.argv)>2 and sys.argv[1]=="--psql","PSQL_COMMAND_REQUIRED")
        run(fixture.Psql(sys.argv[2:]))
    except fixture.RehearsalFailure as error:
        print("OL3C_STORAGE_FIXTURE_FAILED",str(error))
        sys.exit(1)
    except (OSError, ValueError, TypeError, KeyError):
        print("OL3C_STORAGE_FIXTURE_FAILED; private input or transport")
        sys.exit(1)
