#!/usr/bin/env python3
"""Z4B private PC-only Google OAuth rehearsal. No CI credentials or hosted links."""
import argparse
import getpass
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import tempfile
import time
import tomllib
import uuid

from foundation import ROOT, once, require
from z4b_ports import API, ORIGIN, APP_PORT, DEFAULT_PORTS, PortLocal, require_free_ports
from z2_acceptance import (REVIEW, ENROLL, LIFECYCLE, STATE, HISTORY_TABLES, rpc, login,
                           refresh_session, selection, state, digest_rows, activate_fixture_only)
from z4a_browser import check_source as check_previous_source

BASE = '79e1f67506f7460bba56aa89c6873d19a41fda11'
PORT_BASE = '9505430545d243c144181b1136b26b63eb3897f0'
DIAGNOSTIC_BASE = 'c3d70e039de5c0e3dbc2035ed91842e3177da85e'
MANUAL_SESSION_BASE = 'e6a6b333df5179d1463a40b37418731c8b48b705'
DIAGNOSTIC_PATHS = {
    'tools/ol3a3-local/z4b_google.py',
    'tools/ol3a3-local/test_z4b_google.py',
    'docs/OL-3A3-Z4B-LOCAL-GOOGLE.md',
}
CALLBACK = API + '/auth/v1/callback'
SECRET_ENV = 'KG_Z4B_GOOGLE_CLIENT_SECRET'
SCRIPT = 'tools/ol3a3-local/z4b_google.mjs'
EXPECTED = {
    'tools/ol3a3-local/z4b_google.py', SCRIPT,
    'tools/ol3a3-local/z4b_ports.py',
    'tools/ol3a3-local/test_z4b_google.py',
    '.github/workflows/kg-ol3a3-z4b-google.yml',
    'docs/OL-3A3-Z4B-LOCAL-GOOGLE.md',
}
LIFECYCLE_STAGES = {
    'disabled': 'LIFECYCLE_DISABLE',
    'active': 'LIFECYCLE_RESTORE',
    'revoked': 'LIFECYCLE_REVOKE',
}
HTTP_STAGES = frozenset({
    'ADMIN_LOGIN', 'ADMIN_REFRESH', 'ENROLL_REVIEW', 'ENROLL_APPLY', 'ENROLL_READBACK',
    *LIFECYCLE_STAGES.values(),
    *(stage + '_READBACK' for stage in LIFECYCLE_STAGES.values()),
})
STAGES = HTTP_STAGES | frozenset({
    'STACK_START', 'PROVISION', 'FIXTURE_CORRECTION', 'HTTP_SMOKE',
    'FIXTURE_ACTIVATION', 'HISTORY_CHECK', 'IDENTITY_CHECK',
    'APP_START', 'USER_OBSERVATIONS', 'FINAL_CHECKS', 'PAGE_STOP', 'STACK_STOP',
    'GOOGLE_INVENTORY', 'GOOGLE_ACCOUNT_SET', 'GOOGLE_IDENTITY_VERIFY',
    'GOOGLE_ACCOUNT_COUNT', 'ACCOUNT_A_CONTINUITY', 'ENROLL_RECEIPT',
})
REQUESTS = {
    ('POST', '/auth/v1/token?grant_type=password'): 'AUTH_LOGIN',
    ('POST', '/auth/v1/token?grant_type=refresh_token'): 'AUTH_REFRESH',
    ('GET', '/auth/v1/user'): 'AUTH_USER',
    ('POST', '/rest/v1/rpc/' + REVIEW): 'ENROLL_REVIEW',
    ('POST', '/rest/v1/rpc/' + ENROLL): 'ENROLL_APPLY',
    ('POST', '/rest/v1/rpc/' + LIFECYCLE): 'LIFECYCLE_APPLY',
    ('POST', '/rest/v1/rpc/' + STATE): 'ACCESS_READBACK',
}
COMMANDS = {
    ('supabase', '--version'): 'SUPABASE_VERSION',
    ('supabase', 'init'): 'SUPABASE_INIT',
    ('supabase', 'start'): 'SUPABASE_START',
    ('supabase', 'status'): 'SUPABASE_STATUS',
    ('supabase', 'stop'): 'SUPABASE_STOP',
    ('docker', 'info'): 'DOCKER_INFO',
    ('docker', 'network', 'create'): 'DOCKER_NETWORK_CREATE',
    ('docker', 'network', 'inspect'): 'DOCKER_NETWORK_INSPECT',
    ('docker', 'network', 'rm'): 'DOCKER_NETWORK_REMOVE',
    ('docker', 'inspect'): 'DOCKER_CONTAINER_INSPECT',
    ('docker', 'exec'): 'DATABASE_SQL',
    ('docker', 'ps'): 'DOCKER_CONTAINER_LIST',
    ('docker', 'volume', 'ls'): 'DOCKER_VOLUME_LIST',
}


