# OL-3C consolidated application compatibility preparation

Prepared 2026-12-05 (Asia/Tokyo), following merged [PR #195](https://github.com/Celeritas7/KG_chart_new/pull/195) at `a69f3456f182bfb2af5f3a7f995386840ef252aa`.

## Authorization and result

The owner authorized targeted repository-only preparation for applications using Technical, with implementation and automated tests combined, and subsequently requested merges and continued repository work. Each PR records its current review and merge status. Existing deployed access and hosted records have not been changed by this preparation. There was no production mutation, deployment, account enrollment, activation, General_apps change, provider dispatch or additional expenditure. No private identity list, real application records, production catalog output or secret credentials are published here.

This is the client compatibility portion of the existing consolidated OL-3C shared-boundary correction and hosted-acceptance workstream. It does not create another release phase or authorize a client-only rollout before the server boundary is ready.

**Two owner decisions remain separate:** exact trusted identities/legacy ownership mappings must be approved privately; intentionally public reference content and public media/download scope require their own explicit classification approval. Neither is inferred from old anonymous access, from an existing sign-in, or from a passing client test.

## Coordinated candidate set

The expanded source inspection found five further Technical clients in addition to the initial Commonplace/Weekly/Writing and three study-app targets. They are included in this same preparation.

| Application | Review candidate | Prepared behavior and retained limits |
| --- | --- | --- |
| Commonplace Mechanisms | [Commonplace #286](https://github.com/Celeritas7/Commonplace/pull/286) | Verified load/save, exact acknowledgement, original-owner draft journal with concurrent variants, stale page continuation fences, isolated Technical callback. Read-before-write is not atomic CAS. |
| Weekly Focus retained Japanese source | [Weekly_focus #116](https://github.com/Celeritas7/Weekly_focus/pull/116) | Verified read workflows and held Japanese sheets. The retained module remains unmounted by the live entry point and worker. Existing Weekly authentication, queues and offline state remain unchanged. |
| Writing Test | [writing_test #16](https://github.com/Celeritas7/writing_test/pull/16) | Whole Japanese read/save leases, retained original attempt/session IDs and ink, separate Hub/Technical draft ownership, immutable legacy evidence, partial-write hold and private export. Existing aggregate tables lack atomic idempotency receipts. |
| Chinese Study | [Chinese_study_app #1](https://github.com/Celeritas7/Chinese_study_app/pull/1) | Existing SDK/Auth with live verification, builder-generation fencing and complete load/rating leases. Original UID-bound uncertain ratings remain in memory; the base had no persistent offline queue. |
| Burmese Study Advanced | [Burmese_study_app_advanced #21](https://github.com/Celeritas7/Burmese_study_app_advanced/pull/21) | Verified regular REST and owned song-sync operations, full partial-save inputs/acknowledged stages, held original DOM work, unchanged unowned legacy queues, retained offline packs/audio. Public vocabulary/audio delivery remains a classification hold. |
| Japanese Study Advanced | [Japanese_study_app_advanced #3](https://github.com/Celeritas7/Japanese_study_app_advanced/pull/3) | Verified existing SDK and five entrypoints; scoped learning and bounded editor writes, durable original-owner ink/forms and unresolved receipts, fresh owner-only recovery review/export, and explicit holds for unsupported editors. Linked scripts and anime saved words use the same boundary. |
| Japanese Study | [Japanese_study_app #1](https://github.com/Celeritas7/Japanese_study_app/pull/1) | Complete paginated loads, owner-bound immutable mutation intents, original-owner in-memory canvas/results restore and newer-draft protection. Historical HTML copies remain separate coverage dependencies. |
| Combined Japanese Goi | [Combined_japanese_goi #1](https://github.com/Celeritas7/Combined_japanese_goi/pull/1) | Verified original vocabulary/marking contract; missing-source hold, private original-intent preservation, and a fixture-only prefixed route proposal. Active source names are unchanged. Historical Scrap gitlinks are preserved. |
| Chinese Study Simple | [Chinese_study_app_simple #2](https://github.com/Celeritas7/Chinese_study_app_simple/pull/2) | Verified scoped source/rating access, semantic save confirmation, retained original-owner handwriting across navigation and account changes, and separate unattributed local-sample export. |
| Japanese Grammar | [Japanese_grammer_app #1](https://github.com/Celeritas7/Japanese_grammer_app/pull/1) | Existing password sign-in with verified operation scopes, retained quiz/checkpoint work and confirmation before saved-result presentation. |
| Burmese Consonant Study Advanced | [Burmese_consonent_study_app_advanced #1](https://github.com/Celeritas7/Burmese_consonent_study_app_advanced/pull/1) | Real React callers use a verified controller, retained row/attempt metadata, per-writer ink and readback-only uncertain-save reconciliation. Original language values recovered from three identical historical repository bundles; full production build and isolated real-build browser test pass. |

Each candidate and its application document identify the source baseline, actual imported entrypoints, exact observed tables/views/RPCs, original payload/owner contracts, local tests and unresolved dependencies. A caller inventory is not a production schema inventory or a content classification.

## Consolidated repository continuation

The initial continuation followed the owner's request to work without merging. The owner later requested merges and the next repository work. Those instructions do not remove the separate no-deployment restriction or approve changing publishing controls. The continuation combines the concrete source corrections below with their automated regressions; it performs no deployment or hosted acceptance.

**Japanese Study Advanced:** retained text and ink now have an owner-bound durable variant journal and a freshly verified review/export surface. Same-context rerenders preserve live work; account boundaries clear private presentation without deleting the original work. Bounded main editor paths now confirm their exact returned rows. Sentence creation durably checkpoints the returned sentence ID before linking, retains acknowledged stages, and holds uncertain retries even when the text changes. Script creation, bulk creation, updates/deletion and existing-word links, plus anime saved-word operations, use the same original-owner boundary. Editable topic, personal-word and alert creations also hold changed-form retries and recognize older pending-target families without rewriting original receipts. The main relation form now prepares unknown-word creation and group membership under one original-owner operation: the confirmed word ID must be durably retained before membership, and the membership acknowledgement before completion. Uncertain parent receipts fence changed text/group retries and the known-word path after reload or a later rename. Existing words/memberships are preserved; newer views and drafts survive delayed completion. Delayed account, catalog, episode and file-import continuations cannot replace a newer workflow. Script Reader single/bulk saves, edits/deletion and existing-word link saves/removals now also fence late same-account UI completion by the original view, revision, folder, script, add mode, popup and live form fields. Exact confirmed rows update the original owner's cache without closing newer work; five additional shipped-handler regressions cover six affected paths. Draft captures retain popup word/surface and add-mode context. The bounded Script Reader unknown-word creation/link path is now prepared in one verified original-owner operation: it checks the exact owned script, confirms or creates the requested vocabulary, durably checkpoints the returned word, rechecks the parent, and confirms and checkpoints the exact link. Ambiguous/conflicting existing rows, uncertain receipts, changed input/script retries and corresponding main shared-word/group retries stay held; later account/view changes do not rebind the operation. The original payload and conflict key are retained without adding inferred owner columns. This conversion does not establish production authorization, uniqueness or cross-tab idempotency. Remaining tags, bulk sentence/link operations, manager/provider actions and story/anime correction administration remain held. Read comparisons and local receipts are not server transactions, uniqueness guarantees or cross-tab idempotency guarantees.

**Burmese Consonant Study Advanced:** the missing original dataset is restored from inert data literals in this repository's own historical `gh-pages` bundles. All three independently checked bundles contain identical values. The candidate preserves 36 consonants, seven conjunct variants, four medials, 11 finals, four markers and 11 vowels, with source/blob provenance and stable hashes in its recovery document. Historical application code was not executed and no substitute language material was invented. The real production build now supplies both App and sign-in entrypoints; CI exercises that build and the original data with fictional Auth/REST. The existing base path remains unchanged and still requires separate hosted routing acceptance. Recovery from published history does not decide content classification.

**Source and catalog dependency review:** [the offline checker](OL-3C-DEPENDENCY-READINESS.md) binds exact reviewed source commits, file and operation-span hashes, and the full existing inventory digest. It compares authenticated operation privileges, including returned-row `SELECT` and merge-upsert needs, and walks captured view, embedded-read and owned-sequence dependencies. Unsupported metadata, exact routine bodies/dispatch, policy semantics and uncaptured surfaces stay held. It generates no SQL and makes no database or network request. Reports remain `HOLD` and `installation_authorized: false`, including when their bounded checks are clear. The private identity and public-content approvals remain independent. Private reports cannot be written into a Git worktree; malformed CLI inputs are redacted from console output.

**Bound table proposal and recovery:** [the combined preparation path](OL-3C-BOUND-TABLE-REHEARSAL.md) reruns that checker from the source and raw catalog inputs before invoking the unchanged ordinary-table renderer. It binds the complete contracts, inventory and scoped capture, requires exact equality between the proposed tables and source-reached review scope, and refuses held dependencies. Required authenticated privileges are checked again under the generated table locks. The output remains a disposable local proposal with mandatory rollback and all owner/installation gates held. Its fictional PostgreSQL rehearsal compares full scoped fingerprints and ordered records, including out-of-scope state, after normal rollback, failure after the first table changes and session interruption. Captured ACL, policy and column drift must fail before changes; recovered fixtures must also pass a clean retry.

## Shared changes and preservation contract

The canonical REST adapter adds a synchronous invalidation callback and a final logical-operation assertion. It verifies the live account through Technical Auth, rejects anonymous/wrong-project assumptions, pins the user bearer, buffers responses before returning them and never retries a mutation. It accepts an explicit resource/method set. Copies used by the raw-REST candidates match this KG source byte-for-byte. Adapters for apps already using the SDK preserve their existing Auth client/storage; builder generation and explicit scoped leases prevent a delayed SDK builder from silently acquiring a replacement account's bearer.

App callers now address more than transport: private presentation is cleared or held on account changes and on verification/data denial without an Auth event; stale continuations cannot restore old results. Existing owner IDs, operation/attempt IDs and server payload contracts are retained. Unknown legacy work is not assigned to the next signed-in user. Known-owned queues keep their original account partitions. New pending work is either stored durably under the original owner or explicitly retained in the existing tab where the base application had no persistent outbox. No blanket localStorage/IndexedDB/cache clearing, pack deletion, automatic legacy migration or blind replay is introduced.

These clients do not grant server trust. A successful Auth verification is necessary for the proposed private paths but is not sufficient authorization. Existing row filters, user arguments and client admin buttons do not replace policies or guarded routines. A client read-before-write comparison cannot close a concurrent server-write race. Return representations and readback can confirm an observed desired state, but they are not durable transactional/idempotency receipts. Uncertain aggregate writes stay held for reconciliation.

Candidate connection pages use isolated Technical callback handling where a separate project is needed. The preparation performed no real sign-in or enrollment. Future OAuth sign-in can create an Auth user depending on hosted settings; a frontend callback cannot guarantee prevention. The exact callback, account-creation configuration, original-owner access and trust admission remain separately reviewed hosted concerns. No General_apps token is substituted for Technical.

## Combined validation record

All linked application runs succeeded on the shown candidate commits. Counts are per repository and include repeated shared-adapter fixtures; they should not be summed as distinct scenarios.

| Application | Tested commit | Isolated evidence | CI result |
| --- | --- | --- | --- |
| Commonplace Mechanisms | [`480ec579d973`](https://github.com/Celeritas7/Commonplace/commit/480ec579d973039f7bf1a0eda0fd7fcfe3ca5505) | 27 tests; actual page/browser fixture, including concurrent tabs | [Passed](https://github.com/Celeritas7/Commonplace/actions/runs/47407942801) |
| Weekly Focus | [`80a55156cf51`](https://github.com/Celeritas7/Weekly_focus/commit/80a55156cf51f6c753a2fe74cdda5d717b2685d5) | 49 tests, including retained-source and existing queue/startup regressions | [Passed](https://github.com/Celeritas7/Weekly_focus/actions/runs/47406528451) |
| Writing Test | [`e8b858527866`](https://github.com/Celeritas7/writing_test/commit/e8b8585278665b033a11805a388b22c6a9e6d0fc) | 129 tests, including existing application and original-owner/offline regressions | [Passed](https://github.com/Celeritas7/writing_test/actions/runs/47407168597) |
| Chinese Study | [`dc69cffa2591`](https://github.com/Celeritas7/Chinese_study_app/commit/dc69cffa259109455e62037fb07be0023414ba6a) | 18 tests; production build (89 modules) | [Passed](https://github.com/Celeritas7/Chinese_study_app/actions/runs/47408528904) |
| Burmese Study Advanced | [`33e53c08bc63`](https://github.com/Celeritas7/Burmese_study_app_advanced/commit/33e53c08bc63c679a86b0423671e71ee3729a67e) | 102 tests; offline build (43 assets) | [Passed](https://github.com/Celeritas7/Burmese_study_app_advanced/actions/runs/47409950427) |
| Japanese Study Advanced | [`fb092ba23454`](https://github.com/Celeritas7/Japanese_study_app_advanced/commit/fb092ba23454800c52d22fbe4e9d020f6162347a) | 146/146 tests, including 18 main relation-flow, five delayed Script Reader acknowledgement and 11 new compound word/link regressions; durable recovery, main/linked editor and capture-gate coverage; 40 reachable modules and four inline scripts parsed | [Passed](https://github.com/Celeritas7/Japanese_study_app_advanced/actions/runs/47477760675) |
| Japanese Study | [`f736ab5f5ae2`](https://github.com/Celeritas7/Japanese_study_app/commit/f736ab5f5ae2de5b7e5d767d91c5cbb29b50d258) | 22 tests, including actual canvas/state continuations | [Passed](https://github.com/Celeritas7/Japanese_study_app/actions/runs/47412363792) |
| Combined Japanese Goi | [`000d15928336`](https://github.com/Celeritas7/Combined_japanese_goi/commit/000d15928336a1bd52dabc776da8b77d3ef819af) | 18 tests, including six new route, missing-source and retained-intent regressions | [Passed](https://github.com/Celeritas7/Combined_japanese_goi/actions/runs/47522235452) |
| Chinese Study Simple | [`7c02564bedca`](https://github.com/Celeritas7/Chinese_study_app_simple/commit/7c02564bedca02b91f69977c0a70482b4b1d4877) | 30 tests; full inline Babel compile and actual rating/canvas callbacks | [Passed](https://github.com/Celeritas7/Chinese_study_app_simple/actions/runs/47414587327) |
| Japanese Grammar | [`707eca89dab7`](https://github.com/Celeritas7/Japanese_grammer_app/commit/707eca89dab7cf177cb19170615e2a5cf2200b1c) | 30 tests; full inline Babel compile and actual quiz/card hooks | [Passed](https://github.com/Celeritas7/Japanese_grammer_app/actions/runs/47412481803) |
| Burmese Consonant Study Advanced | [`fb112dc57acb`](https://github.com/Celeritas7/Burmese_consonent_study_app_advanced/commit/fb112dc57acb63445a0363cc272f5651bdb7aa1c) | 43 tests; original dataset verification; normal production build (45 modules); isolated browser fixture of both real build entrypoints | [Passed](https://github.com/Celeritas7/Burmese_consonent_study_app_advanced/actions/runs/47469128909) |

The canonical KG transport adapter also passes its 17 local tests. The new dependency checker passes 23 standard-library tests against fictional catalogs and a disposable local source repository, including exact binding, unsupported-surface holds, private output protection, redacted malformed arguments, local replacement-object rejection and missing-object reads without remote dispatch. The KG PR workflow repeats both suites and runs the existing source-shaped trust/registry SQL fixtures in an isolated PostgreSQL container with networking disabled. Those SQL fixtures exercise registry and trust revocation; the transport and dependency fixtures alone do not establish server authorization or hosted revocation.

The bound-table continuation adds 23 offline binding tests and five recovery-harness tests alongside the five existing renderer tests. Its scoped-table workflow runs the complete source-to-proposal rehearsal against the real inventory query in another network-disabled PostgreSQL fixture. It checks exact returned upsert rows, normal rollback, partial-error/session-disconnect recovery, clean retries, ACL/policy/column drift and a mismatched required-grant preflight. Its exact-commit CI result is recorded in the coordination PR; local Python tests alone do not establish that PostgreSQL integration passed.

Tests use fictional Auth, records and transport. Actual-source fixtures execute the changed application/controller code; SDK tests exercise installed pinned versions with final transport intercepted; selected browser fixtures exercise the real page/React callers with all external requests intercepted. The Burmese consonant fixture now uses its real production build and recovered original dataset. Japanese Advanced's DOM/source-runtime tests do not claim a full-browser or hosted run.

The initial Commonplace browser CI attempt exposed an unsupported moving runner OS; pinning Ubuntu 24.04 fixed it and the actual browser fixture passed. Combined Goi's standard checkout failed because historical gitlinks have no `.gitmodules` URLs; CI now fetches the exact public commit without credentials or submodules, preserving those source entries. These infrastructure failures were corrected in the same PRs, not reported as application test passes.

Local tests and CI do not prove actual hosted policies, JWT/logout behavior, all deployed/downloaded copies, callback allowlisting, Android/iPad updates, old offline packages, public Storage byte confidentiality, or original-owner compatibility against the final server correction.

## Wider source inventory: unchanged candidates and exclusions

| Repository/source baseline | Finding and treatment |
| --- | --- |
| Scriptura_app `abd9f52a06d4d356770571ed7df86c3d6de04295`, `lib/vocabulary.js` | Existing separate Technical `getUser` verification, account/email match, epoch/cancellation and read-only source. No edit was needed for this targeted preparation. Existing public vocabulary asset delivery remains in the byte-classification review. |
| Catalyst `a7d6dbc4cba5c91a4e93f7ab2844c75196bcea7b` | Retain the existing Google session and separately reviewed service paths. No provider request or source change was made. |
| Akatsuki `fc1e57bbf6d29b8f09909710b27ecbe15ddf677b`, `js/adapters/jlpt-adapter.js` | Technical appears as the caller app's documented own project. This adapter creates a distinct hub client for the other project; no direct Technical data client is instantiated there. General_apps integration remains outside this task. |
| Burmese_study_app `a4f8a2861c5dbec9bb465bbc4df735698c50c14e` | Inspected active React entry and source/built assets; no checked-in Technical/Supabase client found. No change. |
| Burmese_conversation_study_advanved `ce5b71c7253d0bbd3f585eecaa066cb8bef6d245` | Active source configuration refers to another project; built docs use placeholder configuration. No confirmed Technical dependency, no changes to that other project. |
| Burmese_conversation_study_simple `6145558939c8dfef265498c9e60ebfb98de8a72b` | Checked-in active mode has Supabase disabled and uses local state. No Technical client preparation applied. |
| Consonants_writing_app `45d44d899534146e29763f4a222f810fc288a7f9` | Standalone local application; no active Technical dependency found. No change. |
| Consonants_writing_app_advanced `1e7dedbe8c654214a87b9c3ddd81e87a8878487b` | Active `index.html` → `js/app.js` → local `core/storage.js`; placeholder Supabase text exists only in a historical snapshot. No change. |
| burmese-learning-app `90410f57e076498f41988907710ee48f6d9e3064` | Converter component/documentation, no application entry/package or Supabase reference found. No change. |

This is bounded checked-in source evidence. It does not establish where any repo is actually deployed, whether a historical standalone HTML file is still used, or what private environment configuration may supply. Those uncertainties remain explicit deployment-coverage holds. Writing Test's self-contained historical artifact, Japanese dormant `ghost_test.js`/Temp copies and other archived clients are not silently certified by the active-source tests.

## Remaining consolidated correction and approval boundary

The following stay within the existing shared-boundary correction/hosted-acceptance workstream:

1. **Private identity decision:** independently approve exact trusted identities and any legacy owner mapping. Keep the private registry empty/inactive until the separately authorized installation. Do not infer it from every Auth user, another project's UID, email similarity, a hardcoded guest ID or cached local work.
2. **Separate public-content decision:** approve exact read-only reference scope and public media/download behavior per object/route. Public Storage URLs remain public bytes regardless of `storage.objects` RLS. Do not classify progress, handwriting, personal notes, mutable state or private assets as public to preserve anonymous calls.
3. Complete the exact private dependency correction using the existing inventory, bounded source/dependency checker and bound ordinary-table rehearsal: tables/column ACLs and original policies; invoker/definer/materialized views and dependencies; exact routine signatures/privileged dispatch; sequences; inherited/default grants; Storage visibility and byte-delivery transition; gateway/Realtime/GraphQL/Edge and reviewed service paths. These tools do not resolve uncaptured contracts or authorize a capture/installation. Retain reviewed original access and rollback evidence. No generic all-table migration is added by this PR.
4. Resolve remaining source/coverage holds: Japanese advanced editor paths listed above; any still-active historical/downloaded clients; callback/provider configuration and actual hosted base routing; uncertainty that needs original-owner reconciliation. The missing Burmese original-data build blocker is closed by the recorded recovery and production-build CI. Rehearse the exact clients and server proposal together with existing-owner compatibility before separate production approval.
5. Only after separately approved boundary installation, perform the already planned bounded hosted acceptance: actual Auth/session/logout/rotation, old-client and raw-API denials, signed-out paths, cross-app isolation, consented identities, lifecycle and Android/iPad/offline-update checks. Nothing in these repository tests opens the canary, KG grants or ordinary friend admission.

After that acceptance succeeds, **activation and first friend enrollment remain the separate final owner decision**. There is no deployment, installation or enrollment request hidden in approval of these source candidates.

## Publication controls

Each candidate branch has only its own Vercel Git deployment disabled and publication commits carry the Cloudflare Pages skip prefix. Existing main-branch deployment behavior is not modified by those exact-branch entries. GitHub workflows are read-only, test-only and check the proposed commit. No application deployment or manual provider action was invoked. The required Cloudflare Pages check can remain `Expected` when the publication skip suppresses its deployment/status; no required check or protection is removed or bypassed. Passing repository checks is not merge readiness. The subsequent merge authorization is recorded in the relevant PRs; it does not authorize a deployment or changes to publishing controls and required checks. Repository development can continue on the prepared branches while those separate controls remain unresolved.

## Legacy GOI route compatibility continuation

The original Combined Japanese Goi setup SQL and actual page do not share the
same marking key: the historical setup uses `word_id`, while the live source
uses `kanji`. The destructive historical setup is not a migration plan. The
new candidate retains the existing source routes in its entrypoint and
exercises a separate prefixed-route proposal against fictional transport. It
never substitutes an alternate source after a missing or denied request.
Unreadable original-owner receipts hold dispatch; unresolved prior-route
markings retain their original bytes and prevent replay on the proposed route.
The source index deliberately retains the active legacy names. The alternative
does not establish shared dataset identity, shared marking semantics or legacy
ownership and must not become active before the separate private mapping review.
No actual private catalog, classification decision, or owner identity is
recorded here.

## Retained-catalog compatibility exception continuation (6 Dec 2026)

The earlier source table and operation counts above describe the retained historical evidence. Two companion heads now supersede their earlier pins for the bounded source safeguards only:

| Repository | New candidate | Exact CI |
|---|---|---|
| Chinese Study Simple [#2](https://github.com/Celeritas7/Chinese_study_app_simple/pull/2) | [`b889ad560e18f`](https://github.com/Celeritas7/Chinese_study_app_simple/commit/b889ad560e18fc3b93ab1b7886baf952185cfe51) | [31/31](https://github.com/Celeritas7/Chinese_study_app_simple/actions/runs/47602640458) |
| Writing Test [#16](https://github.com/Celeritas7/writing_test/pull/16) | [`1bca105390ed`](https://github.com/Celeritas7/writing_test/commit/1bca105390ed1e3ef95fe1275b56b4b26b5bfeb4) | [130/130](https://github.com/Celeritas7/writing_test/actions/runs/47602694572) |

The [retained binding continuation](OL-3C-GATE1-SOURCE-OPERATIONS.md#continuation--retained-actual-binding-and-candidate-delta) and [exact source delta](../tools/ol3c-gate1-exception-delta.json) preserve the prior source evidence and distinguish the fifteen unchanged direct spans from the two held historical operations. The source changes avoid a known-incompatible rating destination and a known-incompatible optional log dispatch. They do **not** establish final online persistence or complete hosted compatibility. Existing deployed applications and records have not been changed. Both companions and this coordination branch remain unmerged, with publishing guards unchanged. Overall Gate 1 remains HOLD.

## Reviewed Burmese public download exception

The [exact public vocabulary component](OL-3C-PUBLIC-VOCABULARY.md) composes with the existing view/sequence rollback renderer rather than creating an incompatible second policy for Burmese words. It preserves the legacy anonymous download URL and explicit reviewed field/row scope, withholds an entire reviewed source after row-content drift, and fails closed on a new column. The owner can still edit the original records. A future content release must be reviewed; private actual binding, combined recovery qualification and hosted acceptance remain HOLD. No live data or policies are included or changed.

## Complete Japanese vocabulary and marking reads

Two further companion source heads now supersede their historical pins for counted read preparation:

| Repository | Candidate | Exact fixture CI |
|---|---|---|
| Combined Japanese Goi [#1](https://github.com/Celeritas7/Combined_japanese_goi/pull/1) | [`fe686f8f4d87`](https://github.com/Celeritas7/Combined_japanese_goi/commit/fe686f8f4d874b9579a813e8e71a9e35668382ca) | [21/21](https://github.com/Celeritas7/Combined_japanese_goi/actions/runs/47604819840) |
| Japanese Study [#1](https://github.com/Celeritas7/Japanese_study_app/pull/1) | [`18086f41f233`](https://github.com/Celeritas7/Japanese_study_app/commit/18086f41f2330128917346d1d953216a68d531d4) | [25/25](https://github.com/Celeritas7/Japanese_study_app/actions/runs/47604806098) |

The single marking request could truncate the historical 3,753 markings; the revised readers require exact counts and preserve all returned owner-bound keys, including unmatched and explicit zero. The actual-source tests use 4,159 fictional vocabulary rows, 3,753 fictional marks, a lower page cap, malformed/partial pages and a late account change. The Japanese Study fixture initially supplied A's ID after switching to B and was corrected to model the requested owner; final exact-head tests passed. The [new source delta](../tools/ol3c-gate1-japanese-collection-delta.json) rebinds nine Japanese Study operations and three held GOI aliases to exact source evidence, including the multi-file/read helper contract. It retains the historical binding and the earlier exception delta. No current hosted count behavior or consistent database snapshot is proven.

The two pages' marking category labels are broadly corresponding, but their zero mutations differ: GOI retains an explicit zero by upsert while Japanese Study deletes the owner/key record for zero. That difference is not permission to combine records, drop zero values or activate the alternative profile. No actual semantic equivalence or owner mapping is declared. Gate 1 and coordinated publication remain HOLD.

The [retained object and GOI reconciliation preparation](OL-3C-GATE1-OBJECT-RECONCILIATION.md) consolidates historical operation-level findings by exact captured object, preserves all unreached catalog objects, and prepares private per-key multiset comparison without an automatic route or owner mapping. Actual retained-row execution and installation qualification remain HOLD.

## Separate public-media bytes from metadata listing

The Storage rehearsal now denies direct object metadata reads to both anonymous and nontrusted authenticated clients even in approved public-reference buckets. The old private Storage draft must be treated as historical, not an installable component. Public bucket flags, trusted owner access, original predicates and reviewed service-visible records remain unchanged in the fixture. Actual byte delivery and service/gateway compatibility remain held. No hosted change is made.
