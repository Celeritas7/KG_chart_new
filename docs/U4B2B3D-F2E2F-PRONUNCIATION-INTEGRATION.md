# F2E2f — Pronunciation assessment integration

## Bounded increment

This increment starts from merged F7B main `c20024981402b90f215b223143a2fe16a08ab8f4` and connects the reviewed [F2D3D2 pronunciation protocol](U4B2B3D-F2D3D2-PRONUNCIATION-ASSESSMENT.md) to the actual learner controls and Edge entry. It is source preparation with synthetic verification. The learner and Edge routing activation constants remain **false**. No migration, hosted deployment, real assessment, production permission change or repository-settings change is part of this PR.

R1/R1A/R1B account isolation, R2/R2A/R2B dialog ownership, R3/R3A preference archives, R4A/R4B study continuity, F4 navigation, R4C topic selection and F7A/F7B dependency changes remain in place. Existing quiz, rating, completion, difficulty, preference and flag protocols, installed data, packs, bookmarks and offline outbox bytes are unchanged. PR #46 and draft #74 remain untouched.

## Learner behavior

Every restricted pronunciation control now binds an assessment to its original owner, language, permission revision, request UUID, word or sentence ID, normalized reference and exact 16 kHz WAV. The browser writes and reads back that immutable recovery record before invoking `kg-pronounce`. Failure to retain it prevents dispatch; the current page keeps the original and offers an explicit retry or download.

The separate **Pronunciation recovery** panel lists only the current owner's recordings for the selected language. Reload, focus, access verification and storage events never resend them. **Check original result** uses the original UUID, revision, resource, reference and audio; it cannot manufacture a replacement request or rebase old work. A changed revision holds the original for review. **Record again** is a deliberate new recording with its own request UUID.

An exact committed receipt is required before the restricted score card, pronunciation history notification, notice or `onResult` callback can run. A legacy-shaped reply, `saved:false`, device-queue result, mismatched identity, malformed score or unknown acknowledgement leaves recovery intact. Speaking feedback remains a suggestion for a manual judgment; it does not save quiz answers or completion evidence.

The existing recorder duration cap, short/quiet checks, WAV conversion, score rendering, language handling and score threshold are unchanged. Same-owner verification preserves finalized undispatched bytes and previously settled cards, while authentication generations, access epochs and activity tickets invalidate old asynchronous continuations. Late microphone grants release their tracks; late denials cannot leave a permanently disabled microphone button. Interrupted undispatched audio requires explicit **Check recording**. Already dispatched restricted checks require exact request recovery.

## Device recovery and deletion

`js/kg-pronunciation.js` owns three new, separate namespaces:

| Namespace | Content and purpose |
| --- | --- |
| `kg-chart-pronunciation-recovery-v1:` | Immutable original request, reference and base64 WAV under owner/language/request identity. |
| `kg-chart-pronunciation-complete-v1:` | Compact terminal outcome, original-payload SHA-256 and receipt hash. No audio, reference text, scores or word transcript. |
| `kg-chart-pronunciation-discard-v1:` | Compact explicit local-discard marker, bound to the same original payload. |

The complete marker is written and verified before the raw recording is removed. A failed marker write keeps the original for exact server replay. If the marker succeeded but raw cleanup failed, the record remains listed; explicit recovery completes local cleanup without another Edge or provider invocation. A local saved marker has no score payload, so recovery says **Saved earlier** and refreshes history without inventing metrics or a server timestamp.

**Remove local recording** creates and verifies a separate terminal discard marker before cleanup. It is serialized with same-page checks, and scope is checked around asynchronous hashing and deletion. Discard takes precedence over late completion, including another tab's reply. Removing a local copy cannot cancel an assessment already dispatched to the server; the UI says so.

Read-only storage reconciliation checks exact terminal evidence before forgetting a stale in-memory copy. Raw absence alone is insufficient, because initial storage failure also produces a memory-only record. A later refresh cannot resurrect a completed/discarded request, remove an unconfirmed memory-only original, dispatch work or create a score. Terminal global summaries contain no raw draft, and mounted controls release their recording references after terminal reconciliation.

The device copy is ordinary browser storage, not an encrypted vault or a guarantee against browser eviction. Storage limits fail closed before dispatch. The download contains the original recording and reference, is initiated explicitly by the learner, and is a recovery export rather than an automatic upload/import path. Device retention/compaction of the small terminal markers remains part of later retention work. No old queue or unowned historical record is adopted.

## Actual Edge entry

`supabase/functions/kg-pronounce/index.ts` now constructs `makeRoutedHandler`. Real caller and service clients retain their previous configuration. The immutable `KG_PRONUNCIATION_SCOPED_ROUTING_ENABLED = false` constant has no environment, header or request override; the entry supplies no test override.

| Route condition | Behavior |
| --- | --- |
| Gate off, no request identity | Preserved legacy handler. |
| Gate off, either request identity field present | Fail closed with `config`; never legacy fallback. |
| Gate on in tests, verified canonical legacy snapshot | Legacy only for identity-free requests. |
| Gate on in tests, enforced restricted snapshot | Exact restricted protocol; missing/stripped identity cannot downgrade. |
| Auth, snapshot, enforcement or revision invalid | Fail closed before begin/provider work. |

