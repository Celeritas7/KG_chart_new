# Restricted Marathi Chart: saved audio settings and word reports

## Release candidate — 7 December 2026 JST

The preceding navigation release is merged and accepted in the live trial; see [the navigation checkpoint](KG-RESTRICTED-CHART-NAVIGATION-RELEASE.md). This increment enables the existing audio-preference and word-report controllers alongside Chart, protected media and lesson navigation.

The candidate keeps the existing restricted operator, Marathi language and four lessons: Colours, Animals, Food and Vegetables. The designated learner remains inactive. It introduces no accounts, projects, paid services, vocabulary changes or media uploads.

## Learner behavior

### Saved audio settings

The learner chooses a preferred **Male** or **Female** voice and whether to **Mute pronunciation**, then explicitly selects **Save audio preferences**. Confirmed settings apply across lessons and survive refresh. Changing a draft does not alter playback before the save is confirmed. The main pronunciation action uses the saved voice; the other-voice action remains available when sound is on. No setting change automatically starts audio, and pictures remain available while muted.

The controller reads the existing account preference record and saves with its record version and the current permission revision. A stale version requires a fresh read; the client does not silently overwrite another save. An uncertain result offers **Retry audio preference save** for the same event or **Reload saved settings**. Pronunciation stays paused while a preference read or save is unresolved.

### Reports on assigned words

**Report a problem** opens a form on the selected word, with a reason, optional notes and an optional pronunciation suggestion. **Submit report** sends that word through the installed report contract. The successful state says **Report received. Thank you.** Changing lessons clears an unsent draft.

The form captures the pronunciation actually displayed when the report opens. Marathi can display generated romanisation, so reading only the stored `devanagari` column captured the wrong evidence. The card now computes its visible hint once, passes that exact hint to the report editor, and retains it in the immutable request. A later converter render cannot change an open report or its retry. A hint suppressed from the card is stored as `null`. The existing database field remains `shown_devanagari` for compatibility; its report value describes what the learner saw. The administrator already displays it as **Shown when flagged**, without assuming a script.

If the response is lost or malformed, the learner can retry the original report with the same event and report IDs. Closing an uncertain report ends the retry and does not delete a report the server may already have received. Permission or account changes retain the existing invalidation checks. Reports provide no learner history view or moderation action.

### Phone and keyboard use

Preference and report controls have 44-pixel minimum targets. Opening a report expands that word card across the two-column grid so its fields fit a phone screen. Action buttons have visible keyboard focus; fields follow a tested tab order and the report can be submitted from the keyboard.

## Narrow server access

The installed contracts already implement these capabilities. The new [access SQL](../sql/kg-chart-restricted-study-access.sql) grants the existing restricted guest exactly three additional executable functions:

| Existing function | Use in this release |
| --- | --- |
| `kg_chart_ol1b_progress_state(bigint,text,text,uuid)` | Read this account's audio preference value and record version. |
| `kg_chart_ol1b_save_progress(bigint,uuid,bigint,text,text,uuid,jsonb)` | Save an explicit voice/mute change using the existing version and event receipt. |
| `kg_chart_ol1b_submit_flags(bigint,uuid,jsonb)` | Submit a report about currently assigned vocabulary. |

The guest moves from **five to eight reachable RPCs**. It retains zero role memberships, zero direct table/column/sequence access and no schema-create capability. Existing authenticated-role permissions and administrator access are preserved. The SQL pins the installed function bodies, execution attributes, authorization helpers, history guards and Chart-only grant validator before changing the ACLs. It preserves the installed PT409 conflict mapping; historical installers and overlays must not be rerun.

These are the existing generic progress endpoints. Their rating branch additionally requires the `progress` feature; all currently active managed profiles and the installed grant validator are Chart-only. Completion, typing-best and other record kinds are rejected by these endpoints. Any future expansion of feature administration must review this existing reachability before introducing new feature grants. This release enables no ratings or quizzes.

The report **UI submits one current word**. The existing backend contract accepts **1–100 report records per event**, with its existing field limits and per-record authorization. It rejects unassigned vocabulary and other users' state. Sentence and colour-phrase report branches require features absent from this trial. The UI limits notes to 2,000 characters and suggestions to 1,000; those UI limits are not represented as stricter backend guarantees.

The inverse [withdrawal SQL](../sql/kg-chart-restricted-study-access-rollback.sql) removes only the three guest EXECUTE additions and verifies the original five-RPC boundary. It preserves preference values, reports, version records and immutable receipts. Client withdrawal means returning the two new source gates to false; existing Chart, media and navigation remain enabled.

## Hosted preflight

