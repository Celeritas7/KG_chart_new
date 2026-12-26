# OL-1B production compatibility inventory

Reviewed repository base: `7e07413e15480480c3c9014733e8548fcf3b2931` (merged PR #155).
Catalog inspection: **1 December 2026 JST**, existing Technical project.
All hosted queries for this inventory were read-only catalog SELECTs. No
learner rows, private-lesson membership values, credentials, or assessment
content were retrieved. No production objects or settings were changed.

## Observed database surface

There are 21 ordinary public `kg_chart_*` tables. Every table has RLS enabled
and non-forced. Each currently grants SELECT, INSERT, UPDATE, DELETE,
TRUNCATE, REFERENCES, TRIGGER and MAINTAIN to `anon`, `authenticated` and
`service_role`; column grants are absent. The two source sequences
(`kg_chart_users_id_seq`, `kg_chart_progress_resets_id_seq`) grant all
sequence privileges to those roles. No memberships were returned for these
three API roles. These are the observed source grants, not recommended grants
for the permission candidate.

A catalog search found no public views/materialized views whose expanded
definition references `kg_chart_`. There are 14 existing public KG functions.
The only additional public function whose source text references a KG table is
the invoker `catalyst_reserve_generation(uuid)`: it reads the
`catalyst_daily_limit` setting and is executable only by its owner and
`service_role`. This text-based inventory does not prove that dynamic SQL,
other schemas, Edge functions, storage, or other products have no dependencies.
The shared settings table therefore needs narrowly scoped changes.

| Table | Identity / scope in the actual schema | Compatibility or authorization consequence |
| --- | --- | --- |
| `kg_chart_users` | Serial integer PK; unique lowercase email; role admin/operator/reviewer; non-null `review_languages text[]` | Keep existing integer IDs and review assignments. Email/role changes and reviewer RPC must participate in lifecycle handling. |
| `kg_chart_admins` | UUID PK, no observed FK to Auth | Existing registry-only admins exist as a separate admission path; do not silently convert them into permission editors. |
| `kg_chart_languages` | `varchar(10)` code PK; nullable `is_active` | Treat only true as active. Code changes/deletes and active status are authorization sources. |
| `kg_chart_topics` | `varchar(50)` ID PK; non-null `is_hidden` | Hidden status and topic lifecycle affect access even when a draft still names the topic. |
| `kg_chart_topic_translations` | Composite topic/language PK; cascading FKs; additional pinyin fields | A valid selected topic must exist in the selected language. Preserve pronunciation/transliteration fields. |
| `kg_chart_vocabulary` | UUID PK; nullable topic FK; English text required; JSON extra data | Shared records require an authorized translated language/topic path. Null topic must not become an accidental unrestricted path. |
| `kg_chart_vocabulary_translations` | Vocabulary/language PK; cascading FKs; pronunciation JSON, audio URL, pinyin | A denied language must be blocked through direct translation reads and indirect content references. |
| `kg_chart_sentences` | UUID PK; language FK; nullable group; native and English text required; `meaning_text` | Existing sentence/group and private-lesson contracts need actual fields. No production sentence-to-topic map was observed. |
| `kg_chart_colour_phrases` | UUID PK; language, colour UUID, noun UUID; unique combination | Authorize both vocabulary constituents, their topics, and the phrase language. |
| `kg_chart_settings` | Text key PK, JSON value | Current allowed-user SELECT is not key-filtered; private lesson membership can be read through this table unless a restrictive policy covers it. Shared non-KG settings must be preserved. |
| `kg_chart_quiz_sessions` | UUID PK; nullable owner/language/topic; `total_questions` required without default; difficulty 1–4; `time_spent_seconds` | Historical fixture defaults and mandatory identity columns differ. Preserve old rows; validate all new managed writes in the RPC. |
| `kg_chart_quiz_answers` | UUID PK; nullable session/vocabulary/sentence; `is_correct` required; extra UUID answer and response-time fields | Production has both `user_answer_vocabulary_id uuid` and `selected_vocabulary_id text`, plus `response_time_ms`; it has no `completed_at` column. |
| `kg_chart_user_ratings` | UUID PK; separate unique owner/vocabulary/language tuple; rating 1–5; review metadata | Historical fixture uses the tuple as PK and omits ID/timestamps/review fields. Add protocol metadata separately; retain original records. |
| `kg_chart_topic_completions` | Owner/language/topic PK; timestamp required | Current owned-row read/update predicates do not ensure current admission or selected topic. |
| `kg_chart_user_levels` | Email/language PK; levels 1–4; timestamp and guard trigger | Existing policy/RPC uses JWT email and a session setting for level-up. Managed authorization must bind to current Auth identity and verified evidence. |
| `kg_chart_topic_unlocks` | Email/topic/language PK | This is an existing administrative source, not a new OL table. Direct lifecycle edits need coordinated publication. |
| `kg_chart_progress_resets` | Bigint sequence PK; nullable email, language `*` supported | Global or per-user reset instructions must not disclose other users or become an unreviewed erase path. |
| `kg_chart_flags` | UUID PK; nullable vocabulary/sentence/colour references; **no owner column** | Cannot reuse an owner-policy template. Deny ambiguous/mismatched new references, constrain reads to authorized content, preserve existing reports. |
| `kg_chart_pronunciation_attempts` | UUID PK; Auth FK; nullable score/word evidence; smallint scores; at most one resource | Already exists. Historical fixture incorrectly assumes a new table, requires exactly one resource and non-null score/words. Do not recreate or constrain old nullable records away. |
| `kg_chart_user_prefs` | UUID PK; audio preferences; JSON `typing_best`; no observed Auth FK | Already exists. Raw JSON can contain other-language/topic history. Managed reads require filtered output; patch writes must preserve unrelated history. |
| `kg_chart_reviews` | UUID PK; owner and stamped reviewer email; item/field/status constraints | Review-language grants are another authorization source. Existing admin acceptance mutates content through a definer function. |

## Existing function and policy bypass audit

| Existing function | Observed behavior | Adaptation requirement |
| --- | --- | --- |
| `kg_chart_is_admin()` | Definer; registry UUID OR allowlist admin; no confirmation check | Preserve legacy admission semantics. Permission administration must additionally verify confirmed Auth and the intended admin role. |
| `kg_chart_is_allowed()` | Definer; admin OR confirmed Auth joined to allowlist | A current membership check alone is insufficient for managed disabled/revoked state; apply a separate restrictive admission predicate. |
| `kg_chart_my_private_lesson_visibility(text)` | Definer with fixed `pg_catalog` path, authenticated-only EXECUTE; returns hidden topic/group IDs | Preserve this installed compatibility hotfix and its identity validation. It does not filter direct table queries by itself. |
| `kg_chart_my_answers(text)` | Definer; returns owned vocabulary answer history for a language, using current is_allowed | RLS on its underlying tables is bypassed. Managed history must enforce current language/topic and lifecycle state within the callable path. |
| `kg_chart_check_level_up(text)` | Definer; derives email from JWT, reads client-written quiz totals, sets `kg.level_up`, writes user levels | New managed submissions need revision/evidence checks and current Auth email binding. Merely adding RLS does not constrain this function. |
| `kg_chart_set_reviewer(text,text,text[])` | Definer; admin may insert/update/delete allowlist membership and reviewer-language array | Identity/lifecycle edits must invalidate the affected permission state; old RPC must not circumvent managed locks. Preserve unrelated reviewer behavior. |
| `kg_chart_accept_review(uuid,text)` | Definer; admin applies word/topic/sentence corrections and marks review accepted | Source publication coordination must cover its changes; it cannot evade source-side triggers. |
| `kg_chart_admin_user_emails()` | Definer; returns Auth email mapping only when existing admin check is true | Maintain intended admin behavior and avoid granting this through learner permission helpers. |
| `kg_chart_review_langs()`, `kg_chart_can_review(text)` | Definers; review languages from allowlist or all languages for existing admin | Ensure a managed/disabled operator cannot gain a parallel content or write path through stale review grants. |
| `kg_chart_reviews_stamp()` | Definer trigger; stamps current Auth email for the record owner | Keep source record stamping; tests must include this trigger rather than omitting it. |
| `kg_chart_rule_int(jsonb,text,text,integer,integer,integer)` | Immutable numeric parser with bounds | Preserve numeric parsing semantics when adapting unlock/save evidence. |
| `kg_chart_user_levels_guard()` | Invoker trigger; existing admin or `kg.level_up=on` bypasses clamp | Do not use this setting as a trusted managed authorization token. |
| `kg_chart_update_timestamp()` | Invoker timestamp trigger with fixed path | Preserve source timestamp behavior. |

The original owned-row SELECT policies for quiz sessions, answers, ratings,
completions, pronunciation, preferences and reviews often test identity only.
Some own-row UPDATE/DELETE predicates likewise omit current admission.
Restrictive policies must close the stale membership/disable path, including
reads, without deleting history. An additional permissive policy is not
sufficient because permissive policies are ORed.

TRUNCATE is not row-filtered by RLS. Revoke unnecessary TRUNCATE and other
non-row API privileges explicitly and assert effective privileges after
installation. A BYPASSRLS service role also requires explicit boundary choices;
do not assume row policies restrict it. Existing backend dependencies, including
pronunciation writes and shared settings reads, require explicit treatment in
the candidate and later hosted acceptance.

## Fixture and preservation contract

`tools/tests/ol1b-production-shape.sql` extends the unchanged
`ol1a-production-shape.sql` fixture. The database remains named
`kg_ol1a_fixture` to satisfy its original guard. The extension reconstructs
the 15 remaining observed tables, constraints, indexes, policies, source
triggers and 10 additional KG functions. It uses the observed `auth.jwt()`
definition and makes source table/sequence/function privileges explicit.
The minimal three-column Auth table remains a disposable stand-in.

Every new fixture table contains invented records. They cover Japanese and
Burmese content, a private Burmese sentence group, old quiz/answer history,
ratings, progress, reset instructions, a report, pronunciation evidence,
preferences containing both languages, and a reviewer correction. Fixture
identities use `.invalid` emails and recognizable UUID prefixes. These values
are not copies or hashes of production learner records.

Load the extension before applying any OL-1B candidate and before computing a
source-preservation baseline. That baseline must include all 21 source tables,
existing hotfix/function definitions, the two original sequences where relevant,
and existing source constraints/indexes/triggers. Intentional RLS/ACL changes
must be separately asserted; rows and unrelated schema must remain intact.
Meaningful rejection tests include cross-language IDs, nullable legacy shapes,
stale identities/revisions, definer RPC bypasses, broad source privileges,
late-transaction failure, and genuine concurrent source/lifecycle operations.

This inventory is not hosted Auth/PostgREST/Storage/Edge acceptance. Public media
and previously downloaded content remain outside a database language restriction.
It does not authorize production SQL, activation, source data replacement, or
changes to existing offline packs and queues.

## Primary documentation

- [Supabase row level security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase function privileges and definer search paths](https://supabase.com/docs/guides/database/functions)
- [Supabase Data API security](https://supabase.com/docs/guides/api/securing-your-api)
