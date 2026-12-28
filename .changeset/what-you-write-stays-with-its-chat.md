---
'@moxxy/desktop': minor
'@moxxy/core': patch
'@moxxy/client-core': minor
'@moxxy/desktop-ui': patch
'@moxxy/runner': patch
---

What you write stays with its chat, and a message waiting in the queue can be edited.

- Edit a waiting message together with its files, in the main window or in the Mini Chat. It keeps its place and is not sent until you save or cancel.
- Waiting messages and the mode survive a restart of the chat's process. A message the chat refuses comes back to the field with its files, and you see why.
- Unsent text and files stay with their chat when you open another one or close the Mini Chat.
- A question stays on screen until you answer it, also after the window reloads.
- `/new` clears the conversation and keeps the chat, with its name, project and provider. The command palette (⌘K / Ctrl+K) lists the same actions as the slash menu.
- On Linux, the app menu and the dock show the Moxxy icon.
