#!/usr/bin/env python3
"""Actual PostgreSQL fixture for view dependency and serial/identity correction."""
from copy import deepcopy
import importlib.util
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("existing_fixture", HERE / "ol3c-scoped-table-rehearsal.py")
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)
tool = fixture.load_tool("ol3c-view-sequence-rehearsal")
require = fixture.require
VIEWS = ["japanese_v_vocabulary_full", "japanese_v_words_per_day", "burmese_app_v_consonant_summary"]
TABLES = ["japanese_vocabulary", "schedule", "burmese_app_words", "burmese_app_anchor_words", "burmese_app_consonants"]
SEQUENCES = ["japanese_vocabulary_id_seq", "schedule_id_seq"]
FIXTURE = """
DO $$ BEGIN
 IF current_database()<>'kg_ol3c_scoped_fixture' OR current_user<>'postgres'
 OR inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'Disposable local fixture required'; END IF;
END $$;
CREATE TABLE public.schedule(id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,week int NOT NULL);
CREATE TABLE public.japanese_vocabulary(id serial PRIMARY KEY,schedule_id int NOT NULL REFERENCES public.schedule(id),word text NOT NULL);
CREATE TABLE public.burmese_app_consonants(id int PRIMARY KEY,label text NOT NULL);
CREATE TABLE public.burmese_app_anchor_words(id int PRIMARY KEY,consonant_id int NOT NULL,word text NOT NULL);
CREATE TABLE public.burmese_app_words(id int PRIMARY KEY,consonant_id int NOT NULL,word text NOT NULL);
INSERT INTO public.schedule(week) VALUES(1);
INSERT INTO public.japanese_vocabulary(schedule_id,word) VALUES(1,'fictional word');
INSERT INTO public.burmese_app_consonants VALUES(1,'fictional consonant');
INSERT INTO public.burmese_app_anchor_words VALUES(1,1,'fictional anchor');
INSERT INTO public.burmese_app_words VALUES(1,1,'fictional word');
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['schedule','japanese_vocabulary','burmese_app_consonants','burmese_app_anchor_words','burmese_app_words'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY old_access ON public.%I FOR ALL TO anon,authenticated USING(true) WITH CHECK(true)',t);
  EXECUTE format('GRANT ALL ON TABLE public.%I TO anon,authenticated',t);
  EXECUTE format('GRANT SELECT ON TABLE public.%I TO service_role',t);
 END LOOP;
END $$;
CREATE VIEW public.japanese_v_vocabulary_full AS
 SELECT v.id,v.word,s.week FROM public.japanese_vocabulary v JOIN public.schedule s ON s.id=v.schedule_id;
CREATE VIEW public.japanese_v_words_per_day AS
 SELECT s.week,count(v.id) AS word_count FROM public.schedule s JOIN public.japanese_vocabulary v ON s.id=v.schedule_id GROUP BY s.week;
CREATE VIEW public.burmese_app_v_consonant_summary AS
 SELECT c.id,c.label,a.word AS anchor,w.word FROM public.burmese_app_consonants c
 JOIN public.burmese_app_anchor_words a ON a.consonant_id=c.id JOIN public.burmese_app_words w ON w.consonant_id=c.id;
GRANT ALL ON public.japanese_v_vocabulary_full,public.japanese_v_words_per_day,public.burmese_app_v_consonant_summary TO anon,authenticated;
GRANT SELECT ON public.japanese_v_vocabulary_full,public.japanese_v_words_per_day,public.burmese_app_v_consonant_summary TO service_role;
GRANT ALL ON SEQUENCE public.japanese_vocabulary_id_seq,public.schedule_id_seq TO anon,authenticated;
GRANT USAGE ON SEQUENCE public.japanese_vocabulary_id_seq TO service_role;
"""
ASSERTIONS = """
SELECT set_config('fixture.trusted','yes',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE n int; w int; BEGIN
 IF (SELECT count(*) FROM public.japanese_v_vocabulary_full)<>1
 OR (SELECT word_count FROM public.japanese_v_words_per_day WHERE week=1)<>1
 OR (SELECT count(*) FROM public.burmese_app_v_consonant_summary)<>1
 THEN RAISE EXCEPTION 'Trusted view compatibility differs'; END IF;
 INSERT INTO public.schedule(week) VALUES(2) RETURNING id INTO n;
 INSERT INTO public.japanese_vocabulary(schedule_id,word) VALUES(n,'fictional new word') RETURNING id INTO w;
 IF n IS NULL OR w IS NULL OR (SELECT count(*) FROM public.japanese_v_vocabulary_full)<>2
 THEN RAISE EXCEPTION 'Generated ID compatibility differs'; END IF;
 IF NOT has_sequence_privilege(current_user,'public.japanese_vocabulary_id_seq','USAGE')
 OR has_sequence_privilege(current_user,'public.japanese_vocabulary_id_seq','SELECT,UPDATE')
 OR has_sequence_privilege(current_user,'public.schedule_id_seq','USAGE,SELECT,UPDATE')
 THEN RAISE EXCEPTION 'Generated ID privilege distinction lost'; END IF;
END $$;
SELECT set_config('fixture.trusted','no',true);
DO $$ BEGIN
 IF EXISTS(SELECT FROM public.japanese_v_vocabulary_full)
 OR EXISTS(SELECT FROM public.japanese_v_words_per_day)
 OR EXISTS(SELECT FROM public.burmese_app_v_consonant_summary)
 THEN RAISE EXCEPTION 'Untrusted view exposed retained rows'; END IF;
 BEGIN INSERT INTO public.schedule(week) VALUES(3);
 RAISE EXCEPTION 'Untrusted identity insert admitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.japanese_vocabulary(schedule_id,word) VALUES(1,'forbidden');
 RAISE EXCEPTION 'Untrusted serial insert admitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$ BEGIN
 IF has_table_privilege(current_user,'public.japanese_v_vocabulary_full','SELECT')
 OR has_table_privilege(current_user,'public.japanese_v_words_per_day','SELECT')
 OR has_table_privilege(current_user,'public.burmese_app_v_consonant_summary','SELECT')
 OR has_sequence_privilege(current_user,'public.japanese_vocabulary_id_seq','USAGE,SELECT,UPDATE')
 OR has_sequence_privilege(current_user,'public.schedule_id_seq','USAGE,SELECT,UPDATE')
 THEN RAISE EXCEPTION 'Anonymous view or sequence grant remains'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.japanese_v_vocabulary_full)<>2
 OR NOT has_sequence_privilege(current_user,'public.japanese_vocabulary_id_seq','USAGE')
 THEN RAISE EXCEPTION 'Fictional reviewed service read or grant changed'; END IF;
END $$;
RESET ROLE;
SELECT 'OL3C_VIEW_SEQUENCE_OWNER_AND_DENIALS_PASS';
"""


