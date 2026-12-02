#!/usr/bin/env python3
"""Emit the exact inactive OL3A2C bundle plus the Z2A conflict overlay. No DB access."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
BASE = 'fc4dc20ed6fd145f90c6d4374d86d74ce0697ada'
OLD = 'tools/build-ol3a2c-review.py'
OLD_HASH = 'd185d63b1970ebcd223241faab34544db95f355f61d9bd6b54e9b1b7571b850c'
OVERLAY = 'sql/kg-chart-ol3a3-z2a-gateway-conflicts.sql'

def sha(data):
    return hashlib.sha256(data).hexdigest()

def artifact():
    if (ROOT / OLD).read_bytes() != subprocess.check_output(['git', 'show', BASE + ':' + OLD], cwd=ROOT):
        raise ValueError('Reviewed predecessor builder changed')
    prior = subprocess.check_output(['python3', str(ROOT / OLD), '--bundle'], cwd=ROOT)
    if sha(prior) != OLD_HASH or not prior.endswith(b'COMMIT;\n'):
        raise ValueError('Reviewed inactive bundle drift')
    overlay = (ROOT / OVERLAY).read_bytes()
    lines = overlay.decode('utf-8').splitlines()
    if lines.count('BEGIN;') != 1 or lines.count('COMMIT;') != 1 or lines[-1] != 'COMMIT;':
        raise ValueError('Unexpected overlay transaction boundary')
    body = '\n'.join(line for line in lines if line not in ('BEGIN;', 'COMMIT;'))
    bundle = prior[:-len(b'COMMIT;\n')] + ('-- MODULE: ' + OVERLAY + '\n' + body + '\n\nCOMMIT;\n').encode()
    if bundle.splitlines().count(b'BEGIN;') != 1 or bundle.splitlines().count(b'COMMIT;') != 1:
        raise ValueError('Combined transaction boundary drift')
    if b'DROP CONSTRAINT kg_ol1a_legacy_only' in bundle:
        raise ValueError('Activation forbidden')
    return bundle, {'reviewed_kg_base': BASE,
                    'reviewed_catalyst_main': 'a7d6dbc4cba5c91a4e93f7ab2844c75196bcea7b',
                    'prior_inactive_bundle_sha256': OLD_HASH,
                    'overlay': OVERLAY, 'overlay_sha256': sha(overlay),
                    'extended_inactive_bundle_sha256': sha(bundle),
                    'application_conflict_sqlstate': 'PT409',
                    'function_count': 16, 'explicit_raise_sites': 23}

def main():
    p = argparse.ArgumentParser(description=__doc__)
    mode = p.add_mutually_exclusive_group(required=True)
    mode.add_argument('--bundle', action='store_true')
    mode.add_argument('--manifest', action='store_true')
    a = p.parse_args()
    bundle, manifest = artifact()
    if a.bundle:
        sys.stdout.buffer.write(bundle)
    else:
        print(json.dumps(manifest, sort_keys=True, indent=2))

if __name__ == '__main__':
    main()
