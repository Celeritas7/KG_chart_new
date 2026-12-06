"""OL-2-M1 exact additive scope; preserve all previously reviewed source."""
import subprocess
from pathlib import Path
BASE='48243893f5ba3d6c4e13514371e016077b653e96'
EXPECTED=set([".github/workflows/kg-ol2-online-media.yml","docs/OL-2-ONLINE-MEDIA.md","sql/kg-chart-ol2-online-media.sql","supabase/functions/kg-ol2-chart-media/core.ts","supabase/functions/kg-ol2-chart-media/index.ts","tools/check-ol2-online-media-scope.py","tools/tests/ol2-online-media.test.mjs","tools/tests/ol2-online-media.sql","tools/tests/ol2-online-media-concurrency.py","tools/tests/ol2-online-media-preservation.sql"])
def git(*args):
 return subprocess.check_output(['git',*args],text=True)
if git('merge-base','origin/main','HEAD').strip()==BASE:
 changes=git('diff','--name-status',BASE,'HEAD').splitlines()
 assert {line.split('\t')[-1] for line in changes}==EXPECTED,changes
 assert all(line.startswith('A\t') for line in changes),changes
 subprocess.run(['git','diff','--check',BASE,'HEAD'],check=True)
admin=Path('kg-chart-admin.html').read_text()
for flag in ['KG_OL2_ONLINE_REVIEW_ENABLED','KG_OL2_ONLINE_PUBLISH_ENABLED','KG_OL2_ONLINE_REPLACE_ENABLED','KG_OL2_ONLINE_LIFECYCLE_ENABLED','KG_ADMIN_PATH_CONTROLS_ENABLED']:
 assert 'const '+flag+' = '+str(flag in ('KG_OL2_ONLINE_REVIEW_ENABLED','KG_OL2_ONLINE_PUBLISH_ENABLED','KG_OL2_ONLINE_REPLACE_ENABLED','KG_OL2_ONLINE_LIFECYCLE_ENABLED')).lower()+';' in admin
assert 'const KG_OL2_ONLINE_CHART_ENABLED = true;' in Path('index.html').read_text()
assert 'const U3C1_SCOPED_UI_ENABLED = false;' in Path('index.html').read_text()
assert 'const U3D1_OFFLINE_ACCESS_ENABLED = false;' in Path('offline/runtime.js').read_text()
sql=Path('sql/kg-chart-ol2-online-media.sql').read_text()
assert sql.count('CREATE FUNCTION public.')==1
assert 'CREATE OR REPLACE FUNCTION' not in sql
assert 'ALTER TABLE public.kg_chart_access_profiles DROP' not in sql
assert 'storage.objects' not in sql and 'storage.buckets' not in sql
core=Path('supabase/functions/kg-ol2-chart-media/core.ts').read_text()
assert "deps.env('KG_OL2_MEDIA_ENABLED')!=='true'" in core
assert "BUCKET='kg-chart-online-media'" in core
assert core.count('.download(')==1
assert all(v not in core for v in ['createSignedUrl(', 'getPublicUrl(', '.upload(', '.remove(', '.update(', 'vocabulary-assets', 'fetch('])
assert core.count("user.rpc('kg_chart_ol2_my_chart_media',args)")==1
assert 'const last=await authorize();' in core
print('OL2_MEDIA_SCOPE_PASS')
