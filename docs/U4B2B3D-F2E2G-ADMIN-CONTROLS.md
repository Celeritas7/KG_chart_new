# F2E2g — verified administrative path controls

Reviewed base: `748764c49f1ecaa8bd6b4195fd9645a9e1c587ac`, the merged F2E2f PR #144.

This phase connects the four existing administrative path controls to the
reviewed F2D3E2 protocol. It also adds the missing administrative baseline read
to the disposable database fixture. The source gate
`KG_ADMIN_PATH_CONTROLS_ENABLED = false` preserves current administrative
behavior. No hosted RPC, production schema, role, grant, setting or account is
changed. This is one bounded integration PR, followed by owner review and merge.

## Actual administrative controls

`kg-chart-admin.html` retains its existing source around a small set of explicit
gate checks. When the gate is off, the existing topic, level, reset and bypass
handlers run as before. When enabled only in synthetic tests, the actual entry
points route to the new verified forms:

| Entry point | Reviewed control |
| --- | --- |
| `openUnlock`, `saveUnlock` | Add or remove one learner's manual topic override in a concrete language or wildcard scope |
| `openReset`, `doReset` | Append a server-time path cutoff for one learner and language or wildcard |
| `renderLevels`, `setLearnerLevel` | Override the unlocked level ceiling using the current independent level version |
| `toggleBypass` | Change the administrator-only bypass using its own version |

`js/kg-admin-path-ui.js` presents an explicit learner/language selection, current
server state, a fixed review, and an Apply action. The current UI edits one
target at a time. The shared controller validates the server's bounded
single-operation batch contract: 1–50 distinct target owners, no duplicate
owner, and a conservative request size below the PostgreSQL JSONB limit. It
does not split a batch, omit a rejected target, or retry a partial subset.

A manual override is not a permission grant. Adding it requires a currently
allowed topic; removing an existing historical override remains possible after
language, topic or private membership revocation. Wildcard overrides retain
their existing meaning, while effective learner reads still intersect current
concrete authorization. A reset preserves quiz history, ratings, completion
events, difficulty and manual overrides. Lowering a level clamps the selected
level and records the server's administrative evidence cutoff; raising it keeps
that cutoff. Bypass affects administrators only.

The U2 permission-draft editor, content editor, learner application, prior save
and recovery consumers, offline runtime, installed data, outbox and pronunciation
Edge route remain unchanged. Existing learner path reads already consume the
F2E2b/F2D3E2 snapshot and need no new client path in this phase.

## Verified baseline and readback

The old administrative page has email rows, raw unlocks, raw levels and a bypass
boolean. These are insufficient to establish an Auth UID, restricted permission
revision or current level version. `tools/tests/u4b2-f2e2g-admin-controls.sql`
therefore adds only this read function to the disposable fixture:

```text
kg_chart_f2_admin_path_snapshot(p_email text, p_lang text)
```

It accepts one explicit email selector and one concrete language or `*`. It
verifies the current administrator through the existing server predicate,
confirmed Auth identity and approved administrator role. It takes the shared
authorization gate and identity/profile/level locks in the existing order, then
verifies administrator authority again. An exact lookup must identify one
confirmed existing operator with an existing restricted profile. Missing,
ambiguous, unconfirmed, legacy, administrator and reviewer targets are rejected.
The function does not expose an Auth roster, grant access to `auth.users`,
create a profile, or insert a default level row.

The response binds `actor_id`, `owner_id`, `email`, restricted `mode`,
`permission_revision` and `language_code`. It also returns:

- `language_allowed` and `allowed_topics`, derived from current grants, active
  catalog entries, translation/visibility and private membership.
- `manual_unlocks` for exactly the requested language scope, including historical
  rows that can still be explicitly removed.
- `applicable_unlocks`, filtered through current authorization and including
  wildcard overrides for a concrete language.
- The applicable `reset_at`, following the exact existing targeted/wildcard/global
  history semantics. A wildcard read uses the maximum cutoff across languages.
- `level`, either unavailable or `{level, unlocked, version, admin_cutoff_at}`.
  A verified absent level row projects the existing default version-zero state
  without writing it.

Malformed private rules and invalid historical levels fail closed. A denied
concrete language can still expose its exact manual rows for removal, but has
no allowed topics, effective overrides or level state. A wildcard reset remains
an owner-scoped operation even when no concrete language grant remains.

The existing `kg_chart_f2_admin_bypass_state` supplies bypass state/version. The
mutation `kg_chart_f2_admin_path_control` and every previous fixture are unchanged.
The new read is installed only after the existing backend tests, with no API
role grants to private receipts, audits, identity tables or version tables.

## Exact event recovery

`js/kg-admin-path-controls.js` freezes the administrator UID, event UUID,
operation, exact changes, original target UIDs/revisions, applicable level or
bypass version, original verified baselines and local creation time. Recovery
uses separate administrator/event namespaces; it does not adopt the learner
outbox or use a device acknowledgement as a server receipt.

Review persists and reads back the original event. Submission verifies that
same record before dispatch, verifies the authenticated administrator before
and after each RPC, and checks the captured session/view generation after every
asynchronous boundary. A second local attempt cannot start another simultaneous
dispatch. Auth changes, A→B→A, navigation, dialog replacement and close fence late
responses. Opening, listing, reloading and downloading recovery never send a
mutation.

