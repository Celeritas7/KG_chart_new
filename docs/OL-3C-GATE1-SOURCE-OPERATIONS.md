# OL-3C Gate 1 — exact source-operation evidence (6 Dec 2026 JST)

**HOLD. Repository preparation only.** This continues the four existing release gates. It is not an installer, production grant proposal, deployment, enrollment, or authorization to merge the coordinated PRs.

## Owner decisions and reviewed historical evidence

The owner confirmed that all reviewed vocabulary content is non-personal and that the UID entered locally was copied directly from the Technical Authentication dashboard. The existing offline evidence helper reported one matching backup account, one matching Google identity, confirmed email and matching operator-entered UID. No identity value is recorded here; this is operator-confirmed identity corroborated against the backup, not fresh server session or row ownership verification. Enrollment is not authorized.

The conditional public exception preserves the four non-personal reference sources (`kg_book`, `words`, `recipes`, `colloquial`): 285 + 148 + 161 + 227 = 821 reviewed historical rows, 14 captured fields, no duplicate or missing IDs. Exclude the one other/null-source row. Current rows, fields, indirect paths and byte visibility must be rechecked before installation. The anonymous downloader uses `select=*`; do not silently switch to an incompatible restricted projection or expose future unreviewed fields. A source-only row filter is insufficient if future rows can contain private text. Preserve a separately reviewed exact projection/row scope, existing stable IDs and pack replacement behavior. Owner edits remain trusted-only; anon and untrusted authenticated writes are denied. Preserve the four approved non-private reference-media routes, not Storage metadata listing or modification.

The historical Goi comparison found 4,159 rows vs the original 4,158; both core and extended comparisons differ. The 3,753 existing candidate-owner marks include 18 kanji absent from the vocabulary. Preserve all rows and mark keys, including unmatched marks. No route switch, destructive historical SQL or shared marking approval follows from similar column names.

## Selected operation evidence

The companion `tools/ol3c-reviewed-operation-evidence.json` records 71 observed operation shapes over 8 exact repository commits and 10 files (38 distinct relation names and 2 unresolved routine names). Exact fetched source blob IDs, UTF-8 file SHA-256 and inclusive span SHA-256 are preserved; the existing dependency checker can verify these operation entries when privately bound to an actual inventory and explicitly reviewed scope. The file is intentionally **not** an accepted dependency-review manifest. No production inventory, private data, or private digests are included.

Important distinctions: returned mutations need SELECT; merge upserts need INSERT/UPDATE/SELECT; minimal writes are not returned-row confirmations. The writing app uses different payloads for existing (id included) and fresh rows; no UID remapping. Commonplace preserves arbitrary original-row metadata, so its payload remains unresolved. Burmese SRS has a variable updates payload. Chinese Simple's conflict key is word_id, not an invented user_id. Grammar card marks and quiz results keep their original UID and fields, and embedded group reads need exact join review. Burmese Consonant uses alias-bound mark and filler operations with returned-row checks. Routine identities remain unresolved in this source-only record rather than selecting an overload. The Weekly source stays dormant.

## Remaining work within Gate 1

This is a bounded source-operation tranche, not all 58 ordinary-table contracts. Complete additional source callers (Japanese Advanced/Study, Goi, optional Ghost log, Burmese Speak, indirect and historical paths); bind the complete operation set privately to the exact catalog, check the existing owner predicates, generated columns, sequences, RPCs, Storage, gateway and service paths, and reconcile password-based applications' existing Technical identities. Compare Goi content privately without changing either dataset. Combine the exact forward and inverse correction and verification; keep friend admission inactive. Reuse existing backup, catalog and rehearsals; do not repeat them without a specific drift or provenance requirement.

No production mutation, deployment, provider action, new project, General_apps change, or additional expenditure. Do not remove the branch deployment guards. Prior 27/27 checks apply to the previous commit only; check the new candidate independently.

## Continuation — remaining coordinated callers

All eleven companion repositories now have pinned source-operation evidence. The record contains **152 direct operation shapes** across **26 pinned source files**, with 61 distinct direct relation names and 2 unresolved routine names. Four multi-file alias operations and two held-editor examples are deliberately separate from the direct manifest-compatible shapes. 66/66 documented relation/routine names are represented in at least one of those categories; this is name coverage, not complete actual operation or hosted authorization coverage.

- Japanese Advanced: source-bound main learning reads, returned-row marking/activity/topic/alert/word/sentence/group writes, linked-script and anime-word operations, and linked entrypoint reads. Retain exact payloads and returned generated IDs. Variable/optional script/anime fields are unresolved rather than guessed. Existing held mutation paths are not re-enabled.
- Japanese Study: source-bound paginated catalogue, owner-filtered markings, marking upsert/deletion, story alert and daily mistake log; the separate transport source establishes the default returned representation.
- Combined Japanese Goi: the active immutable legacy profile binds to `vocabulary` and `user_markings`, both absent in the actual catalog. The source-only alternative profile is not live. Three multi-file alias contracts remain held; do not silently remap rows or activate the prefixed profile.
- Writing Test: optional daily log is restricted by the existing named allowlist; the dynamic dispatch and payload (without seconds) are pinned separately. This is not a generic insert grant or a returned-row acknowledgement.
- Burmese Advanced: Speak log insert and Stats read are now bound. Speak retains device-local learning state and uses the regular representation-requesting insert wrapper; no new owner field is invented.

Missing source targets, routine signatures, unknown payloads, generated columns and indirect dependencies remain holds. In particular, the direct checker requires a literal identifier in the caller span and cannot accept the multi-file alias record as a direct operation. The source-only evidence is not the complete private dependency manifest or an approved correction scope. No change to live source applications, renderer, policies, private data, SQL, or deployment guards.
