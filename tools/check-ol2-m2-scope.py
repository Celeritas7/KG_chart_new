"""Bound OL-2-M2 to the reviewed online Chart section and additive tests/docs."""
import subprocess
from pathlib import Path
BASE='91087ff314c32f2908f7ee025ddc3895701203ab'
EXPECTED={'index.html','docs/OL-2-M2-ONLINE-MEDIA-PLAYER.md','tools/check-ol2-m2-scope.py','tools/tests/ol2-m2-online-media-browser.mjs','.github/workflows/kg-ol2-m2-online-media.yml'}
def git(*args):
 return subprocess.check_output(['git',*args],text=True)
src=Path('index.html').read_text()
for flag in ('KG_OL2_ONLINE_CHART_ENABLED','KG_OL2_ONLINE_MEDIA_ENABLED','U3C1_SCOPED_UI_ENABLED'):
 assert f'const {flag} = {str(flag in ("KG_OL2_ONLINE_CHART_ENABLED", "KG_OL2_ONLINE_MEDIA_ENABLED")).lower()};' in src
assert 'const U3D1_OFFLINE_ACCESS_ENABLED = false;' in Path('offline/runtime.js').read_text()
if git('merge-base','origin/main','HEAD').strip()==BASE:
 changes=git('diff','--name-status',BASE,'HEAD').splitlines()
 assert {x.split('\t')[-1] for x in changes}==EXPECTED,changes
 assert all(x.startswith('A\t') or x=='M\tindex.html' for x in changes)
 prior=git('show',BASE+':index.html')
 start='    // OL-2 online Chart reader:'
 end='    // End OL-2 online Chart reader.'
 def outside(s):return s[:s.index(start)]+s[s.index(end):]
 assert outside(src)==outside(prior),'Unreviewed canonical source change'
 section=src[src.index(start):src.index(end)]
 assert all(x not in section for x in ('localStorage','sessionStorage','indexedDB','caches.','/storage/v1/','supabase.from(','KGAudio.play('))
 assert section.count('/functions/v1/kg-ol2-chart-media')==1
 assert section.count('kg_chart_ol2_my_chart_media')==1
 subprocess.run(['git','diff','--check',BASE,'HEAD'],check=True)
 print('OL2_M2_SCOPE_PASS')