def safe_stage(stage):
    return stage if type(stage) is str and stage in STAGES else 'LOCAL_OPERATION'


def emit_diagnostic(message, *, error=False):
    # A disconnected terminal must not prevent cleanup or replace its cause.
    try:
        print(message, file=sys.stderr if error else sys.stdout, flush=True)
    except (OSError, ValueError):
        pass


def set_stage(local, stage):
    require(stage in STAGES, 'Unknown private local stage')
    local._stage = stage
    emit_diagnostic('OL3A3_Z4B_STAGE: ' + stage)


def failure_reason(exc):
    # Never format an exception: TimeoutExpired can carry command/output secrets.
    for kind, label in ((subprocess.TimeoutExpired, 'TIMEOUT'),
                        (KeyboardInterrupt, 'INTERRUPTED'),
                        (FileNotFoundError, 'EXECUTABLE_OR_FILE_MISSING'),
                        (PermissionError, 'PERMISSION_DENIED'),
                        (OSError, 'OS_ERROR'), (RuntimeError, 'RUNTIME_ERROR')):
        if isinstance(exc, kind):
            return label
    return 'LOCAL_FAILURE'


def report_failure(stage, exc, *, cleanup=False):
    marker = 'OL3A3_Z4B_CLEANUP_STOP' if cleanup else 'OL3A3_Z4B_STAGE_STOP'
    emit_diagnostic(marker + ': stage=' + safe_stage(stage) + ' reason=' + failure_reason(exc),
                    error=True)


def check_source():
    def git(*args):
        return subprocess.check_output(['git', *args], cwd=ROOT, text=True)
    changes = git('diff', '--name-status', BASE, 'HEAD').splitlines()
    require(set(changes) == {'A\t' + p for p in EXPECTED}, 'Z4B scope drift; use the exact reviewed checkpoint')
    git('diff', '--check', BASE, 'HEAD')
    patch = git('diff', '--name-status', PORT_BASE, 'HEAD').splitlines()
    require(set(patch) == {('A\t' if p.endswith('/z4b_ports.py') else 'M\t') + p
                           for p in EXPECTED}, 'Z4B-R1 patch scope drift')
    diagnostic_patch = git('diff', '--name-status', DIAGNOSTIC_BASE, 'HEAD').splitlines()
    require(set(diagnostic_patch) == {'M\t' + p for p in DIAGNOSTIC_PATHS},
            'Z4B-R2 diagnostic patch scope drift')
    manual_patch = git('diff', '--name-status', MANUAL_SESSION_BASE, 'HEAD').splitlines()
    require(set(manual_patch) == {'M\t' + p for p in DIAGNOSTIC_PATHS},
            'Z4B-R3 manual session patch scope drift')
    require(subprocess.run(['git', 'diff', '--quiet', 'HEAD'], cwd=ROOT).returncode == 0,
            'Tracked checkout has unreviewed changes')
    check_previous_source()
    print('OL3A3_Z4B_SOURCE_PASS: exact additive scope, inactive bundle and reviewed app unchanged', flush=True)


