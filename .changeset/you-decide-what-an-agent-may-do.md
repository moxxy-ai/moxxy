---
'@moxxy/sdk': minor
'@moxxy/cli': patch
'@moxxy/desktop': patch
'@moxxy/core': patch
'@moxxy/channel-kit': patch
'@moxxy/desktop-host': patch
'@moxxy/plugin-channel-discord': patch
'@moxxy/plugin-cli': patch
'@moxxy/plugin-provider-acp': patch
'@moxxy/plugin-provider-codex-agent': patch
'@moxxy/plugin-telegram': patch
'@moxxy/runner': patch
---

Auto-approve is one switch for a conversation, in the desktop, the terminal, Telegram and Discord. With it off, OpenCode asks before it runs a command, changes a file or opens a web page.

For plugin authors: `waitUpTo` from `@moxxy/sdk` waits for a piece of work, but no longer than the time you give it.
