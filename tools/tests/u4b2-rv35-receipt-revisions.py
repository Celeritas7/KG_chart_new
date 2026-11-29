#!/usr/bin/env python3
"""RV3-5: before/after exact capture-revision regression, disposable only."""
import copy
import json
import runpy
import subprocess
import sys
from pathlib import Path

root = Path(__file__).parent
c = runpy.run_path(str(root / "u4b2-f3c-reconciliation.py"))
rating = runpy.run_path(str(root / "u4b2-f2c-versioned-progress.py"))
flag = runpy.run_path(str(root / "u4b2-f2d3d1-flag-submission.py"))
timed = runpy.run_path(str(root / "u4b2-f2d3b1-timed-quizzes.py"))
colour = runpy.run_path(str(root / "u4b2-f2d3b2-colour-evidence.py"))
query, value, denied, start, ready, wait_blocked, finish, clean, who, rev = (
    c[k] for k in ("query","value","denied","start","ready","wait_blocked","finish","clean","who","rev"))
ADMIN, PRIVATE, Q, ANSWERS = c["ADMIN"], c["PRIVATE"], c["Q"], c["ANS"]
CAP = PRIVATE+"rv35_captures"
PATH = PRIVATE+"f2e2b_path_evidence"
SENTENCE = "999f3500-0000-4000-b000-000000000001"
GRANTS = """ARRAY['my'],'[{"language_code":"my","topic_id":"food"},{"language_code":"my","topic_id":"colours"}]'::jsonb,ARRAY['chart','quiz.words','quiz.sentences','quiz.typing','quiz.speak','quiz.colours','quiz.say']"""
DRAFTS = json.loads(subprocess.check_output(["node",str(root/"u4b2-f2d3a-recovery-drafts.mjs")],text=True))


def uid(n):
    return f"999f3500-0000-4000-8000-{n:012d}"


def email(n):
    return f"rv35-{n}@example.invalid"


def revision(n):
    return rev(email(n))


def enroll(n):
    query(f"INSERT INTO auth.users(id,email,email_confirmed_at) VALUES('{uid(n)}','{email(n)}',now());")
    result=json.loads(value(ADMIN+f"SELECT public.kg_chart_f3a_enroll_restricted('{uid(n)}','{email(n)}',{GRANTS});"))
    assert result["revision"]==2,result
    return result["revision"]


def transition(n,r,state,grants=GRANTS):
    suffix=","+grants if state=="active" else ""
    return f"SELECT public.kg_chart_f3b_learner_lifecycle('{uid(n)}','{email(n)}',{r},'{state}'{suffix});"


def event(n,i):
    return 99000+100*n+i


def draft(n,i,kind):
    d=copy.deepcopy(DRAFTS[kind])
    d["ownerId"]=uid(n)
    d["id"]=f"999f3500-0000-4000-9000-{event(n,i):012d}"
    d["session"].update(id=d["id"],user_id=uid(n))
    for k,item in enumerate(d["answers"]):
        item.update(id=f"999f3500-0000-4000-a000-{event(n,i)*10+k:012d}",session_id=d["id"])
        if item.get("sentence_id") is not None:
            item["sentence_id"]=SENTENCE
    return d


def quiz_cases(n,offset=0):
    out=[]
    for i,kind in enumerate(("word","sentence","copy"),1):
        d=draft(n,offset+i,kind)
        out.append((kind,d["id"],lambda r,d=d:c["RECOVERY"]["call"](d,r),d))
    for i,kind in enumerate(("typing_copy","typing_recall","speak_lines","speak_paragraph"),4):
        p=timed["payload"](event(n,offset+i),kind,owner=uid(n))
        if kind.startswith("speak_"):
            for answer in p[1]:
                answer["sentence_id"]=SENTENCE
        out.append((kind,p[0]["id"],lambda r,p=p:timed["call"](p,r),p))
    p=colour["payload"](event(n,offset+8),owner=uid(n))
    out.append(("colour",p[0]["id"],lambda r,p=p:colour["call"](p,r),p))
    return out


