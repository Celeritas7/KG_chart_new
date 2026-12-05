# OL-3C source and catalog dependency readiness

This is a repository-only component of the existing consolidated OL-3C correction. It does not install a boundary, authorize a deployment, assign an identity or classify content. Every report has `status: HOLD` and `installation_authorized: false`, including a report whose bounded catalog checks are clear. Both owner decisions remain independently unmet: private identities/legacy ownership, and deliberately public content/media.

## The gap this checks

The [ordinary-table rehearsal](OL-3C-SCOPED-TABLE-CORRECTION.md) pins table fingerprints and preserves existing grants, but its source/dependency evidence is prose. The [existing private inventory](../tools/ol3c-shared-access-inventory.sql) records relation grants, view links, owned-sequence links and exact routine signatures separately. A correct direct-table grant does not establish that a returned mutation row, nested view or embedded read still works.

`tools/ol3c-dependency-readiness.py` connects an explicitly reviewed client-operation contract to that unchanged inventory format. It checks the exact source and catalog bindings, derives a bounded dependency list, compares the recorded authenticated grants with the operation's needs, and reports missing scope or unsupported surfaces. It does not issue SQL, contact a database/API, fetch source, read records, modify an application or propose grants. The existing inventory SQL, trust candidate and scoped-table renderer are unchanged.

The [bound table proposal and recovery rehearsal](OL-3C-BOUND-TABLE-REHEARSAL.md) adds a separate caller of this checker for the supported ordinary-table subset. It reruns the checks from raw inputs, requires exact source-reached table scope, binds the full input digests and passes the result to the unchanged rollback-only renderer. It also rechecks required privileges under the generated table locks. Cached reports cannot substitute for that review. This connection preserves the checker's overall `HOLD` and independent owner decisions; it does not make unsupported dependencies installable.

### Reviewed source shapes motivating the fixtures

These are observations from public source at the exact reviewed candidate commits. They are not hosted catalog findings or classification decisions.

