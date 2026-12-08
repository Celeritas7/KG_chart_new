# Original learning experience — correction and remaining parity work

The original learning UI is the specification, not an approximation. A managed learner must see the same components and ordinary study workflow as the owner wherever their permissions authorize the function. Administration, unassigned lessons, and unauthorized data/writes remain inaccessible. Existing accounts, records, grants, offline data, and the deployed security boundary must be preserved.

## Source audit and current correction

C1 was audited against merged main `3b30f1bb4735f86ea141257d3726100158204045`. C2 starts from verified merged main `519495954cd615b66ac0d7e6c087a3ec9c44d9c6` (PR #217). Its post-merge build and GitHub Pages deployment both completed successfully; that proves publication, not live account/device acceptance.

| Original implementation | Managed learning gap | Correction / remaining dependency |
|---|---|---|
| ChartView, useChartAutoplay, original playback bar | Auto-play absent | Shared original button, bar and sequence; protected in-memory playback, repetitions, slow speed, loop, pause, skip, highlight and cleanup. |
| SpeakButton, AudioControls | Alternate speaker styling; automatic-audio preference incorrectly disables explicit playback | Shared original speaker presentation and explicit normal/slow playback; saved voice respected. Automatic audio off does not prohibit a learner from pressing Play. |
| VocabCard, ChartToolbar | Colour layout differs; other actions incomplete | Shared original colour swatch. Batch flags, complete detail actions, pronunciation and rating still need their existing components wired to authorized operations. |
| Administrator permission forms | Unstyled managed forms | Scoped styling using the existing admin design tokens; no permission mutation or controller changes. |
| FlashcardView | Reduced session-only Cards screen | C2 candidate now mounts the actual original component with complete assigned-topic pool, protected picture/audio/report transports and Cards-specific versioned rating/Undo adapters. Requires approved installation of the two new rating RPCs and live acceptance; it does not infer Progress access. |
| WordQuizView, QuizView | Reduced quiz workflow/modes | NOT equivalent. Reuse original quiz engines with authorized question sources, media, attempt and progress writes, and the granted modes. |
| Meaning language controls | Filipino meanings and original selectors missing | Restore original controls with an explicit authorized meaning projection (not broad vocabulary-table access). |
| ProgressView and original learning path | Progress, review/history and completion not equivalent | Review read/write authorization and restore original components. Do not infer a progress grant from Cards or Quiz. |
| Topic question audio and other implicit audio | Protected word audio only | Qualify scoped topic/question audio and original implicit playback behavior; do not use an unrestricted media fallback. |
| Offline study | Restricted offline support is not approved for release | Preserve all existing offline functionality and packs; hold any new learner offline release pending authorization and device acceptance. |

Auto-play uses existing protected media, never synthesizes new audio, and reuses the current verified clip for repeats. Original local autoplay preferences contain repeat count, slow and loop settings only. It stops on access invalidation, account/topic/view changes, disconnection and preference verification. The existing periodic access recheck can interrupt a running sequence; seamless continuation after fresh authorization still needs qualification.

## Remaining work — restore, do not rebuild

Consolidate the remaining source adapters and necessary authorization-contract review. Reuse existing FlashcardView, QuizView and ProgressView rather than adding new reduced interfaces. Keep the original meaning and audio controls, and restore original Chart detail/batch actions. Any backend changes require a separately reviewed, explicit least-privilege contract and approval for live installation. Existing roles, grants, data and release switches are not changed by this PR.

Acceptance must compare actual original and restricted learning screens on desktop and mobile, test the actual study actions, reject unauthorized lessons and writes, and preserve learning history, saved preferences and offline state. Existing test-only historical fixtures and exact P6G checks remain available; the actual restricted browser suite exercises the shared components rather than declaring parity based solely on layout.

This is a correction candidate, not a declaration of full parity or live acceptance. No new paid services, accounts, production database changes, grants, or offline migration are included.

## C2 original Cards candidate

The reduced `OL2LessonCards` learning interface is removed from the active restricted route. `OL2OriginalCards` is an authorization/data adapter for the actual `FlashcardView`; it does not supply a second flashcard design or learning algorithm. The existing flip/animation, topic picker, all-topics deck, drag sorting, five buckets, Mix distribution, unsorted/bucket practice, Skip, keyboard and touch handlers stay in that shared component. Optional transport props preserve the owner defaults.

Every assigned topic in the selected language is read through the existing authorized topic projection. A partial or malformed pool is never presented as All topics. Word IDs are unique across the complete pool, the retained pool is bounded at 20,000 words, and rating projections use pages of at most 200 words. Every read/write/media request is scoped to the verified account, language and permission revision. No restricted raw-table loader is mounted. Only the existing protected media is played; normal/slow playback reuse verified clips. The original report form, reason controls, suggestion/notes and feedback are shared, with the existing authorized report RPC injected instead of the legacy table writer.

The two prepared Cards-only RPCs are detailed in `KG-ORIGINAL-CARDS-RATINGS.md`, with exact forward/inverse and isolated PostgreSQL acceptance. The installed P6F boundary intentionally denied general rating access; the new adapter cannot work completely against that nine-RPC predecessor. **Review and approve the exact backend installation before merging/releasing this frontend candidate.** The existing Pages workflow publishes merges, so do not merge this PR as an installation substitute. No hosted database execution, merge, new deployment, user permission change, extra account or restricted offline activation is authorized or performed by preparing this PR.

Saved ratings use the existing per-user rating records. The adapter requires acknowledged compare-and-set writes and a fresh matching row before it advances or grants Undo. It retains the original event for uncertain retry and rejects stale Undo or a later competing write. If another accepted change supersedes a held acknowledgement, Cards stops its media and waits for an explicit refresh; that earlier receipt cannot silently advance the deck or authorize Undo. Existing review counts, schedules, record identities and quiz/progression history are preserved. Only the restricted Cards topic preference gets an account/language key; the original owner key and every offline store remain unchanged.

Routine access renewal keeps the original Cards component mounted but hidden and noninteractive while it rechecks the complete authorized pool and current ratings. Matching scope/content resumes the same Cards state. Changed owner, language, permission revision or pool remounts the original view; blocked/offline sessions remove protected content and release media. No authorization is inferred from retained React state.

### Verification and acceptance status

Local online/offline/unified builds pass, including 108 offline tests and five generated-artifact tests. GitHub's real Chromium component scenarios and isolated PostgreSQL 17 authorization/concurrency/inverse suite must pass on the exact PR head before this candidate is recommended. The [PR #218 checks](https://github.com/Celeritas7/KG_chart_new/pull/218/checks) and PR description record that head's results. Desktop and narrow-screen front/back captures use the actual original component and have been visually reviewed. These suites and captures use fictional local accounts/data and cannot replace hosted or physical-device acceptance.

Before approved live acceptance, reverify the currently saved permissions for the existing trial account. The owner reports revision 5, Marathi, Chart/Cards/Word quiz and Colours, Animals, Food, Vegetables, Fruits, Family. This is context to verify, not an instruction to overwrite permissions. Do not restore the older four-lesson configuration. Do not change Rena's account or create another account.

## Pending phases after the C2 candidate

| Phase | State / next requirement |
|---|---|
| C1 — original Chart/audio | Merged PR #217; actual account/device acceptance and seamless autoplay authorization renewal remain pending. |
| C2 — original Cards | Consolidated original component + authorized data/media/report adapters + reviewed rating forward/inverse candidate in PR #218. All checks must pass on the reviewed head. Approved backend installation/release and actual desktop/Android/iPad acceptance remain pending. Not complete. |
| C3 — original Quiz | Reuse QuizView/WordQuizView and original modes; audit each permitted mode's question/media/save/progression authorization before enabling. |
| C4 — meanings/pronunciation/Chart actions | Filipino/English meaning controls, topic audio, original detail/pronunciation assessment, Chart ratings and flag/batch workflows remain. The original single-word report form is reused for Cards in C2. |
| C5 — Progress/history | Restore original ProgressView/path components through reviewed authorized reads/writes; no Progress grant is inferred from Cards. |
| C6 — consolidated acceptance | Actual primary-versus-restricted desktop/Android/iPad comparison, security/account lifecycle, saved records and existing packs. Never satisfied by fictional fixtures alone. |
| C7 — restricted offline | Deferred until online parity; preserve existing packs/outbox and review prepared foundations before any separately approved release. |
