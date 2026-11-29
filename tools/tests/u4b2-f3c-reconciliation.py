#!/usr/bin/env python3
"""F3C: historical identity and evidence reconciliation; disposable CI only."""
import json
import runpy
from pathlib import Path

root = Path(__file__).parent
b = runpy.run_path(str(root / "u4b2-f3b-learner-lifecycle.py"))
a = b["a"]
query, value, denied, start, ready, wait_blocked, finish, clean = (
    b[k] for k in ("query","value","denied","start","ready","wait_blocked","finish","clean"))
ADMIN, IDENTITY, UID, EMAIL, P, U, E, AUDIT, SCOPE, EMPTY = (
    b[k] for k in ("ADMIN","IDENTITY","UID","EMAIL","P","U","E","AUDIT","SCOPE","EMPTY"))
PRIVATE = "kg_u4b2b_test_private."
C = PRIVATE + "f3c_reconciliations"
H = PRIVATE + "f3c_held_sessions"
Q = "public.kg_chart_quiz_sessions"
ANS = "public.kg_chart_quiz_answers"
PREF = "public.kg_chart_user_prefs"
PR = PRIVATE + "f2d3d3_pref_receipts"
PV = PRIVATE + "f2d3d3_pref_versions"
CR = PRIVATE + "f2c_receipts"
CV = PRIVATE + "f2c_versions"
CE = PRIVATE + "f2e2b_completion_events"
G = a["GATE"]
L = b["L"]
REVIEW = "public.kg_chart_f3c_review_history"
ADOPT = "public.kg_chart_f3c_reconcile_history"
PROOF = "public.kg_chart_f3c_historical_receipt"
RECOVERY = a["recovery"]


def uid(n):
    return f"999f3c00-0000-4000-8000-{n:012d}"


def email(n):
    return "f3c-" + {1:"legacy",2:"no-profile",3:"orphan",4:"conflict",5:"race"}[n] + "@example.invalid"


def who(owner):
    return IDENTITY.replace(UID, owner)


def lit(x):
    if x is None:
        return "NULL"
    return "'" + str(x).replace("'", "''") + "'"


def j(x):
    return lit(json.dumps(x, ensure_ascii=False, separators=(",",":"))) + "::jsonb"


def review_sql(owner, address):
    return f"SELECT {REVIEW}('{owner}','{address}');"


def review(owner, address, prefix=ADMIN):
    return json.loads(value(prefix+review_sql(owner,address)))


def adopt(owner,address,manifest,grants=SCOPE,floor=None,evidence="fixture:reviewed-original-owner-001"):
    floor = manifest["observed_revision_floor"] if floor is None else floor
    return f"SELECT {ADOPT}('{owner}','{address}','{manifest['digest']}',{lit(evidence)},{floor},{grants});"


def rev(address):
    return int(value(f"SELECT revision FROM {P} WHERE email='{address}';"))


def snapshot(owner):
    return json.loads(value(who(owner)+"SELECT public.kg_chart_u3_my_access_snapshot();"))


def proof(owner,current,capture,kind,event,request):
    return f"SELECT {PROOF}('{owner}',{current},{capture},'{kind}','{event}',{j(request)});"


def fingerprint():
    base = b["fingerprint"]()
    tables = (C,H,PRIVATE+"f2d3b2_colour_receipts",PRIVATE+"f2d3c_mcq_receipts",
              PRIVATE+"f2d3e2_admin_events",PRIVATE+"f2d3e2_bypass_version")
    fields = ", ".join(f"'{t}',(SELECT md5(coalesce(jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text)::text,'[]')) FROM {t} x)" for t in tables)
    base.update(json.loads(value(f"SELECT jsonb_build_object({fields});")))
    return base


def history_only():
    omit = {U,P,AUDIT,E,L,b["A"],b["ANCHOR"],C,H,G,
            "auth.users","public.kg_chart_access_languages","public.kg_chart_access_topics","public.kg_chart_access_features"}
    return {k:v for k,v in fingerprint().items() if k not in omit}


