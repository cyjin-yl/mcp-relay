#!/usr/bin/env python3
"""Synthetic negative tests; no registry, release credentials, or device access."""
import copy
import io
import json
import runpy
import tarfile
import unittest
from pathlib import Path

v = runpy.run_path(str(Path(__file__).with_name("verify-frozen-npm.py")))
verify, sha256, sri = v["verify"], v["sha256"], v["sri"]


class FrozenNpmTests(unittest.TestCase):
    def setUp(self):
        self.manifest = {
            "name": "@cyjin/mcp-relay", "version": "1.2.3",
            "repository": {"type": "git", "url": v["REPO"], "directory": "packages/device"},
            "bin": {"mcp-relay": "./bin/mcp-relay.cjs"},
            "main": "./dist/cli.cjs",
            "scripts": {"build": "tsc -b"},
        }
        self.files = {
            "package/dist/cli.cjs": b"synthetic cli",
            "package/bin/mcp-relay.cjs": b"synthetic shim",
            "package/package.json": json.dumps(self.manifest).encode(),
            "package/README.md": b"readme",
            "package/NOTICE.windows-workspace.txt": b"notice",
        }
        self.cli = sha256(self.files["package/dist/cli.cjs"])
        self.notice = sha256(self.files["package/NOTICE.windows-workspace.txt"])

    def pack(self, entries=None, extra=None):
        stream = io.BytesIO()
        with tarfile.open(fileobj=stream, mode="w:gz") as tar:
            for name, data in self.files.items() if entries is None else entries:
                info = tarfile.TarInfo(name)
                info.size = len(data)
                tar.addfile(info, io.BytesIO(data))
            if extra:
                tar.addfile(extra)
        return stream.getvalue()

    def pins(self, data):
        return dict(version="1.2.3", archive_bytes=len(data),
                    archive_sha256=sha256(data), archive_sri=sri(data),
                    cli_sha256=self.cli, notice_sha256=self.notice)

    def check(self, data, **overrides):
        return verify(data, **(self.pins(data) | overrides))

    def test_exact_archive(self):
        data = self.pack()
        result = self.check(data)
        self.assertEqual(result["sha256"], sha256(data))
        self.assertEqual(set(result["members"]), set(self.files))

    def test_wrong_archive_pins(self):
        data = self.pack()
        for key, value in [("archive_bytes", len(data) + 1),
                           ("archive_sha256", "0" * 64), ("archive_sri", "sha512-bad")]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                self.check(data, **{key: value})

    def test_changed_archive_with_original_pins(self):
        original = self.pack()
        self.files["package/README.md"] = b"changed"
        with self.assertRaises(ValueError):
            verify(self.pack(), **self.pins(original))

    def test_wrong_member_set(self):
        entries = list(self.files.items())
        cases = [entries[:-1], entries + [entries[0]],
                 entries + [("package/extra", b"extra")],
                 entries + [("../escape", b"x")],
                 entries + [("/absolute", b"x")]]
        for case in cases:
            with self.subTest(case=case), self.assertRaises(ValueError):
                self.check(self.pack(case))

    def test_non_regular_members(self):
        name = "package/NOTICE.windows-workspace.txt"
        entries = [(k, v) for k, v in self.files.items() if k != name]
        for kind in (tarfile.SYMTYPE, tarfile.LNKTYPE, tarfile.DIRTYPE):
            info = tarfile.TarInfo(name)
            info.type = kind
            info.linkname = "package/dist/cli.cjs"
            with self.subTest(kind=kind), self.assertRaises(ValueError):
                self.check(self.pack(entries, info))

    def test_wrong_cli_or_notice_even_with_new_archive_pins(self):
        for member in ("package/dist/cli.cjs", "package/NOTICE.windows-workspace.txt"):
            original = self.files[member]
            self.files[member] = b"wrong"
            with self.subTest(member=member), self.assertRaises(ValueError):
                self.check(self.pack())
            self.files[member] = original

    def test_manifest_identity_and_lifecycle(self):
        for key, value in [("name", "wrong"), ("version", "1.2.4"),
                           ("repository", {}), ("bin", {}), ("main", "wrong"),
                           ("scripts", {"prepare": "unexpected"})]:
            m = copy.deepcopy(self.manifest)
            m[key] = value
            self.files["package/package.json"] = json.dumps(m).encode()
            with self.subTest(key=key), self.assertRaises(ValueError):
                self.check(self.pack())

    def test_publish_config_is_never_accepted(self):
        for config in ({}, None, {"registry": "https://example.invalid"},
                       {"tag": "next"}, {"access": "restricted"},
                       {"ignore-scripts": False}, {"fetch-retries": 2}):
            self.files["package/package.json"] = json.dumps(
                self.manifest | {"publishConfig": config}).encode()
            with self.subTest(config=config), self.assertRaisesRegex(ValueError, "unexpected publishConfig"):
                self.check(self.pack())

    def test_duplicate_json_keys(self):
        self.files["package/package.json"] = b'{"name":"wrong","name":"@cyjin/mcp-relay"}'
        with self.assertRaisesRegex(ValueError, "duplicate manifest key"):
            self.check(self.pack())

    def test_bad_version_syntax(self):
        with self.assertRaises(ValueError):
            self.check(self.pack(), version="1.2.3; unexpected")


if __name__ == "__main__":
    unittest.main(verbosity=2)
