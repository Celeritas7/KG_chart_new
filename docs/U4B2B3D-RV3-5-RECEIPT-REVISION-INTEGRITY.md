# RV3-5 — Receipt revision integrity

Reviewed base: b943c81425e6807ac1dc13d0dc54e36eadc0a336 (merged RV3-4). Scope: final assembled disposable
PostgreSQL fixture only. All application and activation source stays unchanged.

## Defect and correction

Existing rating/flag receipts and several quiz save contracts validated the
current permission revision but did not bind an already committed event to
its original capture revision. An otherwise exact old event could receive a
new revision acknowledgement after explicit regrant. That is not fresh work
or evidence that the old capture was authorized at the new revision.

Use a separate private immutable capture record, keyed by original family,
owner and event/session UUID, written only after actual new insert/acceptance
in the existing transaction. Rating IDs remain owner-scoped; quiz and flag
IDs retain their existing global uniqueness within family, even if a source
row disappears. No original receipt, hash, timestamp, version or record
changes. No historical backfill. No new public signature, client wire shape
or activation. Original exact typed/hash/owner checks and scope locks remain.

Ordinary rating/flag retries with an unknown original revision, or with a
different revision, fail with 40001; changed payloads retain existing
conflict checks. Quiz capture uses the actual parent INSERT outcome, not
a pre-insert existence guess. Exact existing sessions are permitted only
with a matching recorded revision and complete original answer/evidence
contract. Older qualifying F2E2b word/recall path evidence can establish
its already recorded revision only when owner, type, language, complete
answer IDs, and applicable MCQ evidence match. No sidecar is manufactured
for that history. Unknown or partial historical quizzes stay held, including
colour summaries/receipts without capture revision. Invalid subsequent
answer/evidence writes roll back the original new parent and capture
together. Existing F3C immutable/retention safeguards protect the sidecar,
and the current manifest includes its count/digest and known revision floor.

Historical proof, preference/completion/pronunciation/admin recovery
protocols remain unchanged. A denied mutation is not permission to rebase,
erase, reissue or automatically acknowledge original local work. The existing
F3C read-only historical proof still conservatively holds unsupported kinds;
later reconciliation consumers are separate. No historical scope display
or JavaScript-safe revision bound changes (F6 and RV3-6 respectively).

## Verification

Run every earlier suite unchanged, then reproduce all older families'
cross-revision ACKs and apply this correction. Verify older known/unknown
captures, partial preservation, new exact retries, equivalent typed
payloads, conflicts, independent owners, rating tombstones, mixed-batch
atomicity, rollback, publication, suspension/regrant, same-ID concurrency,
receipt privileges and immutability, and manifest participation.
Exact reviewed-base CI scope; no hosted SQL, device, PC, Edge, dependency,
settings or production deployment changes. PR #46 and draft #74 untouched.
