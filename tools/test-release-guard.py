"""Inert end-to-end checks for the release command, including its diagnostics."""
from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest
import zipfile


TOOLS = Path(__file__).resolve().parent
COMMAND = (["node", str(TOOLS / "release-guard.cjs")] if (TOOLS / "release-guard.cjs").is_file()
           else [sys.executable, "-I", str(TOOLS / "release-guard.py")])
MARKER = "synthetic-owner-marker"
TOKEN = "sk" + "-proj-" + "X" * 60


def book(content, name="book/chapter.xhtml"):
    result = BytesIO()
    with zipfile.ZipFile(result, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(name, content)
    return result.getvalue()


def pages(content):
    tar = BytesIO()
    with tarfile.open(fileobj=tar, mode="w") as archive:
        member = tarfile.TarInfo("downloads/lesson.epub")
        member.size = len(content)
        archive.addfile(member, BytesIO(content))
    return book(tar.getvalue(), "artifact.tar")


class EntryPoint(unittest.TestCase):
    def setUp(self):
        clean = tempfile.TemporaryDirectory()
        self.addCleanup(clean.cleanup)
        self.outer = Path(clean.name)
        self.root = self.outer / "checkout"
        self.root.mkdir()
        (self.root / "docs").mkdir()
        (self.root / "docs/index.html").write_text("<p>public lesson</p>")
        self.git("init", "-q")
        self.git("add", "docs/index.html")
        self.git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
                 "commit", "-qm", "fixture")

    def git(self, *args):
        subprocess.run(["git", *args], check=True, cwd=self.root, capture_output=True)

    def check(self, expected, *args, labels=(), hidden=()):
        summary = self.outer / "summary"
        summary.write_text("")
        env = dict(os.environ, GITHUB_STEP_SUMMARY=str(summary), GITHUB_ACTOR="fixture",
                   GITHUB_EVENT_NAME="pull_request", GITHUB_ACTIONS="true",
                   RELEASE_PR_OPENER="untrusted\n" + MARKER)
        result = subprocess.run([*COMMAND, *args], cwd=self.root, env=env, capture_output=True)
        output = result.stdout + result.stderr + summary.read_bytes()
        for value in [MARKER, TOKEN, "Traceback", *hidden]:
            self.assertFalse(value.encode() in output, "private diagnostic text was emitted")
        self.assertEqual(result.returncode, expected)
        for label in labels:
            self.assertTrue(label.encode() in output, "missing category: " + label)

    def test_clean_site(self):
        (self.root / "docs/book.epub").write_bytes(book("Use an API key only on a server."))
        (self.root / "docs/worker.private.js").write_text(
            "const sha = '" + "b" * 64 + "'; const apiKey = 'YOUR_API_KEY_PLACEHOLDER_HERE';"
        )
        (self.root / "docs/public.js").write_text(
            "const apiKey = 'pk" + "_live_" + "A" * 40 +
            "'; const label='re_visit_the_public_course_when_ready';"
        )
        self.check(0, labels=("Checked checkout revision", "GitHub event: pull_request",
                              "findings=0", "members=1"))

    def test_minified_client_and_safe_locator(self):
        value = "re" + "_" + "A1" * 5 + "_" + "b2" * 14
        name = "docs/" + MARKER + ".js"
        (self.root / name).write_text("(()=>{let k='" + value + "';void k})();")
        self.check(1, "--local-ids", labels=("Resend key",), hidden=(value, "Local file ID"))
        env = {k: v for k, v in os.environ.items() if k not in {
            "CI", "GITHUB_ACTIONS", "GITHUB_ACTOR", "GITHUB_STEP_SUMMARY"
        }}
        result = subprocess.run([*COMMAND, "--local-ids"], cwd=self.root, env=env, capture_output=True)
        self.assertEqual(result.returncode, 1)
        self.assertTrue(sha256(name.encode()).hexdigest()[:12].encode() in result.stderr)
        self.assertFalse(value.encode() in result.stderr or MARKER.encode() in result.stderr)

    def test_provider_coverage(self):
        examples = [
            (TOKEN, "OpenAI key"),
            ("sk" + "-ant-api03-" + "Y" * 64, "Anthropic key"),
            ("gh" + "p_" + "a" * 36, "GitHub token"),
            ("gl" + "pat-" + "a" * 24, "GitLab token"),
            ("np" + "m_" + "a" * 36, "npm token"),
            ("AK" + "IA" + "A" * 16, "AWS access key ID"),
            ("sk" + "_test_" + "a" * 24, "Stripe secret key"),
            ("xo" + "xb-" + "1" * 20, "Slack credential"),
            ("AI" + "za" + "b" * 35, "Google API key"),
            ("GO" + "CSPX-" + "b" * 28, "Google OAuth secret"),
            ("hf" + "_" + "x" * 36, "Hugging Face token"),
            ("SG" + "." + "a" * 22 + "." + "b" * 43, "SendGrid key"),
            ("-----BEGIN " + "OPENSSH PRIVATE KEY-----", "private key block"),
            ("\"clientSecret\": \"" + "a1" * 20 + "\"", "quoted credential assignment"),
        ]
        (self.root / "export").write_text("\n".join(value for value, _ in examples))
        self.git("add", "export")
        self.check(1, labels=[label for _, label in examples], hidden=[value for value, _ in examples])

    def test_ignored_output(self):
        # Render an inert ignored input into a browser payload. Only the output ships.
        (self.root / ".gitignore").write_text(".fixture-input\ndocs/build/\n")
        source = self.root / ".fixture-input"
        source.write_text(TOKEN)
        public = self.root / "docs/build"
        public.mkdir()
        browser = public / "app.js"
        browser.write_text("window.release = '" + source.read_text() + "'")
        self.git("check-ignore", "-q", "docs/build/app.js")
        self.check(1, labels=("OpenAI key",))
        self.check(1, "--artifact", public, labels=("OpenAI key",))
        browser.write_text("window.release = 'public'")
        self.check(0, "--artifact", public)

    def test_documents_and_names(self):
        folder = self.root / "docs" / MARKER
        folder.mkdir()
        for file in ["notes.DOCX", "Bitbloom-2026-01-01.json", "companion-progress-2026.json",
                     "Roshan Reading Results.json", ".env.local", "manual.pdf", "id_ed25519",
                     "study-backup.json", "class.xlsx", "family.sqlite3", TOKEN + ".png"]:
            (folder / file).write_text("fixture")
        self.git("add", "docs")
        self.check(1, labels=("private document", "personal app archive", "credential in filename",
                              "findings=11"))

    def test_pages_ebook(self):
        artifact = self.outer / "bundle.zip"
        artifact.write_bytes(pages(book("a complete ordinary lesson")))
        self.check(0, "--artifact", artifact, labels=("members=3",))
        artifact.write_bytes(pages(book(TOKEN)))
        self.check(1, "--artifact", artifact, labels=("OpenAI key",))
        artifact.write_bytes(pages(book("test", "private/" + MARKER + ".txt")))
        self.check(1, "--artifact", artifact, labels=("private directory",))
        artifact.write_bytes(b"unfinished")
        self.check(1, "--artifact", artifact, labels=("scan incomplete",))

    def test_nested_text_and_boundaries(self):
        folder = self.root / "docs/lessons"
        folder.mkdir()
        (folder / "notes.xhtml").write_bytes(b" " * (1 << 20) + TOKEN.encode())
        (folder / "chapter.mp3").write_bytes(TOKEN.encode("utf-16"))
        (folder / "map.data").write_text(TOKEN)
        self.check(1, labels=("OpenAI key (3)",))

    def test_nonregular_and_missing(self):
        original = self.root / "docs/index.html"
        original.unlink()
        self.check(1, labels=("tracked file missing",))
        if os.name != "nt":
            other = self.outer / MARKER
            other.write_text(TOKEN)
            original.symlink_to(other)
            self.check(1, "--artifact", self.root / "docs", labels=("non-regular file",),
                       hidden=("OpenAI key",))


if __name__ == "__main__":
    unittest.main(verbosity=1)
