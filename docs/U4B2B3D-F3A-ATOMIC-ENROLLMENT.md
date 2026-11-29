# F3A — atomic first-time restricted enrollment (fixture candidate)

Reviewed base: `6e58acbf25cc584c292b25ed0bfad65d8f934477` (F2E2g PR #145 merged).
This phase is **fixture-only** and follows the existing F2E2g database tests.
No production migration, invitation, real account change, browser integration,
offline conversion or permission activation is authorized.

## Contract

The existing no-profile compatibility branch is intentional for existing legacy
accounts, but unsafe as a step in restricted enrollment. The new
`kg_chart_f3a_enroll_restricted(uuid,text,text[],jsonb,text[])` endpoint accepts
one explicit, unique, confirmed Auth UUID and normalized email plus a complete
bounded selection. It requires a verified administrator, rechecks the actor
after locking, and rejects pre-existing account/profile state and known
historical UID/email records. It does not create Auth users or convert accounts.

A private binding (UID + email + administrator + timestamp) is staged, the
operator allowlist and restricted profile are created, and the complete grants
and audit are installed via the existing F2 grant-replacement protocol, all in
one transaction. Revision 1 exists only inside the transaction; revision 2 is
the first observable revision and is audited by the unchanged F2 helper.
Empty grants are a restricted account with no content scope, not a legacy
account. Duplicate enrollment is a definitive conflict, not another grant
replacement or an invented receipt; inspect the current server state separately.
Receipt retention and reconciliation remain F3C.

The central admission check refuses a bound identity unless its exact UID,
email, confirmed Auth row, operator allowlist and restricted profile all match
a complete binding. The fixture's historical administrator shim now also
requires a verified Auth administrator identity; the artificial flag alone
cannot confer administrator authority. Existing approved legacy users and
already-restricted profiles are not converted by F3A.

Direct new allowlist INSERT (including a new legacy/admin/reviewer row) is
blocked in this candidate: a new account cannot accidentally enter through
an allowlist-first route. That restriction is **not** applied to the live
legacy administration UI; explicit new legacy onboarding and managed lifecycle
changes require their own reviewed contract. The private binding is not
cascade-deleted. Managed profile deletion, mode changes, revision regression,
managed allowlist/identity deletion and role/email/confirmation changes are
blocked pending F3B, not implemented as revocation. Allowlist email renames
are also held pending F3B. No raw identity roster grants are added.

## Transaction ordering

Use the existing global authorization gate before identity/profile rows.
Identity-source statements take the gate before modifying rows, using a
physical same-value gate update to fence stale repeatable-read snapshots.
Enrollment uses that same fence. No logical epoch or unrelated profile
revision is changed by enrollment. The identity binding's deferred constraint
requires a complete committed enrollment; the intermediate allowlist-present,
profile-missing state is denied even within a staged transaction. F2 grant
validation, revision/audit, RLS, and existing quiz-write contracts remain in use.
F3B/C must address lifecycle authorization and historical continuity beyond
these fresh fixture identities, including cascades and existing profiles.

## Acceptance

The appended required isolated database suite exercises verified/admin-only
enrollment, malformed/oversized selections, ambiguous or unconfirmed targets,
direct admission bypasses, known historical state, transaction rollback and
nonmutation fingerprints; staged/missing-profile denial, existing legacy
compatibility, explicit empty grants, content RLS and real F2 atomic quiz
ingestion with the first observable revision; destructive shortcut denial,
normal F2 grant replacement and preserved history; concurrent enrollment
commit/rollback, a concurrent observer, identity-editor-first and
enrollment-first ordering, and stale repeatable-read denial. All data is
fictional in the fixed network-disabled disposable database. Surrogate
sequence gaps on rollback are not treated as data loss.

The historical F2E2g source tests read that phase's immutable merged tree
rather than later workflow files. No prior assertion is removed. Eight
historical workflows admit only the exact-base F3A whole-change guard;
their original paths, tests and other scope checks remain unchanged.
The required database workflow appends F3A after every prior suite.
Exact-head CI evidence must be reviewed before merge.

## Remaining gates

F3B: durable disabled/revoked lifecycle and safe mode transitions, including
identity and allowlist removal/regrant. F3C: revision and receipt continuity,
historical account/record reconciliation and retention. Then Review 3,
F2E3/E4 offline reconciliation, F6 historical compatibility, hosted final
schema/authorization, real device acceptance and separate owner approval.
All activation flags remain off. PR #46 and draft #74 untouched.
