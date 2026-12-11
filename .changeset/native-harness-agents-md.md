---
'@moxxy/cli': minor
'@moxxy/sdk': minor
'@moxxy/desktop': minor
---

Moxxy's own harness now follows the project's `AGENTS.md` (or `CLAUDE.md`) and loads skills from `.agents/skills` and `.claude/skills` in the project (and, when turned on, in the home folder), like Claude Code, Codex and OpenCode. Instruction files are read from the repository root down to the chat's folder, plus `~/.moxxy/AGENTS.md`, up to 32 KiB, and picked up again when they change. The desktop Skills view shows any workspace's own skills in a box with a workspace picker, apart from the global ones, and shows the skills of the `.claude/skills` and `.agents/skills` folders read-only, with their folder. Agent connections are not sent these files twice; each agent is offered only the shared skills it does not read itself (Claude Code gets `.agents/skills`, Codex gets `.claude/skills`).