def cases(n,offset=0,baseline=0):
    e=event(n,offset)
    f=flag["report"](e)
    out=[("rating","rating",rating["eid"](e),lambda r:rating["rate"](e,r,baseline,4),None),
         ("flag","flag",f["id"],lambda r:flag["call"]([f],r,uid(n)),f)]
    out += [(name,"quiz",sid,call,payload) for name,sid,call,payload in quiz_cases(n,offset)]
    return out


def ack(n,call,r):
    return json.loads(value(who(uid(n))+call(r)))


def replay(n,case,r):
    name,kind,e,call,_=case
    result=ack(n,call,r)
    if kind=="rating":
        assert result["event_id"]==e,result
    elif kind=="flag":
        assert result["flag_ids"]==[e] and result["expected_revision"]==r,result
    else:
        assert result["session_id"]==e and result["expected_revision"]==r,result
    return result


def hist():
    return c["history_only"]()


def fingerprint():
    before=c["fingerprint"]()
    before[CAP]=value(f"SELECT md5(coalesce(jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text)::text,'[]')) FROM {CAP} x;")
    return before


def capture(n,kind,e):
    return value(f"SELECT coalesce((SELECT permission_revision::text FROM {CAP} WHERE kind='{kind}' AND owner_id='{uid(n)}' AND event_id='{e}'),'none');")


def count(n,kind=None):
    clause="" if kind is None else f" AND kind='{kind}'"
    return int(value(f"SELECT count(*) FROM {CAP} WHERE owner_id='{uid(n)}'{clause};"))


def old_partial(n):
    # An actual retained historical parent with no answers or original
    # capture proof. Supply the verified owner claim to the real trigger,
    # using fixture-owner role solely to model pre-candidate history.
    d=draft(n,88,"word")
    s=d["session"]
    claims=who(uid(n)).replace("SET ROLE authenticated;","")
    query(claims+f"""INSERT INTO {Q}
      (id,user_id,language_code,topic_id,quiz_type,total_questions,correct_answers,difficulty,created_at,completed_at)
      VALUES('{s['id']}','{uid(n)}','my','food','native_to_image',{s['total_questions']},
        {s['correct_answers']},1,'{s['created_at']}','{s['completed_at']}');""")
    return d


def before():
    # RV3-1 deliberately made the inherited "food" sentence group private.
    # Add an independent fictional mapped group through the real source
    # publication triggers, before any RV3-5 learner is enrolled. Never
    # relax earlier rules, edit old sentences or bypass current admission.
    query(f"""BEGIN;
      INSERT INTO public.kg_chart_sentence_group_topic_map
        (language_code,group_name,topic_id,review_status,reviewed_by,reviewed_at,evidence_sha256)
      VALUES('my','rv35_sentence','food','verified',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',now(),repeat('a',64));
      INSERT INTO public.kg_chart_sentences(id,language_code,group_name,native_text)
      VALUES('{SENTENCE}','my','rv35_sentence','synthetic RV3-5 sentence');
      COMMIT;""")
    # Positive original writes establish real old receipts and evidence.
    # One owner advances through lifecycle; a second remains at the same
    # revision to distinguish known prior evidence from unknown provenance.
    for n in (1,2):
        r=enroll(n)
        ops=cases(n)
        for case in ops:
            replay(n,case,r)
        d=old_partial(n)
        assert value(f"SELECT count(*) FROM {ANSWERS} WHERE session_id='{d['id']}';")=="0"
        saved=hist()
        if n==1:
            query(ADMIN+transition(n,r,"disabled"))
            query(ADMIN+transition(n,r+1,"active"))
            r+=2
            for case in ops:
                denied(who(uid(n))+case[3](r-2),"40001")
                result=replay(n,case,r)
                if case[1]=="rating":
                    assert result["replayed"] is True,result
            assert hist()==saved
            print("RV35_BEFORE_REBASED_RATING_FLAG_ALL_EIGHT_QUIZ_FORMS_REPRODUCED",flush=True)
        else:
            for case in ops:
                replay(n,case,r)
            assert hist()==saved
            print("RV35_BEFORE_SAME_REVISION_HISTORICAL_REPLAY_BASELINE",flush=True)


