# RV3-1 — Historical identity and atomic admission correction

Reviewed base: `e8429378c251af5fe3622bd19395a241e7f0680e`, merged F3C PR #148. Review 3 identified
three connected admission gaps. This phase is disposable PostgreSQL only;
no live schema, Auth, real learner, app, Edge, offline or activation change.

## Reproductions and exact correction

1. F3B's unbound admission and administrator predicates did not require a
   unique case-folded Auth email. Existing pre-guard duplicate operators
   could both enter legacy; a confirmed administrator with an unconfirmed
   duplicate could acquire admin authority. Require exactly one Auth row
   for the allowlist email, including unconfirmed duplicates. Preserve
   unique unbound legacy/reviewer/admin and active managed identities.
   Do not assign ownership or delete duplicate records. Existing Auth DML
   guards remain; unapproved duplicate identities still cannot enroll.
2. F3C's manifest omitted the protected email-keyed private_lessons
   configuration. A fresh Auth account with an orphaned membership could
   be enrolled and access a private topic through actual content RLS.
   A membership-only edit also left a no-profile historical review
   digest unchanged. Under the same existing authorization gate, include
   count and SHA256 of all exact matching rules, using case-folded email
   comparison and conservatively holding whitespace variants. Include
   wildcard language and sentence-group rules, matching rule changes
   and duplicate entries. No raw membership list is returned. Malformed
   configuration is explicitly blocked, never interpreted as no history.
   A previously unapproved orphan remains held; historical ownership
   reconciliation still requires the existing explicit reviewed manifest,
   external ownership attestation and grant selection. Existing valid
   settings remain unchanged, and explicit later membership edits use
   existing revision publication.
3. Fresh F3A wrapper at F3C did not require READ COMMITTED. Historical
   import writes use a shared gate and may not update the gate tuple.
   A repeatable-read transaction can establish its history snapshot,
   wait for such a writer, then enroll despite the committed historical
   row. Require READ COMMITTED before the physical exclusive gate update,
   as already required by historical review/apply. Existing admin and
   exact identity checks remain. In RC the waiting enrollment observes
   committed history and refuses it. No weakening of earlier revision,
   history or transaction guards.

## Verification

Add a small synthetic legacy seed before F3A after the completed F2E2g
checks. Run the unchanged historical F3A/F3B/F3C suites. Run explicit
before-fix reproductions, then install the RV3-1 correction and repeat
the acceptance checks. The pre-fix admission/metadata examples are rolled
back; the race retains only an invented historical preference record.
No trigger is disabled or test bypassed. Test actual content RLS,
duplicate approved and unapproved identities, private membership-only
history, stale review, preserved rules and records, malformed private
settings, exact owner reconciliation, both history/setting editor waits,
old transaction isolation denial, rollback, and legitimate clean
enrollment and explicit later membership grant. The exact-base scope
guard allows only the seed, correction, before/after tests, phase record
and exact workflow additions. All prior tests and source are retained.

This correction is not a hosted identity migration or a solution for
reassigning emails, independently verifying ownership evidence, or
deciding the administrative lifecycle policy. RV3-2 (admin controls),
RV3-3 (revoked-session history), RV3-4 (pronunciation transitions), RV3-5
(receipt revision integrity) and RV3-6 (numerical limits) remain separate.
No PC, hosted SQL, real learner permissions or activation. Leave PR #46
and draft #74 untouched. Exact final-head CI required before owner merge.
