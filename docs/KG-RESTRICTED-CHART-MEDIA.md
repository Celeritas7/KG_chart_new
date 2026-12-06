# Restricted Chart: original card picture and audio presentation

## Presentation contract

This change prepares vocabulary pictures and pronunciation in the original Chart card layout. `ChartWordVisual` shares the square picture area and styling with the existing vocabulary cards. `OL2ChartWordMedia` presents the restricted reader's picture, word text and voice controls while the existing verified Chart controller owns every request and object URL.

Pictures open only after a deliberate click. Loading, unavailable, retry and close states stay inside the picture area. Male and female pronunciation controls remain explicit, with the native audio controls and a Stop action when audio is ready. Colour cards retain their existing local swatches without requesting a picture; their ordinary word pronunciation uses the same word-audio contract. Topic-question, sentence and colour-phrase audio remain separate and held.

The existing limit of one picture and one audio slot remains. Replacing a slot or changing lesson, language, account, access revision or page availability releases its media. The existing owner/revision checks, binary validation, authorization recheck and stale-response handling remain authoritative. The presentation does not mount legacy media loaders, construct public URLs, prefetch a lesson, persist media or add a fallback transport.

`KG_OL2_ONLINE_MEDIA_ENABLED` remains **false**. Merging this presentation change retains the approved text-only trial. The feature is exercised with fictional browser responses; no deployment, guest permission change, Storage write or source/server activation is performed by this phase. The earlier UI and trial evidence remains recorded in [KG-RESTRICTED-CHART-UI.md](KG-RESTRICTED-CHART-UI.md) and [KG-RESTRICTED-CHART-TRIAL.md](KG-RESTRICTED-CHART-TRIAL.md).

## Verification

The existing media browser harness now also runs six focused presentation scenarios: mobile and desktop layout, keyboard use and 44-pixel controls, correct two-word picture/audio ownership, loading cancellation, explicit retry after an unavailable picture, and colour swatches without picture requests. They preserve the existing media, account, revision, cleanup and optional-feature assertions. Local verification passed 216 scenarios across the media/UI/path/rating/audio-preference/flag/word-quiz/picture-quiz suites, plus all 32 Chart scenarios. These are fictional browser tests; hosted media and physical-device acceptance remain part of the release setup below.

## Bounded hosted observations — 7 December 2026 JST

A read-only connector check in Technical observed:

| Item | Observed state |
| --- | --- |
| Deployed Edge functions | `catalyst-sentence` v5 and `kg-pronounce` v8; `kg-ol2-chart-media` was absent |
| `kg_chart_ol1b_private.online_chart_media` | Present; total, staged, verified and disabled row counts were all zero |
| `public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)` | Present |
| Guest role's effective EXECUTE on that media RPC | False |
| Dedicated private bucket `kg-chart-online-media` | Absent |

The same bounded inventory counted the four approved Marathi topics:

| Topic | Translated words | Nonempty native texts | Image references |
| --- | ---: | ---: | ---: |
| Animals | 13 | 13 | 13 |
| Colours | 10 | 10 | 10 |
| Food | 18 | 18 | 18 |
| Vegetables | 18 | 18 | 18 |
| **Total** | **59** | **59** | **59** |

These are source-row and reference counts. They do not establish that picture bytes exist, match their words or decode correctly, nor that either pronunciation voice has complete coverage. No source media bytes or voice coverage were verified by this inventory. The observations are a dated checkpoint, not an installation receipt or an authorization to enable media.

## Remaining hosted release setup

Prepare one bounded release for the approved words using the existing installation and accounts. Reuse the established recovery evidence; do not reinstall the historical inactive bundle or repeat account enrollment.

1. Build a source-matched manifest for the intended word pictures and existing male/female recordings. Verify exact word/language/topic/source correspondence and resolve missing or ambiguous references. Record byte sizes, SHA-256 values, successful decoding and actual voice coverage. This work uses existing assets; it does not authorize a paid speech-generation operation.
2. After the release is authorized, create the dedicated private bucket with the reviewed file limits and denied direct learner access. Copy the approved assets into opaque `protected/<asset UUID>.<extension>` paths, preserving original public assets and offline packs. Stage the matching registry identities, then mark only independently verified copies as verified with their verification receipts.
3. Add only EXECUTE on `public.kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)` to `kg_chart_fasttrack_guest`. Preserve its four existing text/admission RPCs and verify that this is the sole added effective permission. Do not add authenticated-role membership or direct table, registry or Storage access. Verify the native guest token, assigned and unassigned resources, revision changes and revoke/restore against this narrow addition.
4. Deploy the reviewed `kg-ol2-chart-media` package with its server gate initially off and its exact HTTPS origin allowlist configured. Verify the dedicated bucket, authenticated gateway, response headers, bounded bytes and denial paths before enabling the server gate for the approved release.
5. Release the matching client source gate only when the preceding setup is ready. Perform focused hosted acceptance of picture display, both available voices, unavailable media, permission boundaries, cleanup and revocation on the intended devices. Preserve the current trial scope and inactive accounts; no additional feature flags or grants are implied.

The delivery contract and existing verification remain described in [OL-2-ONLINE-MEDIA.md](OL-2-ONLINE-MEDIA.md) and [OL-2-M2-ONLINE-MEDIA-PLAYER.md](OL-2-M2-ONLINE-MEDIA-PLAYER.md). Their historical source-disabled and inactive-installation statements are preserved as historical evidence; the current text-only trial and the dated observations above define this presentation phase's release boundary.
