#!/usr/bin/env python3
"""Validate Roshan offline version rules against the actual Git diff."""
import argparse
import re
import subprocess
import sys

CONFIG = "assets/pwa-shared.js"
SHELL_WORKER = "sw.js"
MEDIA_INDEX = "pwa-media-index.json"


def fields(source):
    versions = {}
    for name in ("shellVersion", "packVersion"):
        matches = re.findall(rf"^\s*const {name} = ['\"]([^'\"]+)['\"];\s*$", source, re.M)
        if len(matches) != 1:
            raise ValueError(f"Expected one {name} declaration in {CONFIG}")
        versions[name] = matches[0]
    shell = re.search(r"const shell = Object\.freeze\(\[([^\]]+)\]\)", source, re.S)
    if not shell:
        raise ValueError(f"Expected a shell file list in {CONFIG}")
    paths = set(re.findall(r"['\"]([^'\"]+)['\"]", shell[1]))
    if not {"Roshan.html", CONFIG, MEDIA_INDEX}.issubset(paths):
        raise ValueError("Missing required shell file declarations")
    return versions, paths


def violations(old, new, paths):
    previous, previous_shell = fields(old)
    candidate, candidate_shell = fields(new)
    paths = set(paths)
    shell_changed = bool(paths & (previous_shell | candidate_shell | {SHELL_WORKER}))
    recording_changed = MEDIA_INDEX in paths or any(
        p.startswith("media/") and p.rsplit(".", 1)[-1].lower() in {"mp3", "m4a", "wav", "webm"}
        for p in paths
    )
    errors = []
    if shell_changed and previous["shellVersion"] == candidate["shellVersion"]:
        errors.append("Offline shell files changed without a shellVersion bump.")
    if not recording_changed and previous["packVersion"] != candidate["packVersion"]:
        errors.append("packVersion changed without a recording or media-index change; this would strand downloaded audio.")
    # A recording-only edit may be additive or compatible. Do not force an audio
    # cache reset here; that decision needs release-sensitive review.
    return errors


def git(*args):
    return subprocess.check_output(["git", *args])


def main():
    p = argparse.ArgumentParser()
    p.add_argument("base")
    p.add_argument("head")
    args = p.parse_args()
    try:
        base, head = (
            git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}").decode().strip()
            for ref in (args.base, args.head)
        )
        old, new = (git("show", f"{ref}:{CONFIG}").decode() for ref in (base, head))
        paths = git("diff", "--name-only", "--no-renames", "-z", base, head, "--").decode().split("\0")
        errors = violations(old, new, paths)
    except (ValueError, subprocess.CalledProcessError) as exc:
        print(f"Could not validate release: {exc}", file=sys.stderr)
        return 2
    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1
    print("PASS Roshan shell/recording cache versions")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
