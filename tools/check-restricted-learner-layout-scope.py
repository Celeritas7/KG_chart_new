"""Bound the learner-layout release to presentation and its focused checks."""

from collections import Counter
import re
import subprocess
import sys


RELEASE_BASE = "8f7324a3b395770a91b5476b562b58febbd2b465"
REVIEWED_CHANGES = {
    "index.html": "M",
    "tools/check-restricted-learner-layout-scope.py": "A",
    "tools/tests/kg-restricted-learner-layout-scope.test.py": "A",
    "tools/tests/kg-restricted-learner-layout-browser.mjs": "A",
    "tools/tests/kg-restricted-study-controls-browser.mjs": "M",
    "tools/tests/kg-restricted-word-quiz-browser.mjs": "M",
    "tools/tests/ol2-s2-audio-preferences-browser.mjs": "M",
    "tools/tests/ol2-m2-online-media-browser.mjs": "M",
    ".github/workflows/kg-restricted-learner-layout.yml": "A",
    "docs/KG-RESTRICTED-LEARNER-LAYOUT.md": "A",
}
REQUIRED_PATHS = frozenset({
    "index.html",
    "tools/check-restricted-learner-layout-scope.py",
    "tools/tests/kg-restricted-learner-layout-scope.test.py",
    "tools/tests/kg-restricted-learner-layout-browser.mjs",
    ".github/workflows/kg-restricted-learner-layout.yml",
})
ONLINE_START = b"    // OL-2 online Chart reader: separate from the historical scoped/offline route.\n"
ONLINE_END = b"    // End OL-2 online Chart reader.\n"
HELPER_START = b"    // Restricted learner presentation helpers.\n"
HELPER_END = b"    // End restricted learner presentation helpers.\n"
ROUTE_START = b"    function OL2OnlineChartRoute() {\n"
RENDER_START = (
    b"      const colourFor = w => selected?.topic==='colours' && Object.hasOwn(COLOUR_HEX,w.english_text) ? COLOUR_HEX[w.english_text] : null;\n"
    b"      return (\n"
)
OWNED_SIGN_OUT = b"()=>{if(isCurrentAuth(owner,authGeneration))logout?.request(owner);}"
CONTROL_CALL = rb"\bc(?:\?\.|\.)([A-Za-z_$][\w$]*)(?:\?\.)?\s*\("


def git(*args):
    return subprocess.check_output(["git", *args])


def unique(source, marker):
    if source.count(marker) != 1:
        raise ValueError("Require unique, unchanged presentation boundary: " + marker.decode().strip())
    return source.index(marker)


def presentation_parts(source):
    start = unique(source, ONLINE_START) + len(ONLINE_START)
    end = unique(source, ONLINE_END)
    if end <= start:
        raise ValueError("Online Chart boundary comments are out of order")
    section = source[start:end]
    helper = b""
    if HELPER_START in section or HELPER_END in section:
        first = unique(section, HELPER_START)
        last = unique(section, HELPER_END) + len(HELPER_END)
        route = unique(section, ROUTE_START)
        if last <= first or last > route or section[last:route].strip():
            raise ValueError("Presentation helper must sit immediately before the existing route")
        helper = section[first:last]
        # Removing the helper and its separating blank lines must restore the
        # exact existing prefix, not hide moved gates or controller statements.
        section = section[:first] + section[route:]
    split = unique(section, RENDER_START) + len(RENDER_START)
    route = unique(section, ROUTE_START)
    if route >= split:
        raise ValueError("Presentation render boundary must follow the existing route")
    render = section[split:]
    unique(render, OWNED_SIGN_OUT)
    return (source[:start], section[:split], source[end:]), render, helper


def check_scope(base, changes, modes, base_index, head_index):
    if base != RELEASE_BASE:
        raise ValueError("Learner layout requires its exact reviewed release base")
    paths = [path for _, path in changes]
    if len(set(paths)) != len(paths):
        raise ValueError("Duplicate changed path")
    if not REQUIRED_PATHS.issubset(paths):
        raise ValueError("Missing learner layout source or its dedicated validation")
    for status, path in changes:
        if REVIEWED_CHANGES.get(path) != status:
            raise ValueError("Unreviewed learner layout path or change type: " + path)
        if modes.get(path) != "100644":
            raise ValueError("Learner layout source must be an ordinary non-executable file: " + path)
    before, before_render, before_helper = presentation_parts(base_index)
    after, after_render, after_helper = presentation_parts(head_index)
    if before_helper:
        raise ValueError("The reviewed predecessor must not already contain the presentation helper")
    if before != after:
        raise ValueError("Preserve all learner source outside presentation, including gates, controller and shared header")
    if Counter(re.findall(CONTROL_CALL, before_render)) != Counter(re.findall(CONTROL_CALL, after_render)):
        raise ValueError("Presentation must retain the existing controller actions")
    # The helper may manage disclosure/focus, but must not add a second data,
    # persistence or authentication path alongside the frozen controller.
    prohibited = (
        rb"\bsupabase\b", rb"\bfetch\s*\(", rb"\bXMLHttpRequest\b",
        rb"\bWebSocket\b", rb"\bsendBeacon\s*\(", rb"\blocalStorage\b",
        rb"\bsessionStorage\b", rb"\bindexedDB\b", rb"\bcaches\s*\.",
        rb"\bdocument\s*\.\s*cookie\b", rb"\bcontroller\b",
    )
    if any(re.search(pattern, after_helper) for pattern in prohibited):
        raise ValueError("Presentation helper must not introduce data, persistence or controller access")


def main():
    if len(sys.argv) != 2 or sys.argv[1] != RELEASE_BASE:
        raise ValueError("Pass the exact reviewed learner-layout base")
    base = git("merge-base", "origin/main", "HEAD").decode().strip()
    if base != sys.argv[1]:
        raise ValueError("The actual merge base differs from the reviewed learner-layout base")
    fields = git("diff", "--name-status", "--no-renames", "-z", base, "HEAD").split(b"\0")
    if fields[-1] != b"" or (len(fields) - 1) % 2:
        raise ValueError("Unexpected Git change listing")
    changes = [(fields[i].decode(), fields[i + 1].decode()) for i in range(0, len(fields) - 1, 2)]
    modes = {}
    for _, path in changes:
        entry = git("ls-tree", "HEAD", "--", path).decode().strip()
        if not entry:
            raise ValueError("Missing changed source file: " + path)
        metadata, actual_path = entry.split("\t", 1)
        mode, object_type, _ = metadata.split()
        if object_type != "blob" or actual_path != path:
            raise ValueError("Unexpected learner-layout tree entry: " + path)
        modes[path] = mode
    check_scope(base, changes, modes,
                git("show", base + ":index.html"), git("show", "HEAD:index.html"))
    print("RESTRICTED_LEARNER_LAYOUT_SCOPE_PASS: presentation only; controller, gates, "
          "owned sign-out, shared header, administrator, SQL, Edge and offline source preserved")


if __name__ == "__main__":
    main()
