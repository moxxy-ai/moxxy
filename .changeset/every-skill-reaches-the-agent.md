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

Every skill reaches the agent that should use it, wherever you keep it.

- Skills from `~/.moxxy/skills`, the project, the folders in `skills.extraDirs` and installed plugins reach Claude Code, Codex, OpenCode and Antigravity. The agent knows the folder of a skill, so it opens its `references/…` and `scripts/…` at once. A newer OpenCode 2 lists your skills among its own, as `moxxy:<name>`.
- A skill you save or change counts from your next message.
- A project's skills and its `AGENTS.override.md`, `AGENTS.md` and `CLAUDE.md` come from that project: a link, or a skill folder named in its `moxxy.config.yaml`, leads only inside it. Your own `~/.moxxy` can link to other folders; a link to a whole disk is skipped.
- A skill also loads when its file starts with a byte order mark, has `version: 1.0`, a `metadata:` or `schedule:` block, `triggers` or `tags` as plain text, or a description over several lines.

For plugin authors: `Skill` says which `plugin` it came with, and `skillInstructions` gives the text of a skill with its folder. `discoverSkills` and `startSkillDiscovery` take `cwd`. `@moxxy/sdk/server` gains `projectFolder`, `repositoryRoot`, `isInsideFolder`, `leadsInto` and `staysInFolder`. An `McpToolHandler` can offer `skills` (`McpSkillSource`) to an agent that takes skills from an MCP server. `buildSynthesizeSkillPlugin` takes `rescanBeforeTurns` instead of `rescanBeforeAgentTurns`.
