#!/usr/bin/env python3
"""RV3-2: reproduce then correct target lifecycle gaps in the final fixture."""
import argparse
import json
import runpy
from pathlib import Path

root = Path(__file__).parent
rv = runpy.run_path(str(root / "u4b2-rv31-admission.py"))
c, b, a = rv["c"], rv["b"], rv["a"]
query, value, denied, start, ready, wait_blocked, finish, clean = (
    c[k] for k in ("query","value","denied","start","ready","wait_blocked","finish","clean"))
ADMIN, IDENTITY, P, U, E, SCOPE, EMPTY = (
    c[k] for k in ("ADMIN","IDENTITY","P","U","E","SCOPE","EMPTY"))
G, L = c["G"], c["L"]
AD = runpy.run_path(str(root / "u4b2-f2e2g-admin-controls.py"))
READ = AD["READ"]
RPC = AD["RPC"]
EVENTS = AD["E"]
UNLOCKS, RESETS, LEVELS = AD["U"], AD["R"], AD["L"]
LIFECYCLE = "public.kg_chart_f3b_learner_lifecycle"
ENROLL = "public.kg_chart_f3a_enroll_restricted"
PRIVATE = c["PRIVATE"]
OTHER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
OTHER_EMAIL = "student2@example.invalid"
AMBIGUOUS_EMAIL = rv["email"](8)


def uid(n):
    return f"999f3200-0000-4000-8000-{n:012d}"


def email(n):
    return f"rv32-{n}@example.invalid"


def event(n):
    return f"999f3200-0000-4000-9000-{n:012d}"


def who(n):
    return IDENTITY.replace(c["UID"],uid(n))


def revision(n):
    return c["rev"](email(n))


def state(n):
    return value(f"SELECT state FROM {L} WHERE owner_id='{uid(n)}';")


def read(n, lang="my"):
    return AD["read_sql"](email(n),lang)


def snapshot(n, lang="my"):
    s=AD["snapshot"](email(n),lang)
    assert s["owner_id"]==uid(n)
    return s


def target(n, rev=None, lang="my", **extra):
    return dict(owner_id=uid(n),expected_revision=revision(n) if rev is None else rev,
                language_code=lang,**extra)


def call(n, op, items):
    return f"SELECT {RPC}('{event(n)}',{c['lit'](op)},{c['j'](items)});"


def ack(n, op, items, prefix=ADMIN):
    return json.loads(value(prefix+call(n,op,items)))


def lifecycle(n,to,rev=None,grants=None):
    extra="" if grants is None else ","+grants
    return f"SELECT {LIFECYCLE}('{uid(n)}','{email(n)}',{revision(n) if rev is None else rev},'{to}'{extra});"


def fingerprint():
    return rv["fingerprint"]()


def no_event(n):
    assert value(f"SELECT count(*) FROM {EVENTS} WHERE event_id='{event(n)}';")=="0"


def seed():
    query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES"+
          ",".join(f"('{uid(n)}','{email(n)}',now())" for n in range(1,6))+";")
    for n in range(1,5):
        grants=EMPTY if n==4 else SCOPE
        result=json.loads(value(ADMIN+f"SELECT {ENROLL}('{uid(n)}','{email(n)}',{grants});"))
        assert result["revision"]==2
    # A historical, already-approved duplicate email from RV3-1 is denied
    # learner admission. Model a retained restricted profile at that same
    # email; administrative mutation used to ignore the duplicate.
    query(f"INSERT INTO {P}(email,mode,revision) VALUES('{AMBIGUOUS_EMAIL}','restricted',1);")
    query(ADMIN+lifecycle(2,"disabled"))


