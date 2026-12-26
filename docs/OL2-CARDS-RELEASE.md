# P6G — Release the prepared Cards interface and permission controls

Predecessor: merged PR #215, main `ae62b5a17a9c3c7cbc9ee3f76a39b801d37d2292`. PR #214 passed all 25 reported workflows; PR #215 passed all 25 reported workflows.

## Installed backend proof (8 December 2026 JST)

Owner-approved P6F installed the exact reviewed P6D forward under the existing authorization gate after the forward/inverse rollback rehearsal. The 42-table preservation fingerprints and catalog comparisons passed. Migration `20261208111142_kg_chart_restricted_cards_p6f` was recorded and independently verified. No role grants, account, learner assignment or history rows were changed. Security-advisory category counts were unchanged, not zero.

Fresh P6G read-only inspection confirmed validator MD5 `16ce9e331da1ad88c52bfedb202c01a2`, lifecycle projection MD5 `e38ea8953cca83a63543743a22498bbe`, unchanged quiz body MD5 `830ecb4bb200b389484a0a94539cf147`, nine guest RPCs, three active catalog entries, two active managed learners and zero Cards assignments. No identity-specific inspection or write took place.

## Source release

Flip only the three reviewed Cards constants in the canonical learner source and the two administrator controllers. The exact P6E pinned-input verifier accepts the released variant only if reverting each single true constant reproduces the original pinned bytes; the SQL overlay pins remain unchanged. No other production code, admission rule, administrator shell, storage, Edge function, offline runtime or study record mutation is introduced. The offline and unified build now include the byte-identical practice module as a shell code asset, not a learner data pack. The existing `!window.KGOffline` route guard and disabled restricted-offline gate stay unchanged.

Keep old gate-off tests as explicit fixture substitutions. Enabled Cards cases use actual released controller/source, with fictional Auth/RPC transport only. Test actual Chart-only denial, both directions, combined Cards and Word quiz, navigation, account changes, grant removal and disconnect/reconnect. Run the existing administrator and learner regression suites. Build all three editions and verify the module matches byte-for-byte and both PWA shell manifests include its hash.

## Release hold and acceptance

No learner receives Cards automatically. New enrollment stays Chart-only. After CI and merge, verify the exact deployed online release and normal existing UI. The owner may separately approve a temporary Cards assignment to an already existing restricted trial identity and test both directions, assigned lesson boundaries, tab switching, disconnection, refresh and revocation. Restore the original grant set through the existing reviewed administrator flow. Do not enable a new account or grant Cards to the friend automatically. No additional paid services. Restricted Cards remains session-only (no persistent ratings or progress), and restricted offline practice remains unavailable. Actual hosted and physical-device acceptance is not yet complete.

Before withdrawal, explicitly narrow any Cards-bearing managed grants using the reviewed administration controls. Only then may a reviewed UI withdrawal and separately authorized backend inverse proceed; never use the inverse to erase a retained grant. The older word-quiz overlay is not re-run.

Historical P6E `--emit-preflight` is only for its inactive predecessor. On this release, run `python3 tools/cards-release/preflight.py --released` to verify exact source bytes, not to inspect the installed database.
