import unittest
from release_versions import violations


def config(shell="s1", pack="p1", extra=""):
    return "const shellVersion = '%s';\nconst packVersion = '%s';\n" % (shell, pack) + (
        "const shell = Object.freeze(['Roshan.html','assets/pwa-shared.js','pwa-media-index.json','assets/pwa.css'%s]);\n"
        % extra
    )


class ReleaseVersions(unittest.TestCase):
    def test_docs_only_need_no_bump(self):
        self.assertEqual(violations(config(), config(), ["docs/DECISIONS.md"]), [])

    def test_shell_with_correct_bump(self):
        self.assertEqual(violations(config(), config("s2"), ["assets/pwa.css", "assets/pwa-shared.js"]), [])

    def test_shell_without_bump(self):
        self.assertIn("without a shellVersion bump", violations(config(), config(), ["assets/pwa.css"])[0])

    def test_worker_without_bump(self):
        self.assertIn("without a shellVersion bump", violations(config(), config(), ["sw.js"])[0])

    def test_new_shell_path(self):
        self.assertIn("without a shellVersion bump",
                      violations(config(), config(extra=",'assets/new.js'"), ["assets/new.js"])[0])

    def test_ui_changes_keep_audio_version(self):
        self.assertIn("would strand", violations(config(), config("s2", "p2"), ["Roshan.html"])[0])

    def test_index_release_can_change_audio_version(self):
        self.assertEqual(violations(config(), config("s2", "p2"), ["pwa-media-index.json"]), [])

    def test_additive_media_does_not_require_reset(self):
        self.assertEqual(violations(config(), config(), ["media/new.mp3"]), [])

    def test_parse_failure_is_not_pass(self):
        with self.assertRaises(ValueError):
            violations(config(), "bad config", ["Roshan.html"])


if __name__ == "__main__":
    unittest.main()
