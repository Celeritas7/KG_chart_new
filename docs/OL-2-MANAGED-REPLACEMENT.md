# OL-2 — Managed Chart-only grant replacement

Reviewed base: `4959877b83f76a4ec8a6df77cd00f505a08144ee`, merged PR #160. **Review-only. No hosted installation or activation.**

The additive SQL overlay `sql/kg-chart-ol2-managed-grants.sql` introduces
one authenticated administrator RPC, `kg_chart_ol2_admin_managed_grants(uuid,text)`.
The exact active managed UID/email, current confirmed unique Auth identity,
verified allowlist administrator, current revision and complete stored grants
are checked under the existing shared authorization gate. The call requires
READ COMMITTED and takes the same gate as the learner Chart reader.
Eligible language and globally visible translated topic IDs come from that
same gate-protected source snapshot. Stored grants are not filtered to current
eligibility: held features and hidden/retired choices must not silently
disappear. No private memberships, content, history, Auth roster, closed
lifecycle details or mutation in this read. Bounds fail closed, not truncate.

The additive preflight checks inactive prerequisite, object collision,
reviewed helper bodies, owner, search path and volatility; effective API
role privileges are explicitly verified. Existing SQL artifacts remain
unchanged. This is not a complete hosted drift check. Only invented
rollback/concurrency fixtures exercise latent activation.

The actual User Permissions page has a new source-disabled
`KG_OL2_ONLINE_REPLACE_ENABLED = false` entry. The administrator selects an
existing operator and enters the exact confirmed UID. The server projection
is authority, not the stale admin catalog used only for labels and target
selection. Display current full stored selection and eligible replacements;
require at least one translated topic per selected language, an entire
replacement review and separate confirmation. The UI refuses non-Chart-only
existing features, unavailable Chart, exhausted revisions and unchanged
selections instead of silently changing unrelated grants. Unavailable old
selections are displayed before confirmation. Stored grants do not imply
effective private lesson access.

One existing `kg_chart_ol1b_replace_grants` call with exact identity,
expected revision and full grant arrays. No new write protocol, raw table
writes, retry, fallback or local persistence. Reverify administrator before
and after reads/mutation, invalidate on account changes, input changes,
close/navigation/offline. Require exact RPC acknowledgement and exact current
server readback at the next revision for confirmation. A newer revision or
lost acknowledgement is unconfirmed even when selections match. Closing
cannot cancel dispatched work. Current readback is a point-in-time observation,
not proof of future access. Uncertain recovery/lifecycle management including
closed-state read remains separate.

CI: exact head and source guard, preserved candidate hashes, isolated PostgreSQL
preflight/refusal, rollback and prior schema/history fingerprints, existing
lifecycle and Chart read tests, actual concurrent replacement/read and
disable/read lock dependencies, pure and actual admin browser tests.
Existing OL1B and Chart contracts are unchanged. Live Supabase documentation
is unavailable in this conversation; no new SDK API introduced and no hosted
or physical acceptance inferred.

Next: disable/revoke/restore, safe media, learning-path decision, supported
save paths, minimal online release review, then OL-3 hosted acceptance,
approved installation and controlled activation. Full broader roadmap remains
in prior OL-2 records. Preserve F2E3/F2E4, U4B2B-3E/F6, U4B2B-3F, Review 4,
Batch 5/U4B2C-1–3, Review 5, Batch 6/U4B2D-1–3 and separate C4C rollback.
Technical shared-project and Catalyst compatibility, old clients/public
media and existing downloads remain open. No real learner action or merge.
PR #46 and draft #74 untouched.

Separate pending owner UX request (not part of this change): Quiz should
default to the currently studied lesson for its language, preserve manual
selection and leave All Topics available explicitly. Keep each successfully
saved distinct quiz session and its answer history; do not confuse retry
deduplication or typing personal bests with overwriting an attempt.
