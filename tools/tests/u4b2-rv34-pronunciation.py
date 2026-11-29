#!/usr/bin/env python3
"""RV3-4: original owner, reservation, mode, provider and lifecycle fences."""
import json
import runpy
import subprocess
import sys
from pathlib import Path

root = Path(__file__).parent
c = runpy.run_path(str(root / "u4b2-f3c-reconciliation.py"))
p = runpy.run_path(str(root / "u4b2-f2d3d2-pronunciation-assessment.py"))
rv = runpy.run_path(str(root / "u4b2-rv31-admission.py"))
query, value, denied, start, ready, wait_blocked, finish, clean, who, rev = (
    c[k] for k in ("query","value","denied","start","ready","wait_blocked","finish","clean","who","rev"))
ADMIN, SERVICE, T, A, WORD = c["ADMIN"], p["SERVICE"], p["T"], p["A"], p["WORD"]
GRANTS = c["SCOPE"].replace("'quiz.words']", "'quiz.words','quiz.say']")
LOCK = c["PRIVATE"]+"f2d3d2_lock_identity"
DISPATCH = "public.kg_chart_rv34_dispatch_pronunciation"
STAMP = "public.kg_chart_rv34_legacy_pronunciation_stamp"
COMMIT = "public.kg_chart_rv34_finish_legacy_pronunciation"
SCOPE = f"'my','my-food','{WORD}',NULL,'word','{'a'*64}'"
PROOF = dict(language_code="my",reference_text="my-food",vocabulary_id=WORD,
             sentence_id=None,source="word",audio_sha256="a"*64)
SCORE = p["SCORE"]


def uid(n):
    return f"999f3400-0000-4000-8000-{n:012d}"


def email(n):
    return f"rv34-{n}@example.invalid"


def revision(n):
    return rev(email(n))


def reserve(n, r, request):
    return json.loads(value(who(uid(n))+p["reserve"](request,r)))


def complete(n, r, request, state="saved"):
    return p["complete"](request,r,owner=uid(n),state=state,
                         result=SCORE if state=="saved" else None)


def dispatch(r, request, digest="a"*64):
    return p["reserve"](request,r,digest=digest).replace(p["BEGIN"],DISPATCH)


def saved(request):
    return value(f"SELECT count(*) FROM {A} WHERE id='{p['rid'](request)}';")


def ticket(request):
    return value(f"SELECT to_jsonb(t) FROM {T} t WHERE request_id='{p['rid'](request)}';")


def history():
    return c["history_only"]()


def enroll(n):
    query(f"INSERT INTO auth.users(id,email,email_confirmed_at) VALUES('{uid(n)}','{email(n)}',now());")
    result=json.loads(value(ADMIN+f"SELECT public.kg_chart_f3a_enroll_restricted('{uid(n)}','{email(n)}',{GRANTS});"))
    return result["revision"]


def lifecycle(n,r,state):
    grants=","+GRANTS if state=="active" else ""
    return f"SELECT public.kg_chart_f3b_learner_lifecycle('{uid(n)}','{email(n)}',{r},'{state}'{grants});"


def stamp_sql(n,r,scope=SCOPE):
    return f"SELECT {STAMP}('{uid(n)}',{r},{scope});"


def stamp(n,r,scope=SCOPE):
    s=value(who(uid(n))+stamp_sql(n,r,scope))
    assert len(s)==64 and all(ch in "0123456789abcdef" for ch in s),s
    return s


def commit_sql(n,r,s,scope=SCOPE):
    return f"SELECT {COMMIT}('{uid(n)}',{r},{scope},'{s}',{c['j'](SCORE)});"


def legacy_rows(n):
    return int(value(f"SELECT count(*) FROM {A} WHERE user_id='{uid(n)}';"))


def adoption(n):
    m=c["review"](uid(n),email(n))
    assert not m["blockers"],m
    return c["adopt"](uid(n),email(n),m,GRANTS)


