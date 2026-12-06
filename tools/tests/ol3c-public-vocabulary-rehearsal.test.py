#!/usr/bin/env python3
"""Real disposable PG test; extends the already-run fictional view fixture."""
from copy import deepcopy
import importlib.util
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("view_fixture", HERE / "ol3c-view-sequence-rehearsal.test.py")
view = importlib.util.module_from_spec(spec)
spec.loader.exec_module(view)
fixture = view.fixture
require = fixture.require
tool = fixture.load_tool("ol3c-public-vocabulary-rehearsal")
FIXTURE = """
DO $$ BEGIN
 IF current_database()<>'kg_ol3c_scoped_fixture' OR current_user<>'postgres'
 OR inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'Disposable local fixture required'; END IF;
END $$;
ALTER TABLE public.burmese_app_words
 ADD COLUMN source text,
 ADD COLUMN burmese_word text,
 ADD COLUMN english_meaning text,
 ADD COLUMN category_id int,
 ADD COLUMN audio_url text,
 ADD COLUMN romanization text,
 ADD COLUMN example text,
 ADD COLUMN created_at timestamptz,
 ADD COLUMN updated_at timestamptz,
 ADD COLUMN tag text,
 ADD COLUMN note text;
UPDATE public.burmese_app_words SET source='kg_book',burmese_word='fixture one',
 created_at='2026-01-02 03:04:05+09';
INSERT INTO public.burmese_app_words(id,consonant_id,word,source,burmese_word,created_at,note)
SELECT n,99,'fictional word',
 CASE WHEN n<=285 THEN 'kg_book' WHEN n<=433 THEN 'words'
      WHEN n<=594 THEN 'recipes' WHEN n<=821 THEN 'colloquial' ELSE NULL END,
 'fixture '||n,'2026-01-02 03:04:05+09',CASE WHEN n=822 THEN 'unreviewed fictional row' END
FROM generate_series(2,822) n;
"""
ROWS = """SELECT jsonb_agg(to_jsonb(w) ORDER BY id)
FROM public.burmese_app_words w WHERE id<=821;"""
ASSERTIONS = """
SET LOCAL ROLE anon;
SET LOCAL TimeZone='Asia/Tokyo';
DO $$ BEGIN
 IF (SELECT count(*) FROM (SELECT * FROM public.burmese_app_words
    WHERE source='kg_book' ORDER BY id LIMIT 400 OFFSET 0) pack)<>285
 OR EXISTS(SELECT FROM public.burmese_app_words WHERE id=822)
 THEN RAISE EXCEPTION 'Legacy pack scope differs'; END IF;
 BEGIN UPDATE public.burmese_app_words SET note='forbidden' WHERE id=1;
 RAISE EXCEPTION 'Anonymous update admitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM public.burmese_app_words WHERE id=1;
 RAISE EXCEPTION 'Anonymous delete admitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.burmese_app_words(id,consonant_id,word) VALUES(900,99,'forbidden');
 RAISE EXCEPTION 'Anonymous insert admitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM id FROM kg_chart_public_reference_private.burmese_reviewed;
 RAISE EXCEPTION 'Anonymous private metadata admitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('fixture.trusted','no',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF EXISTS(SELECT FROM public.burmese_app_words)
 OR EXISTS(SELECT FROM public.burmese_app_v_consonant_summary)
 THEN RAISE EXCEPTION 'Nontrusted read admitted'; END IF;
END $$;
SELECT set_config('fixture.trusted','yes',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.burmese_app_words)<>822
 OR (SELECT count(*) FROM public.burmese_app_v_consonant_summary)<>1
 THEN RAISE EXCEPTION 'Trusted original route differs'; END IF;
 INSERT INTO public.burmese_app_words(id,consonant_id,word,source,burmese_word)
 VALUES(900,99,'new private','kg_book','new');
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.burmese_app_words WHERE source='kg_book')<>285
 OR EXISTS(SELECT FROM public.burmese_app_words WHERE id=900)
 THEN RAISE EXCEPTION 'Future unreviewed row leaked'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
UPDATE public.burmese_app_words SET note='new private edit' WHERE id=1;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$ BEGIN
 IF EXISTS(SELECT FROM public.burmese_app_words WHERE source='kg_book')
 OR (SELECT count(*) FROM public.burmese_app_words WHERE source='words')<>148
 THEN RAISE EXCEPTION 'Changed source was partially delivered'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
UPDATE public.burmese_app_words SET note=NULL WHERE id=1;
DELETE FROM public.burmese_app_words WHERE id=900;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.burmese_app_words WHERE source='kg_book')<>285
 THEN RAISE EXCEPTION 'Restored reviewed source not visible'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.burmese_app_words)<>822
 THEN RAISE EXCEPTION 'Service read differs'; END IF;
END $$;
RESET ROLE;
ALTER TABLE public.burmese_app_words ADD COLUMN future_private text;
DO $$ BEGIN
 IF has_column_privilege('anon','public.burmese_app_words','future_private','SELECT')
 THEN RAISE EXCEPTION 'New column acquired anonymous privilege'; END IF;
END $$;
-- Even a future accidental broad SELECT grant must not reveal changed rows.
GRANT SELECT ON public.burmese_app_words TO anon;
SET LOCAL ROLE anon;
DO $$ BEGIN
 IF EXISTS(SELECT FROM public.burmese_app_words)
 THEN RAISE EXCEPTION 'New schema exposed a row'; END IF;
END $$;
RESET ROLE;
SELECT 'OL3C_PUBLIC_PACK_OWNER_DENIALS_DRIFT_PASS';
"""


