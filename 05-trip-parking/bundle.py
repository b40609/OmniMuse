"""Build a small stdin/stdout gate for the Muse host. No data or secrets bundled."""

import hashlib
import sys
from pathlib import Path
from zipfile import ZipFile


def build(output):
    root = Path(__file__).resolve().parent
    with ZipFile(output, "x") as z:
        for name in ("omi_gate.py", "parking.py", "plans.py", "acceptance.py"):
            z.writestr(name, (root / name).read_bytes())
        z.writestr(
            "__main__.py",
            """import runpy, sys
runpy.run_module("acceptance" if sys.argv[1:]==["--verify"] else "omi_gate", run_name="__main__")
""",
        )
    print(hashlib.sha256(output.read_bytes()).hexdigest())


if __name__ == "__main__":
    build(Path(sys.argv[1]))
