---
'@moxxy/desktop': patch
'@moxxy/desktop-host': patch
'@moxxy/sdk': patch
'@moxxy/client-core': patch
'@moxxy/desktop-ipc-contract': patch
'@moxxy/core': patch
'@moxxy/runner': patch
'@moxxy/cli': patch
'@moxxy/workspace-registry': patch
---

Media opens at once, however many large pictures a chat has: small copies are made in the background, and a clicked picture shows right away and sharpens a moment later. Pictures a message shows from your computer appear in the chat, one on the web is a link that opens it, and chats with large pictures open faster.

For plugin authors: `isWorkingScreenshot` and `WORKING_RETENTION` are now in `@moxxy/sdk/tool-display` too, for code that runs in a browser.
