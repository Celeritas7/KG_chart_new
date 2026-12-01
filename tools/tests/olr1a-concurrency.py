#!/usr/bin/env python3
"""Real multi-session first admission, disposable PostgreSQL only."""
import importlib.util
import json
from pathlib import Path

spec=importlib.util.spec_from_file_location('fixture',Path(__file__).with_name('ol1b-concurrency.py'))
f=importlib.util.module_from_spec(spec)
spec.loader.exec_module(f)
f.CONTAINER='kg-olr1a-test-db'
A=f.ADMIN
targets=[(f'10000000-0000-0000-0000-{i:012d}',f'fresh-race-{i}@example.invalid') for i in range(10,15)]
def review(u,e):
    return f"SELECT public.kg_chart_olr1a_review_new_learner('{u}','{e}');"
def request(u,e,d,lang='ja'):
    return (f"SELECT public.kg_chart_olr1a_enroll_new_learner('{u}','{e}','{d}',"
            f"'fictional concurrent identity review',0,ARRAY['{lang}'],"
            f"'[{{\"language_code\":\"{lang}\",\"topic_id\":\"food\"}}]');")
def digest(u,e):
    return json.loads(f.committed(review(u,e),A))['review_digest']
def raw_scope(u):
    return json.loads(f.committed("""SELECT jsonb_build_object(
      'admitted',public.kg_chart_is_allowed(),
      'languages',coalesce((SELECT jsonb_agg(code ORDER BY code) FROM public.kg_chart_languages),'[]'),
      'translations',(SELECT count(*) FROM public.kg_chart_vocabulary_translations));""",u))
def empty(u):
    assert raw_scope(u)=={'admitted':False,'languages':[],'translations':0}
def assert_no_rows(u,e):
    assert f.run(f"""SELECT NOT EXISTS(SELECT 1 FROM kg_chart_ol1b_private.learners WHERE uid='{u}')
       AND NOT EXISTS(SELECT 1 FROM kg_chart_ol1b_private.anchors WHERE email='{e}')
       AND NOT EXISTS(SELECT 1 FROM public.kg_chart_users WHERE email='{e}')
       AND NOT EXISTS(SELECT 1 FROM public.kg_chart_access_profiles WHERE email='{e}');""")=='t'
catalog="SELECT public.kg_chart_ol2_my_chart_catalog();"
try:
    assert f.run('SELECT current_database()')==f.DB
    assert f.run('SELECT count(*) FROM kg_chart_ol1b_private.learners')=='0'
    f.run("ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;")
    f.run("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES "+','.join(f"('{u}','{e}',now())" for u,e in targets)+";")
    # A pre-existing transaction sees no admission; a fresh positive read
    # blocks on the shared gate and sees only the committed restricted state.
    u,e=targets[0];d=digest(u,e);empty(u)
    old=f.Session('r1a-old-repeatable-read',u,'REPEATABLE READ')
    assert old.query('SELECT count(*) FROM public.kg_chart_vocabulary_translations;')=='0'
    writer=f.Session('r1a-enroll-first',A)
    assert json.loads(writer.query(request(u,e,d)))['revision']==1
    empty(u)
    assert old.query('SELECT count(*) FROM public.kg_chart_vocabulary_translations;')=='0'
    reader=f.Session('r1a-catalog-after-enroll',u)
    reader.waiting(catalog);f.blocked(reader,writer)
    duplicate=f.Session('r1a-duplicate',A)
    duplicate.waiting(request(u,e,d))
    # A queued reader can soft-block the second writer; verify an actual
    # dependency path to the uncommitted enrollment rather than assume
    # PostgreSQL reports the writer as the immediate blocker.
    deadline=f.time.monotonic()+10
    while f.time.monotonic()<deadline:
        dependency=f.run(f"""WITH RECURSIVE chain(pid) AS (
          SELECT {duplicate.pid}::integer UNION
          SELECT unnest(pg_blocking_pids(chain.pid)) FROM chain)
          SELECT EXISTS(SELECT 1 FROM chain WHERE pid={writer.pid});""")
        if dependency=='t':
            break
        assert duplicate.proc.poll() is None,'Duplicate writer exited before original commit'
        f.time.sleep(0.05)
    else:
        raise AssertionError('No actual duplicate-to-enrollment blocking chain observed')
    writer.finish(commit=True)
    result=json.loads(reader.finish())
    assert result['owner_id']==u and result['permission_revision']==1 and [x['code'] for x in result['languages']]==['ja'],result
    duplicate.finish('42501')
    assert old.query('SELECT count(*) FROM public.kg_chart_vocabulary_translations;')=='0'
    old.finish(commit=True)
    assert raw_scope(u)=={'admitted':True,'languages':['ja'],'translations':2}
    # Rollback after the complete function has returned: never expose
    # intermediate rows; the waiting read denies and exact fresh retry works.
    u,e=targets[1];d=digest(u,e)
    writer=f.Session('r1a-rollback-enroll',A);writer.query(request(u,e,d,'my'))
    empty(u)
    reader=f.Session('r1a-catalog-after-rollback',u);reader.waiting(catalog);f.blocked(reader,writer)
    writer.send('ROLLBACK;');writer.proc.stdin.close();writer.proc.stdin=None;writer.finish()
    reader.finish('42501');assert_no_rows(u,e);empty(u)
    assert digest(u,e)==d
    assert json.loads(f.committed(request(u,e,d,'my'),A))['mode']=='restricted'
    assert raw_scope(u)=={'admitted':True,'languages':['my'],'translations':2}
    # Identity editor first: the exclusive gate orders review/identity changes.
    # Duplicate confirmed/unconfirmed case-folded identities both deny.
    u,e=targets[2];d=digest(u,e)
    editor=f.Session('r1a-auth-edit-first',A)
    editor.send('RESET ROLE;')
    assert editor.query(f"UPDATE auth.users SET email_confirmed_at=NULL WHERE id='{u}' RETURNING id;")==u
    writer=f.Session('r1a-enroll-after-auth-edit',A);writer.waiting(request(u,e,d));f.blocked(writer,editor)
    editor.finish(commit=True);writer.finish('42501')
    assert_no_rows(u,e);empty(u)
    # Enrollment first: concurrent identity email transfer cannot invalidate
    # or replace the retained binding.
    u,e=targets[3];d=digest(u,e)
    writer=f.Session('r1a-enroll-before-transfer',A);writer.query(request(u,e,d))
    editor=f.Session('r1a-auth-transfer-after-enroll',A)
    editor.send('RESET ROLE;')
    editor.waiting(f"UPDATE auth.users SET email='other-race@example.invalid' WHERE id='{u}';")
    f.blocked(editor,writer);writer.finish(commit=True);editor.finish('42501')
    assert raw_scope(u)=={'admitted':True,'languages':['ja'],'translations':2}
    # Genuine source change after review is not silently rebased.
    u,e=targets[4];d=digest(u,e)
    f.run("UPDATE public.kg_chart_topic_translations SET title_native=title_native||' revised' WHERE language_code='ja' AND topic_id='food';")
    writer=f.Session('r1a-stale-review',A);writer.waiting(request(u,e,d));writer.finish('40001')
    assert_no_rows(u,e);empty(u)
    print('OLR1A_CONCURRENCY_PASS: old snapshot denied, blocked positive read, duplicate, rollback, identity edit/transfer and stale digest')
finally:
    for p in f.PROCESSES:
        if p.poll() is None:
            p.kill()
            p.wait(timeout=5)
