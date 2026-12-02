# OL-3A3-Z1 — Local full-stack testing foundation

Reviewed KG main `e922621cf599a337cd66ba6e894caa942272e85f`, merged PR #176, 25/25 final PR checks and 5/5 main checks. Catalyst reviewed main `a7d6dbc4cba5c91a4e93f7ab2844c75196bcea7b`. Production remains NO-GO. The zero-cost feasibility review found the Free organization has two active projects and no Technical branch. Do not create a third project, upgrade the organization, pause either project, or use Technical/General_apps for experiments.

## Scope and local isolation

Use a complete native local Supabase CLI stack, rather than treating the earlier plain PostgreSQL Auth stub as real Auth. Pin official CLI v2.76.8 (PG17 default) and the Linux amd64 release archive SHA-256 `931bf9dea3b08fd8504fbdc3e44d24b2b7e19fe59d9fd5cc3323c76f45b26a9a`. This is a chosen reproducible version, not a claim about the current hosted versions. Official [local development](https://supabase.com/docs/guides/local-development), [CLI setup](https://supabase.com/docs/guides/local-development/cli/getting-started) and [billing](https://supabase.com/docs/guides/platform/billing-on-supabase) guidance consulted; live public changelog unavailable.

The runner creates a fresh randomly named temporary work directory, local CLI project and dedicated loopback-bound Docker network. Only a local UNIX socket is accepted. A restricted child environment omits inherited cloud credentials, tokens and proxies. Refuse unexpected CLI version, project link, API URL, Docker bindings, foreign network membership, existing Auth/KG rows, wrong database or missing native Auth. No link, push, remote dump, migration ledger, provider secret, real account or production deployment. No permanent config in the repository's supabase directory. The runtime does not send real email; email confirmation is enabled and local Auth admin creates confirmed/unconfirmed fictional example.invalid accounts. Passwords and tokens are ephemeral and never committed or deliberately logged. Analytics disabled. No Google OAuth credentials and no paid handlers deployed; actual Edge provider tests are Z3, Google is Z4. Public Docker/CLI dependency downloads are needed for the first start.

## Fixture and acceptance boundary

`tools/ol3a3-local/foundation.py` byte-checks the two immutable OL1A/OL1B source fixtures against the reviewed Git commit. Removes only the original fixture database guards, plain-Postgres roles/auth schema, fake auth.uid()/auth.jwt() and direct auth.users seed. Creates nine corresponding fictional users through native local Auth's admin HTTP API; maps fixture-only ownership UUIDs to their returned real local IDs. The KG table/function/policy definitions and fictional history remain; source inventory must match 21 tables, 14 functions, 64 policies and 8 triggers. The existing inactive review builder must emit the exact merged bundle SHA-256 `d185d63b1970ebcd223241faab34544db95f355f61d9bd6b54e9b1b7571b850c`, with no activation edits. Install it only inside the isolated local stack. Compare native Auth function definitions before/after and assert the validated legacy-only CHECK and zero managed learners/context. A small smoke uses actual Auth password sign-in/getUser and real PostgREST snapshot RPC: admitted legacy positive and confirmed outsider denied. This is the foundation, not complete Z2 lifecycle/security acceptance. Cleanup stops the exact uniquely named local stack with no backup and checks no project-specific containers, volumes or network remain.

The prior source metadata does not reconstruct every shared Technical dependency, including the actual external Auth trigger, hosted gateway config, actual production Storage and Catalyst quota RPC. No fake implementation is presented as production-equivalent. Any local source or installation mismatch is a blocker, not an excuse to weaken production SQL. Hosted OAuth/JWT/PostgREST/Edge acceptance and shared-project compatibility remain open.

## Running the fixture

The bounded path-filtered workflow uses a standard GitHub-hosted Ubuntu runner (within included Actions usage; no paid runner, service or budget changes). First source-only checks, then download/verify the pinned CLI, start the disposable stack, provision fixture and run smoke. It does not run for unrelated changes. GitHub Actions remaining included minutes are not exposed by this connector; check account quota before repeated manual runs. The runtime requires Docker Linux socket and free standard local ports; on Windows use a disposable WSL2 Linux environment with Docker integration, not a remote Docker context. Install reviewed CLI version and Python 3.11+; run from a full clone including the reviewed commits:

```sh
python3 tools/ol3a3-local/foundation.py --check-source
python3 -m unittest discover -s tools/ol3a3-local -p test_foundation.py
python3 tools/ol3a3-local/foundation.py --run-local
```

Do not run alongside another local stack using the same ports; use an isolated host and keep it private. The script does not keep the environment after the smoke. A cleanup failure requires inspection of the uniquely named test stack only; never use stop-all, prune or linked commands.

## Next phases and release gate

Z2: full local Auth/JWT, session refresh and account switching, positive/negative scoped language/lesson HTTP reads, actual RPC review/admission/replacement/disable/revoke/restore and raw API bypass checks. Z3: exact reviewed KG and Catalyst Edge entrypoints with no paid provider request; Z4: separate development Google OAuth configuration and physical-browser acceptance, no production credentials. Actual disposable managed hosting OL-3A3 remains unverified; a separate explicit risk decision is required before changing the hosted acceptance plan. OL-3B/OL-3C remain separately authorized and disabled. Preserve optional media, quiz/history/progression/offline roadmap, PR #46 and draft #74. No production changes.
