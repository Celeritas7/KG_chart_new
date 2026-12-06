#!/usr/bin/env python3
"""Consolidate retained Gate 1 evidence by exact catalog object, not by review count.

No connection, SQL execution, installer, data migration, or authorization change.
Private inputs and outputs remain outside repositories. Historical evidence is
never overwritten. A source or catalog match is not an ownership decision.
"""
from collections import Counter, defaultdict
from decimal import Decimal, InvalidOperation
import csv
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("ol3c_catalog", ROOT / "ol3c-exact-catalog-review.py")
catalog = importlib.util.module_from_spec(spec)
spec.loader.exec_module(catalog)
require = catalog.require
digest = catalog.digest
BASELINE = "3ab354bebeb6977ded2e64f53cee1cda83e7e000"
GOI_CSV_BLOB = "bc672c4e2b45302032f0e23fdbdb437361d9ed76"
GOI_CSV_FIELDS = ("id","level","sr_no","raw","kanji","hiragana","meaning","hint",
                  "sentence","supporting_word_1","supporting_word_2","page_no")
GOI_OWNER = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\Z")
ROUTINES = {
    "chinese_study_app_upsert_rating": "p_user_id uuid, p_word_id bigint, p_rating smallint",
    "burmese_merge_song_reviews": "p_rows jsonb",
}
DISPOSITIONS = {
    "op_053": "HISTORICAL_WRITE_HELD_DEVICE_ONLY_CANDIDATE",
    "alias_04": "HISTORICAL_OPTIONAL_LOG_HELD_BEFORE_MUTATION",
    "op_073": "MISSING_OPTIONAL_CATEGORY_READ_FALLBACK",
    "alias_01": "LEGACY_GOI_ROUTE_ABSENT_NO_SUBSTITUTION",
    "alias_02": "LEGACY_GOI_ROUTE_ABSENT_NO_SUBSTITUTION",
    "alias_03": "LEGACY_GOI_ROUTE_ABSENT_NO_SUBSTITUTION",
    "op_005": "ORIGINAL_ROW_METADATA_REVIEW_REMAINS",
    "op_111": "ACTUAL_ANIME_CALLER_FIELDS_BOUNDED_POLICY_REVIEW_REMAINS",
    "op_142": "COUNTED_COLLECTION_CANDIDATE_READ",
    "op_143": "COUNTED_OWNER_MARKING_CANDIDATE_READ_PRESERVE_LEGACY_SCALAR",
    "op_147": "STANDARD_MARKING_UPSERT_HELD_LEGACY_VALUE_EXCLUDED",
    "op_148": "STANDARD_ZERO_DELETE_HELD_LEGACY_VALUE_EXCLUDED",
}
NO_ACTIVE_GRANT_INFERENCE = {"op_053", "alias_04", "op_073", "alias_01", "alias_02", "alias_03"}


def required_privileges(action, representation):
    result = {"select":{"SELECT"}, "insert":{"INSERT"}, "update":{"UPDATE","SELECT"},
              "delete":{"DELETE","SELECT"}, "upsert":{"INSERT","UPDATE","SELECT"},
              "call":{"EXECUTE"}}[action].copy()
    if representation:
        result.add("SELECT")
    return sorted(result)


