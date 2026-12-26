#!/usr/bin/env python3
"""RV3-6: exact JSON permission revisions and non-wrapping publication limits."""
import json
import runpy
import subprocess
import sys
import tempfile
from pathlib import Path

root = Path(__file__).parent
c = runpy.run_path(str(root / "u4b2-f3c-reconciliation.py"))
r35 = runpy.run_path(str(root / "u4b2-rv35-receipt-revisions.py"))
r32 = runpy.run_path(str(root / "u4b2-rv32-admin-lifecycle.py"))
rating = r35["rating"]
query,value,denied,start,ready,wait_blocked,finish,clean,who,rev = (
    c[k] for k in ("query","value","denied","start","ready","wait_blocked","finish","clean","who","rev"))
ADMIN,P,U,L,PRIVATE,AUDIT = (c[k] for k in ("ADMIN","P","U","L","PRIVATE","AUDIT"))
GRANTS = c["SCOPE"]
MAX = 9007199254740991
ACTIVE_MAX = MAX-1
SETTINGS = "public.kg_chart_settings"
GLOBAL_AUDIT = PRIVATE+"f2d3e1_global_audit"
CAP = PRIVATE+"rv35_captures"
EVENTS = PRIVATE+"f2d3e2_admin_events"
BASELINE = Path(tempfile.gettempdir())/"kg-rv36-data-baseline.json"
SNAP = "SELECT public.kg_chart_u3_my_access_snapshot();"


def uid(n): return f"999f3600-0000-4000-8000-{n:012d}"
def email(n): return f"rv36-{n}@example.invalid"
def revision(n): return rev(email(n))
def state(n): return value(f"SELECT state FROM {L} WHERE owner_id='{uid(n)}';")
def snap(n): return c["snapshot"](uid(n))


def enroll(n):
    query(f"INSERT INTO auth.users(id,email,email_confirmed_at) VALUES('{uid(n)}','{email(n)}',now());")
    result=json.loads(value(ADMIN+f"SELECT public.kg_chart_f3a_enroll_restricted('{uid(n)}','{email(n)}',{GRANTS});"))
    assert result["revision"]==2,result


def jump(n,r):
    # Fixture-owner setup of a near-exhausted counter. No trigger disabled;
    # no fabricated history or production data. Tests use the real RPC to
    # advance or refuse it. Before-stage unsafe jumps always roll back.
    return f"UPDATE {P} SET revision={r} WHERE email='{email(n)}';"


def publish(n,r,grants=GRANTS):
    return rating["publish"](r,grants,email(n))


def lifecycle(n,r,target):
    grants=","+GRANTS if target=="active" else ""
    return f"SELECT public.kg_chart_f3b_learner_lifecycle('{uid(n)}','{email(n)}',{r},'{target}'{grants});"


def edit_setting():
    # Deterministic actual change to the existing sensitive source. The
    # original bulk trigger, not a new helper, publishes the revisions.
    return f"UPDATE {SETTINGS} SET value=CASE WHEN value='9876'::jsonb THEN '9875'::jsonb ELSE '9876'::jsonb END WHERE key='pronunciation_daily_limit';"


def admin_event(n,items):
    return r32["call"](99600+n,"path_reset",items)


def item(n,r):
    return dict(owner_id=uid(n),expected_revision=r,language_code="*")


def fingerprint():
    result=r35["fingerprint"]()
    for table in (SETTINGS,GLOBAL_AUDIT):
        result[table]=value(f"SELECT md5(coalesce(jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text)::text,'[]')) FROM {table} x;")
    return result


def node_safe(payload,expected):
    # Check the actual JSON response using JavaScript's integer semantics,
    # not just Python's arbitrary-precision parser.
    actual=subprocess.check_output(["node","-e",
        "const x=JSON.parse(process.argv[1]); console.log(Number.isSafeInteger(x.revision));",payload],text=True).strip()
    assert actual==("true" if expected else "false"),(payload,actual)


def before():
    enroll(1)
    stable=fingerprint()
    prefix="BEGIN;"+jump(1,MAX)+ADMIN
    raw=value(prefix+publish(1,MAX)+"RESET ROLE;"+who(uid(1))+SNAP+"ROLLBACK;")
    assert json.loads(raw)["revision"]==MAX+1,raw
    node_safe(raw,False)
    raw=value("BEGIN;"+jump(1,MAX)+edit_setting()+f"SELECT jsonb_build_object('revision',revision) FROM {P} WHERE email='{email(1)}';ROLLBACK;")
    assert json.loads(raw)["revision"]==MAX+1,raw
    node_safe(raw,False)
    raw=value(prefix+admin_event(1,[item(1,MAX)])+"ROLLBACK;")
    assert json.loads(raw)["results"][0]["permission_revision"]==MAX+1,raw
    raw=value(prefix+lifecycle(1,MAX,"disabled")+"ROLLBACK;")
    assert json.loads(raw)["revision"]==MAX+1,raw
    m=c["review"](uid(11),email(11))
    raw=value(ADMIN+"BEGIN;"+c["adopt"](uid(11),email(11),m,GRANTS,floor=MAX)+"ROLLBACK;")
    assert json.loads(raw)["revision"]==MAX+1,raw
    node_safe(raw,False)
    assert fingerprint()==stable
    BASELINE.write_text(json.dumps(stable,sort_keys=True),encoding="utf-8")
    print("RV36_BEFORE_UNSAFE_GRANT_GLOBAL_ADMIN_LIFECYCLE_ADOPTION_AND_JS_SNAPSHOT_REPRODUCED",flush=True)


