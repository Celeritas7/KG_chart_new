#!/usr/bin/env python3
"""Real gate-order tests in disposable database only."""
import importlib.util
import json
from pathlib import Path
spec=importlib.util.spec_from_file_location('fixture',Path(__file__).with_name('ol1b-concurrency.py'))
f=importlib.util.module_from_spec(spec)
spec.loader.exec_module(f)
def read():
    return f"SELECT public.kg_chart_ol2_admin_managed_grants('{f.JAPANESE}','{f.EMAIL}');"
def replace(revision,lang):
    return (f"SELECT public.kg_chart_ol1b_replace_grants('{f.JAPANESE}','{f.EMAIL}',{revision},"
            f"ARRAY['{lang}'],'[{{\"language_code\":\"{lang}\",\"topic_id\":\"food\"}}]',ARRAY['chart']);")
try:
    f.setup()
    rev=f.state()['revision']
    writer=f.Session('ol2-replace-first',f.ADMIN)
    writer.query(replace(rev,'my'))
    reader=f.Session('ol2-read-after-replace',f.ADMIN)
    reader.waiting(read())
    f.blocked(reader,writer)
    writer.finish(commit=True)
    after=json.loads(reader.finish())
    assert after['revision']==rev+1 and after['languages']==['my'],after
    reader=f.Session('ol2-read-first',f.ADMIN)
    assert json.loads(reader.query(read()))['revision']==rev+1
    writer=f.Session('ol2-replace-after-read',f.ADMIN)
    writer.waiting(replace(rev+1,'ja'))
    f.blocked(writer,reader)
    reader.finish(commit=True)
    writer.finish()
    assert json.loads(f.committed(read()))['languages']==['ja']
    rev=f.state()['revision']
    closer=f.Session('ol2-disable-first',f.ADMIN)
    closer.query(f.lifecycle(rev,'disabled'))
    reader=f.Session('ol2-read-after-disable',f.ADMIN)
    reader.waiting(read())
    f.blocked(reader,closer)
    closer.finish(commit=True)
    reader.finish('42501')
    print('OL2_REPLACEMENT_CONCURRENCY_PASS')
finally:
    for p in f.PROCESSES:
        if p.poll() is None:
            p.kill()
            p.wait(timeout=5)
