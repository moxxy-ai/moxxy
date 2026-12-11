---
'@moxxy/plugin-provider-ai-gateway': minor
'@moxxy/plugin-plugins-admin': patch
'@moxxy/desktop-host': patch
'@moxxy/sdk': minor
'@moxxy/core': patch
'@moxxy/cli': minor
'@moxxy/desktop': minor
'@moxxy/runner': patch
'@moxxy/channel-kit': patch
'@moxxy/plugin-cli': patch
'@moxxy/plugin-telegram': patch
---

Connect Vercel AI Gateway with one key and choose from its live chat model catalog. Moxxy reads context limits and capabilities from Gateway, runs tools and permission checks in its own harness, and records the usage returned by Gateway. The desktop conversation lets you choose the model's default reasoning effort, a specific level, or Off where the model supports it.

The plugin catalog lists it, and the desktop seed and `install.sh` ship it with the other providers.

Providers get an optional `loadModels()`: when a turn has no model to pick yet because the provider is still reading its list, the runtime waits for it and picks again, instead of failing with "no models configured".

The TUI `/model` picker and the Telegram and Discord `/model` commands list the Gateway's models too: a connected provider that lists its models at runtime (`ProviderDef.discoverModels`) has them read at start and when a key is saved, and every client gets them through the session info.

The desktop key form for built-in providers no longer suggests an `sk-…` key or says the model list ships with moxxy: Gateway keys look different and Gateway models are read live. Settings → Providers and the model picker name it Vercel AI Gateway (and OpenAI, Anthropic) the same way the first-run key form does.

A 403 from Gateway now shows Vercel's own reason (for example a missing card on the account) instead of blaming the key; a bad key still reports a 401 with the key hint.

The desktop model picker has a search box: it finds a model by any parts of its name, in any order, which makes the Gateway's hundreds of models usable.

A Gateway model that reads text only no longer fails when a screenshot or attachment is in the conversation: the image becomes a one-line note in its place.
