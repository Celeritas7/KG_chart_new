# P6B — Original Cards tab, inactive candidate

Based on merged PR #211 (`e2343fc5c51f5bddb780c1eb217e98fd6de9528d`). The original Header Cards tab is conditionally offered only when the positively verified restricted snapshot includes explicit `cards` and the new immutable source flag is enabled. The flag is **false**. The legacy owner Cards view and data loaders are unchanged. Current Chart-only, Chart + Word quiz, owner and offline routes retain their existing behavior. No new server endpoint, grant, SQL, media, rating, progress, or persistence.

The Cards tab uses the existing card styling and the P6A module, lazy-loaded only from a current assigned lesson. A single front face is rendered; selecting another direction, lesson or account discards the previous session. The synchronous controller predicate and layout cleanup prevent retained practice state on tab exit, invalidation, logout, hidden page and recheck. The module cannot mint authorization. Settings, media and quiz behavior remain unchanged; the Chart media queue is stopped when entering Cards. This candidate is text-only and does not emulate the owner's rating buckets or image/audio controls.

## Qualification
The existing isolated Chromium harness runs the actual application with the gate on only in a test-specific compiled artifact, fictional snapshots and the genuine module; all previous shared-UI and historical tests are retained. Scenarios cover gate/grant denial, two viewports, flip and reverse direction, bounded navigation, assigned topic changes, offline/reconnect, account change and feature withdrawal. No real learner or hosted environment participates.

## Release hold
No Cards grants are published; future backend/admin review must permit only approved explicit sets, keep initial enrollment Chart-only, and verify any offline/unified build path before enabling this flag. The original online build copies the existing module in js; the inactive offline route does not load it. Browser tests and all required CI must pass before merge. Hosted original UI acceptance and Rena's enrollment remain separate priorities; no automatic activation or additional expenditure.
