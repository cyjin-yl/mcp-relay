#!/usr/bin/env python3
"""Exercise the exact draft readback shell with offline registry fixtures.

Only the real read-only archive verifier runs; curl and sleep are fixtures.
No credentials, npm executable, network access or package execution.
"""
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(sys.argv.pop(1)).read_text()
SCRIPTS = Path(__file__).resolve().parent
Fixture = runpy.run_path(str(SCRIPTS / "test-verify-frozen-npm.py"))["FrozenNpmTests"]
VERSION = "1.2.3"
NAME = "@cyjin/mcp-relay"
URL = "https://registry.npmjs.org/@cyjin/mcp-relay/-/mcp-relay-1.2.3.tgz"

FAKE_CURL = """import json, os, sys
from pathlib import Path
a = sys.argv[1:]
url = next(x for x in a if x.startswith("https://"))
urls = {
    "https://registry.npmjs.org/@cyjin%2Fmcp-relay/1.2.3": "exact",
    "https://registry.npmjs.org/-/package/@cyjin%2Fmcp-relay/dist-tags": "tags",
    "https://registry.npmjs.org/@cyjin/mcp-relay/-/mcp-relay-1.2.3.tgz": "tarball",
}
assert url in urls and "--fail" in a and "--proto" in a
assert a[a.index("--proto")+1] == "=https"
kind = urls[url]
calls = Path("calls")
previous = calls.read_text().splitlines() if calls.exists() else []
with calls.open("a") as f:
    f.write(kind + "\\n")
failures = json.loads(os.environ["FAILURES"])
if previous.count(kind) < failures.get(kind, 0):
    sys.exit(22)
out = Path(a[a.index("-o")+1])
assert out.name == {"exact":"exact.json","tags":"tags.json","tarball":"published.tgz"}[kind]
data = Path("fixture-" + kind).read_bytes()
if kind == "tarball":
    assert a[a.index("--max-filesize")+1] == os.environ["ARCHIVE_BYTES"]
    if len(data) > int(os.environ["ARCHIVE_BYTES"]):
        sys.exit(63)
out.write_bytes(data)
"""
FAKE_SLEEP = """import sys
assert sys.argv[1:] == ["20"]
"""

class ReadbackTests(unittest.TestCase):
    def run_case(self, name, *, failures=None, exact_patch=None, exact_raw=None,
                 tags=None, corrupt=False, oversized=False, tarball_url=URL,
                 input_patch=None, success=False, counts=(1,1,1)):
        with self.subTest(case=name), tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            fixture = Fixture()
            fixture.setUp()
            archive = fixture.pack()
            pins = fixture.pins(archive)
            exact = {"name": NAME, "version": VERSION, "dist": {
                "integrity": pins["archive_sri"], "tarball": tarball_url}}
            exact.update(exact_patch or {})
            (root / "fixture-exact").write_text(json.dumps(exact) if exact_raw is None else exact_raw)
            (root / "fixture-tags").write_text(json.dumps({"latest": VERSION}) if tags is None else tags)
            data = bytes([archive[0] ^ 1]) + archive[1:] if corrupt else archive
            (root / "fixture-tarball").write_bytes(data + b"oversized" if oversized else data)
            bin_dir = root / "bin"
            bin_dir.mkdir()
            (bin_dir / "python3").symlink_to(sys.executable)
            for tool, code in (("curl", FAKE_CURL), ("sleep", FAKE_SLEEP)):
                p = bin_dir / tool
                p.write_text("#!" + sys.executable + "\n" + code)
                p.chmod(0o700)
            env = {
                "PATH": str(bin_dir), "HOME": str(root), "RUNNER_TEMP": str(root),
                "GITHUB_WORKSPACE": str(SCRIPTS.parent), "VERSION": VERSION,
                "ARCHIVE_BYTES": str(pins["archive_bytes"]),
                "ARCHIVE_SHA": pins["archive_sha256"], "ARCHIVE_SRI": pins["archive_sri"],
                "CLI_SHA": pins["cli_sha256"], "NOTICE_SHA": pins["notice_sha256"],
                "FAILURES": json.dumps(failures or {}),
            }
            env.update(input_patch or {})
            result = subprocess.run([shutil.which("bash"), "-c", SCRIPT], cwd=root,
                                    env=env, capture_output=True, text=True, timeout=30)
            calls = (root / "calls").read_text().splitlines() if (root / "calls").exists() else []
            self.assertEqual(tuple(calls.count(k) for k in ("exact","tags","tarball")),
                             counts, result.stderr)
            self.assertEqual(result.returncode == 0, success, result.stderr)
            if success:
                self.assertEqual(json.loads(result.stdout)["sha256"], pins["archive_sha256"])

    def test_public_readback(self):
        self.run_case("all visible", success=True)
        self.run_case("exact delayed", failures={"exact": 2}, success=True, counts=(3,1,1))
        self.run_case("tags delayed", failures={"tags": 2}, success=True, counts=(3,3,1))
        self.run_case("tarball delayed", failures={"tarball": 2}, success=True, counts=(3,3,3))
        self.run_case("exact never visible", failures={"exact": 10}, counts=(10,0,0))
        self.run_case("tags never visible", failures={"tags": 10}, counts=(10,10,0))
        self.run_case("tarball never visible", failures={"tarball": 10}, counts=(10,10,10))

    def test_conflicting_public_data_fails_closed(self):
        self.run_case("wrong name", exact_patch={"name": "wrong"})
        self.run_case("wrong version", exact_patch={"version": "1.2.4"})
        self.run_case("wrong integrity", exact_patch={"dist": {"integrity": "sha512-bad","tarball": URL}})
        self.run_case("wrong origin", tarball_url="https://example.invalid/a.tgz")
        self.run_case("malformed exact", exact_raw="{")
        self.run_case("missing latest", tags="{}")
        self.run_case("older latest", tags='{"latest":"1.2.2"}')
        self.run_case("newer latest", tags='{"latest":"1.2.4"}')
        self.run_case("malformed tags", tags="{")
        self.run_case("wrong downloaded bytes", corrupt=True)
        self.run_case("oversized download", oversized=True, counts=(10,10,10))

    def test_invalid_recovery_pins_make_no_requests(self):
        for key, value in [
            ("VERSION", "1.2.{3,4}"), ("VERSION", "../dist-tags"),
            ("VERSION", "01.2.3"), ("VERSION", "1.2.3-rc.1"),
            ("ARCHIVE_BYTES", "0"), ("ARCHIVE_BYTES", "016"),
            ("ARCHIVE_BYTES", "16777217"), ("ARCHIVE_BYTES", "1+2"),
            ("ARCHIVE_SHA", "bad"), ("CLI_SHA", "bad"), ("NOTICE_SHA", "bad"),
            ("ARCHIVE_SRI", "sha512-bad"),
        ]:
            self.run_case(f"invalid {key}: {value}", input_patch={key: value}, counts=(0,0,0))

if __name__ == "__main__":
    unittest.main(verbosity=2)
