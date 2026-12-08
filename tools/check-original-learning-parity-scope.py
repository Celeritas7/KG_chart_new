"""Verify the exact reviewed presentation-only correction against its pinned base."""
import re
import subprocess
from pathlib import Path

BASE = "3b30f1bb4735f86ea141257d3726100158204045"
def git(*args):
    return subprocess.check_output(["git", *args], text=True)
def original(path):
    return git("show", f"{BASE}:{path}")

current = Path("index.html").read_text(encoding="utf-8")
prior = original("index.html")
# Historical release validation remains pinned; do not claim its exact bytes
# represent a later, explicitly reviewed presentation correction.
def gates(src):
    return dict(re.findall(r"const\s+(KG_[A-Z0-9_]+)\s*=\s*(true|false)\s*;", src))
assert gates(current) == gates(prior), "Feature gates must stay unchanged"
assert current.count("<ChartAutoplayToggle") >= 2
assert current.count("<ChartAutoplayBar") >= 2

if git("merge-base", "HEAD", "origin/main").strip() == BASE:
    permitted = {
        "index.html",
        "kg-chart-admin.html",
        ".github/workflows/kg-cards-release-preflight.yml",
        "tools/check-original-learning-parity-scope.py",
        "tools/tests/ol2-historical-reader-presentation.mjs",
        "tools/tests/ol2-s2-audio-preferences-browser.mjs",
        "tools/tests/ol2-m2-online-media-browser.mjs",
        "tools/tests/kg-restricted-shared-ui-browser.mjs",
        "tools/tests/kg-restricted-study-controls-browser.mjs",
        "docs/KG-ORIGINAL-LEARNING-PARITY.md",
    }
    changed = set(git("diff", "--name-only", BASE, "HEAD").splitlines())
    assert changed == permitted, (changed - permitted, permitted - changed)
    assert git("rev-parse", "HEAD:index.html").strip() == "e8755f31beccf6e642ee51ec960a2bf199f08cc8"
    assert git("rev-parse", "HEAD:kg-chart-admin.html").strip() == "7d1d4d3ac851eb5ea95a27f50e5a0ef31964a986"
    # The management controller and all executable admin scripts are untouched.
    scripts = lambda html: re.findall(r"<script\b[^>]*>.*?</script>", html, re.S)
    assert scripts(Path("kg-chart-admin.html").read_text(encoding="utf-8")) == scripts(original("kg-chart-admin.html"))
    subprocess.run(["git", "diff", "--check", BASE, "HEAD"], check=True)
print("ORIGINAL_LEARNING_PARITY_SCOPE_PASS")
