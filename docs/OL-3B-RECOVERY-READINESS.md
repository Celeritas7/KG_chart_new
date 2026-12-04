# OL-3B — Recovery readiness and zero-additional-cost installation assessment

**Checkpoint:** 4 December 2026 JST. **Decision:** preparation complete; installation remains NO-GO pending recovery evidence and explicit approval. This is a repository-only review, not a restore, deployment or production write.

## Reviewed candidate

- Merged preparation: PR #189, main `cd7ebdf20be3205295377e4a36810493f5ceedb6`.
- Fresh OL-3B read-only catalog assessment matched all reviewed original KG schema counts and fingerprints; no candidate objects were found. The separately recorded hosted gateway visibility limitation remains.
- Independently reconstructed all three review bundles in memory from the 12 exact SQL blobs in [the release manifest](OL-3B-REVIEW-MANIFEST.json), following the existing builders' assembly rules. All three SHA-256 digests matched the prior expected digests. The final 387,497-byte candidate has SHA-256 `455c2a370c06d185cb0fbd26b6c2981531b7b90da44fb13343ef1e890904f9bb`, one outer BEGIN/COMMIT pair, and no legacy-only constraint removal. This is independent source assembly verification, not a fresh execution of the Python builder or hosted SQL. Regenerate with the official pinned builder before any approved installation.
- The previously verified disposable late-failure rollback establishes transactional recovery for the tested fixture. It is not evidence that a committed production change can be undone by issuing ROLLBACK.

## Recovery source references

The deployed legacy Edge function source texts were compared read-only with exact repository revisions. Both files for each function matched at the following revisions:

| Legacy function | Recovery source revision | Source files |
| --- | --- | --- |
| kg-pronounce | KG `3a05d2722e8a38f5a4bd3e8f95953b23de9afb1c` | `index.ts`, `core.ts` |
| catalyst-sentence | Catalyst `a7d6dbc4cba5c91a4e93f7ab2844c75196bcea7b` | `index.ts`, `core.ts` |

The current KG default source does not match the existing legacy pronunciation package. Do not use it as a substitute for the historical recovery source. The original source-text matches do not establish byte-identical compiled packages, historical dependency resolution, secret recovery or proven hosted rollback. Before any approved deployment, privately retain exact deployed package/configuration evidence, recheck the live version/digest, and verify the recovery mechanism. Do not publish production package fingerprints or secret values. The new candidate still requires the explicit `ol3-entry.ts` entrypoints and dependencies listed in the manifest. Legacy rollback is not a safe option after restricted activation unless independently reviewed for the active permission model.

## Backup/recovery gate

Prior private local backup and selective restore evidence is useful but does not establish a fresh, complete recovery point. The current private backup file and its digest were not re-read in this phase; no assumption that Auth, Storage payloads, roles, grants, or every application can be recovered follows from a selective restore. No actual backup was created, copied or inspected for personal records in this phase.

The current project remains on the Free plan with no development branch. Supabase [Database Backups](https://supabase.com/docs/guides/platform/backups) recommends regular exports and off-site backups for free-tier projects; managed downloadable backups/PITR must not be assumed available. The documentation distinguishes database backups from Storage object bytes. No paid backup, new project, branch, upgrade or pause is proposed.

Before installation, obtain one privately retained recovery receipt covering:

1. **Freshness and scope:** explicitly authorized current database archive covering Technical's affected KG, shared dependency and relevant Auth schemas and privileges. Confirm project identity and backup timestamp, file size, SHA-256, successful archive inventory and included/excluded schemas. Preserve earlier backups separately. Do not upload database archives, Auth records or credentials to GitHub.
2. **Recoverability:** compatible isolated restore environment, no production connection, successful restore or documented supported equivalent, exact schema/grant/function/trigger comparison and necessary integrity checks, including affected Auth relationships and shared-app boundaries. No provider calls from restored data; avoid enabling production integrations in the restore environment. Record failures honestly. A readable archive or partial table restore is insufficient for claiming full recovery.
3. **Separate assets/config:** confirm prior Storage coverage, freshness and recoverability appropriate to the change; database dumps do not contain object bytes. Retain exact Edge source/configuration recovery evidence and owner-controlled access to required secrets without exposing secret values. Document exclusions, authority and practical recovery procedure for them.
4. **Rollback and data continuity:** choose a maintenance window; privately record the last known good state and a verified recovery point before writes. Before commit, stop on drift or any error and verify the transaction did not commit. After commit, first keep the candidate inactive, stop further changes, establish actual state, and use only a separately approved and rehearsed compatible recovery path. Do not overwrite the shared production database with a stale dump or destroy later writes. Do not delete managed history or revert to a legacy-only access path after managed activation.
5. **Cost and acceptance:** verify export/restore resource limits and available local disk space before execution. The use of existing Free infrastructure and existing local tools is a no-new-infrastructure-cost candidate, not a guarantee of zero egress or other usage charges. Stop if a paid dependency is required.

Backup receipts and sensitive recovery details belong in the owner's private records. Public documentation should retain only non-sensitive decision/status information.

## Proposed bounded route

The original separate hosted acceptance gate is still open. A zero-additional-cost route is feasible in principle: use the existing Technical project, retain all existing legacy functionality, install only the source-pinned inactive candidate in a single transaction after the above backup gate and fresh execution-time preflight, then perform separately approved inactive compatibility checks and explicit Edge deployments. This changes the original acceptance order and exposes a shared production project to installation risk; it is not a replacement for real hosted testing. Positive managed enrollment cannot be accepted while the backend is inactive. A later approved minimal controlled canary must verify hosted authorization and physical devices before friend access. Do not use the ordinary legacy allowlist to bypass this gate.

This review authorizes none of those actions. Next concrete gate is fresh private backup/recovery evidence, preferably completed in one bounded session using existing tools; reuse a newer verified archive if already available. Obtain separate approval for backup acquisition, isolated restore, alternative hosted ordering, installation, Edge deployment and activation as applicable. If a safe no-cost recovery route cannot be established, remain NO-GO. No new functional source changes, SQL execution, data export, account changes, project changes or deployments occurred in this phase. General_apps, Catalyst source, PR #46 and draft #74 remain untouched.