A lost reply retains the same event and old target revision. This is deliberate:
the administrative action can itself increment that revision. The reviewed
server protocol checks current administrator authority and exact historical
event/actor/request identity before revalidating current targets. A retry must
not generate another event, take a fresh revision, or append another reset.

Receipts must match the exact event, operation, complete unique target set,
before/after state, changed/no-op semantics and precise revision/version
advancement. Result order may differ. Invalid, extra, missing, duplicated,
foreign or device-only fields leave the request recoverable. Valid receipt
storage is read back before a confirmed result is reported. A retained receipt
makes subsequent checks read-only; the mutation is not repeated.

Historical acknowledgement and current state are separate. Each acknowledged
target is re-read with the same email selector, then checked against its original
UID. A reused email cannot substitute a new account. A newer current setting is
displayed as superseding the earlier event. Difficulty can also change under the
same permission revision, so its independent newer level version establishes
that later state. Missing or inconsistent current state leaves an acknowledged
event available for explicit readback, without inventing a current setting.

All server reset/cutoff timestamps keep their original full-precision strings.
Ordering and equality compare microsecond instants, including equivalent
timezone offsets; no client timestamp or millisecond rounding is substituted.

Storage failure keeps the original in memory for download and an explicit retry.
A local discard does not undo a server action. Discard/archive writes and verifies
a minimal exact-payload terminal marker before deleting only that event's draft
and receipt. Separate discard markers defeat late acknowledgements and stale
tabs. Cleanup failures and orphaned receipts remain visible for explicit cleanup;
corrupt records can be exported without automatic deletion or reissuance.

## Verification and review boundaries

Focused controller tests exercise all four operations, exact and no-op receipts,
lost committed replies, reload, stale revisions, level-version supersession,
timezone/microsecond chronology, complete batches, authorization failures,
storage and terminal-marker failures, cross-tab races and account/generation
fences. The rendered browser harness uses the actual admin HTML and handlers
with fictional RPCs and blocked external network requests. Its synthetic
connectivity state is explicit: a network-isolated Chromium host can report
`navigator.onLine = false` even though the in-memory fixture is available.
Online scenarios model that fictional service as available, while a separate
browser-offline scenario verifies the unchanged production offline guard.
The CI container still has only loopback and all external requests stay blocked.

The required backend workflow adds the new disposable read fixture and tests
after all historical fixture tests. Its tests cover verified roles and identity,
read-only behavior and privileges, current/private/wildcard scope, revoked
override removal, exact historical replay versus current readback, preserved
history, both administrative read/write lock orders, grant publication and
administrator revalidation after a wait.

The independent `tools/check-f2e2g-admin-scope.mjs` pins the exact base and complete
administrative HTML wiring. It checks unchanged learner, Edge, offline, previous
SQL and dependency sources. Earlier F2E2f scope tests use their immutable merged
fixture. Eight historical workflows add only an exact-base dispatch to this
whole-change check; their old checks, triggers, full diff logs, tests and
activation checks remain intact. Required CI jobs stay unconditional.

Remote builds exposed two ambiguous existing pronunciation test selectors:
saved-status text could match both the final summary and a transient recovery
row. Exactly seven identical waits now require the complete expected
`Pronunciation score saved. Score: 95/100.` summary. One additional wait scopes
the exact `Saved earlier` confirmation to the panel's direct status summary,
excluding the transient row. The scope guard admits only these eight precise
replacements and preserves every other byte and assertion in the existing
browser fixture. No application behavior, test scenario, provider-count
assertion or production pronunciation source changed.

Commands:

```sh
npm run test:admin-controls
npm run test:admin-controls-ui
npm run test:quiz-saving
npm run check:unified
npm run test:quiz-saving-ui
npm run test:browser-migration
node tools/check-f1-review-scope.mjs 748764c49f1ecaa8bd6b4195fd9645a9e1c587ac --require-f2e2g
python3 tools/tests/u4b2-ci-trigger-contract.py
```

Local verification passed 380 client/source tests (including 57 new controller
tests and 82 source-scope tests), all six existing U2 interface tests, 108 offline
tests and four unified artifact tests. The rendered suites passed 277 existing
learner scenarios, 47 new administrative scenarios and 36 migration/auth
regressions. Both editions/unified builds, the C4A artifact audit, the unconditional
required-job trigger contract, exact scope guard and syntax/whitespace checks
also passed. The administrative suite includes keyboard focus, 375px layout,
historical selector changes and cross-tab cleanup cases.

Exact final-head GitHub CI evidence is recorded in the PR handoff. Synthetic
browser and PostgreSQL evidence do not establish hosted
Supabase/PostgREST compatibility, the final schema/grants, physical iPad/Android
acceptance or release readiness. Docker is unavailable in the local workspace;
the actual isolated database runtime is verified by required GitHub CI.

All activation flags remain false. No production database mutation, account
action, provider call, Edge deployment, repository settings change, dependency
update, automatic merge, installed-pack deletion or outbox conversion is part
of this phase. PR #46 and draft #74 remain untouched.

After owner review and merge, resume the separate F3A lifecycle phase, then F3B
and F3C before Review 3. Enrollment, identity removal/regrant, email reuse and
mode transitions, receipt/audit retention, F2E3/E4 offline reconciliation, F6
history compatibility, final hosted acceptance and physical-device release gates
remain outstanding. This integration does not authorize restricted activation.
