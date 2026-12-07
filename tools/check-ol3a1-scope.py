"""OL-3A1 source scope: no application, SQL predecessor or activation changes."""
from pathlib import Path
import subprocess
BASE='d45b7411c12c9f154b66c79aa8995d32c4fc6a28'
EXPECTED={'tools/build-ol3a-review.py','tools/check-ol3a1-scope.py','docs/OL-3A1-HOSTED-PREFLIGHT.md','.github/workflows/kg-ol3a1-hosted-preflight.yml'}
def git(*args):
 return subprocess.check_output(['git',*args],text=True)
src=Path('index.html').read_text()
admin=Path('kg-chart-admin.html').read_text()
for flag in ('CHART','MEDIA','PATH','RATING','AUDIO_PREFS','FLAGS','QUIZ','PICTURE_QUIZ'):
 assert f'const KG_OL2_ONLINE_{flag}_ENABLED = {str(flag in ("CHART", "MEDIA", "PATH", "AUDIO_PREFS", "FLAGS", "QUIZ")).lower()};' in src
for flag in ('REVIEW','PUBLISH','REPLACE','LIFECYCLE'):
 assert f'const KG_OL2_ONLINE_{flag}_ENABLED = true;' in admin
assert 'const KG_OLR1B_ENROLLMENT_ENABLED = false;' in admin
assert 'const U3C1_SCOPED_UI_ENABLED = false;' in src
assert 'const U3D1_OFFLINE_ACCESS_ENABLED = false;' in Path('offline/runtime.js').read_text()
if git('merge-base','origin/main','HEAD').strip()==BASE:
 changes=git('diff','--name-status',BASE,'HEAD').splitlines()
 assert {line.split('\t')[-1] for line in changes}==EXPECTED,changes
 assert all(line.startswith('A\t') for line in changes),changes
 subprocess.run(['git','diff','--check',BASE,'HEAD'],check=True)
 print('OL3A1_SCOPE_PASS')