def before():
    # A real previously admitted restricted account can be suspended
    # while the original service identity helper still accepts it at the
    # current revision. Old tickets already have a separate stale-revision
    # check: do not claim a normal disabled ticket can be rewritten.
    r=enroll(1)
    assert reserve(1,r,98601)["status"]=="start"
    query(ADMIN+lifecycle(1,r,"disabled"))
    assert value(who(uid(1))+"SELECT public.kg_chart_is_allowed();")=="f"
    assert value(f"SELECT {LOCK}('{uid(1)}',{r+1});")==email(1)
    denied(SERVICE+complete(1,r,98601),"40001")
    denied(SERVICE+complete(1,r+1,98601),"40001")
    assert saved(98601)=="0"
    print("RV34_BEFORE_DISABLED_TARGET_IDENTITY_GAP_REPRODUCED",flush=True)

    # The ambiguous historical operator from RV3-1/RV3-2 has two Auth UIDs
    # and a retained restricted profile. Model an original historical
    # running ticket for one UID. No guards or triggers are disabled.
    owner,address=rv["uid"](8),rv["email"](8)
    r=rev(address)
    request=p["rid"](98602)
    query(f"""INSERT INTO {T}(request_id,owner_id,owner_email,revision,language_code,
      reference_text,vocabulary_id,sentence_id,source,audio_sha256,state,started_at,expires_at)
      VALUES('{request}','{owner}','{address}',{r},'my','my-food','{WORD}',NULL,
      'word',repeat('a',64),'running',clock_timestamp(),clock_timestamp()+interval '3 minutes');""")
    assert value(who(owner)+"SELECT public.kg_chart_is_allowed();")=="f"
    old=history()
    result=json.loads(value(SERVICE+"BEGIN;"+p["complete"](98602,r,owner=owner)+"ROLLBACK;"))
    assert result["status"]=="saved" and result["result"]==SCORE,result
    assert history()==old and saved(98602)=="0"
    print("RV34_BEFORE_AMBIGUOUS_SERVICE_FINALIZATION_REPRODUCED",flush=True)

    # After a verified legacy snapshot, a real adoption makes the same
    # ordinary preflight true for a now-restricted learner; the preflight
    # alone cannot authorize the old legacy route.
    assert c["snapshot"](uid(10))["mode"]=="legacy"
    query(ADMIN+adoption(10))
    assert c["snapshot"](uid(10))["mode"]=="restricted"
    assert value(who(uid(10))+f"SELECT public.kg_chart_is_allowed() AND public.kg_chart_u3b2_can_pronounce('my','my-food','{WORD}',NULL,'word');")=="t"
    print("RV34_BEFORE_LEGACY_ROUTE_PERMISSION_TRANSITION_REPRODUCED",flush=True)


def privileges():
    signatures = {
        LOCK+"(uuid,bigint)": None,
        c["PRIVATE"]+"rv34_legacy_stamp(uuid,bigint,text,text,uuid,uuid,text,text)": None,
        DISPATCH+"(bigint,uuid,text,text,uuid,uuid,text,text)": "authenticated",
        STAMP+"(uuid,bigint,text,text,uuid,uuid,text,text)": "authenticated",
        COMMIT+"(uuid,bigint,text,text,uuid,uuid,text,text,text,jsonb)": "service_role",
        p["BEGIN"]+"(bigint,uuid,text,text,uuid,uuid,text,text)": "authenticated",
        p["END"]+"(uuid,bigint,uuid,text,jsonb)": "service_role",
    }
    for sig, granted in signatures.items():
        for role in ("anon","authenticated","service_role"):
            assert value(f"SELECT has_function_privilege('{role}','{sig}','EXECUTE');")==("t" if role==granted else "f"),(sig,role)
    for role in ("anon","authenticated","service_role"):
        for table in (A,T):
            assert value(f"SELECT has_table_privilege('{role}','{table}','INSERT,UPDATE,DELETE');")=="f"