def object_review(bundle, binding, evidence, source_index):
    report = catalog.verify(bundle)
    require(binding.get("purpose") == "gate1-retained-private-binding-diagnostic-only"
            and binding.get("version") == 1 and binding.get("status") == "HOLD"
            and binding.get("installation_authorized") is False,
            "RETAINED_BINDING_PURPOSE_DIFFERS")
    require(binding["catalog"]["canonical_sha256"] == report["bundle_sha256"]
            and binding["catalog"]["inventory_sha256"] == report["inventory_sha256"]
            and binding["source_manifest_sha256"] == digest(evidence)
            and binding["original_policies"] == bundle["inventory"]["policies"],
            "RETAINED_BINDING_BYTES_DIFFER")
    sheet = catalog.worksheet(bundle, source_index)
    entries = {tuple(x["key"]): x for x in sheet["objects"]}
    require(len(entries) == len(sheet["objects"]), "DUPLICATE_OBJECT")
    details = {(r["schema"], r["name"]): r for r in bundle["details"]["relations"]}
    refs = binding["retained_artifacts"]["explicit_table_evidence_references"]
    require(isinstance(refs, dict), "OWNER_EVIDENCE_REFERENCE_SHAPE")
    for key, entry in entries.items():
        entry["historical_operations"] = []
        entry["candidate_privilege_leads"] = []
        entry["historical_holds"] = []
        entry["legacy_owner_evidence_references"] = (
            refs.get(key[2], []) if key[:2] == ("relation","public") else [])
        entry["owner_compatibility_review"] = "HOLD_NOT_INFERRED"
        entry["exact_correction_review"] = "HOLD_NOT_APPROVED"
        entry["scope_approved"] = False
    operations = [(r["id"],r,"DIRECT") for r in evidence["operations"]]
    operations += [("alias_%02d"%(i+1),r,"ALIAS") for i,r in enumerate(evidence["alias_operations"])]
    retained = binding["operation_bindings"]
    require(len(operations) == len(retained), "OPERATION_SCOPE_DIFFERS")
    indexed = {r["id"]:r for r in retained}
    require(len(indexed) == len(retained) and set(indexed) == {r[0] for r in operations},
            "OPERATION_IDS_DIFFER")
    seen_relations, missing, routines_unresolved = set(), [], []
    active_groups, reached_groups = set(), set()
    for oid, original, category in operations:
        row = indexed[oid]
        require(row["category"] == category and row["target"] == original["target"]
                and row["action"] == original["action"]
                and row["representation"] is original["representation"]
                and row["source_write_columns"] == original["write_columns"]
                and row["required_privileges"] == required_privileges(original["action"],original["representation"])
                and isinstance(row["holds"],list) and all(isinstance(h,str) for h in row["holds"]),
                "RETAINED_OPERATION_DIFFERS")
        target = original["target"]
        if target["kind"] == "relation":
            key = ("relation",target["schema"],target["name"])
            present = key in entries
            require(row["catalog_target_present"] is present, "RETAINED_TARGET_PRESENCE_DIFFERS")
            if present:
                seen_relations.add(key[1:])
        else:
            candidates = [k for k in entries if k[:3] == ("routine",target["schema"],target["name"])]
            require(row["catalog_target_present"] is bool(candidates), "RETAINED_ROUTINE_PRESENCE_DIFFERS")
            args = target.get("args")
            if args is None:
                args = ROUTINES.get(target["name"])
            matches = [k for k in candidates if k[3] == args]
            if len(matches) != 1:
                routines_unresolved.append({"id":oid,"target":target,"candidates":[list(k) for k in candidates]})
                continue
            key, present = matches[0], True
        disposition = DISPOSITIONS.get(oid, "SOURCE_CONTRACT_REVIEW_REQUIRED")
        if original.get("source") == "weekly":
            disposition = "DORMANT_SOURCE_DO_NOT_ACTIVATE"
        item = {"id":oid,"category":category,"action":row["action"],
                "disposition":disposition,"required_privileges":row["required_privileges"]}
        if not present:
            missing.append({**item,"target":target})
            continue
        reached_groups.add(key)
        entry = entries[key]
        entry["historical_operations"].append(item)
        entry["historical_holds"] = sorted(set(entry["historical_holds"]) | set(row["holds"]))
        if oid not in NO_ACTIVE_GRANT_INFERENCE and original.get("source") != "weekly":
            active_groups.add(key)
            entry["candidate_privilege_leads"] = sorted(set(entry["candidate_privilege_leads"]) |
                                                       set(row["required_privileges"]))
        # Preserve embedded reads as independent dependencies, not automatic grants.
        for embed in original.get("embeds",[]):
            child = ("relation",embed["schema"],embed["name"])
            if child in entries:
                entries[child].setdefault("embedded_read_leads",[]).append(oid)
            else:
                missing.append({"id":oid,"category":"EMBED","target":embed,"disposition":"JOIN_TARGET_HELD"})
    captured = {(r["schema"],r["name"]):r for r in binding["source_reached_relation_details"]}
    require(len(captured) == len(binding["source_reached_relation_details"])
            and set(captured) == seen_relations
            and all(captured[k] == details[k] for k in captured),
            "RETAINED_RELATION_DETAILS_DIFFER")
    inv = bundle["inventory"]
    approved_buckets = {"audio","mechanisms-book-animations","mechanisms-book-diagrams","vocabulary-assets"}
    for key,entry in entries.items():
        if key[0] == "relation":
            k = key[1:]
            kind = details[k]["kind"]
            entry["owned_sequences"] = [s for s in inv["sequence_dependencies"]
                                        if (s["table_schema"],s["table_name"]) == k]
            entry["view_dependency_leads"] = [v for v in inv["view_dependencies"]
                                              if (v["schema"],v["view_name"]) == k]
            if k == ("public","burmese_app_words"):
                entry["handling_review"] = "REVIEW_EXACT_PUBLIC_SNAPSHOT_AND_TRUSTED_EDIT_CONTRACT"
            elif key[2].startswith("kg_"):
                entry["handling_review"] = "KG_NAME_LEAD_PRESERVE_DEDICATED_BOUNDARY_REVIEW"
            elif key[1] == "storage":
                entry["handling_review"] = "STORAGE_METADATA_AND_SERVICE_PATH_REVIEW"
            else:
                entry["handling_review"] = {
                    "r":"ORDINARY_TABLE_POLICY_AND_ORIGINAL_ROW_OWNER_REVIEW",
                    "p":"PARTITION_DEPENDENCY_REVIEW","f":"FOREIGN_RELATION_REVIEW",
                    "v":"VIEW_OWNER_AND_DEPENDENCY_REVIEW","m":"MATERIALIZED_DELIVERY_REVIEW",
                    "S":"SEQUENCE_GENERATION_AND_DIRECT_ACCESS_REVIEW"}[kind]
        elif key[0] == "routine":
            entry["handling_review"] = "EXACT_ROUTINE_BODY_AND_SERVICE_CALL_REVIEW"
        else:
            entry["handling_review"] = ("APPROVED_REFERENCE_BYTE_DELIVERY_CONDITIONAL_METADATA_REVIEW"
                                         if key[1] in approved_buckets else "UNCLASSIFIED_BUCKET_REVIEW")
        if key not in reached_groups:
            entry["coverage_note"] = "NOT_DIRECTLY_REACHED_DO_NOT_EXCLUDE_OR_CLASSIFY"
        entry["classification_decision"] = None
    sheet.update(purpose="gate1-retained-object-reconciliation-only",
                 historical_binding_sha256=digest(binding),
                 source_manifest_sha256=digest(evidence),
                 installation_authorized=False, merge_authorized=False,
                 trusted_identity_decision={"status":"SINGLE_EXISTING_OWNER_PREVIOUSLY_CONFIRMED",
                    "legacy_record_owner_mapping":"HOLD","current_server_session":"HOLD"},
                 missing_or_held_source_targets=missing,
                 unresolved_routine_targets=routines_unresolved,
                 retained_artifact_references=binding["retained_artifacts"],
                 summary={"catalog_objects":len(entries),"historical_operations":len(operations),
                          "source_reached_objects":len(reached_groups),
                          "source_reached_relations":len(seen_relations),
                          "candidate_privilege_lead_objects":len(active_groups),
                          "original_policy_owner_reviews_grouped_by_object":sum(
                              key[0]=="relation" and bool(e["historical_operations"])
                              for key,e in entries.items()),
                          "missing_or_held_targets":len(missing),
                          "unresolved_routine_targets":len(routines_unresolved),
                          "scope_approved_objects":0})
    return sheet


