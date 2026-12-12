---
'@moxxy/cli': patch
'@moxxy/desktop-host': patch
'@moxxy/plugin-plugins-admin': patch
'@moxxy/channel-kit': patch
'@moxxy/sdk': patch
'@moxxy/workspace-registry': patch
---

The Signal and iMessage channels are gone. Moxxy now talks through Slack, Telegram, WhatsApp and Discord. The desktop Channels place no longer lists Signal or iMessage, the plugin catalog no longer offers `@moxxy/plugin-channel-signal` or `@moxxy/plugin-channel-imessage`, and `moxxy onboard` no longer offers Signal. Conversations those channels recorded still read back.
