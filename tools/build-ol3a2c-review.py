#!/usr/bin/env python3
"""Emit the extended inactive OL3 review bundle or its source manifest. No DB access."""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = '0a402fe4d3ba2fff773769f618435f28d363f156'
CATALYST = 'a7d6dbc4cba5c91a4e93f7ab2844c75196bcea7b'
OLD = 'tools/build-ol3a-review.py'
OVERLAY = 'sql/kg-chart-ol3a2c-chart-only-grants.sql'
OLD_HASH = 'ccb0d6c8c80ad7852a03421bb1b7aaad2c241eaddc458eb3f7375f457c5c9039'

def sha(data):
    return hashlib.sha256(data).hexdigest()

def artifact():
    old = (ROOT / OLD).read_bytes()
    if old != subprocess.check_output(['git', 'show', f'{BASE}:{OLD}'], cwd=ROOT):
        raise ValueError('Previous reviewed builder changed')
    prior = subprocess.check_output(['python3', str(ROOT / OLD), '--bundle'], cwd=ROOT)
    if sha(prior) != OLD_HASH or not prior.endswith(b'COMMIT;\n'):
        raise ValueError('Previous inactive bundle drift')
    overlay = (ROOT / OVERLAY).read_bytes()
    lines = overlay.decode('utf-8').splitlines()
    if lines.count('BEGIN;') != 1 or lines.count('COMMIT;') != 1 or lines[-1] != 'COMMIT;':
        raise ValueError('Unexpected overlay transaction boundaries')
    body = '\n'.join(line for line in lines if line not in ('BEGIN;', 'COMMIT;'))
    bundle = prior[:-len(b'COMMIT;\n')] + ('-- MODULE: ' + OVERLAY + '\n' + body + '\n\nCOMMIT;\n').encode()
    if bundle.splitlines().count(b'BEGIN;') != 1 or bundle.splitlines().count(b'COMMIT;') != 1:
        raise ValueError('Extended bundle transaction drift')
    if b'DROP CONSTRAINT kg_ol1a_legacy_only' in bundle:
        raise ValueError('Activation forbidden')
    return bundle, {'reviewed_kg_base': BASE, 'reviewed_catalyst_main': CATALYST,
                    'reviewed_catalyst_pr': 39, 'reviewed_catalyst_pr_head': '6532e33b0e6a915551a8cf51bbd3cecb2c7b9231',
                    'prior_inactive_bundle_sha256': OLD_HASH,
                    'overlay': OVERLAY, 'overlay_sha256': sha(overlay),
                    'extended_inactive_bundle_sha256': sha(bundle)}

def main():
    p = argparse.ArgumentParser(description=__doc__)
    mode = p.add_mutually_exclusive_group(required=True)
    mode.add_argument('--bundle', action='store_true')
    mode.add_argument('--manifest', action='store_true')
    a = p.parse_args()
    bundle, manifest = artifact()
    if a.bundle:
        import sys
        sys.stdout.buffer.write(bundle)
    else:
        print(json.dumps(manifest, sort_keys=True, indent=2))

if __name__ == '__main__':
    main()
