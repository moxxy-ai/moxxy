---
'@moxxy/sdk': patch
'@moxxy/core': patch
'@moxxy/config': patch
'@moxxy/channel-kit': patch
'@moxxy/chat-model': patch
'@moxxy/agent-connection-kit': patch
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

A chat reads about half as many files when it starts, which shortens the wait most right after Windows starts, when each file is checked on its first read. Node now loads the SDK and five shared libraries from one file each. Plugins stay separate packages, imports stay the same, and browser and mobile builds still get the separate files.
