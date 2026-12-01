# OL-2 — Explicit reviewed initial permission publication

Reviewed base: `67ddc87674ae37684d5b314176ff7d93365d3223` (merged PR #159). All 13 PR-head checks passed;
four merged-main checks passed and build-and-test was still running when the
checkpoint was revalidated. This is a source-disabled repository candidate,
not permission publication, hosted installation or activation.

## Scope and decision

Extend the actual User Permissions review only when **both**
`KG_OL2_ONLINE_REVIEW_ENABLED` and the new
`KG_OL2_ONLINE_PUBLISH_ENABLED` are enabled in a fictional test fixture.
Both remain false in source. If the new helper is unavailable, the review-only
interface remains available without publication. Existing U2 and review-only
behavior are preserved with their corresponding gates off.

The reviewed learner identity, external reference, history digest, expected
revision and complete language/topic/Chart-only feature selection are displayed
first. Preparing a review does not write. A second explicit confirmation and
button action are required; editable intent must still match the reviewed
proposal. Freeze controls for that single attempt. Revalidate the current
administrator and view generation before dispatch, after the RPC and after
the authoritative readback. Auth changes, close, navigation and offline
invalidate outstanding continuations. A failed explicit administrator check
also clears reviewed identity and catalog fields even without an auth event.
Closing a dialog cannot cancel an
already-dispatched server transaction.

Reuse `kg_chart_ol1b_publish_learner` exactly; expected result revision is the
review floor plus one, not necessarily the prior profile revision plus one.
The existing SQL revalidates the unique unbound confirmed target, digest,
administrator authority and grants within the publication transaction.
Success requires both the exact UID/revision/restricted/active RPC response
and the single immutable `kg_chart_access_draft_audit` row for the exact email,
revision, administrator, reviewed_adoption action and complete grants.
The audit SELECT uses existing authenticated admin-only policy. This confirms
a historical publication, not the learner's current effective access.
Order is immaterial; duplicate, missing, unexpected or foreign evidence fails.

The RPC is not an idempotent retry protocol. No automatic retry, fallback to
U2, direct writes, persistence or server acknowledgement synthesis. If the
response is lost or malformed, even a matching grant audit does not establish
the exact reviewed UID/reference. Show unconfirmed and instruct the operator
not to resend. A definite SQL rejection with no matching audit is reported as
rejected, not success. A readback failure is unconfirmed. A closed or
interrupted view may lose the temporary evidence; recovery requires authorized
inspection of the existing lifecycle/audit records. A dedicated read-only
recovery/current managed identity view belongs to the next administration
increments. No real-account tests or production queries are performed.

## Verification

A new exact-head GitHub workflow checks the bounded file list, exact admin
wiring, source-disabled flags, one existing publish RPC and one read-only
audit table, pure contract tests and the actual administrator HTML/browser
scenarios with invented accounts, mocked RPC/audit, no external network.
Prior CI workflows and tests are unchanged. The first draft passed 44 unit
tests and the scope check; its browser adapter omitted U2's existing order()
read method. The corrected adapter retains that method and adds silent
getUser mismatch scenarios before and after publication. The OL1B backend and OL2 positive
read SQL artifacts and legacy-only CHECK remain byte-for-byte unchanged.
Synthetic browser evidence does not establish real hosted Supabase/PostgREST
or physical-device acceptance. Supabase current external documentation could
not be refreshed from this conversation; the implementation uses only the
existing pinned repository contracts and client.

## Remaining work

Next OL-2: managed grant replacement with authoritative current identity and
revision, then disable/revoke/restore. Review safe media and learning path,
supported save integrations and minimal online release; OL-3 real hosted
Auth/JWT/PostgREST/Edge/Storage acceptance, separately authorized installation
and controlled activation. Keep all held features held. Preserve F2E3/F2E4,
U4B2B-3E/F6, U4B2B-3F, Review 4, Batch 5/U4B2C-1–3, Review 5, Batch 6/U4B2D-1–3
and separate C4C release/rollback work. Earlier completed F4 and Reviews 1–3
remain completed. See the existing OL-2 interface/read/review and OL-1B records
for full security, compatibility, history, offline and Technical shared-project
boundaries. PR #46 and draft #74 untouched. Manual merge only.
