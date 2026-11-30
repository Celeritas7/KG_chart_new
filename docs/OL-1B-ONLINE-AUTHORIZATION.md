# OL-1B — Production-shaped online authorization candidate

Reviewed base: `7e07413e15480480c3c9014733e8548fcf3b2931`, merged PR #155.
Production metadata inspected read-only on 1 December 2026 JST.

**Review-only backend candidate. No hosted installation or learner activation.**
The installation retains OL-1A's `kg_ol1a_legacy_only` database constraint.
Even a verified administrator cannot publish a restricted learner while that
constraint remains. Only guarded, disposable tests remove it, inside rollback
transactions or the final disposable concurrency fixture.

## What this phase establishes

The actual database differs from the historical U/F/RV fixtures. This phase
adds a production-specific overlay on OL-1A, with existing source tables and
history retained. The historical proposal SQL, regression tests, application,
Edge and offline sources remain unchanged. The companion production inventory
records all 21 source tables, their important differences and existing RPCs.

| Contract | Implemented candidate behavior |
| --- | --- |
| Identity | Confirmed Auth UID and exactly one case-folded email across all Auth rows, including unconfirmed duplicates; current allowlist admission; permanent managed UID/email reservation. |
| Administration | Existing confirmed registry administrators retain legacy application access. Permission management additionally requires the confirmed allowlist-admin role. |
| Existing-user publication | Explicit existing operator UID/email, current SHA-256 history-review digest, ownership-review reference, expected revision and complete grant selection. No automatic identity/history adoption or new Auth account creation. |
| Lifecycle | Active, disabled and revoked states; exact original allowlist row retained, including reviewer-language metadata. Disable/revoke denies existing sessions. Explicit regrant restores the same original row and advances the revision. |
| Retention | Profile/audit foreign keys use retained anchors, so allowlist removal cannot erase restriction history. Source history, IDs, timestamps, grants and receipts survive revocation. |
| Authorization | Restrictive policies intersect existing permissive policies on all 21 source tables; selected language, applicable topic/feature, private-lesson and current admission checks also protect old RPCs. |
| Source publication | Global gate before source/identity edits; transition-table comparison publishes once per changed statement/relation group. Real changes advance permission revisions and append source audit in the same transaction. No-op edits do not publish. |
| Controlled saves | Atomic core quiz plus answers; versioned ratings and audio preferences; atomic flag batches; original permission-revision receipts; denied direct managed writes. |
| Privileges | API-role TRUNCATE, trigger/reference/maintenance and unsafe column privileges removed; effective inherited privileges checked. Service access is narrowed to existing settings/pronunciation service needs. |
| Safe revisions | Ordinary publication stops at `9007199254740990`; only an exact audited managed closure may use `9007199254740991`. No reset, clamp, fabricated receipt or revision reuse. |

## Installation artifact and drift checks

`python3 tools/build-ol1b-candidate.py` prints one deterministic SQL artifact.
It does not connect to or execute against any database. The artifact contains
the read-only preflight and the three modules inside **one transaction**.
Use this assembled artifact for review; individually running modules would
lose the whole-candidate atomic installation boundary.

The prerequisite is the exact reviewed OL-1A foundation. The preflight checks
all observed source column types/nullability/defaults, constraints, RLS mode,
the known source relation/function surface, and original function definitions.
Unexpected schema or RPC drift refuses installation instead of overwriting it.
New-object collisions and effective inherited privilege leakage also refuse.
Reapplication is a transaction rejection, not an upgrade or an idempotent reset.
No source data reconciliation is silently performed during installation.

The CI job records the assembled SQL SHA-256 and retains it as a review
artifact. Hosted execution still needs separate explicit authorization.

## Locking and publication

The common order is authorization gate, identity/profile, then learner record.
Managed saves hold a shared gate and lock the current profile before accepting
the caller's expected revision. Source changes and lifecycle publication hold
the exclusive gate; physical row changes fence stale repeatable-read snapshots.
Same-learner saves serialize; a different learner can save while a shared-gate
writer is held. Source editors conservatively affect all existing profiles,
including unenforced drafts. A blocked or exhausted publication rolls back the
source edit as well as every revision and audit change.

Auth identity/confirmation, allowlist/admin membership, catalog/content,
private rules and feature changes participate. Unrelated Auth metadata and
no-op content changes do not publish permission revisions. FK cascades and
upserts can produce multiple changed statement/relation groups, each audited.
Managed history writes use a shared gate, so reviewed adoption cannot race an
old direct legacy writer. Source deletion that would erase retained managed
history is refused; destructive maintenance needs a later explicit design.

Permission grant/lifecycle audits and source-publication audits are separate,
immutable records. Source audit includes exact resulting grant selections per
affected revision and operation counts; it does not copy content or private
membership lists. The owner-review manifest is deliberately conservative and
hashes KG source/history plus private receipts. Unrelated learner work can
invalidate a pending review. A digest proves consistency, not historical
ownership: the administrator must supply the separate review reference.

## Online scope and existing RPCs

Vocabulary and chart topics require explicit translated topic grants. Actual
production sentences have language and group fields, without the old synthetic
topic mapping. Sentence authorization therefore uses selected language,
applicable sentence feature and private-group exclusions. No mapping is guessed.
Raw settings hide membership data from managed learners; raw global preferences
and flags are unavailable to them. Historical sessions/answers and progress
are retained but filtered by current admission and applicable content scope.

Seven existing RPCs are guarded: `kg_chart_my_answers`, `kg_chart_check_level_up`,
`kg_chart_set_reviewer`, `kg_chart_accept_review`, `kg_chart_review_langs`,
`kg_chart_can_review`, and `kg_chart_admin_user_emails`. Their existing public
signatures remain. Legacy administrator/reviewer operations still use their
existing policies; managed learners cannot use them for privilege escalation,
unversioned saves or fabricated level progression.

