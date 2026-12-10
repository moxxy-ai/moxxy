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
