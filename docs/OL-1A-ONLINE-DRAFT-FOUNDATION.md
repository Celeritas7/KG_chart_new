# OL-1A — Online-only permission draft foundation
Reviewed main: d25848b0c06d4da96101458e2005febcd3c5bc69 (merged #154; RV3-6).
**Review candidate only. No hosted installation or restricted activation.**

## Scope and production metadata
The Technical database catalog was inspected read-only on 1 December 2026 JST.
The fixture reconstructs only the six actual KG Chart source relations relevant
to this increment (users, admins, languages, topics, topic translations,
settings), their observed columns, constraints, row policies and timestamp
triggers; uses the observed admin/allowed/private-lesson and auth.uid
definitions; and contains only invented records. The auth.users relation is
a minimal disposable stand-in for Supabase Auth, and broad default grants
are modeled deliberately. This is not a backup, full production schema or
a PostgREST/Supabase Auth acceptance environment. Other actual quiz,
pronunciation, preferences and progress schema differences belong to OL-1B.

## Candidate
- One additive transaction, independent alternative to the historical
  U1/U2/U3A scripts (do not install those first). New objects only. An existing
  object collision fails closed; a repeat attempt is a harmless transaction
  rejection, not an in-place migration or overwrite.
- Reuse the reviewed U1 profiles/languages/topics/features/catalog and U2 audit
  shapes, the F2A verified actor and atomic replacement validation, and U3A
  identity-bound snapshot response. Match actual varchar FK types explicitly.
  Draft saves use the existing U2 RPC signature and return a legacy-only
  response. Serialize first/existing saves with a per-email advisory lock and
  profile row lock; hold verified administrator and target allowlist rows.
- New permission tables have RLS, strict confirmed allowlist-admin SELECT only,
  and no direct API role DML/TRUNCATE/sequence access, including service_role.
  RPC privileges are explicitly restricted; installation asserts effective ACLs.
  The existing production admin registry can identify administrators who do
  not hold the allowlist admin role. As in F2A, those identities cannot edit
  permission drafts without a separately approved authorization decision.
  Existing registry-admin legacy application access is unchanged.
- Database constraints prohibit restricted mode and terminal/unsafe revisions.
  Ordinary saves end at 9007199254740990; 9007199254740991 remains reserved for
  future reviewed managed closure. Never reset or clamp revisions.
- Snapshot derives identity from auth.uid and verifies confirmed Auth and
  admission. All approved users receive only a legacy, server_enforced=false
  snapshot; grant arrays remain null, even after a draft has been saved.
- No source RLS, source ACL, source rows, existing Auth functions, compatibility
  hotfix, application, Edge, offline content, activation, existing test or
  workflow changes. No user-specific installation rows.

## Verification and limitations
GitHub-hosted isolated PostgreSQL 17, no database networking. Exact candidate
SQL runs against the metadata-shaped fixture. Compare before/after source
rows and catalog fingerprints including the installed online private-lesson
visibility hotfix. Test the current RPC signature, separate Japanese/Burmese
drafts, full replacement, invalid/stale/malformed payloads, direct role ACLs,
unconfirmed/outsider/reviewer/registry-only identities, owner no-activation
constraint, rollback on late audit failure, exhaustion, and actual lock
dependencies for concurrent first and existing saves. The old unconditional
backend and dual-edition suites remain unchanged and must pass.

OL-1A is deliberately draft-only: existing catalog and allowlist FK cascades
can invalidate draft selections/audit correspondence following source edits;
coordinated source revision publication, durable lifecycle/identity, and
restricted save/read authorization remain OL-1B. Existing production source
table grants (including TRUNCATE on some relations) were observed, are NOT
changed here, and must be reviewed as part of the OL-1B bypass audit before
activation. No claim that old clients, public media, existing downloads or
any hosted learner are restricted. A successful isolated test is not
hosted acceptance. No production SQL without separate explicit approval.
OL-2 covers publication and UI enforcement; OL-3 covers hosted acceptance and
controlled activation. No PC/WSL/local infrastructure involvement.
