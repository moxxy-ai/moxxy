---
'@moxxy/agent-connection-kit': minor
'@moxxy/plugin-provider-acp': patch
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

A newer OpenCode 2 lists your Moxxy skills among its own, as `moxxy:<name>`, and opens them with its own skill tool, from the first message of a chat. A skill you save or change while the chat is open is there from your next message. The chat names the skill OpenCode opened and shows each use once.

For plugin authors: an `McpToolHandler` can offer `skills` (`McpSkillSource`) to an agent that takes skills from an MCP server.
