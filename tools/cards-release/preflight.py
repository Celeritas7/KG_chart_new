#!/usr/bin/env python3
"""P6E: reproducible, offline Cards release review. No DB or network client."""
import argparse
import hashlib
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]
FORWARD = "sql/kg-chart-restricted-cards.sql"
INVERSE = "sql/kg-chart-restricted-cards-rollback.sql"
PINNED = {
    FORWARD: "bfb7dfe2ef09faddcc3c3c64b7a4454c3e4499c2",
    INVERSE: "dc6d360292e773a066bd5d2337dc71e135da1305",
    "js/kg-ol2-lifecycle.js": "f1d3dbcaec8bb3865f4d60e7bee9ca0e1e0e8156",
    "js/kg-ol2-managed-replacement.js": "1ae1caf317a04d158e205a38293c05ba9353b8e6",
    "index.html": "13932f2954cde2e65764cacdbeed75f43b84d714",
}

def git_blob(data):
    return hashlib.sha1(f"blob {len(data)}\0".encode("ascii") + data).hexdigest()

GATES = {
    "index.html": "KG_OL2_ONLINE_CARDS_ENABLED",
    "js/kg-ol2-lifecycle.js": "KG_OL2_ADMIN_CARDS_ENABLED",
    "js/kg-ol2-managed-replacement.js": "KG_OL2_ADMIN_CARDS_ENABLED",
}

def load_exact(root=ROOT, *, released=False):
    """Verify either the exact predecessor or the exact three-switch release."""
    files = {}
    for path, digest in PINNED.items():
        data = (root / path).read_bytes()
        canonical = data
        if path in GATES:
            flag = GATES[path]
            expected = "true" if released else "false"
            source = data.decode("utf-8")
            if re.findall(r"\bconst\s+" + flag + r"\s*=\s*([^;]+);", source) != [expected]:
                raise ValueError(f"Expected one {expected} Cards gate: {path}")
            if released:
                canonical = replace_once(data, f"const {flag} = true;".encode(),
                                         f"const {flag} = false;".encode())
        if git_blob(canonical) != digest:
            raise ValueError(f"Unreviewed file bytes: {path}")
        files[path] = data.decode("utf-8")
    return files

def replace_once(source, old, new):
    if source.count(old) != 1:
        raise ValueError("Reviewed SQL anchor is missing or ambiguous")
    return source.replace(old, new, 1)

def preflight(source):
    # This compiler is deliberately restricted to the exact reviewed forward blob.
    if git_blob(source.encode("utf-8")) != PINNED[FORWARD]:
        raise ValueError("Unreviewed forward overlay")
    s = source[source.index("DO $restricted_cards$"):]
    s = replace_once(s, "BEGIN\n IF current_user",
        "BEGIN\n IF current_setting('transaction_read_only') IS DISTINCT FROM 'on' THEN\n"
        "  RAISE EXCEPTION 'Read-only transaction required' USING ERRCODE='25006';\n"
        " END IF;\n IF current_user")
    s = replace_once(s, " PERFORM pg_advisory_xact_lock(hashtext('kg_chart_restricted_word_quiz_v1'));\n", "")
    s = replace_once(s, " PERFORM kg_chart_ol1b_private.lock_gate_exclusive();\n", "")
    s = replace_once(s, " FOR phase IN 0..1 LOOP\n", " FOR phase IN 0..0 LOOP\n")
    start = s.index("    EXECUTE replace(definition,f.prosrc,new_body);\n")
    end = s.index("   END LOOP;\n", start)
    s = s[:start] + s[end:]
    if re.search(r"\bPERFORM\b|\bEXECUTE\s+replace\b|\bpg_advisory\b|lock_gate_exclusive\(\);", s):
        raise ValueError("Unexpected mutation or lock statement")
    return ("BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED READ ONLY;\n" + s
            + "\nSELECT 'P6E_READ_ONLY_PRECHECK_PASS' AS status,"
              "current_setting('transaction_read_only') AS read_only;\nROLLBACK;\n")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--emit-preflight", action="store_true",
                        help="Print SQL for separate read-only review; never execute it")
    parser.add_argument("--released", action="store_true",
                        help="Verify the exact P6G three-switch release instead of the inactive predecessor")
    args = parser.parse_args()
    if args.released and args.emit_preflight:
        parser.error("The predecessor SQL is not a post-installation check")
    files = load_exact(released=args.released)
    sql = preflight(files[FORWARD])
    if args.emit_preflight:
        print(sql, end="")
    else:
        if args.released:
            print("P6G_RELEASE_INPUTS_PASS: exact forward/inverse and only three true gates")
        else:
            print("P6E_RELEASE_INPUTS_PASS: exact forward/inverse and all three false gates")
        print("Preflight SHA256:", hashlib.sha256(sql.encode("utf-8")).hexdigest())

if __name__ == "__main__":
    main()
