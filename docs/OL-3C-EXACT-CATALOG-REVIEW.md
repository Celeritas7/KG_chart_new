# OL-3C exact private catalog review packet

**Repository preparation only. Installation, deployment, and friend admission remain HOLD.** This continues Gate 1 rather than creating a new release phase.

The previous compact inventory and source-bound ordinary-table rollback rehearsal remain unchanged. The new packet addresses missing evidence for exact per-object correction, not permission to modify the server.

## What the packet contains

- The existing compact inventory, including original RLS expressions, routine hashes, effective API grants, view/sequence links, default ACLs, publications and Storage bucket metadata.
- Exact view and public function/procedure definitions (including overload identity arguments), owner, ACL, execution mode, and routine configuration.
- Exact column types, ACLs, generated/identity/default expressions, constraints, indexes, triggers (including internal triggers), sequence configuration (not current sequence values), and direct catalog dependencies of public relations and Storage objects/buckets. Dependencies include references associated with policies, defaults, indexes, triggers, constraints and view rewrite rules.
- Reachable role membership edges including inheritance and SET/admin options, rooted in the API roles, captured owners and relevant default-grant owners. No password hashes, application user rows, secret-store queries, object bytes, or application data are read.

Both inventories are collected by one statement inside a read-only repeatable-read transaction with bounded statement/lock timeouts and mandatory ROLLBACK. PostgreSQL 17 catalog behavior is exercised in a disposable fixture.

**Sensitive:** full definitions and expressions can contain private literals. Their collection requires explicit separately approved scope; keep the entire capture and review output in protected local storage, outside repositories, CI artifacts and chat. No real capture was obtained here. Do not run the SQL through an unapproved connector. The packet includes full public routine definitions, not private-schema routine bodies. Direct catalog dependencies can identify such references but cannot prove the completeness of runtime SQL, string-bodied routine references, dynamically selected targets, foreign servers, gateway/Realtime/GraphQL/Auth configuration, Edge/service paths, or Storage byte visibility. Those remain held.

## Offline preparation and private review

The tool does not connect to a database. It emits fixed SQL and checks previously collected private JSON:

```sh
python3 tools/ol3c-exact-catalog-review.py capture-sql
python3 tools/ol3c-exact-catalog-review.py check --bundle /private/exact.json --output /private/review.json
python3 tools/ol3c-exact-catalog-review.py compare --baseline /private/exact.json --fresh /private/fresh.json --output /private/drift.json
```

The capture interface is not authorization to execute a new hosted inspection. Use a trusted operator connection and private output file, after separate approval. The verifier requires exact matching object scope, relation and routine metadata, view/routine SHA-256 definitions, column ACLs and API membership coverage, and checks the recorded transitive role set. It binds the complete JSON with canonical SHA-256 and refuses duplicate keys, existing report files and repository output. A fresh comparison excludes only the inventory capture timestamp and compares the entire remaining inventory and detail packet. A successful comparison indicates no detected difference in these captured values, not an attestation of catalog origin or coverage.

The report has no definition bodies, private object names or role identifiers; it records aggregate counts and private digests. It always retains authorization HOLD. Exit 0 indicates bounded verification or no detected drift, 1 rejection, 2 detected drift. Do not publish digests from real captures.

The old source-bound dependency checker still needs a source contract tied to the new inventory digest. The ordinary-table proposal remains rollback-only and unchanged. No automatic policy synthesis, privilege grant, classification, trust registry mutation, or installer is supplied. Review the actual predicates, dependencies and original-owner requirements privately before proposing exact corrections. Independently obtain the two owner decisions (trusted identities/legacy mapping; deliberately public reference/media scope). Actual historical-client routing and remaining unsupported editor contracts remain separate holds.

## Fictional CI

The existing isolated PostgreSQL workflow runs the new exact-catalog fixture after the bound ordinary-table rehearsal. It verifies real overloaded routines, a view referencing a routine, a policy referencing a cross-schema routine, a trigger, a foreign key, a serial default, unique index, column ACL and transitive role edge. It checks mismatch rejection, detects a changed default absent from the old compact inventory, verifies restored equality, and checks private non-overwriting report creation. All input values are fictional. Passing CI proves only these repository and fixture properties, not hosted authorization.
