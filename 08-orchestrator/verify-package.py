"""Offline package invariants. Run from a committed checkout."""

import runpy
import unittest
from pathlib import Path

kit = runpy.run_path(str(Path(__file__).with_name("pack-demo.py")))


class DemoPackage(unittest.TestCase):
    def test_names(self):
        for name in (
            "../README.md",
            "08-orchestrator/../file.mjs",
            "08-orchestrator/verify-demo.py",
            "Start-OmniMuse.cmd",
            "08-orchestrator/test.test.mjs",
            "outputs/a.jpg",
        ):
            with self.subTest(name=name), self.assertRaises(ValueError):
                kit["validate_names"](["Start-OmniMuse.cmd", name])

    def test_private(self):
        for value in (
            b"https://example.ts.net/",
            b"C:/Users/test",
            b"om-abcdefgh-12345678",
        ):
            self.assertIsNotNone(kit["PRIVATE"].search(value))

    def test_committed_demo(self):
        files = kit["collect"](kit["git"]("rev-parse", "HEAD").decode().strip())
        for client in ("detector.sh", "instructions.md", "omnimuse_client.py"):
            self.assertIn("08-orchestrator/native/client/" + client, files)
        self.assertEqual(
            files["08-orchestrator/adapters.mjs"].count(b"https://private.invalid"), 2
        )
        self.assertEqual(
            kit["archive"](files), kit["archive"](dict(reversed(files.items())))
        )


if __name__ == "__main__":
    unittest.main()
