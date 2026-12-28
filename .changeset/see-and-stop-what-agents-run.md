---
'@moxxy/sdk': minor
'@moxxy/cli': minor
'@moxxy/desktop': minor
'@moxxy/core': patch
'@moxxy/agent-connection-kit': minor
'@moxxy/chat-model': patch
'@moxxy/client-core': patch
'@moxxy/mode-plan': patch
'@moxxy/plugin-browser': patch
'@moxxy/plugin-cli': patch
'@moxxy/plugin-provider-acp': minor
'@moxxy/plugin-provider-antigravity': patch
'@moxxy/plugin-provider-claude-code': patch
'@moxxy/plugin-provider-codex-agent': patch
'@moxxy/runner': patch
---

You see what agents run in the background, and you can stop it.

- The Agents pane shows what background commands of Claude, Codex and OpenCode 2 print while they run, and the steps of OpenCode 2's helpers. Stop ends a command or a helper, in OpenCode 2 together with everything it started, and the pane tells you when it could not.
- Commands Claude is running end when you quit Moxxy, remove a chat, start a new one or press Ctrl+C in the terminal, on Windows as on macOS and Linux.
- Codex's commands read the way you would type them.
- OpenCode 2 is ready the first time you open it on a new computer, and plan mode ends with a plan card on every OpenCode model.
- An agent can use Moxxy's browser in any chat, also while you look at another one.
- Checking the Google Antigravity account adds no chats to it.
