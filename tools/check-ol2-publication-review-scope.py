"""Exact base check: one administrator entry, new review-only module/tests/docs."""
import subprocess
from pathlib import Path
BASE='846a49f069182fdcb35129ad08a34a6c15c0cf14'
EXPECTED={
 'kg-chart-admin.html','js/kg-ol2-publication-review.js',
 'tools/tests/ol2-publication-review.test.mjs','tools/tests/ol2-publication-review-browser.mjs',
 'tools/check-ol2-publication-review-scope.py','.github/workflows/kg-ol2-publication-review.yml',
 'docs/OL-2-ONLINE-PUBLICATION-REVIEW.md'
}
def git(*args):
 return subprocess.check_output(['git',*args],text=True)
if git('merge-base','origin/main','HEAD').strip()==BASE:
 changes=git('diff','--name-status',BASE,'HEAD').splitlines()
 actual={line.split('\t')[-1] for line in changes}
 assert actual==EXPECTED,(actual,EXPECTED)
 assert all(line.startswith('A\t') or line=='M\tkg-chart-admin.html' for line in changes)
 original=git('show',BASE+':kg-chart-admin.html')
 patches=[["const KG_ADMIN_PATH_CONTROLS_ENABLED = false;","const KG_ADMIN_PATH_CONTROLS_ENABLED = false;\nconst KG_OL2_ONLINE_REVIEW_ENABLED = false;\nlet ol2Review=null;\nfunction openOl2Review(){\n  if(!KG_OL2_ONLINE_REVIEW_ENABLED||S.page!=='access')return;\n  showModal('<div id=\"kg-ol2-review\"></div>');\n  const container=document.getElementById('kg-ol2-review');\n  if(!window.KGOL2PublicationReview){container.textContent='Online review unavailable. Refresh the reviewed assets.';return;}\n  ol2Review=window.KGOL2PublicationReview.mount(container,{sb,actorId:ADMIN_USER_ID,\n    catalog:{users:S.users,languages:S.languages,topics:S.topics,topicTranslations:S.topicTrans},\n    current:()=>S.page==='access'&&document.getElementById('kg-ol2-review')===container,\n    onClose:closeModal});\n}"],["if(KG_ADMIN_PATH_CONTROLS_ENABLED)closeModal();document.querySelectorAll('.nav-item')","if(KG_ADMIN_PATH_CONTROLS_ENABLED||KG_OL2_ONLINE_REVIEW_ENABLED)closeModal();document.querySelectorAll('.nav-item')"],["function showModal(h){if(KG_ADMIN_PATH_CONTROLS_ENABLED)adminPathControls?.close();","function showModal(h){if(KG_OL2_ONLINE_REVIEW_ENABLED){ol2Review?.close();ol2Review=null;}if(KG_ADMIN_PATH_CONTROLS_ENABLED)adminPathControls?.close();"],["function closeModal(){if(KG_ADMIN_PATH_CONTROLS_ENABLED)adminPathControls?.close();","function closeModal(){if(KG_OL2_ONLINE_REVIEW_ENABLED){ol2Review?.close();ol2Review=null;}if(KG_ADMIN_PATH_CONTROLS_ENABLED)adminPathControls?.close();"],["case'access':t.textContent='User Permissions';a.innerHTML='';","case'access':t.textContent='User Permissions';a.innerHTML=KG_OL2_ONLINE_REVIEW_ENABLED?'<button type=\"button\" class=\"btn\" onclick=\"openOl2Review()\">Prepare online learner review</button>':'';"],["<script src=\"./js/kg-admin-access-ui.js\"></script>","<script src=\"./js/kg-admin-access-ui.js\"></script>\n<script src=\"./js/kg-ol2-publication-review.js\"></script>"]]
 for before,after in patches:
  assert original.count(before)==1
  original=original.replace(before,after)
 assert Path('kg-chart-admin.html').read_text()==original,'Unexpected admin HTML change'
 subprocess.run(['git','diff','--check',BASE,'HEAD'],check=True)
assert 'const KG_OL2_ONLINE_REVIEW_ENABLED = false;' in Path('kg-chart-admin.html').read_text()
s=Path('js/kg-ol2-publication-review.js').read_text()
assert s.count("sb.rpc('kg_chart_ol1b_review_learner'")==1
assert s.count('sb.rpc(')==1
assert 'kg_chart_ol1b_publish_learner' not in s
assert 'const KG_ADMIN_PATH_CONTROLS_ENABLED = false;' in Path('kg-chart-admin.html').read_text()
print('OL2_SCOPE_PASS: source-disabled review only; earlier SQL, flags, app, Edge and offline untouched')
