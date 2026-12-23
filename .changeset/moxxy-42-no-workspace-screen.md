---
'@moxxy/desktop': patch
---

Fix MOXXY-42: removing the last workspace no longer leaves the app without a runner. The chat surface is replaced by a "No workspace" screen with a "New workspace" button, so the deleted conversation is never visible and the composer is never reachable. The removal confirmation now says plainly that the workspace's conversations are permanently deleted and its folder's files are kept.