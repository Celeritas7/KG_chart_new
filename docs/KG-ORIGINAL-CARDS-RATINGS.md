# C2 — Original Cards, scoped ratings contract

Base: merged PR #217, `519495954cd615b66ac0d7e6c087a3ec9c44d9c6`.

This is a reviewable source and database candidate. It does not authorize a hosted installation, permission change, automatic merge, offline activation or new account. Original `FlashcardView` is the Cards interface and learning algorithm. The adapters supply authorized words, protected media, original reporting and this narrowly scoped rating operation; they must not replace Cards with another study interface.

## Why the installed backend needs this addition

P6F installed the two-body Cards permission overlay from `sql/kg-chart-restricted-cards.sql`. That overlay permits the explicit Cards feature in managed assignments but retains the existing nine-RPC execution boundary. Its qualification deliberately requires both `kg_chart_ol1b_progress_state(...,'rating',...)` and `kg_chart_ol1b_save_progress(...,'rating',...)` to deny Cards-only accounts. Those operations require an independent `progress` grant. General history and raw rating-table access remain denied.

Enabling `progress`, exposing raw tables or using the prepared `kg_chart_f2_*` offline contracts would change this boundary. C2 instead prepares exactly two Cards-specific RPCs, without changing any existing routine or granting Progress. The user's currently saved six-lesson Chart, Cards and Word quiz trial configuration is preserved. No earlier four-lesson assignment is restored; Rena's account is untouched.

## API

### Read the ratings for an authorized deck page

`public.kg_chart_ol2_cards_rating_state(p_expected_revision bigint, p_language text, p_words uuid[])`

The caller supplies 1–200 unique, non-null word IDs from the already authorized deck. Every ID must currently belong to the caller's assigned language and topic and pass private lesson exclusions. The entire request is rejected if any ID is unavailable. There is no partial response or discovery endpoint. Results retain requested order.

```json
{
  "contract": 1,
  "scope": "cards",
  "owner_id": "authenticated-owner-uuid",
  "permission_revision": 5,
  "language_code": "mr",
  "ratings": [
    {
      "vocabulary_id": "authorized-word-uuid",
      "record_version": 0,
      "value": null
    }
  ]
}
```

For a persisted row, `value` contains exactly `rating`, `review_count`, `last_reviewed_at` and `next_review_at`. Existing null/nullable source values are preserved. A cleared rating returns `value: null` and retains its nonzero record version. The projection never returns another owner's row, a quiz attempt, a completion, a report or vocabulary content. One statement snapshot reads each rating together with its version; response size is bounded at 256 KiB.

### Save a rating or perform the original guarded Undo

`public.kg_chart_ol2_save_card_rating(p_expected_revision bigint, p_event_id uuid, p_expected_version bigint, p_language text, p_vocabulary uuid, p_rating integer)`

`p_rating` is 1–5, or SQL/JSON null to clear a previously unrated card during Undo. The owner is derived inside the database; no user ID parameter exists.

```json
{
  "contract": 1,
  "scope": "cards",
  "owner_id": "authenticated-owner-uuid",
  "permission_revision": 5,
  "event_id": "stable-event-uuid",
  "vocabulary_id": "authorized-word-uuid",
  "language_code": "mr",
  "record_version": 1,
  "saved": true
}
```

This is an immutable acknowledgement of that event, not a current rating snapshot. The client must reread state after acknowledgement. A later accepted write can supersede an earlier event; retrying the earlier event must not overwrite the newer value. An uncertain request keeps the same event ID, expected version, permission revision and rating. It must not be silently rebased or turned into an offline write.

The existing `FlashcardView` Undo seam retains the confirmed version and permission revision. Restore the previous bucket, or clear a rating whose original state was null, only if those guards are still current. A conflict requires current state to be shown; it must not erase another device's accepted change.

Original Cards' legacy `useUserRatings` writes `rating` and `last_reviewed_at` only. This candidate preserves that behavior: existing `review_count`, `next_review_at`, primary identity, creation time and unrelated columns remain unchanged. The existing timestamp trigger retains its usual behavior. Newly inserted rows use the existing column defaults. No review count is invented or incremented by this new Cards operation, and no quiz/progression evidence is generated.

## Authorization, race handling and preservation

Both functions are `SECURITY DEFINER`, owned by `postgres`, volatile, and use only `search_path=pg_catalog` with fully qualified application objects. Both require READ COMMITTED, call the existing `lock_caller` authorization gate, require a current managed identity and explicit active Chart **and Cards** features, and validate each word through the existing `can_vocab`/`can_topic` private-lesson checks. Authorization is checked before replay as well as before new writes. Disabled/revoked accounts, removed/inactive Cards access, stale permission revisions and excluded lessons fail closed.

