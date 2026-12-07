"""Bound OL-2-S2 to reviewed managed audio preference integration and tests/docs."""
import subprocess
from pathlib import Path
BASE='a0687cdf076e1b9a82f401dab822528dd64f30b6'
EXPECTED={'index.html','docs/OL-2-S2-ONLINE-AUDIO-PREFERENCES.md','tools/check-ol2-s2-scope.py','tools/tests/ol2-m2-online-media-browser.mjs','tools/tests/ol2-s2-audio-preferences-browser.mjs','.github/workflows/kg-ol2-s2-audio-preferences.yml'}
def git(*args):
 return subprocess.check_output(['git',*args],text=True)
src=Path('index.html').read_text()
for flag in ('KG_OL2_ONLINE_CHART_ENABLED','KG_OL2_ONLINE_MEDIA_ENABLED','KG_OL2_ONLINE_PATH_ENABLED','KG_OL2_ONLINE_RATING_ENABLED','KG_OL2_ONLINE_AUDIO_PREFS_ENABLED','U3C1_SCOPED_UI_ENABLED'):
 assert f'const {flag} = {str(flag in ("KG_OL2_ONLINE_CHART_ENABLED", "KG_OL2_ONLINE_MEDIA_ENABLED", "KG_OL2_ONLINE_PATH_ENABLED", "KG_OL2_ONLINE_AUDIO_PREFS_ENABLED", "KG_OL2_ONLINE_FLAGS_ENABLED")).lower()};' in src
assert 'const U3D1_OFFLINE_ACCESS_ENABLED = false;' in Path('offline/runtime.js').read_text()
if git('merge-base','origin/main','HEAD').strip()==BASE:
 changes=git('diff','--name-status',BASE,'HEAD').splitlines()
 assert {x.split('\t')[-1] for x in changes}==EXPECTED,changes
 assert all(x.startswith('A\t') or x in ('M\tindex.html','M\ttools/tests/ol2-m2-online-media-browser.mjs') for x in changes)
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
 assert section.count('c.stepTopic =')==1
 assert section.count('supabase.rpc(name,args)')==1
 assert section.count('kg_chart_ol1b_save_progress')==1
 assert section.count('kg_chart_ol1b_progress_state')==1
 assert 'kg_chart_f2_' not in section and 'kg_chart_ol1b_save_quiz' not in section and 'kg_chart_ol1b_submit_flags' not in section
 assert section.count("'/rest/v1/rpc/'")==1
 assert section.count("p_kind:'audio',p_language:null,p_vocabulary:null")==1
 assert section.count('c.saveAudioPrefs =')==1
 assert section.count('async function ol2RatingRpc(')==1
 print('OL2_S2_SCOPE_PASS')
