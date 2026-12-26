"""OL-3A2C additive source scope and unchanged release gates."""
from pathlib import Path
import subprocess
BASE = '0a402fe4d3ba2fff773769f618435f28d363f156'
EXPECTED = {'sql/kg-chart-ol3a2c-chart-only-grants.sql', 'tools/build-ol3a2c-review.py',
 'tools/tests/ol3a2c-chart-only-grants.sql', 'tools/tests/ol3a2c-concurrency.py',
 'tools/check-ol3a2c-scope.py', '.github/workflows/kg-ol3a2c-chart-only-grants.yml',
 'docs/OL-3A2C-CHART-ONLY-GRANTS.md'}
def git(*args):
    return subprocess.check_output(['git', *args], text=True)
if git('merge-base','origin/main','HEAD').strip() == BASE:
    changes = git('diff','--name-status',BASE,'HEAD').splitlines()
    assert {x.split('\t')[-1] for x in changes} == EXPECTED, changes
    assert all(x.startswith('A\t') for x in changes), changes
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
sql = Path('sql/kg-chart-ol3a2c-chart-only-grants.sql').read_text()
assert sql.count('CREATE OR REPLACE FUNCTION ') == 1
assert "p_features IS DISTINCT FROM ARRAY['chart']::text[]" in sql
assert 'DROP CONSTRAINT' not in sql
print('OL3A2C_SCOPE_PASS')
