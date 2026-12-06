#!/usr/bin/env python3
"""Read-only fictional evidence checks in the existing disposable fixture."""
from copy import deepcopy
import csv
import importlib.util
import io
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("fixture",HERE/"ol3c-scoped-table-rehearsal.py")
fixture=importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)
tool=fixture.load_tool("ol3c-gate1-object-review")
require=fixture.require
A="10000000-0000-4000-8000-000000000001"
B="10000000-0000-4000-8000-000000000002"


def rejects(fn):
    try:
        fn()
    except ValueError:
        return
    raise fixture.RehearsalFailure("INVALID_RETAINED_REVIEW_ACCEPTED")


def goi_checks():
    stream=io.StringIO(newline="")
    writer=csv.DictWriter(stream,fieldnames=tool.GOI_CSV_FIELDS)
    writer.writeheader()
    def original(i,key,reading,meaning):
        return dict(id=str(i),level="N2",sr_no=str(i),raw=key,kanji=key,hiragana=reading,
                    meaning=meaning,hint="",sentence="",supporting_word_1="",
                    supporting_word_2="",page_no="148.0")
    raw=[original(1,"試","し","test"),original(2,"試","ためし","trial"),original(3,"犬","いぬ","dog")]
    writer.writerows(raw)
    original_rows=tool.parse_original_csv(stream.getvalue().encode())
    def backup(i,r):
        return dict(id=i,kanji=r["kanji"],level=r["level"],raw=r["raw"],hiragana=r["hiragana"],
                    meaning_en=r["meaning"],page_no=148,example_before=None,example_after=None,
                    full_sentence=None,hint=None)
    saved=[backup(9,raw[1]),backup(7,raw[0]),backup(8,raw[2])]
    saved[2]["meaning_en"]="changed"
    saved[2]["meaning"]="conflicting old meaning"
    marks=[{"user_id":A,"kanji":"試","marking":0},{"user_id":A,"kanji":"未対応","marking":4},
           {"user_id":B,"kanji":"犬","marking":2},{"user_id":A,"kanji":"未対応","marking":5}]
    before=deepcopy((original_rows,saved,marks))
    result=tool.compare_goi(original_rows,saved,marks,A)
    groups={g["kanji"]:g for g in result["groups"]}
    require(groups["試"]["core_multiset_equal"] and groups["試"]["extended_multiset_equal"]
            and len(groups["試"]["source_rows"])==2 and groups["試"]["mark_rows"][0]["explicit_zero"],
            "GOI_DUPLICATE_VOCABULARY_OR_ZERO_LOST")
    require(not groups["犬"]["core_multiset_equal"] and groups["犬"]["conflicting_aliases"]
            and len(groups["未対応"]["mark_rows"])==2 and result["counts"]["duplicate_mark_keys"]==1
            and result["counts"]["approved_owner_mark_rows"]==3
            and result["counts"]["marks_without_backup_key"]==2,"GOI_CHANGED_CONTENT_OR_MARK_LOST")
    require(not result["route_switch_authorized"] and not result["shared_semantics_verified"]
            and (original_rows,saved,marks)==before,"GOI_REVIEW_MUTATED_OR_APPROVED_INPUT")
    changed=deepcopy(saved); changed[1]["id"]=changed[0]["id"]
    rejects(lambda:tool.compare_goi(original_rows,changed,marks,A))
    rejects(lambda:tool.parse_original_csv(b"wrong,header\n1,2\n"))
    require(tool.page_value("148.0")==tool.page_value(148) and tool.page_value("148.5")[0]=="unmodeled",
            "GOI_PAGE_COMPARISON_LOSSY")
    print("OL3C_GOI_MULTISET_OWNER_AND_UNMATCHED_MARK_RETENTION_PASS")


