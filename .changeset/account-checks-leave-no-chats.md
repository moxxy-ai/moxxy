---
'@moxxy/plugin-provider-antigravity': patch
'@moxxy/desktop': patch
---

Checking the Google Antigravity account adds no chats to it. Antigravity tells its models only in a new chat, which it saves; Moxxy removes that empty chat right after the check, without making you wait. Your own Antigravity chats stay. `agy conversations list` shows what Antigravity has saved, and `agy conversations clean` deletes the chats you name.