def overlay_config(config, client_id):
    # Match the CLI v2.76.8 init template exactly. Never accept a URL argument
    # or a linked/edited project config. Only the private temporary config changes.
    require(re.fullmatch(r'[A-Za-z0-9_-]{1,160}\.apps\.googleusercontent\.com', client_id) is not None,
            'Expected a dedicated Google web client ID')
    before = tomllib.loads(config)
    auth = before['auth']
    require(auth['enabled'] and auth['enable_signup'] and auth['enable_refresh_token_rotation']
            and not auth['enable_anonymous_sign_ins'] and not auth['enable_manual_linking']
            and 'google' not in auth.get('external', {})
            and all(not p.get('enabled') for p in auth.get('external', {}).values()),
            'Unexpected local Auth or provider config')
    result = once(config, r'(?m)^site_url = "http://127\.0\.0\.1:3000"$',
                  'site_url = "' + ORIGIN + '"')
    result = once(result, r'(?m)^additional_redirect_urls = \["https://127\.0\.0\.1:3000"\]$',
                  'additional_redirect_urls = ["' + ORIGIN + '"]')
    result += (
        '\n[auth.external.google]\n'
        'enabled = true\nclient_id = "' + client_id + '"\n'
        'secret = "env(' + SECRET_ENV + ')"\n'
        'redirect_uri = "' + CALLBACK + '"\n'
        'url = ""\nskip_nonce_check = false\nemail_optional = false\n'
    )
    expected = before
    expected['auth']['site_url'] = ORIGIN
    expected['auth']['additional_redirect_urls'] = [ORIGIN]
    expected['auth'].setdefault('external', {})['google'] = {
        'enabled': True, 'client_id': client_id, 'secret': 'env(' + SECRET_ENV + ')',
        'redirect_uri': CALLBACK, 'url': '', 'skip_nonce_check': False, 'email_optional': False,
    }
    require(tomllib.loads(result) == expected, 'Unexpected config changes')
    return result


class GoogleLocal(PortLocal):
    def __init__(self, work, client_id, client_secret):
        super().__init__(work)
        self._google_id = client_id
        self._google_secret = client_secret
        self._stage = 'LOCAL_OPERATION'

    def run(self, *args, data=None, timeout=60, check=True):
        # CLI/Docker/SQL output may include OAuth credentials, real test email
        # or callback details. Keep it in process memory; never echo stderr.
        command = next((label for prefix, label in COMMANDS.items()
                        if args[:len(prefix)] == prefix), 'LOCAL_SUBPROCESS')
        stage = safe_stage(self._stage)
        limit = (format(timeout, 'g') if type(timeout) in (int, float)
                 and 0 <= timeout <= 3600 else 'UNAVAILABLE')
        detail = 'stage=' + stage + ' command=' + command + ' timeout_s=' + limit
        if stage == 'STACK_START':
            emit_diagnostic('OL3A3_Z4B_COMMAND_BEGIN: ' + detail)
        try:
            p = super().run(*args, data=data, timeout=timeout, check=False)
        except (Exception, KeyboardInterrupt) as exc:
            emit_diagnostic('OL3A3_Z4B_COMMAND_STOP: ' + detail + ' reason=' + failure_reason(exc),
                            error=True)
            raise
        # A missing network is expected at the end of cleanup (check=False).
        # A failed scoped stop still needs a diagnostic before cleanup rejects it.
        if p.returncode and (check or command == 'SUPABASE_STOP'):
            code = str(p.returncode) if type(p.returncode) is int else 'UNAVAILABLE'
            emit_diagnostic('OL3A3_Z4B_COMMAND_STOP: ' + detail + ' reason=EXIT exit_code=' + code,
                            error=True)
        require(not check or p.returncode == 0, 'Private local subprocess failed')
        return p

    def request(self, method, path, *, key, bearer=None, body=None):
        # Preserve PortLocal's per-request loopback/container verification.
        # Only administrative requests expect HTTP 200; smoke tests include
        # deliberate denials and must not produce failure diagnostics here.
        result = super().request(method, path, key=key, bearer=bearer, body=body)
        status = result[0]
        stage = safe_stage(self._stage)
        if stage in HTTP_STAGES and (type(status) is not int or status != 200):
            code = str(status) if type(status) is int and 100 <= status <= 599 else 'UNAVAILABLE'
            request = REQUESTS.get((method, path), 'LOCAL_REQUEST')
            emit_diagnostic('OL3A3_Z4B_HTTP_STOP: stage=' + stage + ' request=' + request
                            + ' status=' + code, error=True)
        return result

    def cli(self, *args, **kwargs):
        command = args[0]
        if command == 'start':
            conf = self.work / 'supabase/config.toml'
            require(self.network_created and self.initialized
                    and not (self.work / 'supabase/.temp/project-ref').exists(),
                    'Expected newly initialized unlinked local fixture')
            conf.write_text(overlay_config(conf.read_text(), self._google_id))
        if command in ('start', 'status', 'stop'):
            self.env[SECRET_ENV] = self._google_secret
        try:
            return super().cli(*args, **kwargs)
        finally:
            self.env.pop(SECRET_ENV, None)


