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

In Chromium, open **Offline** and choose **Install Roshan** when available.
On iPhone or iPad, open Roshan in Safari and use **Share > Add to Home Screen**.

Open Roshan online in the browser or installed app you plan to use offline.
In the compact layout, open **Menu → Offline**. On desktop, open **Offline**.
Wait for **Study pages ready offline in this browser**. Roshan saves the
study pages and Reading (about 74 MB for the main page) separately from
pronunciation recordings.

To save audio for just one week or chapter, follow these steps.

1. Open **Audio collection**. On a new device, **All recordings** is selected
   at first. For a WLC week, choose **19-week course**. For the other
   curriculum, choose **ChiMiShe**.
2. Under **Week or section**, choose the week or section you need. For a
   smaller ChiMiShe set, choose a **Chapter or module** when available.
3. Check the selection and remaining size before choosing
   **Download selected audio**. For example, Week 18 has 202 recordings
   (about 32 MB). Choose **All recordings** only if you want the full set of
   14,371 (about 849 MB).
4. Keep Roshan open until your selection says **Ready offline**. If interrupted,
   reopen **Offline** and choose **Resume download**. Roshan verifies each
   recording and keeps the files already saved.

Before leaving Wi-Fi, disconnect and reopen Roshan. Open your lesson and play
a recording. Clearing site data or browser storage eviction can remove saved
files. External dictionary and source links still need internet access.

Removing only downloaded audio does not delete study progress. A UI update
replaces only the app-shell cache and keeps your downloaded recordings.
A future app-shell release must bump the shell version in `assets/pwa-shared.js`; the audio pack version and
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
