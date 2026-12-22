#!/usr/bin/env python3
"""Offline release checks. Only fixed labels and counts may enter diagnostics."""
import argparse
from collections import Counter
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import sys
import tarfile
import zipfile


PUBLISH_ROOT = "."
MAX_ENTRY = 128 << 20  # The single-file Roshan edition currently exceeds 70 MiB.
MAX_ARCHIVE = 2 << 30
MAX_MEMBERS = 25000
MAX_DEPTH = 3
CHUNK = 1 << 20
OVERLAP = 2048  # All credential expressions below are bounded.
PRIVATE_DIRS = {
    ".aws", ".ssh", ".gnupg", ".private", ".git", "private", "secrets",
    "backups", ".kube", ".docker",
}
PRIVATE_FILE = re.compile(
    r"(?:\.env(?:[._-].*)?|\.envrc|\.netrc|\.npmrc|\.pypirc|\.git-credentials|"
    r"id_(?:rsa|dsa|ecdsa|ed25519)|service[-_]?account.*\.json|"
    r"(?:secrets?|credentials?)(?:[._-].*)?|"
    r".*\.(?:pem|key|p12|pfx|jks|kdbx?|sqlite3?|db|sql|dump|bak|"
    r"docx?|docm|xlsx?|xlsm|pptx?|od[tsp]|rtf|pdf|pages|numbers|vcf|ics|keychain|"
    r"7z|rar|tgz|gz|bz2|xz|zst))"
)
EXPORT = re.compile(
    r"(?:(?:bitbloom|kitchen-why|kelpchime|roshan)[-_ ].*(?:backup|export|save|results)|"
    r"(?:companion[-_ ]progress|study[-_ ]?backup|credential))"
    r".*\.(?:json|toml|txt|csv|zip)$"
)
# Prefix hints avoid repeatedly applying every regex to large embedded lessons.
PATTERNS = [
    (b"-----BEGIN", "private key block", rb"-----BEGIN (?:[A-Z0-9]{1,20} ){0,5}PRIVATE KEY-----"),
    (b"gh", "GitHub token", rb"gh[pousr]_[A-Za-z0-9]{30,255}"),
    (b"github_pat_", "GitHub token", rb"github_pat_[A-Za-z0-9_]{35,255}"),
    (b"glpat-", "GitLab token", rb"glpat-[A-Za-z0-9_-]{20,160}"),
    (b"IA", "AWS access key ID", rb"(?:AKIA|ASIA)[A-Z0-9]{16}"),
    (b"k_", "Stripe secret key", rb"(?:sk|rk)_(?:test|live)_[A-Za-z0-9]{16,160}"),
    (b"re_", "Resend key", rb"re_(?:[A-Za-z0-9]{8,16}_[A-Za-z0-9_-]{16,80}|[A-Za-z0-9]{28,80})"),
    (b"whsec_", "webhook secret", rb"whsec_[A-Za-z0-9]{24,160}"),
    (b"xox", "Slack credential", rb"xox[baprs]-[A-Za-z0-9-]{10,250}"),
    (b"AIza", "Google API key", rb"AIza[A-Za-z0-9_-]{35}"),
    (b"GOCSPX-", "Google OAuth secret", rb"GOCSPX-[A-Za-z0-9_-]{24,100}"),
    (b"sk-", "OpenAI key", rb"sk-(?:(?:proj|svcacct|admin)-[A-Za-z0-9_-]{32,300}|[A-Za-z0-9]{48})"),
    (b"sk-ant-", "Anthropic key", rb"sk-ant-[A-Za-z0-9_-]{32,300}"),
    (b"sk-or-v1-", "OpenRouter key", rb"sk-or-v1-[0-9a-fA-F]{64}"),
    (b"npm_", "npm token", rb"npm_[A-Za-z0-9]{36,128}"),
    (b"pypi-", "PyPI token", rb"pypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{40,400}"),
    (b"hf_", "Hugging Face token", rb"hf_[A-Za-z0-9]{30,128}"),
    (b"SG.", "SendGrid key", rb"SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}"),
    (b"sb_secret_", "Supabase secret", rb"sb_secret_[A-Za-z0-9_-]{24,160}"),
]
CREDENTIALS = [
    (hint, label, re.compile(rb"(?<![A-Za-z0-9_])(?:" + pattern + rb")(?![A-Za-z0-9_])"))
    for hint, label, pattern in PATTERNS
]
ASSIGNMENT = re.compile(
    rb"""(?:api[_-]?key|client[_-]?secret|access[_-]?token|auth[_-]?token|"""
    rb"""secret[_-]?access[_-]?key|private[_-]?key|refresh[_-]?token|password)"""
    rb"""["']?\s{0,20}[:=]\s{0,20}["']([A-Za-z0-9_+/.=-]{24,512})["']""", re.I
)
PLACEHOLDER = re.compile(rb"(?:example|placeholder|your[_-]|replace[_-]|redacted|dummy)", re.I)


