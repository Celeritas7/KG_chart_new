#!/usr/bin/env python3
"""Assemble reviewed OL-1B modules into one deterministic, atomic SQL candidate.

Writes SQL to stdout only. Never connects to a database or executes a statement.
OL-1A must be installed as the separately reviewed prerequisite.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODULES = (
    'sql/kg-chart-ol1b-identity-lifecycle.sql',
    'sql/kg-chart-ol1b-source-authorization.sql',
    'sql/kg-chart-ol1b-learning-saves.sql',
)


def assemble():
    parts = ['-- OL-1B REVIEW ONLY. No activation or hosted execution authorized.',
             '-- Generated deterministically by tools/build-ol1b-candidate.py.',
             'BEGIN;',
             "SELECT pg_advisory_xact_lock(hashtext('kg_chart_ol1b_install_v1'));",
             (ROOT / 'sql/kg-chart-ol1b-preflight.sql').read_text()]
    for path in MODULES:
        source = (ROOT / path).read_text()
        lines = source.splitlines()
        begins = [i for i, line in enumerate(lines) if line == 'BEGIN;']
        commits = [i for i, line in enumerate(lines) if line == 'COMMIT;']
        if len(begins) != 1 or len(commits) != 1 or commits[0] != len(lines) - 1:
            raise ValueError(f'Unexpected transaction boundary: {path}')
        body = '\n'.join(line for i, line in enumerate(lines) if i not in (begins[0], commits[0]))
        parts.extend([f'-- MODULE: {path}', body])
    parts.append('COMMIT;')
    return '\n\n'.join(parts) + '\n'


if __name__ == '__main__':
    print(assemble(), end='')