def parse_original_csv(raw):
    reader = csv.DictReader(io.StringIO(raw.decode("utf-8-sig"),newline=""),strict=True)
    require(tuple(reader.fieldnames or ()) == GOI_CSV_FIELDS,"GOI_SOURCE_COLUMNS_DIFFER")
    rows = list(reader)
    require(rows and all(set(r) == set(GOI_CSV_FIELDS) and all(isinstance(v,str) for v in r.values())
                         for r in rows),"GOI_SOURCE_ROW_SHAPE_DIFFERS")
    require(all(r["id"] for r in rows) and len({r["id"] for r in rows}) == len(rows),
            "GOI_SOURCE_IDENTITY_DIFFERS")
    return rows


def page_value(v):
    if v is None or v == "":
        return ["blank", None]
    # The original CSV stores integral pages as e.g. 148.0. This is the only
    # numeric normalization; kanji/readings/meanings are never normalized.
    try:
        n = Decimal(str(v))
        if n.is_finite() and n >= 0 and n == n.to_integral_value():
            return ["integer", str(int(n))]
    except (InvalidOperation,ValueError,OverflowError):
        pass
    return ["unmodeled", v]


def comparison_fields(row, source):
    conflicts = []
    def text_value(key):
        if key not in row:
            return ["missing"]
        v = row[key]
        require(v is None or isinstance(v,str),"GOI_TEXT_FIELD_UNSUPPORTED")
        return ["text", v or ""]
    def pick(first, second):
        a,b = text_value(first),text_value(second)
        if len(a)==2 and len(b)==2 and a[1] and b[1] and a!=b:
            conflicts.append(first+":"+second)
        if len(a)==2 and a[1]:
            return a
        if len(b)==2 and b[1]:
            return b
        return ["text",""] if len(a)==2 or len(b)==2 else ["missing"]
    result = {k:text_value(k) for k in ("level","hiragana","raw","hint")}
    result["page_no"] = page_value(row["page_no"]) if "page_no" in row else ["missing"]
    if source:
        result.update(meaning=text_value("meaning"),before=text_value("supporting_word_1"),
                      after=text_value("supporting_word_2"),sentence=text_value("sentence"))
    else:
        result.update(meaning=pick("meaning_en","meaning"),before=pick("example_before","supporting_word_1"),
                      after=pick("example_after","supporting_word_2"),sentence=text_value("full_sentence"))
    return result,conflicts


