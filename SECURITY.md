# Release security

Keep changes on a pull request. Review the proposed files and required checks before merging. A green check applies to its checked revision. The summary identifies GitHub’s event, actor, rerun initiator, PR opener and revisions when available. These fields establish which account or app ran the workflow. They do not establish who was at the keyboard.

Run the same offline guard locally with Python 3.9 or newer. The commands below check the checkout, exercise the synthetic regressions and inspect a prepared output respectively.

```sh
python3 -I tools/release-guard.py
python3 -I tools/release-guard.py --self-test
python3 -I tools/release-guard.py --artifact /path/to/release
```

The default check examines tracked paths and their working copies, plus files in the root even when Git ignores them. CI uses `--sparse-media` to omit only hashed recording paths listed in the media index. It verifies the generated scope inventory. Use a complete checkout or standalone artifact for a full local scan. The default checkout scan skips root Git metadata, local node_modules, playwright-report and test-results. Tracked files are still checked. Run with `--artifact` on a clean staging directory, ZIP or Pages tar before distributing it. This mode includes hidden and untracked files and inspects EPUB members without extracting them. A symlink, unreadable input, blocked archive type, invalid ZIP or tar structure, or exceeded scan limit fails the check. Use a fresh checkout for CI and keep local exports outside it.

The check flags common service credentials, private keys, configuration files, personal progress exports and private documents. It treats recognized image, font, audio and video bytes as opaque. It can miss transformed or unfamiliar credentials and cannot infer whether ordinary text should be private. It does not inspect Git history or guarantee that a separate deployment used the same bytes. Verify native push protection separately. Keep server credentials out of the browser build, including environment variables copied into generated output.

CI reports only categories and counts for findings. Locally, `--local-ids` prints the first 12 hexadecimal characters of the SHA-256 of each affected relative path, using UTF-8 and forward slashes. An archive gets one ID. Compare a candidate privately with `python3 -c 'import hashlib, getpass; print(hashlib.sha256(getpass.getpass("Relative path: ").encode()).hexdigest()[:12])'` in a trusted terminal. The local ID option is disabled on GitHub Actions and in CI. Avoid copying names, file contents or raw logs into reports.

If a real secret was published, contact the owner privately, revoke or rotate it promptly, remove it from every distribution and review cached copies and history. Do not post an example in a public issue. For a private document, restrict access and coordinate removal with the owner.

GitHub Actions uses read-only repository access, disables persisted checkout credentials and pins external actions by commit. Verify each upstream revision before updating it.
