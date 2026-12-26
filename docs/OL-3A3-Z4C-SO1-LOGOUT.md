# OL-3A3-Z4C-SO1 — Native interrupted logout characterization

Baseline: merged PR #186 at `4669c497797f282499eb8bbd9df610354b8405e7`. The [Z4C review](OL-3A3-Z4C-RELEASE-RISK-REVIEW.md) recorded a settled real Google sign-out and an earlier reload that restored the Japanese Chart. It did not identify the exact cause. Z4A's existing native sign-out helper waits for Welcome Back **and** SDK session clearance before reload; that test is not a probe of an interrupted logout.

## Scope

This is a baseline characterization, not a correction or release acceptance. Add only the separate SO1 Python driver, browser probe, dedicated workflow and this record. Preserve the exact canonical app, pinned SDK 2.99.3, SQL, build, provider configuration, offline runtime and previous test artifacts. No production or hosted actions, provider secrets, real identities, paid calls or new infrastructure. No request for another manual PC run. The documented shared AuthProvider scope guards and historical offline behavior make an untested durable-session change inappropriate before deterministic reproduction. Current public Supabase changelog could not be retrieved in this session; no dependency/API version changes proposed.

Use the existing native Z1/Z2A disposable fixture, pinned CLI 2.76.8 and its reviewed download digest, nine fictional accounts, local-only synthetic activation, two fictional Chart-only adoptions and the prior Z4A in-memory app compilation. The distinct browser harness copies that reviewed fixture setup, changes no canonical source, blocks external browser traffic and disables service workers. It uses the actual pinned SDK and real native Auth/REST; only the selected logout transport is fault-injected. Each probe uses a fresh browser context, an actual Japanese session and visible assigned Food lesson.

## Required observations

| Case | Injection | Evidence |
| --- | --- | --- |
| UNDISPATCHED | Intercept actual logout POST before gateway delivery; hold across reload, then abort old request | Verify immediate lesson removal before response, classify post-reload native session and Chart |
| RESPONSE_HELD | Fetch real successful native logout response but withhold it from old page across reload | Distinguish server-side logout receipt from client-side persistence and UI |
| REJECTED | Return fixed local synthetic HTTP 503 to actual logout POST | Require visible error and SDK inspection, then classify reload outcome |

After reload classify only CHART_RESTORED (verified native identity and own assigned lesson), SIGNED_OUT (no session and no Chart), or SESSION_RETAINED_WITHOUT_CHART (login UI is not proof of logout). A mismatched identity or missing observation is a probe failure, not evidence of safe behavior. No live tokens, emails, response bodies or raw browser logs are reported. Browser/SDK errors and unavailable checks are not silently converted to a pass.

After each case remove the injected fault, complete normal sign-out when the Chart is restored, or use SDK-only diagnostic cleanup if a retained session has no UI retry path. Verify actual empty SDK session and no Chart after reload; intentional Burmese login and later logout must work. Preserve a canary written once before logout (not re-created on reload). Native DB checks verify retained fixture history, both active grants and empty operation context; scoped stack cleanup always runs. This is not a cross-tab security guarantee or proof that prior access JWTs become instantly unusable.

The dedicated `ol3a3-z4c-so1` job must actually execute on exact head with SOURCE_PASS, all three OBSERVED/RECOVERY_COMPLETE markers, BASELINE_RESULT, PROBE_COMPLETE, DB_CHECKS_COMPLETE and Z1_CLEANUP_PASS. A green job means the controlled observations were collected, **not** that the defect is fixed. If CHART_RESTORATION_REPRODUCED, retain the exact case labels for the bounded correction. If not reproduced, retain SO1 as open and examine the observed states rather than inventing a diagnosis. A stopped job is inconclusive. Do not rerun the user's full Z4B sequence merely to reconstruct this evidence.

## Correction acceptance (not implemented here)

Use the probe result to decide the smallest correction. A subsequent positive gate must prevent prior Chart/lesson restoration during pending or failed logout, provide clear pending/error/retry behavior, confirm the empty session before claiming sign-out, and allow intentional subsequent login. Review identity, tab/storage scope and stale Auth events; preserve existing offline/account-transition tests, installed packs, history, notes, bookmarks and queued writes. Never clear unrelated browser storage or treat UI hiding as token revocation. Require targeted real-device verification on an approved endpoint. No additional user PC operation is required by this probe.

## Release decision

SO1 remains OPEN. OL-3A3 hosted acceptance and physical device acceptance remain OPEN. Temporary development OAuth client/test-user cleanup remains unconfirmed. OL-3B inactive installation and OL-3C activation remain NO-GO, with separate explicit authorization requirements. This PR neither authorizes a hosted rehearsal nor changes the Z4C risk decision. No changes to #46, #74, Catalyst, Technical, General_apps, feature grants or activation flags. Standard included GitHub Actions allowance applies; remaining allowance was not available to this connector. No paid runner or manual repeated job launch.
