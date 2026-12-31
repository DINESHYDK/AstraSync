# AstraSync privacy

AstraSync runs in the local Chrome profile. It requests activeTab to suggest a supported problem link after a user gesture, contextMenus for explicitly selected code, storage for preferences and records, alarms for retries, and access to https://api.github.com/ to verify the destination and write Git commits.

With manual saving, the user chooses what to paste, send through the context menu and save. Popup drafts and selected text can remain in Chrome session storage until the tab closes or Chrome exits. On connection, credentials go directly to GitHub over HTTPS. By default the token lives in browser session storage. Remember on this device additionally saves an AES-GCM encrypted copy and a non-extractable Web Crypto key in this profile’s IndexedDB. Anyone controlling the profile can use that key. This is not an OS keychain. Use Pause & forget to erase the saved copy. Revoke the token in GitHub settings to invalidate it.

Automatic mode is off by default. When enabled for a destination, all matching attempts in this browser profile are eligible for automatic publication, including unsuccessful ones. The extension uses webRequest on the practice Submit path to obtain your outgoing source and language. It correlates the request with a submission URL in the same tab. It does not request headers, cookies, response bodies or page contents. The scripting permission displays a short local notice. Pending source is held in browser session storage while awaiting a match, normally up to 90 seconds. A matched attempt is held in local storage for a 20-second review before automatic queuing. Cancelling during review removes that entry. Do not enter private information in code or notes.

Optional LeetCode prompts request access to leetcode.com and www.leetcode.com. AstraSync checks browser tab URL changes locally and remembers seen submission IDs during the session. An armed snapshot can upload on a matching history link. A submission ID may be included in the saved metadata. The reminder-only mode does not collect source code.

On save, source code, self-reported results, notes and problem metadata are sent to the selected GitHub repository when connected. Offline entries retry automatically for the matching destination. Anyone with repository access can see that history. Public repositories expose it to the public. Changing repository visibility later can expose earlier commits.

Local storage is not an encrypted vault. It contains preferences, journal metadata, notes, queued source and sync status. Remove entries individually in Journal or uninstall the extension to clear its local storage. Downloaded exports, GitHub commits and repository clones remain separate. Keep secrets, private test data and credentials out of submissions.

There is no analytics service, external AI integration or automatic mentor notification. A mentor can only review data that you share with them or grant them access to.