def new_draft(owner,number):
    d = a["quiz_draft"]()
    d["ownerId"] = owner
    d["id"] = a["b"]["sid"](number)
    d["session"].update(id=d["id"],user_id=owner)
    for i,item in enumerate(d["answers"]):
        item.update(id=a["b"]["aid"](number+i),session_id=d["id"])
    return d


def actual_partial(owner):
    d = new_draft(owner,93600)
    s, item = d["session"],d["answers"][0]
    # Model the old partial using the original exact sealed F1 record,
    # without synthesizing the missing answer or a receipt.
    query(who(owner)+f"""INSERT INTO {Q}
      (id,user_id,language_code,topic_id,quiz_type,total_questions,correct_answers,difficulty,created_at,completed_at)
      VALUES({lit(s['id'])},{lit(owner)},{lit(s['language_code'])},{lit(s['topic_id'])},{lit(s['quiz_type'])},
      {s['total_questions']},{s['correct_answers']},{s['difficulty']},{lit(s['created_at'])},{lit(s['completed_at'])});
      INSERT INTO {ANS}(id,session_id,vocabulary_id,sentence_id,selected_vocabulary_id,is_correct,answer_text,answered_at)
      VALUES({lit(item['id'])},{lit(s['id'])},{lit(item['vocabulary_id'])},{lit(item['sentence_id'])},
      {lit(item['selected_vocabulary_id'])},{str(item['is_correct']).lower()},{lit(item['answer_text'])},{lit(item['answered_at'])});""")
    return d


def review_guards():
    signatures = (
        REVIEW+"(uuid,text)",ADOPT+"(uuid,text,text,text,bigint,text[],jsonb,text[])",
        PROOF+"(uuid,bigint,bigint,text,uuid,jsonb)")
    for role in ("anon","authenticated","service_role"):
        for sig in signatures:
            assert value(f"SELECT has_function_privilege('{role}','{sig}','EXECUTE');") == ("t" if role=="authenticated" else "f")
        for t in (C,H):
            assert value(f"SELECT has_table_privilege('{role}','{t}','SELECT,INSERT,UPDATE,DELETE,TRUNCATE');")=="f"
        assert value(f"SELECT has_function_privilege('{role}','public.kg_chart_f3c_enroll_internal(uuid,text,text[],jsonb,text[])','EXECUTE');")=="f"
    before=fingerprint()
    denied(who(uid(1))+review_sql(uid(1),email(1)),"42501")
    denied(who(uid(1)).replace("'no'","'yes'")+review_sql(uid(1),email(1)),"42501")
    denied(ADMIN+review_sql(uid(1),email(2)),"42501")
    denied(ADMIN+review_sql(uid(1),email(1).upper()),"22023")
    denied(ADMIN+review_sql(uid(3),email(3)),"42501")
    denied(ADMIN+review_sql(a["uid"](1),a["email"](1)),"23505")
    denied(ADMIN+"BEGIN ISOLATION LEVEL REPEATABLE READ;"+review_sql(uid(1),email(1))+"COMMIT;","40001")
    conflict=review(uid(4),email(4))
    assert "conflicting_uid_email_ticket" in conflict["blockers"],conflict
    denied(ADMIN+adopt(uid(4),email(4),conflict),"42501")
    denied(ADMIN+f"SELECT public.kg_chart_f3a_enroll_restricted('{uid(3)}','{email(3)}',{SCOPE});","42501")
    # The manifest is deterministic and does not disclose raw historical rows.
    m=review(uid(1),email(1))
    assert m==review(uid(1),email(1),ADMIN+"SET TIME ZONE 'Asia/Tokyo';")
    assert m["prior_revision"]==7 and m["observed_revision_floor"]==9
    assert not m["blockers"] and set(m["sources"]["access_audit"])=={"count","digest"}
    assert fingerprint()==before
    print("F3C_REVIEW_AUTH_EXACT_IDENTITY_CONFLICT_ORPHAN_FLOOR_READ_ONLY_PASS",flush=True)


