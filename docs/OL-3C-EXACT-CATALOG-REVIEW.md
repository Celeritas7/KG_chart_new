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

## Private owner-decision and correction worksheet

`tools/ol3c-reviewed-app-dependencies.json` records the documented direct names
from the eleven companion compatibility records at full source commits. This
index is public-source evidence only: it is not exhaustive coverage, an exact
source-operation contract, a claim of hosted existence, or an approval. It
does not resolve historical clients, KG's separate installed baseline, or other
service integrations.

After the exact private bundle has been collected in protected local storage:

```sh
python3 tools/ol3c-exact-catalog-review.py worksheet --bundle /private/exact.json --output /private/worksheet.json
```

The worksheet first verifies the exact bundle. It preserves every captured
relation (including views and sequences), routine overload and bucket, original
policies and catalog definitions, role membership/default privilege evidence,
and known source documentation references. Missing names and every name-only
routine reference stay unresolved; candidates are not substituted or selected.
Objects without a documented companion reference remain in the worksheet for
review and cannot be silently excluded. The trusted-identity decision is
separate from the per-object content classification; all decisions, compatibility
reviews and correction reviews start pending. The report binds the bundle and
the reference index but does not replace the source-operation dependency checker
or the exact per-object rollback rehearsal.

The output contains real private catalog definitions if the input is real.
Keep it in a private directory, outside repositories, chat and CI. The command
does not connect to the database, emit migration SQL, infer identities, or grant
access. The existing private-output non-overwrite and repository-path guards
apply. Fixture tests exercise missing and overloaded targets, preservation of
unreferenced objects and original policies, independent holds, rejected source
index shapes, and private non-overwriting output. No hosted findings or private
inputs are included in the checked-in index or tests.


## Exact routine guard rehearsal

The named Chinese rating/progress and Burmese song-review RPC source contracts
motivate a narrowly scoped, local-only correction candidate. The new renderer
supports only their explicit identity arguments; an overloaded, missing or
changed routine requires private review. It verifies the exact bundle and
manifest, requires a captured PL/pgSQL function with its expected execution
mode and explicit search path, and emits rollback-only SQL. Before any change,
the disposable database must match all selected definition, owner, ACL and
effective API-role fingerprints. The guard wraps the original routine block
before its declarations and exception handlers. It requires the verified
trusted predicate and, for the Chinese caller-supplied UID contracts, the
original authenticated UID. Original signatures, return types, attributes,
body statements and non-PUBLIC/non-anonymous direct grants are preserved in
the rehearsal; no service grants are invented. If removal of PUBLIC access
changes an existing effective authenticated or service grant, the rehearsal
fails and rolls back.

The private input manifest is version 1, purpose
`routine-local-rehearsal-only`, with the exact bundle digest and explicitly
selected `objects` containing `name`, `args`, proposed
`classification: trusted-only` and `service_path: hold`. The latter is
mandatory: the retained grant is not proof of service runtime compatibility.
No service caller is admitted through an inferred exception. The command
`python3 tools/ol3c-routine-rehearsal.py --bundle /private/exact.json --manifest /private/routines.json --output /private/rehearsal.sql`
does not execute SQL. It writes privately and never produces an installation
migration. Local execution requires the named disposable database, Unix
socket, postgres user and reviewed trust/identity fixture. The full
transaction always rolls back. No real catalog definitions, hashes, roles or
identities are included in repository fixtures.

The added PostgreSQL rehearsal uses fictional owner ratings and song review
records to exercise trusted return/write compatibility, newer-wins behavior,
wrong-owner and untrusted denial before the original body, anonymous closure,
unselected overload preservation, exact ACL drift and inherited-service
grant holds, and rollback/retry. Private routine definitions, actual service
and indirect callers, exact owner classifications, and installation approval
remain independently held. The fixture does not establish the full hosted
boundary or automatically convert a live routine.


## Exact-bound view and owned-sequence rehearsal

This continuation targets the three documented language-app view read paths,
not all views or sequences in the project. The private manifest must name
the views, their exact direct ordinary public-table dependencies and the
complete owned-sequence set for those tables. It is version 1 with
purpose `view-sequence-local-rehearsal-only`, the exact `bundle_sha256`,
proposed `classification: trusted-only`, `service_path: hold`, and
explicit `views`, `tables`, `sequences` name arrays. The renderer refuses
missing/extra scope, unsupported relation kinds, view routine dependencies,
column ACLs, missing captured reads, and ambiguous sequence ownership or
generation. Original catalog details, policies and role topology are compared
again in the guarded disposable transaction before changing anything. The
rendered private SQL is sensitive; base64 is quoting, not encryption.

