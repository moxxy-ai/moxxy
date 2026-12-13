---
'@moxxy/desktop': minor
'@moxxy/sdk': minor
'@moxxy/cli': minor
---

Messages between the chats of a desktop workspace now look like a messenger's. A message the agent sent to another chat shows that chat's avatar and name, the whole text and a live status (Sent, Queued, Reading…, Needs you, Answered, Ended without an answer, Not read); a message from another chat comes in with the writer's name, and an answer to it says where it went. Type `#` in the composer to point a message at another chat of the workspace, or join one from the + menu; the model is told which chat each `#name` is. The sidebar preview names the writer, a waiting message says who sent it, and ⌘K goes to another chat or starts a new session. The SDK adds `ChatMessageDisplay`, `MentionedChat` (`user_prompt.chats`) and a message id and outcome on `ChatOrigin`.