def same(sql,error):
    before=fingerprint()
    denied(sql,error)
    assert fingerprint()==before,"failed operation altered committed data"


def verify_constraints():
    # All previous data survives installation exactly, including the
    # older immutable receipts and every original history source.
    assert json.loads(BASELINE.read_text(encoding="utf-8"))==fingerprint()
    BASELINE.unlink()
    assert value("""SELECT count(*) FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
      JOIN pg_namespace n ON n.oid=t.relnamespace WHERE c.conname='rv36_safe_permission_revision'
      AND c.convalidated AND n.nspname IN ('public','kg_u4b2b_test_private');""")=="10"
    for role in ("anon","authenticated","service_role"):
        for sig in (PRIVATE+"rv36_guard_profile_revision()",PRIVATE+"rv36_safe_admin_revisions(jsonb)"):
            assert value(f"SELECT has_function_privilege('{role}','{sig}','EXECUTE');")=="f"
        for sig in ("public.kg_chart_f3b_learner_lifecycle(uuid,text,bigint,text,text[],jsonb,text[])",
                    "public.kg_chart_f3c_reconcile_history(uuid,text,text,text,bigint,text[],jsonb,text[])"):
            assert value(f"SELECT has_function_privilege('{role}','{sig}','EXECUTE');")==("t" if role=="authenticated" else "f")
    same(jump(1,MAX+1),"22003")
    same(jump(1,MAX),"22003")
    same(f"INSERT INTO {AUDIT}(email,revision,changed_by,snapshot) VALUES('{email(1)}',{MAX+1},'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','{{}}');","23514")
    for i,bad in enumerate((MAX+1, 1.5, "42", None)):
        results=[{"owner_id":uid(1),"previous_revision":2,"permission_revision":bad}]
        same(f"INSERT INTO {EVENTS}(event_id,actor_id,operation,request_hash,results) VALUES('999f3600-0000-4000-9000-{i+1:012d}',"
             f"'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','path_reset',sha256(convert_to('fictional','UTF8')),{c['j'](results)});","23514")
    print("RV36_VALIDATED_STORED_REVISION_AND_JSON_BOUNDS_IMMUTABLE_HISTORY_PASS",flush=True)


def terminal(n,old,target):
    before_history=c["history_only"]()
    result=json.loads(value(ADMIN+lifecycle(n,old,target)))
    assert result["previous_revision"]==old and result["revision"]==MAX and result["state"]==target,result
    assert revision(n)==MAX and state(n)==target
    assert value(who(uid(n))+"SELECT public.kg_chart_is_allowed();")=="f"
    denied(who(uid(n))+SNAP,"42501")
    assert value(who(uid(n))+"SELECT count(*) FROM public.kg_chart_vocabulary;")=="0"
    assert c["history_only"]()==before_history
    same(ADMIN+lifecycle(n,MAX,"active"),"22003")
    if target=="disabled":
        same(ADMIN+lifecycle(n,MAX,"revoked"),"22003")
    same(jump(n,MAX+1),"22003")
    same(jump(n,ACTIVE_MAX),"42501")


def grant_and_terminal():
    n=2;enroll(n)
    query(jump(n,ACTIVE_MAX-1))
    identity=who(uid(n))
    before_revision=ACTIVE_MAX-1
    old_rating=rating["rate"](99601,before_revision,0,4)
    a=json.loads(value(identity+old_rating));assert a["event_version"]==1
    result=json.loads(value(ADMIN+publish(n,before_revision)))
    assert result["revision"]==ACTIVE_MAX and revision(n)==ACTIVE_MAX
    raw=value(identity+SNAP)
    assert json.loads(raw)["revision"]==ACTIVE_MAX
    node_safe(raw,True)
    same(identity+old_rating,"40001")
    same(identity+rating["rate"](99601,ACTIVE_MAX,0,4),"40001")
    new_rating=rating["rate"](99602,ACTIVE_MAX,1,5)
    result=json.loads(value(identity+new_rating));assert result["event_version"]==2
    assert json.loads(value(identity+new_rating))==dict(result,replayed=True)
    assert value(f"SELECT permission_revision FROM {CAP} WHERE owner_id='{uid(n)}' AND event_id='{rating['eid'](99602)}';")==str(ACTIVE_MAX)
    # No current snapshot, historical ACK, mixed target batch or global
    # source mutation can publish an unsafe revision or consume closure room.
    same(ADMIN+publish(n,ACTIVE_MAX,c["EMPTY"]),"22003")
    same(ADMIN+admin_event(2,[item(1,revision(1)),item(n,ACTIVE_MAX)]),"22003")
    same(edit_setting(),"22003")
    same(identity+rating["rate"](99603,MAX+1,2,3),"40001")
    terminal(n,ACTIVE_MAX,"revoked")
    assert value(f"SELECT count(*) FROM {U} WHERE email='{email(n)}';")=="0"
    assert value(f"SELECT count(*) FROM public.kg_chart_user_ratings WHERE user_id='{uid(n)}';")=="1"
    # Terminal closure never prevents safe publication for other learners.
    previous=revision(1)
    query(edit_setting())
    assert revision(1)==previous+1 and revision(n)==MAX
    print("RV36_LAST_ACTIVE_SAFE_SNAPSHOT_RECEIPT_BATCH_GLOBAL_ROLLBACK_AND_FINAL_REVOKE_PASS",flush=True)


