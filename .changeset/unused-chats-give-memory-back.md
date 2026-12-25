---
'@moxxy/sdk': minor
'@moxxy/cli': patch
'@moxxy/core': patch
'@moxxy/agent-connection-kit': patch
'@moxxy/plugin-browser': patch
'@moxxy/plugin-computer-control': patch
'@moxxy/plugin-mcp': patch
'@moxxy/plugin-provider-acp': patch
'@moxxy/plugin-provider-antigravity': patch
'@moxxy/plugin-provider-claude-code': patch
'@moxxy/plugin-provider-codex-agent': patch
'@moxxy/plugin-stt-local': patch
'@moxxy/plugin-terminal': patch
'@moxxy/plugin-tts-local': patch
'@moxxy/plugin-usage-stats': patch
'@moxxy/reflector-default': patch
'@moxxy/desktop': patch
---

A chat you have not used for 15 minutes gives back the memory it takes. Its background process ends, together with the agent and the servers it started. The chat stays in the list as it was. Open it or write to it, and it goes on in the same mode, on the same connection and with what you allowed for the conversation. A chat keeps its process while you look at it, also in the Mini Chat, while anything works in it or waits for you, and while it has a schedule, a webhook, a bot or a terminal you typed in.

`@moxxy/sdk` gains the `onIdleCheck` hook, where a plugin says whether it still needs the process of its chat. A plugin with an `onShutdown` and without this hook keeps that process running.
