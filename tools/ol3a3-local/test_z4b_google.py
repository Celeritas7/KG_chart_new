"""Credential-free config tests. Never start Docker or contact Google."""
import unittest
import tomllib

from unittest.mock import Mock, patch

from z4b_google import overlay_config, ORIGIN, CALLBACK, SECRET_ENV, cleanup_manual
from z4b_ports import overlay_ports, require_free_ports, PORT_FIELDS, KG_PORTS, DEFAULT_PORTS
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
        with patch('z4b_google.stop_page', side_effect=RuntimeError('page stop failed')):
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
        with patch('z4b_google.stop_page') as stop:
            with self.assertRaises(RuntimeError):
                cleanup_manual(local, None, emails)
        stop.assert_called_once_with(None)
        self.assertEqual(local._google_secret, '')
        self.assertEqual(emails, [])


if __name__ == '__main__':
    unittest.main()
