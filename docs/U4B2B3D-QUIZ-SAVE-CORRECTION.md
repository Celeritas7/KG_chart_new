# U4B2B-3D — reliable quiz saving (F1)

## Checkpoint and scope

The correction handoff reviewed `main` at
`55625b2c9cdace9215b7d4cbcba1bcfeda4e68b3`, the merge of
[PR #102](https://github.com/Celeritas7/KG_chart_new/pull/102).
The implementation preflight found the same current `main`. U4B2B-3C remains
the latest completed ownership phase **within its isolated fixture scope**.
The review itself did not change application code or production.

The open pull requests at preflight were
[older offline preview #46](https://github.com/Celeritas7/KG_chart_new/pull/46)
and [draft C4C release preparation #74](https://github.com/Celeritas7/KG_chart_new/pull/74).
Neither contains this correction. They are separate work and are not modified,
merged, or treated as release approval by this increment.

This first bounded 3D increment addresses **F1: word and sentence quiz saving**.
F2–F7 remain tracked below; completing F1 does not complete 3D or authorize
restricted friend access. The source conditions for F1–F6 were still present
at the implementation base. The lockfile still contained the F7 package
versions recorded by the handoff; a fresh advisory assessment belongs to the
separate dependency correction.

Repository guidance reviewed: `README.md`, the U4A/U4B1/U4B2 documents, and the
U4B2B ownership/revision documents through 3C. There is no checked-in
`AGENTS.md` at this base. Some older README roadmap links have no tracked
target; the handoff's sequence below is retained explicitly here.

## F1 defect and required recovery contract

At the reviewed base, both `persistSession` callbacks in `index.html` mark a
session saved after a returned session error or a failed answer fallback.
The in-flight reference is not released, preventing another attempt for that
run. Word-session compatibility retries also run for arbitrary errors, without
a stable session ID. Sentence-answer fallback can remove the required
`sentence_id`. These conditions must not be treated as success.

The correction must satisfy these boundaries:

- Confirm the required session and answer writes before showing a successful
  result or running the saved-session/progress/level callbacks.
- Retain an accurate pending or denied state with an explicit retry route.
  Persist recovery data under the original owner so leaving and reopening do
  not silently discard work claimed to be retained. A failed local recovery
  write must be reported honestly.
- Keep stable session and answer IDs through retries, reloads, ambiguous
  responses, and repeated clicks. Verify persisted state, including ownership
  and payload, before acknowledging a duplicate.
- Release the in-flight state on failure. A retry checks the current account
  and remains subject to current authorization. Permission denial must retain
  work without changing its owner, bypassing restrictions, or broadening a
  request.
- Use compatibility fallback only for a verified missing optional column.
  Network errors, permission denial and uncertain acknowledgment are not
  evidence of an old schema. Required content identifiers must remain intact.
- Preserve the existing offline transaction/outbox contract. Durable local
  queuing is distinct from server acknowledgment; denied or uncertain queued
  work must not be discarded or reported as uploaded.

### Implementation evidence

`js/kg-quiz-save.js` owns the new immutable save protocol. The UI checkpoints
each answered question in `kg-chart-quiz-recovery-v1:<owner>:<session>` before
attempting network writes. Session/answer UUIDs, original owner, language,
answers, scores and timestamps survive retry and reopening. The recovery copy
stores recorded answers, not a lesson/media snapshot. It is separate from the
existing installed PWA database and outbox. Another account cannot list or
submit that copy through this path.

Both actual quiz components use `useQuizSaving`, `QuizSaveStatus`, and
`QuizRecoveryPanel`. Failed writes show pending or blocked status with explicit
retry and answer-download controls. Reopening Words or Sentences exposes the
corresponding retained runs. Same-page navigation receives a recovery-change
notification even when the original saving component has unmounted. A failed
local-storage write produces a visible warning; the in-memory copy survives
same-page navigation, but closing/reloading cannot be promised safe in that
case. A before-unload warning and a JSON answer download are provided. That
download is a manual backup; this PR does not introduce a file-import UI.

Normal INSERTs remain subject to the current client account and server RLS.
Every awaited write/read is surrounded by owner checks. There is no UPSERT or
privileged bypass. Identical in-flight attempts share one operation; a
different payload reusing its ID cannot borrow its success. Only `23505`
permits exact duplicate readback; mismatch, denial or missing acknowledgment
keeps the recovery copy. A partial existing answer batch is completed with
one atomic insert of the missing subset. Permission errors never trigger
compatibility fallback. Only a precise `PGRST204`/`42703` naming an allowed
optional column can remove that field from the request. Required sentence
and vocabulary associations remain intact.

The UI acknowledges results only after both required writes are confirmed.
Progress refresh, automatic wrong-word rating, and level checks follow that
point. Pending recovery IDs are excluded from this client's displayed level
progress, and pending runs hold its level checks. Level checks also guard
against account changes during their own awaits. Offline acknowledgments say
that results are saved on this device and direct the learner to Settings for
sync status; they do not claim a server upload.

The offline adapter acknowledges exact repeated quiz inserts without adding
outbox events, rejects conflicting rows atomically, and creates owner-scoped
answer-completion markers for new F1 word/sentence sessions. Local and sync
level checks wait for their required answers. Existing history without these
markers retains its previous treatment. Colours' session-only saves are
explicitly excluded. The optional marker metadata survives the existing
recovery export/import, including compatibility with older recovery files.
No pack, historical row, or existing queued event is rewritten or removed.

The first PR CI run passed its behavioral tests and both-editions job, but
eight historical U3D/U4A workflows rejected the new F1 paths under their
earlier phase-only file boundaries. This increment extends those exact lists
for the reviewed F1 files and runs `tools/check-f1-review-scope.mjs` before
each boundary check. That guard requires the learner source outside the
word/sentence save, level, recovery and two specific component-wiring changes
to match the merge base. Negative tests reject changes to authentication,
authorization, flags, navigation, unrelated modes and scripts. Existing
default-OFF assertions, behavior tests, read-only CI permissions and bans on
backend/worker/media changes remain intact. This compatibility correction
does not fix the separate F5 backend path-trigger/ownership-test findings.

**Server boundary remains open:** session and answer inserts are separate
requests. A session may exist on the server while its answers await recovery.
This PR gates the corrected client's callbacks and local level paths; it does
not make both tables one server transaction or prove that another device or
an older client cannot count that partial session. F2 must resolve the
transactional ingestion/revision contract, including server-wide advancement
eligibility, before restricted release. Browser permission simulations are
not proof that the outstanding F2/F3 races or production enforcement are fixed.

### F1 acceptance evidence

The following evidence is from isolated fictional records and disposable
browser profiles. The no-advancement claims apply to the corrected client and
offline runtime; the server boundary above is not closed by these checks.

- [x] Word and sentence session failure leaves a visible pending/denied state;
      no success callback, progress refresh or level advancement runs.
- [x] Word and sentence answer failure, including a compatibility retry
      failure, does not acknowledge the quiz; already written session state
      and all unsaved answers remain recoverable.
- [x] A recoverable failure followed by retry creates exactly one session and
      exactly one copy of each intended answer.
- [x] Session and answer commits whose replies are lost remain idempotent;
      persisted-state assertions cover both cases.
- [x] Repeated/concurrent save attempts do not duplicate rows or run successful
      completion side effects before the required acknowledgments.
- [x] Navigation away and reopening recover pending work under the original
      owner; another account cannot display or submit it as its own work.
- [x] Revocation during saving retains the pending record and blocks denied
      replay. A later authorized retry is tested separately from denial.
- [x] Missing optional-column compatibility is tested separately from network,
      permission, duplicate and malformed-acknowledgment errors.
- [x] Existing offline/unified builds and preservation tests pass; any
      Chromium results are recorded separately from physical-device acceptance.

### Tests actually executed for this increment

| Executed local command | Result and scope |
| --- | --- |
| `npm run check:unified` | Online, offline and unified builds passed; 91 offline tests and 4 artifact tests passed. |
| `npm run test:quiz-saving` | 59 stateful save/recovery tests plus 8 source-scope guard tests passed, including both quiz families and copy/dev/memory typed-word levels. |
| `node --experimental-strip-types --test tools/tests/u2-access-ui.test.mjs tools/tests/u3*.test.mjs tools/tests/u4a-device-acceptance.test.mjs tools/tests/u4b1-restricted-device-preflight.test.mjs` | 152 existing access/media/outbox/device-preflight tests passed. |
| `npm run test:quiz-saving-ui` | 13 real Chromium UI scenarios passed against canonical JSX, fictional persistence, blocked service workers and blocked nonlocal requests. |
| `npm run test:browser-migration` | Existing disposable Chromium separate/offline-to-unified update, corrupt-candidate rejection, compatible rollback, media/audio, owner separation and queued-work preservation passed. |
| `node tools/audit-c4a-artifacts.mjs` | `C4A_ARTIFACT_CONTRACT_PASS`; release authorization remains false. |
| `git diff --check` | Passed. |

There are **314 distinct Node tests**, plus the 13 quiz UI scenarios and the
separate existing migration/rollback rehearsal. Focused overlapping reruns
are not added to that total. The local browser is Playwright's pinned
Chromium 141 build 1194 in disposable profiles. CI runs the same browser
scripts in the existing Playwright 1.56.1 container with `--network none`.
The PR description records the actual submitted head and CI result; a local
pass does not establish CI, hosted API, PostgreSQL concurrency, or physical
Android/iPad acceptance. No SQL migration or live database operation is part
of this increment.

## Remaining correction sequence

The handoff findings are work inside the existing roadmap. Use separately
reviewable PRs where needed; do not replace the phase sequence with a new
numbering scheme.

| Order | Existing phase | Bounded work and acceptance required |
| --- | --- | --- |
| 1 | U4B2B-3D | This F1 quiz-save correction and focused behavior/recovery tests. |
| 2 | U4B2B-3D | F5 database-CI trigger coverage and focused ownership-test blind spots. This is the next work item after F1 is reviewed and merged. |
| 3 | U4B2B-3D | F2 coordinated authorization/revision protocol and F3 restricted enrollment/profile lifecycle, split if necessary. |
| 4 | U4B2B-3D | F4 sentence-scope navigation correction; F7 controlled dependency correction in a separate PR before release. |
| 5 | U4B2B-3E | F6 history and progress presentation contract, tested before revoke, after revoke and after regrant. |
| 6 | U4B2B-3F | Combined regression/readiness across saves, permission changes, all corrected paths, offline preservation and rollback. |
| 7 | U4B2C-1 through U4B2C-3 | Isolated Supabase integration, real learner authorization paths and protected-media verification. |
| 8 | U4B2D-1 through U4B2D-3 | Restricted online release preparation, separately approved activation and final acceptance. |

### F5 — database CI dependencies and focused assertions

The path filter in `.github/workflows/kg-u4b2-backend.yml` includes
`tools/tests/u4b2-*`, which omits `u4b2b-revocation-race.py` and
`u4b2b-quiz-lock-prototype.sql`. It also omits consumed prerequisite fixture
and Edge-test inputs.

The follow-up must cover the complete dependency set or choose a suitable
broader trigger. Demonstrate that changes limited to either named race file,
authorization prerequisites, fixture inputs, and Edge-test dependencies
schedule the isolated database job. Keep the existing PostgreSQL 17 workflow
and its synthetic identities/network isolation.

Also strengthen the two review blind spots: give both learners the same valid
language/topic/word permissions when testing foreign answer-parent ownership,
so ownership is the only invalid condition; and assert rating/completion
`UPDATE` results immediately before a later `UPSERT` can mask them. These are
test coverage corrections, not evidence of a demonstrated ownership bypass.

### F2 — transactional permission and revision enforcement

The fixture guards coordinate through the access-profile row, while the
foundation permits direct administrative mutations to grant tables. The U2
draft RPC coordinates its own grant/revision changes but rejects restricted
profiles. The current fixture guards do not compare a client expected
revision. F1 must not be described as resolving this server protocol.

Choose and enforce one transactional protocol across profile mode, language,
topic, feature, private-resource and allowlist mutations as applicable. Every
permitted administrative path must participate, or become unavailable. Verify
the real application mutation path as well as direct bypass attempts with
production-compatible roles/schema in an isolated environment.

Acceptance includes READ COMMITTED statement races, the existing REPEATABLE
READ case, both writer/revoker orderings, final persisted rows and revisions,
expected-revision behavior for stale clients/retries, retained denied work,
unaffected learners, rollback and successful fresh actions after regrant.

### F3 — safe restricted enrollment and profile lifecycle

The current no-profile compatibility path gives an allowlisted user legacy
scope, and administrative policies permit profile deletion. Restricted
profile deletion or allowlist-first enrollment must not expose a temporary
legacy-access window.

Define atomic restricted enrollment and an explicit durable disabled/revoked
state. Test initial enrollment, deletion attempts, disabling, allowlist
removal, regrant, mode transitions and permitted concurrent lifecycle
operations. No intermediate visible state may grant a restricted learner
legacy scope. Preserve established owner and existing legacy-user behavior.

### F4 — verified sentence scope in navigation

`visibleViews`/`chooseView` receive `sentenceAccess`, but the Header's
`onViewChange` check and `LockedTopicPanel`'s `onGoQuiz` check omit it. The follow-up must
pass the same verified scope throughout visibility and navigation. Exercise
actual Header clicks for Chart plus `quiz.sentences` and Chart plus
`quiz.speak`, invalid/unverified scope, and unrelated permissions. A visible
Quiz tab must be navigable when permitted without broadening another grant.

### F7 — controlled dependency maintenance

The handoff recorded high-severity advisory entries for `postcss` 8.5.6 and
`ws` 8.19.0. The base lockfile still contains those versions. Refresh the audit
and maintainer advisories at implementation time; the old audit is not a
permanent version recommendation or proof of deployed exploitability.

Use compatible patched versions and a reviewed lockfile/dependency tree.
Assess PostCSS build-time exposure separately from the Supabase realtime `ws`
chain. Resolve or explicitly assess the relevant advisories and retain passing
online/offline/unified builds. Do not perform a broad forced audit fix or
dependency-driven deployment.

### F6 — history/progress preservation in U4B2B-3E

`kg_chart_my_answers` applies current answer/private-content authorization to
old records; the application consumes it for attempts and word strength.
Retained database rows alone therefore do not establish visible progress
preservation. Existing completed-topic unlocks must be assessed separately
from partial progress.

Agree which historical achievements, aggregates and content details remain
visible after each type of revocation while protecting private content. Test
the actual history RPC and Progress UI before revoke, after revoke and after
regrant, including partial-topic progress and an unaffected learner.

## Release and preservation boundaries

No merge, deployment, production Supabase mutation, restriction flag
activation, real learner permission change, website-data clearing or pack
deletion is authorized by this PR. The owner will merge reviewed PRs. Existing
owner access, offline study, downloaded packs, historical progress and
pending outbox work must remain intact.

Restricted friend access stays **NO-GO until U4B2D-3 acceptance and explicit
approved activation**. Source merges, SQL application, flag activation and
granting a real learner access are separate actions. Fixture passing tests
do not establish real Supabase JWT/PostgREST/Storage/Edge or physical-device
acceptance. F2/F3 and the remaining C/D gates remain necessary even when F1
tests pass.

Keep the other recorded work: unified C4C/C4D release/rollback preparation,
C5/C6 physical-device acceptance, U4A/U4B3/U4C physical restricted/offline and
rollback acceptance. Retain the later product backlog of distinct flagged
words, latest-topic quiz default, Devanagari flag prefill, word/compound
classification, component/missing-vocabulary work and sandhi audio. Reconcile
each against current source when scheduling; none is part of F1.

## Source entry points

- [3C fixture scope](U4B2B3C-TOPIC-COMPLETION-OWNERSHIP.md)
- [3B fixture scope](U4B2B3B-VOCABULARY-RATING-OWNERSHIP.md)
- [3A answer association](U4B2B3A-QUIZ-ANSWER-ASSOCIATION.md)
- [Revision prototype](U4B2B2-QUIZ-REVISION-PROTOTYPE.md)
- [Concurrency characterization](U4B2B-CONCURRENT-REVOCATION.md)
- [Isolated backend boundaries](U4B2-ISOLATED-BACKEND-VERIFICATION.md)
- [Database workflow](../.github/workflows/kg-u4b2-backend.yml)
- [Both-editions workflow](../.github/workflows/kg-dual-edition.yml)
- [Application callbacks/navigation/progress](../index.html)
- [Permission foundation](../sql/kg-chart-u1-access-foundation.sql)
- [Draft administration RPC](../sql/kg-chart-u2-access-draft.sql)
- [Content-access helpers](../sql/kg-chart-u3b1-restrictive-content-rls.sql)
- [History RPC](../sql/kg-chart-u3b3b1-legacy-private-write-rpc.sql)

## F2E1a — restricted online word and sentence integration candidate

Reviewed base: `7753db59c72a90449dcea060ad7a9ea0942ff72f`. The F2D3A endpoint exists in the disposable SQL fixture only. No production endpoint, activation flag, migration, real learner or offline outbox is changed in this increment.

The canonical F1 hook captures local-only permission provenance at quiz start from the owner-matching verified policy. Restricted drafts retain that exact revision across answer checkpoints, sealing, retries and reload. The RPC receives the original v1 envelope (without local-only saveContext) and the captured revision; its receipt must match session ID, answer count and expected revision. No direct table fallback, optional-column omission or duplicate readback is permitted for the restricted route. Missing RPC, denied/stale access, malformed receipt, storage failure, and account changes retain the original draft. The normal legacy F1 and installed offline device queue paths stay unchanged while activation is OFF. Restricted offline-facade requests are held rather than misreported as server saves; F2E3/E4 own that integration. The restricted saved result does not invoke older automatic progress/rating/level consumers; F2E2 owns their conversion.

### F3 lifecycle assumptions and reconciliation gate

* Restricted provenance is immutable; a missing, unverified, legacy-to-restricted, restricted-to-legacy or newer-revision baseline is not inferred or rebased. Existing v1 drafts without provenance are held on the restricted route, with the original download/recovery preserved. A server revision rejection does not authorize a fresh event.
* F3 must provide atomic enrollment, an explicit durable revoked/disabled identity and revision continuity across removal, regrant, email reuse and mode transitions. Until those rules are implemented and verified, a no-profile legacy snapshot is not evidence of a safe historical transition. Legacy compatibility is retained only within the existing activation-off boundary. F3C and F2E3/E4 must settle historical partials, lifecycle reconciliation and queue receipts before activation.
* The fixture accepts 1–500 answers (and its own request-size bound). New restricted runs over 500 require a smaller target; old oversized drafts are held in full, not split or truncated. The server remains authoritative for shape and payload bounds.

### Verification requirements

The existing F1 unit and browser suites now include fictional atomic RPC cases for both actual word/sentence producers, lost response and reload, malformed/device receipt, owner/storage failures, concurrent retries, missing endpoint, stale/unknown revision, mode change, oversized drafts and no direct fallback. Existing fixture SQL tests remain in place. Verify the exact PR head in both-editions and database CI. These tests do not prove real PostgREST, final schema, lifecycle, offline synchronization or physical-device acceptance; no restricted release authorization. Next bounded consumer: F2E1b timed typing and speaking after this phase is reviewed and merged.

## F2E1b — timed typing and speaking integration candidate

Reviewed base: `29018a4f4b07687964a050c8dde44766830e510c` (PR #120 merged, all exact-head checks successful). The F2D3B1 timed RPC remains an isolated SQL candidate. Extend F1 recovery with separate owner-scoped timed storage to preserve rollback compatibility with older F1 readers. Original IDs, answer associations, first-attempt evidence, capture revision and elapsed duration are checkpointed at each recorded answer; final duration and completion timestamp are frozen before network saving. Reopening a partially answered run offers recovery of only the recorded attempts at the last recorded duration, not a fabricated full run or a retry-time duration. For speaking lines only first judgments count; paragraph answers are created only after confirmation. Typing copy completion counts selected IDs, not mistake-free accuracy. The online restricted route invokes only kg_chart_f2_save_timed_quiz, verifies session/count/revision/duration, and retains failures. No direct fallback or rebasing. The existing legacy path uses stable direct inserts with readback and never drops timed evidence columns. Legacy offline queue remains the existing device-save path, not atomic server synchronization; timed completion markers/queue conversion remain F2E3/E4. Restricted offline facade is held.

The actual quiz producers render the local score separately from save acknowledgement. Recovery is available in each mode's setup. New restricted speaking paragraphs above 500 lines cannot start a saved step; restricted typing item lists are bounded and end when exhausted; old oversized records are held. Typing-best legacy behavior stays separate, while restricted preference reads/writes are deferred to F2E2d (no restricted personal-best claims). Existing raw progress and legacy best storage remain later review boundaries. F3 lifecycle assumptions from F2E1a continue to apply.

The existing F1 test commands include new timed unit cases (all four modes) and canonical browser scenarios with fictional RPCs. The historical source guard is extended only to the two reviewed timed producer regions, with negative coverage for unrelated preference, pronunciation and colour paths. No production schema, activation, outbox conversion, device-data clearing or deployment is authorized. Verify exact-head CI; hosted API, final schema, lifecycle and device acceptance remain pending. Next bounded phase: F2E1c colour evidence.

### F2E1b CI fixture correction

The initial both-editions run 46001272788 passed compilation but failed three existing typing-topic component tests because their deliberately isolated JSX harness did not provide the newly required useQuizSaving hook or recovery panel. Update that fixture only, retain all existing topic/legacy-key assertions, and assert the real Start handler selects the correct timed quiz type. Add only this exact test path to the eight historical phase scope lists; retain their other boundaries and tests. The real recovery hook remains exercised by the canonical browser and unit suites. Cloudflare reported a build failure separately; its provider-side detailed log was not available through the GitHub check. Recheck both providers on the corrected head before merge.

## F2E1c — colour quiz evidence integration candidate

Reviewed base: `1c5a93d42ba962765c6c80bb98b6f972f7917f10` (PR #121 merged; all 16 exact-head checks passed after the fixture correction). The F2D3B2 RPC remains fixture-only. The actual ColourQuizView now checkpoints each chosen phrase, the target and the displayed option order, together with the original mode, timestamps, stable session ID, owner and captured permission revision. Colour evidence is stored as ordered question objects in a separate owner-scoped recovery namespace; it is not represented as ordinary quiz-answer rows. The score is derived from the actual IDs; duplicate targets/options and malformed evidence are rejected. Replay freezes evidence, duration and mode, and validates session ID, question count, derived correct count, revision and duration in the receipt. A restricted save never falls back to a direct summary. Unknown historical summary-only requests are not upgraded or assigned invented choices. Permission changes, missing RPC, bad receipts, account changes and storage failures retain work; partial recovery sends only recorded questions. Existing restricted offline requests remain held for F2E3/E4.

Legacy production and the installed offline queue still support only colour session summaries: the existing F1 stable-ID insert/readback route confirms the summary and the UI explicitly identifies summary-only acknowledgement. Actual evidence stays in the recovery draft until that acknowledgement; it is not retroactively uploaded or asserted as stored by the old schema. No ordinary answer rows, level side effects or new offline completion markers are introduced. Colour pending recovery does not gate unrelated word-level checks. New restricted All runs above 500 require a smaller target, and existing oversized drafts are held intact; no truncation or non-atomic splitting.

New unit tests cover all three modes, exact ordered replay, score/count/revision/duration receipt validation, missing evidence, stale access, owner/storage failure, concurrent retries, large runs and legacy/device summary-only behavior. Canonical Chromium scenarios use actual ColourQuizView with fictional phrase data, capture visible target/option identities, verify lost-response recovery and partial recovery. The historical source-scope guard adds only the reviewed colour producer region and preserves negative coverage for unrelated Say It and colour rendering helpers. Existing F1/F2E1b and database tests remain. Verify exact-head CI before merge. No production changes, activation, deployment, real learner permissions or pack/data clearing. Hosted integration, lifecycle, outbox conversion and physical-device acceptance remain pending. Next bounded consumer: F2E2a vocabulary ratings.

## F2E2a — versioned vocabulary ratings integration candidate

Reviewed base: `2f468876dd97a2d89474ee41b371db63b6bdf128` (PR #122 merged, all 16 exact-head checks successful). F2C remains fixture-only; no production migration. The existing shared recovery asset now includes a separate owner/language-scoped rating event store and versioned client. Chart rating callbacks and Cards sort/Undo use the F2C baseline/read/save protocol only for verified restricted scope. A restricted click opens an explicit review of the current server rating and version before confirmation. A stable event ID, original revision, baseline version, prior rating state and new timestamps are durably written before the RPC. The restricted card does not advance optimistically and Undo is bound to the previously acknowledged version and revision. A historical receipt is not treated as the current value: read back the verified baseline and display the latest state before clearing recovery. Deletions use null rating/timestamps and retain the server tombstone version. A stale, denied, malformed or uncertain request remains recoverable; no silent rebasing, direct-write fallback or duplicate generation. Account/language scope changes invalidate old UI requests.

The recovery panel permits exact retry, JSON export and explicit review of the latest server rating. Only after observing a newer version within the original revision may the learner keep that rating and archive the original event locally; a same-version uncertain request or changed-revision event remains held. This is intentionally conservative until F3 settles lifecycle continuity. Multiple distinct word events remain independent; same-word pending records block a fresh event. Cross-tab races are resolved by the server's baseline check rather than overwriting a pending record. Legacy activation-off writes and old offline queues retain their original contract; the restricted offline facade cannot call these RPCs yet. Restricted auto-ratings after quiz completion remain deferred until an explicit rating provenance/advancement contract is available; the F2E2a change does not silently create a new rating from earlier quiz evidence. No changes to completion/reset chronology, difficulty, typing bests, account lifecycle, production schema, production permissions, downloaded packs or outbox conversion.

Focused unit tests exercise version zero, deletion tombstones, ABA, stale baseline/revision, event replay, receipt/readback errors, storage and identity, explicit archive and independent words. Isolated Chromium scenarios exercise the actual rating hook and recovery panel, lost-response reload with a superseding rating, and the actual Cards sort/Undo. The scope guard adds only the reviewed rating hook, Cards component and exact AppContent wiring, with negative checks for unrelated progress and authorization. CI must verify the exact submitted head; hosted Supabase, physical-device and restricted activation remain pending. Next bounded phase: F2E2b topic completion and reset chronology.

## F2E2b — restricted topic completion and reset chronology candidate

Reviewed base: `fdd2582a1247014569577ca035f5325608f645ed` (PR #123 merged, all 16 exact-head checks successful). F2E2b integrates the restricted learning path with a final-fixture server snapshot rather than deriving new completions from legacy history or a client wall clock. The isolated SQL extends F2D3E2 after its existing tests. Newly inserted atomic word and typing-recall sessions receive immutable answer-ID and server-confirmation evidence under the existing authorization/profile lock order. Historical sessions remain intact; their replay does not backfill evidence. A new completion uses only permitted whole confirmed sessions, original session/answer chronology, server receipt timestamps, current rules and the actual reset cutoff. Older or future-dated activity cannot gain eligibility by being uploaded again. The generic F2C timestamp-based completion operation is made internal; public rating operations keep their signature. The dedicated completion endpoint freezes event ID, expected version, revision, reset cutoff and evidence time; it checks the current eligibility under the same locks before committing. Exact replay is historical acknowledgement, not proof of a current unlocked topic.

The restricted learner path reads the verified snapshot, including manual unlocks, completion versions, server rule fields and confirmed counts. It shows a deliberate Confirm completion action for eligible topics, leaving the next topic locked until an exact receipt and current readback. Quiz acknowledgement triggers a scoped path refresh without enabling old automatic rating or difficulty side effects. Uncertain events survive reload in a separate owner/language-scoped recovery namespace. Retry uses the unchanged event; review/explicit archive of obsolete requests preserves the original record. No automatic rebasing on reset or scope change. The activation-off legacy path (including its existing optimistic completion behavior) and old offline outbox are unchanged; they are not covered by the restricted acknowledgement claim. Offline migration, legacy/hosted schema reconciliation, historical eligibility review, account lifecycle and physical-device acceptance remain release prerequisites. No SQL is applied to production and no restricted activation is authorized.

Focused fictional JS unit and canonical Chromium cases cover durable storage, no local unlock before server readback, exact lost-reply replay, reset conflict, archive and scope isolation. The appended isolated PostgreSQL case covers old-versus-fresh evidence, exact replay, reset chronology and independent learner scope. The eight historical scope lists admit only the named final-fixture SQL/test and workflow; no existing test is removed. The post-merge review identified two bounded corrections before F2E2c: F2E2b-R1 below, followed by F2E2a-R1 for the word-detail/rating-confirmation dialog obstruction.

## F2E2b-R1 Completion and reset correctness

Reviewed base: `4cf7a6103a7b9add6eaea15581530d9440294738` (PR #124 merged). The 27 November 2026 handoff reproduced a reset rounded down to milliseconds sorting before an earlier completion, a future historical completion surviving a reset without confirmed evidence, and recovery comparisons discarding the microseconds needed to archive obsolete work. This phase corrects that shared reset contract in one PR. The rating-dialog interaction remains a separate correction.

The administrative reset candidate retains the full server timestamp. Confirmed evidence must be strictly after the reset; equality is ineligible. The restricted snapshot uses the same cutoff and, after a reset, requires a matching F2E2b event and F2C receipt for the current owner, language, topic, record version, reset and completion timestamp. An unverified historical timestamp alone cannot keep a topic complete. The completion endpoint consumes this projection rather than repeating the former timestamp-only check. The timestamp used to freeze eligible evidence does not replace the current observation time or hide a newer completion.

Historical rows and receipts are retained. If a newly confirmed completion replaces an existing completion projection, its private event stores the exact prior row as `prior_completion` in the same transaction. This includes future-dated legacy rows with no trustworthy receipt. Exact replay retains that original history snapshot. No historical receipt is fabricated, and no bulk migration or account-lifecycle decision is introduced. Before a reset, finite historical completions that are not in the future retain the existing compatibility behavior; broader historical reconciliation remains in 3F and lifecycle work in F3.

The completion store and recovery panel use one exact timestamp comparison for explicit archival. A verified changed reset at or after the original evidence makes that event obsolete under the server's strict post-reset rule; a newer confirmed record version also permits the existing archive action. An unchanged cutoff, an earlier reset, a missing proof or an uncertain lost reply alone does not. Original event IDs, owners, language, permission revision, versions and timestamp strings remain unchanged in pending and archived payloads. Archiving requires the learner's existing review and explicit action, then a fresh event can use the newly confirmed baseline. Retry never rebases an old request.

Verification targets the final assembled candidate schema and actual completion UI: earlier, equal and later microsecond boundaries; timezone-equivalent timestamps; future historical rows and their preservation; fresh activity after reset; exact replay and delayed activity; current-completion downgrade rejection; final word, typing-recall and rating wrappers; archival and fresh completion; and stale receipts that cannot restore the next-topic unlock or celebration. Existing save, ownership, authorization, ordinary reset and recovery scenarios remain. This is isolated fictional-data evidence, not hosted API or physical-device acceptance. Verify all applicable CI on the final submitted commit before the owner reviews and merges.

Restricted activation remains off. Owner access, installed application data, downloaded packs, progress, history, bookmarks and pending outbox work must be preserved. This PR does not apply SQL to production, change real learner permissions, merge, deploy or authorize restricted friend access. The release boundary remains U4B2D-3 acceptance plus separately approved activation.

Next phase after owner review and merge: **F2E2a-R1 Rating confirmation from word details**. Keep modal ordering, focus and actual detail-to-rating interaction in that focused PR, then resume **F2E2c Difficulty selection and advancement**. F2E2d-g, F3, F2E3/E4, 3F, hosted acceptance and device/release gates retain their existing scope.

## F2E2a-R1 Rating confirmation from word details

Reviewed base: `8c856b1c540f72978e19bd626134b755eb9c2b15` (PR #125 merged; all five merge-commit checks passed). The handoff identified that the restricted rating confirmation and the later word-detail modal both used `z-50`. With real application positioning styles, the detail layer intercepted confirmation clicks. This phase corrects that interaction and its focus handling while preserving the existing F2E2a versioned rating protocol.

The confirmation renders above the application through a dedicated portal. The application underneath is inert while confirmation is open. Focus enters the confirmation, stays within it with Tab and Shift+Tab, and has a dialog fallback while saving disables its buttons. Escape cancels an idle review; it does not cancel an in-flight request. Closing the review restores coherent focus to the initiating control only while its original owner, language and permission-revision scope remains current. Chart/detail rating controls pass their initiating element explicitly before the asynchronous baseline read, so focus restoration does not depend on whether a pointer tap focused the button. The inline Chart rating strip stays visible while its card contains focus, including after a review closes with the pointer elsewhere. These DOM references are transient UI state and never enter durable rating events or RPC payloads.

The original confirmation, baseline, receipt, readback, retry and archive contract remains unchanged. A failed or uncertain save keeps its original durable event and can be recovered through the existing rating panel after the detail view is closed normally. Duplicate confirmation attempts share the existing action guard. Current server ratings are applied after acknowledgement, and Cards sorting and versioned Undo retain their existing behavior. The prior completion/reset correction is outside this change.

Browser verification uses the actual ChartView, DetailModal, rating hook and confirmation in their application render order with styles compiled from the canonical source. The cases exercise pointer and keyboard interaction, a narrow mobile viewport, visible focus return, busy/double-click behavior, retained failure recovery, and owner/language/revision transitions. The original quiz, completion and rating scenarios remain. The source guard admits only the exact new Chart/detail rating-origin callsites and focused-strip class outside the already reviewed rating and Cards regions, with negative checks for unrelated detail behavior and styling. Test results and the exact submitted commit are recorded in the PR; all applicable CI must pass before owner review and merge. Synthetic browser checks do not substitute for physical iPad or Android acceptance.

This is a bounded UI correction. Restricted activation stays off, the versioned rating helper and database protocol are unchanged, and no production permissions, installed app data, downloaded packs, bookmarks or outbox records are modified. Hosted integration, lifecycle, offline reconciliation, final schema and device/release gates remain pending. Restricted friend access still requires U4B2D-3 acceptance and separately approved activation.

Next bounded phase after owner review and merge: **F2E2c Difficulty selection and advancement**. Resume the existing consumer roadmap without combining this correction with difficulty, preferences, flags, pronunciation or administrative-control work.

## F2E2c Difficulty selection and advancement

Reviewed base: `5911f70766cc65d12149b7d26c189ff269520069` (PR #126 merged; all five merge-commit checks passed). This phase connects the restricted word-quiz consumer to the existing F2D3C difficulty state/select/check protocol and its final F2D3E2 administrative-cutoff behavior. It adds no SQL or production migration.

Restricted and unverified learners no longer enter the legacy level-cache, raw-summary formula, optimistic selection or old level-up RPC path. The UI waits for a validated current server state before starting an MCQ. Selecting an unlocked difficulty captures the permission revision and level version; a valid acknowledgement and matching current readback are required before confirming the selection. New quizzes, including Try Again, freeze the latest verified selected difficulty. An in-progress quiz retains its original difficulty and permission provenance. Other quiz families keep their existing behavior.

Only a confirmed atomic save for one of the six MCQ word modes can invoke the new restricted advancement callback. It verifies the original owner, language, uninterrupted permission scope and explicit difficulty, deduplicates acknowledged draft IDs in the current scope, and holds advancement while non-colour quiz work remains pending in durable or in-memory recovery. Failed, blocked or device-queued saves, typed words, sentence quizzes, timed modes, colour summaries and unconfirmed history cannot invoke it. The older automatic rating callback remains separate. A difficulty failure never repeats the already acknowledged quiz writes.

The `KGLevelState` helper permits one versioned mutation attempt and then reads current state. The existing level RPCs do not provide event receipts: an uncertain request is never automatically repeated, even with the same version, because later evidence could change a previously non-advancing check. A lost reply may show observed current state but cannot justify an action-confirmed message or unlock celebration. Stale or superseded results pause automatic advancement until deliberate Refresh difficulty or Check advancement. Background refresh does not clear that pause. Refresh observes state; it does not prove that a delayed original request has finished or cancel it. Reload reads current state without replaying level mutations, and no new durable level queue or language-only mirror is created.

Response validation enforces level bounds, safe versions, unchanged-version selection no-ops, exact changed-selection increments, and at most one unlock per check. It checks complete-session evidence totals and server rule bounds, rejects regressed or internally inconsistent readback, and suppresses stale owner/language/revision results. Progress uses server evaluation counts only. Counts from an advancing check belong to the old ceiling and are not reused for progress toward another level; newer state also clears that evaluation and any earlier celebration. Explicit and background reads cannot regress a known state within the same scope.

Focused helper tests cover valid and malformed state, delayed acknowledgement/readback, duplicates, locked requests, whole-session thresholds, lost no-op and committed replies, stale/newer versions, unavailable readback, scope changes and offline/device rejection. Styled browser tests exercise the actual word-quiz controls, confirmed-save callback, recovery, new-run difficulty and scope transitions, while retaining the existing quiz, rating-dialog, Cards and completion/reset cases. The existing source boundaries are sufficient; negative checks also protect the shared difficulty definitions and legacy formula. Exact results and submitted-source CI verification are recorded in the PR.

Restricted activation stays **OFF**. Existing quiz/rating/completion recovery, legacy level storage, installed app data, packs, bookmarks and outbox records are preserved. Native database CI remains the evidence for final receipt eligibility, administrative cutoffs and authorization; synthetic browser checks do not establish hosted integration or physical iPad/Android acceptance. F3 lifecycle, F2E3/E4 offline reconciliation, final schema and U4B2D-3/device/release gates remain pending. Restricted friend access still requires those acceptance gates and separately approved activation.

Next bounded phase after owner review and merge: **F2E2d personal preferences and typing-best integration**, continuing the existing consumer roadmap.

## F2E2d Personal preferences and typing-best integration

Reviewed base: `cbf8ace2c7f560f8c7fa404080751a6f1a9abf30` (PR #127 merged; all five merge-commit checks passed). This phase connects the audio controls and timed typing consumer to the existing F2D3D3 account preference contract. The reviewed SQL remains an isolated candidate; this phase adds no schema or production migration.

One account-wide controller owns the filtered preference snapshot and version for both consumers. Restricted voice and mute actions send only the changed field. A newly completed typing run supplies one original word-practice key and its own `{cpm,last,at}` value. The key, learner and permission scope come from the original run; an old local maximum or unowned map cannot become a new learner's patch. The server independently retains maximum CPM and the latest run's last CPM/time. These are self-reported practice metrics, separate from quiz acknowledgements, completion eligibility and difficulty advancement.

The `KGPreferenceSave` helper records each event's original owner, permission revision, baseline version, UUID, field patch and touched baseline values in a separate recovery namespace before any mutation. Every accepted new event advances the shared account version, including a no-op field value. Exact retry preserves all original arguments. A replay receipt acknowledges the original event version and reports the current version; a validated current readback is required before a consumer shows account confirmation. A newer snapshot is authoritative current state, not an attribution that the old event still supplies the current voice or personal best. Missing or malformed replies, stale versions, denied scope, changed accounts and device-queue acknowledgements retain the event without fallback or automatic rebasing.

Preference validation includes allowed fields, owner/revision identity, bounded word-only typing keys, safe versions, integer CPM limits, valid calendar timestamps and exact microsecond comparison across timezones. At the original event version, readback must match the supplied audio fields and the server's maximum/latest merge for touched typing keys. The filtered map is a time-dependent projection: an untouched historical entry can become visible at the same preference version, so whole-map equality is not used as a false consistency test. No unseen historical value is silently normalized or erased.

Audio and typing share a mutation coordinator. An unsettled change blocks fresh audio actions; a typing run that finishes meanwhile can retain its own immutable event at the last verified baseline. Conflicting events remain separate and require deliberate review. Recovery offers exact retry and JSON download. A learner can explicitly archive an outdated event only after observing a newer version in the same original owner/revision scope; the original event is durably archived before its pending copy is removed. Same-version uncertainty and changed-revision work stay held. Reload reads current preferences and lists recovery records without replaying them.

The UI separates the current run's CPM from confirmed account best/last values and prevents an unavailable or stale preference response from becoming a personal-best claim. Restricted and unverified routes cannot use the legacy raw preference-table path. Asynchronous work is bound to an uninterrupted account/policy generation, including legacy reads and typing synchronization. New legacy device mirrors are account-scoped; the existing unowned audio and typing keys and old offline outbox records remain intact for a later explicit reconciliation decision. Restricted server state is not copied into those legacy mirrors.

The source boundary admits only the preference controller/controls, typing-best helpers and existing TypingView region, exact AppContent wiring, and the preference portions of `kg-audio.js`. Negative tests preserve authentication, navigation, typing normalization, shared duration/language constants, protected media/signing/playback, and the restricted activation flag. Historical workflow exclusions are adjusted only for this preference-only audio change and still run the exact source comparison. Focused helper tests and styled Chromium scenarios cover receipt/readback, account-wide contention, exact retry/reload, version conflicts, projection/merge behavior, scoped mirrors and lifecycle races. Native database CI continues to verify the actual F2D3D3 ownership, authorization, merge, concurrency, revocation and history contract. Exact test counts and submitted-source CI identity are recorded in the PR.

Restricted activation stays **OFF**. Existing quiz, rating, completion and difficulty contracts, production data/permissions, installed packs, bookmarks and outbox records are preserved. Account deletion and broader mode transitions remain F3 work; restricted offline reconciliation remains F2E3/E4 work. Hosted integration, final schema/grants, physical iPad/Android testing, U4B2D-3 and release acceptance still precede separately approved activation. The remaining F2E2 consumers—flag submissions, pronunciation and administrative controls—continue as separate reviewed phases.

## F2E2e Restricted flag submissions

Reviewed base: `89478ef8fba28fd25cd18d0290a2570faf1dbcf2` (PR #128 merged; all five merge-commit checks passed). This phase connects the existing word, sentence, colour-phrase and Chart bulk flag forms to the final F2D3D1 `kg_chart_f2_submit_flags` contract. That SQL has no later override. No schema, grants or hosted migration change is included.

`KGFlagSave` freezes the complete authored selection before the first mutation: original owner, language, permission revision, local submission UUID, per-report UUIDs, original target IDs, reason, notes, displayed Devanagari and optional pronunciation suggestion. The immutable draft includes stable batch boundaries. Each batch contains at most ten reports and fits the 262144-byte JSONB text limit, including UTF-8, string escaping and PostgreSQL's separator overhead. The helper validates allowed fields and reasons, exactly one vocabulary/sentence/colour target, the `open` input status, target-specific reason exclusions and individual text-byte bounds. It does not invent a new ID or drop a target to make a retry compatible.

Every batch must return the exact unique set of its original report IDs, exact count and original permission revision. Receipt order is irrelevant. Each validated receipt is persisted under its own key before the next batch starts, preventing one tab's acknowledgement from overwriting another batch's progress. Errors, missing or malformed acknowledgements, changed sessions, revoked scope, stale revisions, device-facade responses and checkpoint failures stop continuation. Previously acknowledged reports remain counted, and the entire original selection remains available. Reload lists pending work without sending it; explicit retry skips durably acknowledged batches and resends unresolved batches with their original IDs and authored payload. A lost reply can therefore be recovered even after the server committed its batch. A selection larger than ten reports is not one database transaction, and the UI does not claim full success from a partial batch count.

Once every intended report is acknowledged, a compact completion marker binds the exact immutable draft with browser SHA-256. The marker is written and verified before the pending draft can be removed. Marker or cleanup failure is still a recoverable storage error. A stale in-memory or losing cross-tab copy cannot recreate completed pending work: the helper verifies the exact marker under the original current account/scope before returning success without another RPC. Compact ID receipts and the hash marker retain no authored notes or suggestions. A report with identical content but a newly and deliberately authored UUID is a separate report; the helper never deduplicates reports by target or reason alone.

Flag receipt semantics differ from preferences and ratings: the server acknowledges an authored report, not its current moderation state, and there is no required readback endpoint. Exact replay can acknowledge a resolved or dismissed report without reopening it or changing `resolved_at`. Deleted reports, changed authored content, historical rows without receipts and conflicting IDs remain held; they are never re-ID'd, adopted or downgraded to raw inserts. Current authorization is checked by the server before replay acknowledgement, and the client retains the original permission revision even though that revision is not part of the server's authored-content hash.

The single and batch forms share account/language-scoped recovery with a standalone panel outside the dialogs. Failed original persistence retains the exact draft in memory and offers JSON download; it does not permit transmission until the original can be stored. Authored forms lock their original fields for exact retry. Reopening the same selection first offers its pending reports with their original text; Create another report is an explicit separate intention with new IDs. Closing an uncertain dialog preserves recovery and ends that dialog's continuation generation, while explicit recovery can resume remaining batches. Owner, policy, language and target changes invalidate the original editor, including away-and-back transitions. Restricted success requires every receipt and completed recovery cleanup, then an explicit Done action; stale responses cannot close another form or clear a replacement Chart selection. Legacy compatibility remains within its original legacy policy and now checks scope/auth before every fallback, next batch and delayed close.

The flag dialogs use a body portal, an inert application background, contained focus, trapped Tab/Escape handling, visible Close/Done actions and guarded focus restoration. The small flag button gains only explicit focus on activation so Safari pointer input provides a usable origin; its styling and callback remain otherwise unchanged. The source guard permits the flag controller/single-dialog region, batch-dialog region, one exact recovery-panel callsite and that exact focus addition. Negative checks preserve reason constants, legacy missing-column detection, modal keyboard detection, surrounding DetailModal/Chart/AddWord behavior, authentication, navigation, media and restricted activation.

Helper cases and styled browser scenarios cover the actual word-detail, sentence, colour and bulk forms; original payloads; double activation; distinct intentional reports; unordered and malformed receipts; partial/lost batches; reload; storage faults; compact completion proof; cross-tab recovery; account/language/revision races; offline/device rejection; moderated/deleted/historical replay; and legacy continuation guards. Browser scenarios include the actual mobile-sized dialog and keyboard interaction. Native database CI remains the evidence for F2D3D1 transaction atomicity, owner stamping, authorization-before-replay, UUID ordering, concurrency, moderation and deletion semantics. Exact test counts and submitted-source CI identity are recorded in the PR.

Restricted activation stays **OFF**. This increment preserves prior quiz, rating, completion, difficulty and preference contracts, existing installed data, packs, bookmarks and outbox records. Production state is unchanged. F3 account/lifecycle and receipt-retention decisions, F2E3/E4 offline reconciliation, hosted/final-schema/grant acceptance, U4B2D-3, physical iPad/Android testing and release gates still precede separately approved activation. Next bounded consumer phase after owner review and merge: **F2E2f pronunciation assessment integration**, followed separately by administrative controls.


## Review R1 — authentication and account isolation (28 November 2026)

Reviewed main: `409884a29a8d84f7efd34bca429fc8cc507b229c`. R1 is limited to the canonical AuthProvider, AuthGate and learner-access snapshot hook. Auth events invalidate work synchronously; deferred approval work and delayed initial session results must still belong to the current generation. A verified owner transition remounts the account-local application subtree; same-owner token events keep the legacy UI but invalidate in-flight access responses. Snapshot reads verify the actual session owner both before the caller-scoped RPC and before adoption. Failed or stale results cannot reopen another owner's recovery UI or sign out a newer account.

The historical scope guard admits only the three reviewed R1 regions on this exact merge base; the default F1 guard continues rejecting auth edits. No database, SQL, permissions, storage schema, packs, outbox or deployment changes. R2, R3, R4, F4 and F7 remain separate. Physical and hosted acceptance remain outstanding; inspect the exact PR head checks before merge.

R1 build integration: the initial PR head exposed the offline generator's obsolete approval insertion point. Both compiled editions now invoke the existing enrollment bridge at the new verified-generation boundary; the bridge checks that generation before committing enrollment, and pack reads use a captured owner/epoch before publishing. No existing owner records, caches, packs, progress, bookmarks, or outbox entries are cleared. The first head's failure is retained in its check history.


## Review R2 — shared rating and flag dialog lifecycle (28 November 2026)

Reviewed main: `4c30d649c57c023410bbde0e72bfda155adf0da3` (R1 merged). Keep the first editor active and serialize later rating/flag portals in a shared ownership queue. Waiting portals are hidden and inert; only the current dialog receives focus and keyboard events. A single focus listener and root isolation snapshot are retained until the last dialog closes. Scope-qualified existing focus restoration is preserved, and a stale queued removal cannot steal focus. Escape during IME composition is left to the composition engine. No rating or flag mutation, retry, receipt or original ID protocol changes. The source guard pins this exception to the reviewed R2 base. Production scoped activation remains false. Device IME acceptance remains separate.

Initial head `71e785d0637d2d8ddb28f8722a02765e9e531df2`: first three R2 browser scenarios passed; the owner-change fixture attempted to find a rating button that Flag Mode intentionally removes. The follow-up captures the initiating element before entering Flag Mode and additionally checks the still-connected batch opener. No application behavior is changed by that test correction; the original failed run remains visible in CI history.

## Review R2B — visible dialog entry focus (29 November 2026)

Reviewed main: `2cb16cdb8f32626ed04d2045552707c09484b14c`, after merged PRs #130–#135. Remote main matched this checkpoint before editing. The only open PRs were #46 and draft #74; both remain separate. No repository or ancestor `AGENTS.md` was present in this checkout; the supplied Language learning instructions and the attached 29 November phased review govern this correction.

R2B changes exactly two application lines: the rating confirmation and shared single/batch flag `focusInside` callbacks now use normal `focus()`. This lets the existing scrollable panel reveal the enabled default control on initial entry, promotion and focus redirection. The existing queue, active-owner checks, R2A forward/reverse Tab handling, IME-aware Escape and background focus restoration are unchanged. The checkpoint-pinned scope guard requires these exact two changes and rejects every other application-source edit, including activation, authentication, preference recovery and save protocols.

### Discriminating browser evidence

The new tests were first run against the unchanged reviewed application source. All three entry cases failed before any Tab, form edit or explicit focus adjustment inside the portal:

| Actual portal | Viewport | Panel overflow | Initial scrollTop | Focus fully visible |
| --- | --- | --- | --- | --- |
| Rating confirmation | 390 × 180 | 62 px | 0 | No |
| Single flag | 390 × 280 | 426 px | 0 | No |
| Batch flag | 390 × 280 | 454 px | 0 | No |

The retained failure diagnostic for rating was `Entry focus must be visible before Tab`, with active control index 0, two enabled controls, `visible:false`, `overflow:62`, `scrollTop:0` and background scroll `[0,533]`. The single and batch failures reported the same visibility assertion, with background positions `[0,483]` and `[0,196]`. These are expected baseline failures, not passing acceptance. The same new tests pass after the two focus changes.

Six R2B scenarios cover untouched entry and real outside-focus redirection for all three portals, promotion after single/batch failed submissions, and exact pre-existing root `inert`/`aria-hidden` restoration. Redirection requires an observed outside `focusin` event and begins with a deliberately clipped target. Promotion cases retain failed or lost-acknowledgement flag records, compare their raw storage keys and values, and assert unchanged mutation requests and persisted fixture tables. A small fixture-only state callback mounts another actual `FlagModal` to prove that a later queued portal remains hidden, inert and unfocused while rating is promoted. The production queue and save hooks are used throughout. Closing the rating then promotes that actual flag portal with visible entry focus as well.

The tests preserve draft text through composition-aware Escape and redirection; check forward/reverse Tab after promotion; require uninterrupted root isolation; and compare background scroll during entry, refocusing, promotion and closing. They use the canonical styled portals with only the viewport shortened, not replacement modal code or layout overrides. Existing R2/R2A, authentication, recovery and save regressions remain in the complete suite.

Focused command: `KG_UI_SCENARIO=R2B npm run test:quiz-saving-ui` — **6 scenarios passed** in local Chromium with fictional clients and external requests blocked. Baseline source can be supplied with the existing `KG_UI_SOURCE` option to reproduce the original failures without rewriting the working application. Full submitted-head CI results belong in the PR verification record; only that exact final head is eligible for owner review and merge. Physical iPad/Android keyboard and IME acceptance are not established by these browser fixtures.

This correction does not change dependencies, SQL, runtime storage, recovery formats, owners, IDs, revisions, values or timestamps. All scoped and offline restriction activation flags remain false. R3A, R4A, R4B, F4, F7A, F7B and F5 settings work remain separate, as do the existing restricted-sharing and release gates. Stop after the bounded PR and its final-head checks for owner review; do not merge or activate restrictions.

## Review R3A — terminal preference archives across storage interleaving (29 November 2026)

Reviewed main: `304c4967ead31b99e0b501873f4af15634b6c598`, after the owner merged R2B PR #136. Main was revalidated before implementation and again before preparing this PR; the other open PRs remained #46 and draft #74. The repository instructions and attached 29 November review still apply. R3A changes only preference recovery storage logic, its tests, the checkpoint-pinned scope guard and this record. The complete `index.html`, including R1 account isolation and R2/R2A/R2B dialog behavior, remains byte-identical to the reviewed main.

### Durable completion evidence

The reproduced race is a stale `put` that reads no archive, pauses, then resumes after an independent storage view has archived the same original event and removed its pending record. The stale writer can recreate that pending record. Under the previous format, archive plus pending bytes could mean either this completed archive or a genuine failed cleanup; another early archive check alone cannot distinguish them.

R3A adds an owner/event-qualified completion receipt under `kg-chart-preference-archive-complete-v1:`. Its value is the exact validated archive JSON, including the original event, observed newer preference state and archive timestamp. The existing pending and archive formats remain unchanged. Completion is recorded only after pending absence is observed, and receipt persistence is read back. A matching validated receipt makes the exact event terminal even if a stale writer later recreates identical pending bytes. Both the existing-record and new-write `put` paths recheck status before returning, with no later pending write.

The losing writer does not delete a resurrected record. Its exact redundant pending bytes remain intact, while the existing preference UI filters the terminal event and the save guards reject its replay. This avoids introducing another inferred read/delete cleanup race. After verifying current preferences, the learner can author a separate change with a fresh event ID and the current version. No old event is rebased, given replacement provenance or sent again.

| Storage condition | Result |
| --- | --- |
| Valid matching completion receipt, with or without an exact duplicate pending event | Terminal; no old mutation or recovery item |
| Valid archive but pending removal failed and no completion receipt exists | Incomplete; preserve the original and require explicit archive completion |
| Receipt write or verification fails after pending removal | Discover the exact event from the validated archive, retain export/recovery across reload, and permit explicit completion |
| Incomplete, invalid or unreadable evidence for a purported archived event | Fail closed; key existence never authorizes deletion of an unverified original |
| Valid legacy archive with no pending event and no receipt | Record and verify completion without rewriting the original archive |

Archive-only inventory remembers completion proved in the current store, so a later temporary archive-read failure does not undo the existing R3 same-page terminal behavior. This cache is owner-qualified and used only for inventory. Raw pending records are still validated, mutation guards still read durable evidence, and a new store after reload starts without that memory.

### Discriminating and retained verification

Nineteen helper regressions interleave independent storage adapters at archive-read, pending-read, pre-write, post-write and existing-record-read boundaries. They assert terminal classification in the losing and fresh views, unchanged archive bytes, no losing-writer deletion, no old RPC, genuine failed-cleanup recovery, invalid/unreadable proof handling, completion write and actual post-write readback faults, preservation of another owner's same event ID and separate newer pending work, fresh authored work, and legacy archive compatibility. The three principal race cases fail against the immutable reviewed helper with `A completed archive cannot regress to incomplete after a stale put` (`incomplete` instead of `archived`).

Four new browser scenarios exercise the real preference hook and UI: three deterministic storage interleavings followed by a storage notification, reload, verified refresh and a genuinely new mute change; and receipt-write failure after pending removal with archive-only export, reload and explicit completion. The archive-read and pre-write cases fail against the reviewed helper at `The losing page must not resurrect a completed archive as a recovery item`. The pre-write fixture obtains its memory-only original through an actual one-shot pending-storage write failure. Tests require the late duplicate bytes to remain where that schedule recreates them, rather than asserting physical deletion.

Existing R3 held callbacks, A-to-B-to-A scope transitions, ownership and failed archive/cleanup cases remain unchanged. During development, the retained held-callback test exposed an archive-only inventory error under temporarily unreadable storage; the inventory-only terminal cache corrected it without changing UI source or weakening the test. The new readback fault is injected only after the receipt has actually been written. Three additional scope tests keep every application byte and all helper code outside the preference storage block and exact receipt-prefix export protected.

Focused commands are `node --test --test-name-pattern=R3A tools/tests/u4b2b3d-quiz-save.test.mjs` and `KG_UI_SCENARIO=R3A npm run test:quiz-saving-ui`. `KG_UI_HELPER_SOURCE` supplies an immutable helper for regression comparison without replacing the working source. Full helper/scope, UI, online/offline/unified, artifact, generated-auth and isolated database verification must be recorded against the final submitted PR head. These are deterministic fictional-data and isolated Chromium/storage-adapter tests, not naturally timed two-tab, hosted or physical-device acceptance.

All activation flags remain false. Authentication, RPC names and arguments, existing server mutation receipts and remote save/readback protocols, account ownership, installed offline data, packs, bookmarks and pending work outside this exact preference event are unchanged. No production SQL or permission change is included. Stop for owner review and merge after final-head checks. R4A is the next separately bounded review phase; R4B, F4, F7A, F7B and F5 settings work remain separate, and PR #46 and draft #74 remain untouched.

## Review R4A — main permission refresh continuity (29 November 2026)

Reviewed main: `a7a4f307a669566a0be5b6c61cb2facfbdf3ac63`, after the owner merged R3A PR #137. Its five reported checks passed. Current main, the open PRs and repository instructions were revalidated before continuing existing draft PR #138. PR #46 and draft #74 remain separate and untouched. R4A implements only main access-refresh continuity for word and typing sessions. Sentence-group refresh remains R4B, navigation remains F4, and dependency or repository-settings work remains separate.

### Reproduced failure and correction

The initial regression-only draft at `bb41c3088821258696dac85a5200be8a0de27912` failed its real-App answered-MCQ focus scenario in [build job 141240217941](https://github.com/Celeritas7/KG_chart_new/actions/runs/46228953876/job/141240217941). With the access reply still held, the original unsealed recovery record disappeared. `AppContent` had replaced the study subtree with its verification screen, causing the normal word-quiz unmount cleanup to save the partial session. An independent full-App typing probe also returned from an equivalent focus refresh to setup, losing the partial text. These were behavior failures after the fixture reached an actual active study session.

The correction separates a captured study presentation from current authorization. Main access still becomes null/unverified while the request is unresolved. The existing topic, vocabulary, private-visibility, path, ratings, preference and difficulty controllers continue to use live authorization and invalidate obsolete results. Only a previously ready word/typing presentation remains mounted at a stable render position. It is hidden and inert until its current main and dependent verification completes.

The live study gate checks the existing R1 owner/generation predicate, the exact currently adopted access policy, a synchronous per-refresh epoch, and the captured study scope. The refresh epoch changes before the first asynchronous session or snapshot read. Consequently, even a fast refresh whose intermediate render is batched away invalidates an earlier asynchronous continuation. The full normalized policy fingerprint includes state, revision, languages, topics and features; revision equality alone cannot authorize resumption. A removed permitted vocabulary ID or changed private visibility invalidates the retained frame. Additive catalog data does not reset an otherwise authorized captured run.

Failure, denied or malformed permissions, changed grants/revision/language, sign-out and owner epoch transitions cannot revive the old frame. Frame invalidation precedes cleanup, so an obsolete session cannot use a newly ready scope to save its old draft. Existing pending records remain exact. Main/private/path failures retain their existing unavailable routes; failed preference or difficulty verification provides a usable unavailable screen and Sign out action instead of a permanent in-progress spinner. A later successful verification starts a new view and does not automatically adopt or replay the invalidated run.

### Interaction, clocks and pending work

While retained study is blocked, direct word/typing handlers, window keyboard shortcuts, composition events, timer completion and save initiation cannot change the captured run. Quiz producers check the live gate before sealing a draft or changing timing data, and the unchanged save helper receives a live, attempt-qualified access callback. In-flight work cannot regain its former callback authority after equivalent resumption. An already dispatched remote request cannot be recalled; an obsolete reply is not adopted as current completion and does not trigger automatic ratings, difficulty advancement, path updates or preference writes.

Both clocks pause during unresolved main or dependent verification. Word questions resume with their remaining time; typing counts only active study time. The pause does not replace session IDs, rewrite original answers/timestamps, reset the timer, invent elapsed study time or trigger expiry while authorization is unknown. Normal authorized navigation still invokes the established partial-quiz save with the original session and answers.

A resumed typing run keeps its original preference capture and baseline. If that preference controller scope was invalidated during verification, finishing the run retains its newly completed metric as an original-baseline pending event. It does not silently replace that baseline with the refreshed account version or automatically replay the event. The existing explicit exact-retry control sends the same event ID, revision, baseline, metric and timestamp after current verification. This preserves the existing preference contention and recovery protocol.

Audio is stopped and new study media actions are blocked during suspension. Retained image consumers do not fall back to public image URLs when live policy becomes null; protected image effects are aborted and late results are not adopted. This does not claim that every already dispatched network step is cancellable: server-authorized reads may finish in flight. No media signing, cache, offline-runtime or audio helper protocol is changed.

### Dialog and legacy preservation

The modal coordinator can temporarily cover its existing queue without removing or reordering entries. Every portal remains hidden and inert during the hold; the application's exact pre-existing inert and aria-hidden attributes are restored while the verification screen is shown. Resumption re-isolates the background and reveals/focuses only the original first dialog, after checking that the queue is still current. The typed unsent flag draft remains mounted. Its captured editor identity is retained only alongside the live study gate; asynchronous flag attempts have an independent refresh ticket. Existing entry/traversal focus, composition-aware Escape, queue promotion and root restoration are otherwise preserved.

The new retained-study context is limited to the scoped word/typing path. With activation off, legacy quiz saving receives no new study context and keeps its established save and same-owner-token behavior. AuthProvider and AuthGate remain unchanged, including the owner-epoch remount for A to B to A. The sentence-group hook, sentence/speaking consumers and F4 navigation guards remain unchanged.

### Verification boundary

The browser scenarios use the real AuthProvider, AuthGate and AppContent with fictional clients and held responses. They cover equivalent focus/online/token refreshes, answered MCQ selection/feedback/question position, partial typing with an already captured answer, exact pending bytes, pause/resume timing and active-time CPM, delayed dependencies, failed dependencies, changed private visibility, obsolete saves and overlapping replies, failure/denial/revision/grant changes, sign-out and owner transitions, unsent modal text and authorized normal navigation. Tests inspect visible behavior, recorded request boundaries and original recovery records rather than modifying component state. Baseline probes use the immutable reviewed source through `KG_UI_SOURCE` and retain the failing evidence.

The independent R4A source guard is pinned to the merged R3A checkpoint. Four new continuity blocks have explicit boundaries; every remaining canonical source byte, including the exact reviewed callsite changes, is pinned by SHA-256. Negative tests reject changes to R1 authority, dialog focus/queue behavior, save payloads, R4B groups, F4 navigation, activation and unrelated files. Historical guard tests use their immutable reviewed fixture rather than widening earlier phase exceptions. The full quiz-save helper, offline runtime and audio helper remain byte-identical. Final counts, source SHA/tree and all applicable CI results must be recorded in PR #138 after the final commit is published; this source record alone is not a passing CI claim.

All activation flags remain **false**. No database contract, RPC argument, receipt, retry/replay format, original owner/ID/revision/value/timestamp, installed offline data, pack, progress, bookmark or outbox format changes. No production account action, storage clearing, repository setting, dependency update or workflow change is included. Synthetic browser and isolated CI evidence do not establish physical iPad/Android, installed-PWA or hosted restricted-access acceptance. Stop after exact-final-head checks for owner review and merge. **R4B remains open as the next separately bounded phase.**

## R4B — Sentence-group refresh continuity (29 November 2026)

### Revalidated baseline and reproduced failure

PR #138 was merged from final head `cfcfe61dc8c2f78abc121b5742478eabdc3775b8` into main `be6981437a5c40b6b153f5f17edda94de0ae9c8b`. Both commits have source tree `931b9c7122155bc4415e888f9cdee57c8becacc0`. All 16 R4A final-head checks and all five merged-main checks passed. The only existing open PRs were #46 and draft #74; neither is part of this correction. No repository AGENTS.md, CLAUDE.md or CONTRIBUTING.md was present. The 29 November review's R4B acceptance criteria govern this phase; F4 navigation, F7A/F7B dependencies and F5 settings remain separate.

The new full-App regression fails against that immutable main source: an equivalent held permission refresh unmounts the answered sentence quiz, invokes its normal leave-save path and removes the original pending draft. A speaking session also loses its selected mode after verification. The fixtures use the actual AuthProvider, AuthGate, AppContent, sentence/speaking components and save helper, fictional owner-bound grants, and valid server-enforced group mappings. No hosted account or production record is involved.

### Retained presentation with current authority

Sentence-group reads now bind their result to the current owner, authentication generation, language and complete main-policy scope. Each refresh invalidates its live authorization and increments a synchronous epoch before publishing loading state. Reads check the current session before the RPC and again before adopting its result; obsolete, overlapping and previous-account replies cannot restore a scope.

The existing study lease now also covers sentence and speaking modes. A temporary group check preserves the intended Quiz view, selected mode, captured private visibility, active sentence question/selection/feedback, partial build tiles, speaking step/line queue and whole-paragraph peeks. The retained subtree is hidden and inert; current group authority participates in the existing activity gate, clock and callback tickets. Capture-phase input blocking is installed throughout a retained sentence/speaking session so even the interval before a loading render cannot accept input after synchronous invalidation.

The pending-group screen requires both a selected language and an actual sentence/speaking feature grant. The retained R4A denial regression caught an initial overly broad predicate that otherwise hid the established no-access screen and Sign out action; the final predicate preserves that exit without changing the historical assertion.

Resumption requires an equivalent owner, language, policy and canonical sorted group-to-topic mapping. Matching names with different topic IDs are not equivalent. Reordered equivalent mappings are allowed. Failed, empty, removed, malformed, unenforced or changed scopes cannot continue the old run. Before a changed frame unmounts, its lease is invalidated so normal sentence leave cleanup cannot submit its old draft. The original pending bytes remain available through the established recovery protocol. No new event IDs, rebase, automatic retry or mutation replay is introduced.

Private visibility is retained only as part of the hidden presentation frame. The live private/main/group loaders continue to verify independently, and a changed private scope invalidates the frame. This prevents a temporary empty private filter from changing which paragraph corresponds to the captured speaking queue.

### Speaking time, media and recording boundaries

Speaking saves use active study time: held verification does not advance the measured duration. The listen step keeps its highlighted line and remaining fallback delay. Audio stops during verification; an interrupted real clip may restart the same line only after equivalent verification. It cannot skip lines while hidden. Sentence handlers, speaking judgments, timers and save initiation all check the current activity gate.

Only SpeakView supplies the new optional activity prop to its existing pronunciation and local voice recorders. Authorized scoring, the Edge request payload, result interpretation and quiz-save protocols are unchanged; F2E2f assessment work is still separate. A refresh stops active microphone tracks and local playback, retaining finalized recording bytes in the mounted component. Late microphone streams are released. WAV conversion is checked before any Edge dispatch, and an already dispatched check cannot publish a result, pronunciation event, notice or suggestion through an obsolete ticket.

An interrupted recording that has not been submitted can be checked only by the learner explicitly pressing **Check recording** after current verification. A recording whose request was already sent is retained locally without offering replay of that ambiguous request. No claim is made that an already dispatched request is cancelled at the server. Existing settled score cards and local voice recordings survive an equivalent refresh. With no activity prop, the established recorder path remains unchanged.

### Verification and scope boundary

The discriminating browser cases cover held main-plus-group and group-only verification, focus/online/same-owner token events, single permitted quiz views, group equivalence and rejection, overlapping replies, sign-out and account/language/revision changes, exact draft preservation, partial sentence construction, speaking peeks and active time, listen timing, delayed quiz acknowledgments and recorder async boundaries. Existing R1/R2/R2A/R2B/R3/R3A/R4A scenarios are retained. The complete final counts and exact submitted commit/tree/check results are recorded in this phase's PR after publication; this source note is not a substitute for successful CI.

The independent R4B scope check pins both the merged R4A baseline and the complete reviewed canonical source. It allows only this source, the existing browser suite, scope checker/tests and this correction record. Historical R4A scope assertions use its immutable merged source rather than admitting R4B into the earlier exception. Negative scope tests reject authority, navigation, activation, save-payload, unrelated consumer and file changes. The complete quiz-save helper, audio helper, learner/group access helpers, offline runtime, offline tests, dependencies, workflows and SQL remain byte-identical to the baseline.

All scoped/offline activation flags remain **false**. Installed data, packs, progress, bookmarks, pending work and all original owners, IDs, revisions, values and timestamps retain their existing protocols. No production SQL, real permissions, repository settings, storage clearing, merge or activation is included. Synthetic and isolated CI verification does not establish physical iPad/Android, installed-PWA or hosted restricted-sharing acceptance. **Stop for owner review and merge; F4 is the next separate correction.**

## F4 — Verified sentence scope in navigation (29 November 2026)

Reviewed main: `048cee4278e8f052711b047fe7415276bfe3a444`, the merge of PR #139 from verified R4B head `e33d80c1e255accb7e83426e952b97392ebe2c67`. The only other open PRs at revalidation were #46 and draft #74; they remain untouched. Root AGENTS.md was absent, consistent with the R4B repository instruction record.

The existing learner visibility and saved-view selection already receive the verified sentence-group scope, but the Header view-change and LockedTopicPanel Go to Quiz callbacks omit it. Thus a learner granted Chart and only Sentences or Speak can see Quiz but not enter it. F4 connects both entry points to the same scope. With scoped UI enabled, the navigation adapter additionally checks current main authority and supplies group scope only if its existing R4B current-authority check succeeds. The locked-topic callback rechecks at activation, including the interval before React removes an obsolete button. Safe word/typing/say/colour features remain governed by their existing policy, and activation-off legacy navigation remains unchanged. No access policy parser, group loader, mode selection, study frame, save or recovery code changes.

The existing real-App Chromium suite gains independent Chart-plus-Sentences and Chart-plus-Speak Header and genuine locked-topic cases, held/invalid/empty/failed/unenforced/wrong-language scope, unrelated permissions, obsolete clicks, word access without verified groups, and activation-off navigation. The checkpoint-pinned F4 guard admits only the exact adapter and two callsite replacements and preserves the earlier R4B test fixture against its immutable merged source. The five allowed paths are the canonical source, existing browser suite, guard and guard tests, and this record. All existing other source, access and save helpers, offline runtime, dependency lockfile, workflows and SQL remain unchanged.

Final verification must be reported against the exact submitted PR head; the existence of these cases is not a passing test claim. Scoped activation remains false, production and installed data remain untouched, and no auto-merge is authorized. After F4 owner review and merge, perform Review 1 — application stability, before separate F7A/F7B/F5 work. Physical iPad/Android installed-PWA and hosted restricted-sharing acceptance remain separate.

## R4C — Chart topic selection continuity (29 November 2026)

Reviewed main: `d482a4ff107652f314860a7f589a1631262433a5`, merged F4 PR #140 from final head `81bf420b0a0a4b83f4a025e876da4072b4c4a668`. All 16 final-head and five merged-main checks passed. Review 1 verified the eleven correction PRs #130–#140. The only other open PRs were #46 and draft #74; neither is part of this correction.

The initial F4 browser run recorded the genuine Chart destination but unexpectedly selected Food after the equivalent held permission refresh, even though Other was still assigned. See job 141258313467. The topic-selection effect predates F4: it treats an empty derived topic list during pending private visibility or confirmed-path reads as a definitive removal. The F4 follow-up verified the navigation destination independently and left topic selection for R4C. This is a presentation/preference continuity issue; it is not evidence that saved progress, offline packs or pending events were deleted.

With restricted policy verified, the intended topic is retained until the catalog reads have succeeded for the current owner/language scope and the private visibility, path and rule reads are ready without errors. Only then may the existing visible-topic fallback run. Persist a selected restricted topic only when the current verified list includes it. Real TopicNav clicks recheck current main authority and visible membership. A retained preference is not an access grant; no retained topic/word data is shown outside the actual visible path. Activation-off legacy selection and fallback remain unchanged. The two catalog hooks add only read-success indicators for this decision; no queries, data mappings, private/authority loaders, save, recovery or offline protocols are changed.

The existing full-App browser suite adds equivalent focus/online/token refresh for locked and unlocked selected topics, staggered catalog/private/path reads, initial saved choice, each dependent failure followed by successful refresh, actual grant/private/path removal, synchronous stale topic clicks, language and owner change and legacy selection. Exact pending event bytes and no mutation boundaries are asserted. The source guard pins the F4 baseline and the exact R4C catalog/selection edits, retaining historical tests against their immutable source. Only the same five reviewed file paths change. Final test counts and exact-head checks belong in the PR evidence.

Keep activation false, all existing owners, IDs, revisions, timestamps, installed data, progress, bookmarks and outbox work intact. No database, dependency, repository settings, production permission or offline storage changes. Stop for owner review and merge before F7A; F7B and F5 settings remain separate. Physical installed-PWA and hosted restricted-sharing acceptance remain unverified.

## F7A — Targeted PostCSS dependency security (29 November 2026)

Reviewed main: `86144108c4f0925867d721d8bc9f3a66a39bb774`, merged R4C PR #141 from final head `4f663349eb6a48fa768069d9c8eb65b3fb60ad25` (16/16 applicable checks). F7A only; PR #46 and draft #74 remain separate. No learner source, authorization, save/recovery, offline runtime, SQL, repository settings or activation changes.

A fresh registry audit and npm-generated lockfile resolution ran in the disposable, read-only PR CI job [141279033395](https://github.com/Celeritas7/KG_chart_new/actions/runs/46241478969/job/141279033395) at 17:12 JST. The baseline audit reported two high-severity affected packages (zero critical), not merely two advisory entries. PostCSS 8.5.6 was affected by [GHSA-qx2v-qp2m-jg93](https://github.com/advisories/GHSA-qx2v-qp2m-jg93), [GHSA-6g55-p6wh-862q](https://github.com/advisories/GHSA-6g55-p6wh-862q), [GHSA-fxqj-rqcc-2cmp](https://github.com/advisories/GHSA-fxqj-rqcc-2cmp) and [GHSA-r28c-9q8g-f849](https://github.com/advisories/GHSA-r28c-9q8g-f849). The combined affected range ended at 8.5.22, and npm proposed the compatible 8.5.34 patch. Resolution used `npm install --package-lock-only --ignore-scripts --no-audit --no-fund --save-dev --save-exact postcss@8.5.34`. A second fresh audit reported no PostCSS entry; the remaining high-severity affected package is ws 8.19.0, whose two advisory entries and resolution are unchanged for F7B.

The actual npm output changes only the root PostCSS devDependency, the PostCSS lock entry and its required source-map-js 1.2.2 → 1.2.4 lock entry; the existing nanoid 3.3.20 already meets the new requirement. The root lockfile name was normalized by npm to KG_chart_new and devDependency keys were sorted; these are generated metadata changes, not additional upgrades. The submitted manifest and lockfile bytes match the runner's SHA-256 hashes:
- package.json: `2831e6551d6204f2867178bd1a29160c96b7288a8b6503fc98b6630f44292241`.
- package-lock.json: `1ffe04fb1edce296bf73f19fbc1885568aaac48431981f6d65a4136f8b532596`.

PostCSS is a direct development dependency used by the offline/unified Tailwind build and styled Chromium fixtures with fixed canonical HTML and fixed Tailwind input. The audit identifies affected packages; it is not evidence of a deployed exploit. The online edition's existing runtime CDN behavior is not changed or certified by this npm update. All three editions built using the resolved candidate in the temporary job. Both generated offline and unified `assets/app.css` files were compared byte-for-byte to their respective baseline and to each other; all four SHA-256 values were `0ac7149c217e1e880a587444e96dc2f27d8cafb49219c4670016ae73313a3cd8`. The probe also confirmed unchanged source. Its workflow is removed from the proposed final tree; no lasting workflow or repository settings change is included. The standard exact-head CI must also pass, including the retained real-app desktop/mobile layout scenarios, offline/unified artifacts and migration/rollback tests. No physical-device or hosted release acceptance is claimed.

F7B remains separate for the transitive ws advisory and SDK/browser/Node exposure review. F5 merge-enforcement settings require independent explicit approval. Keep all scoped activation flags false and preserve all installed and pending data; stop for owner review and merge.

## F7B — Targeted transitive WebSocket dependency security (29 November 2026)

Reviewed main: `5aed2e3b169907dde5b0fb80c9f6e932f6c6de51`, merged F7A PR #142 from final head `573561dd2c34aa4cefcfd1b21321063b6eca030d` (3/3 applicable checks). The merged tree is identical to the tested F7A tree. PR #46 and draft #74 remain separate. F5 settings changes are not authorized by this dependency phase.

Fresh registry audit and targeted npm resolution ran in the temporary read-only PR job [141282649815](https://github.com/Celeritas7/KG_chart_new/actions/runs/46242629070/job/141282649815) at 17:27 JST. The baseline audit reported one high-severity affected package, ws 8.19.0, with two advisory entries: [GHSA-58qx-3vcg-4xpx](https://github.com/advisories/GHSA-58qx-3vcg-4xpx) (memory disclosure, affected 8.x versions below 8.20.1) and [GHSA-96hv-2xvq-fx4p](https://github.com/advisories/GHSA-96hv-2xvq-fx4p) (resource exhaustion, affected 8.x versions below 8.21.0). PostCSS remained clear. The dependency chain is @supabase/supabase-js 2.99.3 → @supabase/realtime-js 2.99.3 → ws ^8.18.2. The command `npm update ws --package-lock-only --ignore-scripts --no-audit --no-fund` resolved compatible ws 8.23.1. The actual generated result changes exactly the node_modules/ws lock entry (version, registry tarball and integrity); no manifest, override, parent SDK, other dependency or top-level lock metadata changes. npm ls ws --all passed. A fresh candidate audit reported zero vulnerabilities at every severity and zero advisory entries. This is the registry audit of this lockfile at that time, not proof of absence of all security issues or of deployed exploitability.

The submitted package-lock.json is byte-for-byte the generated resolver output, SHA-256 `bd8bc86d30dd02e805cbee11b3e5d72b06f87548a750b3532bda4776025c7bc8`. package.json stays byte-identical to F7A, SHA-256 `2831e6551d6204f2867178bd1a29160c96b7288a8b6503fc98b6630f44292241`. No direct dependency or override is needed; normal npm ci continues using the reviewed lock.

Exposure and compatibility: the learner, admin and review online HTML use the existing external Supabase CDN scripts; those versions and hosted behavior are not certified or changed by this local lockfile correction. The offline/unified build bundles the pinned SDK using esbuild platform=browser. The actual bundle input metafile reported no files from node_modules/ws, and both generated assets/supabase.js files were byte-identical to their respective baseline and to each other (all SHA-256 values `9649d9aba00ccb9c2910280d31a4dd51e18a639d7b0bee7d88d607f274af8308`). Therefore the affected Node ws implementation is not part of these browser bundle bytes. The repository Node upload helper imports the SDK and uses Storage; reviewed usage did not establish a deployed Node WebSocket server or a real exploit. Treat the Node transitive installation as affected until this patch, without claiming that every theoretical Node path was exercised.

The disposable Docker --network none probe used only loopback and fictional records: direct patched Node ws echo passed; actual pinned Node Supabase SDK with explicit ws transport, empty auth session, synthetic REST query and realtime connection passed; actual generated browser SDK with native WebSocket, empty auth session, synthetic REST query and realtime connection passed in Chromium. No live account, hosted database or remote realtime channel was used. All three editions built with the resolved lockfile. The temporary audit/compatibility workflow is removed from the final proposed tree; no lasting workflow change. Full applicable exact-head CI, including existing generated offline/unified authentication, migration/rollback, save and rendered-browser tests, must pass before owner review and merge.

All activation flags remain false. Installed data, account isolation, progress, bookmarks, packs, recovery and pending/outbox protocols remain unchanged. No production database, settings or activation action. F7A remains intact; the next separately authorized phase is F5 merge-enforcement verification/proposal, followed by Review 2. Physical-device and hosted restricted-sharing gates remain outstanding.

## F2E2f — Pronunciation assessment integration (29 November 2026)

After Review 2, the next bounded consumer phase starts from merged F7B main `c20024981402b90f215b223143a2fe16a08ab8f4`. The [F2E2f integration record](U4B2B3D-F2E2F-PRONUNCIATION-INTEGRATION.md) describes the learner, device-recovery, actual Edge-routing and CI boundaries.

Restricted pronunciation now captures one immutable owner/language/revision/request/resource/reference/WAV record and verifies durable device retention before invoking Edge. Reload never resends it. Explicit recovery reuses the exact original; only a validated committed receipt can display a score, publish history invalidation or suggest a speaking judgment. Reason-only non-2xx failures, quota, pending, terminal outcomes and storage faults have separate truthful handling. Saved/discarded markers prevent stale memory or another tab from resurrecting an assessment; cleanup failures recover locally without another provider call. Server history supplies its own timestamps.

Every real pronunciation surface receives owner/auth/access-generation fencing. Equivalent same-owner refresh preserves finalized undispatched bytes and settled cards, while stale microphone/decode/assessment replies cannot publish. A new recording is an explicit new request; interrupted work never silently acquires a different UUID or permission revision. The notices distinguish temporary device recovery from server score-only storage.

The real Edge entry uses a new source-disabled router. The enabled synthetic path verifies caller Auth and access snapshot, starts through the authenticated begin RPC, invokes the provider only on `start`, and finalizes only through the service client. Identity-bearing requests fail closed with the gate off; stripped restricted identity cannot reach legacy when routing is enabled. The original legacy handler/Azure implementation and F2D3D2 SQL fixture remain unchanged, apart from exporting the existing Azure helper for reuse. The old candidate tests exercise the shared production protocol without weakening their original assertions.

Eleven historical scope workflows retain their triggers, full diff logs, test steps and default-OFF checks. Their old filename bans gain one exact-baseline whole-phase validator that protects unrelated source, prior save helpers, schema, dependencies, entry/build wiring and workflow checks. The unfiltered required database job adds actual routed-Edge tests. Historical phase guards retain immutable fixtures rather than broadening previous exceptions.

Local checks include 315 client/source tests, 23 Edge tests, 108 offline tests, four unified artifact tests, all 277 rendered browser scenarios (243 existing plus 34 new), and migration/rollback with R1A offline-auth regression checks. The affected historical workflows' 13 test files pass 117 synthetic tests. Exact final-head GitHub checks must be reported with the PR before owner review. Scoped and offline activation remain false; no hosted migration, deployment, provider call, production permission or repository-settings change occurs. PR #46 and draft #74 remain untouched. Stop after this bounded verified PR for owner review and merge; administrative controls, F3 lifecycle/retention, F2E3/E4 offline reconciliation, F6 history, hosted and physical-device acceptance remain separate.

## F2E2g — administrative control integration

Reviewed base: `748764c49f1ecaa8bd6b4195fd9645a9e1c587ac` (F2E2f PR #144 merged). The [F2E2g integration record](U4B2B3D-F2E2G-ADMIN-CONTROLS.md) describes the four administrative controls, exact recovery, verified target read projection and source/CI boundaries.

The actual admin unlock, reset, level and bypass entry points now have a source-disabled route to verified forms. The existing behavior stays intact with `KG_ADMIN_PATH_CONTROLS_ENABLED = false`. New forms select an explicit target, read the server baseline, freeze and persist one exact reviewed event, then apply only after an explicit action. The controller validates the unchanged F2D3E2 batch/receipt contract. The missing admin target snapshot is added only to the disposable fixture; it resolves an explicit email to one confirmed existing restricted operator and returns current permission revision, allowed versus historical manual controls, reset cutoff and independent level version. No Auth roster, raw table grants, profile creation or production migration is introduced.

Exact retry preserves the original event and target baselines even when its own successful administrative change advanced the target revision. A validated historical receipt is persisted before a separate current readback. Newer control state is shown separately, including a newer learner level version under the same permission revision. Original microsecond reset/cutoff strings and timezone-equivalent instants are preserved. Current administrator/session/view guards fence late continuations; storage, malformed replies, unavailable readback and local cleanup failures stay recoverable. Discarding a device record never undoes a server action.

The learner source, U2 permission drafts, all prior SQL/Edge contracts, save/recovery consumers, offline runtime, installed data, packs, bookmarks and outbox remain unchanged. Exact source guards and mandatory tests cover the new integration while keeping the historical CI checks and unconditional required jobs. Final-head test evidence is recorded with the bounded PR before owner review. Activation remains **OFF**; no production database, account, setting, provider or deployment action. PR #46 and draft #74 stay untouched. After review and merge, continue separately with F3A, F3B and F3C before Review 3; lifecycle/retention, offline reconciliation, final hosted and physical-device gates are not satisfied by this increment.
