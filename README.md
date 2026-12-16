# Roshan
The web edition of the November Roshan Persian study application. Open [Roshan](./Roshan.html#home).
It includes the original course catalogue, pronunciation recordings, and timed Speed Reading with
100 passages, 300 questions and bilingual reviews.

The site uses browser storage for progress. Progress from a different offline or web origin does
not transfer automatically; use the built-in transfer tools where supported. Microphone access,
if used, prompts for permission. Installers, private local paths, and classroom report documents
are not part of this web edition. Vazirmatn is distributed with its
[Open Font License](./fonts/OFL.txt).


## Install and use offline

Open the real Roshan page while online and give the offline app setup time to finish.
The **Offline** menu shows when the app is ready and offers installation instructions.
In Chromium, use **Install Roshan** when available; on iPhone or iPad, open Roshan
in Safari and use **Share > Add to Home Screen**.

The approximately 74 MB app shell is prepared independently of the audio.
Reading and the app open offline after that preparation. To listen offline, explicitly
select **Download all audio** in the Offline menu. It prepares all 14,371 original
recordings (about 849 MB), verifies each file, and resumes from saved files after
a pause, closed tab, or connection problem. Keep the tab open while downloading.
Use a reliable connection and adequate device storage. Test offline before relying
on it: clearing site data or browser storage eviction can remove offline files.
External dictionary and source links still need internet access.

Removing only downloaded audio does not delete study progress. A UI update replaces
only the app-shell cache, not the completed audio pack. A future app-shell release
must bump the shell version in \`assets/pwa-shared.js\`; the audio pack version and
index should change only if the actual recording set changes.

## Mobile update

Open Roshan once online after a host update. Keep the same installed icon and
browser profile. Do not clear site data to update. Close and reopen after the
new shell is ready. Vocabulary progress and Reading state are independent
from app and audio caches.

- **Study** links to guided terms, self-rated flashcards and vocabulary quizzes.
  **Reading** opens timed reading. **More** holds reference pages and the experimental Shadowing Lab. **Settings** holds appearance and backups. Lab comparisons are not pronunciation grades.
- **Offline** offers all recordings, the full WLC or ChiMiShe curriculum,
  or an individual WLC week / ChiMiShe chapter, section or semester. The picker
  uses published source memberships rather than inferring groups from filenames.
  Only existing weeks with recordings appear; supplements are a separate choice.
  Already-saved recordings count for every applicable selection.
- **Reading → Reading backups and results** saves and restores completed reading
  history on a compatible catalogue. Preview before replacing saved reading
  history. Finish a running session before exporting. The results export is
  distinct from the restorable reading backup and vocabulary backups.
- On iPhone use Safari's Add to Home Screen action, then open the installed
  app before downloading recordings or beginning real study. Test offline
  before relying on it. A documented installation path does not certify the
  first full download or playback on a particular device.

To regenerate the audio picker after changes to the catalogue or recording
index, run `python tools/build-audio-scopes.py .` and validate the generated
scope membership against the corresponding published media index.
### Phone and desktop layouts

Roshan uses one install and one set of study progress and offline audio. On narrower screens, Automatic shows a compact header. Open **Menu** for Home, Lessons, Study, Reading, More, Settings, search, curriculum and offline tools. In Settings, set **Display mode** to Mobile (compact) or Desktop to override Automatic; Roshan remembers your choice on this browser or install. The compact exercise uses regular page scrolling so long answers and enlarged text stay readable.

When the site is updated, use the same address and home-screen icon. If an already-open app still shows the previous layout, visit the same URL in the browser while online and then reopen the installed app. Do not clear site data or reinstall to update.

### Persian typography

In **Settings > Persian font** or directly on Reading setup, choose a traditional, modern,
or calligraphic typeface. The picker previews the font immediately and the choice
applies to Persian across the app, including Speed Reading. It is a browser-local
display preference, separate from study backups and audio downloads. Noto Naskh
Arabic is the default. The Persian wordmark on Home always uses Noto Nastaliq.
English keeps its original typeface.

All choices are bundled for offline use. No Microsoft font is distributed.
Six additional Arabic-script WOFF2 files come from Google Fonts and are shipped
with their corresponding SIL Open Font License notices in the [fonts](fonts)
folder. Together those six files add 627,996 bytes to the app shell.