def restricted():
    old=history()
    owner,address=rv["uid"](8),rv["email"](8)
    denied(SERVICE+p["complete"](98602,rev(address),owner=owner),"42501")
    denied(f"SELECT {LOCK}('{uid(1)}',{revision(1)});","42501")
    assert history()==old

    r=enroll(2)
    assert reserve(2,r,98611)["status"]=="start"
    assert reserve(2,r,98612)["status"]=="start"
    assert value(who(uid(2))+dispatch(r,98611))=="t"
    denied(who(uid(2))+dispatch(r,98611,digest="b"*64),"40001")
    denied(who(uid(2))+dispatch(r,98613),"40001")
    denied(who(uid(10))+dispatch(revision(10),98611),"40001")
    denied(SERVICE+dispatch(r,98611),"42501")
    result=json.loads(value(SERVICE+complete(2,r,98611)))
    assert result["status"]=="saved" and result["result"]==SCORE
    assert json.loads(value(SERVICE+complete(2,r,98611)))==result
    denied(who(uid(2))+dispatch(r,98611),"40001")
    retained=history()
    original_ticket=ticket(98612)
    for state,current in (("disabled",r+1),("revoked",r+2)):
        query(ADMIN+lifecycle(2,current-1,state))
        for rr in (r,current):
            denied(SERVICE+complete(2,rr,98611),"42501")
            for outcome in ("saved","failed","no_speech"):
                denied(SERVICE+complete(2,rr,98612,outcome),"42501")
            denied(who(uid(2))+dispatch(rr,98612),"42501")
            denied(who(uid(2))+p["reserve"](98612,rr),"42501")
        assert saved(98611)=="1" and saved(98612)=="0"
        assert ticket(98612)==original_ticket and history()==retained
    query(ADMIN+lifecycle(2,r+2,"active"))
    now=r+3
    for rr in (r,now):
        for request in (98611,98612):
            denied(SERVICE+complete(2,rr,request),"40001")
            denied(who(uid(2))+dispatch(rr,request),"40001")
    proof=json.loads(value(who(uid(2))+c["proof"](uid(2),now,r,"pronunciation",p["rid"](98611),PROOF)))
    assert proof["status"]=="matched" and proof["historical_only"] is True,proof
    assert "score" not in proof and "result" not in proof
    pending=json.loads(value(who(uid(2))+c["proof"](uid(2),now,r,"pronunciation",p["rid"](98612),PROOF)))
    assert pending["status"]=="held_unverified",pending
    assert history()==retained
    fresh=reserve(2,now,98613)
    assert fresh["status"]=="start" and fresh["used"]==1,fresh
    assert value(who(uid(2))+dispatch(now,98613))=="t"
    assert json.loads(value(SERVICE+complete(2,now,98613)))["status"]=="saved"
    print("RV34_RESTRICTED_ACTIVE_DISABLED_REVOKED_REGRANT_PROOF_QUOTA_PASS",flush=True)


def restricted_races():
    r=enroll(3)
    assert reserve(3,r,98621)["status"]=="start"
    old=ticket(98621)
    holder=writer=None
    try:
        holder=start("rv34_disable_first",ADMIN+"BEGIN;"+lifecycle(3,r,"disabled")+"SELECT 'f2_ready';",hold=True)
        ready(holder)
        writer=start("rv34_finish_wait",SERVICE+"BEGIN;"+complete(3,r,98621)+"COMMIT;")
        wait_blocked("rv34_finish_wait","rv34_disable_first")
        finish(holder,"COMMIT;")
        finish(writer,state="42501")
        assert ticket(98621)==old and saved(98621)=="0"
    finally:
        clean(writer,holder)
    r=enroll(4)
    assert reserve(4,r,98622)["status"]=="start"
    holder=writer=None
    try:
        holder=start("rv34_finish_first",SERVICE+"BEGIN;"+complete(4,r,98622)+"SELECT 'f2_ready';",hold=True)
        ready(holder)
        writer=start("rv34_disable_wait",ADMIN+"BEGIN;"+lifecycle(4,r,"disabled")+"COMMIT;")
        wait_blocked("rv34_disable_wait","rv34_finish_first")
        finish(holder,"COMMIT;")
        finish(writer)
        assert saved(98622)=="1"
        denied(SERVICE+complete(4,r,98622),"42501")
    finally:
        clean(writer,holder)
    print("RV34_RESTRICTED_FINALIZATION_BOTH_LIFECYCLE_LOCK_ORDERS_PASS",flush=True)


