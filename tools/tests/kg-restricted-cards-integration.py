#!/usr/bin/env python3
"""Qualify Cards after the existing word-quiz overlay in a disposable PG17 container.

Accepts no database URL or credentials. Never connects to a hosted project.
The unchanged historical bundle builds only the fictional local predecessor.
"""
import hashlib
import posixpath
import re
from pathlib import Path
import shutil
import subprocess
import time
import uuid

ROOT = Path(__file__).resolve().parents[2]
BUNDLE_SHA256 = 'd185d63b1970ebcd223241faab34544db95f355f61d9bd6b54e9b1b7571b850c'


def run(args, *, data=None, check=True):
    result = subprocess.run(args, input=data, capture_output=True, cwd=ROOT)
    if check and result.returncode:
        raise RuntimeError(result.stdout.decode(errors='replace') + result.stderr.decode(errors='replace'))
    return result


def main():
    if not shutil.which('docker'):
        raise SystemExit('Docker is required for this disposable network-isolated fixture; no hosted fallback exists.')
    bundle = run(['python3', 'tools/build-ol3a2c-review.py', '--bundle']).stdout
    if hashlib.sha256(bundle).hexdigest() != BUNDLE_SHA256:
        raise SystemExit('Unchanged predecessor fixture bundle differs.')
    name = 'kg-cards-test-' + uuid.uuid4().hex[:12]
    created = False
    try:
        run(['docker', 'run', '-d', '--name', name, '--network', 'none',
             '-e', 'POSTGRES_PASSWORD=synthetic-ci-only', '-e', 'POSTGRES_DB=kg_ol1a_fixture',
             '--mount', f'type=bind,source={ROOT},target=/repo,readonly', 'postgres:17-alpine'])
        created = True

        def sql(database, data=None, path=None, check=True):
            args = ['docker', 'exec', '-i', name, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1',
                    '-U', 'postgres', '-d', database]
            if path:
                args.extend(['-f', path])
            return run(args, data=data, check=check)

        for _ in range(50):
            if sql('kg_ol1a_fixture', b'SELECT 1;', check=False).returncode == 0:
                break
            time.sleep(1)
        else:
            raise RuntimeError('Disposable PostgreSQL did not become ready.')
        for path in ['tools/tests/ol1a-production-shape.sql', 'tools/tests/ol1b-production-shape.sql']:
            sql('kg_ol1a_fixture', (ROOT / path).read_bytes())
        sql('kg_ol1a_fixture', bundle)
        sql('kg_ol1a_fixture', (ROOT / 'sql/kg-chart-ol3a3-z2a-gateway-conflicts.sql').read_bytes())
        sql('kg_ol1a_fixture', b'''CREATE ROLE authenticator NOLOGIN NOINHERIT;
CREATE ROLE supabase_auth_admin NOLOGIN;
ALTER TABLE auth.users ADD COLUMN is_anonymous boolean NOT NULL DEFAULT false;
ALTER TABLE auth.users ADD COLUMN deleted_at timestamptz;
DROP DATABASE postgres;
CREATE DATABASE postgres TEMPLATE kg_ol1a_fixture;
''')
        source = (ROOT / 'tools/tests/kg-restricted-word-quiz.sql').read_text()
        anchor = '-- Both exact canonical feature sets retain the prior language/topic validation.'
        if source.count(anchor) != 1:
            raise RuntimeError('Historical fixture insertion point differs.')
        source = source.replace(anchor, r'\ir /repo/tools/tests/kg-restricted-cards.sql' + '\n' + anchor)
        # stdin has no source-file path. Keep every historical include identical.
        source = re.sub(r'(?m)^\\ir (?!/)(\S+)$',
                        lambda m: r'\ir /repo/' + posixpath.normpath('tools/tests/' + m.group(1)), source)
        result = sql('postgres', data=source.encode())
        cards = [line for line in result.stdout.decode().splitlines() if line.startswith('RESTRICTED_CARDS_PASS:')]
        if len(cards) != 1:
            raise RuntimeError('Cards qualification completion marker missing.')
        print(cards[0])
        markers = [line for line in result.stdout.decode().splitlines() if line.startswith('RESTRICTED_WORD_QUIZ_PASS:')]
        if len(markers) != 1:
            raise RuntimeError('Word-quiz fixture completion marker missing.')
        print(markers[0])
    finally:
        if created:
            run(['docker', 'rm', '-f', name])


if __name__ == '__main__':
    main()
