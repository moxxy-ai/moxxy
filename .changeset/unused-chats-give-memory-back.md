---
'@moxxy/sdk': minor
'@moxxy/cli': patch
'@moxxy/desktop': patch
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
---

A chat with nothing to do for 15 minutes gives its memory back and stays in the list. Open it or write to it, and it goes on in the same mode, on the same connection and with what you allowed.

For plugin authors: with the `onIdleCheck` hook of `@moxxy/sdk` a plugin says whether it still needs the process of its chat. A plugin with an `onShutdown` and without this hook keeps that process running.
