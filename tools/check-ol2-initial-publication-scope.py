"""Bound OL-2 initial publication to the administrator review integration."""
from pathlib import Path
import subprocess
BASE='67ddc87674ae37684d5b314176ff7d93365d3223'
EXPECTED={
 'kg-chart-admin.html','js/kg-ol2-publication-review.js','js/kg-ol2-initial-publication.js',
 'tools/tests/ol2-initial-publication.test.mjs','tools/tests/ol2-initial-publication-browser.mjs',
 'tools/check-ol2-initial-publication-scope.py','.github/workflows/kg-ol2-initial-publication.yml',
 'docs/OL-2-INITIAL-PUBLICATION.md',
}
def git(*args):
 return subprocess.check_output(['git',*args],text=True)
if git('merge-base','origin/main','HEAD').strip()==BASE:
 changes=git('diff','--name-status',BASE,'HEAD').splitlines()
 assert {line.split('\t')[-1] for line in changes}==EXPECTED,changes
 assert all(line.startswith('A\t') or line in ['M\tkg-chart-admin.html','M\tjs/kg-ol2-publication-review.js'] for line in changes),changes
 admin=Path('kg-chart-admin.html').read_text()
 expected=git('show',BASE+':kg-chart-admin.html')
 expected=expected.replace('const KG_OL2_ONLINE_REVIEW_ENABLED = false;','const KG_OL2_ONLINE_REVIEW_ENABLED = false;\nconst KG_OL2_ONLINE_PUBLISH_ENABLED = false;')
 expected=expected.replace('    onClose:closeModal});\n}\n// F2E2g','    publishInitial:KG_OL2_ONLINE_PUBLISH_ENABLED&&window.KGOL2InitialPublication?\n      (plan,current)=>window.KGOL2InitialPublication.publish({sb,actorId:ADMIN_USER_ID,plan,current}):null,\n    onClose:closeModal});\n}\n// F2E2g')
 expected=expected.replace('<script src="./js/kg-ol2-publication-review.js"></script>','<script src="./js/kg-ol2-publication-review.js"></script>\n<script src="./js/kg-ol2-initial-publication.js"></script>')
 assert admin==expected,'Unexpected administrator HTML change'
 subprocess.run(['git','diff','--check',BASE,'HEAD'],check=True)
admin=Path('kg-chart-admin.html').read_text()
assert 'const KG_OL2_ONLINE_REVIEW_ENABLED = false;' in admin
assert 'const KG_OL2_ONLINE_PUBLISH_ENABLED = false;' in admin
assert 'const KG_ADMIN_PATH_CONTROLS_ENABLED = false;' in admin
assert 'const KG_OL2_ONLINE_CHART_ENABLED = false;' in Path('index.html').read_text()
assert 'const U3C1_SCOPED_UI_ENABLED = false;' in Path('index.html').read_text()
assert 'const U3D1_OFFLINE_ACCESS_ENABLED = false;' in Path('offline/runtime.js').read_text()
review=Path('js/kg-ol2-publication-review.js').read_text()
assert review.count('sb.rpc(')==1 and "sb.rpc('kg_chart_ol1b_review_learner'" in review
source=Path('js/kg-ol2-initial-publication.js').read_text()
assert source.count('sb.rpc(')==1 and "sb.rpc('kg_chart_ol1b_publish_learner',args)" in source
assert source.count('sb.from(')==1 and "sb.from('kg_chart_access_draft_audit')" in source
assert all(v not in source for v in ['.insert(','.update(','.upsert(','.delete(', 'localStorage','sessionStorage','indexedDB','fetch(', 'kg_chart_ol1b_replace_grants','kg_chart_ol1b_learner_lifecycle'])
print('OL2_INITIAL_PUBLICATION_SCOPE_PASS: source-disabled initial publication only; earlier SQL, learner app, offline and tests unchanged')
