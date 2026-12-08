# Original learning experience — correction and remaining parity work

The original learning UI is the specification, not an approximation. A managed learner must see the same components and ordinary study workflow as the owner wherever their permissions authorize the function. Administration, unassigned lessons, and unauthorized data/writes remain inaccessible. Existing accounts, records, grants, offline data, and the deployed security boundary must be preserved.

## Source audit and current correction

Audited against merged main `3b30f1bb4735f86ea141257d3726100158204045`.

| Original implementation | Managed learning gap | Correction / remaining dependency |
|---|---|---|
| ChartView, useChartAutoplay, original playback bar | Auto-play absent | Shared original button, bar and sequence; protected in-memory playback, repetitions, slow speed, loop, pause, skip, highlight and cleanup. |
| SpeakButton, AudioControls | Alternate speaker styling; automatic-audio preference incorrectly disables explicit playback | Shared original speaker presentation and explicit normal/slow playback; saved voice respected. Automatic audio off does not prohibit a learner from pressing Play. |
| VocabCard, ChartToolbar | Colour layout differs; other actions incomplete | Shared original colour swatch. Batch flags, complete detail actions, pronunciation and rating still need their existing components wired to authorized operations. |
| Administrator permission forms | Unstyled managed forms | Scoped styling using the existing admin design tokens; no permission mutation or controller changes. |
| FlashcardView | Reduced session-only Cards screen | NOT equivalent. Reuse original Cards with sorting, pictures, pronunciation, rating buckets, mix, undo and persisted state. Requires authorized ratings/undo and assigned pool adapters. |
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