def legacy_adoption():
    owner,address=uid(1),email(1)
    assert snapshot(owner)["mode"]=="legacy"
    partial=actual_partial(owner)
    query(who(owner)+f"INSERT INTO {PREF}(user_id,audio_voice) VALUES('{owner}','m');")
    m=review(owner,address)
    assert m["partial_quiz_count"]==1 and m["observed_revision_floor"]==9
    old_rows=history_only()
    prior_audit=value(f"SELECT to_jsonb(a) FROM {AUDIT} a WHERE email='{address}' AND revision=9;")
    before=fingerprint()
    denied(who(owner)+adopt(owner,address,m),"42501")
    denied(ADMIN+adopt(owner,address,m,floor=8),"40001")
    denied(ADMIN+adopt(owner,address,m,evidence=""),"22023")
    denied(ADMIN+adopt(owner,address,m,"ARRAY['bad-lang'],'[]'::jsonb,ARRAY['chart']"),"P0001")
    query(ADMIN+"BEGIN;"+adopt(owner,address,m)+"ROLLBACK;")
    assert fingerprint()==before
    result=json.loads(value(ADMIN+adopt(owner,address,m)))
    assert result["revision"]==10 and result["prior_revision"]==7 and result["revision_floor"]==9
    assert result["partial_quiz_count"]==1 and result["owner_id"]==owner
    assert snapshot(owner)["mode"]=="restricted" and snapshot(owner)["revision"]==10
    assert value(f"SELECT to_jsonb(a) FROM {AUDIT} a WHERE email='{address}' AND revision=9;")==prior_audit
    assert history_only()==old_rows
    assert value(f"SELECT count(*) FROM {H} WHERE owner_id='{owner}' AND session_id='{partial['id']}' AND expected_answers=2 AND observed_answers=1;")=="1"
    denied(who(owner)+RECOVERY["call"](partial,7),"40001")
    denied(who(owner)+RECOVERY["call"](partial,10),"42501")
    assert history_only()==old_rows
    denied(f"DELETE FROM {Q} WHERE id='{partial['id']}';","42501")
    denied(f"DELETE FROM {H} WHERE owner_id='{owner}';","42501")
    denied(ADMIN+adopt(owner,address,m),"23505")
    new=new_draft(owner,93700)
    query(who(owner)+RECOVERY["call"](new,10))
    RECOVERY["verify"](new)
    # Missing-profile legacy compatibility transitions atomically, with a
    # conservative revision floor and explicitly empty grants.
    owner,address=uid(2),email(2)
    assert snapshot(owner)["mode"]=="legacy" and snapshot(owner)["revision"]==0
    m=review(owner,address)
    assert m["prior_revision"]==0 and m["prior_mode"]=="legacy_without_profile"
    result=json.loads(value(ADMIN+adopt(owner,address,m,EMPTY)))
    assert result["revision"]==2 and snapshot(owner)["languages"]==[]
    assert value(who(owner)+"SELECT public.kg_chart_is_allowed() AND NOT public.kg_chart_u3b2_is_legacy();")=="t"
    print("F3C_LEGACY_AND_MISSING_PROFILE_ATOMIC_ADOPTION_REVISION_PARTIAL_HOLD_NEW_WRITE_PASS",flush=True)


