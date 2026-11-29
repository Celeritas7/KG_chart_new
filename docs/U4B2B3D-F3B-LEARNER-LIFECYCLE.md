# F3B — durable restricted learner lifecycle (isolated candidate)

Reviewed main: `c2a5c8db4c2695c0ff52cb3a4545a747d7f67e27`, F3A PR #146 merged.

This phase is installed only after all earlier synthetic database suites. It is
not a production migration or an administrative UI change. The existing F3A
immutable owner/email binding remains authoritative for newly managed learners.

## State and explicit operations

The private lifecycle records are keyed by the original UID, not a reusable
email or the existence of an allowlist row. Active is the only admitted state.
Disabled retains the original allowlist row, profile and grants; revoked
physically removes admission but retains the restricted profile, grants, all
access audit rows and the original UID/email reservation. Both states deny
the same caller's existing session, legacy fallback, content and restricted
writes. A managed UID/email cannot be used to obtain an administrator role.

The verified administrator RPC is:

`kg_chart_f3b_learner_lifecycle(uuid,text,bigint,text,text[],jsonb,text[])`

Specify the original UID, normalized email, current permission revision and
destination state. Allowed transitions are active→disabled/revoked,
disabled→revoked/active, and revoked→active. Regrant must include a complete
bounded grant selection; disable/revoke rejects a supplied grant selection.
The exact original confirmed Auth identity is required to regrant; empty grants
remain restricted. Duplicate/stale requests conflict, rather than inventing a
receipt or advancing the revision twice. F3C owns historical receipt
reconciliation. Each successful transition advances the target permission
revision once, retains a private immutable lifecycle audit and adds the access
draft audit at that revision. It does not alter unrelated owners or learner
progress. The old grant replacement endpoint cannot reactivate a suspended
learner.

## Retention and identity rules

The two actual fixture allowlist cascade foreign keys (profile and access
draft audit) are redirected to a private retained email anchor; a catalog
guard refuses any unknown remaining allowlist FK. Anchors are retention
records only, not admission, a historical UID mapping, or permission grants.
Revocation records the exact prior allowlist row and regrant restores its
original ID, email, role, name and timestamp. The profile retains its original
mode and continues its revision; its grants are replaced only on explicit
regrant. Existing learner history, timestamps, IDs and prior receipts are
not deleted or recreated.

Direct removal, profile deletion, identity transfer, role escalation, mode
changes and revision regression fail closed, including historical restricted
profiles. A managed account may lose or regain confirmation while disabled
or revoked, but cannot be regranted while unconfirmed. Auth deletion and
email/UID reassignment are refused because their cascade/history semantics
are not established. Existing approved legacy reads and draft operations
remain; no historical identity is inferred or automatically converted.
Actual historical legacy→restricted conversion, email migration and receipt
adoption require F3C evidence. Restricted→legacy widening and new legacy,
admin or reviewer onboarding are not introduced by this restricted phase;
they require a separately reviewed explicit policy. This is a conservative
mode/identity transition refusal, not a claim to implement unrestricted
account conversion.

## Ordering and acceptance

The F3A identity-source statement gate remains in place. Lifecycle uses the
same physical exclusive gate update, verifies administrator authority again,
then locks exact identity, lifecycle and profile rows. A transaction-bound
private audit intent allows only exact allowlist removal/restoration. Regrant
keeps the account inactive until validated grants and revision are published.
Deferred checks require complete state and matching revision audit at commit.
A rollback leaves every earlier record unchanged. Existing restricted writer
shared-gate ordering, repeatable-read fencing and all previous F3A behavior
remain. The scope guard admits only the exact new fixture/record files and
the workflow append/exact-base dispatch; prior tests and source remain intact.

Tests cover authorization/privileges and forged administrator, identity and
mode bypasses, protected existing profiles, disable/revoke and same-owner
confirmation, exact metadata and history preservation, failed and empty
regrant, stale revisions, real RLS and sealed quiz writes, F3A enrollment
after installation, both writer/revoker orders, concurrent regrant,
rollback, stale repeatable-read, staged restoration denial, typed timezone-equivalent
allowlist metadata, and identity/administrator changes during gate waits. Exact final-head CI results are required;
the candidate does not establish hosted Auth, API, final schema, historical
migration, offline synchronization or physical-device compatibility.

All activation flags remain false. No live database, Auth user, learner
permission, device data, Edge deployment, dependency or repository settings
change. PR #46 and draft #74 untouched. F3C and Review 3 remain separate.
