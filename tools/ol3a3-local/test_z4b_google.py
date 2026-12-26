"""Credential-free config and failure tests. Never start Docker or contact Google."""
from contextlib import ExitStack, redirect_stderr, redirect_stdout
import base64
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
import tomllib

from unittest.mock import Mock, patch

from z4b_google import (overlay_config, ORIGIN, CALLBACK, SECRET_ENV, cleanup_manual,
                        GoogleLocal, set_stage, run_manual, start_page)
from z4b_ports import overlay_ports, require_free_ports, PORT_FIELDS, KG_PORTS, DEFAULT_PORTS
import z4b_google as google
from z2_acceptance import REVIEW, ENROLL, LIFECYCLE, STATE, jwt_claims
import socket

TEMPLATE = """[auth]
enabled = true
site_url = "http://127.0.0.1:3000"
additional_redirect_urls = ["https://127.0.0.1:3000"]
enable_signup = true
enable_refresh_token_rotation = true
enable_anonymous_sign_ins = false
enable_manual_linking = false
[auth.external.apple]
enabled = false
[analytics]
enabled = false
"""
CLIENT = 'fictional-dev.apps.googleusercontent.com'


class ConfigTest(unittest.TestCase):
    def test_exact_local_config(self):
        result = tomllib.loads(overlay_config(TEMPLATE, CLIENT))
        self.assertEqual(result['auth']['site_url'], ORIGIN)
        self.assertEqual(result['auth']['additional_redirect_urls'], [ORIGIN])
        self.assertEqual(result['auth']['external']['google'], {
            'enabled': True, 'client_id': CLIENT, 'secret': 'env(' + SECRET_ENV + ')',
            'redirect_uri': CALLBACK, 'url': '', 'skip_nonce_check': False,
            'email_optional': False,
        })
        self.assertFalse(result['auth']['external']['apple']['enabled'])
        self.assertFalse(result['analytics']['enabled'])

    def test_refuse_nonlocal_or_wildcard_redirect(self):
        for altered in (TEMPLATE.replace('http://127.0.0.1:3000', 'https://example.invalid'),
                        TEMPLATE.replace('https://127.0.0.1:3000', 'https://**')):
            with self.assertRaises(RuntimeError):
                overlay_config(altered, CLIENT)

    def test_refuse_unsafe_provider_or_signup(self):
        for altered in (TEMPLATE.replace('enable_anonymous_sign_ins = false', 'enable_anonymous_sign_ins = true'),
                        TEMPLATE.replace('enable_manual_linking = false', 'enable_manual_linking = true'),
                        TEMPLATE.replace('[auth.external.apple]\nenabled = false', '[auth.external.apple]\nenabled = true'),
                        TEMPLATE + '\n[auth.external.google]\nenabled = false\n'):
            with self.assertRaises(RuntimeError):
                overlay_config(altered, CLIENT)

    def test_refuse_config_injection(self):
        for client in ('', 'https://example.invalid', 'bad"\nsecret="secret', 'prod.apps.googleusercontent.com\n'):
            with self.assertRaises(RuntimeError):
                overlay_config(TEMPLATE, client)


PORT_TEMPLATE = """[api]
port = 54321
[db]
port = 54322
shadow_port = 54320
[db.pooler]
port = 54329
[studio]
port = 54323
[inbucket]
port = 54324
[edge_runtime]
inspector_port = 8083
[analytics]
port = 54327
"""


class AlternatePortsTest(unittest.TestCase):
    def test_exact_pinned_fields(self):
        actual = tomllib.loads(overlay_ports(PORT_TEMPLATE))
        for section, key, old, new in PORT_FIELDS:
            table = actual
            for part in section.split('.'):
                table = table[part]
            self.assertEqual(table[key], new)
        self.assertFalse(KG_PORTS & DEFAULT_PORTS)

    def test_refuse_changed_template(self):
        for _, _, old, _ in PORT_FIELDS:
            with self.assertRaises(RuntimeError):
                overlay_ports(PORT_TEMPLATE.replace(' = ' + str(old), ' = 12345'))
        with self.assertRaises(RuntimeError):
            overlay_ports(PORT_TEMPLATE.replace('[api]', '[unexpected]'))

    def test_refuse_occupied_reserved_port(self):
        with socket.socket() as blocker:
            blocker.bind(('127.0.0.1', 15300))
            blocker.listen()
            with self.assertRaisesRegex(RuntimeError, '15300'):
                require_free_ports()


class CleanupTest(unittest.TestCase):
    def test_stack_cleanup_even_when_page_stop_fails(self):
        local = Mock()
        local._google_secret = 'fictional-secret'
        emails = ['fictional@example.invalid']
        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()), \
                patch('z4b_google.stop_page', side_effect=RuntimeError('page stop failed')):
            with self.assertRaises(RuntimeError):
                cleanup_manual(local, Mock(), emails)
        local.cleanup.assert_called_once_with()
        self.assertEqual(local._google_secret, '')
        self.assertEqual(emails, [])

    def test_clear_private_values_even_when_stack_cleanup_fails(self):
        local = Mock()
        local._google_secret = 'fictional-secret'
        local.cleanup.side_effect = RuntimeError('stack cleanup failed')
        emails = ['fictional@example.invalid']
        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()), \
                patch('z4b_google.stop_page') as stop:
            with self.assertRaises(RuntimeError):
                cleanup_manual(local, None, emails)
        stop.assert_called_once_with(None)
        self.assertEqual(local._google_secret, '')
        self.assertEqual(emails, [])


