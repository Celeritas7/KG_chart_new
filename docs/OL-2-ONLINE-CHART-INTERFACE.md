# OL-2 — Online restricted learner Chart interface

Reviewed base: `ee72c1a8ee5faab12db8e430d1ae1f3912342dfc`, merged PR #158 (seven final-head checks passed).
**Source-disabled review candidate only.** No hosted SQL, account changes, permission publication or activation.

## Decision

Connect the actual learner App to the positive OL-2 Chart contract via a separate
route after the existing AuthProvider/AuthGate. Do not mount legacy AppContent for
a managed learner, and do not turn on the historical U3C1 scoped route. The new
`KG_OL2_ONLINE_CHART_ENABLED` constant is false, and the route explicitly excludes
the offline/unified runtime. Canonical source is still shared by the builds; the
new code may be bundled but is unreachable in the offline edition. The old UI,
offline runtime/build, SQL, Edge, permissions, save/recovery and history sources
are unchanged. Online install-prompt control is suppressed inside the new route;
browser-level native installation and old downloaded bytes are outside this guarantee.

## Contract and safety

- After current approved AuthGate admission, use the existing current access
  snapshot to classify the account. Only an explicit valid legacy, unenforced,
  null-scope response opens the existing legacy UI. Errors, missing responses,
  malformed or unenforced restricted snapshots fail closed.
- Managed Chart requires the selected Chart feature. Read the positive catalog
  and exact topic RPC via the existing client POST calls. Verify the Auth user
  before and after each RPC, compare owner, current safe revision, mode,
  server_enforced, exact schema, bounds, unique IDs and the full positive
  language/topic selection. Do not use cached language/view choices, raw tables,
  the legacy private-visibility endpoint or any mutation RPC.
- UI displays only assigned language choices and their effective topic summaries;
  explicit topic selection retrieves only vocabulary and topic text. A valid
  empty catalog or empty lesson is not a transport failure. React text rendering
  never interprets response strings as HTML. There are no media, progress,
  rating, flag, quiz, pronunciation, install or download controls in the reader.
- A controller generation and per-request sequence fence all async reads and
  UI actions. Account/generation changes, language/topic changes, refresh,
  offline and hidden/pagehide invalidate earlier responses. Reconnect, focus,
  visible/page restoration and explicit refresh reverify; a managed session
  also rechecks every 60 seconds while visible and online. Reverify before
  reopening a still-authorized selection; never show previous content while
  rechecking. The interval is a UI refresh cadence, not instant revocation;
  the server authorizes each read and previously delivered bytes cannot be recalled.
- Gate-on legacy sessions reclassify on auth/focus/visibility and may remount the
  existing UI; they do not receive the managed timer. Review continuity and
  old-client compatibility before activation, not by enabling this flag today.
  Gate-off legacy and offline behavior is unchanged.

## Evidence and limitations

Exact-head tests compile and exercise the real App/AuthProvider/AuthGate with
fictional Auth/RPC and a network-disabled browser. Source checks pin the exact
base and unrelated sources; older workflows remain intact. No physical or
hosted acceptance is inferred. Text-only Chart grants are authorization to
read, not trusted completion or difficulty unlocks. Media confidentiality,
managed learning-path experience, public media and old offline clients require
separate review. No change to the held timed/colour, typing-best, pronunciation,
progression-evidence or managed admin reset/unlock contracts. Core quiz receipts
remain reported history rather than progression evidence. Sentence-to-topic
mapping is not invented.

Next OL-2: explicit administrator publication/replacement/lifecycle integration,
review text-only release and learning-path/media decision, and integrate supported
learning save paths in separate increments. OL-3: actual Auth/JWT/PostgREST,
Edge/Storage and Technical shared-project compatibility, separate hosted
installation approval and controlled activation. Public media and prior
downloads are not made confidential. Keep the full roadmap in
[Chart read](OL-2-ONLINE-CHART-READ.md) and [publication review](OL-2-ONLINE-PUBLICATION-REVIEW.md):
F2E3/F2E4, U4B2B-3E/F6, U4B2B-3F, Review 4, Batch 5/U4B2C-1–3,
Review 5, Batch 6/U4B2D-1–3. Revalidate exact older splits without reopening
completed F4 or earlier scopes. PR #46 and draft #74 untouched.
