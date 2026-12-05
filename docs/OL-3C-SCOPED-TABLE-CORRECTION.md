# OL-3C exact scoped table correction preparation

This is part of the existing hosted acceptance phase, not an additional release phase. It is not an installer. No hosted mutation, account admission, application deployment or provider request is authorized.

The reviewed legacy client paths require exact per-object authorization, without replacing their existing policy predicates or losing trusted CRUD/service permissions. `tools/ol3c-scoped-table-review.py` captures a named catalog subset and renders an explicit trusted-only proposal for ordinary RLS-enabled tables. It adds restrictive trusted and anonymous-denial policies and removes unnecessary direct client grants. It does not create permissive policies, alter data, enroll trusted users, or grant new permissions. Existing ordinary authenticated grants and effective grants of all other roles must remain unchanged. The proposal aborts if a captured fingerprint differs, if RLS/column ACL/inheritance/ownership is unsupported, or if grants cannot be preserved. Private output is always rollback-only, requires a named disposable local database and reviewed trust predicate, and cannot be installed through this tool.

The capture covers relation definition metadata, policy expressions, ACLs, column definitions, constraints, user triggers and selected effective role grants. It does not prove all indirect dependencies, role memberships, function bodies, view behavior, sequences, Storage byte delivery, future object grants or gateway isolation. It is one component of the exact correction, not release acceptance. A separate reviewed operation-specific change is required for any held surfaces. The fixture uses a synthetic trust predicate; the source-shaped predicate and verified REST candidate are reviewed separately in PR #195. The production trust predicate and source changes are still uninstalled.

The [bound table proposal](OL-3C-BOUND-TABLE-REHEARSAL.md) now provides the combined source/dependency-to-SQL preparation path. It reruns the offline dependency checker against exact source bytes and raw inventory, binds the complete contracts and capture, requires exact ordinary-table scope equality, and checks source-derived required privileges inside the generated transaction. The original renderer below remains the rollback-only foundation; its prose evidence field alone does not establish the new source binding or dependency check. Neither interface clears owner approvals or authorizes installation.

Private review workflow (never publish real capture, identity, object manifests or generated SQL):

```sh
python3 tools/ol3c-scoped-table-review.py capture-sql fixture_private_records
python3 tools/ol3c-scoped-table-review.py render --capture private-capture.json --manifest private-scope.json --output private-proposal.sql
```

The first command produces a SELECT-only catalog query. The second uses a version-1 `local-proposal-only` manifest containing explicit object names, fingerprints, `trusted-only` classification and source/dependency evidence. No automatic expansion of the named scope. Actual private proposals remain outside the repository. Owner review of the classification, private trusted-account membership, compatible client preparation and exact dependency closure is required before any separately approved installation. Do not run the generated SQL against Technical.

CI checks only fictional objects: exact metadata drift rejection, preserved grants, denied anonymous/nontrusted operations, trusted CRUD, out-of-scope preservation and rollback. The combined bound-proposal rehearsal additionally compares complete scoped fingerprints and fixture records after normal rollback, partial failure and session interruption, and checks recovery before retry. No real application data, credentials or hosted test calls.
