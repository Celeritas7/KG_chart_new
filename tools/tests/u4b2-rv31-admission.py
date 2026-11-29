#!/usr/bin/env python3
"""RV3-1 reproductions BEFORE correction, then regressions on assembled fixture."""
import argparse
import json
import runpy
from pathlib import Path

root = Path(__file__).parent
c = runpy.run_path(str(root / "u4b2-f3c-reconciliation.py"))
b, a = c["b"], c["a"]
query, value, denied, start, ready, wait_blocked, finish, clean = (
    c[k] for k in ("query","value","denied","start","ready","wait_blocked","finish","clean"))
ADMIN, IDENTITY, P, U, E, AUDIT, SCOPE = (
    c[k] for k in ("ADMIN","IDENTITY","P","U","E","AUDIT","SCOPE"))
G, PREF = c["G"], c["PREF"]
SETTINGS = "public.kg_chart_settings"
PRIV = c["PRIVATE"]
PRIVATE_WORD = "10000000-0000-4000-8000-000000000004"
PRIVATE_GRANTS = """ARRAY['my'],'[{"language_code":"my","topic_id":"friends_names"}]'::jsonb,ARRAY['chart','quiz.words']"""
ENROLL = "public.kg_chart_f3a_enroll_restricted"
BASE_ROLE = "SET ROLE authenticated;"
SEED = {
    1:"orphan-membership",2:"old-history-race",3:"clean",4:"malformed",5:"duplicate-unapproved",
    6:"duplicate-unapproved",7:"legacy",8:"ambiguous",9:"ambiguous",10:"ambiguous-admin",
    11:"ambiguous-admin",12:"rc-history-race",13:"rr-fence",14:"membership-race",
    15:"explicit-later-membership",16:"unrelated-member",17:"rollback",18:"malformed-wildcard"
}


def uid(n):
    return f"999f3100-0000-4000-8000-{n:012d}"


def email(n):
    return "rv31-"+SEED[n]+"@example.invalid"


def who(n,admin=False):
    return IDENTITY.replace(c["UID"],uid(n)).replace("'no'","'yes'" if admin else "'no'")


def enroll(n,grants=SCOPE):
    return f"SELECT {ENROLL}('{uid(n)}','{email(n)}',{grants});"


def rule(n,topic="friends_names",lang="my",**extra):
    return dict(topic_id=topic,language_code=lang,emails=[email(n).upper()],**extra)


def append_rule(item):
    return f"UPDATE {SETTINGS} SET value=value||{c['j']([item])} WHERE key='private_lessons';"


def add_member(n, groups=None):
    # Extend the existing private friends_names rule. Adding a second
    # conflicting rule would hide the topic even from an allowed member.
    email_values=c["j"]([email(n).upper()])
    extra="" if groups is None else "||"+c["j"]({"sentence_groups":groups})
    return f"""UPDATE {SETTINGS} SET value=(
      SELECT jsonb_agg(CASE WHEN x->>'topic_id'='friends_names' AND x->>'language_code'='my'
        THEN jsonb_set(x,'{{emails}}',coalesce(x->'emails','[]'::jsonb)||{email_values}){extra}
        ELSE x END ORDER BY ord)
      FROM jsonb_array_elements(value) WITH ORDINALITY AS e(x,ord))
      WHERE key='private_lessons';"""


def private_read(n):
    return who(n)+f"SELECT count(*) FROM public.kg_chart_vocabulary WHERE id='{PRIVATE_WORD}';"


def fingerprint():
    f=c["fingerprint"]()
    f["private_rules"]=value(f"SELECT value::text FROM {SETTINGS} WHERE key='private_lessons';")
    return f


def absent(n):
    assert value(f"""SELECT NOT EXISTS(SELECT 1 FROM {U} WHERE email='{email(n)}')
      AND NOT EXISTS(SELECT 1 FROM {P} WHERE email='{email(n)}')
      AND NOT EXISTS(SELECT 1 FROM {E} WHERE owner_id='{uid(n)}' OR email='{email(n)}')
      AND NOT EXISTS(SELECT 1 FROM {AUDIT} WHERE email='{email(n)}');""")=="t"


