"""Bound OL-2-S3 to word report UI, untrusted flag rendering/export safety and tests."""
import subprocess
from pathlib import Path
BASE='d77dd072e9dfe59a7ffb751ba4a8bcb23336e7b2'
EXPECTED={'index.html','kg-chart-admin.html','docs/OL-2-S3-ONLINE-WORD-FLAGS.md','tools/check-ol2-s3-scope.py','tools/tests/ol2-m2-online-media-browser.mjs','tools/tests/ol2-s3-flags-browser.mjs','tools/tests/ol2-s3-admin-flags.test.mjs','tools/tests/ol2-s3-flag-history.sql','.github/workflows/kg-ol2-s3-flags.yml'}
def git(*args):
 return subprocess.check_output(['git',*args],text=True)
src=Path('index.html').read_text()
for flag in ('KG_OL2_ONLINE_CHART_ENABLED','KG_OL2_ONLINE_MEDIA_ENABLED','KG_OL2_ONLINE_PATH_ENABLED','KG_OL2_ONLINE_RATING_ENABLED','KG_OL2_ONLINE_AUDIO_PREFS_ENABLED','KG_OL2_ONLINE_FLAGS_ENABLED','U3C1_SCOPED_UI_ENABLED'):
 assert f'const {flag} = {str(flag in ("KG_OL2_ONLINE_CHART_ENABLED", "KG_OL2_ONLINE_MEDIA_ENABLED", "KG_OL2_ONLINE_PATH_ENABLED", "KG_OL2_ONLINE_AUDIO_PREFS_ENABLED", "KG_OL2_ONLINE_FLAGS_ENABLED")).lower()};' in src
assert 'const U3D1_OFFLINE_ACCESS_ENABLED = false;' in Path('offline/runtime.js').read_text()
if git('merge-base','origin/main','HEAD').strip()==BASE:
 changes=git('diff','--name-status',BASE,'HEAD').splitlines()
 assert {x.split('\t')[-1] for x in changes}==EXPECTED,changes
 assert all(x.startswith('A\t') or x in ('M\tindex.html','M\tkg-chart-admin.html','M\ttools/tests/ol2-m2-online-media-browser.mjs') for x in changes)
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
 assert 'kg_chart_f2_' not in section and 'kg_chart_ol1b_save_quiz' not in section
 assert section.count("'/rest/v1/rpc/'")==1
 assert section.count("p_kind:'audio',p_language:null,p_vocabulary:null")==1
 assert section.count('c.saveAudioPrefs =')==1
 assert section.count('async function ol2RatingRpc(')==1
 assert section.count('kg_chart_ol1b_submit_flags')==1
 assert section.count("operation:'flag'")==1
 assert section.count('c.submitFlag =')==1
 old_admin=git('show',BASE+':kg-chart-admin.html')
 new_admin=Path('kg-chart-admin.html').read_text()
 def outside_flags(s):
  a=s.index('// ===== FLAGS =====')
  b=s.index('// ===== FLAGS EXPORT =====')
  c=s.index('async function resolveFlag(id,status)',a)
  d=s.index('\n}',c)+2
  e=s.index('toast(`Exported ${rows.length} flags as ${fmt.toUpperCase()}`);',b)
  return s[:a]+s[c:d]+s[e:]
 assert outside_flags(old_admin)==outside_flags(new_admin),'Unreviewed administrator change or flag resolution mutation'
 assert 'escH(f.notes' in new_admin and "flagCsvCell" in new_admin
 print('OL2_S3_SCOPE_PASS')