PRIVATE = 'FICTIONAL_SECRET_SENTINEL_42'
PRIVATE_EMAIL = 'diagnostic-private@example.invalid'
PRIVATE_URL = 'https://example.invalid/callback?code=FICTIONAL_CALLBACK_SENTINEL'
PRIVATE_PAYLOAD = '\n'.join((PRIVATE, PRIVATE_EMAIL, PRIVATE_URL))


class DiagnosticsTest(unittest.TestCase):
    def setUp(self):
        self.contexts = ExitStack()
        self.addCleanup(self.contexts.close)
        self.directory = Path(self.contexts.enter_context(tempfile.TemporaryDirectory()))
        self.stdout, self.stderr = io.StringIO(), io.StringIO()
        self.contexts.enter_context(redirect_stdout(self.stdout))
        self.contexts.enter_context(redirect_stderr(self.stderr))
        self.local = GoogleLocal(self.directory, CLIENT, PRIVATE)

    def assert_no_private_output(self):
        output = self.stdout.getvalue() + self.stderr.getvalue()
        for private in (PRIVATE, PRIVATE_EMAIL, PRIVATE_URL, CLIENT):
            self.assertNotIn(private, output)

    def test_timeout_identifies_operation_without_exception_contents(self):
        cases = (
            (('supabase', 'start', '--network-id', PRIVATE), 'SUPABASE_START', 540),
            (('supabase', '--version'), 'SUPABASE_VERSION', 60),
            (('docker', 'inspect', PRIVATE), 'DOCKER_CONTAINER_INSPECT', 60),
            (('docker', 'exec', '-i', PRIVATE, 'psql'), 'DATABASE_SQL', 150),
        )
        self.local.env[SECRET_ENV] = PRIVATE
        for args, label, timeout in cases:
            with self.subTest(command=label):
                failure = subprocess.TimeoutExpired(args, timeout, output=PRIVATE_PAYLOAD,
                                                    stderr=PRIVATE_PAYLOAD)
                set_stage(self.local, 'STACK_START')
                with patch('foundation.subprocess.run', side_effect=failure) as execute:
                    with self.assertRaises(subprocess.TimeoutExpired) as raised:
                        self.local.run(*args, data=PRIVATE_PAYLOAD, timeout=timeout)
                self.assertIs(raised.exception, failure)
                self.assertIn('stage=STACK_START command=' + label +
                              ' timeout_s=' + str(timeout) + ' reason=TIMEOUT',
                              self.stderr.getvalue())
                self.assertEqual(execute.call_args.kwargs['timeout'], timeout)
                self.assertTrue(execute.call_args.kwargs['capture_output'])
                self.assertEqual(execute.call_args.kwargs['input'], PRIVATE_PAYLOAD)
                self.assert_no_private_output()

    def test_nonzero_exit_reports_only_numeric_status(self):
        result = subprocess.CompletedProcess(('supabase', 'start', PRIVATE), 17,
                                             PRIVATE_PAYLOAD, PRIVATE_PAYLOAD)
        set_stage(self.local, 'STACK_START')
        with patch('foundation.subprocess.run', return_value=result):
            with self.assertRaisesRegex(RuntimeError, '^Private local subprocess failed$'):
                self.local.run('supabase', 'start', PRIVATE)
        self.assertIn('command=SUPABASE_START timeout_s=60 reason=EXIT exit_code=17',
                      self.stderr.getvalue())
        self.assert_no_private_output()

    def test_unknown_command_stage_and_timeout_do_not_echo_values(self):
        self.local._stage = PRIVATE_EMAIL
        failure = subprocess.TimeoutExpired([PRIVATE_URL, PRIVATE], PRIVATE,
                                            output=PRIVATE_PAYLOAD, stderr=PRIVATE_PAYLOAD)
        with patch('foundation.subprocess.run', side_effect=failure):
            with self.assertRaises(subprocess.TimeoutExpired):
                self.local.run(PRIVATE_URL, PRIVATE, timeout=PRIVATE)
        self.assertIn('stage=LOCAL_OPERATION command=LOCAL_SUBPROCESS '
                      'timeout_s=UNAVAILABLE reason=TIMEOUT', self.stderr.getvalue())
        self.assert_no_private_output()

    def test_os_failures_and_interrupts_preserve_safe_categories(self):
        for failure, reason in (
            (FileNotFoundError(2, PRIVATE_PAYLOAD, PRIVATE_URL), 'EXECUTABLE_OR_FILE_MISSING'),
            (PermissionError(13, PRIVATE_PAYLOAD, PRIVATE_URL), 'PERMISSION_DENIED'),
            (OSError(PRIVATE_PAYLOAD), 'OS_ERROR'),
            (KeyboardInterrupt(PRIVATE_PAYLOAD), 'INTERRUPTED'),
        ):
            with self.subTest(reason=reason):
                with patch('foundation.subprocess.run', side_effect=failure):
                    with self.assertRaises(type(failure)) as raised:
                        self.local.run('supabase', '--version')
                self.assertIs(raised.exception, failure)
                self.assertIn('reason=' + reason, self.stderr.getvalue())
                self.assert_no_private_output()

    def test_expected_missing_network_is_not_a_failure_diagnostic(self):
        result = subprocess.CompletedProcess(('docker', 'network', 'inspect', PRIVATE), 1,
                                             '', PRIVATE_PAYLOAD)
        set_stage(self.local, 'STACK_STOP')
        with patch('foundation.subprocess.run', return_value=result):
            self.assertIs(self.local.run('docker', 'network', 'inspect', PRIVATE,
                                         check=False), result)
        self.assertEqual(self.stderr.getvalue(), '')
        self.assert_no_private_output()

    def test_unchecked_stop_failure_is_reported_for_cleanup(self):
        result = subprocess.CompletedProcess(('supabase', 'stop'), 9,
                                             PRIVATE_PAYLOAD, PRIVATE_PAYLOAD)
        set_stage(self.local, 'STACK_STOP')
        with patch('foundation.subprocess.run', return_value=result):
            self.assertIs(self.local.run('supabase', 'stop', check=False, timeout=120), result)
        self.assertIn('stage=STACK_STOP command=SUPABASE_STOP timeout_s=120 '
                      'reason=EXIT exit_code=9', self.stderr.getvalue())
        self.assert_no_private_output()

    def test_successful_commands_outside_startup_are_quiet(self):
        result = subprocess.CompletedProcess(('docker', 'exec'), 0,
                                             PRIVATE_PAYLOAD, PRIVATE_PAYLOAD)
        self.local._stage = 'HTTP_SMOKE'
        with patch('foundation.subprocess.run', return_value=result):
            self.assertIs(self.local.run('docker', 'exec', PRIVATE), result)
        self.assertEqual(self.stdout.getvalue(), '')
        self.assertEqual(self.stderr.getvalue(), '')

    def test_cli_timeout_always_removes_secret_from_child_environment(self):
        config = self.directory / 'supabase/config.toml'
        config.parent.mkdir()
        config.write_text(TEMPLATE)
        self.local.initialized = self.local.network_created = True
        for command in ('start', 'status', 'stop'):
            with self.subTest(command=command):
                failure = subprocess.TimeoutExpired([PRIVATE], 60, stderr=PRIVATE_PAYLOAD)

                def fail_with_private_environment(*args, **kwargs):
                    self.assertEqual(kwargs['env'][SECRET_ENV], PRIVATE)
                    raise failure

                with patch('foundation.subprocess.run', side_effect=fail_with_private_environment):
                    with self.assertRaises(subprocess.TimeoutExpired) as raised:
                        self.local.cli(command)
                self.assertIs(raised.exception, failure)
                self.assertNotIn(SECRET_ENV, self.local.env)
                self.assert_no_private_output()

    def test_both_cleanup_failures_reported_and_first_preserved(self):
        for primary_failure in (False, True):
            with self.subTest(primary_failure=primary_failure):
                self.local._google_id, self.local._google_secret = CLIENT, PRIVATE
                self.local.env[SECRET_ENV] = PRIVATE
                emails = [PRIVATE_EMAIL]
                page_failure = RuntimeError(PRIVATE_PAYLOAD)
                stack_failure = subprocess.TimeoutExpired([PRIVATE], 120, stderr=PRIVATE_PAYLOAD)
                with patch('z4b_google.stop_page', side_effect=page_failure), \
                        patch.object(self.local, 'cleanup', side_effect=stack_failure) as clean:
                    if primary_failure:
                        cleanup_manual(self.local, Mock(), emails, primary_failure=True)
                    else:
                        with self.assertRaises(RuntimeError) as raised:
                            cleanup_manual(self.local, Mock(), emails)
                        self.assertIs(raised.exception, page_failure)
                clean.assert_called_once_with()
                self.assertIn('OL3A3_Z4B_CLEANUP_STOP: stage=PAGE_STOP reason=RUNTIME_ERROR',
                              self.stderr.getvalue())
                self.assertIn('OL3A3_Z4B_CLEANUP_STOP: stage=STACK_STOP reason=TIMEOUT',
                              self.stderr.getvalue())
                self.assertEqual((self.local._google_id, self.local._google_secret, emails),
                                 ('', '', []))
                self.assertNotIn(SECRET_ENV, self.local.env)
                self.assert_no_private_output()

    def test_cleanup_interrupt_still_attempts_stack_and_clears_private_values(self):
        failure = KeyboardInterrupt(PRIVATE_PAYLOAD)
        emails = [PRIVATE_EMAIL]
        self.local.env[SECRET_ENV] = PRIVATE
        with patch('z4b_google.stop_page', side_effect=failure), \
                patch.object(self.local, 'cleanup') as clean:
            with self.assertRaises(KeyboardInterrupt) as raised:
                cleanup_manual(self.local, Mock(), emails)
        self.assertIs(raised.exception, failure)
        clean.assert_called_once_with()
        self.assertEqual((self.local._google_id, self.local._google_secret, emails), ('', '', []))
        self.assertNotIn(SECRET_ENV, self.local.env)
        self.assertIn('stage=PAGE_STOP reason=INTERRUPTED', self.stderr.getvalue())
        self.assert_no_private_output()

    def test_broken_diagnostic_streams_cannot_interrupt_cleanup_or_mask_failure(self):
        for primary_failure in (False, True):
            with self.subTest(primary_failure=primary_failure):
                self.local._google_id, self.local._google_secret = CLIENT, PRIVATE
                self.local.env[SECRET_ENV] = PRIVATE
                emails = [PRIVATE_EMAIL]
                page_failure = RuntimeError(PRIVATE_PAYLOAD)
                original = subprocess.TimeoutExpired([PRIVATE], 540, stderr=PRIVATE_PAYLOAD)
                broken_stdout, broken_stderr = Mock(), Mock()
                broken_stdout.write.side_effect = OSError(PRIVATE_PAYLOAD)
                broken_stderr.write.side_effect = OSError(PRIVATE_PAYLOAD)
                expected = original if primary_failure else page_failure
                with redirect_stdout(broken_stdout), redirect_stderr(broken_stderr), \
                        patch('z4b_google.stop_page', side_effect=page_failure) as stop, \
                        patch.object(self.local, 'cleanup') as clean:
                    with self.assertRaises(type(expected)) as raised:
                        if primary_failure:
                            try:
                                raise original
                            finally:
                                cleanup_manual(self.local, None, emails, primary_failure=True)
                        else:
                            cleanup_manual(self.local, None, emails)
                self.assertIs(raised.exception, expected)
                stop.assert_called_once_with(None)
                clean.assert_called_once_with()
                broken_stdout.write.assert_called()
                broken_stderr.write.assert_called()
                self.assertEqual((self.local._google_id, self.local._google_secret, emails),
                                 ('', '', []))
                self.assertNotIn(SECRET_ENV, self.local.env)
                self.assert_no_private_output()

    def test_manual_start_timeout_preserved_when_cleanup_succeeds_or_fails(self):
        for cleanup_failure in (None, RuntimeError(PRIVATE_PAYLOAD)):
            with self.subTest(cleanup_failed=cleanup_failure is not None):
                failure = subprocess.TimeoutExpired(['supabase', 'start', PRIVATE], 540,
                                                    output=PRIVATE_PAYLOAD, stderr=PRIVATE_PAYLOAD)
                self.exercise_manual_start_failure(failure, cleanup_failure)

    def test_manual_start_interrupt_still_cleans_up(self):
        self.exercise_manual_start_failure(KeyboardInterrupt(PRIVATE_PAYLOAD), None)

    def exercise_manual_start_failure(self, failure, cleanup_failure):
        self.local._google_id, self.local._google_secret = CLIENT, PRIVATE
        self.local.env[SECRET_ENV] = PRIVATE
        captured = []

        def clean_and_capture(local, server, emails, **kwargs):
            captured.append(emails)
            return cleanup_manual(local, server, emails, **kwargs)

        with ExitStack() as contexts:
            contexts.enter_context(patch.dict('os.environ', {}, clear=True))
            for target in ('sys.stdin.isatty', 'sys.stdout.isatty', 'Path.is_file'):
                contexts.enter_context(patch('z4b_google.' + target, return_value=True))
            contexts.enter_context(patch('builtins.input', return_value='APPROVE-Z4B'))
            contexts.enter_context(patch('z4b_google.getpass.getpass', side_effect=(
                CLIENT, PRIVATE, 'learner-a@example.test', 'learner-b@example.test')))
            contexts.enter_context(patch('z4b_google.require_free_ports'))
            contexts.enter_context(patch('z4b_google.GoogleLocal', return_value=self.local))
            contexts.enter_context(patch('foundation.subprocess.run', side_effect=failure))
            contexts.enter_context(patch.object(self.local, 'start', side_effect=lambda:
                self.local.run('supabase', 'start', '--network-id', PRIVATE, timeout=540)))
            clean = contexts.enter_context(patch.object(self.local, 'cleanup', side_effect=cleanup_failure))
            stop = contexts.enter_context(patch('z4b_google.stop_page'))
            contexts.enter_context(patch('z4b_google.cleanup_manual', side_effect=clean_and_capture))
            provision = contexts.enter_context(patch.object(self.local, 'provision'))
            activate = contexts.enter_context(patch('z4b_google.activate_fixture_only'))
            page = contexts.enter_context(patch('z4b_google.start_page'))
            with self.assertRaises(type(failure)) as raised:
                run_manual()
        self.assertIs(raised.exception, failure)
        clean.assert_called_once_with()
        stop.assert_called_once_with(None)
        provision.assert_not_called()
        activate.assert_not_called()
        page.assert_not_called()
        self.assertEqual(captured, [[]])
        self.assertEqual((self.local._google_id, self.local._google_secret), ('', ''))
        self.assertNotIn(SECRET_ENV, self.local.env)
        self.assertIn('OL3A3_Z4B_STAGE_STOP: stage=STACK_START reason=', self.stderr.getvalue())
        self.assertNotIn('OL3A3_Z4B_STAGE_STOP: stage=STACK_STOP', self.stderr.getvalue())
        if cleanup_failure is not None:
            self.assertIn('OL3A3_Z4B_CLEANUP_STOP: stage=STACK_STOP', self.stderr.getvalue())
        self.assertNotIn('MANUAL_OBSERVATIONS_COMPLETE', self.stdout.getvalue())
        self.assert_no_private_output()
        for email in ('learner-a@example.test', 'learner-b@example.test'):
            self.assertNotIn(email, self.stdout.getvalue() + self.stderr.getvalue())

    def test_page_start_failure_and_failed_stop_preserve_error_and_retry_handle(self):
        server = Mock()
        failure = BrokenPipeError(PRIVATE_PAYLOAD)
        server.stdin.write.side_effect = failure
        stop_failure = subprocess.TimeoutExpired([PRIVATE], 5, stderr=PRIVATE_PAYLOAD)
        self.local.anon = 'fictional-anon-key'
        with patch('z4b_google.subprocess.Popen', return_value=server), \
                patch('z4b_google.stop_page', side_effect=[stop_failure, None]) as stop, \
                patch.object(self.local, 'cleanup') as clean:
            with self.assertRaises(BrokenPipeError) as raised:
                start_page(self.local)
            self.assertIs(raised.exception, failure)
            self.assertIs(self.local._page_server, server)
            cleanup_manual(self.local, None, [], primary_failure=True)
        self.assertEqual(stop.call_count, 2)
        self.assertTrue(all(call.args == (server,) for call in stop.call_args_list))
        clean.assert_called_once_with()
        self.assertIsNone(self.local._page_server)
        self.assertIn('OL3A3_Z4B_CLEANUP_STOP: stage=PAGE_STOP reason=TIMEOUT',
                      self.stderr.getvalue())
        self.assert_no_private_output()

    def test_page_start_failure_with_successful_stop_releases_handle(self):
        server = Mock()
        failure = BrokenPipeError(PRIVATE_PAYLOAD)
        server.stdin.write.side_effect = failure
        self.local.anon = 'fictional-anon-key'
        with patch('z4b_google.subprocess.Popen', return_value=server), \
                patch('z4b_google.stop_page') as stop:
            with self.assertRaises(BrokenPipeError) as raised:
                start_page(self.local)
        self.assertIs(raised.exception, failure)
        stop.assert_called_once_with(server)
        self.assertIsNone(self.local._page_server)
        self.assertEqual(self.stderr.getvalue(), '')
        self.assert_no_private_output()


