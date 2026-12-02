#!/usr/bin/env python3
"""Real gate contention against fictional PostgreSQL; no hosted target accepted."""
import importlib.util
import json
from pathlib import Path

spec = importlib.util.spec_from_file_location('fixture', Path(__file__).with_name('ol1b-concurrency.py'))
f = importlib.util.module_from_spec(spec)
spec.loader.exec_module(f)
f.CONTAINER = 'kg-ol3a2c-db'
u, e, a = f.JAPANESE, f.EMAIL, f.ADMIN
topics = '[{"language_code":"ja","topic_id":"food"}]'
other = '[{"language_code":"my","topic_id":"food"}]'

def state():
    return json.loads(f.run(f"""SELECT jsonb_build_object(
     'revision',(SELECT revision FROM public.kg_chart_access_profiles WHERE email='{e}'),
     'state',(SELECT state FROM kg_chart_ol1b_private.learners WHERE uid='{u}'),
     'features',(SELECT jsonb_agg(feature_key ORDER BY feature_key) FROM public.kg_chart_access_features WHERE email='{e}'),
     'grants',(SELECT jsonb_agg(language_code ORDER BY language_code) FROM public.kg_chart_access_languages WHERE email='{e}'),
     'audit',(SELECT jsonb_agg(to_jsonb(t) ORDER BY revision) FROM public.kg_chart_access_draft_audit t WHERE email='{e}'),
     'lifecycle',(SELECT jsonb_agg(to_jsonb(t) ORDER BY revision) FROM kg_chart_ol1b_private.lifecycle_audit t WHERE uid='{u}'),
     'context',(SELECT count(*) FROM kg_chart_ol1b_private.operation_context));"""))

def replace(rev, lang, feats):
    return f"SELECT public.kg_chart_ol1b_replace_grants('{u}','{e}',{rev},ARRAY['{lang}'],'{topics if lang == 'ja' else other}',{feats});"

def life(rev, dest, feats=None):
    args = '' if feats is None else f",ARRAY['ja'],'{topics}',{feats}"
    return f"SELECT public.kg_chart_ol1b_learner_lifecycle('{u}','{e}',{rev},'{dest}'{args});"

try:
    assert f.run('SELECT current_database()') == f.DB
    assert f.run('SELECT count(*) FROM kg_chart_ol1b_private.learners') == '0'
    f.run("ALTER TABLE public.kg_chart_access_profiles DROP CONSTRAINT kg_ol1a_legacy_only;")
    review = json.loads(f.committed(f"SELECT public.kg_chart_ol1b_review_learner('{u}','{e}');", a))
    publish = f"SELECT public.kg_chart_ol1b_publish_learner('{u}','{e}','{review['digest']}','fictional review',{review['revision']},ARRAY['ja'],'{topics}',ARRAY['chart']);"
    first = f.Session('chart-adoption', a)
    assert json.loads(first.query(publish))['state'] == 'active'
    duplicate = f.Session('competing-adoption', a)
    duplicate.waiting(publish.replace("ARRAY['chart']", "ARRAY['chart','progress']"))
    f.blocked(duplicate, first)
    first.finish(commit=True)
    duplicate.finish('42501')
    start = state()
    assert start['features'] == ['chart'] and len(start['audit']) == len(start['lifecycle']) == 1
    rev = start['revision']
    # Valid publication wins. An unsupported grant with the actual new
    # revision reaches the minimum-release check after the lock is released.
    first = f.Session('chart-replacement', a)
    first.query(replace(rev, 'my', "ARRAY['chart']"))
    bad = f.Session('blocked-progress', a)
    bad.waiting(replace(rev + 1, 'ja', "ARRAY['chart','progress']"))
    f.blocked(bad, first)
    assert state() == start
    first.finish(commit=True)
    bad.finish('22023')
    after = state()
    assert after['revision'] == rev + 1 and after['grants'] == ['my'] and after['features'] == ['chart']
    assert after['audit'][:-1] == start['audit'] and after['lifecycle'] == start['lifecycle']
    # Competing requests at the same revision still obey the stale fence.
    first = f.Session('chart-replace-again', a)
    first.query(replace(after['revision'], 'ja', "ARRAY['chart']"))
    stale = f.Session('stale-replacement', a)
    stale.waiting(replace(after['revision'], 'my', "ARRAY['chart']"))
    f.blocked(stale, first)
    first.finish(commit=True)
    stale.finish('40001')
    next_state = state()
    assert next_state['revision'] == after['revision'] + 1 and next_state['grants'] == ['ja']
    assert next_state['audit'][:-1] == after['audit']
    # Revocation wins. A waiting non-Chart restoration cannot reinsert
    # admission or mutate retained grants, lifecycle or revision.
    first = f.Session('chart-revoke', a)
    first.query(life(next_state['revision'], 'revoked'))
    bad = f.Session('blocked-restore', a)
    bad.waiting(life(next_state['revision'] + 1, 'active', "ARRAY['chart','quiz.say']"))
    f.blocked(bad, first)
    first.finish(commit=True)
    bad.finish('22023')
    closed = state()
    assert closed['state'] == 'revoked' and closed['revision'] == next_state['revision'] + 1
    assert closed['features'] == ['chart'] and closed['audit'][:-1] == next_state['audit']
    assert closed['lifecycle'][:-1] == next_state['lifecycle']
    assert f.run(f"SELECT count(*) FROM public.kg_chart_users WHERE email='{e}'") == '0'
    restored = json.loads(f.committed(life(closed['revision'], 'active', "ARRAY['chart']"), a))
    end = state()
    assert restored['revision'] == end['revision'] == closed['revision'] + 1 and end['state'] == 'active'
    assert end['features'] == ['chart'] and end['context'] == 0
    assert end['audit'][:-1] == closed['audit'] and end['lifecycle'][:-1] == closed['lifecycle']
    print('OL3A2C_CONCURRENCY_PASS: competing adoption, actual gate contention, held grant, stale revision, revoked restoration')
finally:
    for p in f.PROCESSES:
        if p.poll() is None:
            p.kill()
            p.wait(timeout=5)