def existing_restricted_and_receipts():
    # A real existing historical operator (not F3A-created) with earlier
    # receipt families. Generate a genuine preference event before adoption.
    old_rev=rev(EMAIL)
    ver=int(value(f"SELECT version FROM {PV} WHERE owner_id='{UID}';"))
    event="999f3c00-0000-4000-9000-000000000010"
    patch={"audio_muted":True}
    request={"expected_version":ver,"patch":patch}
    rpc=f"SELECT public.kg_chart_f2_patch_preferences({old_rev},'{UID}','{event}',{ver},{j(patch)});"
    saved=json.loads(value(IDENTITY+rpc))
    assert saved["event_version"]==ver+1
    prior_pref=value(f"SELECT to_jsonb(x) FROM {PR} x WHERE event_id='{event}';")
    # Earlier F2E2b real completion evidence, with exact original payload.
    complete=json.loads(value(f"""SELECT jsonb_build_object('id',e.event_id,'revision',e.permission_revision,'request',
      jsonb_build_object('expected_version',c.request->'expected_version','language_code',c.request->'language_code',
      'topic_id',c.request->'target','reset_at',e.reset_at,'evidence_at',e.evidence_at))
      FROM {CE} e JOIN {CR} c ON c.owner_id=e.owner_id AND c.event_id=e.event_id
      WHERE e.owner_id='{UID}' AND c.request->>'language_code'='my' AND c.request->>'target'='food'
      ORDER BY e.evidence_at DESC LIMIT 1;"""))
    m=review(UID,EMAIL)
    assert m["prior_mode"]=="restricted" and m["prior_revision"]==old_rev and not m["blockers"],m["blockers"]
    old=history_only()
    # Retain existing restricted content authorization with explicit full grant selection.
    result=json.loads(value(ADMIN+adopt(UID,EMAIL,m,SCOPE)))
    current=result["revision"]
    assert current>old_rev and history_only()==old
    assert value(f"SELECT to_jsonb(x) FROM {PR} x WHERE event_id='{event}';")==prior_pref
    assert snapshot(UID)["revision"]==current
    before=fingerprint()
    def lookup(kind,eid,capture,req,owner=UID,r=current,identity=IDENTITY):
        return json.loads(value(identity+proof(owner,r,capture,kind,eid,req)))
    p=lookup("preference",event,old_rev,request)
    assert p["status"]=="matched" and p["historical_only"] is True and p["event_version"]==ver+1
    assert "current_version" not in p and "patch" not in p
    assert lookup("preference",event,old_rev,{"expected_version":ver,"patch":{"audio_muted":False}})["status"]=="held_unverified"
    assert lookup("preference",event,old_rev-1,request)["status"]=="held_unverified"
    assert lookup("quiz",event,old_rev,{})["status"]=="held_unverified"
    assert lookup("rating",event,old_rev,{})["status"]=="held_unverified"
    assert lookup("flag",event,old_rev,{})["status"]=="held_unverified"
    q=lookup("completion",complete["id"],complete["revision"],complete["request"])
    assert q["status"]=="matched" and q["historical_only"] is True,q
    bad=dict(complete["request"],expected_version=complete["request"]["expected_version"]+1)
    assert lookup("completion",complete["id"],complete["revision"],bad)["status"]=="held_unverified"
    denied(IDENTITY+rpc,"40001")
    denied(IDENTITY+proof(uid(1),current,old_rev,"preference",event,request),"42501")
    foreign=lookup("preference",event,old_rev,request,owner=uid(1),r=rev(email(1)),identity=who(uid(1))) if old_rev<rev(email(1)) else None
    if foreign is not None:
        assert foreign["status"]=="held_unverified"
    assert fingerprint()==before
    # Receipt/version retention covers both old and new evidence. No live
    # account or permission changes; only the fictional managed UID.
    for stmt in (
        f"DELETE FROM {PR} WHERE event_id='{event}';",
        f"UPDATE {PR} SET permission_revision={current} WHERE event_id='{event}';",
        f"DELETE FROM {PV} WHERE owner_id='{UID}';",
        f"UPDATE {PV} SET version=1 WHERE owner_id='{UID}';",
        f"DELETE FROM {CR} WHERE owner_id='{UID}';",
        f"DELETE FROM {CE} WHERE owner_id='{UID}';",
        f"DELETE FROM {C} WHERE owner_id='{UID}';",
        f"TRUNCATE {PR};",f"TRUNCATE {H};",
    ):
        denied(stmt,"42501")
    assert fingerprint()==before
    # Disable/revoke and restore through F3B without deleting old receipts.
    lifecycle="public.kg_chart_f3b_learner_lifecycle"
    query(ADMIN+f"SELECT {lifecycle}('{UID}','{EMAIL}',{current},'revoked');")
    denied(IDENTITY+proof(UID,current+1,old_rev,"preference",event,request),"42501")
    query(ADMIN+f"SELECT {lifecycle}('{UID}','{EMAIL}',{current+1},'active',{SCOPE});")
    assert rev(EMAIL)==current+2 and history_only()==old
    assert lookup("preference",event,old_rev,request,r=current+2)["status"]=="matched"
    # Original event cannot acquire a fabricated new permission revision.
    denied(IDENTITY+rpc.replace(f"({old_rev},",f"({current+2},"),"40001")
    print("F3C_EXISTING_RESTRICTED_EXACT_HISTORICAL_RECEIPTS_RETENTION_REVOCATION_REGRANT_PASS",flush=True)