Read-only checks on 7 December 2026 found the existing five-RPC boundary intact. The existing restricted operator remains at permission revision 2 with only `chart`, Marathi and the four approved topics. There is one active ready managed profile and none outside the Chart-only premise. The designated learner remains an unbound designation with no Auth or managed-learner row; the primary administrator remains allowlisted.

The three installed RPC bodies match the intended PT409 contracts and are owned by `postgres`, SECURITY DEFINER, with `search_path=pg_catalog`. Preference/report tables retain RLS and their write gates; private versions, write intents and receipts have no API table access. Their history and receipt-immutability triggers are enabled. The helper metadata was separately reviewed against the installed definitions.

### Applied backend checkpoint — 21:42 JST

The actual PostgreSQL 17 qualification passed on candidate `a181bb146e765e33093a279c5ae29ec5b648fc99`. The same forward and inverse SQL then passed against the installed backend inside a transaction that rolled back. A separate read confirmed that the rehearsal left the original five reachable RPCs intact.

At 21:42 JST on 7 December 2026, the reviewed forward grant was applied once. An independent read of the committed state confirmed **eight reachable RPCs, zero role memberships, zero creatable schemas, and zero direct table/column/sequence privileges**. The SQL changed only the three guest EXECUTE entries; it replaced no function, profile, account or record. The existing authenticated helper permissions remain intact.

The applied forward file's SHA-256 is `3e42d1ee0c630e6b0baa31afb2e7eceb7f7bd2932efb799b7d657f9c1000cc9f`. Its tested inverse is `6c86deb5870c764215f904aa7c449b6440ce9f492872c87ad989dcca12050941`. The forward preflight expects five RPCs and must not be rerun on the completed eight-RPC state. The inverse preserves all saved values and history.

### Merged and accepted in the existing live trial — 7 December 2026 JST

[PR206](https://github.com/Celeritas7/KG_chart_new/pull/206) merged at 22:00 JST as `a3f56c2c9e5bf96153fe66abca7aec3384b955bc`. All 42 checks passed on its final head `9e82739a254da8f73dc8211417ef661c1522fb1a`.

The deployed application passed an actual save/reload check using the existing restricted operator. The original saved value was Female voice with sound on. An explicit save to Male voice and muted survived a full reload; both pronunciation buttons were disabled and the salad picture still loaded. The original Female/sound-on value was then explicitly restored, and another reload retained it without creating an audio element. Explicit preferred-voice playback reached ready state 4 with no media error using its private Blob. This checkpoint does not add a new claim about alternate Male playback readiness; both voices were independently covered by the preceding media release.

The Food lesson showed the already-held missing sausage picture. One real `missing_image` report was submitted for that observed problem, with notes `Picture unavailable for sausage in the Marathi Food lesson (verified 7 December 2026).` The visible pronunciation was `sosej`. The UI confirmed receipt, and a read-only backend query confirmed exactly one matching open report with that exact captured pronunciation. The two preference saves and report receipt remain in the existing record history.

The same Marathi language and four lessons remained assigned. No learner account, feature assignment, lesson content or media source changed during acceptance. The designated learner remains inactive.

## Verification

The browser qualification uses the actual App and isolated fictional Auth/RPC/media responses. The combined fixture is asserted equal to the released App apart from its fictional transport, with exactly Chart, media, navigation, audio preferences and reports enabled. Separate reader-only and feature-off cases normalize the optional flags explicitly so they keep exercising their original boundaries.

The new regression cases cover generated Marathi romanisation captured at editor open, a later changed converter result, exact retry after a lost acknowledgement, and a duplicate hint that is not shown. Combined 390-pixel and 1,360-pixel scenarios cover preference persistence, both voices, mute and unmute, no autoplay, pictures while muted, report submission, keyboard order, touch targets, editor width, navigation cleanup and absence of rating/quiz controls or writes.

The database qualification runs PostgreSQL 17 in a disposable network-isolated container. It installs the historical baseline only in that fictional database, then exercises the existing RPCs as the actual guest role, the three-grant increment and its withdrawal. It covers own preference saves and immutable replay, stale/conflicting writes, unsupported progress kinds, assigned and denied report scope, retained administrator resolution, preservation of unrelated preference fields, and exact permission restoration. Hosted data is not copied into the fixture.

The release workflow separately runs this database qualification and the combined browser cases. Existing preference, report, media, navigation, rating and quiz workflows continue to exercise their individual contracts. Historical offline workflows retain their tests and default-off assertions. Their release-specific scope check requires the exact reviewed file set, both hash-pinned SQL additions, unchanged application source outside the OL2 section, and unchanged shared JavaScript, offline and Edge sources. Other release bases retain their historical scope checks.

Local validation and final commit CI are recorded in the PR so this document does not substitute for successful execution evidence.
