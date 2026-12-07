# Restricted word practice with explicit administrator access

## Candidate OL-R3A — 7 December 2026 JST

The [saved settings and reporting release](KG-RESTRICTED-CHART-STUDY-CONTROLS-RELEASE.md) is merged and accepted in the existing live Marathi trial. This increment adds optional word-quiz access to the managed-learner grant controls and enables the existing English-to-selected-language quiz in the online Chart reader.

The predecessor is `a3f56c2c9e5bf96153fe66abca7aec3384b955bc` (PR206). The current operator remains assigned Marathi and Colours, Animals, Food and Vegetables. Installation does not add `quiz.words` to that operator or any other profile. The designated learner remains inactive, and the primary administrator retains full access. No new accounts, projects, paid services, source vocabulary, pictures, audio or offline packs are introduced.

## Learner experience

A learner whose current access snapshot contains both `chart` and `quiz.words` can start word practice in the selected assigned lesson. The mode label names the actual selected language, for example **English → Marathi**. Chart-only learners continue to see the released lesson, picture, pronunciation, saved audio-setting and report controls without a quiz action.

The client captures an eligible vocabulary pool from the currently verified lesson, shuffles it, and asks at most ten questions. It shows English prompts and native-word answer choices. A completed attempt shows its result and review, and the existing save contract records the complete session and answers together. The review is current-attempt state; this release does not provide a historical-results page or earned lesson completion.

Starting an attempt focuses its question, each answer focuses the next question, and completion focuses the result. Explicitly closing practice returns focus to **Start word quiz**. Periodic verification does not request focus. Quiz action targets are at least 44 pixels and have visible keyboard focus. The tested layouts are 390 and 1,360 pixels wide.

The existing account, permission-revision, content-digest and navigation checks remain in effect. A lost save acknowledgement retains the exact original request for its supported retry; it does not generate a new session on each click. Reconciliation uses a current verified snapshot and the existing immutable receipt. Navigating away, a changed account or permission, hidden-page invalidation, or going offline clears or invalidates the applicable live attempt and media. This release adds no offline quiz queue or device storage.

## Administrator selection

**Replace managed learner grants** and **Manage learner access → Restore access** offer Chart with an optional **Word quiz** choice. The administrator reads the exact learner, chooses the complete grant set, reviews it, confirms once and receives authoritative state readback. Removing Word quiz is an explicit replacement to Chart-only. Language and topic bounds still apply, including at least one currently available translated topic per selected language.

The only accepted managed feature arrays are canonical `['chart']` and `['chart','quiz.words']`. Progress, ratings, sentences, colour-phrase features and offline packs remain outside this phase. New enrollment stays source-disabled and its unchanged server entry point still supplies Chart-only. The initial-adoption UI remains Chart-only. Because direct trusted-administrator publication uses the shared validator, its existing RPC can accept either supported feature array after this overlay; the UI limit is not a separate server restriction.

The administrator reads only the two supported entries from the existing feature catalog. The read is bounded and fenced by the current administrator and UI generation. No RPC response gains a new key, preserving the installed exact-key parsers. A failed supplemental feature-catalog read cannot infer quiz availability. The existing verified Chart eligibility can still support a reviewed Chart-only selection. A successful catalog response that marks a feature inactive is respected. Supplemental reads have a three-second bound. Lifecycle closure reads and both mutation readbacks skip that optional query, so a stalled catalog cannot indefinitely delay closure or confirmation. Late catalog responses cannot change a returned choice.

Stored features remain visible even if they are unknown or no longer available. Disable and revoke retain the existing null grant arguments and do not depend on quiz availability. Restore can preserve a currently available quiz selection or explicitly remove it. Unknown stored feature sets withhold replacement/restoration while still allowing legal emergency closure. The feature controls do not automatically broaden any learner's assignment.

## Existing save API and its limits

