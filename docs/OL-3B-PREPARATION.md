# OL-3B preparation — source-pinned review (4 December 2026 JST)

**Decision: preparation only. No installation, deployment, hosted access or activation approved.**

KG PR #188 is merged at `b4f3ed7c7080594a69f6d843a408d22c1c08d952`. Exact reviewed head `499bcdc9cc3abaf808c073c6817ffd9db93814db`: all 31 GitHub workflow runs completed successfully, including the [dedicated SO1 correction workflow](https://github.com/Celeritas7/KG_chart_new/actions/runs/47237396209). The connector timed out retrieving its detailed job/marker records. Record the workflow conclusion, not independently inspected marker-level evidence. The same-tab logout correction is merged; its documented simultaneous-tab, storage failure and JWT lifetime limitations remain. No manual Google rerun was requested. Physical-device acceptance and development OAuth cleanup are separate.

## Prepared source inventory

[Machine-readable manifest](OL-3B-REVIEW-MANIFEST.json) records exact Git revisions and file blob IDs obtained from the repository connector, rather than copying unpinned SQL or Edge source. The existing builders, not an independently assembled or modified SQL script, are the source of the reviewed candidate.

- KG revision: `b4f3ed7c7080594a69f6d843a408d22c1c08d952`.
- Catalyst revision: `a7d6dbc4cba5c91a4e93f7ab2844c75196bcea7b` (current newest commit returned by the connector; no Catalyst changes).
- Inactive bundle: `tools/build-ol3z2a-review.py --bundle`, expected SHA-256 `455c2a370c06d185cb0fbd26b6c2981531b7b90da44fb13343ef1e890904f9bb`. The digest is retained from the existing reviewed record; regenerate and compare exact bytes at the approved execution checkpoint. No SQL was executed in this preparation.
- Metadata SELECT: `tools/build-ol3a-review.py --preflight`. The earlier expected counts are 21 source tables, 14 functions, 64 policies and 8 triggers; exact earlier fingerprints are in the manifest. They are historical references, not a fresh live result.
- Both three-file Edge source packages were fetched at the listed exact revisions; all six Git blob IDs match the Z3 native fixture pins. Only the explicit `ol3-entry.ts` and its reviewed `ol3-legacy.ts` and `core.ts` imports belong to each candidate. KG SDK 2.99.3, Catalyst SDK 2.119.2. Never substitute the old default index or deploy the local fixture, dummy credentials or test configuration. Existing reviewed `verify_jwt=false` design relies on each explicit handler's native bearer validation; do not infer actual hosted gateway settings from source. The packaged/deployed bytes, import resolution, config and runtime still require verification.
- Keep all existing source flags and the validated legacy-only database CHECK inactive. The manifest is not a deployment artifact and does not include credentials, personal records or a deployment command.

The checked-in artifacts add no source behavior, SQL, workflow, provider configuration or feature changes. Existing builders already perform the historical input pinning and digest checks, so no duplicate build system is introduced.

## Remaining release decision: lowest-cost route

[Z4C](OL-3A3-Z4C-RELEASE-RISK-REVIEW.md) and [OL-3A1](OL-3A1-HOSTED-PREFLIGHT.md) define the original disposable hosted acceptance requirement. Local native acceptance and the merged SO1 fix do not waive it. Both Free project slots were previously occupied; no new cost or project is approved.

Recommended next action is a **scoped read-only Technical metadata preflight**. It does not require choosing an installation route first. A passing result enables a more informed choice; it does not authorize writes. The original hosted gate remains the default. If the owner explicitly approves the alternative sequence, consider a strictly inactive installation in existing Technical, followed by bounded hosted verification and a separately approved pilot. This is an exception to the original ordering, not equivalence to a disposable host. It retains shared production blast radius; do not claim restricted positive hosted tests while the system is inactive. If fresh metadata, recovery, compatibility or isolation is inadequate, stop rather than spending money, weakening the gate or improvising a production experiment.

## Gate 1 — scoped read-only preflight (approval required)

