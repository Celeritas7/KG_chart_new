# RV3-3 — complete retained-record revocation coverage

Reviewed base: 87376f49323818eb72d26055b75a3e76d92df806. Scope: synthetic U4B2 candidate only.

The existing lifecycle/admission predicate rejects disabled and revoked
learners, but five inherited ownership-only read policies can still expose
records to a caller with the original authenticated identity: quiz sessions,
quiz answers, ratings, topic completions and reported flags. Add a restrictive
SELECT admission conjunct to those five relations. Existing owner, scope,
admin and moderation policies remain intact; no grants, data deletes,
receipt rewrites, or RPC signature/body changes.

The before/after fixture enrolls two separate invented users per stage,
creates real quiz, rating, flag, preference and pronunciation records
through existing contracts, and models one historical completion without
inventing evidence. Test both disabled and revoked using the same
authenticated identity, inspect every readable public KG relation, exercise
existing learner RPC reads and exact retry requests, check a second active
owner and administrator, compare historical record fingerprints and
verify explicit regrant restores access and historical proof. An additional
permissive SELECT policy must not defeat the restrictive policy.

The scope guard permits only these synthetic files and exact CI integration.
Prior tests and learner source are unchanged. No hosted SQL, activation,
PC involvement or production deployment is authorized. This is a server
admission rule for requests made after a committed transition; it cannot
recall previously downloaded data or retroactively cancel a running
statement. Service-role pronunciation lifecycle behavior is RV3-4;
receipt revision semantics RV3-5 and partial-scope historical presentation
F6 remain separate.