def privileges():
    for role in ("anon","authenticated","service_role"):
        for privilege in ("SELECT","INSERT","UPDATE","DELETE","TRUNCATE"):
            assert value(f"SELECT has_table_privilege('{role}','{CAP}','{privilege}');")=="f"
        for sig in (
            PRIVATE+"rv35_require_capture(text,uuid,uuid,bigint)",
            PRIVATE+"rv35_quiz_capture(uuid,uuid,bigint,boolean)",
            "public.kg_chart_f2_save_restricted_session(bigint,uuid,text,text,text,int,int,smallint,timestamptz,timestamptz,text)",
            "public.kg_chart_f2e2b_progress_internal(bigint,uuid,bigint,text,text,uuid,text,int,timestamptz,timestamptz,timestamptz)",
            "public.kg_chart_f2e2b_timed_internal(bigint,jsonb,jsonb)"):
            assert value(f"SELECT has_function_privilege('{role}','{sig}','EXECUTE');")=="f",(role,sig)
    for sig in (
        "public.kg_chart_f2_save_progress(bigint,uuid,bigint,text,text,uuid,text,int,timestamptz,timestamptz,timestamptz)",
        "public.kg_chart_f2_submit_flags(bigint,uuid,jsonb)",
        "public.kg_chart_f2_save_recovery_quiz(bigint,jsonb)",
        "public.kg_chart_f2_save_timed_quiz(bigint,jsonb,jsonb)",
        "public.kg_chart_f2_save_colour_quiz(bigint,jsonb,text,jsonb)"):
        for role in ("anon","authenticated","service_role"):
            assert value(f"SELECT has_function_privilege('{role}','{sig}','EXECUTE');")==("t" if role=="authenticated" else "f")


def historical():
    assert value(f"SELECT count(*) FROM {CAP};")=="0"
    old=fingerprint()
    # Only actual earlier F2E2b path evidence provides a known revision.
    # Unknown historical families are held even if the caller happens to
    # supply the same revision; the current profile is never proof.
    known={"word","copy","typing_recall"}
    for n in (1,2):
        r=revision(n)
        for case in cases(n):
            name,kind,e,call,_=case
            if name in known:
                assert value(f"SELECT capture_revision FROM {PATH} WHERE session_id='{e}';")==str(2)
            elif kind=="quiz":
                assert value(f"SELECT count(*) FROM {PATH} WHERE session_id='{e}';")=="0"
            if n==2 and name in known:
                replay(n,case,r)
            else:
                denied(who(uid(n))+call(r),"40001")
            assert capture(n,kind,e)=="none"
        partial=draft(n,88,"word")
        denied(who(uid(n))+c["RECOVERY"]["call"](partial,r),"40001")
        assert value(f"SELECT count(*) FROM {Q} WHERE id='{partial['id']}';")=="1"
        assert value(f"SELECT count(*) FROM {ANSWERS} WHERE session_id='{partial['id']}';")=="0"
        assert capture(n,"quiz",partial["id"])=="none"
    assert fingerprint()==old
    print("RV35_OLD_UNKNOWN_HELD_KNOWN_PATH_REVISION_AND_PARTIAL_HISTORY_PASS",flush=True)


def assert_new(n,ops,r):
    for case in ops:
        first=replay(n,case,r)
        again=replay(n,case,r)
        if case[1]=="rating":
            assert first["replayed"] is False and again==dict(first,replayed=True),again
        else:
            assert first==again,(case[0],first,again)
        assert capture(n,case[1],case[2])==str(r)
    assert count(n)==len(ops)


