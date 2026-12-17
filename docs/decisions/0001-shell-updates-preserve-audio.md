# 0001. Keep Roshan shell and recording updates separate

**Accepted:** 2026-12-16 · **Sources:** [Dawn release PR](https://github.com/morgan-bros/roshan-demo/pull/12), [merged diff](https://github.com/morgan-bros/roshan-demo/pull/12/files), [release worker configuration](https://github.com/morgan-bros/roshan-demo/blob/ac94a070e5b16586eae218ec06a6ffc417047393/assets/pwa-shared.js).

For a visual or UI-only release, change the shell version and keep the recording pack version and index unchanged unless the audio catalogue itself changes. Update on the same origin. Do not routinely tell users to clear site data or reinstall. Study progress is stored separately from downloaded recordings.

In the dawn release, all three themes received refreshed artwork; only Roshan animates. Pause and reduced-motion support were retained. The PR reports that desktop and Android-sized Chromium checks and an in-place offline upgrade retained a preference, a study goal, and the exact bytes of one cached recording. This does not establish physical-device or full-library verification.

For future shell releases, test old-to-new on the same origin with synthetic nonempty progress plus sample cached audio. Record the candidate commit, browser, preserved data, and untested devices.