def pre_seed():
    # Existing ambiguous approved accounts were inserted BEFORE the F3A
    # admission guard. Create the remaining unapproved identities normally.
    rows=[]
    for n in (1,2,3,4,5,6,12,13,14,15,16,17,18):
        address=email(n).upper() if n==6 else email(n)
        rows.append(f"('{uid(n)}','{address}',{'NULL' if n==6 else 'now()'})")
    query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES"+",".join(rows)+";")


def before():
    pre_seed()
    baseline=fingerprint()
    # The old unbound branch admits both confirmed duplicate operators
    # and treats a confirmed/unconfirmed duplicate administrator as admin.
    for n in (8,9):
        assert value(who(n)+"SELECT public.kg_chart_is_allowed();")=="t"
        assert c["snapshot"](uid(n))["mode"]=="legacy"
    assert value(who(10,True)+"SELECT public.kg_chart_is_admin() AND public.kg_chart_is_allowed();")=="t"
    assert c["snapshot"](uid(7))["mode"]=="legacy"
    print("RV31_BEFORE_AMBIGUOUS_APPROVED_IDENTITY_ADMISSION_REPRODUCED",flush=True)

    # An email-only private membership with no approved account/history
    # can be inherited by fresh enrollment. Test real RLS, then roll back.
    result=value("BEGIN;"+add_member(1)+ADMIN+enroll(1,PRIVATE_GRANTS)+
                 private_read(1)+"ROLLBACK;")
    assert result=="1",result
    absent(1)
    # Old review digest fails to include a membership-only edit for a
    # historical legacy target without a profile or UID-linked history.
    m=c["review"](uid(7),email(7))
    after=json.loads(value("BEGIN;"+add_member(7)+ADMIN+
                           c["review_sql"](uid(7),email(7))+"ROLLBACK;"))
    assert after==m,(after["digest"],m["digest"])
    assert fingerprint()==baseline
    print("RV31_BEFORE_ORPHAN_MEMBERSHIP_RLS_AND_MISSING_REVIEW_DIGEST_REPRODUCED",flush=True)

    # Shared-gate history import commits after a repeatable-read enrollment
    # took its snapshot, but does not update the gate tuple. Show the old
    # wrapper admits the now-historical account. Roll back the enrollment;
    # retain only the invented historical preference row for later denial.
    holder=waiter=None
    try:
        holder=start("rv31_before_history","BEGIN;"+
                     f"INSERT INTO {PREF}(user_id,audio_voice) VALUES('{uid(2)}','m');SELECT 'f2_ready';",hold=True)
        ready(holder)
        waiter=start("rv31_before_rr",ADMIN+"BEGIN ISOLATION LEVEL REPEATABLE READ;"+
                     f"SELECT count(*) FROM {PREF};"+enroll(2)+"SELECT 'f2_ready';",hold=True)
        wait_blocked("rv31_before_rr","rv31_before_history")
        finish(holder,"COMMIT;")
        ready(waiter)
        finish(waiter,"ROLLBACK;")
        absent(2)
        assert value(f"SELECT audio_voice FROM {PREF} WHERE user_id='{uid(2)}';")=="m"
    finally:
        clean(waiter,holder)
    print("RV31_BEFORE_STALE_REPEATABLE_READ_ENROLLMENT_REPRODUCED",flush=True)


def ambiguous_and_clean():
    before=fingerprint()
    for n in (8,9,10,11):
        identity=who(n,admin=n in (10,11))
        assert value(identity+"SELECT public.kg_chart_is_allowed() OR public.kg_chart_is_admin();")=="f"
        denied(identity+"SELECT public.kg_chart_u3_my_access_snapshot();","42501")
        assert value(identity+"SELECT count(*) FROM public.kg_chart_vocabulary;")=="0"
    denied(who(10,True)+enroll(3),"42501")
    denied(ADMIN+c["review_sql"](uid(8),email(8)),"42501")
    denied(ADMIN+enroll(5),"42501")
    assert fingerprint()==before
    assert c["snapshot"](uid(7))["mode"]=="legacy"
    reviewer=IDENTITY.replace(c["UID"],"dddddddd-dddd-4ddd-8ddd-dddddddddddd")
    assert value(reviewer+"SELECT public.kg_chart_is_allowed() AND public.kg_chart_u3b2_is_legacy();")=="t"
    assert value(ADMIN+"SELECT public.kg_chart_is_admin() AND public.kg_chart_is_allowed();")=="t"
    for role in ("anon","authenticated","service_role"):
        for sig in (PRIV+"rv31_private_membership(text)",PRIV+"f3c_manifest(uuid,text)",
                    "public.kg_chart_f3c_enroll_internal(uuid,text,text[],jsonb,text[])"):
            assert value(f"SELECT has_function_privilege('{role}','{sig}','EXECUTE');")=="f"
    print("RV31_AMBIGUOUS_IDENTITY_DENIAL_UNIQUE_LEGACY_AND_PRIVILEGES_PASS",flush=True)