def compare_goi(original, backup, markings, approved_owner):
    require(isinstance(approved_owner,str) and GOI_OWNER.fullmatch(approved_owner),
            "GOI_RETAINED_OWNER_IDENTITY_REQUIRED")
    core = ("level","hiragana","meaning","page_no")
    extended = core+("raw","hint","sentence","before","after")
    left,right,marks = defaultdict(list),defaultdict(list),defaultdict(list)
    ids = set()
    for i,r in enumerate(original):
        left[r["kanji"]].append((i,r["id"],*comparison_fields(r,True)))
    for i,r in enumerate(backup):
        require(r["kanji"] is None or isinstance(r["kanji"],str),"GOI_BACKUP_KEY_UNSUPPORTED")
        ident = r["id"]
        require(type(ident) is int or isinstance(ident,str) and ident,"GOI_BACKUP_ID_UNSUPPORTED")
        require(str(ident) not in ids,"GOI_BACKUP_DUPLICATE_ID")
        ids.add(str(ident))
        right[r["kanji"]].append((i,ident,*comparison_fields(r,False)))
    mark_keys = Counter()
    owner_count, invalid_marks = 0,0
    for i,r in enumerate(markings):
        require(isinstance(r["user_id"],str) and isinstance(r["kanji"],str),"GOI_MARK_KEY_UNSUPPORTED")
        mark_keys[(r["user_id"],r["kanji"])] += 1
        owner = r["user_id"] == approved_owner
        owner_count += int(owner)
        valid = type(r["marking"]) is int and 0 <= r["marking"] <= 5
        invalid_marks += int(not valid)
        # Refer to every original row by its retained index and digest. No
        # deletion, deduplication, owner rebinding, or mark normalization.
        marks[r["kanji"]].append({"index":i,"owner_matches":owner,"valid_scale":valid,
                                   "explicit_zero":type(r["marking"]) is int and r["marking"]==0,
                                   "row_sha256":digest(r)})
    def project(group,fields):
        return Counter(digest({k:item[2][k] for k in fields}) for item in group)
    groups=[]
    for key in sorted(set(left)|set(right)|set(marks),key=lambda k:(k is not None,k or "")):
        a,b=left[key],right[key]
        conflicts=sorted({v for item in b for v in item[3]})
        eq_core=bool(a and b) and project(a,core)==project(b,core)
        eq_extended=bool(a and b) and project(a,extended)==project(b,extended)
        differing=[f for f in extended if project(a,(f,))!=project(b,(f,))]
        groups.append({"kanji":key,"source_rows":[{"index":x[0],"id":x[1]} for x in a],
                       "backup_rows":[{"index":x[0],"id":x[1]} for x in b],"mark_rows":marks[key],
                       "core_multiset_equal":eq_core,"extended_multiset_equal":eq_extended,
                       "differing_field_multisets":differing,"conflicting_aliases":conflicts,
                       "mapping_approved":False})
    return {"status":"HOLD","route_switch_authorized":False,"shared_semantics_verified":False,
            "core_fields":list(core),"extended_fields":list(extended),
            "comparison_notes":["Exact kanji keys and row multiplicity retained; no ID-based matching.",
                "Empty text follows the page fallback only; raw source and archive rows are unchanged.",
                "CSV sentence vs full_sentence is a comparison lead, not an approved schema mapping.",
                "GOI upserts explicit zero; Japanese Study deletes on zero. Neither operation is substituted.",
                "Owner comparison is against the previously confirmed locally supplied UID, not a current session proof."],
            "counts":{"source_rows":len(original),"backup_rows":len(backup),
                      "source_distinct_keys":sum(bool(v) for v in left.values()),
                      "backup_distinct_keys":sum(bool(v) for v in right.values()),
                      "mark_rows":len(markings),"approved_owner_mark_rows":owner_count,
                      "duplicate_mark_keys":sum(n-1 for n in mark_keys.values() if n>1),
                      "invalid_mark_scale_rows":invalid_marks,
                      "marks_without_source_key":sum(len(g["mark_rows"]) for g in groups if not g["source_rows"]),
                      "marks_without_backup_key":sum(len(g["mark_rows"]) for g in groups if not g["backup_rows"]),
                      "core_equal_groups":sum(g["core_multiset_equal"] for g in groups),
                      "extended_equal_groups":sum(g["extended_multiset_equal"] for g in groups),
                      "alias_conflict_groups":sum(bool(g["conflicting_aliases"]) for g in groups)},
            "groups":groups}


