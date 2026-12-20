"""Check the public app tree for likely accidental disclosure. No secret values are printed."""

import argparse
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys


SENSITIVE_NAME = re.compile(
    r"(^|/)(?:\.env(?:\..*)?|\.npmrc|\.pypirc|id_(?:rsa|dsa|ecdsa|ed25519)|"
    r"[^/]*(?:credential|companion[-_ ]progress|roshan[-_ ](?:reading[-_ ])?(?:backup|results)|study[-_ ]?backup)[^/]*\.(?:json|toml|txt)|"
    r"[^/]+\.(?:key|pem|p12|pfx|kdbx|sqlite3?|db|docx?|xlsx?|xlsm|pdf|zip|7z))$",
    re.I,
)
LIKELY_SECRET = re.compile(
    rb"(?:-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----|"
    rb"(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,}|"
    rb"(?:AKIA|ASIA)[A-Z0-9]{16}|xox[baprs]-[A-Za-z0-9-]{16,}|"
    rb"(?:sk|rk)_live_[A-Za-z0-9]{16,})(?![A-Za-z0-9_]))",
)
PUBLIC_TEXT = {".html", ".js", ".mjs", ".cjs", ".json", ".webmanifest", ".css", ".svg", ".txt"}
APP_DIRECTORIES = {"assets", "fonts"}


def is_app_text(name: str) -> bool:
    path = PurePosixPath(name)
    return path.suffix.lower() in PUBLIC_TEXT and (
        len(path.parts) == 1 or path.parts[0] in APP_DIRECTORIES
    )


def is_sensitive_name(name: str) -> bool:
    return bool(SENSITIVE_NAME.search(name))


def main() -> int:
    files = subprocess.check_output(["git", "ls-files", "--stage", "-z"]).split(b"\x00")
    bad = 0
    count = 0
    for record in filter(None, files):
        info, raw_name = record.split(b"\t", maxsplit=1)
        name = raw_name.decode("utf-8", "surrogateescape")
        mode = info.split()[0]
        if mode in {b"120000", b"160000"} or is_sensitive_name(name):
            print(f"Unexpected private file or non-regular entry: {ascii(name)}")
            bad += 1
        elif is_app_text(name):
            path = Path(name)
            if not path.is_file() or path.is_symlink():
                print(f"Expected app file missing or not regular: {ascii(name)}")
                bad += 1
                continue
            count += 1
            if LIKELY_SECRET.search(path.read_bytes()):
                print(f"Potential credential in {ascii(name)}; value omitted.")
                bad += 1
    print(f"Public app guard: {count} browser text files checked; {bad} findings.")
    return int(bad > 0 or count == 0)


def self_test() -> None:
    assert is_sensitive_name(".env.local")
    assert is_sensitive_name("assets/roshan-backup.json")
    assert is_sensitive_name("media/family-notes.docx")
    assert is_sensitive_name("companion-progress-wlc-2026-12-20.json")
    assert is_sensitive_name("exports/Roshan Reading Backup.json")
    assert is_sensitive_name("Roshan Reading Results.json")
    assert not is_sensitive_name("media/public-pronunciation.mp3")
    assert not is_sensitive_name("fonts/OFL.txt")
    assert not is_sensitive_name("pwa-media-index.json")
    assert is_app_text("Roshan.html") and is_app_text("assets/roshan.js")
    assert not is_app_text("media/public-pronunciation.mp3")
    assert LIKELY_SECRET.search(b"key: gh" + b"p_" + b"ab" * 18)
    assert LIKELY_SECRET.search(b"-----BEGIN " + b"PRIVATE KEY-----")
    assert not LIKELY_SECRET.search(b"Open the backup dialog in settings.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--self-test", action="store_true")
    if parser.parse_args().self_test:
        self_test()
    else:
        sys.exit(main())
