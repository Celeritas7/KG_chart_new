"""OL-R1B bounded actual administrator enrollment interface; reviewed SQL unchanged."""
import subprocess
from pathlib import Path
BASE='b603210ed86122850513b9c9b9de7de65953e84e'
EXPECTED={'kg-chart-admin.html','js/kg-olr1b-enrollment.js','tools/tests/olr1b-enrollment.test.mjs','tools/tests/olr1b-enrollment-browser.mjs','tools/check-olr1b-scope.py','.github/workflows/kg-olr1b-enrollment.yml','docs/OL-R1B-ADMIN-ENROLLMENT.md'}
def git(*args):
 return subprocess.check_output(['git',*args],text=True)
admin=Path('kg-chart-admin.html').read_text()
for flag in ('KG_OLR1B_ENROLLMENT_ENABLED','KG_OL2_ONLINE_REVIEW_ENABLED','KG_OL2_ONLINE_PUBLISH_ENABLED','KG_OL2_ONLINE_REPLACE_ENABLED','KG_OL2_ONLINE_LIFECYCLE_ENABLED','KG_ADMIN_PATH_CONTROLS_ENABLED'):
 assert f'const {flag} = {str(flag in ("KG_OL2_ONLINE_REVIEW_ENABLED","KG_OL2_ONLINE_PUBLISH_ENABLED","KG_OL2_ONLINE_REPLACE_ENABLED","KG_OL2_ONLINE_LIFECYCLE_ENABLED")).lower()};' in admin
if git('merge-base','origin/main','HEAD').strip()==BASE:
 changes=git('diff','--name-status',BASE,'HEAD').splitlines()
 assert {x.split('\t')[-1] for x in changes}==EXPECTED,changes
 assert all(x.startswith('A\t') or x=='M\tkg-chart-admin.html' for x in changes)
 original=git('show',BASE+':kg-chart-admin.html')
 patches=[["const KG_OL2_ONLINE_LIFECYCLE_ENABLED = false;","const KG_OL2_ONLINE_LIFECYCLE_ENABLED = false;\nconst KG_OLR1B_ENROLLMENT_ENABLED = false;\nlet olr1bEnrollment=null;\nfunction openOlr1bEnrollment(){\n  if(!KG_OLR1B_ENROLLMENT_ENABLED||S.page!=='access')return;\n  showModal('<div id=\"kg-olr1b-enrollment\"></div>');\n  const container=document.getElementById('kg-olr1b-enrollment');\n  if(!window.KGOLR1BEnrollment||!window.KGOL2Lifecycle){container.textContent='Verified enrollment controls unavailable. Refresh reviewed assets.';return;}\n  olr1bEnrollment=window.KGOLR1BEnrollment.mount(container,{sb,projectUrl:SB_URL,anonKey:SB_KEY,actorId:ADMIN_USER_ID,\n    catalog:{languages:S.languages,topics:S.topics,topicTranslations:S.topicTrans},\n    current:()=>S.page==='access'&&document.getElementById('kg-olr1b-enrollment')===container,onClose:closeModal});\n}"],["||KG_OL2_ONLINE_LIFECYCLE_ENABLED)closeModal();document.querySelectorAll('.nav-item')","||KG_OL2_ONLINE_LIFECYCLE_ENABLED||KG_OLR1B_ENROLLMENT_ENABLED)closeModal();document.querySelectorAll('.nav-item')"],["function showModal(h){if(KG_OL2_ONLINE_LIFECYCLE_ENABLED)","function showModal(h){if(KG_OLR1B_ENROLLMENT_ENABLED){olr1bEnrollment?.close();olr1bEnrollment=null;}if(KG_OL2_ONLINE_LIFECYCLE_ENABLED)"],["function closeModal(){if(KG_OL2_ONLINE_LIFECYCLE_ENABLED)","function closeModal(){if(KG_OLR1B_ENROLLMENT_ENABLED){olr1bEnrollment?.close();olr1bEnrollment=null;}if(KG_OL2_ONLINE_LIFECYCLE_ENABLED)"],["case'access':t.textContent='User Permissions';a.innerHTML=(KG_OL2_ONLINE_REVIEW_ENABLED?","case'access':t.textContent='User Permissions';a.innerHTML=(KG_OLR1B_ENROLLMENT_ENABLED?'<button type=\"button\" class=\"btn btn-accent\" onclick=\"openOlr1bEnrollment()\">Enroll new restricted learner</button>':'')+(KG_OL2_ONLINE_REVIEW_ENABLED?"],["<script src=\"./js/kg-ol2-lifecycle.js\"></script>","<script src=\"./js/kg-ol2-lifecycle.js\"></script>\n<script src=\"./js/kg-olr1b-enrollment.js\"></script>"]]
 for a,b in patches:
  assert original.count(a)==1,a
  original=original.replace(a,b)
 assert admin==original,'Unexpected admin HTML change'
 assert not git('diff',BASE,'HEAD','--','sql','index.html','offline','supabase','sw.js').strip()
 subprocess.run(['git','diff','--check',BASE,'HEAD'],check=True)
 s=Path('js/kg-olr1b-enrollment.js').read_text()
 for forbidden in ('localStorage','sessionStorage','indexedDB','sb.from(','sb.rpc(','kg_chart_ol1b_publish_learner','kg_chart_u2_save_access_draft','/storage/v1/','auth.admin','signUp('):
  assert forbidden not in s,forbidden
 for rpc in ('kg_chart_olr1a_review_new_learner','kg_chart_olr1a_enroll_new_learner','kg_chart_ol2_admin_lifecycle_state'):
  assert s.count(rpc)==1,rpc
 assert s.count('/rest/v1/rpc/')==1
 print('OLR1B_SCOPE_PASS')
