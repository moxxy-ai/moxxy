---
'@moxxy/sdk': minor
'@moxxy/core': minor
'@moxxy/agent-connection-kit': minor
'@moxxy/plugin-provider-claude-code': patch
'@moxxy/plugin-provider-codex-agent': patch
'@moxxy/plugin-provider-acp': patch
'@moxxy/skills-builtin': patch
'@moxxy/desktop-host': patch
'@moxxy/cli': minor
'@moxxy/desktop': patch
---

Every skill reaches the agent that should use it, wherever you keep it.

- **Many skills.** Claude Code and OpenCode 2 see all of them, the project's first.
- **Files that come with a skill.** The agent is told which folder a skill is in, so it opens `references/…` and `scripts/…` at once.
- **Skills from more places.** Links to skill folders in `~/.moxxy/skills` are followed, and a link to a whole disk is skipped. Folders in `skills.extraDirs` and the skills of plugins you installed also reach Claude Code, Codex, OpenCode and Antigravity.
- **Changes in an open chat.** A skill you save or change counts from your next message, also on models Moxxy runs itself.
- **More ways to write a skill file.** A skill also loads when its file starts with a byte order mark, has `version: 1.0`, a `metadata:` or `schedule:` block, `triggers` or `tags` as plain text, or a description over several lines.
- **Moxxy's browser and Computer Use.** Their skills come with their tools, also when the agent has a skill of the same name, as OpenCode 2 has its own `browser`.
- **The agent's own skills.** An agent that looks in Moxxy for a skill from a folder it reads itself gets that skill.

For plugin authors: `Skill` says which `plugin` it came with, `skillInstructions` gives the text of a skill with its folder, and `buildSynthesizeSkillPlugin` takes `rescanBeforeTurns` instead of `rescanBeforeAgentTurns`.
