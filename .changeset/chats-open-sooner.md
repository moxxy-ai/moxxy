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

The app, its chats and the terminal open sooner. You can write while a chat starts, and the message goes out by itself when the chat is ready.

For plugin authors: `loadOnce` from `@moxxy/sdk` loads a library on first use. `startSkillDiscovery` from `@moxxy/core` begins with the skill folders it knows and takes the plugins' folders later. Plugins stay separate packages, imports stay the same, and browser and mobile builds still get the separate files.
