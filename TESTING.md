# Test AstraSync 0.8.0

## 1. Upgrade without losing your queue

- [ ] In the old Journal, download any queued code and copy its notes as a backup. Record the extension ID and path shown in Chrome's extension details.
- [ ] Update the same checkout with `git pull --ff-only` or copy the new extension files over that same folder. Keep the folder location and Chrome profile unchanged. Do **not** uninstall or remove the old extension.
- [ ] Close old AstraSync tabs. Open `chrome://extensions`, enable Developer mode and click the circular **Reload** icon on AstraSync. Confirm **0.8.0** and the same ID. Restarting the browser alone can leave the old worker running.
- [ ] Click the pinned icon. A popup should open over the active page. Click Journal and confirm previous entries remain. Check every queued entry before reconnecting. Reconnecting will retry pending uploads to the matching destination, including previously approved public submissions.

- [ ] If Settings shows **Reload AstraSync to enable TUF**, keep Developer mode on and click **Reload AstraSync**. Settings should reopen as **v0.8.0** without the card. Reconnect GitHub if the token was session-only, then turn on the **TakeUForward auto-sync** switch and approve the browser's site access prompt.

## 2. Verify a real write

Use an initialized private test repository and a fine-grained token limited to that repository with Contents read and write. Use only non-sensitive test material. For an existing queued upload, keep the original repository, branch and folder and confirm the intended visibility.

- [ ] Click the gear, fill Settings and verify. This creates a constant unreferenced Git blob, with no branch change. **Verify write access · GitHub 403** means the test failed. Check the selected owner, repository, token permission and organisation approval. Keep the token private.
- [ ] On a LeetCode problem, press Alt + Shift + S. Confirm the URL, title and destination. Paste your own code, select a result, add a unique note such as "release check 02", choose assistance and tick Review later.
- [ ] Save. Expect **Synced to GitHub** and a working commit link. On GitHub verify the selected branch and folder, exactly one new commit for this attempt, the matching solution file and attempt.json with the right result, revision flag and note. Never include credentials or private data in code or notes.
- [ ] On a TUF practice problem use selected code → right-click → Save selected code in AstraSync. Inspect line breaks and indentation. If the editor handles the menu itself or strips whitespace, use copy and paste. Check that a different problem has a separate directory.
- [ ] For a public destination verify both the Settings opt-in and the per-save checkbox. Leave the checkbox unticked to test blocking without publishing.
- [ ] To check branch protection, confirm a rejected push stays queued with the failing stage shown. Do not weaken existing branch rules.

## 3. Check the edges

- [ ] Enter code and a note. Close and reopen the popup on the same problem tab. Expect draft recovery. Opening another problem must not transfer the code.
- [ ] Save the same fields twice within 60 seconds. Expect the second save to be rejected. Change the code and retry to record a distinct attempt.
- [ ] Pause sync in Settings. Save a test attempt locally. Verify the badge, then reconnect to a different repository and confirm no copy appears there. Reconnect to the original destination and check the original queue drains.
- [ ] After connecting, disconnect the network and save. Expect a queued entry with downloadable code. Restore the network, retry and check the badge clears. Reopen Journal and verify only one corresponding commit.
- [ ] Open **Calendar** in Journal, click a coloured day and confirm only its attempts are listed. Click it again to clear.
- [ ] Open a committed solution file. The first lines should name the problem, link, result and local time, with your code unchanged below.
- [ ] Search by topic, filter Review later, toggle the theme and export with **Weekly .md**. Compare the last 168 hours with the saved entries. Reported results come from the user. The export excludes source and tokens.
- [ ] Restart with Remember off and check that pending code survives and the token clears. Repeat with Remember on and confirm automatic reconnection. Use Pause & forget and restart to verify removal.

## 4. Test auto-sync on a private repository

- [ ] Check the exact destination, tick the sharing notice and turn on the switch. Grant the site permission. Run a solution without submitting. No upload should occur.
- [ ] Submit a practice attempt. Look for a 20-second countdown. Cancel and check that there is no commit.
- [ ] Submit again, add a note and close the popup. Check for a single commit after the countdown. Compare the saved code, language, note and submission ID with the attempt. The detected result should match LeetCode.
- [ ] Submit and click into the note field. The countdown should show **Paused**, then continue when you leave the field.
- [ ] Submit another attempt of the same problem, set the verdict and click Save now. Check for a second distinct commit. Revisiting old history alone must not create commits.
- [ ] Turn off auto-sync. Check that submitting again does not publish anything. Re-enable only for personal practice.

## 5. Test LeetCode prompts

- [ ] Turn on LeetCode reminders in Settings. Use a private test destination. Submit in a foreground practice tab and check for the popup on a new submission URL. Close it without saving. No new commit should appear.
- [ ] Return to the problem, paste a harmless test copy in the popup and click Arm snapshot. Confirm, then submit in that same tab within ten minutes. Verify one Unverified attempt with the expected code and submission ID. Opening a previously unseen history link for this problem can trigger this upload too.
- [ ] Reload the same submission. It should not upload again. Submit again with a different ID and check for a fresh reminder. Cancel a newly armed snapshot and confirm the next link does not upload.
- [ ] Disable reminders. Confirm manual saving still works.

## Reporting a failure

Record the extension version, browser version, the action, the status and the error stage. Redact personal information. Never share GitHub tokens, cookies or authentication headers. Keep the queued record until the upload is confirmed.

## TakeUForward free-account check

- [ ] Verify GitHub is connected to a private test destination. Enable TUF separately. Confirm the LeetCode setting stays unchanged.
- [ ] Open a free TUF practice problem on the site itself. Run should add nothing. Submit your own solution and keep the tab active. Check the 20-second popup, then cancel. No commit should appear.
- [ ] Submit again, add a note and let the timer finish. Verify one Journal entry, a result that matches TUF and matching full source in the GitHub commit under tuf/. Repeat with a selected result and Save now.
- [ ] Submit one correct and one deliberately wrong solution. Check that the popup shows **Result detected** with the matching result. Pick a different result during a countdown and confirm your choice is the one saved.
- [ ] Disable TUF and verify a later attempt adds nothing. If detection fails, record only the problem URL, browser version and whether the toast appeared. Keep tokens and request bodies private.
