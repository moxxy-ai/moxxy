---
'@moxxy/sdk': minor
'@moxxy/cli': minor
'@moxxy/desktop': patch
'@moxxy/core': minor
'@moxxy/agent-connection-kit': minor
'@moxxy/config': patch
'@moxxy/desktop-host': patch
'@moxxy/plugin-provider-acp': patch
'@moxxy/plugin-provider-claude-code': patch
'@moxxy/plugin-provider-codex-agent': patch
'@moxxy/skills-builtin': patch
---

Your skills reach Claude Code, Codex, OpenCode and Antigravity from `~/.moxxy/skills`, the project, the folders in `skills.extraDirs` and the plugins you installed. A skill you save or change counts from your next message.

For plugin authors: `Skill` says which `plugin` it came with, and `skillInstructions` gives the text of a skill with its folder. `discoverSkills` and `startSkillDiscovery` take `cwd`. `@moxxy/sdk/server` gains `projectFolder`, `repositoryRoot`, `isInsideFolder`, `leadsInto` and `staysInFolder`. An `McpToolHandler` can offer `skills` (`McpSkillSource`) to an agent that takes skills from an MCP server. `buildSynthesizeSkillPlugin` takes `rescanBeforeTurns` instead of `rescanBeforeAgentTurns`.