Save uses the existing event-before-record advisory lock order. Its record key is the same `rating:<language>:<word>` key used by OL1B, so future independently authorized progress operations cannot race a Cards write. First inserts and deleted-row tombstones have the same compare-and-set protection as updates. The immutable receipt namespace is `cards.rating`; the exact normalized payload and permission revision must match on retry. Receipt replay runs before the record-version check and returns the original result without repeating the write. Conflicts use `PT409`; authorization failures use `42501`; malformed/bounded input failures use `22023`.

No tables, columns, policies, triggers, role memberships or access assignments are added or changed. Runtime writes are limited to the caller's exact rating row, the existing version key, one immutable receipt and the transaction-local write-intent entry that is removed before return. Direct history access remains denied. The existing protected media and report operations are reused. Restricted offline operation and its pending outbox are not activated or cleared.

## Forward and inverse

- Forward: `sql/kg-chart-original-cards-ratings.sql`.
- Inverse: `sql/kg-chart-original-cards-ratings-rollback.sql`.

Each file is one atomic `DO` statement. The forward verifies the installed P6F routine bodies, execution metadata, private scope helpers, history policies/triggers, ownership uniqueness and the exact nine-RPC guest boundary. It refuses collisions, unexpected Cards-dependent routines, direct relation/column/sequence rights and role-membership drift. It then creates only the two reviewed RPCs and grants execution to `authenticated` and `kg_chart_fasttrack_guest`, verifying the resulting eleven-RPC surface. It grants nothing to PUBLIC, `anon` or `service_role`.

The inverse verifies both exact new bodies and execution ACLs before dropping only those two functions without CASCADE. It restores the exact nine-RPC predecessor while keeping every rating, version tombstone and immutable event receipt, including changes made after installation. It does not alter retained Cards assignments. A later authorized reinstallation can read the same ratings and replay the same accepted events. Forward/inverse never reset or migrate historical data.

Expected body MD5s (used only as exact installed-contract checks):

| Routine | Body MD5 |
|---|---|
| `kg_chart_ol2_cards_rating_state(bigint,text,uuid[])` | `ada5455aa180f1dcf4843f26cbec8f95` |
| `kg_chart_ol2_save_card_rating(bigint,uuid,bigint,text,uuid,integer)` | `286c78f7f760aaadfa57566e2a491331` |

## Qualification and remaining live acceptance

Run `python3 tools/tests/kg-original-cards-ratings-integration.py`. It accepts no target URL or credentials and starts an isolated `postgres:17-alpine` container with networking disabled. It verifies the unchanged predecessor bundle, runs historical Cards and Word quiz SQL qualification, exercises the new projection/save/undo and exact inverse, and commits fictional concurrency fixtures only inside that disposable container. Tests cover two existing fictional identities without creating new Auth accounts, direct/history denial, malformed/mixed unauthorized pages, ownership, existing rating preservation, replay after supersession, first-write races, stale Undo, source-revision waits, READ COMMITTED enforcement and disable-before-save/replay.

These tests establish behavior against the preserved production-shape fixture, not the current hosted catalog or native JWT/device behavior. Before any live installation proposal, review the exact hosted dependency catalog and saved permissions, prepare verified targeted preservation/recovery evidence and qualify this exact forward/inverse against that evidence. Installation requires explicit owner approval. Do not alter grants, create accounts, synthesize audio or activate restricted offline learning during that preparation.

The [isolated PostgreSQL 17 job for PR #218](https://github.com/Celeritas7/KG_chart_new/actions/runs/48082227729/job/147533082881) passed on exact head `f064b950d207f13bd416f3010a1ef139a2f57534` on 8 December 2026 JST. Its logs contain all four required completion groups: `RESTRICTED_CARDS_PASS`, `ORIGINAL_CARDS_RATINGS_PASS`, `RESTRICTED_WORD_QUIZ_PASS` and `ORIGINAL_CARDS_CONCURRENCY_PASS`. This is actual database execution in the disposable fixture, including concurrent sessions and forward/inverse preservation; it does not establish hosted or physical-device acceptance. All applicable checks must also pass on the final PR head.

After an approved installation and released adapter, actual browser/device acceptance remains required for the original Cards appearance, flip/animations, assigned/all-topic decks, protected pictures and normal/slow pronunciation, five buckets, drag/touch/keyboard, Mix, unsorted/bucket practice, Skip, guarded Undo, reload continuity, reports, cross-account isolation, grant removal and desktop/Android/iPad behavior. C1 autoplay renewal, C3–C5 parity and consolidated C6 acceptance remain tracked in `KG-ORIGINAL-LEARNING-PARITY.md`; this source candidate does not declare them complete.
