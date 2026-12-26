"""OL-3A2A exact-base source-only legacy Edge candidate."""
import subprocess
from pathlib import Path
BASE='adb222e6b2990c47e255d6177e1d3da6b47e14cf'
EXPECTED={'supabase/functions/kg-pronounce/ol3-entry.ts','supabase/functions/kg-pronounce/ol3-legacy.ts','tools/tests/ol3a2a-legacy-pronunciation.test.mjs','tools/tests/ol3a2a-snapshot.sql','tools/check-ol3a2a-scope.py','.github/workflows/kg-ol3a2a-legacy-pronunciation.yml','docs/OL-3A2A-LEGACY-PRONUNCIATION.md'}
def git(*args):
 return subprocess.check_output(['git',*args],text=True)
if git('merge-base','origin/main','HEAD').strip()==BASE:
 changes=git('diff','--name-status',BASE,'HEAD').splitlines()
 assert {x.split('\t')[-1] for x in changes}==EXPECTED,changes
 assert all(x.startswith('A\t') for x in changes),changes
 subprocess.run(['git','diff','--check',BASE,'HEAD'],check=True)
src=Path('index.html').read_text()
admin=Path('kg-chart-admin.html').read_text()
for flag in ('CHART','MEDIA','PATH','RATING','AUDIO_PREFS','FLAGS','QUIZ','PICTURE_QUIZ'):
 assert f'const KG_OL2_ONLINE_{flag}_ENABLED = {str(flag in ("CHART", "MEDIA", "PATH", "AUDIO_PREFS", "FLAGS", "QUIZ")).lower()};' in src
for flag in ('REVIEW','PUBLISH','REPLACE','LIFECYCLE'):
 assert f'const KG_OL2_ONLINE_{flag}_ENABLED = true;' in admin
assert 'const KG_OLR1B_ENROLLMENT_ENABLED = false;' in admin
assert 'KG_PRONUNCIATION_SCOPED_ROUTING_ENABLED = false;' in Path('supabase/functions/kg-pronounce/router.ts').read_text()
e=Path('supabase/functions/kg-pronounce/ol3-entry.ts').read_text()
s=Path('supabase/functions/kg-pronounce/ol3-legacy.ts').read_text()
assert "makeOL3LegacyHandler" in e and "./ol3-legacy.ts" in e and "@supabase/supabase-js@2.99.3" in e
assert "'kg_chart_u3_my_access_snapshot'" in s
assert 'kg_chart_is_allowed' not in s and 'kg_chart_u3b2_can_pronounce' not in s
assert "callAzure(deps,wav,LOCALES[body.lang],referenceFor(body.lang,body.text),verify)" in s
print('OL3A2A_SCOPE_PASS')