def new_records():
    n=3
    r=enroll(n)
    ops=cases(n)
    assert_new(n,ops,r)
    identity=who(uid(n))
    # Original payload/owner checks still run, not a revision-only ACK.
    stable=fingerprint()
    e=event(n,0)
    denied(identity+rating["rate"](e,r,0,5),"23505")
    denied(identity+flag["call"]([dict(ops[1][4],notes="changed")],r,uid(n)),"23505")
    for name,_,sid,call,p in ops[2:]:
        changed=copy.deepcopy(p)
        if name in ("word","sentence","copy"):
            changed["answers"][0]["answer_text"]="changed"
            bad=c["RECOVERY"]["call"](changed,r)
        elif name=="colour":
            changed[2][0]["option_ids"].reverse()
            bad=colour["call"](changed,r)
        else:
            changed[0]["time_spent_seconds"]+=1
            bad=timed["call"](changed,r)
        denied(identity+bad,"23505")
    assert fingerprint()==stable

    # Equivalent timestamps and reversed answer order retain exact typed
    # semantics. The sidecar binds revision, not JSON serialization order.
    replay(n,("rating","rating",rating["eid"](e),lambda rr:rating["rate"](e,rr,0,4,"2026-02-01T19:00:00+09:00"),None),r)
    for case in ops[2:]:
        name,_,_,_,payload=case
        if name in ("word","sentence","copy"):
            d=copy.deepcopy(payload);d["answers"].reverse()
            query(identity+c["RECOVERY"]["call"](d,r))
        elif name!="colour":
            d=copy.deepcopy(payload);d[1].reverse()
            query(identity+timed["call"](d,r))
    # Rating deletion retains event and tombstone, including replay of
    # older same-revision value without resetting the current row.
    delete_event=event(n,30)
    first=ack(n,lambda rr:rating["remove"](delete_event,rr,1),r)
    again=ack(n,lambda rr:rating["remove"](delete_event,rr,1),r)
    assert first["event_version"]==2 and again==dict(first,replayed=True)
    assert capture(n,"rating",rating["eid"](delete_event))==str(r)
    assert rating["state"](r,identity=identity)["state"] is None
    old=ack(n,ops[0][3],r)
    assert old["event_version"]==1 and old["current_version"]==2 and old["replayed"] is True
    # Invalid answer rejected after parent insertion rolls back the capture.
    bad=timed["payload"](event(n,50),"typing_copy",owner=uid(n))
    bad[1][0]["selected_vocabulary_id"]=rating["OTHER_WORD"]
    stable=fingerprint()
    denied(identity+timed["call"](bad,r),"22023")
    assert capture(n,"quiz",bad[0]["id"])=="none" and fingerprint()==stable

    # New history is now included in the F3C review manifest, not just in
    # the current profile. No raw payload or receipt contents are exposed.
    manifest=json.loads(value(f"SELECT {PRIVATE}f3c_manifest('{uid(n)}','{email(n)}');"))
    assert manifest["sources"]["receipt_captures"]["count"]==len(ops)+1
    assert set(manifest["sources"]["receipt_captures"])=={"count","digest"}
    assert manifest["observed_revision_floor"]>=r
    for sql in (
        f"UPDATE {CAP} SET permission_revision=permission_revision+1 WHERE owner_id='{uid(n)}';",
        f"DELETE FROM {CAP} WHERE owner_id='{uid(n)}';",
        f"TRUNCATE {CAP};"):
        denied(sql,"42501")
    print("RV35_NEW_EXACT_REPLAY_CANONICAL_PAYLOAD_TOMBSTONE_IMMUTABILITY_AND_ROLLBACK_PASS",flush=True)

    # Administrative grant publication advances permission revision even
    # with the same nonempty allowed scope. No replay can acquire it.
    history=hist()
    query(ADMIN+rating["publish"](r,GRANTS,email(n)))
    assert revision(n)==r+1
    stable=fingerprint()
    for case in ops:
        for rr in (r,r+1):
            denied(identity+case[3](rr),"40001")
    denied(identity+rating["remove"](delete_event,r+1,1),"40001")
    assert fingerprint()==stable and hist()==history
    # An earlier flag sorted AFTER a new flag must roll back the entire
    # batch. Neither a new receipt nor the new report may survive.
    newflag=flag["report"](e-1)
    denied(identity+flag["call"]([ops[1][4],newflag],r+1,uid(n)),"40001")
    flag["absent"](newflag)
    assert capture(n,"flag",newflag["id"])=="none" and fingerprint()==stable

    for state,current in (("disabled",r+2),("revoked",r+3)):
        query(ADMIN+transition(n,current-1,state))
        stable=fingerprint()
        for case in ops:
            denied(identity+case[3](current),"42501")
        assert fingerprint()==stable and hist()==history
    query(ADMIN+transition(n,r+3,"active"))
    current=r+4
    stable=fingerprint()
    for case in ops:
        denied(identity+case[3](current),"40001")
        assert capture(n,case[1],case[2])==str(r)
    assert fingerprint()==stable
    # Existing historical proof contract intentionally stays separate:
    # no ordinary acknowledgement or invented original proof is returned.
    proof=json.loads(value(identity+c["proof"](uid(n),current,r,"rating",ops[0][2],{})))
    assert proof["status"]=="held_unverified" and proof["historical_only"] is True,proof
    assert hist()==history
    # New deliberate events at the fresh revision still work.
    fresh=cases(n,offset=60,baseline=2)
    for case in fresh:
        replay(n,case,current)
        assert capture(n,case[1],case[2])==str(current)
    print("RV35_PUBLICATION_LIFECYCLE_REGRANT_BATCH_ATOMICITY_AND_NEW_WORK_PASS",flush=True)


