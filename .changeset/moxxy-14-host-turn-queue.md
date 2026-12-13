---
'@moxxy/desktop': patch
---

Messages sent while a desktop chat is working now wait in one queue per chat in the app's main process. They run in order once the chat is free, also after a turn a channel bot or the terminal ran, and the queue is kept when the chat's runner reconnects.
