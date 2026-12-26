# P6E — Cards release preflight (installation held)

Predecessor: merged PR #214, main `3146c0ad6b40c483eade8fff90528f9d9d71600f`. All 25 reported pull-request workflows passed. The isolated P6D forward/inverse qualification is green.

## Hosted read-only review, 8 December 2026 JST

The Technical project was inspected with explicit READ ONLY transactions. No migration, DDL, learner assignment, source-data change, advisory lock, or application write RPC was executed. The first metadata query returned read_only=on and PostgreSQL 17.6, owner postgres, exactly nine reviewed reachable guest RPCs, zero guest memberships, zero direct accessible relations/columns/sequences and zero creatable non-system schemas. Chart, Cards and Word quiz catalog entries are active. Two ready active managed bindings have Chart-only grants; individual identities were not read. No other non-system routine or policy had a literal Cards feature reference or a whole-word Cards mention in the inspected expressions. This is not proof of absence of every dynamic dependency.

A second read-only transaction evaluated the full P6D forward overlay's predecessor checks (without either lock or the function replacement) and computed the exact prospective replacement body digests. It returned `P6E_READ_ONLY_PRECHECK_PASS`, read_only=on. The installed validator/lifecycle hashes are c3ada82207695ef84efe2e1e968a343d and 5d31c3ea02a6842ec309cb69e1f08106. The projected hashes are 16ce9e331da1ad88c52bfedb202c01a2 and e38ea8953cca83a63543743a22498bbe. The existing quiz-save body remains 830ecb4bb200b389484a0a94539cf147. These results are point-in-time evidence, not permission to install.

## Review package

Run `python3 tools/cards-release/preflight.py` to verify the exact P6D forward/inverse and the three currently false learner/administrator source gates. `--emit-preflight` prints a read-only SQL script derived from the pinned forward. No database connection, credentials, automatic deployment or execution is available through this script. It refuses modified inputs. Existing production code and the tested SQL overlays are byte-identical to the P6D predecessor. The new unit tests prove the generation boundaries and tamper refusal; the actual hosted read-only verification above already passed.

## One controlled release decision

After merge and successful checks, obtain explicit owner approval for the exact P6D forward/inverse on Technical. Re-run the complete preflight and stop if any current contract, owner/ACL, permission set or dependency differs. Separately rehearse the exact forward and inverse in one rollback-only transaction under the existing authorization lock; compare complete target function metadata, existing nine-RPC and ACL boundaries, retained grants and record preservation before/after. Abort on any mismatch. Do not run the old eight-RPC word quiz installer. Only following successful rehearsal and owner-approved installation, apply the exact forward via the platform migration mechanism, verify the two new digests and unchanged rights/records, then prepare a separately reviewed UI release that enables the existing three gates. Do not automatically assign Cards to any learner; preserve current permissions, original UI, administrator access and offline packs. Use already existing identities for acceptance; no new accounts, paid services or additional expenditure. Native browser and device acceptance remains pending.

The inverse is not an entitlement-cleanup operation. Do not run it while any managed binding retains Cards, including disabled, revoked or not-ready rows. Any required narrowing must use reviewed administration and explicit approval, not direct data manipulation. Keep the current controls available until required narrowing is confirmed.

Rena's individual access was not inspected during this phase. Basic Chart access is independent of Cards release.