def bound_goi(bundle,raw,evidence):
    expected_blob = hashlib.sha1(b"blob "+str(len(raw)).encode()+b"\0"+raw).hexdigest()
    require(expected_blob == GOI_CSV_BLOB,"GOI_ORIGINAL_CSV_BYTES_DIFFER")
    catalog.exact(evidence,{"version","purpose","bundle_sha256","approved_owner_uid",
                            "vocabulary_rows","marking_rows","vocabulary_sha256","marking_sha256"})
    require(evidence["version"]==1 and evidence["purpose"]=="retained-goi-semantic-input-only"
            and evidence["bundle_sha256"]==digest(bundle),"GOI_BUNDLE_BINDING_DIFFERS")
    details={(r["schema"],r["name"]):r for r in bundle["details"]["relations"]}
    require(("public","vocabulary") not in details and ("public","user_markings") not in details,
            "GOI_LEGACY_ROUTE_DRIFT")
    for key,table,hashkey in (("vocabulary_rows","japanese_vocabulary","vocabulary_sha256"),
                              ("marking_rows","japanese_user_markings","marking_sha256")):
        detail=details[("public",table)]
        columns={c["name"] for c in detail["columns"]}
        rows=evidence[key]
        require(isinstance(rows,list) and evidence[hashkey]==digest(rows)
                and all(isinstance(r,dict) and set(r)==columns for r in rows),
                "GOI_RETAINED_ROWS_OR_COLUMNS_DIFFER")
    result=compare_goi(parse_original_csv(raw),evidence["vocabulary_rows"],evidence["marking_rows"],
                       evidence["approved_owner_uid"])
    expected={"source_rows":4158,"backup_rows":4159,"source_distinct_keys":3743,
              "backup_distinct_keys":3744,"mark_rows":3753,"approved_owner_mark_rows":3753,
              "duplicate_mark_keys":0,"marks_without_backup_key":18}
    result["retained_historical_count_match"]={k:result["counts"][k]==v for k,v in expected.items()}
    result["input_archive_provenance_verified"]=False
    result["input_rows_sha256"]={"vocabulary":evidence["vocabulary_sha256"],"marking":evidence["marking_sha256"]}
    return result


def main():
    parser=catalog.dependency.PrivateArgumentParser(description=__doc__)
    for field in ("bundle","binding","output"):
        parser.add_argument("--"+field,required=True,type=Path)
    parser.add_argument("--goi-csv",type=Path)
    parser.add_argument("--goi-evidence",type=Path)
    try:
        args=parser.parse_args()
        read=catalog.dependency.read_json
        bundle,binding=read(args.bundle),read(args.binding)
        require(binding["source_commit"]==BASELINE,"HISTORICAL_SOURCE_PIN_DIFFERS")
        evidence=read(ROOT/"ol3c-reviewed-operation-evidence.json")
        result=object_review(bundle,binding,evidence,read(ROOT/"ol3c-reviewed-app-dependencies.json"))
        result["source_delta_references"]={name:digest(read(ROOT/name)) for name in
            ("ol3c-gate1-exception-delta.json","ol3c-gate1-japanese-collection-delta.json",
             "ol3c-gate1-marking-preservation-delta.json")}
        require(bool(args.goi_csv)==bool(args.goi_evidence),"GOI_INPUT_PAIR_REQUIRED")
        result["goi"]=(bound_goi(bundle,args.goi_csv.read_bytes(),read(args.goi_evidence))
                       if args.goi_csv else {"status":"HOLD_RETAINED_ROW_INPUT_REQUIRED"})
        catalog.bound.write_private_sql(args.output,json.dumps(result,ensure_ascii=False,indent=2,allow_nan=False)+"\n")
        print(json.dumps({"status":"OL3C_GROUPED_OBJECT_RECONCILIATION_HOLD",
             **result["summary"],"goi_input_bound":bool(args.goi_csv),
             "legacy_ownership_semantics_verified":False,"installation_authorized":False,
             "merge_authorized":False,"database_connected":False,"sql_executed":False}))
        return 0
    except (OSError,ValueError,TypeError,KeyError,AttributeError,RecursionError,StopIteration,csv.Error):
        print("OL3C_GROUPED_REVIEW_INPUT_HELD; authorization=HOLD")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
