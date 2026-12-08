import importlib.util
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("p6e", ROOT / "tools/cards-release/preflight.py")
p6e = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p6e)

class PreflightTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.files = p6e.load_exact(released=True)
        cls.sql = p6e.preflight(cls.files[p6e.FORWARD])

    def test_read_only_fence(self):
        self.assertTrue(self.sql.startswith("BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED READ ONLY;\n"))
        self.assertTrue(self.sql.endswith("ROLLBACK;\n"))
        self.assertIn("current_setting('transaction_read_only') IS DISTINCT FROM 'on'", self.sql)
        self.assertIn("P6E_READ_ONLY_PRECHECK_PASS", self.sql)
        self.assertNotIn("PERFORM ", self.sql)
        self.assertNotIn("EXECUTE replace(", self.sql)
        self.assertNotIn("pg_advisory_xact_lock(", self.sql)
        self.assertIn("FOR phase IN 0..0 LOOP", self.sql)
        self.assertNotIn("FOR phase IN 0..1 LOOP", self.sql)

    def test_exact_patch_projections(self):
        for digest in ("c3ada82207695ef84efe2e1e968a343d", "5d31c3ea02a6842ec309cb69e1f08106",
                       "16ce9e331da1ad88c52bfedb202c01a2", "e38ea8953cca83a63543743a22498bbe"):
            self.assertIn(digest, self.sql)
        self.assertIn("md5(new_body) IS DISTINCT FROM e.after_digest", self.sql)
        self.assertIn("Other Cards-dependent routine or policy requires separate review", self.sql)
        self.assertIn("exact reviewed nine-RPC boundary", self.sql)

    def test_exact_historical_gate_off_variant_and_mixed_state_rejection(self):
        with tempfile.TemporaryDirectory() as temp:
            dest = Path(temp)
            for path in p6e.PINNED:
                target = dest / path
                target.parent.mkdir(parents=True, exist_ok=True)
                data = (ROOT / path).read_bytes()
                if path in p6e.GATES:
                    flag = p6e.GATES[path]
                    data = p6e.replace_once(data, f"const {flag} = true;".encode(),
                                           f"const {flag} = false;".encode())
                target.write_bytes(data)
            p6e.load_exact(dest)
            with self.assertRaises(ValueError):
                p6e.load_exact(dest, released=True)
            for path in p6e.GATES:
                target = dest / path
                old = target.read_bytes()
                target.write_bytes((ROOT / path).read_bytes())
                with self.assertRaises(ValueError):
                    p6e.load_exact(dest)
                with self.assertRaises(ValueError):
                    p6e.load_exact(dest, released=True)
                target.write_bytes(old)

    def test_modified_source_refused(self):
        for modified in (self.files[p6e.FORWARD] + "\n",
                         self.files[p6e.FORWARD].replace("READ COMMITTED", "SERIALIZABLE"),
                         self.files[p6e.INVERSE]):
            with self.assertRaises(ValueError):
                p6e.preflight(modified)

    def test_every_changed_pinned_input_refused(self):
        with tempfile.TemporaryDirectory() as temp:
            dest = Path(temp)
            for path in p6e.PINNED:
                target = dest / path
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((ROOT / path).read_bytes())
            p6e.load_exact(dest, released=True)
            for path in p6e.PINNED:
                target = dest / path
                data = target.read_bytes()
                target.write_bytes(data + b"\n")
                with self.assertRaises(ValueError):
                    p6e.load_exact(dest, released=True)
                target.write_bytes(data)

if __name__ == "__main__":
    unittest.main()