def legacy():
    r=revision(11)
    s=stamp(11,r)
    assert stamp(11,r)==s
    assert stamp(11,r,SCOPE.replace("a"*64,"b"*64))!=s
    old=history()
    denied(who(uid(12))+stamp_sql(11,r),"42501")
    denied(who(uid(11))+stamp_sql(11,r-1),"40001")
    denied(who(uid(11))+stamp_sql(11,r,SCOPE.replace(WORD,"10000000-0000-4000-8000-000000000004")),"42501")
    denied(who(uid(11))+commit_sql(11,r,s),"42501")
    denied(SERVICE+stamp_sql(11,r),"42501")
    denied(SERVICE+commit_sql(11,r,s,SCOPE.replace("a"*64,"b"*64)),"40001")
    denied("BEGIN;UPDATE public.kg_chart_settings SET value='999'::jsonb WHERE key='pronunciation_daily_limit';"
           +SERVICE+commit_sql(11,r,s)+"ROLLBACK;","40001")
    assert history()==old
    before=legacy_rows(11)
    outcome=json.loads(value(SERVICE+commit_sql(11,r,s)))
    assert outcome["saved"] is True and outcome["used"]==before+1,outcome
    assert legacy_rows(11)==before+1
    # A genuine missing-profile approved legacy operator can still check
    # pronunciation with the canonical revision zero.
    missing=stamp(13,0)
    assert json.loads(value(SERVICE+commit_sql(13,0,missing)))["saved"] is True

    # A real adoption invalidates even a still-permitted reference and a
    # previously issued stamp. The old route never falls back to raw insert.
    query(ADMIN+adoption(11))
    assert c["snapshot"](uid(11))["mode"]=="restricted"
    old=history()
    for rr in (r,revision(11)):
        denied(who(uid(11))+stamp_sql(11,rr),"42501")
        denied(SERVICE+commit_sql(11,rr,s),"42501")
    assert history()==old and legacy_rows(11)==before+1
    print("RV34_LEGACY_EXACT_STAMP_SCOPE_QUOTA_ADOPTION_AND_NO_PROFILE_PASS",flush=True)


def legacy_race():
    r=revision(12)
    s=stamp(12,r)
    adopt=adoption(12)
    old=legacy_rows(12)
    holder=writer=None
    try:
        holder=start("rv34_adopt_first",ADMIN+"BEGIN;"+adopt+"SELECT 'f2_ready';",hold=True)
        ready(holder)
        writer=start("rv34_legacy_finish_wait",SERVICE+"BEGIN;"+commit_sql(12,r,s)+"COMMIT;")
        wait_blocked("rv34_legacy_finish_wait","rv34_adopt_first")
        finish(holder,"COMMIT;")
        finish(writer,state="42501")
        assert legacy_rows(12)==old
    finally:
        clean(writer,holder)
    # Service commit first: the exclusive stamp fence holds through INSERT.
    # A reviewed adoption must wait, then reject its stale history digest.
    s=stamp(13,0)
    adopt=adoption(13)
    old=legacy_rows(13)
    holder=writer=None
    try:
        holder=start("rv34_legacy_finish_first",SERVICE+"BEGIN;"+commit_sql(13,0,s)+"SELECT 'f2_ready';",hold=True)
        ready(holder)
        writer=start("rv34_adopt_wait",ADMIN+"BEGIN;"+adopt+"COMMIT;")
        wait_blocked("rv34_adopt_wait","rv34_legacy_finish_first")
        finish(holder,"COMMIT;")
        finish(writer,state="40001")
        assert legacy_rows(13)==old+1
    finally:
        clean(writer,holder)
    query(ADMIN+adoption(13))
    denied(SERVICE+commit_sql(13,0,s),"42501")
    assert legacy_rows(13)==old+1
    print("RV34_LEGACY_ADOPTION_BOTH_LOCK_ORDERS_PASS",flush=True)


if __name__=="__main__":
    try:
        assert value("SELECT current_database();")=="kg_u4b2_fixture"
        assert sys.argv[1] in ("before","after")
        if sys.argv[1]=="before":
            before()
        else:
            privileges()
            restricted()
            restricted_races()
            legacy()
            legacy_race()
            print("RV34_FIXTURE_ONLY_PASS: original reservations, results and legacy adoption retained",flush=True)
    except subprocess.CalledProcessError as error:
        print(error.stderr,file=sys.stderr)
        raise
