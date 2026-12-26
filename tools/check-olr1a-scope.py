"""OL-R1A: bounded production-shaped enrollment overlay, no activation."""
from pathlib import Path
import hashlib
import subprocess
BASE='9c4c56ec94a5c46b26375365a41056a3156deb6d'
EXPECTED={'sql/kg-chart-olr1a-new-learner.sql','docs/OL-R1A-ATOMIC-NEW-LEARNER.md','tools/tests/olr1a-enrollment.sql','tools/tests/olr1a-concurrency.py','tools/check-olr1a-scope.py','.github/workflows/kg-olr1a-enrollment.yml'}
def git(*args):
 return subprocess.check_output(['git',*args],text=True)
src=Path('index.html').read_text()
admin=Path('kg-chart-admin.html').read_text()
for flag in ('CHART','MEDIA','PATH','RATING','AUDIO_PREFS','FLAGS','QUIZ','PICTURE_QUIZ'):
 assert f'const KG_OL2_ONLINE_{flag}_ENABLED = {str(flag in ("CHART", "MEDIA", "PATH", "AUDIO_PREFS", "FLAGS", "QUIZ")).lower()};' in src
for flag in ('REVIEW','PUBLISH','REPLACE','LIFECYCLE'):
 assert f'const KG_OL2_ONLINE_{flag}_ENABLED = true;' in admin
assert 'const U3C1_SCOPED_UI_ENABLED = false;' in src
assert 'const U3D1_OFFLINE_ACCESS_ENABLED = false;' in Path('offline/runtime.js').read_text()
assert "deps.env('KG_OL2_MEDIA_ENABLED')!=='true'" in Path('supabase/functions/kg-ol2-chart-media/core.ts').read_text()
if git('merge-base','origin/main','HEAD').strip()==BASE:
 changes=git('diff','--name-status',BASE,'HEAD').splitlines()
 assert {line.split('\t')[-1] for line in changes}==EXPECTED,changes
 assert all(line.startswith('A\t') for line in changes),changes
 subprocess.run(['git','diff','--check',BASE,'HEAD'],check=True)
 for path,digest in {
  'sql/kg-chart-ol2-chart-read.sql':'47a1b2ccc4b07e56684abb1af7c9b3eacc1b65d2a0e7794f8c67e5af5a938a3e',
  'sql/kg-chart-ol2-managed-grants.sql':'fb7740f0fce820ea9144e5751ca0b8630e9d76d3593d6301ca5cb744727cc176',
  'sql/kg-chart-ol2-lifecycle-state.sql':'730521e58e328603207e9eb52e017e67f3e1ff42a1554d32303f17714833f5d9',
  'sql/kg-chart-ol2-online-media.sql':'89774f5b9b7bf951360d88e5284ce7d113ddc5830f13e5c2703b47cfc38a3bf9',
 }.items():
  assert hashlib.sha256(Path(path).read_bytes()).hexdigest()==digest,path
 overlay=Path('sql/kg-chart-olr1a-new-learner.sql').read_text()
 assert 'DROP CONSTRAINT kg_ol1a_legacy_only' not in overlay
 assert 'CREATE OR REPLACE FUNCTION kg_chart_ol1b_private.identity_guard()' in overlay
 assert overlay.count('CREATE OR REPLACE FUNCTION ')==1
 assert 'atomic_first_enrollment' in overlay
 print('OLR1A_SCOPE_PASS')
