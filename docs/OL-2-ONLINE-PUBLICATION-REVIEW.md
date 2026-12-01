# OL-2 — Online learner publication review (first bounded slice)

Reviewed base: `846a49f069182fdcb35129ad08a34a6c15c0cf14` (merged OL-1B PR #156).
The five merged-main checks, including the previously running build-and-test, passed.

**No publication or activation.** The existing User Permissions screen and U2
draft editor remain unchanged when `KG_OL2_ONLINE_REVIEW_ENABLED = false`.
With that gate enabled only in an isolated browser fixture, an additional
administrator entry prepares an explicit existing-operator review.

- Select an existing allowlisted operator; enter their exact independently
  obtained Auth UID and an external ownership-review reference. No identity
  inference, new account, Auth roster query, automatic adoption, or live grant.
- Choose active languages and explicit globally non-hidden translated topics.
  This preparation does not calculate private-lesson exclusions or effective access. A separate
  chart-only proposal is deliberately conservative. It is not a claim that chart
  controls or media are release-ready. No quiz, typing, colour, pronunciation,
  admin reset, progress, rating or offline feature grant controls are introduced.
- The sole RPC is the existing OL-1B `kg_chart_ol1b_review_learner`; no mutation
  endpoint is called or exposed. Verify the authenticated admin UID before showing the new selector and before
  and after the review, clear the projected catalog on auth changes, and rely
  on the backend verified-admin check for the RPC, and validate exact target,
  confirmation, safe revision/floor and manifest digests. A digest is not
  ownership proof; the reference is administrator-entered, not verified.
- Changing target, inputs, navigating, closing, auth changes and offline events
  invalidate the temporary result. A stale reply cannot repopulate the review.
  No persistence, export, auto-request, fallback or acknowledgement. The server
  manifest is conservative and may become stale after any history/source edit.
- The original OL-1B database CHECK and assembled candidate are unchanged. This
  PR is independent of any hosted installation. The review RPC acquires the
  existing exclusive gate as implemented in OL-1B; it cannot publish grants.

The next OL-2 work should complete the production-compatible learner chart
read path (including private lesson visibility compatibility, media and safe
UI controls), explicit publication/replacement/lifecycle integration and the
selected supported save paths in separately reviewed increments. Do not infer
that every chart control is safe from this preparation. Managed timed/colour,
typing-best, pronunciation, trusted completion/unlock evidence and managed admin
reset/unlock remain held; core reported quiz history is not progression evidence.
Sentences still have no reviewed topic mapping; no new mapping is assumed.
OL-3 remains real Auth/PostgREST/Edge/Storage and hosted compatibility,
separately approved installation and controlled activation in Technical, not
General_apps. Assess impact of narrowed service_role grants on other Technical
applications. Existing downloaded data and public media are not made confidential.

## Broader unfinished work retained
F2E3/F2E4 offline queue/reconciliation/recovery (retain original event IDs,
payloads, revisions, receipts and provenance; no fabricated acknowledgement);
U4B2B-3E/F6 visible historical progress across revoke/regrant; U4B2B-3F combined
migration/schema/application regression and rollback; Review 4; Batch 5 /
U4B2C-1–3 actual restricted JWT/PostgREST/API/RPC, Storage/Edge and no public
fallback; Review 5; Batch 6 / U4B2D-1–3 release preparation, hosted/physical
acceptance, separately authorized activation and learner acceptance. Exact
older subphase allocation must be revalidated; these are not all prerequisites
for the online-only OL-2 work. F4 and earlier completed scopes stay completed.
No existing app history, SQL, Edge, offline runtime, storage, packs, bookmarks,
outbox, prior tests or workflows are changed. PR #46 and draft #74 untouched.

## Verification
New exact-head scope, pure interface and actual admin HTML browser tests with
fictional Auth and RPC in a network-disabled Chromium container. Historical
OL-1A/1B, U2, backend and both-edition checks remain unchanged.
Do not interpret synthetic results as actual Supabase acceptance.
