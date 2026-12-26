"""OL-2-S4A exact bounded source and test scope."""
import subprocess
from pathlib import Path
BASE='d5cf2f90be6459740fe984932ea215118119fad5'
EXPECTED={'index.html','docs/OL-2-S4A-ONLINE-WORD-QUIZ.md','tools/check-ol2-s4a-scope.py','tools/tests/ol2-m2-online-media-browser.mjs','tools/tests/ol2-s4a-quiz-browser.mjs','tools/tests/ol2-s4a-quiz.sql','.github/workflows/kg-ol2-s4a-quiz.yml'}
def git(*args):
 return subprocess.check_output(['git',*args],text=True)
src=Path('index.html').read_text()
for flag in ('KG_OL2_ONLINE_CHART_ENABLED','KG_OL2_ONLINE_MEDIA_ENABLED','KG_OL2_ONLINE_PATH_ENABLED','KG_OL2_ONLINE_RATING_ENABLED','KG_OL2_ONLINE_AUDIO_PREFS_ENABLED','KG_OL2_ONLINE_FLAGS_ENABLED','KG_OL2_ONLINE_QUIZ_ENABLED','U3C1_SCOPED_UI_ENABLED'):
 assert f'const {flag} = {str(flag in ("KG_OL2_ONLINE_CHART_ENABLED", "KG_OL2_ONLINE_MEDIA_ENABLED", "KG_OL2_ONLINE_PATH_ENABLED", "KG_OL2_ONLINE_AUDIO_PREFS_ENABLED", "KG_OL2_ONLINE_FLAGS_ENABLED", "KG_OL2_ONLINE_QUIZ_ENABLED")).lower()};' in src
assert 'const U3D1_OFFLINE_ACCESS_ENABLED = false;' in Path('offline/runtime.js').read_text()
if git('merge-base','origin/main','HEAD').strip()==BASE:
 changes=git('diff','--name-status',BASE,'HEAD').splitlines()
 assert {x.split('\t')[-1] for x in changes}==EXPECTED,changes
 assert all(x.startswith('A\t') or x in ('M\tindex.html','M\ttools/tests/ol2-m2-online-media-browser.mjs') for x in changes)
 prior=git('show',BASE+':index.html')
 start='    // OL-2 online Chart reader:'
 end='    // End OL-2 online Chart reader.'
 def outside(s):return s[:s.index(start)]+s[s.index(end):]
 assert outside(src)==outside(prior)
 section=src[src.index(start):src.index(end)]
 assert all(x not in section for x in ('localStorage','sessionStorage','indexedDB','caches.','/storage/v1/','supabase.from(','KGAudio.play(','kg_chart_f2_'))
 assert section.count('kg_chart_ol1b_save_quiz')==1
 assert section.count("operation:'quiz'")==1
 assert section.count("'/rest/v1/rpc/'")==1
 assert section.count('supabase.rpc(name,args)')==1
 assert section.count('kg_chart_ol1b_save_progress')==1
 assert section.count('kg_chart_ol1b_submit_flags')==1
 assert section.count('/functions/v1/kg-ol2-chart-media')==1
 subprocess.run(['git','diff','--check',BASE,'HEAD'],check=True)
 print('OL2_S4A_SCOPE_PASS')
