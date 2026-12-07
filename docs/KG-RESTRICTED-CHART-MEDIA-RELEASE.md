# Restricted Marathi Chart: existing-media release preparation

## Prepared result — 7 December 2026 JST

The merged card presentation can use the existing Marathi recordings and pictures through the installed protected-media contract. This preparation supplies the actual byte inventory, visual decisions, copy verifier, generated registry transactions, and a narrow guest permission increment. It does not enable the client flag, deploy a function, create a bucket, publish registry rows, or change a learner.

The approved live trial remains text only. Primary administrator access, the current restricted operator, the inactive designated learner, saved records and existing offline packs remain unchanged.

| Lesson | Words | Accepted pictures | Male recordings | Female recordings | Local swatches | Held pictures |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Animals | 13 | 13 | 13 | 13 | 0 | 0 |
| Colours | 10 | 0 | 10 | 10 | 10 | 0 |
| Food | 18 | 13 | 18 | 18 | 0 | 5 |
| Vegetables | 18 | 17 | 18 | 18 | 0 | 1 |
| **Total** | **59** | **43** | **59** | **59** | **10** | **6** |

The proposed copy set contains **161 objects and 4,513,651 bytes**. Its exact final manifest SHA-256 is:

```text
6b7be15497d0c64b45909ed1817d8f5ecc175caf99b665c9b66e5b75fecb2292
```

These are verified original downloads, not already verified private copies. All 118 MP3s fully decode. Their existing male/female catalog entries and deterministic word paths were checked independently, without the legacy player's opposite-voice fallback. This establishes existing-file correspondence and technical playability; it is not an independent transcription or pronunciation assessment.

All 46 obtainable pictures fully decode. Visual review accepts 43 and holds three. Another three recorded image paths are missing. The six held image slots remain unavailable while their word text and both recordings stay in the proposed release.

| Word | Picture decision | Evidence |
| --- | --- | --- |
| Sausage | Missing source | No object at `food/sausage.jpg`; the targeted Storage inventory found no matching existing file. |
| Beef | Missing source | No object at `food/beef.jpg`; no matching existing file was found. |
| Pork (the existing food row labelled “Pig”) | Missing source | No object at `food/pig.jpg`. The animal pig picture is a different resource and is not substituted. |
| Couscous | Held for content mismatch | The stored picture shows noodles with chopsticks. |
| Chicken | Held for content mismatch | The stored picture appears to show pork-style meat slices. |
| Spinach | Held for uncertain content | The white-stemmed leafy bunch resembles chard; the review could not establish that it depicts spinach. |

The unlabelled `food/image001.jpg` is a mixed meal and does not resolve the missing images. No new pictures or recordings were generated.

## Reusing existing bytes correctly

Thirty accepted images have stored JPEG names/headers but contain PNG or WebP bytes. The private copies use their detected and fully decoded MIME and extension, with exactly the same bytes and SHA-256. Existing public objects and vocabulary rows are not renamed, overwritten or transcoded.

Three reviewed source mappings resolve the existing vegetable filenames:

| Database `image_filename` | Existing copy source |
| --- | --- |
| `green_pepper.jpg` | `vegetables/green pepper.jpg` |
| `japanese_leek.jpg` | `vegetables/japanese leek.jpg` |
| `napa_cabbage.jpg` | `vegetables/napa cabbage.jpg` |

The registry's `expected_source` remains the exact database string. The separate operator manifest records the reviewed Storage path. Audio filenames use the existing JavaScript FNV-1a hash of normalized native text; registry source binding keeps the raw native text unchanged.

The operator package contains the exact source snapshot, original audio catalog, original downloaded bytes, pre-review manifest, complete picture review, final manifest, summary, `stage.sql` and `disable.sql`. It contains no learner account identifiers or credentials. It deliberately contains no successful private-copy receipt or ready-to-run `publish.sql` because those objects do not exist yet.

## Tools and trust boundaries

- `tools/kg-prepare-restricted-media.mjs` downloads only existing, bounded same-project sources. It checks each requested voice, rejects ambiguous hashes, records missing files, fully decodes bytes, and assigns opaque target identities. `--allow-missing-pictures` records an explicit incomplete-picture proposal; missing audio still blocks readiness.
- `tools/kg-media-decode.py` identifies the actual format and fully decodes JPEG, PNG, WebP and MP3. It bounds bytes, pixels and decoder runtime, rejects animation and truncated MP3 frames, and never changes source bytes.
- `applyPictureReview` binds every obtained image's visual decision to the exact pre-review manifest and byte hash. It preserves held image evidence and removes held files from the copy set.
- `tools/kg-copy-restricted-media.mjs` defaults to a local dry run. Apply mode requires the exact approved manifest hash. It recomputes the visual review, validates source/catalog evidence, checks all 59 words and both voices, and decodes every local copy before it reads a server credential or creates a Storage client.
- The copy tool uses the standard Storage SDK with overwrite disabled. It creates only the dedicated private bucket, rejects an existing bucket whose settings differ, and independently downloads and decodes every target. The receipt index stays incomplete until every requested copy passes.
- `tools/kg-restricted-media-sql.mjs` generates SQL files only. Staging and publication use separate short READ COMMITTED transactions, acquire the existing gate in a separate statement, and recheck the entire 59-word source snapshot. Publication additionally requires exact staged identities and complete independent copy receipts. Withdrawal disables only this release's identities and retains their proof.