def independent_and_races():
    n=4;r=enroll(n)
    identity=who(uid(n))
    # The original rating event namespace is per owner, not globally unique.
    shared=event(3,0)
    result=ack(n,lambda rr:rating["rate"](shared,rr,0,3),r)
    assert result["event_id"]==rating["eid"](shared)
    assert capture(n,"rating",rating["eid"](shared))==str(r)
    assert capture(3,"rating",rating["eid"](shared))=="2"
    foreign=flag["report"](shared)
    denied(identity+flag["call"]([foreign],r,uid(n)),"23505")
    # Globally unique quiz UUID cannot be taken over by a different owner.
    d=draft(3,1,"word");d["ownerId"]=uid(n);d["session"]["user_id"]=uid(n)
    denied(identity+c["RECOVERY"]["call"](d,r),"23505")
    assert capture(n,"quiz",d["id"])=="none"

    d=draft(n,22,"word")
    sql=c["RECOVERY"]["call"](d,r)
    holder=writer=None
    try:
        holder=start("rv35_first",identity+"BEGIN;"+sql+"SELECT 'f2_ready';",hold=True)
        ready(holder)
        writer=start("rv35_same_retry",identity+"BEGIN;"+sql+"COMMIT;")
        wait_blocked("rv35_same_retry","rv35_first")
        assert capture(n,"quiz",d["id"])=="none"
        finish(holder,"COMMIT;");finish(writer)
        assert capture(n,"quiz",d["id"])==str(r)
        assert count(n,"quiz")==1
    finally:
        clean(writer,holder)
    # Publication/lifecycle-first waiter observes the changed admission.
    holder=writer=None
    try:
        holder=start("rv35_disable",ADMIN+"BEGIN;"+transition(n,r,"disabled")+"SELECT 'f2_ready';",hold=True)
        ready(holder)
        writer=start("rv35_late_retry",identity+"BEGIN;"+sql+"COMMIT;")
        wait_blocked("rv35_late_retry","rv35_disable")
        finish(holder,"COMMIT;");finish(writer,state="42501")
    finally:
        clean(writer,holder)
    query(ADMIN+transition(n,r+1,"active"))
    stable=fingerprint()
    denied(identity+c["RECOVERY"]["call"](d,r+2),"40001")
    assert fingerprint()==stable and capture(n,"quiz",d["id"])==str(r)
    print("RV35_OWNER_NAMESPACE_EXACT_CONCURRENT_RETRY_AND_LIFECYCLE_FENCE_PASS",flush=True)


if __name__=="__main__":
    try:
        assert value("SELECT current_database();")=="kg_u4b2_fixture"
        assert sys.argv[1] in ("before","after")
        if sys.argv[1]=="before":
            before()
        else:
            privileges()
            historical()
            new_records()
            independent_and_races()
            print("RV35_FIXTURE_ONLY_PASS: original capture revisions retained, unknown provenance held",flush=True)
    except subprocess.CalledProcessError as error:
        print(error.stderr,file=sys.stderr)
        raise