def indicators(data):
    for hint, label, pattern in CREDENTIALS:
        if hint in data and pattern.search(data):
            yield label
    lower = data.lower()
    if any(word in lower for word in (b"key", b"token", b"secret", b"password")):
        for match in ASSIGNMENT.finditer(data):
            value = match.group(1)
            if not PLACEHOLDER.match(value) and not value.startswith((
                b"./", b"../", b"/", b"pk_test_", b"pk_live_", b"sb_publishable_"
            )):
                yield "quoted credential assignment"
                break


def path_issue(name):
    parts = PurePosixPath(name.replace("\\", "/").lower()).parts
    if not parts or "/" in parts or ".." in parts or any(ord(c) < 32 for c in name):
        return "unsafe entry name"
    if set(parts) & PRIVATE_DIRS or ".config/gcloud" in "/".join(parts):
        return "private directory"
    leaf = parts[-1]
    if PRIVATE_FILE.fullmatch(leaf) or re.fullmatch(r"(?:bitbloom|kitchen-why)(?:-journal)?-\d{4}-\d{2}-\d{2}\.json", leaf):
        return "private document, backup or configuration"
    if EXPORT.search(leaf):
        return "possible personal app archive"
    if any(indicators(name.encode("utf-8", "replace"))):
        return "credential in filename"
    return None


