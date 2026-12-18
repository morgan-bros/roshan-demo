# Roshan maintenance

## Shared controls

A fix to a picker, dialog, menu, or other reusable control is not confined to the first screen that showed the problem. Find the other places that use it or offer the same interaction, then check them for the same defect and consistent presentation. Keep genuinely OS-owned file, camera, microphone, and color interactions native.

For picker work, run `node tests/pickers.cjs .` with Playwright 1.62.1 and Chromium installed. The Roshan picker check also runs on pull requests that touch the app or test. Check phone and desktop layouts and switch between Light, Dark, and Roshan in the app. Verify selecting, scrolling, dismissing, keyboard focus, disabled options, nested dialogs, and that the actions still do what they say. When practical, make the check fail on the old behavior before calling it a regression test.

## Live updates

Preserve existing study results, unfinished queues, and downloaded audio across updates and rollbacks. Test relevant upgrade and rollback behavior using disposable data. Use a new shell cache ID when shell content changes; leave the recording cache ID alone unless the recordings change. Do not ask users to clear storage or reinstall as an ordinary update step.

Use American spelling in Roshan-authored UI and teaching copy. Preserve direct quotations and the source record.