def before():
    seed()
    assert state(2)=="disabled" and c["snapshot"](uid(1))["mode"]=="restricted"
    old=fingerprint()
    # The actual existing read RPC returns an actionable restricted baseline
    # for a disabled managed identity. Its allowlist/profile were retained.
    s=snapshot(2)
    assert s["mode"]=="restricted" and s["permission_revision"]==revision(2)
    for n,op,items in (
        (1,"manual_unlock",[target(2,topic_id="food",enabled=True)]),
        (2,"path_reset",[target(2,lang="*")]),
        (3,"level_override",[target(2,unlocked=2,expected_level_version=0)]),
    ):
        x=json.loads(value(ADMIN+"BEGIN;"+call(n,op,items)+"ROLLBACK;"))
        assert x["results"][0]["changed"] is True and x["replayed"] is False,x
        no_event(n)
    assert fingerprint()==old
    print("RV32_BEFORE_DISABLED_BASELINE_AND_ALL_THREE_MUTATIONS_REPRODUCED",flush=True)
    denied(ADMIN+AD["read_sql"](AMBIGUOUS_EMAIL),"42501")
    for i,owner in enumerate((rv["uid"](8),rv["uid"](9)),start=4):
        item=dict(owner_id=owner,expected_revision=1,language_code="*")
        x=json.loads(value(ADMIN+"BEGIN;"+call(i,"path_reset",[item])+"ROLLBACK;"))
        assert x["results"][0]["changed"] is True
        no_event(i)
    assert fingerprint()==old
    print("RV32_BEFORE_AMBIGUOUS_ADMIN_TARGET_MUTATION_REPRODUCED",flush=True)


def denied_target(n, event_base):
    old=fingerprint()
    for lang in ("my","*"):
        denied(ADMIN+read(n,lang),"42501")
    # Both changed and no-op intents, including old revisions and removal
    # of a stored override, must deny before a new event can be written.
    for i,op,items in (
        (0,"manual_unlock",[target(n,topic_id="food",enabled=True)]),
        (1,"manual_unlock",[target(n,topic_id="food",enabled=False)]),
        (2,"path_reset",[target(n,lang="*")]),
        (3,"level_override",[target(n,unlocked=1,expected_level_version=0)]),
        (4,"path_reset",[target(n,rev=revision(n)-1)]),
    ):
        denied(ADMIN+call(event_base+i,op,items),"42501")
        no_event(event_base+i)
    assert fingerprint()==old


def active_and_atomic_batch():
    before=fingerprint()
    for role in ("anon","authenticated","service_role"):
        assert value(f"SELECT has_function_privilege('{role}','{PRIVATE}rv32_require_active_target(uuid,text)','EXECUTE');")=="f"
        for sig in (READ+"(text,text)",RPC+"(uuid,text,jsonb)"):
            assert value(f"SELECT has_function_privilege('{role}','{sig}','EXECUTE');")==("t" if role=="authenticated" else "f")
    # Verified unbound historical operator remains compatible.
    assert AD["snapshot"](OTHER_EMAIL)["owner_id"]==OTHER
    s=snapshot(1)
    assert s["permission_revision"]==revision(1) and "food" in s["allowed_topics"]
    assert s["level"]["version"]==0
    assert snapshot(4)["language_allowed"] is False
    assert snapshot(4,"*")["language_allowed"] is True
    denied(who(1)+read(1),"42501")
    denied(who(1)+call(20,"path_reset",[target(1)]),"42501")
    denied(ADMIN+AD["read_sql"](AMBIGUOUS_EMAIL),"42501")
    for i,owner in enumerate((rv["uid"](8),rv["uid"](9)),start=21):
        denied(ADMIN+call(i,"path_reset",[dict(owner_id=owner,expected_revision=1,language_code="*")]),"42501")
        no_event(i)
    denied_target(2,30)
    # First sorted target is active and would write; later disabled
    # target must abort the entire batch, including the first reset.
    denied(ADMIN+call(40,"path_reset",[target(2),target(1)]),"42501")
    no_event(40)
    assert fingerprint()==before
    # Existing active empty-scope wildcard reset remains permitted.
    x=ack(41,"path_reset",[target(4,lang="*")])
    assert x["results"][0]["changed"] and revision(4)==3
    assert snapshot(4)["language_allowed"] is False
    # The global bypass is not a target operation and retains its
    # independent version and exact no-op receipt.
    bypass=json.loads(value(ADMIN+"SELECT public.kg_chart_f2_admin_bypass_state();"))
    before=fingerprint()
    items=[dict(enabled=bypass["enabled"],expected_version=bypass["version"])]
    receipt=ack(43,"admin_bypass",items)
    assert receipt["results"][0]["changed"] is False
    assert receipt["results"][0]["before"]==receipt["results"][0]["after"]==bypass
    after=fingerprint()
    assert {k:v for k,v in before.items() if k!=EVENTS}=={k:v for k,v in after.items() if k!=EVENTS}
    assert ack(43,"admin_bypass",items)==dict(receipt,replayed=True)
    assert fingerprint()==after
    print("RV32_ACTIVE_UNBOUND_EMPTY_SCOPE_AMBIGUOUS_DENIAL_AND_BATCH_ROLLBACK_PASS",flush=True)


