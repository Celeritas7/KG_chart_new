#!/usr/bin/env python3
"""Bound this reviewed phase; never rewrite or weaken older regression gates."""
import subprocess

BASE = '7e07413e15480480c3c9014733e8548fcf3b2931'
EXPECTED = {
    '.github/workflows/kg-ol1b-online-authorization.yml',
    'docs/OL-1B-ONLINE-AUTHORIZATION.md',
    'docs/OL-1B-PRODUCTION-INVENTORY.md',
    'sql/kg-chart-ol1b-preflight.sql',
    'sql/kg-chart-ol1b-identity-lifecycle.sql',
    'sql/kg-chart-ol1b-source-authorization.sql',
    'sql/kg-chart-ol1b-learning-saves.sql',
    'tools/build-ol1b-candidate.py',
    'tools/check-ol1b-scope.py',
    'tools/tests/ol1b-production-shape.sql',
    'tools/tests/ol1b-preservation.sql',
    'tools/tests/ol1b-lifecycle.sql',
    'tools/tests/ol1b-authorization.sql',
    'tools/tests/ol1b-saves.sql',
    'tools/tests/ol1b-save-edge-cases.sql',
    'tools/tests/ol1b-concurrency.py',
}


def git(*args):
    return subprocess.check_output(['git', *args], text=True).strip()


if git('merge-base', 'origin/main', 'HEAD') == BASE:
    changes = git('diff', '--name-status', BASE, 'HEAD').splitlines()
    actual = {line.split('\t')[-1] for line in changes}
    if actual != EXPECTED or any(not line.startswith('A\t') for line in changes):
        raise SystemExit(f'OL1B must add only its reviewed files: missing={EXPECTED-actual}, extra={actual-EXPECTED}')
    print('OL1B_SCOPE_PASS: 16 additive paths, exact reviewed main, old application/tests/workflows unchanged')
else:
    print('OL1B historical scope guard: phase base already integrated or superseded')
