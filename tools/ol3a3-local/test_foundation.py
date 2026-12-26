"""Pure source adaptation tests, no Docker or network."""
import unittest
import uuid
from foundation import fixture_source, adapted_fixture, review_bundle, BUNDLE_SHA, once
import hashlib

class FixtureTests(unittest.TestCase):
    def setUp(self):
        self.source, self.rows = fixture_source()
        self.ids = {old: str(uuid.UUID(int=i+100)) for i, (old, _, _) in enumerate(self.rows)}

    def test_exact_fictional_inventory(self):
        self.assertEqual(len(self.rows), 9)
        self.assertEqual(sum(c == 'NULL' for _, _, c in self.rows), 2)
        self.assertTrue(all(email.endswith('@example.invalid') for _, email, _ in self.rows))

    def test_native_auth_preserved(self):
        out = adapted_fixture(self.source, self.rows, self.ids)
        self.assertNotIn('CREATE ROLE anon', out)
        self.assertNotIn('CREATE SCHEMA auth;', out)
        self.assertNotIn('CREATE TABLE auth.users', out)
        self.assertNotIn('INSERT INTO auth.users', out)
        self.assertNotIn('CREATE OR REPLACE FUNCTION auth.uid()', out)
        self.assertNotIn('CREATE FUNCTION auth.jwt()', out)
        self.assertIn('REFERENCES auth.users(id)', out)
        for old, _, _ in self.rows:
            self.assertNotIn(old, out)
        self.assertIn(self.ids[self.rows[1][0]], out)
        self.assertIn('CREATE POLICY "answers_read"', out)
        self.assertIn('INSERT INTO public.kg_chart_vocabulary_translations', out)

    def test_refuse_incomplete_or_duplicate_mapping(self):
        with self.assertRaises(RuntimeError):
            adapted_fixture(self.source, self.rows, {})
        duplicate = dict.fromkeys(self.ids, str(uuid.UUID(int=100)))
        with self.assertRaises(RuntimeError):
            adapted_fixture(self.source, self.rows, duplicate)
        with self.assertRaises(RuntimeError):
            once('no reviewed marker', 'reviewed marker that is absent', '')

    def test_exact_inactive_bundle(self):
        bundle = review_bundle()
        self.assertEqual(hashlib.sha256(bundle.encode()).hexdigest(), BUNDLE_SHA)
        self.assertNotIn('DROP CONSTRAINT kg_ol1a_legacy_only', bundle)

if __name__ == '__main__':
    unittest.main()
