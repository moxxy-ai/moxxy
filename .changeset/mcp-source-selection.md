---
"@moxxy/cli": patch
"@moxxy/sdk": patch
"@moxxy/agent-connection-kit": patch
"@moxxy/plugin-provider-codex-agent": patch
"@moxxy/plugin-provider-claude-code": patch
"@moxxy/plugin-provider-acp": patch
"@moxxy/desktop": patch
---

When Codex, Claude Code or OpenCode has its own MCP server with the same name as one in Moxxy, MCP settings can now pick which copy new chats use. The agent's own copy stays the default. If the agent reports that its copy failed or needs a sign-in, the chat uses Moxxy's copy (Codex and Claude Code report this; OpenCode does not). Moxxy now also reads OpenCode 2's own MCP servers, which it used to miss.

Claude Code's spelling of its server names is kept across restarts, so a server moved to Moxxy's copy is hidden from Claude even when the two names differ only in case. While the agent is still being asked, the settings show a placeholder where the picker will be.

Add MCP servers by pasting a configuration or endpoint into Settings. Assisted setup shows progress, approvals and the result in the dialog and leaves the chat history intact.
