# R4A — Main permission refresh continuity (draft; not accepted)

Reviewed main: `a7a4f307a669566a0be5b6c61cb2facfbdf3ac63`. PR #137 (R3A) merged, expected tree `c788f0c079aaa513b743b405dc51e61237be85c5`. PR #46 and draft #74 remain independent.

## Confirmed source paths

- `useLearnerAccess` clears its policy on every reload and returns a loading placeholder for a new auth generation.
- `AppContent` clears selected language/view and replaces the entire study subtree on access loading. Dependent loaders can subsequently return loading, blocked or empty state.
- `WordQuizView` has unmount cleanup that attempts to save an unfinished answered session. This is not a substitute for preserving the active session during refresh.
- `TypingView` uses a scope identity that includes preference policy state/revision; unresolved scope can invalidate the run even if the main subtree stays mounted.
- MCQ and typing clocks have separate expiry paths. Existing R1 authentication checks must remain authoritative.

## Initial regression work

Six forward full-App cases (word and typing, each for focus, online and same-owner token refresh) use held access responses and check pending bytes, no mutations during verification and continuity after equivalent verification. These newly authored tests are not yet executed or accepted. Distinguish baseline continuity failures from fixture/setup failures. This draft is not a fix and must not be merged.

## Remaining implementation and acceptance

Separate retention of a captured study session from current authorization. Do not use the previous snapshot to authorize operations while unresolved. Hide or disable protected study UI and block global keyboard handlers, timed completion, media access and new mutations during verification. Preserve existing owner/generation fences and prevent stale callbacks; reverify before resuming. Include dependent loading states so they do not remount the quiz after main access is restored. Equivalent owner, language, revision and grants can resume; failure, denial, changed revision/owner or sign-out must fail closed without rebasing or replaying pending work. Add deterministic timer, dependent-load and failure/denial/owner-transition cases before acceptance. Suggested timer behavior: pause the clock during verification, without inventing elapsed time, restarting or auto-submitting.

Keep activation false; leave R4B sentence-group refresh, F4 navigation, F7A/F7B dependency changes and F5 settings separate. No production SQL, real account changes, storage clearing or automatic merge. Preserve R1–R3A and all existing save protocols. Final PR must include application correction, discriminating regressions, scope guard and exact-head verification.
