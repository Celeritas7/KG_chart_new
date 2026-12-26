# R1A — Offline authentication lifecycle
Baseline: main 3b593cdc5e293d81e82c1d29583b8bdce50898cf (R1/R2 merged).

## Scope
- Observe SDK authentication events synchronously, before durable storage work.
- Separate the SDK generation from account-epoch guards; reject delayed initial session and obsolete reads.
- Restrict fabricated enrollment sessions and cached allow/admin results to disconnected access. Connected startup keeps prior enrollment private until actual SDK approval.
- Revoke the old memory/worker owner immediately. Serialize captured-owner durable lock and enrollment transactions. Check generation before publication and abort obsolete in-flight enrollment.
- Explicit or denial-driven sign-out checks its generation and actual SDK identity after local locking; it must not sign out a newer account.
- Stage owner-keyed pack and personal metadata before publication, without changing pack/outbox formats or IDs.

## Verification
The existing migration browser harness invokes R1A's actual generated offline and unified shells, each in fresh disposable browser storage and the existing network-isolated CI container. Only the SDK and transaction timing are controlled. Existing migration tests explicitly model disconnected startup; the real worker and migration checks remain intact. Tests exercise held lock and enrollment A→B→C/A, current/stale denial, explicit logout, late initial reads and callbacks, online null session, storage transaction abort, unmount, disconnected cold start, and preservation of fictional A pack/ratings/outbox.

The first submitted head `4160106e2725ef33c7b57dbcd1c9134a0decf919` failed the legacy initial-null event test and historical CI file-scope checks. Preserve this evidence in Actions; the follow-up distinguishes an initial callback matching a completed SDK read from a callback arriving after a newer SDK event. Eight existing workflow scope allowlists admit only the three new R1A documentation/browser paths. A checkpoint-specific scope guard additionally enforces exact canonical learner and audio sources, unchanged unrelated runtime regions, all activation flags OFF, and only those exact workflow allowlist edits. No test result for the corrected head is asserted here before CI completes. Physical iPad/Android and hosted auth are separate acceptance gates. Review the exact final head and failed-attempt history before merge.

## Boundaries
No SQL, schema, dependencies, restricted activation, release settings, or existing recovery/queue protocol changes. No real account, database, media, permission or installed-data operations. R1B, R2A, R3 and all later corrections remain separate. Restricted access remains NO-GO.

## Second submitted-head result
Commit `8dd513c025b79469a3122312f2c4ee9d7a603a54`: 14/15 checks passed; the full build/browser job [failed](https://github.com/Celeritas7/KG_chart_new/actions/runs/46219513122/job/141210892614). All existing C3B migration cases and the first two R1A cases passed. The A→B→C held-lock test reached the expected runtime owner but timed out waiting for the learning header. The separate offline edition reads the locally installed language catalogue; only A had a fixture pack. Seed distinct owner-scoped B/C language packs without enrolling them, assert the visible email and exact local pack and ratings ownership for every successful login, and retain failure diagnostics. This correction changes the fixture and documentation only, not the runtime or checks. Verification of the corrected head remains pending.
