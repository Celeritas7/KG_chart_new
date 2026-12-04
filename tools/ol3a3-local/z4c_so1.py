#!/usr/bin/env python3
"""SO1 characterization: actual compiled App and native local Auth, fictional identities only."""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile
import json

from foundation import API, ROOT, Local, require
from z4a_browser import check_source as check_previous
from z2_acceptance import (ADOPT_REVIEW, ADOPT, login, rpc, target, selection,
                            assert_scope, activate_fixture_only, digest_rows, HISTORY_TABLES)

BASE = '4669c497797f282499eb8bbd9df610354b8405e7'
SCRIPT = 'tools/ol3a3-local/z4c_so1_browser.mjs'
EXPECTED = {
    SCRIPT,
    'tools/ol3a3-local/z4c_so1.py',
    '.github/workflows/kg-ol3a3-z4c-so1.yml',
    'docs/OL-3A3-Z4C-SO1-LOGOUT.md',
}


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True)


def check_source():
    # This probe is intentionally limited to the immutable baseline. A later
    # correction needs its own reviewed source contract and positive gate.
    require(set(git('diff', '--name-status', BASE, 'HEAD').splitlines())
            == {'A\t' + path for path in EXPECTED}, 'SO1 probe scope drift')
    git('diff', '--check', BASE, 'HEAD')
    require(subprocess.run(['git', 'diff', '--quiet', 'HEAD'], cwd=ROOT).returncode == 0,
            'Unreviewed tracked changes')
    check_previous()
    print('OL3A3_SO1_SOURCE_PASS: baseline app, lock, SQL and prior harness unchanged', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check-source', action='store_true')
    args = parser.parse_args()
    check_source()
    if args.check_source:
        return
    require(os.environ.get('GITHUB_ACTIONS') == 'true'
            and os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted',
            'SO1 runs only in disposable GitHub-hosted CI')
    with tempfile.TemporaryDirectory(prefix='kg-ol3a3-so1-') as tmp:
        local = Local(Path(tmp))
        try:
            local.start()
            ids = local.provision()
            local.pg((ROOT / 'sql/kg-chart-ol3a3-z2a-gateway-conflicts.sql').read_text())
            local.smoke(ids)
            activate_fixture_only(local)
            admin = login(local, ids, 'admin')
            accounts = {}
            for who, lang in (('japanese', 'ja'), ('burmese', 'my')):
                person = target(ids, who)
                review = rpc(local, admin['access'], ADOPT_REVIEW, person)
                result = rpc(local, admin['access'], ADOPT, dict(person,
                    p_review_digest=review['digest'],
                    p_review_reference='Fictional SO1 browser ownership review',
                    p_expected_revision=review['revision'], **selection(lang)))
                session = login(local, ids, who)
                revision = assert_scope(local, session['access'], person['p_uid'], lang)
                require(result['revision'] == revision, 'Fictional adoption readback mismatch')
                accounts[lang] = {'email': person['p_email'], 'uid': person['p_uid'],
                                  'revision': revision}
            before = digest_rows(local, ['public.' + t for t in HISTORY_TABLES])
            cfg = {'api': API, 'anon': local.anon, 'password': local.password,
                   'accounts': accounts, 'admin': admin['access']}
            env = dict(local.env)
            browsers = os.environ.get('PLAYWRIGHT_BROWSERS_PATH')
            require(browsers and Path(browsers).is_dir(), 'Pinned browser install missing')
            env['PLAYWRIGHT_BROWSERS_PATH'] = browsers
            result = subprocess.run(['node', str(ROOT / SCRIPT)], cwd=ROOT, env=env,
                                    input=json.dumps(cfg), text=True, timeout=360)
            require(result.returncode == 0, 'SO1 probe incomplete')
            require(digest_rows(local, ['public.' + t for t in HISTORY_TABLES]) == before,
                    'SO1 probe changed retained learning history')
            require(local.pg("SELECT count(*)=0 FROM kg_chart_ol1b_private.operation_context;") == 't',
                    'Managed operation context leaked')
            require(local.pg("""SELECT count(*)=2 AND
              count(*) FILTER(WHERE state='active' AND ready)=2
              FROM kg_chart_ol1b_private.learners;""") == 't', 'Managed grants changed during logout')
            print('OL3A3_SO1_DB_CHECKS_COMPLETE: fictional grants and history retained', flush=True)
        finally:
            local.cleanup()


if __name__ == '__main__':
    main()
