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

An agent's questions reach you, and auto-approve is shown as it really is.

- Auto-approve is one switch for a conversation, in the desktop, the terminal (`/auto-approve`), Telegram and Discord. It stays on until you turn it off, also after `/new`. While a chat starts, the app may say that it is not known yet.
- With auto-approve off, OpenCode asks before it runs a command, changes a file or opens a web page, and so do its helpers. If you set OpenCode up yourself to ask, it asks about what you chose.
- When auto-approve is on only because OpenCode is set up that way, what OpenCode itself asks about, such as reading a `.env` file, still comes to you.
- In the terminal, a question names the files and folders it is about and says when one lies outside the project.
- An agent that goes on by itself after its turn asks you in the desktop app too.

For plugin authors: `waitUpTo` from `@moxxy/sdk` waits for a piece of work, but no longer than the time you give it.
