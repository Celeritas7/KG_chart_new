# OL-3C consolidated application compatibility preparation

Prepared 2026-12-05 (Asia/Tokyo), following merged [PR #195](https://github.com/Celeritas7/KG_chart_new/pull/195) at `a69f3456f182bfb2af5f3a7f995386840ef252aa`.

## Authorization and result

The owner authorized targeted repository-only preparation for applications using Technical, with implementation and automated tests combined. The resulting candidates remain draft PRs. Existing deployed access and hosted records have not been changed. There was no production mutation, deployment, account enrollment, activation, General_apps change, provider dispatch or additional expenditure. No private identity list, real application records, production catalog output or secret credentials are published here.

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
| Japanese Study Advanced | [Japanese_study_app_advanced #3](https://github.com/Celeritas7/Japanese_study_app_advanced/pull/3) | Verified existing SDK and five entrypoints; scoped learning writes, durable unresolved receipts, retained original-owner in-memory ink/forms and explicit holds for unsupported editor mutations. Held draft snapshots have no recovery UI yet. |
| Japanese Study | [Japanese_study_app #1](https://github.com/Celeritas7/Japanese_study_app/pull/1) | Complete paginated loads, owner-bound immutable mutation intents, original-owner in-memory canvas/results restore and newer-draft protection. Historical HTML copies remain separate coverage dependencies. |
| Combined Japanese Goi | [Combined_japanese_goi #1](https://github.com/Celeritas7/Combined_japanese_goi/pull/1) | Verified vocabulary/marking loads and acknowledged marking writes; immutable uncertain intents survive concurrent tabs. Historical Scrap gitlinks are preserved. |
| Chinese Study Simple | [Chinese_study_app_simple #2](https://github.com/Celeritas7/Chinese_study_app_simple/pull/2) | Verified scoped source/rating access, semantic save confirmation, retained original-owner handwriting across navigation and account changes, and separate unattributed local-sample export. |
| Japanese Grammar | [Japanese_grammer_app #1](https://github.com/Celeritas7/Japanese_grammer_app/pull/1) | Existing password sign-in with verified operation scopes, retained quiz/checkpoint work and confirmation before saved-result presentation. |
| Burmese Consonant Study Advanced | [Burmese_consonent_study_app_advanced #1](https://github.com/Celeritas7/Burmese_consonent_study_app_advanced/pull/1) | Real React callers use a verified controller, retained row/attempt metadata, per-writer ink and readback-only uncertain-save reconciliation. Normal build remains blocked by a missing original language dataset. |

Each candidate and its application document identify the source baseline, actual imported entrypoints, exact observed tables/views/RPCs, original payload/owner contracts, local tests and unresolved dependencies. A caller inventory is not a production schema inventory or a content classification.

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
| Japanese Study Advanced | [`0978877ef2bd`](https://github.com/Celeritas7/Japanese_study_app_advanced/commit/0978877ef2bd4e25a69069af05a17a4e0877a85b) | 43 tests; 36 reachable modules and four inline scripts parsed | [Passed](https://github.com/Celeritas7/Japanese_study_app_advanced/actions/runs/47414889604) |
| Japanese Study | [`f736ab5f5ae2`](https://github.com/Celeritas7/Japanese_study_app/commit/f736ab5f5ae2de5b7e5d767d91c5cbb29b50d258) | 22 tests, including actual canvas/state continuations | [Passed](https://github.com/Celeritas7/Japanese_study_app/actions/runs/47412363792) |
| Combined Japanese Goi | [`a7442df817dd`](https://github.com/Celeritas7/Combined_japanese_goi/commit/a7442df817dde8fd56e7223be716e315b844b189) | 12 tests, including original-owner and concurrent-intent retention | [Passed](https://github.com/Celeritas7/Combined_japanese_goi/actions/runs/47412352453) |
| Chinese Study Simple | [`7c02564bedca`](https://github.com/Celeritas7/Chinese_study_app_simple/commit/7c02564bedca02b91f69977c0a70482b4b1d4877) | 30 tests; full inline Babel compile and actual rating/canvas callbacks | [Passed](https://github.com/Celeritas7/Chinese_study_app_simple/actions/runs/47414587327) |
| Japanese Grammar | [`707eca89dab7`](https://github.com/Celeritas7/Japanese_grammer_app/commit/707eca89dab7cf177cb19170615e2a5cf2200b1c) | 30 tests; full inline Babel compile and actual quiz/card hooks | [Passed](https://github.com/Celeritas7/Japanese_grammer_app/actions/runs/47412481803) |
| Burmese Consonant Study Advanced | [`941de4c67e8d`](https://github.com/Celeritas7/Burmese_consonent_study_app_advanced/commit/941de4c67e8d0f72cda71f2fd04b32cd8fff1163) | 37 tests; actual React browser fixture with fictional test-only dataset | [Passed](https://github.com/Celeritas7/Burmese_consonent_study_app_advanced/actions/runs/47412048474) |

The canonical KG transport adapter also passes its 17 local tests. The KG PR workflow repeats those tests and runs the existing source-shaped trust/registry SQL fixtures in an isolated PostgreSQL container with networking disabled. Those SQL fixtures exercise registry and trust revocation; the transport fixtures alone do not establish server authorization or hosted revocation.

Tests use fictional Auth, records and transport. Actual-source fixtures execute the changed application/controller code; SDK tests exercise installed pinned versions with final transport intercepted; selected browser fixtures exercise the real page/React callers with all external requests intercepted. A browser fixture using a fictional missing dataset is explicitly not a reproducible production build.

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
3. Complete the exact private dependency correction using the existing inventory: tables/column ACLs and original policies; invoker/definer/materialized views and dependencies; exact routine signatures/privileged dispatch; sequences; inherited/default grants; Storage visibility and byte-delivery transition; gateway/Realtime/GraphQL/Edge and reviewed service paths. Retain reviewed original access and rollback evidence. No generic all-table migration is added by this PR.
4. Resolve concrete source/build holds: the missing original Burmese consonant dataset and host/base path; Japanese advanced editor mutation holds; any still-active historical/downloaded clients; callback/provider configuration; uncertainty that needs original-owner reconciliation. Rehearse the exact clients and server proposal together with existing-owner compatibility before separate production approval.
5. Only after separately approved boundary installation, perform the already planned bounded hosted acceptance: actual Auth/session/logout/rotation, old-client and raw-API denials, signed-out paths, cross-app isolation, consented identities, lifecycle and Android/iPad/offline-update checks. Nothing in these repository tests opens the canary, KG grants or ordinary friend admission.

After that acceptance succeeds, **activation and first friend enrollment remain the separate final owner decision**. There is no deployment, installation or enrollment request hidden in approval of these draft source candidates.

## Publication controls

Each candidate branch has only its own Vercel Git deployment disabled and publication commits carry the Cloudflare Pages skip prefix. Existing main-branch deployment behavior is not modified by those exact-branch entries. GitHub workflows are read-only, test-only and check the proposed commit. No application deployment or manual provider action was invoked. Keep all PRs in draft for the coordinated review; a later merge/publish needs the separate authorization and completed acceptance above.
