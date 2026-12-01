"""Bound the separate online Chart route. Keep previous SQL, offline and tests intact."""
import subprocess
from pathlib import Path
BASE='ee72c1a8ee5faab12db8e430d1ae1f3912342dfc'
EXPECTED={
 'index.html','js/install.js','tools/check-ol2-online-chart-scope.py',
 'tools/tests/ol2-online-chart.test.mjs','tools/tests/ol2-online-chart-browser.mjs',
 '.github/workflows/kg-ol2-online-chart.yml','docs/OL-2-ONLINE-CHART-INTERFACE.md',
}
def git(*args):
 return subprocess.check_output(['git',*args],text=True)
if git('merge-base','origin/main','HEAD').strip()==BASE:
 changes=git('diff','--name-status',BASE,'HEAD').splitlines()
 assert {line.split('\t')[-1] for line in changes}==EXPECTED,changes
 assert all(line.startswith('A\t') or line in ['M\tindex.html','M\tjs/install.js'] for line in changes),changes
 source=Path('index.html').read_text()
 start=source.index('    // OL-2 online Chart reader: separate from the historical scoped/offline route.')
 end=source.index('    // End OL-2 online Chart reader.\n\n',start)+len('    // End OL-2 online Chart reader.\n\n')
 section=source[start:end]
 stripped=source[:start]+source[end:]
 old_mount="            <AppContent />\n"
 new_mount="            {KG_OL2_ONLINE_CHART_ENABLED && !window.KGOffline ? <OL2OnlineChartRoute /> : <AppContent />}\n"
 assert stripped.count(new_mount)==1
 assert stripped.replace(new_mount,old_mount)==git('show',BASE+':index.html'),'Unreviewed canonical source change'
 assert section.count("supabase.rpc(name,args)")==1
 assert section.count("supabase.auth.getUser()")==1
 assert all(word not in section for word in ['supabase.from(', 'localStorage', 'sessionStorage', 'indexedDB', 'fetch(', 'kg_chart_my_private_lesson_visibility', 'KGAudio.play(', 'KGAudio.loadManifest('])
 prior=git('show',BASE+':js/install.js')
 expected=prior.replace("  button.textContent = 'Install KG Chart';","  button.textContent = 'Install KG Chart';\n  button.dataset.kgInstallPrompt = '';").replace("if (!deferred) return; const prompt","if (!deferred || document.querySelector('[data-ol2-online-chart]')) return; const prompt")
 assert Path('js/install.js').read_text()==expected
 subprocess.run(['git','diff','--check',BASE,'HEAD'],check=True)
 print('OL2_CHART_INTERFACE_SCOPE_PASS: exact reviewed route and install-prompt guard; prior source, SQL, offline and tests preserved')
assert 'const KG_OL2_ONLINE_CHART_ENABLED = false;' in Path('index.html').read_text()
assert 'const U3C1_SCOPED_UI_ENABLED = false;' in Path('index.html').read_text()
assert 'const U3D1_OFFLINE_ACCESS_ENABLED = false;' in Path('offline/runtime.js').read_text()
