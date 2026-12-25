---
'@moxxy/core': patch
'@moxxy/runner': patch
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

A chat opens even when the agent it runs on has not said yet whether it is signed in. It opens after 10 seconds at the latest, on the same agent and model. The header says whom Moxxy is checking, and you can pick another model. A message you send meanwhile waits for the agent; if it does not answer within 30 seconds, the chat tells you so. As soon as the agent answers, it goes on by itself. The terminal starts the same way.
