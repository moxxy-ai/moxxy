---
'@moxxy/desktop': patch
'@moxxy/core': patch
'@moxxy/sdk': minor
---

Auto-approve is shown as it really is, also while a chat is starting and after the window reloads. The app shows the switch the conversation recorded, or says that it is not known yet. If you switch it while the chat is starting, the chat gets your choice before any message goes out. Switching it off before an agent's own "never ask" setting was read counts as your choice too. A new conversation (`/new`) keeps the switch you turned on; an agent's own setting never becomes yours.