The enabled router verifies Auth and reads `kg_chart_u3_my_access_snapshot` through the caller client. `protocol.mjs` reuses the reviewed F2D3D2 orchestration. The authenticated client performs `kg_chart_f2_begin_pronunciation`; only a validated `start` receipt permits an assessment. The trusted service client performs `kg_chart_f2_finish_pronunciation` with the verified owner. No browser owner or score is accepted, and no restricted direct table insert occurs.

The original Azure helper is unchanged apart from its export. Its internal retry remains unchanged; this increment does **not** claim exactly-once provider billing. The historical candidate test adapter imports the same production protocol and preserves its original wire shape, so earlier assertions remain intact.

## Restricted wire contract

The request has exactly the existing eight candidate fields:

```js
{
  request_id, expected_revision, lang, text, audio,
  vocabulary_id, sentence_id, source
}
```

Only validated database outcomes receive request identity in the HTTP response:

```js
// Committed saved receipt; all scores, word entries and counters are validated.
{
  ok: true, saved: true, request_id, expected_revision,
  score, accuracy, fluency, completeness, words, used, limit
}

// Identified non-success outcome.
{ ok: false, reason, request_id, expected_revision }
```

| Reason | Client action |
| --- | --- |
| `pending` | Retain exact original; explicit retry only. |
| `limit` | Retain exact original for a later explicit check. |
| `no_speech`, `assessment_failed`, `expired` | Verify terminal identity, checkpoint, remove raw copy; a new recording is an explicit separate action. |
| `auth`, `not_allowed`, `reconcile`, `bad_request` | Retain original blocked work without altering its identity. |
| `unconfirmed`, `config`, unreadable or missing reply | Retain original; no saved claim or fallback. |

Generic failures remain identity-free. The client parses reason-only non-2xx bodies without requiring the legacy `message` property. The server retains the reviewed three-minute reservation and quota semantics; SQL and final schema/grants are unchanged in this phase.

## History boundary

Restricted receipts do not include `created_at`. A committed request emits an owner/language/revision-bound invalidation carrying its stable request UUID. The actual history hook then reloads owner-filtered server rows and fences late reads across account and permission changes. It never fabricates a saved time or inserts a synthetic restricted history row. This is a narrow integration correction, not the broader F6 history-compatibility phase.

## CI scope compatibility

Eleven historical U3C/U3D/U4A workflows intentionally reject all Edge files or restrict changes to their original phase allowlists. This phase needs an explicit, bounded extension because it connects the real pronunciation entry.

All eleven still log the full raw diff and run their existing synthetic tests and default-OFF checks. Only their obsolete filename-ban blocks have an exact-baseline branch. For base `c20024981402b90f215b223143a2fe16a08ab8f4`, the centralized source validator must first accept the entire change set. It permits only enumerated phase files; preserves unrelated learner source and every prior save helper; requires the legacy core export-only diff, exact entry/build/test wiring and unchanged lockfile/SQL; and checks every compatibility workflow against its precise baseline transformation. Every other base retains the previous filename checks.

Historical review fixtures remain pinned to their prior accepted sources. New negative cases reject unrelated/auth/media/quiz edits, other Edge files, SQL changes, activation, dependency changes, incomplete wiring, trigger changes and test removal. The required `isolated-database` workflow remains unfiltered for pull requests and gains the actual Edge-route test command.

## Verification record

Local verification uses fictional records, mocked speech/auth/database boundaries and disposable browser profiles:

- 42 pronunciation helper tests: exact replay, receipt validation, owner/generation breaks, offline rejection, persistence/readback/cleanup faults, cross-tab discard and terminal markers.
- 23 Edge tests: 5 preserved legacy preflight tests, 6 preserved candidate tests and 12 actual-router/entry tests.
- 315 combined client/source tests, including unchanged earlier save contracts and six new bounded source/CI checks.
- 108 offline tests and four unified artifact tests from `npm run check:unified`.
- 34 new real-component pronunciation browser scenarios, including original-result recovery after reload, reason-only HTTP errors, recorder lifecycle, same-owner token refresh, storage faults and two-page terminal reconciliation. Existing R4B's 42 scenarios also pass in the targeted regression run.
- The complete rendered browser suite passes **277 scenarios**: all 243 existing cases plus the 34 new cases. Migration/rollback and R1A offline-auth browser checks also pass; no physical device is used.
- The 13 test files required by the eleven affected historical workflows pass 117 synthetic tests; their compatibility shell blocks parse successfully.

GitHub final-head check results are recorded in the PR. Local results are not a substitute for final-head CI, physical-device testing or hosted authorization acceptance.

## Remaining release boundaries

Final schema/grants, hosted restricted acceptance, F3 identity removal/regrant and receipt retention, F2E3/E4 offline reconciliation, F6 broader history compatibility, and iPad/Android installed-app acceptance remain separate. Administrative controls are the next bounded consumer phase, after owner review and merge of this increment. No auto-merge or restricted activation is authorized by these tests.