def snapshot(psql):
    return {"view": view.snapshot(psql),
            "private_schema_absent": psql.query_json(
                "SELECT to_jsonb(to_regnamespace('kg_chart_public_reference_private') IS NULL);")}


def run(psql):
    psql.execute(FIXTURE)
    baseline = snapshot(psql)
    bundle = view.capture(psql)
    rows = psql.query_json(ROWS)
    columns = sorted(rows[0])
    manifest = {"version":1, "purpose":tool.PURPOSE,
                "bundle_sha256":tool.catalog.verify(bundle)["bundle_sha256"],
                "classification":"reviewed-nonpersonal-snapshot-only",
                "columns":columns,"rows":rows,"rows_sha256":tool.catalog.digest(rows)}
    proposal = view.manifest(bundle)
    sql = tool.render(bundle, proposal, manifest)
    result = psql.execute(sql[:-len(tool.ROLLBACK)]+ASSERTIONS+tool.ROLLBACK)
    require("OL3C_REVIEWED_BURMESE_PUBLIC_DOWNLOAD_LOCAL_PASS" in result.stdout.splitlines()
            and "OL3C_PUBLIC_PACK_OWNER_DENIALS_DRIFT_PASS" in result.stdout.splitlines()
            and snapshot(psql)==baseline, "PUBLIC_PACK_ACCESS_OR_ROLLBACK_DIFFERS")
    print("OL3C_PUBLIC_PACK_EXACT_PROJECTION_AND_WHOLE_SOURCE_HOLD_PASS")
    for mode in ("digest","column","row","duplicate","source","overlap"):
        bad = deepcopy(manifest)
        v = deepcopy(proposal)
        if mode=="digest": bad["rows_sha256"]="0"*64
        if mode=="column": bad["columns"].pop()
        if mode=="row": bad["rows"][0].pop("note")
        if mode=="duplicate": bad["rows"][1]["id"]=bad["rows"][0]["id"]
        if mode=="source": bad["rows"][0]["source"]="unreviewed"
        if mode=="overlap": v["tables"].remove(tool.TABLE)
        if mode!="digest": bad["rows_sha256"]=tool.catalog.digest(bad["rows"])
        try: tool.render(bundle,v,bad)
        except ValueError: pass
        else: raise fixture.RehearsalFailure("PUBLIC_INVALID_MANIFEST_ACCEPTED")
    psql.execute("UPDATE public.burmese_app_words SET note='different fictional evidence' WHERE id=1;")
    drifted = snapshot(psql)
    result = psql.execute(sql,failure=True)
    require("Reviewed public reference snapshot differs" in result.stderr
            and snapshot(psql)==drifted,
            "PUBLIC_CONTENT_DRIFT_OR_ROLLBACK_DIFFERS")
    psql.execute("UPDATE public.burmese_app_words SET note=NULL WHERE id=1;")
    require(snapshot(psql)==baseline, "PUBLIC_ORIGINAL_RESTORE_DIFFERS")
    result = psql.execute(sql)
    require("OL3C_REVIEWED_BURMESE_PUBLIC_DOWNLOAD_LOCAL_PASS" in result.stdout.splitlines()
            and snapshot(psql)==baseline, "PUBLIC_CLEAN_RETRY_DIFFERS")
    print("OL3C_PUBLIC_PACK_BOUND_INPUT_CONTENT_DRIFT_AND_RETRY_PASS; authorization=HOLD")


if __name__=="__main__":
    try:
        require(len(sys.argv)>2 and sys.argv[1]=="--psql","PSQL_COMMAND_REQUIRED")
        run(fixture.Psql(sys.argv[2:]))
    except fixture.RehearsalFailure as error:
        print("OL3C_PUBLIC_PACK_FIXTURE_FAILED",str(error))
        sys.exit(1)
    except (OSError,ValueError,TypeError,KeyError):
        print("OL3C_PUBLIC_PACK_FIXTURE_FAILED; private input or transport")
        sys.exit(1)