def staged_binding():
    # The F3A staged binding is not ready even with an allowlist and
    # restricted profile. Reproduce that intermediate state in a
    # rollback-only fixture-owner transaction, never exposing it.
    claims=ADMIN.replace("SET ROLE authenticated;","")
    setup=(f"INSERT INTO {E}(owner_id,email,enrolled_by) VALUES('{uid(5)}','{email(5)}','{AD['ADMIN_ID']}');"
           f"INSERT INTO {U}(email,role) VALUES('{email(5)}','operator');"
           f"INSERT INTO {P}(email,mode,revision) VALUES('{email(5)}','restricted',1);")
    before=fingerprint()
    denied("BEGIN;"+claims+setup+ADMIN+read(5)+"ROLLBACK;","42501")
    item=dict(owner_id=uid(5),expected_revision=1,language_code="*")
    denied("BEGIN;"+claims+setup+ADMIN+call(42,"path_reset",[item])+"ROLLBACK;","42501")
    assert fingerprint()==before
    no_event(42)
    print("RV32_STAGED_BINDING_CANNOT_BE_ADMINISTERED_PASS",flush=True)


def suspension_and_replay():
    items1=[target(1,topic_id="food",enabled=True)]
    saved1=ack(50,"manual_unlock",items1)
    items2=[target(1,unlocked=2,expected_level_version=0)]
    saved2=ack(51,"level_override",items2)
    items3=[target(1,lang="*")]
    saved3=ack(52,"path_reset",items3)
    originals=((50,"manual_unlock",items1,saved1),(51,"level_override",items2,saved2),
               (52,"path_reset",items3,saved3))
    assert all(x[3]["results"][0]["changed"] for x in originals)
    assert snapshot(1)["manual_unlocks"]==["food"] and snapshot(1)["level"]["unlocked"]==2
    old_history=c["history_only"]()
    for step,to in enumerate(("disabled","revoked")):
        query(ADMIN+lifecycle(1,to))
        assert state(1)==to
        denied_target(1,60+step*10)
        before=fingerprint()
        for n,op,items,saved in originals:
            assert ack(n,op,items)==dict(saved,replayed=True)
        denied(ADMIN+call(50,"manual_unlock",[dict(items1[0],enabled=False)]),"23505")
        denied(who(3)+call(52,"path_reset",items3),"42501")
        # A different currently verified admin cannot adopt the actor's
        # event. Temporarily promote the existing unique reviewer only
        # within a transaction that must roll back on conflict.
        different=ADMIN.replace(AD["ADMIN_ID"],"dddddddd-dddd-4ddd-8ddd-dddddddddddd")
        denied("BEGIN;UPDATE "+U+" SET role='admin' WHERE email='reviewer@example.invalid';"+
               different+call(52,"path_reset",items3)+"ROLLBACK;","23505")
        assert fingerprint()==before
        assert c["history_only"]()==old_history
    # Restore the same UID explicitly with empty grants: historical
    # manual override removal is still allowed for active accounts,
    # unlike a suspended account; wildcard reset stays available.
    query(ADMIN+lifecycle(1,"active",grants=EMPTY))
    assert state(1)=="active" and snapshot(1)["language_allowed"] is False
    assert snapshot(1)["manual_unlocks"]==["food"]
    remove=ack(80,"manual_unlock",[target(1,topic_id="food",enabled=False)])
    assert remove["results"][0]["changed"]
    assert snapshot(1)["manual_unlocks"]==[]
    assert ack(81,"path_reset",[target(1,lang="*")])["results"][0]["changed"]
    before=fingerprint()
    for n,op,items,saved in originals:
        assert ack(n,op,items)==dict(saved,replayed=True)
    assert fingerprint()==before
    print("RV32_DISABLED_REVOKED_DENIAL_EXACT_ACTOR_RECEIPTS_AND_ACTIVE_REMOVAL_PASS",flush=True)


