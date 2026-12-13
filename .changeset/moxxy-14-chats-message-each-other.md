---
'@moxxy/desktop': minor
'@moxxy/cli': minor
'@moxxy/sdk': minor
'@moxxy/plugin-cli': minor
---

Chats of one desktop workspace can now write to each other. The agent gets `list_chats` and `message_chat`; a message waits in the other chat's queue, runs on that chat's own model, and its final answer comes back to the chat that wrote as a new message. The app checks the workspace at every message, stops an exchange after ten messages, and tells the sender when a message was not read. A user prompt from another chat carries `origin.kind: 'chat'` and the model reads it as a message from another agent, not from the person. The terminal shows such a message with its text, as "Message from chat" or "Answer from chat". Runner protocol 39.