| Source | Observed contract | Fictional regression shape |
| --- | --- | --- |
| [Commonplace `technical-state.mjs` at `480ec579d973039f7bf1a0eda0fd7fcfe3ca5505`](https://github.com/Celeritas7/Commonplace/blob/480ec579d973039f7bf1a0eda0fd7fcfe3ca5505/Mechanical/Brown_507_Movements/technical-state.mjs) | The state save sends a preserved row with `POST` and `resolution=merge-duplicates,return=representation`, after a read comparison. Saved metadata is retained for the next comparison. No new `user_id` is invented. | Upsert needs recorded `INSERT`, `UPDATE` and `SELECT`; the dynamically preserved payload cannot establish a complete column/default contract. |
| [Japanese Grammar `index.html` at `707eca89dab7cf177cb19170615e2a5cf2200b1c`](https://github.com/Celeritas7/Japanese_grammer_app/blob/707eca89dab7cf177cb19170615e2a5cf2200b1c/index.html) | `useQuizResults` inserts `user_id`, `quiz_mode`, `group_id`, `total_questions`, `correct_answers` and `answers`, then requests `.select().single()`. It does not supply the result row's `id`. | Insert acknowledgement needs recorded `SELECT` as well as `INSERT`. If a fictional catalog gives an omitted column an owned sequence, that dependency must be reviewed. The real column/default/sequence shape is not inferred. |
| Same Japanese Grammar source | `useGrammarPoints` selects `*, japanese_grammer_groups(label, id)` from the points relation. | The explicitly embedded read needs its own relation scope and `SELECT`; the inventory does not prove the join/foreign-key contract. |

`tools/tests/fixtures/ol3c-dependency-client.mjs` contains small fictional equivalents, plus fictional nested-view and routine callers for catalog counterexamples. The checker reads these fixture bytes without importing or executing them. No real catalog, policy expression, application row, identity, bucket list or recovery receipt is added to this repository.

## Binding a private review

The checker requires the inventory JSON and a version-1 `dependency-review-only` contract. It cannot accept a prose assertion in place of a binding, and it rejects extra approval/install fields.

| Contract field | Required meaning |
| --- | --- |
| `inventory_sha256` | SHA-256 of the entire parsed inventory, serialized with sorted keys, UTF-8, no insignificant spaces and no nonfinite numbers. Formatting/key order alone does not change it. Every value, including the capture time and out-of-scope metadata, is bound. A fresh or changed capture requires a new review. |
| `sources` | Unique source ID, exact GitHub repository, full 40-character commit, and explicit relative file paths with SHA-256 hashes. The supplied local checkout's root, `origin`, `HEAD`, committed blobs and current file bytes must match. Symlink paths are refused. No network operation occurs. |
| `operations` | Unique operation ID, bound source/file, hashed inclusive source-line span, exact target, operation kind, whether a mutation returns a representation, written columns or `null`, and explicit embedded-read targets. Target/column/embed identifiers must occur in the bound span. |
| `review_scope` | Exact relation targets and, when applicable, exact routine signatures reviewed for this proposal. Dependencies missing from this set are reported; they are never silently added to the proposed scope. Entries not reached by a source contract are also reported. |

A relation target has `kind: relation`, `schema` and `name`. A routine target has `kind: routine`, `schema`, `name` and `args`, matching the inventory's `pg_get_function_identity_arguments` value exactly. An unknown signature may be represented by `args: null`; it produces a hold rather than choosing an overload. Supported relation operations are `select`, `insert`, `update`, `delete` and merge-style `upsert`; a routine uses `call`. `representation` is a boolean. `write_columns` is an explicit complete list for a fixed payload, `[]` for reads/routine calls, or `null` for a payload whose full columns are unresolved. The last case stays held for column/default review.

Source bindings establish which bytes were reviewed. The lexical anchors are not a JavaScript/SQL interpreter and do not prove that a manually described operation is complete, that its row owner is correct or that every runtime path is covered. The reviewer must verify the operation description against those exact bytes, including definitions outside the immediate call when aliases or payload builders are involved. The tool does not infer classification from names or infer a SQL argument type from a JavaScript argument name.

Source Git reads disable local replacement objects, so a named commit cannot silently resolve through `refs/replace` to different bytes. They also override `GIT_ALLOW_PROTOCOL` with an empty allowlist, using the [Git 2.43 protocol restriction contract](https://git-scm.com/docs/git/2.43.0), to deny every Git transport. A missing promisor object is rejected locally; the checker cannot lazy-fetch source or inherit a caller's permissive protocol setting. No newer Git option, network access or dependency installation is required for these checks.

Identifier support is deliberately restricted to ordinary lowercase PostgreSQL identifiers. Unsupported/ambiguous input is rejected. Duplicate JSON keys, duplicate catalog objects/grant roles and duplicate scope entries are rejected before producing a report.

Private use after a separately authorized capture and source review:

```sh
python3 tools/ol3c-dependency-readiness.py fingerprint --inventory /private-review/inventory.json
python3 tools/ol3c-dependency-readiness.py check \
  --inventory /private-review/inventory.json \
  --contracts /private-review/contracts.json \
  --source-root reviewed_app=/local-reviewed-checkout \
  --output /private-review/dependency-report.json
```

Repeat `--source-root` for multiple explicitly bound sources. The source IDs and checkout set must match the manifest exactly. This command is not permission to obtain a new hosted capture. No hosted capture was performed for this preparation.

The report must be written outside a Git worktree. Creation uses mode `0600` and refuses an existing file or symlink; the tool never overwrites a private review artifact. Ordinary `check` output contains only a fixed review label, aggregate counts and `authorization=HOLD`. Input failures do not print paths, object names, source contents, SQL, policy expressions or parser/Git exception text. The fingerprint command emits a private inventory digest; do not copy a real digest or report into a public PR or CI log.

Exit code `0` means the bounded checks found no catalog issue. Code `2` means a report was written with concrete findings. Code `1` means input binding/format or private output creation failed. **None of these exit codes grants installation or admission permission.**

## Checks and retained limits

| Surface | Bounded check | Required hold |
| --- | --- | --- |
| Ordinary relation | Exact presence, schema usage, recorded authenticated table privileges, RLS enabled flag and column-ACL presence. Returned inserts require `SELECT`; merge upserts require `INSERT`, `UPDATE` and `SELECT`. Filtered update/delete contracts conservatively include `SELECT`. | Exact policy expressions and row compatibility are not evaluated. Column ACLs, defaults, constraints and triggers require separate review. A missing table grant is reported as not captured; a column grant may need a narrower independent analysis. |
| Embedded relation read | Explicit source target is reached and checked for `SELECT`, even when absent from the root relation's catalog links. | Join, relationship naming, foreign-key shape and PostgREST contract are not captured by the inventory. |
| View/materialized view | Recursively traverses the captured relation dependencies, including nested views; detects cycles, missing/cross-schema metadata and absent review scope. Checks recorded underlying read privileges for invoker-view compatibility. | View-owner context, materialized delivery and all mutations through views stay held. Even an invoker view stays held for unrecorded routine dependencies; an empty dependency list is not evidence of a harmless constant view. |
| Owned sequence for an inserted/upserted omitted column | Includes recorded `a`/`i` ownership links in the required review scope. Unknown full payload columns retain all potentially consumed owned-sequence links. | Ownership is not a captured column/default contract. Serial and identity behavior must be rehearsed separately. The checker neither proposes sequence grants nor assumes that an identity sequence needs the same grants as a serial default. |
| Routine | Exact signature and definition-bearing inventory binding; recorded authenticated `EXECUTE`. Does not select an overload from a name alone. | No body text, dynamic SQL, privileged dispatch, service dependencies or before-dispatch guard is proved. Exact execution grants never clear this hold. |
| Other paths | Entire inventory remains bound, including memberships, default grants, publications and Storage metadata. | No complete inherited-role, future-object, internal-service, Storage-byte, gateway, Realtime, GraphQL, Auth-hook or Edge analysis is claimed. These remain explicit report-level holds. |

The grant requirements follow PostgreSQL 17's documented [INSERT/ON CONFLICT/RETURNING rules](https://www.postgresql.org/docs/17/sql-insert.html), [UPDATE](https://www.postgresql.org/docs/17/sql-update.html), [DELETE](https://www.postgresql.org/docs/17/sql-delete.html), and [security-invoker view behavior](https://www.postgresql.org/docs/17/sql-createview.html). The existing table renderer supplies a separate drift/rollback rehearsal; this checker does not replace it. Neither component claims hosted compatibility from a local pass.

## Isolated validation and workflow integration

```sh
python3 tools/tests/ol3c-dependency-readiness.test.py
```

The 23 standard-library tests construct fictional catalog JSON and a disposable local Git repository containing only the fictional client. They cover returned-row privilege loss; merge-upsert requirements; exact source/commit/repository/span/file binding; whole-inventory drift; nested/cyclic/cross-schema view dependencies; embedded reads; serial/identity holds; exact routine overloads and missing `EXECUTE`; RLS/column-ACL/schema holds; duplicate/malformed input; unchanged scope; independent owner holds; private file permissions, no overwrite and repository-output rejection; redacted CLI results and malformed argument handling; retained normal help; replacement-object substitution; and missing-promisor rejection without remote-helper dispatch. The latter uses only a controlled local helper as its counterexample, with all network/file protocols denied. Tests make no database, Auth, provider or other network request and need no new package installation.

The existing exact-head, read-only `kg-ol3c-verified-client.yml` workflow runs this command alongside the canonical transport and isolated trust tests, with path filters for the new tool, test, fixture and this document. CI runs only the fictional inputs; it must never receive a real inventory, source-owner mapping or private report as an artifact.

This closes the mechanical link between reviewed client operations and the dependencies visible in the existing inventory. The bound-table continuation connects the supported subset to exact local SQL and interrupted-rehearsal recovery. Private owner decisions, the complete guarded server proposal, unmodeled dependencies, original-owner/client compatibility and separately authorized hosted acceptance remain open before any installation or deployment.