The narrow permission files are `sql/kg-chart-restricted-media-access.sql` and `sql/kg-chart-restricted-media-access-rollback.sql`. They add or remove only EXECUTE on `kg_chart_ol2_my_chart_media(bigint,text,text,uuid,text,text)` for `kg_chart_fasttrack_guest`. They do not grant ordinary authenticated membership, direct data access, Storage access or another RPC.

The exact hosted read-only preflight confirmed PostgreSQL 17, the original four guest RPCs, zero additional reachable relation/column/sequence privileges, no guest memberships, and no registry API permissions. The installed media RPC includes the already reviewed PT409 gateway mapping, so the new grant verifies that installed body rather than reinstalling the older SQL.

## Bounded release, after approval

One release approval must name the current operator's four Marathi lessons, **43 accepted pictures, all 118 recordings, ten existing swatches, and six held picture slots**. The inactive designated learner stays inactive. Topic-question audio, colour phrases, sentences, quizzes, ratings, preferences and offline media are outside this increment.

1. Recheck the manifest and current source binding, then apply its generated `stage.sql` using the existing privileged database connection.
2. Use the supported Storage API or signed-in dashboard to create `kg-chart-online-media` as private, with a 5,242,880-byte limit and the four supported MIME types. Copy only manifest-listed objects without overwrite. Run independent Storage readback and decoder verification to produce complete copy receipts.
3. Generate and inspect `publish.sql` from those receipts, then apply it. No upload response, HEAD result, object metadata or Chart delivery response substitutes for the independent copy proof.
4. Apply the narrow guest permission increment. Deploy the existing `supabase/functions/kg-ol2-chart-media/` package with `verify_jwt: true` and `KG_OL2_MEDIA_ENABLED=false`. Keep its own `getUser` checks and caller-scoped RPC authorization intact. Set `KG_OL2_MEDIA_ALLOWED_ORIGINS=https://celeritas7.github.io`; no URL path or wildcard is allowed.
5. Verify native guest-token compatibility with the Edge gateway, then set `KG_OL2_MEDIA_ENABLED=true` and the single client `KG_OL2_ONLINE_MEDIA_ENABLED` flag to true. Confirm an assigned picture and both voices through the restricted account, plus an unavailable held picture and an out-of-scope denial. Preserve the existing token hook and all other feature flags.

Current connector capabilities cover privileged SQL and Edge deployment but do not expose Storage object writes or custom Edge environment-variable changes. A supported authenticated Storage/configuration route must be available for those steps. Do not work around this by inserting Storage metadata, loosening registry privileges or deploying an installer endpoint. Do not ask for a server key in a public issue or commit.

The standard SDK operations used by the prepared copy tool are documented in Supabase's [private bucket creation](https://supabase.com/docs/reference/javascript/storage-createbucket), [upload](https://supabase.com/docs/reference/javascript/storage-from-upload), and [download](https://supabase.com/docs/reference/javascript/storage-from-download) references. Custom function settings use the documented [environment-variable configuration](https://supabase.com/docs/guides/functions/secrets). The proposed gateway setting follows the current [authenticated-user Edge guidance](https://supabase.com/docs/guides/functions/auth); a gateway failure must be investigated rather than silently disabling that check.

For a release stop, turn off the client/server media gates, revoke only the new guest EXECUTE grant, and apply the exact release's `disable.sql` if withdrawal is needed. Keep source objects, private evidence, original records and offline packs. Disabled registry identities are retained and cannot be resurrected.

## Validation

The focused preparation/copy tests cover exact word/voice/source mapping, byte-preserving MIME correction, held pictures, visual review tampering, manifest/file changes, scope/path restrictions, missing voices, private bucket settings, overwrite refusal, independent readback, partial failures and receipt publication rules. The decoder tests use actual local PNG/JPEG/WebP/MP3 fixtures.

The separate disposable PostgreSQL test checks the original four-RPC boundary, the exact five-RPC media increment, assigned image/audio projection, wrong-scope and stale-revision refusal, staged/missing/disabled/stale-source media, lifecycle revocation, and restoration of the original four RPCs. Historical native Auth tests remain unchanged. Production Storage copy and hosted media acceptance are not claimed by these local/CI tests.
