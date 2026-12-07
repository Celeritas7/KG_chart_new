"""Qualify the reviewed study-controls ACL addition for historical UI checks."""

import hashlib
import subprocess
import sys


RELEASE_BASE = "fa9f951f2d18415cad00116e9b83c2f53b8e557a"
SQL_SHA256 = {
    "sql/kg-chart-restricted-study-access.sql":
        "3e42d1ee0c630e6b0baa31afb2e7eceb7f7bd2932efb799b7d657f9c1000cc9f",
    "sql/kg-chart-restricted-study-access-rollback.sql":
        "6c86deb5870c764215f904aa7c449b6440ce9f492872c87ad989dcca12050941",
}
FORBIDDEN_PREFIXES = ("supabase/", "offline/")
FORBIDDEN_FILES = {
    "sw.js",
    "tools/build-offline.mjs",
    "js/kg-private-offline-playback.mjs",
}


def git(*args):
    return subprocess.check_output(["git", *args])


def check_scope(base, changes, blobs, modes):
    if base != RELEASE_BASE:
        raise ValueError("Study-controls exception requires the exact reviewed release base")
    sql_changes = {path: status for status, path in changes if path.startswith("sql/")}
    if sql_changes != {path: "A" for path in SQL_SHA256}:
        raise ValueError("Only both reviewed study access SQL additions are permitted")
    forbidden = [path for _, path in changes
                 if path.startswith(FORBIDDEN_PREFIXES) or path in FORBIDDEN_FILES]
    if forbidden:
        raise ValueError("Study controls must preserve Edge and offline sources: " + ", ".join(forbidden))
    for path, expected in SQL_SHA256.items():
        if modes.get(path) != "100644":
            raise ValueError("Reviewed SQL must remain an ordinary non-executable file: " + path)
        if hashlib.sha256(blobs[path]).hexdigest() != expected:
            raise ValueError("Reviewed study access SQL bytes changed: " + path)


def main():
    if len(sys.argv) != 2 or sys.argv[1] != RELEASE_BASE:
        raise ValueError("Pass the exact reviewed study-controls base")
    base = git("merge-base", "origin/main", "HEAD").decode().strip()
    if base != sys.argv[1]:
        raise ValueError("The actual merge base differs from the reviewed study-controls base")
    # Read the committed candidate, including status and mode. A rename or
    # deletion cannot masquerade as one of the two approved additions.
    fields = git("diff", "--name-status", "--no-renames", "-z", base, "HEAD").split(b"\0")
    if fields[-1] != b"" or (len(fields) - 1) % 2:
        raise ValueError("Unexpected Git change listing")
    changes = [(fields[i].decode(), fields[i + 1].decode()) for i in range(0, len(fields) - 1, 2)]
    blobs = {path: git("show", "HEAD:" + path) for path in SQL_SHA256}
    modes = {}
    for path in SQL_SHA256:
        entry = git("ls-tree", "HEAD", "--", path).decode().strip()
        metadata, actual_path = entry.split("\t", 1)
        mode, object_type, _ = metadata.split()
        if object_type != "blob" or actual_path != path:
            raise ValueError("Unexpected reviewed SQL tree entry: " + path)
        modes[path] = mode
    check_scope(base, changes, blobs, modes)
    print("RESTRICTED_STUDY_SCOPE_PASS: exact two SQL additions; Edge and offline sources preserved")


if __name__ == "__main__":
    main()
