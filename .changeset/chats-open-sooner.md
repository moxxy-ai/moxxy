---
'@moxxy/sdk': minor
'@moxxy/cli': patch
'@moxxy/desktop': patch
'@moxxy/core': minor
'@moxxy/agent-connection-kit': patch
'@moxxy/channel-kit': patch
'@moxxy/chat-model': patch
'@moxxy/client-core': patch
'@moxxy/config': patch
'@moxxy/desktop-host': patch
'@moxxy/plugin-browser': patch
'@moxxy/plugin-channel-whatsapp': patch
'@moxxy/plugin-embeddings-openai': patch
'@moxxy/plugin-provider-anthropic': patch
'@moxxy/plugin-provider-claude-code': patch
'@moxxy/plugin-provider-openai': patch
'@moxxy/plugin-stt-whisper': patch
'@moxxy/plugin-telegram': patch
'@moxxy/runner': patch
---

The app, its chats and the terminal open sooner, most of all on Windows and when you have many chats.

- The chat you left open starts together with the window, and a new chat opens almost at once.
- You can write while a chat starts. The message goes out by itself, once, when the chat is ready. Closing Moxxy before that drops it.
- A chat does not wait for the sign-ins of providers it does not use, and it opens after 10 seconds at the latest, also when its own agent has not said yet whether it is signed in.
- The model picker shows which providers Moxxy is still checking, and "no answer" after 30 seconds. Such a provider shows up by itself once it answers.
- "Finishing the update" does less work, and goes on where it stopped if you close Moxxy before it is done.

For plugin authors: `loadOnce` from `@moxxy/sdk` loads a library on first use. `startSkillDiscovery` from `@moxxy/core` begins with the skill folders it knows and takes the plugins' folders later. Plugins stay separate packages, imports stay the same, and browser and mobile builds still get the separate files.
