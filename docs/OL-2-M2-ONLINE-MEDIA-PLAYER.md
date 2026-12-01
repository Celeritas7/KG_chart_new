# OL-2-M2 — Protected online word picture and audio player

Base: `91087ff314c32f2908f7ee025ddc3895701203ab` (merged #163). **Source-disabled review candidate; no production action authorized.**

## Scope and design

The managed online Chart route retains its independent Chart flag and adds the false `KG_OL2_ONLINE_MEDIA_ENABLED` gate. Only a currently rendered, positively authorized word can request its picture or male/female pronunciation. An explicit click loads one picture or one audio at a time; no lesson-wide prefetch. The normal browser audio controls remain available if autoplay is blocked. There is no topic/sentence/colour audio, progress, quiz or offline implementation in this increment.

The client uses the reviewed caller-scoped `kg_chart_ol2_my_chart_media` projection for the exact owner, revision, language, topic, word, kind and voice. It checks current Auth and pins the bearer, sends a no-store authenticated POST to the M1 binary Edge endpoint, rejects redirects, checks exact owner/revision/asset/MIME headers against the projection, reads at most the verified size (maximum 5 MiB), validates the SHA-256, and repeats Auth and authorization checks before creating the object URL. A missing projection, missing binary, invalid bytes or decoder error is an unavailable media state. Denied authorization invalidates and refreshes Chart access. There is no public/signed URL fallback and no cache, pack, or persistence integration. The online service worker ignores POST; legacy and offline sources are unchanged.

The same current Chart frame and Auth generation fence every async step. Starting a replacement request aborts and releases its former slot. Language/topic changes, refresh, offline, hidden/pagehide, account changes and unmount release both slots and stop the active HTMLAudioElement before revoking its URL. An aborted or superseded request cannot publish even if its transport ignores abort. Timer/focus rechecks follow the prior Chart cadence; this is not instantaneous revocation, and bytes already delivered cannot be recalled. No registry or SQL changes. A previously staged copy being disabled can be detected at the next request or view recheck; existing public copies remain public.

## Verification

The candidate adds an isolated Chromium actual-App test with fictional Auth, exact RPC and Edge binary fixtures. It exercises the disabled feature, offline exclusion, authorized PNG decoding and native audio playback, both voice requests, metadata and digest failures, missing/denied media, account/selection/visibility/connectivity/revision races, post-receipt revocation, abort-independent stale response suppression, and object URL and audio cleanup. Hosted browser/gateway/Storage and physical-device checks remain separate. The existing text-only actual-App tests and prior isolated database/Edge tests continue to run.

## Remaining work

Online priority: managed learning path/progression; supported quiz/rating/flag/preference saves; integrated OL-2 release review; OL-3 hosted Auth/JWT/PostgREST/Edge/Storage acceptance; approved private media staging/source correspondence/byte verification; separate production installation and controlled learner activation. Keep all source and server gates false, legacy-only database constraint intact, and PR #46 and draft #74 untouched. Review the minimum viable safe online release; hold unsupported features rather than requiring the entire offline roadmap.

Separate Quiz UX: current study lesson as per-language default, retain explicit All Topics, safe authorized fallback and independent attempt/answer history without retry duplicates.

Deferred: F2E3, F2E4, U4B2B-3E/F6, U4B2B-3F, Review 4, Batch 5/U4B2C-1–3, Review 5, Batch 6/U4B2D-1–3, and C4C rollback/release (draft #74). Preserve completed F4, F5, F7A/B and Reviews 1–3; revalidate overlapping allocations before implementation.
