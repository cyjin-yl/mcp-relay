#!/usr/bin/env python3
"""Exercise the exact draft preflight shell against hermetic fake curl/npm.

No network, real npm executable, package execution or credentials are available.
A recorded fake publish is only a test marker, not a registry write.
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(sys.argv.pop(1)).read_text()
ARCHIVE = b"synthetic preflight fixture"
DIGEST = hashlib.sha256(ARCHIVE).hexdigest()
PUBLISH_ARGS = [
    "publish", "./release.tgz", "--registry", "https://registry.npmjs.org",
    "--access", "public", "--tag", "latest", "--ignore-scripts", "--fetch-retries=0",
]


class PreflightTests(unittest.TestCase):
    def run_case(self, name, *, status=404, tags='{"latest":"0.1.14"}',
                 curl_exit=0, tag_exit=0, npm_version="11.9.0",
                 npm_exit=0, archive_sha=DIGEST, expected_calls=0, success=False):
        with self.subTest(case=name), tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bin_dir = root / "bin"
            bin_dir.mkdir()
            # Allow exactly the tools used by the draft script. No system npm/curl.
            for tool in ("python3", "sha256sum", "cut"):
                target = shutil.which(tool)
                self.assertIsNotNone(target)
                (bin_dir / tool).symlink_to(target)
            fake_curl = """import os, sys
from pathlib import Path
a = sys.argv[1:]
url = next(x for x in a if x.startswith("https://"))
if url == "https://registry.npmjs.org/@cyjin%2Fmcp-relay/0.1.15":
    if int(os.environ["CURL_EXIT"]):
        sys.exit(int(os.environ["CURL_EXIT"]))
    Path(a[a.index("--output")+1]).write_text("{}")
    print(os.environ["EXACT_STATUS"], end="")
elif url == "https://registry.npmjs.org/-/package/@cyjin%2Fmcp-relay/dist-tags":
    if int(os.environ["TAG_EXIT"]):
        sys.exit(int(os.environ["TAG_EXIT"]))
    Path(a[a.index("-o")+1]).write_text(os.environ["TAGS"])
else:
    sys.exit(99)
"""
            fake_npm = """import json, os, sys
from pathlib import Path
a = sys.argv[1:]
if a == ["--version"]:
    print(os.environ["NPM_VERSION"])
    sys.exit(0)
if a != json.loads(os.environ["PUBLISH_ARGS"]):
    sys.exit(98)
with Path(os.environ["CALLS"]).open("a") as f:
    f.write("fake-publish\\n")
sys.exit(int(os.environ["NPM_EXIT"]))
"""
            for tool, code in (("curl", fake_curl), ("npm", fake_npm)):
                path = bin_dir / tool
                path.write_text("#!" + sys.executable + "\n" + code)
                path.chmod(0o700)
            (root / "release.tgz").write_bytes(ARCHIVE)
            calls = root / "calls"
            env = {
                "PATH": str(bin_dir), "HOME": str(root), "RUNNER_TEMP": str(root),
                "VERSION": "0.1.15", "ARCHIVE_SHA": archive_sha,
                "EXACT_STATUS": str(status), "TAGS": tags,
                "CURL_EXIT": str(curl_exit), "TAG_EXIT": str(tag_exit),
                "NPM_VERSION": npm_version, "NPM_EXIT": str(npm_exit),
                "PUBLISH_ARGS": json.dumps(PUBLISH_ARGS), "CALLS": str(calls),
            }
            result = subprocess.run([shutil.which("bash"), "-c", SCRIPT], cwd=root,
                                    env=env, capture_output=True, text=True, timeout=10)
            seen = calls.read_text().splitlines() if calls.exists() else []
            self.assertEqual(seen, ["fake-publish"] * expected_calls, result.stderr)
            self.assertEqual(result.returncode == 0, success, result.stderr)

    def test_only_absent_version_and_increasing_latest_can_reach_publish(self):
        self.run_case("eligible", expected_calls=1, success=True)
        self.run_case("already exists", status=200)
        self.run_case("forbidden", status=403)
        self.run_case("registry unavailable", status=503)
        self.run_case("network failure", curl_exit=28)
        self.run_case("tag endpoint failure", tag_exit=22)
        self.run_case("same latest", tags='{"latest":"0.1.15"}')
        self.run_case("newer latest", tags='{"latest":"0.1.16"}')
        self.run_case("prerelease latest", tags='{"latest":"0.1.14-rc.1"}')
        self.run_case("missing latest", tags='{}')
        self.run_case("malformed JSON", tags='{')
        self.run_case("wrong archive hash", archive_sha="0" * 64)
        self.run_case("wrong npm version", npm_version="11.8.0")

    def test_unknown_publish_outcome_is_not_retried_inside_job(self):
        self.run_case("nonzero publisher outcome", npm_exit=1, expected_calls=1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