def observed(local, instruction):
    set_stage(local, 'USER_OBSERVATIONS')
    print('\n' + instruction, flush=True)
    require(input('Type PASS only after observing the required result (anything else aborts): ').strip() == 'PASS',
            'Operator did not confirm this observation')
    print('OL3A3_Z4B_USER_OBSERVED', flush=True)


def google_identities(local, expected_emails):
    # Query only this disposable Auth DB; never print identity data. Do not
    # interpolate personal email into SQL, shell arguments or diagnostic logs.
    set_stage(local, 'GOOGLE_INVENTORY')
    rows = json.loads(local.pg("""SELECT coalesce(jsonb_agg(jsonb_build_object(
      'uid',u.id,'email',u.email,'confirmed',u.email_confirmed_at IS NOT NULL,
      'signed_in',u.last_sign_in_at IS NOT NULL,
      'provider_email',i.identity_data->>'email',
      'verified',i.identity_data->>'email_verified')),'[]'::jsonb)
      FROM auth.users u JOIN auth.identities i ON i.user_id=u.id
      WHERE i.provider='google';"""))
    set_stage(local, 'GOOGLE_ACCOUNT_SET')
    require(len(rows) == len(expected_emails) and
            {row['email'] for row in rows} == set(expected_emails),
            'Unexpected Google account inventory; stop without admission')
    set_stage(local, 'GOOGLE_IDENTITY_VERIFY')
    for row in rows:
        require(row['confirmed'] and row['signed_in'] and row['verified'] == 'true'
                and row['provider_email'] == row['email']
                and str(uuid.UUID(row['uid'])) == row['uid'],
                'Local native Auth Google identity not verified')
    set_stage(local, 'GOOGLE_ACCOUNT_COUNT')
    require(local.pg('SELECT count(*) FROM auth.users;') == str(9 + len(expected_emails)),
            'Unexpected additional Auth account')
    return {row['email']: row['uid'] for row in rows}


def refresh_admin(local, admin):
    # Human observations can outlive the separate fictional administrator's
    # access token. Reuse the strict native Auth identity/session/rotation
    # checks; retain the latest credentials only after they all pass. A failed
    # refresh aborts the run, and no administrative write is retried.
    set_stage(local, 'ADMIN_REFRESH')
    admin.update(refresh_session(local, admin))


def admit(local, admin, person, lang):
    refresh_admin(local, admin)
    a = admin['access']
    set_stage(local, 'ENROLL_REVIEW')
    review = rpc(local, a, REVIEW, person)
    require(review.get('uid') == person['p_uid'] and review.get('actor_id') == admin['uid']
            and review.get('expected_revision') == 0 and review.get('feature') == 'chart',
            'Fresh restricted enrollment review mismatch')
    set_stage(local, 'ENROLL_APPLY')
    receipt = rpc(local, a, ENROLL, dict(person, p_review_digest=review['review_digest'],
                  p_review_reference='Consenting disposable Z4B Google identity',
                  p_expected_revision=0, **selection(lang, features=False)))
    set_stage(local, 'ENROLL_RECEIPT')
    require(receipt.get('uid') == person['p_uid'] and receipt.get('actor_id') == admin['uid']
            and receipt.get('revision') == 1 and receipt.get('state') == 'active'
            and receipt.get('mode') == 'restricted', 'Restricted enrollment receipt mismatch')
    set_stage(local, 'ENROLL_READBACK')
    require(state(local, a, person)['languages'] == [lang], 'Restricted grant readback mismatch')
    print('OL3A3_Z4B_LOCAL_ENROLL_PASS: reviewed R1A Chart-only enrollment', flush=True)
    return receipt['revision']


