#!/usr/bin/env python3
"""Z4A: native local Auth + real browser/App; no Google credentials or hosted calls."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

from foundation import API, ROOT, Local, require, source_check
from z2_acceptance import (ADOPT_REVIEW, ADOPT, login, rpc, target, selection,
                            assert_scope, activate_fixture_only, digest_rows, HISTORY_TABLES)

BASE = '1bd45f9ea6259d413ec6819369be5b5dc856365f'
BUNDLE_SHA = '455c2a370c06d185cb0fbd26b6c2981531b7b90da44fb13343ef1e890904f9bb'
SCRIPT = 'tools/ol3a3-local/z4a_browser.mjs'


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT)


def check_source():
    expected = {'tools/ol3a3-local/z4a_browser.py', SCRIPT,
                '.github/workflows/kg-ol3a3-z4a-browser.yml',
                'docs/OL-3A3-Z4-BROWSER-OAUTH-REVIEW.md'}
    if git('merge-base', 'origin/main', 'HEAD').decode().strip() == BASE:
        changes = git('diff', '--name-status', BASE, 'HEAD').decode().splitlines()
        require(set(changes) == {'A\t' + path for path in expected}, 'Z4A changed unreviewed files')
        git('diff', '--check', BASE, 'HEAD')
    for path in ('index.html', 'kg-chart-admin.html', 'offline/runtime.js',
                 'package.json', 'package-lock.json', 'tools/ol3a3-local/foundation.py',
                 'tools/ol3a3-local/z2_acceptance.py', 'tools/ol3a3-local/z3_edge_acceptance.py',
                 'tools/build-ol3z2a-review.py', 'sql/kg-chart-ol3a3-z2a-gateway-conflicts.sql'):
        require((ROOT / path).read_bytes() == git('show', BASE + ':' + path), 'Reviewed source drift: ' + path)
    src = (ROOT / 'index.html').read_text()
    for flag in ('CHART', 'MEDIA', 'PATH', 'RATING', 'AUDIO_PREFS', 'FLAGS', 'QUIZ', 'PICTURE_QUIZ'):
        require('const KG_OL2_ONLINE_' + flag + '_ENABLED = false;' in src, 'Release flag changed')
    require('const U3C1_SCOPED_UI_ENABLED = false;' in src, 'Historical scoped flag changed')
    require(not (ROOT / 'supabase/config.toml').exists(), 'Unexpected hosted CLI config')
    source_check()
    bundle = subprocess.check_output(['python3', str(ROOT / 'tools/build-ol3z2a-review.py'), '--bundle'], cwd=ROOT)
    require(hashlib.sha256(bundle).hexdigest() == BUNDLE_SHA, 'Reviewed inactive bundle drift')
    print('OL3A3_Z4A_SOURCE_PASS: original app, SDK lock, Z1/Z2/Z3 and inactive bundle preserved', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check-source', action='store_true')
    args = parser.parse_args()
    check_source()
    if args.check_source:
        return
    require(os.environ.get('GITHUB_ACTIONS') == 'true'
            and os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted',
            'Run automated browser acceptance only on disposable GitHub-hosted runner')
    with tempfile.TemporaryDirectory(prefix='kg-ol3a3-z4a-') as tmp:
        local = Local(Path(tmp))
        try:
            local.start()
            ids = local.provision()
            local.pg((ROOT / 'sql/kg-chart-ol3a3-z2a-gateway-conflicts.sql').read_text())
            local.smoke(ids)
            activate_fixture_only(local)
            admin = login(local, ids, 'admin')
            a = admin['access']
            accounts = {}
            # Two separate historical fictional learners; outsider remains
            # confirmed but unapproved for the negative browser sign-in.
            for who, lang in (('japanese', 'ja'), ('burmese', 'my')):
                person = target(ids, who)
                review = rpc(local, a, ADOPT_REVIEW, person)
                result = rpc(local, a, ADOPT, dict(person,
                    p_review_digest=review['digest'],
                    p_review_reference='Fictional Z4A browser ownership review',
                    p_expected_revision=review['revision'], **selection(lang)))
                session = login(local, ids, who)
                revision = assert_scope(local, session['access'], person['p_uid'], lang)
                require(result['revision'] == revision, 'Fictional adoption readback mismatch')
                accounts[lang] = {'email': person['p_email'], 'uid': person['p_uid'],
                                  'revision': revision}
            before = digest_rows(local, ['public.' + t for t in HISTORY_TABLES])
            cfg = {'api': API, 'anon': local.anon, 'password': local.password,
                   'accounts': accounts, 'admin': a}
            # The admin bearer stays in the Node process, not page scripts,
            # browser storage, URL, process arguments or logs. No service key.
            env = dict(local.env)
            browsers = os.environ.get('PLAYWRIGHT_BROWSERS_PATH')
            require(browsers and Path(browsers).is_dir(), 'Pinned browser install missing')
            env['PLAYWRIGHT_BROWSERS_PATH'] = browsers
            result = subprocess.run(['node', str(ROOT / SCRIPT)], cwd=ROOT, env=env,
                                    input=json.dumps(cfg), text=True, timeout=240)
            require(result.returncode == 0, 'Actual browser acceptance failed')
            require(digest_rows(local, ['public.' + t for t in HISTORY_TABLES]) == before,
                    'Browser test changed retained KG learning history')
            require(local.pg("SELECT count(*)=0 FROM kg_chart_ol1b_private.operation_context;") == 't',
                    'Managed operation context leaked')
            require(local.pg("""SELECT count(*)=2 AND
              count(*) FILTER(WHERE state='active' AND ready)=1 AND
              count(*) FILTER(WHERE state='revoked' AND ready)=1
              FROM kg_chart_ol1b_private.learners;""") == 't', 'Final managed lifecycle mismatch')
            print('OL3A3_Z4A_ACCEPTANCE_PASS: real browser/SDK/Auth/REST; retained history; Google OAuth pending', flush=True)
        finally:
            local.cleanup()


if __name__ == '__main__':
    main()
