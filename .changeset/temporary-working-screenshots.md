---
'@moxxy/cli': minor
'@moxxy/sdk': minor
'@moxxy/desktop': minor
---

Screenshots that Computer Use and Moxxy Browser take while the agent works no longer pile up in a conversation. While a turn runs, the agent sees every one as before. When the turn finishes, the newest screenshot stays in the chat and in Media, and the files of the others are deleted; the model is told in their place that the screenshot was not kept, and takes a new one when it needs to look again. A stopped or failed turn keeps its screenshots, so "continue" picks up with them, until a later turn finishes. Pictures you attach and pictures from other tools are kept as before, and existing chats are not changed. `MOXXY_WORKING_SCREENSHOTS=keep` keeps every screenshot as before.