class Guard:
    def __init__(self, local_ids=False):
        self.local_ids = local_ids
        self.counts = Counter()
        self.issues = Counter()
        self.archive_bytes = 0

    def file(self, name, path, container=False):
        before = sum(self.issues.values())
        with path.open("rb") as stream:
            self.check(name, stream, path.stat().st_size, container=container)
        if self.local_ids and sum(self.issues.values()) > before:
            print("Local file ID:", sha256(name.encode()).hexdigest()[:12], file=sys.stderr)

    def check(self, name, stream, size, depth=0, container=False):
        self.counts["files"] += 1
        reason = path_issue(name)
        if reason:
            self.issues[reason] += 1
            return
        suffix = PurePosixPath(name).suffix.lower()
        if depth == 1 and name == "artifact.tar":
            self.tar(stream, depth + 1)
            return
        if size > (MAX_ARCHIVE if container else MAX_ENTRY):
            raise ValueError("file budget")
        start = stream.read(16)
        is_zip = start.startswith((b"PK\x03\x04", b"PK\x05\x06"))
        if is_zip or suffix in {".zip", ".epub", ".tar"}:
            if depth >= MAX_DEPTH:
                raise ValueError("archive depth")
            if suffix in {".zip", ".tar"} and not container:
                self.issues["unexpected archive"] += 1
            if not container and size > MAX_ENTRY:
                raise ValueError("nested archive budget")
            if container:
                stream.seek(0)
                source = stream
            else:
                source = BytesIO(start + stream.read(MAX_ENTRY))
            if is_zip or suffix in {".zip", ".epub"}:
                self.zip(source, depth + 1)
            else:
                self.tar(source, depth + 1)
            return
        if container:
            raise ValueError("expected a release archive")
        # Normal media are opaque. A text file given a media suffix still gets scanned.
        if media_header(suffix, start):
            self.counts["media"] += 1
            return
        found = set()
        tail = b""
        data = start
        while data:
            block = tail + data
            found.update(indicators(block))
            if b"\0" in block:
                found.update(indicators(block.replace(b"\0", b"")))
            tail = block[-OVERLAP:]
            data = stream.read(CHUNK)
        self.counts["text"] += 1
        self.issues.update(found)

    def member(self, name, size, seen):
        self.counts["members"] += 1
        self.archive_bytes += size
        if self.archive_bytes > MAX_ARCHIVE or self.counts["members"] > MAX_MEMBERS:
            raise ValueError("archive budget")
        path = PurePosixPath(name)
        if path.is_absolute() or ".." in path.parts or "\\" in name or str(path) in seen:
            raise ValueError("invalid archive name")
        seen.add(str(path))

    def zip(self, source, depth):
        seen = set()
        with zipfile.ZipFile(source) as archive:
            for entry in archive.infolist():
                self.member(entry.filename, entry.file_size, seen)
                mode = stat.S_IFMT(entry.external_attr >> 16)
                if mode not in {0, stat.S_IFREG, stat.S_IFDIR} or entry.flag_bits & 1:
                    raise ValueError("unsupported ZIP entry")
                if entry.is_dir():
                    continue
                with archive.open(entry) as stream:
                    self.check(entry.filename, stream, entry.file_size, depth)

    def tar(self, source, depth):
        seen = set()
        with tarfile.open(fileobj=source, mode="r|") as archive:
            for entry in archive:
                self.member(entry.name, entry.size, seen)
                if entry.isdir():
                    continue
                if not entry.isfile() or entry.issparse():
                    raise ValueError("unsupported tar entry")
                with archive.extractfile(entry) as stream:
                    self.check(entry.name, stream, entry.size, depth)

    def tree(self, root, tracked=None):
        if root.is_symlink() or not root.is_dir():
            raise ValueError("invalid release directory")
        pending = [root]
        while pending:
            folder = pending.pop()
            for child in folder.iterdir():
                if tracked is not None and root == Path(".") and folder == root and child.name in {
                    ".git", "node_modules", "playwright-report", "test-results"
                }:
                    continue
                name = child.relative_to(root).as_posix()
                if child.is_symlink():
                    self.issues["non-regular file"] += 1
                elif child.is_dir():
                    pending.append(child)
                elif not child.is_file():
                    self.issues["non-regular file"] += 1
                elif tracked is None or child.as_posix() not in tracked:
                    self.file(child.as_posix() if tracked is not None else name, child)

    def checkout(self, sparse):
        records = git("ls-files", "--stage", "-t", "-z").split(b"\0")
        tracked = set()
        media = set()
        if sparse:
            index = Path("pwa-media-index.json")
            if index.is_symlink() or not index.is_file():
                raise ValueError("missing index")
            media = {row[0] for row in json.loads(index.read_bytes())["files"]}
        for record in filter(None, records):
            metadata, raw = record.split(b"\t", 1)
            tag, mode, _, stage = metadata.split()
            name = raw.decode("utf-8")
            tracked.add(name)
            path = Path(name)
            if mode not in {b"100644", b"100755"} or stage != b"0":
                self.issues["non-regular or unmerged tracked file"] += 1
                continue
            if any(p.is_symlink() for p in path.parents) or path.is_symlink():
                self.issues["non-regular file"] += 1
                continue
            if sparse and tag == b"S" and name in media and not path.exists() and re.fullmatch(
                r"media/(?:[a-z-]+/)?[0-9a-f]{64}\.(?:mp3|m4a|wav|webm)", name
            ) and not path_issue(name):
                self.counts["indexed media paths only"] += 1
                continue
            if not path.is_file():
                self.issues["tracked file missing"] += 1
                continue
            self.file(name, path)
        if not tracked:
            raise ValueError("empty checkout")
        self.counts["tracked"] = len(tracked)
        self.tree(Path(PUBLISH_ROOT), tracked)

    def artifact(self, target):
        if target.is_symlink():
            raise ValueError("artifact link")
        if target.is_dir():
            self.tree(target)
        elif target.is_file():
            self.file(target.name, target, container=True)
        else:
            raise ValueError("missing artifact")

    def finish(self):
        if not self.counts["text"]:
            self.issues["no content checked"] += 1
        for reason, count in sorted(self.issues.items()):
            print(f"Release hygiene finding: {reason} ({count})", file=sys.stderr)
        report = ", ".join(f"{k}={v}" for k, v in sorted(self.counts.items()))
        print(f"Release hygiene: {report}, findings={sum(self.issues.values())}")
        return int(bool(self.issues))


