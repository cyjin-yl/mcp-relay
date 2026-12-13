#!/usr/bin/env python3
"""Read-only verifier for the exact frozen device npm tarball. Never extracts or executes it."""
import argparse
import base64
import hashlib
import json
import re
import tarfile
from pathlib import Path
from io import BytesIO

MEMBERS = {
    "package/dist/cli.cjs", "package/bin/mcp-relay.cjs",
    "package/package.json", "package/README.md",
    "package/NOTICE.windows-workspace.txt",
}
MAX_ARCHIVE = 16 * 1024 * 1024
MAX_MEMBER = 32 * 1024 * 1024
NAME = "@cyjin/mcp-relay"
REPO = "git+https://github.com/cyjin-yl/mcp-relay.git"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def sri(data):
    return "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode("ascii")


def unique_json(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "duplicate manifest key")
        result[key] = value
    return result


def verify(data, *, version, archive_bytes, archive_sha256, archive_sri,
           cli_sha256, notice_sha256):
    require(re.fullmatch(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)", version), "invalid stable version")
    for digest in (archive_sha256, cli_sha256, notice_sha256):
        require(re.fullmatch(r"[0-9a-f]{64}", digest), "invalid SHA256 pin")
    require(0 < archive_bytes <= MAX_ARCHIVE and len(data) == archive_bytes, "archive byte count mismatch")
    require(sha256(data) == archive_sha256, "archive SHA256 mismatch")
    require(sri(data) == archive_sri, "archive SRI mismatch")
    files = {}
    with tarfile.open(fileobj=BytesIO(data), mode="r:gz") as archive:
        for member in archive:
            require(member.name in MEMBERS, "unexpected archive member")
            require(member.name not in files, "duplicate archive member")
            require(member.type in (tarfile.REGTYPE, tarfile.AREGTYPE) and not member.issparse(), "non-regular archive member")
            require(0 <= member.size <= MAX_MEMBER, "member too large")
            with archive.extractfile(member) as stream:
                files[member.name] = stream.read(MAX_MEMBER + 1)
            require(len(files[member.name]) == member.size, "truncated archive member")
    require(set(files) == MEMBERS, "missing archive member")
    manifest = json.loads(files["package/package.json"], object_pairs_hook=unique_json)
    require(isinstance(manifest, dict), "invalid package manifest")
    require(manifest.get("name") == NAME and manifest.get("version") == version, "package identity mismatch")
    require(manifest.get("repository") == {"type": "git", "url": REPO, "directory": "packages/device"}, "package repository mismatch")
    require(manifest.get("bin") == {"mcp-relay": "./bin/mcp-relay.cjs"}, "package bin mismatch")
    require(manifest.get("main") == "./dist/cli.cjs", "package main mismatch")
    # npm publish honors manifest publishConfig; accepted archives must not override
    # the workflow registry, tag, access, provenance, retries or other options.
    require("publishConfig" not in manifest, "unexpected publishConfig")
    scripts = manifest.get("scripts", {})
    require(isinstance(scripts, dict), "invalid scripts")
    require(not set(scripts).intersection({"prepublish", "prepublishOnly", "prepack", "prepare", "postpack", "publish", "postpublish"}), "unexpected publish lifecycle")
    require(sha256(files["package/dist/cli.cjs"]) == cli_sha256, "CLI SHA256 mismatch")
    require(sha256(files["package/NOTICE.windows-workspace.txt"]) == notice_sha256, "NOTICE SHA256 mismatch")
    return {"name": NAME, "version": version, "bytes": len(data),
            "sha256": archive_sha256, "sri": archive_sri,
            "cliSha256": cli_sha256, "noticeSha256": notice_sha256,
            "members": sorted(files)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--version", required=True)
    parser.add_argument("--archive-bytes", required=True, type=int)
    for name in ("archive-sha256", "archive-sri", "cli-sha256", "notice-sha256"):
        parser.add_argument("--" + name, required=True)
    args = vars(parser.parse_args())
    path = args.pop("archive")
    try:
        with path.open("rb") as stream:
            data = stream.read(MAX_ARCHIVE + 1)
        print(json.dumps(verify(data, **args), sort_keys=True))
    except (OSError, ValueError, TypeError, tarfile.TarError, EOFError) as exc:
        parser.exit(1, f"Frozen tarball rejected: {exc}\n")


if __name__ == "__main__":
    main()