The [forward overlay](../sql/kg-chart-restricted-word-quiz.sql) changes exactly two installed function bodies: the shared managed-grant validator and the lifecycle read's eligibility projection. It then grants the existing guest `EXECUTE` on `kg_chart_ol1b_save_quiz(bigint,jsonb)`, changing its reachable RPC count from eight to nine. It preserves the entire installed quiz-save body and PT409 conflict behavior.

The client releases **English → selected language**. The existing `quiz.words` API is broader and remains so:

| Contract boundary | Preserved behavior |
| --- | --- |
| Word modes | `native_to_image`, `image_to_native`, `devanagari_to_image`, `english_to_native`, `listen_to_image`, `listen_to_native`, `word_builder`, and `type_word`. |
| Session size | 1–500 answers per save, with the existing request-size, identifier, field and time bounds. The released UI selects at most ten questions. |
| Ownership | The current authenticated caller determines the owner. The request cannot choose another owner. |
| Question scope | Every question must be assigned vocabulary in the chosen language. A non-null session topic must be assigned and match every question. The existing contract also accepts a null session topic. |
| Choice scope | Typed selected vocabulary references must be assigned in the chosen language. The existing contract can accept a selected reference from another assigned topic; the released UI uses its current lesson pool. |
| Evidence | Scores, correctness and timing are reported by the client. The server checks typed structure, counts, ownership, current scope and immutable replay. It returns `progression_evidence:false`; these records do not unlock progression. |
| Replays | The same accepted capture returns its immutable receipt. A different capture under that session ID or a conflicting revision is rejected using the installed conflict response. |

There is no new API claim that the stored scores prove a learning outcome, that the server re-grades every response, or that only the visible quiz mode can be submitted. Sentence quiz, timed-typing evidence and other feature families stay unavailable through the managed feature allowlist and existing contract checks.

The guest keeps zero role memberships, zero direct table/column/sequence privileges and zero non-system schema-create capabilities. Existing authenticated-token calls remain subject to the same managed identity and grant validation. Adding `quiz.words` without `progress` does not enable ratings, history reads, typing-best or earned progression. The historical-choice review in OL-R2 therefore remains a separate held phase.

## Installed-contract qualification

The overlay pins the installed function definitions, owners, execution attributes and ACLs before changing them. It preserves authenticated helper permissions needed for existing RLS. The current history-policy and write-guard definitions are checked as well. It takes the existing exclusive authorization gate so its change is serialized with managed grant changes, closure and saves. It refuses an unexpected predecessor or a repeated application rather than reinstalling historical SQL.

Read-only hosted preflight confirmed the expected validator, lifecycle-read and quiz-save definitions, active Chart and word-quiz catalog entries, and the eight-RPC predecessor. The installed quiz-save body MD5 is `830ecb4bb200b389484a0a94539cf147`; it is unchanged by this release. The initial preflight found one active managed operator with Chart-only access. The following checkpoint records the installation and current access state.

### Backend prepared — 22:39 JST on 7 December 2026