def membership_review():
    # An orphan membership cannot be inherited even with an exact topic
    # grant. Case-insensitive and wildcard rules, including sentence groups.
    for setup in (add_member(1), append_rule({"emails":["  "+email(1).upper()+"  "],"sentence_groups":["food"]})):
        before=fingerprint()
        denied("BEGIN;"+setup+ADMIN+enroll(1,PRIVATE_GRANTS)+"COMMIT;","42501")
        assert fingerprint()==before
        absent(1)
    query(add_member(1))
    before=fingerprint()
    denied(ADMIN+enroll(1,PRIVATE_GRANTS),"42501")
    assert fingerprint()==before
    absent(1)
    denied(ADMIN+c["review_sql"](uid(1),email(1)),"42501")
    assert value(private_read(1))=="0"
    # Historical unique operator: changes relevant to that email must
    # change the review digest, including adding and removing memberships.
    m0=c["review"](uid(7),email(7))
    assert m0["sources"]["private_memberships"]["count"]==0,m0
    query(add_member(7,["food"]))
    m1=c["review"](uid(7),email(7))
    assert m1["sources"]["private_memberships"]["count"]==1
    assert m1["digest"]!=m0["digest"] and m1["blockers"]==[]
    assert set(m1["sources"]["private_memberships"])=={"count","digest"}
    assert m1==c["review"](uid(7),email(7),ADMIN+"SET TIME ZONE 'Asia/Tokyo';")
    before=fingerprint()
    denied(ADMIN+c["adopt"](uid(7),email(7),m0,PRIVATE_GRANTS),"40001")
    assert fingerprint()==before
    # Change a matching rule's group list without changing the count.
    query(f"UPDATE {SETTINGS} SET value=(SELECT jsonb_agg(CASE WHEN x->'emails' ? {c['lit'](email(7).upper())} THEN x||'{{\"sentence_groups\":[\"food\",\"other\"]}}'::jsonb ELSE x END ORDER BY ord) FROM jsonb_array_elements(value) WITH ORDINALITY AS e(x,ord)) WHERE key='private_lessons';")
    m2=c["review"](uid(7),email(7))
    assert m2["digest"]!=m1["digest"] and m2["sources"]["private_memberships"]["count"]==1
    before=fingerprint()
    denied(ADMIN+c["adopt"](uid(7),email(7),m1,PRIVATE_GRANTS),"40001")
    assert fingerprint()==before
    # A verified historical owner can explicitly attest to that exact
    # reviewed membership and reconcile; no rule is silently rewritten.
    rules=value(f"SELECT value FROM {SETTINGS} WHERE key='private_lessons';")
    result=json.loads(value(ADMIN+c["adopt"](uid(7),email(7),m2,PRIVATE_GRANTS,
                               evidence="fixture:reviewed-identity-and-private-membership")))
    assert result["revision"]==2
    assert c["snapshot"](uid(7))["mode"]=="restricted"
    assert value(private_read(7))=="1"
    assert value(f"SELECT value FROM {SETTINGS} WHERE key='private_lessons';")==rules
    stored=json.loads(value(f"SELECT manifest FROM {c['C']} WHERE owner_id='{uid(7)}';"))
    assert stored==m2
    # Unrelated memberships do not block a genuinely clean fresh account.
    query(add_member(16))
    result=json.loads(value(ADMIN+enroll(3)))
    assert result["revision"]==2 and c["snapshot"](uid(3))["mode"]=="restricted"
    print("RV31_ORPHAN_PRIVATE_MEMBERSHIP_STALE_REVIEW_AND_EXPLICIT_HISTORICAL_ADOPTION_PASS",flush=True)


