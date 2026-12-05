# OL-3C bound table proposal and recovery rehearsal

This continues the existing consolidated OL-3C repository work. It connects the
[source and catalog dependency checker](OL-3C-DEPENDENCY-READINESS.md) to the
[ordinary-table correction renderer](OL-3C-SCOPED-TABLE-CORRECTION.md). It does not
install a boundary or authorize a hosted capture, deployment, account admission
or activation. Private identities and public-content classification remain
separate owner decisions.

## What the connection establishes

`tools/ol3c-bound-table-rehearsal.py` reads the actual review inputs and reruns the
dependency checker before producing a disposable local proposal. A saved report
or a statement that dependencies were reviewed is insufficient. The source
repository, commit, committed and working file bytes, operation spans and whole
inventory must still match their bindings.

The proposal explicitly names its tables and binds canonical SHA-256 digests of
the complete inventory, contracts and scoped capture. Its table names must equal
the source-reached review scope. Every object must be an ordinary RLS-enabled
table in `public`, supported by the original scoped renderer. Missing or extra
tables are rejected; dependencies are never silently added. Views, routines,
embedded reads, unresolved payload columns, sequences and other dependency
findings keep the proposal held.

The bridge requires the dependency checker's **bounded catalog checks** to be
clear. The overall review remains **HOLD**, with installation unauthorized and
the existing owner, policy, indirect-dependency and hosted-acceptance gates
retained. A proposal's `trusted-only` value describes the proposed scope; it does
not record an owner's classification approval.

## Bound inputs and private output

The capture command combines the unchanged inventory query and named table
capture in one read-only, repeatable-read transaction, ending in `ROLLBACK`. It
produces a bundle with `version: 1`, `purpose: bound-table-capture-only`,
`inventory` and `capture`. This is a same-snapshot collection aid. Neither a JSON
file nor its hash proves who captured it, grants permission to capture a hosted
database, or replaces private review.

The proposal manifest has these exact fields:

| Field | Meaning |
| --- | --- |
| `version`, `purpose` | `1` and `bound-local-proposal-only` |
| `inventory_sha256` | Canonical digest of the complete inventory |
| `contracts_sha256` | Canonical digest of the complete source-operation contract |
| `capture_sha256` | Canonical digest of the complete named table capture |
| `objects` | Explicit objects with `name`, exact captured `fingerprint`, and proposed `classification: trusted-only` |

Canonical serialization sorts JSON keys, uses UTF-8 with no insignificant
spaces, and rejects duplicate keys and nonfinite values. Object order and every
other array value remain significant. The source-root IDs must match the
contract exactly. Source verification retains the dependency checker's local
Git replacement and transport restrictions.

For a separately authorized private review, the interfaces are:

```sh
python3 tools/ol3c-bound-table-rehearsal.py capture-sql fixture_private_records
python3 tools/ol3c-bound-table-rehearsal.py render \
  --bundle /private-review/capture-bundle.json \
  --contracts /private-review/contracts.json \
  --manifest /private-review/table-proposal.json \
  --source-root reviewed_app=/local-reviewed-checkout \
  --output /private-review/bound-proposal.sql
```

The tool emits SQL text; it never connects to a database or runs that SQL. Output
creation refuses an existing file or symlink, uses mode `0600`, and rejects a
destination inside a Git worktree. Normal render output contains only a fixed
hold label. Rejected inputs do not expose private paths,
object names, SQL or parser exception text in the console.

## Transaction and recovery behavior

The generated proposal preserves the original renderer's disposable database,
local socket and `postgres` checks, reviewed trust-predicate requirement, exact
table locks, fingerprint checks, existing-grant preservation and mandatory
`ROLLBACK`. It creates no new grants and cannot emit a production installer.

After acquiring the locks, it also checks the source-derived required
authenticated table privileges and schema usage against the rehearsal database.
This rejects a mismatched inventory/capture pair that would otherwise claim a
required privilege existed. The checks are preconditions, not grant repairs.

The source bindings describe the reviewed bytes at render time. Executing a
previously rendered file does not re-read application checkouts. Catalog
fingerprints and privilege assertions are checked again within the SQL
transaction; complete client and hosted compatibility still requires the
separately approved coordinated acceptance work.

## Fictional validation

The offline tests exercise exact bindings, scope equality, unsupported-surface
holds, source or capture drift, private output protection and redacted failures.
The scoped-table workflow runs 23 bound-proposal tests, five recovery-harness
tests and the five existing renderer tests:

```sh
python3 tools/tests/ol3c-bound-table-rehearsal.test.py
python3 tools/tests/ol3c-scoped-table-rehearsal.test.py
python3 tools/tests/ol3c-scoped-table-review.test.py
```

The PostgreSQL integration uses the existing inventory query against fictional
tables in a network-disabled container, then runs the real dependency checker,
bridge and generated proposal together.

The recovery harness compares full scoped fingerprints and ordered fixture
records, including an out-of-scope table, before and after normal rollback,
deliberate failure after the first table changes, and session interruption. It
also rejects captured ACL, policy and column drift and checks that a clean retry
works after recovery. Existing trusted CRUD, anonymous/nontrusted denial and
service-grant assertions remain part of the rehearsal. Both selected tables
exercise the fictional client's upsert insert and conflict-update paths with
exact returned-row checks. A separate mismatch case supplies a current table
fingerprint with a missing required privilege and an inventory claiming it is
present; the generated privilege preflight must reject it before any change.

These fixtures contain no real identities, catalog captures, application
records or pending work. Their success establishes bounded repository behavior;
it does not clear policy semantics, serial/default contracts, privileged service
paths, private identity approval, public-content classification or installation.