The rehearsal adds restrictive trust and anonymous-denial policies to the
selected underlying tables, preserves original predicates and incumbent
effective privileges, switches the selected views to security-invoker and
retains only the existing authenticated read privilege. It creates no new
grants. All other effective role grants must match or the transaction fails.
Serial columns retain their existing authenticated USAGE; identity sequences
need no direct authenticated privilege for generated inserts. Anonymous
sequence privileges and unnecessary authenticated sequence privileges are
removed only from the explicitly selected owned sequences. Shared defaults,
unsupported inheritance and client ownership cause a hold. Serial USAGE
still permits direct sequence operations in SQL and is not a row-level
trust boundary. Review actual gateway, routine and service access separately.

Run the renderer locally:
`python3 tools/ol3c-view-sequence-rehearsal.py --bundle /private/exact.json --manifest /private/views.json --output /private/rehearsal.sql`.
It does not execute SQL or emit an installer. The only execution target is
the named disposable PostgreSQL fixture, with rollback and the existing
reviewed trust predicate. Definition/ACL/policy and row rollback does not
restore sequence counters after nextval; the tests deliberately advance only
fictional counters and never rehearse inserts against a real database.
The fixtures exercise three named view shapes with fictional records,
authorized and denied reads, serial/identity inserts, anonymous closure,
service read/grant preservation, extra/missing scope rejection, definition
drift, a shared default counterexample, and clean retry. No private hosted
definition or actual owner approval is committed.

This does not establish that every view expression, indirect routine,
existing service caller or legacy owner is compatible. The actual view
definitions and original-owner behavior still require private semantic
review, alongside the separate identity and public-content decisions.


## Storage metadata and consolidated correction rehearsal

The private Storage manifest is version 1, purpose
`storage-metadata-local-rehearsal-only`, exact `bundle_sha256`,
`service_path: hold` and a complete, explicit `buckets` list of
`bucket`, `classification` pairs. The bounded renderer supports
`public-reference-read-only` only for a bucket captured as public and
`trusted-only` only for a bucket captured as private. A proposed visibility
change, missing bucket, unknown classification or existing bucket-management
policy stays held. No real bucket classification or service path is approved
by selecting a fictional rehearsal value.

The renderer checks original Storage table definitions, policies, visibility,
role memberships and default grants again in the disposable transaction.
It keeps original grants and permissive policies and adds restrictive object
metadata policies for anonymous and authenticated users. Trusted clients
retain only their existing allowed paths, including upsert; untrusted clients
cannot insert, update, delete or move objects to an unclassified bucket.
Future/unclassified buckets are excluded even for trusted metadata access.
Bucket management remains unchanged under the supported original no-policy
RLS contract. Unexpected bypass privileges, ownership and column ACLs hold.
The renderer performs no bucket or object data update, no Storage API
operation, and no byte delivery test. Public buckets still permit public
download URLs regardless of metadata SELECT restrictions.

Use only in the protected local review workflow:
`python3 tools/ol3c-storage-rehearsal.py --bundle /private/exact.json --manifest /private/storage.json --output /private/storage-rehearsal.sql`.
The output is private, guarded for the disposable database and ends in
ROLLBACK. It is not an installer. Actual public-to-private transitions need
a separately approved Storage API/delivery plan, preservation of existing
URLs and offline packs, and byte-level acceptance.

The consolidated CI harness uses the four existing bounded renderers
(ordinary tables with source-bound contracts, views/owned sequences, exact
routine guards, and Storage metadata). It rechecks their original fictional
inputs, refuses transaction-boundary changes, and runs all four in one
rollback-only transaction. Combined trusted/nontrusted/service fixture checks,
a late Storage drift failure after the earlier changes, an injected error,
session interruption and clean retry verify rollback of captured metadata
and fictional records. Sequence counters are deliberately excluded from the
row/metadata rollback comparison. The combined fixture is not a production
installer or full-project compatibility proof.

## Gate 1 handoff: private evidence and owner decisions

Repository patterns and fictional rehearsals do not resolve the actual
per-object correction. Do not repeat generic fixture development merely
because CI is green. The next concrete operator work is to retain the
approved exact catalog capture privately, generate the existing worksheet,
and review it against actual source-operation contracts. Keep the exact
trusted identities/legacy mappings and explicit public reference/media
classification as separate decisions. Do not copy identities, routine bodies,
catalog digests or private worksheet output to a repository or chat. A
shareable summary may contain aggregate readiness counts only.

Before installation approval, the exact scoped correction must still
reconcile unselected objects and unsupported dependencies, actual service,
gateway, historical-client and Storage byte-delivery paths, and preserve the
existing KG inactive baseline. The current publication conflict still holds
all coordinated merges. No additional release gates are introduced.

### Public byte delivery does not authorize object listings

The revised metadata renderer denies all anonymous and untrusted authenticated object reads, including metadata in the approved public buckets. Trusted reads and mutations remain limited to the explicitly classified existing buckets and preserve the original policy conditions. The fixture verifies denial of public-bucket metadata, trusted access, unchanged public/private flags and retained service-visible records. The previous public-metadata rehearsal draft is superseded for candidate preparation; never combine both sets of policies. Public bytes, signed/download routes and Storage service compatibility still require hosted qualification. No bucket visibility flag or object content is modified by the candidate.
