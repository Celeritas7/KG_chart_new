#!/usr/bin/env python3
"""Actual lifecycle/readback gate orders, disposable fixture only."""
import importlib.util
import json
from pathlib import Path
spec=importlib.util.spec_from_file_location('fixture',Path(__file__).with_name('ol1b-concurrency.py'))
f=importlib.util.module_from_spec(spec)
spec.loader.exec_module(f)
def read():
    return f"SELECT public.kg_chart_ol2_admin_lifecycle_state('{f.JAPANESE}','{f.EMAIL}');"
try:
    f.setup()
    rev=f.state()['revision']
    reader=f.Session('ol2-life-read-first',f.ADMIN)
    assert json.loads(reader.query(read()))['state']=='active'
    writer=f.Session('ol2-life-disable-after-read',f.ADMIN)
    writer.waiting(f.lifecycle(rev,'disabled'))
    f.blocked(writer,reader)
    reader.finish(commit=True)
    writer.finish()
    assert json.loads(f.committed(read()))['state']=='disabled'
    rev=f.state()['revision']
    writer=f.Session('ol2-life-revoke-first',f.ADMIN)
    writer.query(f.lifecycle(rev,'revoked'))
    reader=f.Session('ol2-life-read-after-revoke',f.ADMIN)
    reader.waiting(read())
    f.blocked(reader,writer)
    writer.finish(commit=True)
    after=json.loads(reader.finish())
    assert after['state']=='revoked' and after['revision']==rev+1 and after['last_transition']['from_state']=='disabled',after
    rev=f.state()['revision']
    writer=f.Session('ol2-life-restore-first',f.ADMIN)
    writer.query(f"SELECT public.kg_chart_ol1b_learner_lifecycle('{f.JAPANESE}','{f.EMAIL}',{rev},'active',ARRAY['my'],'[{{\"language_code\":\"my\",\"topic_id\":\"food\"}}]',ARRAY['chart']);")
    reader=f.Session('ol2-life-read-after-restore',f.ADMIN)
    reader.waiting(read())
    f.blocked(reader,writer)
    writer.finish(commit=True)
    after=json.loads(reader.finish())
    assert after['state']=='active' and after['revision']==rev+1 and after['languages']==['my'],after
    print('OL2_LIFECYCLE_CONCURRENCY_PASS')
finally:
    for p in f.PROCESSES:
        if p.poll() is None:
            p.kill()
            p.wait(timeout=5)
