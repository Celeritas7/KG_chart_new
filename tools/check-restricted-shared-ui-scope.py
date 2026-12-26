"""Exact preservation assertions for the shared KG Chart presentation correction."""
import json
import re
import subprocess
from pathlib import Path

BASE = "0aeb94fc09994057876ab84624a5cbb78d941ab6"
def git(*args): return subprocess.check_output(["git", *args],text=True)
def section(s,a,b):
    i=s.index(a);j=s.index(b,i+len(a));return s[i:j]
src=Path("index.html").read_text()
if git("merge-base","origin/main","HEAD").strip()==BASE:
    old=git("show",BASE+":index.html")
    assert section(src,"    function AppContent() {","    // OL-2 online Chart reader:")==section(old,"    function AppContent() {","    // OL-2 online Chart reader:")
    assert section(src,"    async function ol2ChartLoadMedia(","    const KG_OL2_ONLINE_RATING_ENABLED")==section(old,"    async function ol2ChartLoadMedia(","    const KG_OL2_ONLINE_RATING_ENABLED")
    flags=lambda s: sorted(re.findall(r"const (?:KG_OL2_[A-Z0-9_]+|U3C1_SCOPED_UI_ENABLED) = (?:true|false);",s))
    assert flags(src)==flags(old)
    frozen=json.loads(Path("tools/tests/fixtures/ol2-pre-shared-ui.json").read_text())
    assert frozen["base"]==BASE
    assert frozen["media"]==section(old,"    // Presentation only. Every action and object URL belongs to the current","    function VocabCard(")
    end="    // End restricted learner presentation helpers.\n"
    assert frozen["helper"]==section(old,"    // Restricted learner presentation helpers.\n",end)+end
    assert frozen["render"]==section(old,"      if (view?.state === 'legacy') return <AppContent />;\n","    // End OL-2 online Chart reader.")
    changed=set(git("diff","--name-only",BASE,"HEAD").splitlines())
    expected={"index.html","tools/tests/fixtures/ol2-pre-shared-ui.json","tools/tests/ol2-historical-reader-presentation.mjs","tools/tests/ol2-m2-online-media-browser.mjs","tools/tests/ol2-online-chart-browser.mjs","tools/tests/kg-restricted-shared-ui-browser.mjs","tools/check-restricted-shared-ui-scope.py",".github/workflows/kg-ol2-m2-online-media.yml","docs/KG-RESTRICTED-SHARED-UI.md"}
    assert changed==expected,(changed,expected)
    subprocess.run(["git","diff","--check",BASE,"HEAD"],check=True)
assert "const KG_OL2_ONLINE_CHART_ENABLED = true;" in src
assert "const U3C1_SCOPED_UI_ENABLED = false;" in src
assert "const U3D1_OFFLINE_ACCESS_ENABLED = false;" in Path("offline/runtime.js").read_text()
print("KG_RESTRICTED_SHARED_UI_SCOPE_PASS")