class ManualAdminTest(unittest.TestCase):
    """Exercise real Auth validation and orchestration against fictional responses."""
    ADMIN = '90000000-0000-0000-0000-000000000001'
    PEOPLE = (
        {'p_uid': '90000000-0000-0000-0000-000000000002', 'p_email': 'learner-a@example.test'},
        {'p_uid': '90000000-0000-0000-0000-000000000003', 'p_email': 'learner-b@example.test'},
    )
    REFRESH = '/auth/v1/token?grant_type=refresh_token'

    def setUp(self):
        self.contexts = ExitStack()
        self.addCleanup(self.contexts.close)
        directory = Path(self.contexts.enter_context(tempfile.TemporaryDirectory()))
        self.local = GoogleLocal(directory, CLIENT, PRIVATE)
        self.local.anon = 'fictional-anon'
        self.stdout, self.stderr = io.StringIO(), io.StringIO()
        self.contexts.enter_context(redirect_stdout(self.stdout))
        self.contexts.enter_context(redirect_stderr(self.stderr))
        self.contexts.enter_context(patch('z2_acceptance.time.time', side_effect=lambda: self.now))
        self.contexts.enter_context(patch('z4b_ports.PortLocal.request', side_effect=self.request))
        self.reset_fixture()

    def reset_fixture(self):
        self.now, self.observations = 1000000, 0
        self.issued, self.calls, self.writes, self.refresh_inputs, self.expired_refreshes = [], [], [], [], []
        self.grants, self.claim_overrides = {}, {}
        self.response_fault = self.inventory_fault = self.reject_observation = None
        self.local._google_id, self.local._google_secret = CLIENT, PRIVATE
        self.local.env[SECRET_ENV] = PRIVATE
        for stream in (self.stdout, self.stderr):
            stream.seek(0)
            stream.truncate()

    def issue_session(self):
        claims = dict(sub=self.ADMIN, email='admin@example.invalid', role='authenticated',
                      exp=self.now + 30, session_id='fictional-admin-session')
        claims.update(self.claim_overrides)
        payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip('=')
        session = {'access_token': 'fixture.' + payload + '.unsigned',
                   'refresh_token': PRIVATE + '-refresh-' + str(len(self.issued)),
                   'user': {'id': self.ADMIN}}
        self.issued.append(session)
        return session.copy()

    def request(self, method, path, *, key, bearer=None, body=None):
        self.assertEqual(key, self.local.anon)
        self.calls.append((path, bearer, body))
        if path == '/auth/v1/token?grant_type=password':
            self.assertEqual(body, {'email': 'admin@example.invalid', 'password': self.local.password})
            result = (200, self.issue_session())
        elif path == self.REFRESH:
            previous = self.issued[-1]
            self.refresh_inputs.append(body['refresh_token'])
            self.expired_refreshes.append(jwt_claims(previous['access_token'])['exp'] < self.now)
            result = ((200, self.issue_session()) if body['refresh_token'] == previous['refresh_token']
                      else (401, {'message': PRIVATE_PAYLOAD}))
        elif bearer != self.issued[-1]['access_token'] or jwt_claims(bearer)['exp'] <= self.now:
            result = (401, {'message': PRIVATE_PAYLOAD})
        elif path == '/auth/v1/user':
            result = (200, {'id': self.ADMIN, 'email': 'admin@example.invalid'})
        else:
            self.assertEqual(method, 'POST')
            name = path.removeprefix('/rest/v1/rpc/')
            uid = body['p_uid']
            if name == REVIEW:
                result = (200, dict(uid=uid, actor_id=self.ADMIN, expected_revision=0,
                                    feature='chart', review_digest='fictional-digest'))
            elif name == ENROLL:
                self.writes.append((name, body.copy()))
                self.grants[uid] = dict(uid=uid, email=body['p_email'], contract=1,
                    identity_verified=True, features=['chart'], languages=body['p_languages'],
                    revision=1, state='active', mode='restricted', actor_id=self.ADMIN)
                result = (200, self.grants[uid].copy())
            elif name == LIFECYCLE:
                self.assertEqual(body['p_expected_revision'], self.grants[uid]['revision'])
                self.writes.append((name, body.copy()))
                self.grants[uid].update(state=body['p_to_state'], revision=body['p_expected_revision'] + 1)
                result = (200, self.grants[uid].copy())
            else:
                self.assertEqual(name, STATE)
                result = (200, self.grants[uid].copy())
        return self.response_fault(path, body, result) if self.response_fault else result

    def fake_pg(self, sql):
        count = 0 if self.observations < 2 else 1 if self.observations < 5 else 2
        if 'JOIN auth.identities' in sql:
            if count == 2 and self.inventory_fault == 'query':
                raise RuntimeError(PRIVATE_PAYLOAD)
            rows = [dict(uid=p['p_uid'], email=p['p_email'], confirmed=True, signed_in=True,
                         provider_email=p['p_email'], verified='true') for p in self.PEOPLE[:count]]
            if count == 2:
                if self.inventory_fault == 'account':
                    rows[-1]['email'] = PRIVATE_EMAIL
                elif self.inventory_fault == 'verified':
                    rows[-1]['verified'] = 'false'
                elif self.inventory_fault == 'continuity':
                    rows[0]['uid'] = '90000000-0000-0000-0000-000000000004'
            return json.dumps(rows)
        if sql == 'SELECT count(*) FROM auth.users;':
            return str(9 + count + int(count == 2 and self.inventory_fault == 'count'))
        return 't'

    def run_fixture(self, *, history=('unchanged', 'unchanged')):
        def answer(prompt):
            if prompt.startswith('Dedicated dev client'):
                return 'APPROVE-Z4B'
            self.assertEqual(self.local._stage, 'USER_OBSERVATIONS')
            self.observations += 1
            self.now += 3600  # Every human wait exceeds the fake access-token lifetime.
            return 'NO' if self.observations == self.reject_observation else 'PASS'

        def clean(local, server, emails, **kwargs):
            self.captured_emails = emails
            return cleanup_manual(local, server, emails, **kwargs)

        self.page = Mock()
        with ExitStack() as contexts:
            contexts.enter_context(patch.dict('os.environ', {}, clear=True))
            for target in ('sys.stdin.isatty', 'sys.stdout.isatty', 'Path.is_file'):
                contexts.enter_context(patch('z4b_google.' + target, return_value=True))
            contexts.enter_context(patch('builtins.input', side_effect=answer))
            contexts.enter_context(patch('z4b_google.getpass.getpass', side_effect=(
                CLIENT, PRIVATE, *(p['p_email'] for p in self.PEOPLE))))
            contexts.enter_context(patch('z4b_google.GoogleLocal', return_value=self.local))
            contexts.enter_context(patch('z4b_google.require_free_ports'))
            for name in ('start', 'smoke'):
                contexts.enter_context(patch.object(self.local, name))
            contexts.enter_context(patch.object(self.local, 'provision', return_value={'admin@example.invalid': self.ADMIN}))
            contexts.enter_context(patch.object(self.local, 'pg', side_effect=self.fake_pg))
            contexts.enter_context(patch('z4b_google.activate_fixture_only'))
            contexts.enter_context(patch('z4b_google.digest_rows', side_effect=history))
            contexts.enter_context(patch('z4b_google.start_page', return_value=self.page))
            self.stop = contexts.enter_context(patch('z4b_google.stop_page'))
            self.clean = contexts.enter_context(patch.object(self.local, 'cleanup'))
            contexts.enter_context(patch('z4b_google.cleanup_manual', side_effect=clean))
            run_manual()

    def assert_clean(self, failure_stage=None):
        self.stop.assert_called_once_with(self.page)
        self.clean.assert_called_once_with()
        self.assertEqual((self.local._google_id, self.local._google_secret, self.captured_emails), ('', '', []))
        self.assertNotIn(SECRET_ENV, self.local.env)
        if failure_stage:
            self.assertIn('OL3A3_Z4B_STAGE_STOP: stage=' + failure_stage + ' reason=RUNTIME_ERROR', self.stderr.getvalue())
            self.assertNotIn('MANUAL_OBSERVATIONS_COMPLETE', self.stdout.getvalue())
        self.assert_private()

    def assert_private(self):
        output = self.stdout.getvalue() + self.stderr.getvalue()
        values = [PRIVATE, PRIVATE_EMAIL, PRIVATE_URL, CLIENT, *(p['p_email'] for p in self.PEOPLE)]
        values += [value for session in self.issued for value in (session['access_token'], session['refresh_token'])]
        for value in values:
            self.assertNotIn(value, output)

    def test_long_manual_waits_refresh_all_five_batches_with_latest_credentials(self):
        self.run_fixture()
        self.assertEqual(self.expired_refreshes, [True] * 5)
        self.assertEqual(self.refresh_inputs, [s['refresh_token'] for s in self.issued[:-1]])
        self.assertEqual([name for name, _ in self.writes], [ENROLL, ENROLL, LIFECYCLE, LIFECYCLE, LIFECYCLE])
        fresh_bearers = {s['access_token'] for s in self.issued[1:]}
        self.assertTrue(all(bearer in fresh_bearers for path, bearer, _ in self.calls if path.startswith('/rest/')))
        self.assertEqual(self.grants[self.PEOPLE[1]['p_uid']]['state'], 'revoked')
        self.assertIn('MANUAL_OBSERVATIONS_COMPLETE', self.stdout.getvalue())
        self.assert_clean()

    def test_invalid_refresh_preserves_admin_dict_and_blocks_admission(self):
        for fault in ('http', 'identity', 'expiry', 'session', 'rotation', 'get_user'):
            with self.subTest(fault=fault):
                self.reset_fixture()
                admin = google.login(self.local, {'admin@example.invalid': self.ADMIN}, 'admin')
                original = admin.copy()
                self.now += 3600
                if fault == 'expiry':
                    self.claim_overrides = {'exp': self.now - 1}
                elif fault == 'session':
                    self.claim_overrides = {'session_id': 'different-fictional-session'}

                def fail(path, body, result):
                    if path == self.REFRESH:
                        if fault == 'http':
                            return 401, {'message': PRIVATE_PAYLOAD}
                        if fault == 'identity':
                            return 200, dict(result[1], user={'id': self.PEOPLE[0]['p_uid']})
                        if fault == 'rotation':
                            return 200, dict(result[1], refresh_token=original['refresh'])
                    if path == '/auth/v1/user' and fault == 'get_user':
                        return 200, {'id': self.ADMIN, 'email': PRIVATE_EMAIL}
                    return result

                self.response_fault = fail
                with self.assertRaises(RuntimeError):
                    google.admit(self.local, admin, self.PEOPLE[0], 'ja')
                self.assertEqual(admin, original)
                self.assertFalse(any(path.startswith('/rest/') for path, _, _ in self.calls))
                self.assertEqual(self.local._stage, 'ADMIN_REFRESH')
                self.assert_private()

    def test_refresh_failure_before_b_admission_or_lifecycle_cleans_up(self):
        for ordinal in (2, 3):
            with self.subTest(refresh=ordinal):
                self.reset_fixture()
                self.response_fault = lambda path, body, result: (
                    (401, {'message': PRIVATE_PAYLOAD}) if path == self.REFRESH
                    and len(self.refresh_inputs) == ordinal else result)
                with self.assertRaises(RuntimeError):
                    self.run_fixture()
                self.assertEqual([name for name, _ in self.writes], [ENROLL] * (ordinal - 1))
                self.assertEqual(len(self.refresh_inputs), ordinal)
                self.assert_clean('ADMIN_REFRESH')

    def test_b_inventory_and_a_continuity_fail_before_b_admission(self):
        for fault, stage in (('query', 'GOOGLE_INVENTORY'), ('account', 'GOOGLE_ACCOUNT_SET'),
                             ('verified', 'GOOGLE_IDENTITY_VERIFY'), ('count', 'GOOGLE_ACCOUNT_COUNT'),
                             ('continuity', 'ACCOUNT_A_CONTINUITY')):
            with self.subTest(fault=fault):
                self.reset_fixture()
                self.inventory_fault = fault
                with self.assertRaises(RuntimeError):
                    self.run_fixture()
                self.assertEqual([body['p_uid'] for _, body in self.writes], [self.PEOPLE[0]['p_uid']])
                self.assertEqual(len(self.refresh_inputs), 1)
                self.assert_clean(stage)

    def test_b_enrollment_failure_never_retries_or_claims_completion(self):
        for endpoint, field, value, stage, writes in (
            (REVIEW, 'actor_id', self.PEOPLE[0]['p_uid'], 'ENROLL_REVIEW', 0),
            (ENROLL, None, None, 'ENROLL_APPLY', 1),
            (ENROLL, 'revision', 9, 'ENROLL_RECEIPT', 1),
            (STATE, 'languages', ['ja'], 'ENROLL_READBACK', 1),
        ):
            with self.subTest(stage=stage):
                self.reset_fixture()

                def fail(path, body, result):
                    if path == '/rest/v1/rpc/' + endpoint and body['p_uid'] == self.PEOPLE[1]['p_uid']:
                        return (200, dict(result[1], **{field: value})) if field else (500, {'message': PRIVATE_PAYLOAD})
                    return result

                self.response_fault = fail
                with self.assertRaises(RuntimeError):
                    self.run_fixture()
                self.assertEqual(sum(body['p_uid'] == self.PEOPLE[1]['p_uid'] for _, body in self.writes), writes)
                self.assertEqual(self.stdout.getvalue().count('OL3A3_Z4B_LOCAL_ENROLL_PASS:'), 1)
                self.assert_clean(stage)

    def test_lifecycle_receipt_and_readback_failures_stop_without_retry(self):
        for phase in ('LIFECYCLE_DISABLE', 'LIFECYCLE_DISABLE_READBACK'):
            with self.subTest(phase=phase):
                self.reset_fixture()
                self.response_fault = lambda path, body, result: (
                    (200, dict(result[1], revision=99)) if self.local._stage == phase else result)
                with self.assertRaises(RuntimeError):
                    self.run_fixture()
                self.assertEqual([name for name, _ in self.writes], [ENROLL, ENROLL, LIFECYCLE])
                self.assert_clean(phase)

    def test_operator_rejection_is_reported_at_observation_and_cleans_up(self):
        self.reject_observation = 3  # First observation after A enrollment readback.
        with self.assertRaises(RuntimeError):
            self.run_fixture()
        self.assertEqual(self.stdout.getvalue().count('OL3A3_Z4B_USER_OBSERVED'), 2)
        self.assert_clean('USER_OBSERVATIONS')

    def test_final_history_failure_is_not_misattributed_to_identity_check(self):
        with self.assertRaises(RuntimeError):
            self.run_fixture(history=('before', 'changed'))
        self.assert_clean('FINAL_CHECKS')

    def test_http_diagnostics_preserve_delegate_and_do_not_expose_private_data(self):
        cases = (
            ('ADMIN_LOGIN', 'POST', '/auth/v1/token?grant_type=password', 401, 'AUTH_LOGIN'),
            ('ADMIN_REFRESH', 'POST', self.REFRESH, 401, 'AUTH_REFRESH'),
            ('ADMIN_REFRESH', 'GET', '/auth/v1/user', 403, 'AUTH_USER'),
            ('ENROLL_REVIEW', 'POST', '/rest/v1/rpc/' + REVIEW, 403, 'ENROLL_REVIEW'),
            ('ENROLL_APPLY', 'POST', '/rest/v1/rpc/' + ENROLL, 409, 'ENROLL_APPLY'),
            ('ENROLL_READBACK', 'POST', '/rest/v1/rpc/' + STATE, 500, 'ACCESS_READBACK'),
            ('LIFECYCLE_DISABLE', 'POST', '/rest/v1/rpc/' + LIFECYCLE, 500, 'LIFECYCLE_APPLY'),
            ('ADMIN_REFRESH', 'POST', PRIVATE_URL, PRIVATE_PAYLOAD, 'LOCAL_REQUEST'),
            ('HTTP_SMOKE', 'POST', PRIVATE_URL, 403, None),
            ('ADMIN_REFRESH', 'POST', self.REFRESH, 200, None),
        )
        for stage, method, path, status, label in cases:
            with self.subTest(stage=stage, label=label):
                self.stderr.seek(0)
                self.stderr.truncate()
                self.local._stage = stage
                result, body = (status, {'message': PRIVATE_PAYLOAD}), {'private': PRIVATE}
                with patch('z4b_ports.PortLocal.request', return_value=result) as delegate:
                    self.assertIs(self.local.request(method, path, key=PRIVATE, bearer=PRIVATE, body=body), result)
                delegate.assert_called_once_with(method, path, key=PRIVATE, bearer=PRIVATE, body=body)
                expected = (f'OL3A3_Z4B_HTTP_STOP: stage={stage} request={label} '
                            f'status={status if type(status) is int else "UNAVAILABLE"}\n') if label else ''
                self.assertEqual(self.stderr.getvalue(), expected)
                self.assert_private()
        failure = OSError(PRIVATE_PAYLOAD)
        with patch('z4b_ports.PortLocal.request', side_effect=failure):
            with self.assertRaises(OSError) as raised:
                self.local.request('POST', self.REFRESH, key=PRIVATE)
        self.assertIs(raised.exception, failure)
        self.assert_private()


if __name__ == '__main__':
    unittest.main()
