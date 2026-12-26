---
'@moxxy/sdk': patch
'@moxxy/channel-kit': patch
'@moxxy/plugin-cli': patch
'@moxxy/plugin-telegram': patch
'@moxxy/plugin-channel-discord': patch
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

Switching to another provider with `/model` works in a terminal or a bot that joined a running Moxxy. The Moxxy that runs the conversation makes the switch, with its own keys and settings, including a provider address you set yourself. When a switch fails, you see why and the conversation stays as it was.
