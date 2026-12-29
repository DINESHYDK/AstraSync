# AstraSync privacy

AstraSync runs in the local Chrome profile. It requests activeTab to suggest a supported problem link after a user gesture, contextMenus for explicitly selected code, storage for preferences and records, alarms for retries, and access to https://api.github.com/ to verify the destination and write Git commits.

The user chooses what to paste, send through the context menu and save. Popup drafts and selected text can remain in Chrome session storage until the tab closes or Chrome exits. On connection, credentials go directly to GitHub over HTTPS. The token is held in Chrome session storage and cleared on pause, extension reload or browser restart. Revoke the token in GitHub settings to invalidate it.

On save, source code, self-reported results, notes and problem metadata are sent to the selected GitHub repository when connected. Offline entries retry automatically for the matching destination. Anyone with repository access can see that history. Public repositories expose it to the public. Changing repository visibility later can expose earlier commits.

Local storage is not an encrypted vault. It contains preferences, journal metadata, notes, queued source and sync status. Remove entries individually in Journal or uninstall the extension to clear its local storage. Downloaded exports, GitHub commits and repository clones remain separate. Keep secrets, private test data and credentials out of submissions.

There is no analytics service, external AI integration or automatic mentor notification. A mentor can only review data that you share with them or grant them access to.