def lifecycle(local, admin, person, rev, dest):
    require(dest in LIFECYCLE_STAGES, 'Unexpected local lifecycle destination')
    refresh_admin(local, admin)
    args = dict(person, p_expected_revision=rev, p_to_state=dest)
    if dest == 'active':
        args.update(selection('my'))
    set_stage(local, LIFECYCLE_STAGES[dest])
    receipt = rpc(local, admin['access'], LIFECYCLE, args)
    require(receipt.get('state') == dest and receipt.get('revision') == rev + 1,
            'Local lifecycle receipt mismatch')
    set_stage(local, LIFECYCLE_STAGES[dest] + '_READBACK')
    current = state(local, admin['access'], person)
    require(current.get('state') == dest and current.get('revision') == rev + 1,
            'Local lifecycle readback mismatch')
    return rev + 1


def start_page(local):
    # No OAuth secret, account identifier, service key or administrator bearer
    # is inherited by the browser app server. Only local public anon key via stdin.
    server = subprocess.Popen(['node', str(ROOT / SCRIPT)], cwd=ROOT, env=local.env,
                              stdin=subprocess.PIPE, text=True)
    local._page_server = server
    try:
        server.stdin.write(json.dumps({'api': API, 'anon': local.anon}))
        server.stdin.close()
        for _ in range(60):
            require(server.poll() is None, 'Local app server exited')
            try:
                with local.http.open(ORIGIN + '__z4b-ready', timeout=1) as res:
                    if res.status == 200 and res.read() == b'Z4B_READY':
                        return server
            except OSError:
                pass
            time.sleep(1)
        raise RuntimeError('Private local app server did not become ready')
    except BaseException:
        try:
            stop_page(server)
            local._page_server = None
        except (Exception, KeyboardInterrupt) as exc:
            # Keep the handle for the outer cleanup; preserve the startup error.
            report_failure('PAGE_STOP', exc, cleanup=True)
        raise


def stop_page(server):
    if server is not None and server.poll() is None:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()
            server.wait(timeout=5)


def cleanup_manual(local, server, emails, *, primary_failure=False):
    # Attempt both cleanups even if the first one fails. Always release
    # in-process credential references; no broad Docker cleanup fallback.
    failure = None
    if server is None:
        server = vars(local).get('_page_server')
    try:
        for stage, action in (('PAGE_STOP', lambda: stop_page(server)),
                              ('STACK_STOP', local.cleanup)):
            set_stage(local, stage)
            try:
                action()
                if stage == 'PAGE_STOP':
                    local._page_server = None
            except (Exception, KeyboardInterrupt) as exc:
                report_failure(stage, exc, cleanup=True)
                if failure is None:
                    failure = exc
    finally:
        local._google_id = ''
        local._google_secret = ''
        local.env.pop(SECRET_ENV, None)
        emails.clear()
    if failure is not None and not primary_failure:
        raise failure


