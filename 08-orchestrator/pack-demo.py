"""Build an internal demo from one Git commit. Publish the ZIP locally only after verification."""

import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "OmniMuse-Demo/"
PRIVATE = re.compile(
    rb"[.]ts[.]net\b|[A-Z]:[/\\]Users[/\\]|/Users/[^/\s]+/|om-[a-z0-9]{8,}-[a-f0-9]{8}\b",
    re.IGNORECASE,
)


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def validate_names(names):
    seen = set()
    for name in names:
        if not re.fullmatch(
            r"Start-OmniMuse\.cmd|08-orchestrator/(?:[a-z0-9-]+/)*[a-z0-9_-]+\.(?:mjs|jpg|py|sh|md|json)",
            name,
        ):
            raise ValueError(f"非法打包路徑 {name}")
        if name.casefold() in seen or name.startswith("08-orchestrator/verify-"):
            raise ValueError(f"重複或測試路徑 {name}")
        seen.add(name.casefold())
    if "start-omnimuse.cmd" not in seen:
        raise ValueError("缺啟動器")


def collect(rev):
    def read(name):
        return git("cat-file", "blob", f"{rev}:{name}")

    names = read("08-orchestrator/demo-files.txt").decode("ascii").splitlines()
    validate_names(names)
    files = {name: read(name) for name in names}
    key = "08-orchestrator/adapters.mjs"
    files[key], count = re.subn(
        rb"https://[a-z0-9.-]+[.]ts[.]net:18545", b"https://private.invalid", files[key]
    )
    if count != 2:
        raise ValueError("私網預設值有變，請核對試用包")
    files["README.txt"] = (
        read("08-orchestrator/demo-readme.txt")
        .decode()
        .format(revision=rev[:7])
        .encode("utf-8-sig")
    )
    for name, body in files.items():
        if PRIVATE.search(body):
            raise ValueError(f"發現私人路徑、主機或任務識別碼 {name}")
    return files


def archive(files):
    buf = BytesIO()
    with ZipFile(buf, "w") as z:
        for name, data in sorted(files.items()):
            info = ZipInfo(PREFIX + name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    return buf.getvalue()


def main(output):
    rev = git("rev-parse", "HEAD").decode().strip()
    if output.is_relative_to(ROOT):
        raise ValueError("請指定專案外的新目錄")
    files = collect(rev)
    payload = archive(files)
    output.mkdir(parents=True, exist_ok=False)
    dest = output / "解壓 & Beta !" / PREFIX
    with ZipFile(BytesIO(payload)) as z:
        if z.testzip() or len(z.namelist()) != len(files):
            raise ValueError("ZIP 完整性錯誤")
        z.extractall(dest.parent)
    if any((dest / name).read_bytes() != body for name, body in files.items()):
        raise ValueError("解壓比對失敗")
    # Keep the harness outside the extraction so a missing runtime file cannot be supplied by the test.
    suite = output / "checks"
    suite.mkdir()
    for filename in ["verify-demo.py", "verify-launcher.py", "verify-mobile-ui.py"]:
        (suite / filename).write_bytes(
            git("cat-file", "blob", f"{rev}:08-orchestrator/{filename}")
        )

    def check(case):
        script = suite / (
            "verify-launcher.py" if case == "launcher" else "verify-demo.py"
        )
        env = dict(
            os.environ,
            OMNI_VERIFY_DEMO_ROOT=str(dest),
            OMNI_PREVIEW_NO_OPEN="1",
            OMNI_DEMO_THEME=case,
        )
        with (output / (case + ".log")).open("xb") as log:
            subprocess.run(
                [sys.executable, "-B", "-X", "utf8", script],
                cwd=suite,
                env=env,
                stdout=log,
                stderr=subprocess.STDOUT,
                check=True,
                timeout=240,
            )
        print(case, "OK", flush=True)

    with ThreadPoolExecutor(3) as pool:
        list(pool.map(check, ["warm", "dark", "launcher"]))
    report = f"commit={rev} files={len(files)} bytes={len(payload)} SHA256={sha256(payload).hexdigest()}"
    (output / "manifest.txt").write_text(
        report
        + "\n"
        + "".join(f"{sha256(v).hexdigest()}  {k}\n" for k, v in sorted(files.items())),
        encoding="utf8",
    )
    with (output / f"OmniMuse-Demo-{rev[:7]}.zip").open("xb") as f:
        f.write(payload)
    print(report)


if __name__ == "__main__":
    if sys.platform != "win32" or len(sys.argv) != 2 or not __debug__:
        raise SystemExit(
            "請在 Windows 使用未最佳化的 Python 執行 pack-demo.py <專案外的新目錄>"
        )
    main(Path(sys.argv[1]).resolve())
