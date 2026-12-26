# RV3-4 — Pronunciation lifecycle continuity

Reviewed base: 0d7a1dcbe78b141e4647878fcbd99ef5a705facf (merged RV3-3). Source preparation and disposable
fixture only. All activation constants remain false.

## Original gaps and correction

A previously verified legacy snapshot is not sufficient at provider dispatch:
the old caller-scoped pronunciation predicate is also true for a now-restricted
learner with that resource grant. The old router could therefore select legacy,
call Azure and use an unguarded service insert across adoption. The restricted
begin receipt also precedes the provider attempt; the old service finalization
identity lookup ignored managed suspension and historical email ambiguity.
Normal disabled tickets already failed the original revision comparison;
ambiguous historical service reservations could actually finalize.

The enabled scoped legacy route pins its original UID, canonical legacy
revision and reference/audio digest. An authenticated caller-only RPC verifies
current unbound legacy admission and reference scope under the existing gate.
A short-lived in-request continuity stamp binds exact identity, allowlist,
profile, content/quota epoch and resource. The Edge verifies the same stamp
before each Azure attempt and after provider I/O. The service-only commit
recomputes that stamp and checks legacy admission under the gate, checks the
existing quota evidence under the per-owner lock, and inserts atomically.
No raw service insert or score is returned from an unconfirmed enabled route.
The stamp is not a bearer secret or a durable receipt; legacy clients still
lack stable request IDs and exactly-once retry is not claimed. A change in
a global authorization publication invalidates a legacy stamp conservatively,
even when unrelated. No new persistent table or audio storage.

The restricted route keeps the original begin/finish wire contract.
Before each provider call (including the existing Azure retry), check the
exact original current running ticket, owner/revision, reference and digest.
A dispatch denial or transport ambiguity holds the original reservation
instead of finalizing a fictitious provider failure. Service finalization
rechecks unique confirmed UID/email and a ready active managed binding under
the original gate/profile locks, without impersonating the learner. Earlier
unbound unique restricted accounts retain compatibility. Existing saved,
running and terminal tickets are not rewritten; regrant does not rebase a
ticket. The original read-only F3C historical proof is unchanged.

## Verification boundary

Run the original complete SQL and Edge suites, an exact-base Edge reproduction
in the existing full-history CI job, then disposable before/after SQL
regressions and new source-router tests. Verify active positives, restricted
dispatch errors, ambiguous historical identity, disabled/revoked and
regrant, both finalization/lifecycle lock orders, legacy adoption and
commit races, exact stamps, role grants, quota/history preservation, and
no second provider call after a denied retry.

No provider lock spans HTTP I/O; an already dispatched external request
cannot be recalled, and provider-side exactly-once billing is not claimed.
The gate-off path and actual Edge entry remain unchanged in behavior;
real hosted rollout requires a separately reviewed installation order and
acceptance. No PC, hosted SQL, client recovery/storage, dependency, repository
settings or production activation changes. RV3-5 and RV3-6 remain separate.