def capture(psql):
    return psql.query_json(tool.catalog.capture_sql())


def snapshot(psql):
    bundle = capture(psql)
    selected = set(VIEWS + TABLES + SEQUENCES)
    return {"evidence": tool.selected_evidence(bundle, selected),
            "rows": psql.query_json("SELECT jsonb_build_object(" +
              ",".join("'" + t + "',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public." + t + " x)" for t in TABLES)
              + ");")}


def manifest(bundle):
    return {"version": 1, "purpose": tool.PURPOSE, "bundle_sha256": tool.catalog.verify(bundle)["bundle_sha256"],
            "classification": "trusted-only", "service_path": "hold",
            "views": VIEWS.copy(), "tables": TABLES.copy(), "sequences": SEQUENCES.copy()}


def reject(bundle, proposal):
    try:
        tool.render(bundle, proposal)
    except ValueError:
        return
    raise fixture.RehearsalFailure("UNSUPPORTED_VIEW_SEQUENCE_PROPOSAL_ACCEPTED")


def run(psql):
    psql.execute(FIXTURE)
    baseline = snapshot(psql)
    bundle = capture(psql)
    proposal = manifest(bundle)
    sql = tool.render(bundle, proposal)
    require(sql.endswith(tool.ROLLBACK), "ROLLBACK_REQUIRED")
    result = psql.execute(sql[:-len(tool.ROLLBACK)] + ASSERTIONS + tool.ROLLBACK)
    require("OL3C_VIEW_SEQUENCE_LOCAL_REHEARSAL_PASS" in result.stdout.splitlines()
            and "OL3C_VIEW_SEQUENCE_OWNER_AND_DENIALS_PASS" in result.stdout.splitlines(), "VIEW_SEQUENCE_ASSERTIONS_MISSING")
    # nextval effects are not transactional. Only fictional sequence counters
    # advanced; captured sequence metadata, ACLs, policies and row values return.
    require(snapshot(psql)==baseline, "VIEW_SEQUENCE_ROLLBACK_CHANGED_METADATA_OR_ROWS")
    print("OL3C_VIEW_SEQUENCE_OWNER_DENIALS_AND_ROLLBACK_PASS")
    for mode in ("digest", "table", "sequence", "view", "service"):
        bad = deepcopy(proposal)
        if mode == "digest": bad["bundle_sha256"] = "0"*64
        if mode == "table": bad["tables"].pop()
        if mode == "sequence": bad["sequences"].pop()
        if mode == "view": bad["views"].append("fixture_exact_view")
        if mode == "service": bad["service_path"] = "approved"
        reject(bundle, bad)
    psql.execute("ALTER VIEW public.japanese_v_vocabulary_full SET (security_barrier=true);")
    drifted = snapshot(psql)
    result = psql.execute(sql, failure=True)
    require("Exact view or sequence evidence differs" in result.stderr
            and "OL3C_VIEW_SEQUENCE_PREFLIGHT_PASS" not in result.stdout.splitlines()
            and snapshot(psql)==drifted, "VIEW_DRIFT_NOT_HELD")
    psql.execute("ALTER VIEW public.japanese_v_vocabulary_full RESET (security_barrier);")
    require(snapshot(psql)==baseline, "VIEW_DRIFT_RESTORE_DIFFERS")
    psql.execute("CREATE TABLE public.fixture_other_serial_use(id int DEFAULT nextval('public.japanese_vocabulary_id_seq'));")
    changed = capture(psql)
    result = psql.execute(tool.render(changed, manifest(changed)), failure=True)
    require("Owned sequence has an unsupported default dependency" in result.stderr, "SHARED_SEQUENCE_DEFAULT_NOT_HELD")
    psql.execute("DROP TABLE public.fixture_other_serial_use;")
    result = psql.execute(sql[:-len(tool.ROLLBACK)] + ASSERTIONS + tool.ROLLBACK)
    require("OL3C_VIEW_SEQUENCE_OWNER_AND_DENIALS_PASS" in result.stdout.splitlines()
            and snapshot(psql)==baseline, "VIEW_SEQUENCE_RETRY_DIFFERS")
    print("OL3C_VIEW_SEQUENCE_EXACT_SCOPE_DRIFT_AND_RETRY_PASS; authorization=HOLD")


if __name__ == "__main__":
    try:
        require(len(sys.argv)>2 and sys.argv[1]=="--psql", "PSQL_COMMAND_REQUIRED")
        run(fixture.Psql(sys.argv[2:]))
    except fixture.RehearsalFailure as error:
        print("OL3C_VIEW_SEQUENCE_FIXTURE_FAILED", str(error))
        sys.exit(1)
    except (OSError, ValueError, TypeError, KeyError):
        print("OL3C_VIEW_SEQUENCE_FIXTURE_FAILED; private input or transport")
        sys.exit(1)
