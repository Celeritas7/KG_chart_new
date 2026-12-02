# OL-3A3-Z2 — Local Auth, JWT and permission API acceptance

Reviewed base `fc4dc20ed6fd145f90c6d4374d86d74ce0697ada`, PR #177 merged, final Z1 PR head `216190002776f92f78f716fd2f5ea8266e8c53d1`, 26/26 applicable checks passed. Z1 real local stack, unchanged source shape, legacy/outsider HTTP smoke and cleanup all passed. Z2 is an additive, test-only phase. It imports the unchanged, already verified local foundation; the exact inactive bundle SHA-256 stays `d185d63b1970ebcd223241faab34544db95f355f61d9bd6b54e9b1b7571b850c`. No Technical or General_apps links, real accounts, paid calls, source activation or production writes.

## Acceptance scope

The workflow uses the reviewed Supabase CLI v2.76.8 release and fresh loopback-bound Docker stack from Z1. Native Auth creates nine fictional users; no production credentials or data, no replacement of auth.uid()/auth.jwt(). Only local admin/password API, actual Auth-issued access and refresh tokens and PostgREST requests. The Z1 smoke checks are repeated before Z2.

1. Confirmed Auth identities, unconfirmed users/admin denial, invalid signature (modified subject), anonymous and outsider denial, ordinary legacy visibility and own history. Registry-only and reviewer identities cannot perform reviewed fresh enrollment. The real inactive CHECK must reject an otherwise valid new enrollment and leave no partial rows.
2. A test-only owner operation drops the legacy-only CHECK **only** inside the fresh, verified disposable local container, after checking the nine fictional identities and empty managed context/bindings. This is not a migration or production activation plan. Only the test stack is destroyed afterwards. No new app flag or SQL candidate.
3. Exercise real fresh-review/enrollment for the fictional outsider, stale review/revision and excluded private-topic denial; separate historical reviewed adoption of the Japanese legacy user. Verify authoritative admin state, separate assigned Japanese and Burmese scopes in snapshots/catalog/topic reads, exact text-only word projection, other language/private/hidden/unassigned topic denials and raw legacy table row scope. Alternate bearer tokens and refresh native Auth; this is server-side account separation, not browser account-switch acceptance.
4. Deny raw permission/quiz writes, held progress/quiz RPCs, unauthorized admin APIs, private schema selection and private membership/history reads. Check independent row-state hashes (RLS UPDATE may succeed with zero rows); reject mixed/held/empty grants and stale revisions without partial changes. This does not claim all optional Chart-related internal APIs are disabled: previous chart-scoped flags/audio-preference contracts remain, source UI gates stay false, and public-media confidentiality is not addressed here.
5. Valid exact-revision replacement changes the current scope even with an older still-valid bearer. Disabled and revoked KG states deny old and freshly refreshed Auth tokens, retain the original Auth identity and grant/lifecycle records, and support explicit Chart-only restore. Verify no unexpected operation context or history modification and unrelated Burmese legacy access.
6. Native Auth logout must revoke the refresh token. Existing access JWTs may remain valid until expiry, distinct from immediate KG admission revocation; record actual outcome without asserting token recall. No app browser logout/refresh/account-switch or Google OAuth claims are inferred from this test.

The test uses SQL only for local guard setup and independent readback. All learner/admin requests under test use actual gateway HTTP with the caller's JWT, not injected claims or owner role. Expected denied RPCs require the reviewed SQLSTATE. Cleanup disposes only the random local stack. Run from a full clone using the same Linux/WSL prerequisites as Z1:

```sh
python3 tools/ol3a3-local/z2_acceptance.py --check-source
python3 tools/ol3a3-local/z2_acceptance.py
```

## Limits and next phases

No added Supabase expenditure. Standard GitHub-hosted Actions usage is subject to the included allowance; no paid runners or cloud resources selected. Do not repeat manual runs beyond available allowance. The new path-filtered workflow is separate and does not alter Z1 or prior workflows. Z1 native Auth shape fixture is not a complete replica of Technical's shared Auth trigger, hosted gateway configuration, Storage or Catalyst data/functions. Z3 must exercise the two exact reviewed Edge entrypoints without paid provider requests. Z4 must separately establish real development Google OAuth and browser/device account isolation and assess remaining hosted risks. Actual hosted security acceptance remains open; no local result waives it. OL-3B and OL-3C require separate approval and remain NO-GO. Keep other deferred feature/offline work and PR #46/draft #74 untouched.
