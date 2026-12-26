#!/usr/bin/env python3
"""Disposable PostgreSQL gate order only; no production target."""
import importlib.util
import json
from pathlib import Path
spec=importlib.util.spec_from_file_location('fixture',Path(__file__).with_name('ol1b-concurrency.py'))
f=importlib.util.module_from_spec(spec)
spec.loader.exec_module(f)
ASSET='e2000000-0000-0000-0000-000000000011'
def media(rev):
    return f"public.kg_chart_ol2_my_chart_media({rev},'ja','food','{f.VOCAB}','audio','f')"
try:
    f.setup()
    f.run(f"""INSERT INTO kg_chart_ol1b_private.online_chart_media(asset_id,word_id,language_code,topic_id,kind,voice,expected_source,mime_type)
      VALUES('{ASSET}','{f.VOCAB}','ja','food','audio','f','Rice Japanese','audio/mpeg');
      UPDATE kg_chart_ol1b_private.online_chart_media SET state='verified',byte_size=11,sha256_hex=repeat('a',64),
      verified_at=now(),verification_receipt_sha256=repeat('b',64) WHERE asset_id='{ASSET}';""")
    rev=f.state()['revision']
    reader=f.Session('media-read-first',f.JAPANESE)
    assert json.loads(reader.query('SELECT '+media(rev)+';'))['asset_id']==ASSET
    writer=f.Session('media-disable-after-read',f.ADMIN)
    writer.waiting(f"RESET ROLE; UPDATE kg_chart_ol1b_private.online_chart_media SET state='disabled' WHERE asset_id='{ASSET}';")
    f.blocked(writer,reader)
    reader.finish(commit=True)
    writer.finish()
    assert f.committed('SELECT '+media(rev)+' IS NULL;',f.JAPANESE)=='t'
    editor=f.Session('media-source-first',f.ADMIN)
    editor.query("UPDATE public.kg_chart_vocabulary_translations SET native_text=native_text||' changed' WHERE vocabulary_id='"+f.VOCAB+"' AND language_code='ja' RETURNING language_code;")
    reader=f.Session('media-after-source',f.JAPANESE)
    reader.waiting('SELECT '+media(rev)+';')
    f.blocked(reader,editor)
    editor.finish(commit=True)
    reader.finish('40001')
    rev=f.state()['revision']
    closer=f.Session('media-revoke-first',f.ADMIN)
    closer.query(f.lifecycle(rev,'revoked'))
    reader=f.Session('media-after-revoke',f.JAPANESE)
    reader.waiting('SELECT '+media(rev)+';')
    f.blocked(reader,closer)
    closer.finish(commit=True)
    reader.finish('42501')
    print('OL2_MEDIA_CONCURRENCY_PASS')
finally:
    for p in f.PROCESSES:
        if p.poll() is None:
            p.kill()
            p.wait(timeout=5)