def race_and_disable():
    n=3;enroll(n)
    query(jump(n,ACTIVE_MAX-1))
    holder=waiter=None
    try:
        holder=start("rv36_last_publication",ADMIN+"BEGIN;"+publish(n,ACTIVE_MAX-1)+"SELECT 'f2_ready';",hold=True)
        ready(holder)
        waiter=start("rv36_exhausted_publication",ADMIN+"BEGIN;"+publish(n,ACTIVE_MAX)+"COMMIT;")
        wait_blocked("rv36_exhausted_publication","rv36_last_publication")
        assert revision(n)==ACTIVE_MAX-1
        finish(holder,"COMMIT;")
        finish(waiter,state="22003")
        assert revision(n)==ACTIVE_MAX
    finally:
        clean(waiter,holder)
    terminal(n,ACTIVE_MAX,"disabled")
    assert value(f"SELECT count(*) FROM {U} WHERE email='{email(n)}';")=="1"
    previous=revision(1)
    query(edit_setting())
    assert revision(1)==previous+1 and revision(2)==MAX and revision(n)==MAX
    print("RV36_CONCURRENT_BOUNDARY_PUBLICATION_TERMINAL_DISABLE_AND_INDEPENDENT_PUBLICATION_PASS",flush=True)


def legacy_and_reconciliation():
    # The existing draft RPC must share the same bound; legacy visibility
    # does not become restricted, and no new historical revision is invented.
    n=10
    query(jump(n,ACTIVE_MAX-1))
    sql=f"SELECT public.kg_chart_u2_save_access_draft('{email(n)}',{GRANTS},{ACTIVE_MAX-1});"
    result=json.loads(value(ADMIN+sql))
    assert result["revision"]==ACTIVE_MAX and snap(n)["mode"]=="legacy"
    same(ADMIN+sql.replace(f",{ACTIVE_MAX-1});",f",{ACTIVE_MAX});"),"22003")
    m=c["review"](uid(n),email(n))
    assert m["observed_revision_floor"]==ACTIVE_MAX and "permission_revision_exhausted" in m["blockers"]
    same(ADMIN+c["adopt"](uid(n),email(n),m,GRANTS,floor=ACTIVE_MAX),"22003")

    n=11
    m=c["review"](uid(n),email(n))
    assert not m["blockers"]
    for floor in (ACTIVE_MAX,MAX,MAX+1):
        same(ADMIN+c["adopt"](uid(n),email(n),m,GRANTS,floor=floor),"22003")
    before=fingerprint()
    raw=value(ADMIN+"BEGIN;"+c["adopt"](uid(n),email(n),m,GRANTS,floor=ACTIVE_MAX-1)+"ROLLBACK;")
    assert json.loads(raw)["revision"]==ACTIVE_MAX
    node_safe(raw,True)
    assert fingerprint()==before
    # Existing high but exactly representable historical evidence remains
    # an immutable floor, not authority to reset the revision or regrant.
    query(f"INSERT INTO {AUDIT}(email,revision,changed_by,snapshot) VALUES('{email(n)}',{MAX},'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','{{}}');")
    m=c["review"](uid(n),email(n))
    assert m["observed_revision_floor"]==MAX and "permission_revision_exhausted" in m["blockers"]
    same(ADMIN+c["adopt"](uid(n),email(n),m,GRANTS,floor=ACTIVE_MAX-1),"42501")
    print("RV36_LEGACY_DRAFT_EXACT_ADOPTION_FLOOR_AND_HELD_EXHAUSTED_HISTORY_PASS",flush=True)


if __name__=="__main__":
    try:
        assert value("SELECT current_database();")=="kg_u4b2_fixture"
        assert sys.argv[1] in ("before","after")
        if sys.argv[1]=="before":
            before()
        else:
            verify_constraints()
            grant_and_terminal()
            race_and_disable()
            legacy_and_reconciliation()
            print("RV36_FIXTURE_ONLY_PASS: safe revisions, preserved history, terminal denial, no activation",flush=True)
    except subprocess.CalledProcessError as error:
        print(error.stderr,file=sys.stderr)
        raise
