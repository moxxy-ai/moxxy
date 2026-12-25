---
'@moxxy/desktop': patch
---

Messages waiting in a chat are kept. When the chat's process restarts, for example after you change the voice, the skill folders or a provider, they stay in the queue and go out by themselves, once and in order, when the chat is back. When the chat refuses a message, for example because a local model server is off, you see why, and the text and files come back to the field together with everything that waited behind them. Messages still waiting when you start a new conversation come back to the field too, and so does one you send at the moment the chat's process ends. All of this also works in the Mini Chat, and for a message that waits behind an answer a bot or the terminal started.
