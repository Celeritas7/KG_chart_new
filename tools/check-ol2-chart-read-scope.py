"""OL-2 Chart contract is a separate additive candidate, not an activation."""
import subprocess
from pathlib import Path
BASE='8b7f32ad7ebb6a11f6fdeb412aa5b317339af066'
EXPECTED={
 'sql/kg-chart-ol2-chart-read.sql',
 'tools/tests/ol2-chart-read.sql',
 'tools/tests/ol2-chart-preservation.sql',
 'tools/tests/ol2-chart-concurrency.py',
 'tools/check-ol2-chart-read-scope.py',
 '.github/workflows/kg-ol2-chart-read.yml',
 'docs/OL-2-ONLINE-CHART-READ.md',
}
def git(*args):
 return subprocess.check_output(['git',*args],text=True).strip()
if git('merge-base','origin/main','HEAD')==BASE:
 changes=git('diff','--name-status',BASE,'HEAD').splitlines()
 assert {line.split('\t')[-1] for line in changes}==EXPECTED,changes
 assert all(line.startswith('A\t') for line in changes),changes
 subprocess.run(['git','diff','--check',BASE,'HEAD'],check=True)
 print('OL2_CHART_SCOPE_PASS: seven additive files, earlier candidate/UI/Edge/offline/workflows unchanged')
for path,flag in [
 ('index.html','const U3C1_SCOPED_UI_ENABLED = false;'),
 ('offline/runtime.js','const U3D1_OFFLINE_ACCESS_ENABLED = false;'),
 ('kg-chart-admin.html','const KG_OL2_ONLINE_REVIEW_ENABLED = false;'),
 ('kg-chart-admin.html','const KG_ADMIN_PATH_CONTROLS_ENABLED = false;')]:
 assert flag in Path(path).read_text(),path
