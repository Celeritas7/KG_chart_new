#!/usr/bin/env python3
"""Actual lock-order tests; import the existing isolated-only OL1B harness."""
import importlib.util
import json
from pathlib import Path

spec=importlib.util.spec_from_file_location('fixture',Path(__file__).with_name('ol1b-concurrency.py'))
f=importlib.util.module_from_spec(spec)
spec.loader.exec_module(f)
def chart(rev):
    return f"SELECT public.kg_chart_ol2_my_chart_topic({rev},'ja','food');"
def catalog():
    return "SELECT public.kg_chart_ol2_my_chart_catalog();"

try:
    f.setup()
    for isolation in ('READ COMMITTED','REPEATABLE READ'):
        rev=f.state()['revision']
        editor=f.Session('ol2-source-first-'+isolation.replace(' ','-'),f.ADMIN)
        assert editor.query("UPDATE public.kg_chart_topic_translations SET title_native=title_native||' updated' WHERE topic_id='food' AND language_code='ja' RETURNING topic_id;")=='food'
        reader=f.Session('ol2-reader-'+isolation.replace(' ','-'),f.JAPANESE,isolation)
        reader.query("SELECT count(*) FROM public.kg_chart_access_profiles;")
        reader.waiting(chart(rev))
        f.blocked(reader,editor)
        editor.finish(commit=True)
        reader.finish('40001')
        assert json.loads(f.committed(catalog(),f.JAPANESE))['permission_revision']==rev+1
    rev=f.state()['revision']
    reader=f.Session('ol2-read-first',f.JAPANESE)
    assert json.loads(reader.query(chart(rev)))['permission_revision']==rev
    editor=f.Session('ol2-edit-after-read',f.ADMIN)
    editor.waiting("UPDATE public.kg_chart_topic_translations SET title_native=title_native||' reader-first' WHERE topic_id='food' AND language_code='ja';")
    f.blocked(editor,reader)
    reader.finish(commit=True)
    editor.finish()
    assert f.state()['revision']==rev+1
    rev=f.state()['revision']
    closer=f.Session('ol2-disable-first',f.ADMIN)
    closer.query(f.lifecycle(rev,'disabled'))
    reader=f.Session('ol2-catalog-after-disable',f.JAPANESE)
    reader.waiting(catalog())
    f.blocked(reader,closer)
    closer.finish(commit=True)
    reader.finish('42501')
    f.regrant()
    rev=f.state()['revision']
    reader=f.Session('ol2-catalog-first',f.JAPANESE)
    assert json.loads(reader.query(catalog()))['permission_revision']==rev
    closer=f.Session('ol2-revoke-after-catalog',f.ADMIN)
    closer.waiting(f.lifecycle(rev,'revoked'))
    f.blocked(closer,reader)
    reader.finish(commit=True)
    closer.finish()
    reader=f.Session('ol2-after-revoke',f.JAPANESE)
    reader.waiting(chart(rev))
    reader.finish('42501')
    print('OL2_CHART_CONCURRENCY_PASS: RC/RR source-first, read-first, disable-first, revoke-after-read, subsequent denial')
finally:
    for process in f.PROCESSES:
        if process.poll() is None:
            process.kill()
            process.wait(timeout=5)