All **44 checks passed** on implementation commit `f89446ab72bdac31eb7512cd7a005a22f2ff0070` in [PR207](https://github.com/Celeritas7/KG_chart_new/pull/207). The actual PostgreSQL 17 job verified the complete eight → nine → eight boundary, both canonical feature sets, the existing eight-mode/500-answer API, caller-derived ownership, denied owner injection, current guest and pre-refresh authenticated-role behavior, history/progress isolation, closure/restoration and retained records after withdrawal.

Migration `20261207133944_kg_restricted_word_quiz_release` then qualified the exact published forward and inverse against the installed contracts inside a nested transaction. It compared the complete three affected function records, deliberately rolled back that rehearsal, verified the original records again, and applied the same forward once. The recorded migration uses the platform's DDL migration API. The existing authorization gate serializes this operation; no application row values are changed by the release script.

The applied forward file's SHA-256 is `9a5ff629544f591c537ced96376e7c35644c1039d5015db22d8cfd2e6df33f70`; the tested inverse is `0f83eb2258999ebebcb1db2883621d4cb70c99c2f320d9def76a41a2441026a9`. The installed validator body is `c3ada82207695ef84efe2e1e968a343d` and lifecycle projection is `5d31c3ea02a6842ec309cb69e1f08106`. The quiz-save body remains `830ecb4bb200b389484a0a94539cf147`.

An independent read confirmed exactly **nine reachable RPCs**, zero guest role memberships, zero creatable non-system schemas, and zero direct relation, column or sequence privileges. The two altered functions retained their original owner, SECURITY DEFINER configuration and ACLs. Only the quiz RPC gained the guest EXECUTE entry. Existing security-advisory groups and affected counts were unchanged; this is a comparison with the existing project baseline, not a claim that the entire project has no advisory findings.

### Concurrent sign-in checkpoint

At 22:39:59 JST, after the migration, Auth recorded the designated learner's first Google sign-in. The existing token hook bound that identity to its designation. It did not create a managed learner binding. Read-only server admission checks returned **false** for that identity under both the guest and authenticated SQL roles. These are database-role checks, not a new native-JWT acceptance claim.

The existing `auth.users` INSERT and UPDATE source audits, both in transaction `44098`, advanced the operator's permission revision from 2 to 3 and then 4. The operator remains active and ready with **only `chart`**, Marathi and the same four topics. Its administrator grant and lifecycle audits show no new replacement, activation or closure. This revision change came from the existing global authorization refresh on the sign-in, separately from the release migration. No quiz assignment was added, and designated-learner access remains inactive.

The forward preflight expects the preceding eight-RPC state and must not be rerun after this successful installation. The tested inverse remains available subject to the all-profile Chart-only condition below. Client merge/deployment and native quiz acceptance remain separate pending steps.

## Withdrawal

The [inverse overlay](../sql/kg-chart-restricted-word-quiz-rollback.sql) restores the previous validator and lifecycle projection and removes only the guest's added quiz-save execution right. It requires every managed profile, including disabled, revoked and not-ready bindings, to be back within the original Chart-only premise. It refuses a remaining quiz assignment instead of changing a profile, reopening an account or deleting history.

Before using the inverse, use the available reviewed administrator controls to remove quiz access and verify the complete retained state. A closed learner cannot be silently narrowed by this script; a closed non-Chart profile requires a separately reviewed lifecycle decision before a full inverse can proceed. Do not restore an account merely to satisfy the inverse without reviewing that access change. The current deployment contains only the existing active Chart-only operator, so no closed-profile remediation is needed for the prepared baseline.

Client withdrawal returns the optional quiz source gate to false and restores the preceding administrator controllers. Keep the current controls available until any required feature narrowing has been completed. Saved sessions, answers, preferences, reports and immutable receipts are retained. Historical study/media installers are not rerun.

## Verification and live acceptance

The new disposable PostgreSQL 17 qualification exercises the actual guest role and the existing authenticated role. It covers the unchanged Chart-only baseline, explicit quiz addition and removal, revision changes, replay/conflict behavior, denied ownership and content scope, history/rating denial, the continuing audio/report controls, lifecycle closure/restoration, and preservation on inverse. It uses fictional data in a new network-isolated database, with no hosted fallback.

The learner qualification combines all six released gates in the actual App with fictional transport. It covers both screen widths, question-pool bounds and choice integrity, keyboard focus, saved-attempt replay, cleanup, existing study controls and Chart-only denial. Administrator unit and browser cases cover exact selections, readback, unknown features, unavailable catalog behavior, closure and restoration.

Historical test suites continue to run. Their release-specific scope branch requires this exact predecessor, the reviewed SQL bytes and both administrator-controller bytes, an unchanged administrator shell, and byte-identical learner source outside the OL2 section. Edge, offline and unrelated shared JavaScript sources remain unchanged. Other release bases keep their earlier checks.

Final local and CI results, backend application and any remaining live acceptance steps are recorded in the pull request and the checkpoint below. Native quiz acceptance follows client deployment and an explicit administrator decision to enable quiz access for the existing operator. The designated learner stays inactive throughout this phase.