def run_manual():
    require(sys.stdin.isatty() and sys.stdout.isatty() and not os.environ.get('GITHUB_ACTIONS')
            and not os.environ.get('CI'), 'Use an interactive private Linux/WSL terminal, never CI')
    require(input('Dedicated dev client, two consenting test identities, no hosted project or public exposure. Type APPROVE-Z4B: ')
            == 'APPROVE-Z4B', 'Manual Google test not approved')
    require((ROOT / 'node_modules/@supabase/supabase-js/package.json').is_file(),
            'Install the existing npm lockfile first')
    require_free_ports()
    client_id = getpass.getpass('Development web client ID (hidden): ').strip()
    client_secret = getpass.getpass('Development client secret (hidden): ')
    require(re.fullmatch(r'[A-Za-z0-9_-]{1,160}\.apps\.googleusercontent\.com', client_id) is not None,
            'Invalid development client ID format')
    require(12 <= len(client_secret) <= 512 and not any(c.isspace() for c in client_secret),
            'Invalid development secret format')
    emails = [getpass.getpass('Consenting development Google account ' + name + ' email (hidden): ').strip().lower()
              for name in ('A / Japanese', 'B / Burmese')]
    require(len(set(emails)) == 2 and all(re.fullmatch(r'[^@\s]+@[^@\s]+', e)
            and not e.endswith('@example.invalid') for e in emails), 'Two distinct development emails required')
    with tempfile.TemporaryDirectory(prefix='kg-ol3a3-z4b-') as temp:
        local = GoogleLocal(Path(temp), client_id, client_secret)
        del client_id, client_secret
        server = None
        failed = False
        try:
            print('Disposable project: ' + local.project, flush=True)
            set_stage(local, 'STACK_START')
            local.start()
            set_stage(local, 'PROVISION')
            ids = local.provision()
            set_stage(local, 'FIXTURE_CORRECTION')
            local.pg((ROOT / 'sql/kg-chart-ol3a3-z2a-gateway-conflicts.sql').read_text())
            set_stage(local, 'HTTP_SMOKE')
            local.smoke(ids)
            # Synthetic activation is still subject to the original nine-fictional-user guard.
            # It occurs BEFORE any consenting real Google development identity is created.
            set_stage(local, 'FIXTURE_ACTIVATION')
            activate_fixture_only(local)
            set_stage(local, 'HISTORY_CHECK')
            history = digest_rows(local, ['public.' + t for t in HISTORY_TABLES])
            set_stage(local, 'ADMIN_LOGIN')
            admin = login(local, ids, 'admin')
            set_stage(local, 'IDENTITY_CHECK')
            google_identities(local, [])
            set_stage(local, 'APP_START')
            server = start_page(local)
            print('Open ' + ORIGIN + ' in a fresh private browser window on this PC; no phone/LAN/tunnel.', flush=True)
            observed(local, 'Click Continue with Google, cancel before consent, return to the local page; Check session shows SIGNED OUT and no Chart.')
            google_identities(local, [])
            observed(local, 'Sign in with development account A through real Google consent/callback. Observe KG Chart unapproved denial, then Check session shows SIGNED OUT.')
            a_ids = google_identities(local, emails[:1])
            a = {'p_uid': a_ids[emails[0]], 'p_email': emails[0]}
            admit(local, admin, a, 'ja')
            observed(local, 'Sign in again with A, select Food. Check session shows GOOGLE CHART JA PASS and actual Japanese-only vocabulary. Reload and repeat check.')
            observed(local, 'Use Refresh session in local test panel. Observe REFRESH ROTATION PASS. Reselect Food and wait for the vocabulary cards, then use Check session and observe GOOGLE CHART JA PASS.')
            observed(local, 'Sign out. Check session shows SIGNED OUT; reload, verify no Chart. In the SAME private window sign in with account B; observe unapproved denial and SIGNED OUT.')
            both = google_identities(local, emails)
            set_stage(local, 'ACCOUNT_A_CONTINUITY')
            require(both[emails[0]] == a['p_uid'], 'Account A identity changed')
            b = {'p_uid': both[emails[1]], 'p_email': emails[1]}
            rev = admit(local, admin, b, 'my')
            observed(local, 'Sign in again with B, select Food. Check session shows GOOGLE CHART MY PASS, Burmese-only vocabulary and no Japanese lesson. Reload and repeat.')
            rev = lifecycle(local, admin, b, rev, 'disabled')
            observed(local, 'Click Refresh access, verify blocked UI and no old lesson. Check session shows GOOGLE CLOSED PASS (not a transport error).')
            rev = lifecycle(local, admin, b, rev, 'active')
            observed(local, 'Click Refresh access; select Food and verify GOOGLE CHART MY PASS again.')
            lifecycle(local, admin, b, rev, 'revoked')
            observed(local, 'Click Refresh access; verify blocked UI and no lesson. Check session shows GOOGLE CLOSED PASS. Sign out, reload, verify SIGNED OUT.')
            observed(local, 'Sign in again with A in the same window, select Food; verify GOOGLE CHART JA PASS. Sign out, reload, verify SIGNED OUT. Close the private window.')
            google_identities(local, emails)
            set_stage(local, 'FINAL_CHECKS')
            require(digest_rows(local, ['public.' + t for t in HISTORY_TABLES]) == history,
                    'Retained fixture history changed')
            require(local.pg("SELECT count(*)=0 FROM kg_chart_ol1b_private.operation_context;") == 't',
                    'Managed operation context leaked')
            print('OL3A3_Z4B_MANUAL_OBSERVATIONS_COMPLETE: user-assisted PC observations and local DB receipts; physical devices/hosting separate', flush=True)
        except (Exception, KeyboardInterrupt) as exc:
            failed = True
            report_failure(local._stage, exc)
            raise
        finally:
            cleanup_manual(local, server, emails, primary_failure=failed)
    print('Remove the development OAuth client/test users when finished; do not report credentials or raw browser logs.', flush=True)


