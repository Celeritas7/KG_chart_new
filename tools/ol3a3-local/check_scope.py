"""Z1 source-only boundary. No app, SQL predecessor, hosted config or deployment edits."""
from pathlib import Path
import subprocess

BASE = 'e922621cf599a337cd66ba6e894caa942272e85f'
EXPECTED = {
    'tools/ol3a3-local/foundation.py', 'tools/ol3a3-local/test_foundation.py',
    'tools/ol3a3-local/check_scope.py', '.github/workflows/kg-ol3a3-z1-local.yml',
    'docs/OL-3A3-Z1-LOCAL-FOUNDATION.md',
}

def git(*args):
    return subprocess.check_output(['git', *args], text=True)

if git('merge-base','origin/main','HEAD').strip() == BASE:
    changes = git('diff','--name-status',BASE,'HEAD').splitlines()
    assert {line.split('\t')[-1] for line in changes} == EXPECTED, changes
    assert all(line.startswith('A\t') for line in changes), changes
    subprocess.run(['git','diff','--check',BASE,'HEAD'],check=True)
src = Path('index.html').read_text()
admin = Path('kg-chart-admin.html').read_text()
for flag in ('CHART','MEDIA','PATH','RATING','AUDIO_PREFS','FLAGS','QUIZ','PICTURE_QUIZ'):
    assert f'const KG_OL2_ONLINE_{flag}_ENABLED = {str(flag in ("CHART", "MEDIA", "PATH", "AUDIO_PREFS", "FLAGS", "QUIZ")).lower()};' in src
for flag in ('REVIEW','PUBLISH','REPLACE','LIFECYCLE'):
    assert f'const KG_OL2_ONLINE_{flag}_ENABLED = true;' in admin
assert 'const KG_OLR1B_ENROLLMENT_ENABLED = false;' in admin
assert 'const U3C1_SCOPED_UI_ENABLED = false;' in src
assert 'const U3D1_OFFLINE_ACCESS_ENABLED = false;' in Path('offline/runtime.js').read_text()
assert 'KG_PRONUNCIATION_SCOPED_ROUTING_ENABLED = false;' in Path('supabase/functions/kg-pronounce/router.ts').read_text()
assert not Path('supabase/config.toml').exists()
print('OL3A3_Z1_SCOPE_PASS')
