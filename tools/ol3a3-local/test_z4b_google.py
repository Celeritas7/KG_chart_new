"""Credential-free config tests. Never start Docker or contact Google."""
import unittest
import tomllib

from z4b_google import overlay_config, ORIGIN, CALLBACK, SECRET_ENV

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


if __name__ == '__main__':
    unittest.main()
