# RV3-2 — Lifecycle-aware administrative path controls

Reviewed base: `f970d258e6e3f7a6e5df24e83f5197db0b305db2`, merged RV3-1 PR #149. Disposable
PostgreSQL only, installed after the unchanged historical and RV3-1 suites.

## Defect and contract

The F2D3E2 path mutation and F2E2g baseline RPCs were written before F3B.
An admitted operator's allowlist and restricted profile survive disable.
The old endpoints therefore accepted a disabled target using its current
revision, even though the learner's admission predicate denied access.
The old mutation also accepted a retained ambiguous historical profile
by either confirmed UID while the baseline RPC rejected ambiguity.

Reproduce these defects against the assembled pre-RV3-2 candidate and roll
back the illustrative mutations. A private common target guard now requires
one confirmed Auth identity, exact operator UID/email, restricted profile
and, for any matching managed binding, exact ready binding and active
lifecycle. The caller must still be a verified administrator. Both entry
points acquire their existing global/identity locks before checking the
target. The helper is not exposed to any API role and does not impersonate
the learner. Existing unbound unique historical restricted targets retain
the old compatibility path. A staged, missing, disabled, revoked or
ambiguous managed identity is not a current administrative target.

Deny new manual unlock additions/removals (including no-ops), resets and
level overrides for inactive targets. An invalid member aborts the entire
batch. Active empty-grant accounts still support the reviewed wildcard
reset; active accounts can remove retained out-of-scope overrides. The
independent administrator-only bypass contract is unchanged.

## Historical acknowledgement versus current state

Leave the old actor/hash/exact-event receipt branch in its original position,
before new-target validation. A verified original administrator may recover
a previously committed exact receipt even after disable, removal or regrant;
a changed payload or different actor cannot reuse the event. No history,
revision or learner permission is changed by that historical ACK. Current
baseline readback is denied for an inactive target. Existing UI recovery
therefore retains the original acknowledged event rather than fabricating
a current baseline. No public signature, receipt shape, client or hosted
administrative UI change is introduced.

## Verification boundary

Append before-fix reproductions, correction and after-fix tests to the
required network-disabled isolated database job. Tests cover disabled
baseline and all three operations, ambiguous target, staged incomplete
binding, active/unbound/empty-grant positives, batch rollback, current
actor privileges, disabled and revoked denial, exact historical actor
replay/conflict, regrant and active historical removal, both gate lock
orders and stale revisions. Retain prior tests and exact-base historical
scope validation; no production SQL, account/permission or Edge changes,
device work, data deletion, activation or branch-protection changes.

RV3-3 through RV3-6 and correction closure remain separate. PR #46 and draft
#74 untouched. Exact final-head CI required before manual owner merge.