def media_header(suffix, data):
    prefixes = {
        ".mp3": (b"ID3", b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"),
        ".wav": b"RIFF", ".webm": b"\x1aE\xdf\xa3", ".webp": b"RIFF",
        ".png": b"\x89PNG\r\n\x1a\n", ".ico": b"\x00\x00\x01\x00",
        ".ttf": b"\x00\x01\x00\x00", ".woff": b"wOFF", ".woff2": b"wOF2",
    }
    if suffix in {".m4a", ".mp4"}:
        return data[4:8] == b"ftyp"
    return suffix in prefixes and data.startswith(prefixes[suffix])


def git(*args):
    return subprocess.check_output(["git", *args], stderr=subprocess.DEVNULL)


def summary(guard):
    env = os.environ
    if not env.get("GITHUB_STEP_SUMMARY") or not env.get("GITHUB_ACTOR"):
        return

    def user(key):
        value = env.get(key, "")
        return "@" + value if re.fullmatch(r"[A-Za-z0-9-]{1,39}(?:\[bot\])?", value) else "not applicable"

    def revision(value):
        return value if re.fullmatch("[a-f0-9]{40}", value) else "not applicable"

    checked = revision(git("rev-parse", "HEAD").decode().strip())
    with open(env["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as output:
        print("### Release hygiene", file=output)
        event = env.get("GITHUB_EVENT_NAME")
        if event in {"pull_request", "push", "workflow_dispatch", "merge_group"}:
            print("- GitHub event:", event, file=output)
        print("- GitHub-reported workflow actor:", user("GITHUB_ACTOR"), file=output)
        print("- GitHub-reported run trigger:", user("GITHUB_TRIGGERING_ACTOR"), file=output)
        print("- Pull request submitted by:", user("RELEASE_PR_OPENER"), file=output)
        print("- Pull request head:", revision(env.get("RELEASE_PR_HEAD", "")), file=output)
        print("- Checked checkout revision:", checked, file=output)
        print("- GitHub event revision:", revision(env.get("GITHUB_SHA", "")), file=output)
        print("- Findings:", sum(guard.issues.values()), file=output)
        print("- The recorded account or app does not prove a human identity.", file=output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--local-ids", action="store_true", help="match files by path hash locally, never in CI")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--artifact", type=Path, help="scan a prepared directory, ZIP or Pages tar")
    mode.add_argument("--sparse-media", action="store_true", help="allow only indexed sparse Roshan audio")
    mode.add_argument("--self-test", action="store_true", help="run the isolated CLI regression checks")
    options = parser.parse_args()
    if options.self_test:
        tests = Path(__file__).with_name("test-release-guard.py")
        return subprocess.call([sys.executable, "-I", str(tests)])
    guard = Guard(options.local_ids and not (os.getenv("CI") or os.getenv("GITHUB_ACTIONS")))
    try:
        if options.artifact is None:
            guard.checkout(options.sparse_media)
        else:
            guard.artifact(options.artifact)
    except Exception:
        # File, archive and parser errors may include private paths or untrusted text.
        guard.issues["scan incomplete or invalid input"] += 1
    result = guard.finish()
    if options.artifact is None:
        try:
            summary(guard)
        except Exception:
            print("Release hygiene reporting failed.", file=sys.stderr)
            return 1
    return result


if __name__ == "__main__":
    sys.exit(main())
