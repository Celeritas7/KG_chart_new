# KG Chart — fast-track friend access (supersedes the broad release roadmap)

**Highest priority:** give the approved friend restricted, online-only, text-based KG Chart access as quickly as safely practical, on the existing Technical Free project. No added expenditure. This document is the scope guard for future handoffs.

## Remaining release steps (only three)

1. Qualify the minimum guest access boundary; reuse the installed inactive KG backend, Google authentication, enrollment, existing permissions, Chart projection and lifecycle. No companion application changes.
2. Separately approve one coordinated installation and essential hosted acceptance, including preservation of current owner access and the actual Google sign-in route.
3. Separately approve controlled friend enrollment, assigned languages/lessons, and verify sign-in.

The broad coordination PR #197 and companion candidates are retained, not required to be merged for the fast-track candidate. Defer Japanese Goi reconciliation, historical owner mapping/repair, Chinese Simple persistence, Writing Test persistence, all broad source audits and companion application improvements. No new numbered phases. Do not repeat backups, identity confirmation or previously passed local acceptance unless a specific delta requires it. Keep all owner data, offline packs and pending changes. No production SQL, configuration changes, deployment, enrollment or activation without explicit approval.

## One bounded feasibility test, not an installer

The previous shared-project assessment established a specific blocker: a normal Technical authenticated browser session may gain access to legacy companion APIs before KG enrollment. Also, some signed-out anonymous access predates the friend feature. Fixing every legacy record is unrelated to that issue.

This candidate tests a narrower database-role boundary on the existing pinned disposable native Supabase stack. A pre-designated guest receives a separate role even before KG admission. All other fictional identities retain their normal Auth roles. The guest role receives only the four existing functions needed for admission, access snapshot and text catalog/topic reads. The already tested KG authorization and revision controls remain authoritative. The guest classification persists when KG access is disabled or revoked; there is no ordinary authenticated role fallback. The test uses the same native Auth/PostgREST APIs and fictional KG data, reuses the original enrollment and lifecycle RPCs, and exercises old/new tokens, refresh, denied raw table/API access, assigned text scope and incumbent preservation. It is not a new application or a new Supabase project.

There are important limitations. A custom access-token hook is a shared Auth configuration change; actual hosted support, existing hook configuration, Google sign-in behavior, client compatibility and every residual privilege must be checked before installation. Do not replace an existing hook or issue an ordinary Technical token to the friend as a workaround. Effective PUBLIC grants apply to a new role even if it has no explicit grant. The fixture deliberately proves this and tests a narrowly scoped correction on fictional objects only. It also demonstrates that existing signed-out anonymous exposures cannot be made private merely by restricting the guest role. The metadata check reports effective direct relation/sequence/routine access rather than claiming blanket isolation. It is not a hosted inventory or a waiver of a real blocker.

Keep the earlier anonymous-access concern documented as deferred shared-system hardening; it is a distinct preexisting risk, not proof of a safe restricted guest session. If the remaining real exposures prevent the agreed minimum isolation, report the exact blocker and propose a narrow alternative that does not grant the browser a shared Technical session. Do not restart the unrelated audits or silently declare them resolved. No private identifiers or data appear in the branch.

This draft contains a test-only fixture and no production migration, activation flag changes, provider credentials, deployment or actual user setup. Passing fictional tests does not authorize installation or claim the friend can log in yet. 