def run(psql):
    goi_checks()
    bundle=psql.query_json(tool.catalog.capture_sql())
    report=tool.catalog.verify(bundle)
    target=lambda name:{"kind":"relation","schema":"public","name":name}
    ops=[{"id":"fixture_read","source":"fixture","target":target("fixture_private_records"),
          "action":"select","representation":False,"write_columns":[],"embeds":[]},
         {"id":"fixture_write","source":"fixture","target":target("fixture_private_records"),
          "action":"insert","representation":True,"write_columns":["note"],"embeds":[]},
         {"id":"fixture_missing","source":"fixture","target":target("fixture_absent"),
          "action":"select","representation":False,"write_columns":[],"embeds":[]}]
    ev={"operations":ops,"alias_operations":[]}
    source_index={"version":1,"purpose":"documented-companion-references-only",
                  "sources":[{"repository":"fictional/client","commit":"a"*40,"path":"fixture.md",
                              "relations":["fixture_private_records","fixture_absent"],"routines":[],"buckets":[]}]}
    details=[r for r in bundle["details"]["relations"] if r["schema"]=="public" and r["name"]=="fixture_private_records"]
    rows=[{"id":o["id"],"category":"DIRECT","target":o["target"],"action":o["action"],
           "representation":o["representation"],"source_write_columns":o["write_columns"],
           "required_privileges":tool.required_privileges(o["action"],o["representation"]),
           "catalog_target_present":i<2,"holds":["ORIGINAL_POLICY_AND_LEGACY_ROW_COMPATIBILITY_REVIEW"] if i<2 else ["RELATION_NOT_CAPTURED"]}
          for i,o in enumerate(ops)]
    binding={"version":1,"purpose":"gate1-retained-private-binding-diagnostic-only","status":"HOLD",
             "installation_authorized":False,"source_manifest_sha256":tool.digest(ev),
             "catalog":{"canonical_sha256":report["bundle_sha256"],"inventory_sha256":report["inventory_sha256"]},
             "operation_bindings":rows,"source_reached_relation_details":details,
             "original_policies":bundle["inventory"]["policies"],
             "retained_artifacts":{"explicit_table_evidence_references":{"fixture_private_records":[{"artifact":"fictional","json_pointer":"/0"}]}}}
    result=tool.object_review(bundle,binding,ev,source_index)
    entries={tuple(x["key"]):x for x in result["objects"]}
    key=("relation","public","fixture_private_records")
    selected=entries[key]
    require(len(selected["historical_operations"])==2 and selected["candidate_privilege_leads"]==["INSERT","SELECT"]
            and len(selected["historical_holds"])==1 and selected["legacy_owner_evidence_references"]
            and selected["owner_compatibility_review"]=="HOLD_NOT_INFERRED","GROUPED_POLICY_OR_EVIDENCE_LOST")
    require(len(entries)==len(bundle["details"]["relations"])+len(bundle["details"]["routines"])+len(bundle["inventory"]["storage_buckets"])
            and result["summary"]["historical_operations"]==3 and result["summary"]["source_reached_objects"]==1
            and len(result["missing_or_held_source_targets"])==1
            and all(x["scope_approved"] is False and x["classification_decision"] is None for x in entries.values()),
            "GROUPED_SCOPE_LOST_OR_APPROVED")
    for field in ("digest","policy","operation","presence","detail"):
        changed=deepcopy(binding)
        if field=="digest":changed["catalog"]["canonical_sha256"]="0"*64
        if field=="policy":changed["original_policies"].pop()
        if field=="operation":changed["operation_bindings"][0]["action"]="delete"
        if field=="presence":changed["operation_bindings"][0]["catalog_target_present"]=False
        if field=="detail":changed["source_reached_relation_details"]=[]
        rejects(lambda:tool.object_review(bundle,changed,ev,source_index))
    print("OL3C_GROUPED_ACTUAL_FIXTURE_CATALOG_EVIDENCE_AND_INDEPENDENT_HOLDS_PASS")


if __name__=="__main__":
    try:
        require(len(sys.argv)>2 and sys.argv[1]=="--psql","PSQL_COMMAND_REQUIRED")
        run(fixture.Psql(sys.argv[2:]))
    except fixture.RehearsalFailure as error:
        print("OL3C_GROUPED_REVIEW_FIXTURE_FAILED",str(error))
        sys.exit(1)
    except (OSError,ValueError,TypeError,KeyError):
        print("OL3C_GROUPED_REVIEW_FIXTURE_FAILED; input or transport")
        sys.exit(1)