def malformed():
    for bad in (None,{"emails":[]},[None],[{"emails":None}],[{"emails":[17]}],
                [{"language_code":"ja","emails":[],"sentence_groups":[False]}],
                [{"topic_id":42,"emails":[]}],[{"language_code":True,"emails":[]}]):
        before=fingerprint()
        setup=f"UPDATE {SETTINGS} SET value={c['j'](bad)} WHERE key='private_lessons';"
        denied("BEGIN;"+setup+ADMIN+enroll(4)+"COMMIT;","42501")
        absent(4)
        assert fingerprint()==before
        # Inspect an unbound approved historical account, not an unapproved
        # one. The existing student2 fixture is still unbound and unique.
        m=json.loads(value("BEGIN;"+setup+ADMIN+c["review_sql"](
            "cccccccc-cccc-4ccc-8ccc-cccccccccccc","student2@example.invalid")+"ROLLBACK;"))
        assert "malformed_private_membership" in m["blockers"],m["blockers"]
        assert fingerprint()==before
    print("RV31_MALFORMED_PRIVATE_RULES_FAIL_CLOSED_WITHOUT_MUTATION_PASS",flush=True)


def races():
    # The committed historical row from the baseline is now rejected.
    before=fingerprint()
    denied(ADMIN+enroll(2),"42501")
    assert fingerprint()==before
    for isolation in ("REPEATABLE READ","SERIALIZABLE"):
        denied(ADMIN+f"BEGIN ISOLATION LEVEL {isolation};"+enroll(13)+"COMMIT;","40001")
        absent(13)
    assert fingerprint()==before
    # RC waiter observes a historical writer that committed while it
    # waited. RR/serializable have already been shown to reject before
    # touching the gate; they cannot use a stale history snapshot.
    holder=waiter=None
    try:
        holder=start("rv31_history_writer","BEGIN;"+
            f"INSERT INTO {PREF}(user_id,audio_voice) VALUES('{uid(12)}','m');SELECT 'f2_ready';",hold=True)
        ready(holder)
        waiter=start("rv31_history_enroller",ADMIN+"BEGIN;"+enroll(12)+"COMMIT;")
        wait_blocked("rv31_history_enroller","rv31_history_writer")
        finish(holder,"COMMIT;")
        finish(waiter,state="42501")
        absent(12)
        assert value(f"SELECT audio_voice FROM {PREF} WHERE user_id='{uid(12)}';")=="m"
    finally:
        clean(waiter,holder)
    # A private settings edit is an existing exclusive authorization
    # source. An editor-first admission sees the newly committed member.
    holder=waiter=None
    try:
        holder=start("rv31_membership_editor","BEGIN;"+add_member(14)+"SELECT 'f2_ready';",hold=True)
        ready(holder)
        waiter=start("rv31_membership_enroller",ADMIN+"BEGIN;"+enroll(14,PRIVATE_GRANTS)+"COMMIT;")
        wait_blocked("rv31_membership_enroller","rv31_membership_editor")
        finish(holder,"COMMIT;")
        finish(waiter,state="42501")
        absent(14)
        assert value(private_read(14))=="0"
    finally:
        clean(waiter,holder)
    # New clean admission does not imply private membership. An explicit
    # later administrator edit remains a normal permission publication.
    result=json.loads(value(ADMIN+enroll(15,PRIVATE_GRANTS)))
    assert result["revision"]==2 and value(private_read(15))=="0"
    query(ADMIN+add_member(15))
    assert c["snapshot"](uid(15))["revision"]==3 and value(private_read(15))=="1"
    before=fingerprint()
    query(ADMIN+"BEGIN;"+enroll(17)+"ROLLBACK;")
    absent(17)
    assert fingerprint()==before
    print("RV31_HISTORY_AND_PRIVATE_EDIT_RACES_ISOLATION_ROLLBACK_AND_EXPLICIT_GRANT_PASS",flush=True)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("stage",choices=("before","after"))
    stage=parser.parse_args().stage
    assert value("SELECT current_database();")=="kg_u4b2_fixture"
    if stage=="before":
        before()
    else:
        ambiguous_and_clean()
        membership_review()
        malformed()
        races()
        print("RV31_FIXTURE_ONLY_PASS: historical identities and private membership retained; no hosted activation",flush=True)


if __name__=="__main__":
    main()