def race_tests():
    # Lifecycle first: both new reads and writes must observe suspension
    # after waiting on the authorization gate. No target history written.
    r=revision(3)
    # Separate lock-order cases, so each waiter must wait directly on
    # the lifecycle holder rather than another queued waiter.
    for kind in ("read","write"):
        holder=waiter=None
        try:
            holder=start("rv32_disable_first",ADMIN+"BEGIN;"+lifecycle(3,"disabled",r)+"SELECT 'f2_ready';",hold=True)
            ready(holder)
            request=read(3) if kind=="read" else call(90,"path_reset",[target(3,rev=r+1)])
            waiter=start("rv32_wait_target",ADMIN+"BEGIN;"+request+"COMMIT;")
            wait_blocked("rv32_wait_target","rv32_disable_first")
            finish(holder,"COMMIT;")
            finish(waiter,state="42501")
            assert state(3)=="disabled" and revision(3)==r+1
            no_event(90)
        finally:
            clean(waiter,holder)
        if kind=="read":
            query(ADMIN+lifecycle(3,"active",r+1,SCOPE))
            r+=2
            assert state(3)=="active" and revision(3)==r
    # Regrant first: a waiting fresh operation at the new revision
    # sees active state and commits only after regrant.
    holder=writer=None
    try:
        holder=start("rv32_regrant_first",ADMIN+"BEGIN;"+lifecycle(3,"active",r+1,SCOPE)+"SELECT 'f2_ready';",hold=True)
        ready(holder)
        writer=start("rv32_wait_active",ADMIN+"BEGIN;"+call(91,"path_reset",[target(3,rev=r+2)])+"COMMIT;")
        wait_blocked("rv32_wait_active","rv32_regrant_first")
        finish(holder,"COMMIT;")
        finish(writer)
        assert state(3)=="active" and revision(3)==r+3
    finally:
        clean(writer,holder)
    # Mutation first: lifecycle must wait and reject its stale baseline;
    # the committed administrative event remains intact.
    holder=writer=None
    try:
        holder=start("rv32_control_first",ADMIN+"BEGIN;"+call(92,"manual_unlock",[target(3,rev=r+3,topic_id="food",enabled=True)])+"SELECT 'f2_ready';",hold=True)
        ready(holder)
        writer=start("rv32_stale_disable",ADMIN+"BEGIN;"+lifecycle(3,"disabled",r+3)+"COMMIT;")
        wait_blocked("rv32_stale_disable","rv32_control_first")
        finish(holder,"COMMIT;")
        finish(writer,state="40001")
        assert state(3)=="active" and revision(3)==r+4
    finally:
        clean(writer,holder)
    query(ADMIN+lifecycle(3,"disabled",r+4))
    assert state(3)=="disabled" and revision(3)==r+5
    assert ack(92,"manual_unlock",[target(3,rev=r+3,topic_id="food",enabled=True)])["replayed"] is True
    print("RV32_LIFECYCLE_AND_CONTROL_BOTH_ORDERS_POST_GATE_REVALIDATION_PASS",flush=True)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("stage",choices=("before","after"))
    stage=parser.parse_args().stage
    assert value("SELECT current_database();")=="kg_u4b2_fixture"
    if stage=="before":
        before()
    else:
        active_and_atomic_batch()
        staged_binding()
        suspension_and_replay()
        race_tests()
        print("RV32_FIXTURE_ONLY_PASS: current active targets and historical receipt recovery separated",flush=True)


if __name__=="__main__":
    main()
