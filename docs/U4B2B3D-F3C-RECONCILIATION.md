# F3C — reviewed historical identity and receipt reconciliation (fixture candidate)

Reviewed base: `9a8eec5aadd6c793cdaada91e250083ec4167b3c`, merged F3B PR #147. No live schema, Auth,
learner permission, application, Edge, offline or activation changes.

## Explicit reconciliation, not automatic account adoption

A current email match alone cannot establish ownership of old email-keyed
progress, unlocks, resets or permission history. The candidate supports an
explicit, unique confirmed current operator who already has historical
allowlist state but no permanent F3A binding. `kg_chart_f3c_review_history`
returns a deterministic UID/email-bound manifest: counts and SHA256 digests
of the exact identity, profile, grants, audit, learner records, receipts,
versions and other named historical sources; known revision floor; partial
quiz count; and conflict indicators. The read takes the common exclusive
gate but writes no history. Existing profiles are not automatically adopted.

`kg_chart_f3c_reconcile_history` requires the exact reviewed digest, a
nonblank bounded external ownership-review reference (administrator
attestation, NOT independently verified evidence), an explicitly reviewed
permission revision floor at least as high as all recorded permission
revisions, and a full bounded grant selection. It revalidates administrator,
identity and the complete manifest after taking the physical exclusive
authorization gate. Conflicting ticket/quiz identities or incomplete
receipt/version chains are held. Stale review, invalid grants, failure
or rollback changes nothing. The review and commit require READ COMMITTED
so a pre-gate historical snapshot cannot be adopted after a writer commits.

Existing unbound restricted profiles can become bound; verified legacy or
no-profile operators may transition only one way to restricted under this
explicit protocol. F3A's staged binding denies admission during publication;
F3B's lifecycle initializes and retains the exact UID/email. The prior
profile and grants, review manifest, attestation, actor, time and floor
are privately retained. The new revision is reviewed floor + 1; gaps are
not fabricated as historical receipts. Previously removed/unapproved or
ambiguous accounts remain held; a strengthened F3A guard refuses orphaned
history including admin events not covered by the older list. No email
transfer/reuse, Auth deletion, restricted-to-legacy widening or automatic
assignment of historical email ownership is authorized. A hosted procedure
for independent evidence and unresolved historical accounts remains necessary.

## Original evidence and historical readback

Preserve access/lifecycle audits, private receipts, version tombstones,
pronunciation reservation provenance, and all prior learner IDs/timestamps.
Immutable receipt guards stop destructive updates/deletes/truncates and
cascade loss. Normal new writes and the reviewed ticket state transition
remain available. Existing partial ordinary quiz parents and answers are
held byte-for-byte: a new revision cannot fill the missing answers, reissue
the parent, or backfill a receipt. Colour summaries are not reinterpreted
as missing ordinary answers. No local pending draft, queue or installed
device data is modified or discarded.

The separate read-only `kg_chart_f3c_historical_receipt` requires the active
managed original owner, current permission revision/scope and an older
capture revision plus original exact request. For preferences and confirmed
completion, compare the original revision and existing hash/typed event
identity and version; for pronunciation compare the immutable reservation
identity and terminal outcome with any saved result present. Return only
historical proof metadata, never a current value, save acknowledgement,
provider score or permission grant. Missing, foreign, changed, incomplete,
and insufficiently proved events remain held, not automatically retried.
Rating/flag receipts do not store the original permission revision; the
ordinary quiz receipt family does not prove the complete original capture
in every historical case. These families remain conservatively held by
this new historical proof endpoint; the original save/recovery contracts
remain in place and no unknown provenance is inferred. Client and offline
consumption remains F2E3/E4 and later gates, not this fixture.

All named history mutation sources share the common authorization gate.
Direct authenticated legacy DML rechecks current legacy admission after
the gate, while existing definer RPCs retain their own authorization.
Writer-first stale review and adoption-first legacy write are tested.
The historical seed is introduced after all F2E2g checks, before F3A's
admission guard, using only invented records and without disabling any
guard. All earlier suites run unmodified; F3C is appended after F3B.

## Acceptance boundary

Tests cover review authorization and privacy, current identity conflict,
orphan-history admission denial, real historical legacy/restricted and
missing-profile adoption, exact revision floor, rollback, partial hold,
receipt matching and nonmutation, stale/foreign/unsupported proof, revoke
and regrant, retention guards, writer/adoption ordering and genuinely
fresh F3A enrollment. All production activation flags remain off.
The existing review and test scope guards accept only these fixture files,
one synthetic seed step, the new required database step and exact-base
historical dispatch. Exact final-head CI is required before merge.
Review 3, F2E3/E4, F6, hosted integration, physical-device and release
gates remain separate. PR #46 and draft #74 untouched.
