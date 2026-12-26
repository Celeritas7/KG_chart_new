"""Offline unit tests for the scoped correction renderer."""
import importlib.util
import tempfile
import unittest
from pathlib import Path
from copy import deepcopy

spec = importlib.util.spec_from_file_location("scoped", Path(__file__).resolve().parents[1] / "ol3c-scoped-table-review.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


def row(name="fixture_private_records"):
    return {"name":name,"kind":"r","rls":True,"column_acl":False,
            "inherited":False,"client_owner":False,"fingerprint":"a"*64}


def scope(r):
    return {"version":1,"purpose":"local-proposal-only","objects":[
        {"name":r["name"],"fingerprint":r["fingerprint"],"classification":"trusted-only",
         "evidence":"fictional reviewed read and write dependency"}]}


class ScopedCorrection(unittest.TestCase):
    def test_explicit_scope_and_rollback(self):
        a, b = row(), row("fixture_unclassified")
        sql = m.render_rehearsal([a,b],scope(a))
        self.assertIn('LOCK TABLE public."fixture_private_records"',sql)
        self.assertNotIn('"fixture_unclassified"',sql)
        self.assertIn('AS RESTRICTIVE FOR ALL TO authenticated',sql)
        self.assertIn('WITH CHECK((SELECT kg_chart_shared_trust_private.is_trusted()))',sql)
        self.assertIn('AS RESTRICTIVE FOR ALL TO anon',sql)
        self.assertIn('Existing authenticated CRUD or other role grants changed',sql)
        self.assertIn('Exact reviewed table scope differs',sql)
        self.assertTrue(sql.endswith('ROLLBACK;\n'))
        self.assertNotIn('COMMIT;\n',sql)
        self.assertNotIn('GRANT SELECT',sql)

    def test_reject_missing_changed_duplicate_or_unknown_scope(self):
        r = row()
        for change in ("missing", "drift", "duplicate", "unclassified", "no_evidence", "wrong_purpose", "empty"):
            cap, manifest = [deepcopy(r)], scope(r)
            if change == "missing": cap = []
            elif change == "drift": cap[0]["fingerprint"] = "b"*64
            elif change == "duplicate": manifest["objects"] *= 2
            elif change == "unclassified": manifest["objects"][0]["classification"] = "public"
            elif change == "no_evidence": manifest["objects"][0]["evidence"] = ""
            elif change == "wrong_purpose": manifest["purpose"] = "production"
            elif change == "empty": manifest["objects"] = []
            with self.subTest(change=change), self.assertRaises(ValueError):
                m.render_rehearsal(cap,manifest)

    def test_unsupported_surfaces_hold(self):
        for key, value in [("kind","v"),("kind","m"),("kind","p"),("kind","f"),
                           ("rls",False),("column_acl",True),("inherited",True),("client_owner",True)]:
            r = row()
            r[key] = value
            with self.subTest(key=key,value=value), self.assertRaises(ValueError):
                m.render_rehearsal([r],scope(r))

    def test_names_and_fingerprint_strict(self):
        for name in ['kg_chart_users','foo;drop table x','a.b','"bad"','', 'A','x'*64]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                m.capture_query([name])
        r = row()
        r["fingerprint"] = "not-a-hash"
        with self.assertRaises(ValueError):
            m.render_rehearsal([r],scope(r))
        with self.assertRaises(ValueError):
            m.capture_query(["fixture_one","fixture_one"])

    def test_private_write_no_overwrite(self):
        with tempfile.TemporaryDirectory() as root:
            target = Path(root) / "plan.sql"
            m.write_private(target, "fixture")
            self.assertEqual(target.read_text(),"fixture")
            self.assertEqual(target.stat().st_mode & 0o777,0o600)
            with self.assertRaises(FileExistsError):
                m.write_private(target, "second")
            link = Path(root) / "link"
            link.symlink_to(target)
            with self.assertRaises(FileExistsError):
                m.write_private(link, "third")
            self.assertEqual(target.read_text(),"fixture")


if __name__ == "__main__":
    unittest.main()
