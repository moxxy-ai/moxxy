---
'@moxxy/sdk': minor
'@moxxy/plugin-provider-openai': patch
'@moxxy/plugin-provider-anthropic': patch
'@moxxy/plugin-stt-whisper': patch
'@moxxy/plugin-embeddings-openai': patch
'@moxxy/plugin-browser': patch
'@moxxy/plugin-telegram': patch
'@moxxy/plugin-channel-whatsapp': patch
'@moxxy/desktop': patch
---

A chat starts sooner because it reads only the libraries it uses. The OpenAI and Anthropic libraries are loaded when you pick one of their models, and a message sent straight away waits for them. The ones behind OpenAI speech recognition, OpenAI embeddings, `web_fetch` and pairing codes are loaded on first use. All models still show in the picker. `@moxxy/sdk` gains `loadOnce` for plugins that do the same.