The exact existing `kg_chart_is_admin`, `kg_chart_is_allowed`, timestamp/level
trigger functions, and `kg_chart_my_private_lesson_visibility` hotfix are
preserved. New admission guards surround their use. The public visibility
hotfix retains its existing compatibility response: an allowlisted disabled
caller, or an active caller asking about an unselected language, can receive
excluded **topic/group identifiers**, but not lesson content or membership
lists. This limited metadata response is outside this phase's content-scope
guarantee and requires an explicit compatibility decision before activation.

The known service-role paths retain SELECT on settings/pronunciation attempts
and INSERT on pronunciation attempts. The latter is refused for a managed
target unless a reviewed controlled operation authorizes it. Other applications
using the same project need a hosted integration check before installation;
the observed Catalyst settings read remains possible.

## RPC contract for OL-2 integration

The existing draft and snapshot names are retained. A legacy snapshot remains
unenforced. The latent restricted snapshot returns only effective grants and
`server_enforced: true`; it cannot be reached by real publication while the
database activation constraint remains.

| New RPC | Inputs and purpose |
| --- | --- |
| `kg_chart_ol1b_review_learner` | UID, canonical email; verified administrator receives the current review digest and revision floor. |
| `kg_chart_ol1b_publish_learner` | UID, email, digest, ownership-review reference, expected revision, language/topic/feature arrays; explicitly adopt an existing confirmed operator. |
| `kg_chart_ol1b_replace_grants` | UID, email, expected revision, complete selection; active managed learner only. |
| `kg_chart_ol1b_learner_lifecycle` | UID, email, expected revision, destination state; regrant requires complete selection, closing transitions reject selection data. |
| `kg_chart_ol1b_save_quiz` | Expected permission revision and `{session, answers}`; session UUID is the stable capture key. All actual production answer fields are handled explicitly. |
| `kg_chart_ol1b_progress_state` | Expected permission revision, kind, language, vocabulary UUID; current value plus record version. Audio uses null language/vocabulary. |
| `kg_chart_ol1b_save_progress` | Expected permission revision, event UUID, expected record version, kind, language, vocabulary UUID, value. Rating null creates a versioned deletion; audio patches only voice/muted. |
| `kg_chart_ol1b_submit_flags` | Expected permission revision, event UUID, bounded complete flag array; all-or-nothing source-scoped submission. |

Core quiz saves support the eight word identifiers (`native_to_image`,
`image_to_native`, `devanagari_to_image`, `english_to_native`, `listen_to_image`,
`listen_to_native`, `word_builder`, `type_word`) and three sentence identifiers
(`sentence_to_meaning`, `meaning_to_sentence`, `build_sentence`). Payloads must
use the existing typed fields; unknown fields, caller-supplied owners,
unsupported polymorphic choice identifiers and unauthorized content references
are refused. Complete totals and answer counts must agree. Correctness remains
reported learning history: these receipts explicitly carry
`progression_evidence: false` and cannot mint trusted completion/unlock evidence.

Receipts retain the original accepted permission revision. Exact replay is
accepted only under current authorization at that same revision. Reissuing an
old event with a newer permission revision conflicts. Rating/audio events also
compare their own record version, and rating deletion retains a version
tombstone. Audio updates preserve the existing cross-language `typing_best`
JSON instead of replacing it. Historical rows lacking original capture evidence
are preserved and cannot be relabeled as a newly accepted event.

## Explicit held contracts and next phase

This is a safe online authorization foundation, not a claim that every old
F2/F3 fixture endpoint has been transplanted. Managed timed/colour scoring,
typing-best updates, pronunciation dispatch/finalization, server-evidenced
completion/difficulty progression, and managed administrator reset/unlock
operations remain **denied** until their corresponding online integrations
are adapted and tested. Existing legacy behavior/history is retained. OL-2
must expose only supported operations and finish any of these contracts needed
for its chosen online release before allowing publication.

New managed grants reject `offline.pack`. Offline packs, queues, recovery and
unfinished restricted-offline acceptance are not changed or prerequisites for
this online work. This does not make displayed content unsaveable, revoke old
downloads, secure public media URLs, or prove hosted/old-client acceptance.
OL-2 owns client publication/UI integration and the remaining online feature
contracts; OL-3 owns real Auth/PostgREST/Edge acceptance and separately approved
installation/controlled activation. PR #46 and draft #74 remain separate.

## Verification required on the submitted head

The new GitHub-hosted job checks out the exact PR head and runs the assembled
candidate on network-disabled PostgreSQL 17. It tests atomic rejection of
schema drift and inherited privileges, reapplication refusal, identities and
language isolation, old RPC/service bypasses, lifecycle, revision limits,
typed atomic saves, late-failure rollback and immutable receipt recovery.
Real independent sessions verify both source/writer orders, READ COMMITTED and
REPEATABLE READ, lifecycle/writer races, and independent-learner progress using
observed blocking dependencies rather than timing assumptions.

Ten before/after fingerprints verify all 21 source tables plus Auth rows,
source shapes/constraints/indexes, 64 original policies, eight original
triggers, preserved functions and both source sequence definitions. Sequence
current values are excluded because PostgreSQL sequences are nontransactional.
All behavior suites roll back; committed concurrency uses only the final
disposable fixture after preservation checks. Earlier OL-1A, historical
backend and dual-edition suites run unchanged. Local PGlite checks are useful
development feedback; they do not replace hosted PostgreSQL 17 concurrency or
later real Supabase acceptance.