def check_ports_local():
    # This automated check runs only on disposable GitHub-hosted runners,
    # not the user's machine. Hold the old ports as a simulated second app;
    # the actual native KG stack must not touch or require them.
    from contextlib import ExitStack
    require(os.environ.get('GITHUB_ACTIONS') == 'true'
            and os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted',
            'Native coexistence test is restricted to disposable CI')
    with ExitStack() as stack:
        sentinels = []
        for port in sorted(DEFAULT_PORTS):
            s = stack.enter_context(socket.socket())
            s.bind(('127.0.0.1', port))
            s.listen(4)
            sentinels.append(s)
        with tempfile.TemporaryDirectory(prefix='kg-ol3a3-z4b-r1-ci-') as temp:
            local = PortLocal(Path(temp))
            server = None
            failed = False
            try:
                local.start()
                ids = local.provision()
                local.pg((ROOT / 'sql/kg-chart-ol3a3-z2a-gateway-conflicts.sql').read_text())
                local.smoke(ids)
                activate_fixture_only(local)
                admin = login(local, ids, 'admin')
                refresh_admin(local, admin)
                refresh_admin(local, admin)
                print('OL3A3_Z4B_R3_ADMIN_REFRESH_PASS: fictional administrator native identity, session continuity and consecutive rotation; no Google', flush=True)
                server = start_page(local)
                with local.http.open(ORIGIN + '__z4b-ready', timeout=5) as res:
                    require(res.status == 200 and res.read() == b'Z4B_READY',
                            'Alternate local app did not respond')
                require(all(s.getsockname()[1] in DEFAULT_PORTS for s in sentinels),
                        'Default-port sentinel missing')
                print('OL3A3_Z4B_R1_COEXISTENCE_PASS: real alternate native stack, HTTP smoke and app; old ports occupied', flush=True)
            except (Exception, KeyboardInterrupt):
                failed = True
                raise
            finally:
                cleanup_manual(local, server, [], primary_failure=failed)
        for s in sentinels:
            with socket.socket() as probe:
                probe.settimeout(2)
                require(probe.connect_ex(s.getsockname()) == 0,
                        'Default-port sentinel no longer reachable after cleanup')
            c, _ = s.accept()
            c.close()
        print('OL3A3_Z4B_R1_CLEANUP_PASS: default-port listeners preserved; KG stack removed', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--check-source', action='store_true')
    group.add_argument('--run-manual', action='store_true')
    group.add_argument('--check-ports-local', action='store_true')
    args = parser.parse_args()
    check_source()
    if args.run_manual:
        run_manual()
    elif args.check_ports_local:
        check_ports_local()


if __name__ == '__main__':
    try:
        main()
    except (Exception, KeyboardInterrupt) as exc:
        # Source-only checks run before any credential prompts. Preserve the
        # exact diagnostic there; never print raw manual OAuth/DB exceptions.
        if sys.argv[1:] == ['--check-source']:
            print('OL3A3_Z4B_SOURCE_STOP: ' + str(exc), file=sys.stderr)
        print('OL3A3_Z4B_STOP: ' + type(exc).__name__ + '; no acceptance claimed', file=sys.stderr)
        sys.exit(1)
