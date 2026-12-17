# Roshan release checks

For a runtime change, open a pull request and verify the check for its latest revision before merging. Don't deploy or change required checks from this workflow.

1. **Browser:** Open the Offline menu in desktop and mobile Chromium. Confirm the panel stays on-screen, the contents scroll, download controls are reachable, and both Close and Escape return focus. This historically failed before [PR #3](https://github.com/morgan-bros/roshan-demo/pull/3).
2. **Version policy:** Compare the actual Git diff. Shell changes require a new shell version. A UI-only release must not bump the recording pack. If recordings changed, review the migration and integrity separately. See [the cache decision](decisions/0001-shell-updates-preserve-audio.md).
3. **Worker replay:** On unchanged recording-pack versions, exercise the actual worker with synthetic storage and prove the same recording still returns correct bytes offline. If the pack changed, the replay reports a skip, not proof of migration.
4. **Review the changed risk:** Browser emulation is not a physical-device test. For offline data changes, test an in-place update on the same origin with nonempty test data. For touch-specific changes, record at least one real-device check when available. List unverified scenarios explicitly.

The browser job has no writable GitHub token, installs no third-party agent tools, and does not deploy Pages. Evidence is attached to the run. After a second real feature PR, compare regressions caught before the user sees them, review time, and false alarms before adopting a broader toolkit.
