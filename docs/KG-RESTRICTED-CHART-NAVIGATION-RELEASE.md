# Restricted Marathi Chart: lesson navigation

## Released and accepted — 7 December 2026 JST

[PR #205](https://github.com/Celeritas7/KG_chart_new/pull/205) merged at 21:09 JST on 7 December 2026 as `fa9f951f2d18415cad00116e9b83c2f53b8e557a`, after all 32 checks passed on its final head. The existing restricted operator then completed the live browser acceptance below. The candidate scope and validation record follow for traceability.

Pictures and both pronunciation voices are live following [PR #204](https://github.com/Celeritas7/KG_chart_new/pull/204). This next increment enables the existing `KG_OL2_ONLINE_PATH_ENABLED` controller so the learner can move through the four assigned Marathi lessons with **Previous lesson** and **Next lesson**. The original topic tabs remain available for direct selection.

The prepared navigation contract was included in the minimum online release allocation in [OL-2-ONLINE-RELEASE-REVIEW.md](OL-2-ONLINE-RELEASE-REVIEW.md) and implemented in [OL-2-P1-ASSIGNED-LEARNING-PATH.md](OL-2-P1-ASSIGNED-LEARNING-PATH.md). This release makes that existing navigation available alongside the completed Chart and media release.

## Learner behavior

- Before a lesson is selected, **Start first lesson** opens the first currently authorized lesson.
- **Previous lesson** and **Next lesson** follow the server's current assigned catalog order. Controls stop at the first and last lesson and are disabled while a lesson is loading.
- **Selected lesson N of 4** shows the current position. The learner can choose any assigned lesson directly.
- Moving to another lesson uses the existing exact topic-read controller, stops current audio and releases the previous picture and audio URLs.
- Navigation buttons have 44-pixel minimum touch targets and a visible keyboard focus indicator. Focus stays on the initiating control during a slow read and when it reaches the first or last lesson; unavailable actions leave the tab sequence and cannot send another lesson request.

The navigation is session-only. It writes no completion, rating, quiz attempt or preference and creates no earned locks, difficulty changes or progress history. Catalog changes, account transitions, stale responses, loss of access and offline transitions retain the existing verified-view invalidation behavior.

## Scope and permissions

The current trial remains Marathi-only with Animals, Colours, Food and Vegetables. This is a client navigation change: no learner profile, permission revision, guest grant, SQL, Edge deployment, Storage object or media registry entry changes. The guest retains exactly its existing **five reachable RPCs**, zero role memberships and zero direct data privileges. Every lesson still comes from the positively authorized catalog and the existing owner/revision-bound topic read.

Primary administrator access, the original legacy route, existing records and the offline edition retain their behavior. The designated learner remains inactive. Ratings, audio preferences, flags, quizzes and earned progression retain their existing disabled state.

## Verification

The 15 existing P1 browser scenarios retain their catalog-order, direct-selection, boundary, empty-scope, language, stale-result, revision, revocation, account, offline and media-cleanup coverage. Two additional 390-pixel and 1360-pixel cases exercise the exact released Chart/media/navigation combination: keyboard traversal, touch targets, focus during held reads and at boundaries, unavailable-action refusal and no automatic media requests. The media cleanup case now holds the next lesson response to prove that the previous picture and audio disappear immediately.

Twelve current-source checks and the hosted-check unit test now require exactly Chart, media and navigation to be enabled. Other feature assertions remain disabled. The shared fixture separately reconstructs its disabled cases and requires the Chart/media/navigation case to equal the released App apart from fictional transport. Historical source-pinned qualifications remain unchanged.

Local validation passed: 218 distinct shared media/feature browser scenarios (including all 17 navigation cases), 32 separate Chart browser scenarios, 13 scope checks, ten hosted-check unit tests, 108 offline tests, four generated-artifact tests, and all three edition builds. Independent review identified and closed the keyboard focus issue above. Final-commit CI and native browser acceptance belong to the pull request evidence.

### Live browser acceptance

After reloading the deployed app, the existing restricted operator saw only Marathi and the four assigned topics. **Start first lesson** opened Colours at position 1 of 4 with Previous unavailable. Next followed **Colours → Animals → Food → Vegetables**; at position 4 of 4, Next was unavailable. Previous returned to Food, direct selection opened Animals at position 2 of 4, and **Refresh access** retained Animals and the same four-topic scope.

In Animals, a Dog picture and male pronunciation loaded successfully; the audio used a private `blob:` URL with no media error. Navigating to Food removed the prior picture and audio elements. Acceptance required no preference, report, progress or account writes. Navigation is accepted in the live trial.

## Following work

Audio preferences and word flags are the next optional Chart capabilities. Their existing contracts need corresponding narrow guest access and hosted acceptance before release; they do not require a new feature grant. Expanded quizzes and ratings still depend on the separate OL-R2 historical-scope and OL-R3 feature-administration work described in the release review. Navigation does not grant or imply those capabilities.