Limit reads to Technical and the exact KG/Catalyst dependencies. Recheck the original preflight (counts, expected original shape and fingerprints, absent candidate objects, owner/RLS/ACLs); supplement with effective API role memberships, default privileges, external foreign keys/views/functions/policies, realtime and auth.users trigger/function definitions or metadata fingerprints, current Edge slugs/versions/config and source fingerprints, applicable Storage bucket/policy metadata and gateway/schema exposure configuration where observable. Record only metadata and sanitized status. Do not retrieve actual user/account/lesson/progress/history rows, settings secrets, object payloads, tokens, keys or provider credentials. Do not invoke Edge/provider endpoints, create accounts, deploy, execute DDL/DML or alter either project. Do not touch General_apps. Missing connector visibility is an explicit unknown, not a pass. Compare against the prior read-only baseline and stop on unexplained drift.

## Gate 2 — separate risk decision and inactive installation approval

Before any database mutation require all of the following:

1. Owner's explicit choice of hosted acceptance route and, if alternative chosen, approval of the revised order and known shared-project risk. Keep first pilot online Chart-only and no paid requests. Retain separate eventual positive/negative hosted tests, controlled canary approval and physical-device acceptance.
2. Review fresh gate 1 receipts against exact source-pinned manifest; regenerate bundle, check SHA-256 and execution-time predicates. Review hosted database privileges and lock/timeouts, source/gateway compatibility, external dependencies and current owner/legacy service baseline.
3. Verify current authorized recovery method, available backup coverage and restore rehearsal evidence; identify gaps in Auth, Storage, Edge source/configuration and external paid effects. A SQL backup alone is not proof of full recovery. Capture only necessary approved backups securely, never in GitHub. Preserve actual learner data and other apps. Prepare compatible pre-activation recovery including exact previous deployed Edge package references; no automatic rollback to allowlist-only authorization after any managed activation. No generic DROP or data deletion script is authorized.
4. Separate owner-approved installation scope and maintenance window. Before execution regenerate exact SQL, check hash and run the agreed preflight at execution. Apply as one transaction, never split modules. Abort on drift, lock timeout, partial failure or unverifiable result. Keep legacy-only CHECK and flags inactive and confirm zero new managed enrollment/context in the approved verification path. Do not add a friend via ordinary legacy admission.
5. Only after successful verified inactive backend installation, separately approve and deploy the two explicit reviewed Edge packages to their existing slugs. Verify actual entrypoints/package digests/gateway settings and drain old requests; do not change keys, quotas or enable paid operations. If unable to verify compatibility or preserve legacy service, stop and follow the approved pre-activation recovery plan. The historical cross-service/dispatch races and JWT expiry behavior remain documented; no claim that local provider fences prove hosted egress behavior.

## Gate 3 — hosted and physical verification; explicit activation only

Before friend enrollment require a separately reviewed bounded hosted plan, including allowed identities, exact current-scope and outsider denials, old-client/raw API bypass, assigned Chart-only positive read, account switch, refresh, sign-out/reload/retry, disable/restore/revoke, current legacy compatibility and paid-route denial without paid calls. Any active canary or production mutation needs explicit separate authorization; inactive install alone cannot exercise positive managed enrollment. Verify actual Android and iPad browser/PWA on the approved endpoint, not a PC loopback or exposed test fixture. Confirm dedicated temporary development OAuth client/test-user cleanup separately. Then seek separate controlled activation approval and use reviewed R1A/R1B atomic first enrollment. Do not enable media, audio, quizzes, progress, offline packs or broader grants. Keep PR #46 and draft #74 untouched and preserve the deferred roadmap.

## Requested next owner approval

“Proceed with OL-3B read-only Technical preflight using the existing project. Metadata only; no personal records, hosted writes, provider calls, account changes, deployments, activation or additional expenditure.”

This approval is solely for the fresh read-only inspection. It is not approval of the alternative hosted acceptance order or any installation. Actual installations and activation remain NO-GO. No PC operation or new service is required for the present preparation. 
