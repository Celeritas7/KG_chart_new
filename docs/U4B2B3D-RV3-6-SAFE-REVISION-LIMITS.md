# RV3-6 — Safe permission revision limits

Reviewed base: 9e5f5203e60de4c8f7bb3c719c6fec70840d2006 (merged RV3-5). Final assembled
disposable PostgreSQL candidate only. No hosted installation.

## Why
Permission revisions are PostgreSQL bigint values transmitted as JSON numbers.
The reviewed client and Edge route reject non-safe JavaScript integers; the
old publication and reviewed historical-floor paths could commit a larger
value, making an account unusable or making distinct revisions ambiguous.

## Exact domain and exhaustion
Validate positive stored permission revisions up to 9007199254740991
(Number.MAX_SAFE_INTEGER), including original access/lifecycle audits, private
pronunciation/preference/completion/quiz/rating/flag evidence and the
permission revision fields in admin result receipts. The absent legacy
profile remains revision zero; independent record versions, sequence IDs and
server-only authorization epochs are not permission revisions.

Normal publications may reach 9007199254740990. The final representable
value is reserved for an exact, authorized managed disable or revoke under
the existing transaction-bound lifecycle audit intent. Never wrap, clamp,
reset, invent or reuse a revision. Regrant or further lifecycle publication
at the terminal value is refused; terminal disable remains denied without
automatic physical allowlist deletion. Such theoretical exhaustion needs
separately reviewed owner-controlled reconciliation/migration, not a bypass.
An unbound historical profile that has exhausted adoption headroom remains
held for explicit review, not automatically bound. Existing unsafe or
already-terminal current profiles block candidate installation; historical
unsafe evidence fails validated constraints without rewriting data.
High but safely represented historical floors are preserved and flagged
as exhausted when they leave no room for active publication and closure.

The common profile trigger rejects any ordinary publication that would
consume the terminal revision. Atomic source publication, grant replacement,
admin target batches and lifecycle rollback retain all previous locks and
audit behavior. Global publication skips only previously terminal closed
profiles; all other restricted profiles continue their original revision
publication. A global edit that would exhaust any nonterminal profile rolls
back in full; it cannot silently omit an active target. Existing no-op
behavior, exact receipts and all earlier permission checks remain unchanged.

## Verification
Reproduce unsafe grant, global source, administrative, lifecycle and
historical-floor publication against the prior fixture, including actual
JSON parsing with Node. Install validated constraints and verify unchanged
data fingerprints, exact highest ordinary revision, same-revision recovery
and cross-revision rejection, mixed-admin and global rollback, terminal
revoke/disable, concurrent publication, independent normal publication,
historical adoption floor and private table/endpoint privileges. Earlier
suites run unchanged. Keep all application/Edge/activation sources unchanged;
no PC, hosted SQL, release deployment, repository settings or infrastructure
changes. Review 3 is the next gate, including the proposed online-only
language restriction release assessment. PR #46 and draft #74 untouched.
