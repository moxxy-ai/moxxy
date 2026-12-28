---
'@moxxy/desktop': patch
'@moxxy/core': patch
'@moxxy/cli': patch
'@moxxy/sdk': minor
---

Auto-approve is shown as it really is, also while a chat is starting and after the window reloads. The app shows the switch the conversation recorded, or says that it is not known yet. If you switch it while the chat is starting, the chat gets your choice before any message goes out. Switching it off before an agent's own "never ask" setting was read counts as your choice too. A message sent while that setting is still being read waits for it, so it runs under the switch you see. A new conversation (`/new`) keeps the switch you turned on; an agent's own setting never becomes yours.

For plugin authors: `waitUpTo` from `@moxxy/sdk` waits for a piece of work, but no longer than the time you give it.
