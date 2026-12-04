---
'@moxxy/cli': minor
'@moxxy/sdk': minor
'@moxxy/desktop': minor
---

Screenshots that Computer Use and Moxxy Browser take while the agent works no longer pile up in a conversation. While a turn runs, the agent sees every screenshot. When a regular turn finishes or Goal mode reports success, the newest screenshot stays in the chat and in Media. The files of the other working screenshots are deleted, and the model sees a note in their place. An interrupted turn or a goal that still needs input keeps its screenshots so the agent can continue with them. Plan, Research and other modes leave cleanup to a later regular turn or completed goal in the same chat. Pictures you attach, pictures from other tools and existing chats keep their images. `MOXXY_WORKING_SCREENSHOTS=keep` keeps every screenshot.
