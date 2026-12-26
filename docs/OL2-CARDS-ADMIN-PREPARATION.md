# P6C — Inactive Cards administration

Predecessor: merged PR #212, `c52b745264b6e86a54ae7d600aa7a2aa51808b98`, 33/33 reported workflows passed. Add independently selectable session-only Cards to managed grant replacement and restoration, behind a false immutable admin source gate in each controller. The original learner Cards gate remains false. No new enrollment features, RPCs, policies, SQL, account or grant writes, owner UI changes or offline changes.

When enabled in an isolated fixture, the complete allowed selections are Chart, Chart + Word quiz, Chart + Cards, and Chart + both. Canonical wire ordering is lexicographic: `cards` precedes `chart`. Both feature catalog reads remain bounded; timeout and unavailable options never create a grant. Existing unsupported features remain blocked from replacement/restoration; emergency disable/revoke preserves stored grants without needing a catalog. Review, identity, expected revision, single mutation and exact readback are unchanged. Initial enrollment/adoption remain Chart-only.

Validation: original suites remain intact; new Node VM cases execute exact source with the gate off/on. Actual-admin Chromium scenarios enable only their local script response, using invented learner identities, explicit selection, existing one-shot RPC fixture and history canaries. Production source remains disabled.

## Backend hold and release order

The installed validator and lifecycle eligibility currently accept only Chart and Chart + Word quiz. Do not enable the admin or learner Cards flags yet. A separately reviewed P6D candidate must prove the four canonical sets, catalog availability, guest role privileges unchanged, scope and history denials, exact identity/revision, closure/restoration, inverse refusal for every retained Cards grant, and preservation using disposable PostgreSQL. Audit all existing uses of the generic cards feature before widening the live validator. No hosted deployment or activation without explicit approval. Do not rerun the historical quiz overlay on a nine-RPC state. Rena's basic Chart enrollment and hosted acceptance remain independent priorities.