def races():
    owner,address=uid(5),email(5)
    m=review(owner,address)
    # Writer first: stale exact manifest cannot be committed.
    holder=waiter=None
    try:
        holder=start("f3c_legacy_writer",who(owner)+"BEGIN;"+
                     f"INSERT INTO {PREF}(user_id,audio_voice) VALUES('{owner}','m');SELECT 'f2_ready';",hold=True)
        ready(holder)
        waiter=start("f3c_stale_review",ADMIN+"BEGIN;"+adopt(owner,address,m)+"COMMIT;")
        wait_blocked("f3c_stale_review","f3c_legacy_writer")
        finish(holder,"COMMIT;")
        finish(waiter,state="40001")
        assert snapshot(owner)["mode"]=="legacy"
    finally:
        clean(waiter,holder)
    m=review(owner,address)
    holder=waiter=None
    try:
        holder=start("f3c_adopt_first",ADMIN+"BEGIN;"+adopt(owner,address,m)+"SELECT 'f2_ready';",hold=True)
        ready(holder)
        assert snapshot(owner)["mode"]=="legacy"  # old committed state only
        waiter=start("f3c_late_legacy",who(owner)+"BEGIN;"+
                     f"INSERT INTO {PREF}(user_id,audio_voice) VALUES('{owner}','f') ON CONFLICT(user_id) DO UPDATE SET audio_voice=excluded.audio_voice;COMMIT;")
        wait_blocked("f3c_late_legacy","f3c_adopt_first")
        finish(holder,"COMMIT;")
        finish(waiter,state="42501")
        assert snapshot(owner)["mode"]=="restricted" and snapshot(owner)["revision"]==2
        assert value(f"SELECT audio_voice FROM {PREF} WHERE user_id='{owner}';")=="m"
    finally:
        clean(waiter,holder)
    denied(ADMIN+adopt(owner,address,m),"23505")
    print("F3C_WRITER_FIRST_STALE_REVIEW_ADOPTION_FIRST_LEGACY_FENCE_DUPLICATE_PASS",flush=True)


def main():
    assert value("SELECT current_database();")=="kg_u4b2_fixture"
    review_guards()
    legacy_adoption()
    existing_restricted_and_receipts()
    races()
    # Fresh F3A remains available after F3C for a genuinely new account.
    n=70
    query(f"INSERT INTO auth.users VALUES('{a['uid'](n)}','{a['email'](n)}',now());")
    assert json.loads(value(ADMIN+a["enroll"](n)))["revision"]==2
    assert a["snapshot"](n)["mode"]=="restricted"
    print("F3C_FIXTURE_ONLY_PASS: original records retained; no hosted or offline activation",flush=True)


if __name__=="__main__":
    main()
