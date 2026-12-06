# OL-3C — Reviewed Burmese public vocabulary exception

Repository preparation within existing Gate 1. Installation, publication, friend
admission and all hosted operations remain HOLD. The approved historical scope
is the four reference sources (285 / 148 / 161 / 227 rows), with the 14 captured
fields and 821 stable original IDs. The one other/null-source record remains
outside public delivery. No real rows or catalog definitions are committed.

The legacy offline downloader requests public.burmese_app_words with
select=*, source filtering, ID order and pages of 400. Each current approved
source fits in a single request. It keeps the previous pack on failure or a
zero-row response. A row-by-row exclusion alone would silently replace an
existing pack with an incomplete one, and a blanket table SELECT grant would
expose a future column. The candidate therefore grants only the exact reviewed
columns to anon and returns only already-reviewed IDs from sources whose entire
approved content still matches. Changed/deleted released rows withhold the whole
affected source; later unreviewed rows remain hidden. Future schema additions
fail closed, including if the extra column is NULL. This is a deliberate
temporary refresh hold on content changes, not a restriction on trusted-owner
editing. A new reviewed release is required before publishing changes.
The private lookup uses fixed SQL, a private schema, a narrowly granted
SECURITY DEFINER STABLE function with fixed search path and serialization
settings, and no client access to the stored snapshot. The lookup returns only
approved public IDs; it does not return private row contents.

The existing view/sequence renderer includes Burmese words among the underlying
tables. Do not apply a separate public correction that conflicts with its
anonymous denial or leaves the definer view exposed. The new renderer composes
the complete existing view/sequence transaction, preserves its authenticated
gate, view and sequence restrictions, then replaces only the just-created
anonymous table closure with the scoped read exception. Both remain in a single
mandatory rollback transaction. Existing owner/service effective privileges are
checked; unknown/inherited ACLs, unsupported table or role shape, drift, and
existing policies that prevent exact download counts cause HOLD instead of
weakening original predicates.

The private publication manifest is version 1, purpose
`burmese-reviewed-public-download-local-only`, classification
`reviewed-nonpersonal-snapshot-only`, exact `bundle_sha256`, the 14 reviewed
`columns`, the complete 821 reviewed typed row objects as `rows`, and their
canonical `rows_sha256`. These must be constructed privately from the already
reviewed retained archive evidence, not copied from a newly queried table or
inferred from a row count. The renderer validates the exact snapshot structure,
counts, original catalog binding, and typed equality against the disposable
database before any public access is available. It does not authenticate the
operator's content decision or prove the archive's provenance.

Local-only render:
```sh
python3 tools/ol3c-public-vocabulary-rehearsal.py --bundle /private/exact.json \
  --view-manifest /private/views.json --publication /private/reviewed-rows.json \
  --output /private/public-vocabulary-rollback.sql
```
The private SQL contains reviewed content and original catalog evidence.
Do not publish it, strip its guards, or run it against Technical.
This replaces the view/sequence component in a future combined rehearsal; do not
run both independently. Existing ordinary-table scope must exclude the same
view-base tables. Final actual scope, combined recovery, PostgREST wildcard and
column-level privilege behavior, historical client acceptance, current content
drift, service/gateway access, and separately approved installation remain held.
The CI extension uses entirely fictional data matching the approved structural
counts, exercising the existing view renderer, exact anonymous SELECT *, owner
and service access, denial of private rows/writes, later row and schema changes,
drift rollback and retry. No new production table or grant has been created.
