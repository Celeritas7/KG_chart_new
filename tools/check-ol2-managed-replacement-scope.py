"""OL-2 bounded managed replacement source contract."""
import subprocess
from pathlib import Path
BASE='4959877b83f76a4ec8a6df77cd00f505a08144ee'
EXPECTED=set([".github/workflows/kg-ol2-managed-replacement.yml","docs/OL-2-MANAGED-REPLACEMENT.md","js/kg-ol2-managed-replacement.js","kg-chart-admin.html","sql/kg-chart-ol2-managed-grants.sql","tools/check-ol2-managed-replacement-scope.py","tools/tests/ol2-managed-replacement-browser.mjs","tools/tests/ol2-managed-replacement.sql","tools/tests/ol2-managed-replacement.test.mjs","tools/tests/ol2-replacement-concurrency.py","tools/tests/ol2-replacement-preservation.sql"])
def git(*args):
 return subprocess.check_output(['git',*args],text=True)
if git('merge-base','origin/main','HEAD').strip()==BASE:
 changes=git('diff','--name-status',BASE,'HEAD').splitlines()
 assert {line.split('\t')[-1] for line in changes}==EXPECTED,changes
 assert all(line.startswith('A\t') or line=='M\tkg-chart-admin.html' for line in changes),changes
 assert git('hash-object','kg-chart-admin.html').strip()=='b1afbfb3ec64fced293f1a7e542bcb25ac6ca323','Unexpected admin wiring'
 subprocess.run(['git','diff','--check',BASE,'HEAD'],check=True)
admin=Path('kg-chart-admin.html').read_text()
for flag in ['KG_OL2_ONLINE_REVIEW_ENABLED','KG_OL2_ONLINE_PUBLISH_ENABLED','KG_OL2_ONLINE_REPLACE_ENABLED','KG_ADMIN_PATH_CONTROLS_ENABLED']:
 assert 'const '+flag+' = '+str(flag in ('KG_OL2_ONLINE_REVIEW_ENABLED','KG_OL2_ONLINE_PUBLISH_ENABLED','KG_OL2_ONLINE_REPLACE_ENABLED','KG_OL2_ONLINE_LIFECYCLE_ENABLED')).lower()+';' in admin
assert 'const KG_OL2_ONLINE_CHART_ENABLED = true;' in Path('index.html').read_text()
assert 'const U3C1_SCOPED_UI_ENABLED = false;' in Path('index.html').read_text()
assert 'const U3D1_OFFLINE_ACCESS_ENABLED = false;' in Path('offline/runtime.js').read_text()
source=Path('js/kg-ol2-managed-replacement.js').read_text()
assert source.count('sb.rpc(')==2
assert source.count('sb.from(')==1
assert source.count('const KG_OL2_ADMIN_CARDS_ENABLED = false;')==1
assert "const selectableFeatures=KG_OL2_ADMIN_CARDS_ENABLED?['chart','quiz.words','cards']:['chart','quiz.words'];" in source
assert "sb.from('kg_chart_access_feature_catalog').select('feature_key,is_active').in('feature_key',selectableFeatures).limit(selectableFeatures.length+1)" in source
assert "sb.rpc('kg_chart_ol2_admin_managed_grants',target)" in source
assert "sb.rpc('kg_chart_ol1b_replace_grants',exactArgs)" in source
assert all(v not in source for v in ['localStorage','sessionStorage','indexedDB','fetch(','kg_chart_ol1b_publish_learner','kg_chart_ol1b_learner_lifecycle'])
sql=Path('sql/kg-chart-ol2-managed-grants.sql').read_text()
assert sql.count('CREATE FUNCTION public.')==1
assert 'ALTER TABLE public.kg_chart_access_profiles DROP' not in sql
print('OL2_MANAGED_REPLACEMENT_SCOPE_PASS')
