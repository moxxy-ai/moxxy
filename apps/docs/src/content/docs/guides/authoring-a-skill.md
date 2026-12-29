---
title: Authoring a skill
description: Markdown + frontmatter that instructs the agent how to handle a class of prompts.
---

Skills are **prompt-only** — they never contain executable code. They are just instructions the agent reads when invoked. Drop a Markdown file with YAML frontmatter into one of these directories:

| Path | Scope |
|---|---|
| `./.moxxy/skills/<slug>.md` | Project (checked into git) |
| `./.agents/skills/<slug>/SKILL.md`, `./.claude/skills/<slug>/SKILL.md` | Project, shared with other agents |
| `~/.moxxy/skills/<slug>.md` | User (this machine) |
| `~/.agents/skills/<slug>/SKILL.md`, `~/.claude/skills/<slug>/SKILL.md` | User, shared with other agents (off unless turned on, see below) |
| A folder listed in `skills.extraDirs` | User (this machine) |
| `<plugin>/skills/<slug>.md` | Bundled with a plugin |
| `@moxxy/skills-builtin` | Framework default |

A skill can also be a folder, `<slug>/SKILL.md`, with reference files next to it — the layout
`npx skills` and Claude Code use. The agent is told which folder the skill is in, so write paths
to those files relative to it (`references/api.md`, `scripts/check.sh`). In the shared `.agents/skills` and `.claude/skills` folders Moxxy
reads only this folder layout, so a skill's reference files are never taken for skills.

The home folders `~/.claude/skills` and `~/.agents/skills` belong to Claude Code and Codex and
often hold many skills, and each loaded skill is listed in every message. So Moxxy reads them only
when you turn them on: the switch "Skills from Claude Code and Codex" in the desktop Skills view, or
in `~/.moxxy/config.yaml`:

```yaml
skills:
  includeHomeFolders: true
```

The terminal `/settings` panel has the same switch. The desktop restarts the open chats when the switch changes, and they keep their conversation. The
terminal reads the setting when it starts. The project folders `./.claude/skills` and
`./.agents/skills` are always read.

To load skills from another folder, for example one your team shares, list it in the config:

```yaml
skills:
  extraDirs:
    - ~/work/team-skills
```

A skill can also be a link to a file or a folder:

- In your own folders (`~/.moxxy/skills`, and `extraDirs` outside the project) the link can lead anywhere
  except to a whole disk.
- In a project's folders it leads only inside that project: its git repository, or the working
  folder when there is none. A new skill for the project is saved inside it as well.

A `moxxy.config.yaml` in a project names skill folders of that project. For skills your team keeps
next to its projects, list their folder in `extraDirs` in your own `~/.moxxy/config.yaml`.

A skill you save or change while a chat is open counts from your next message in it.

When two skills have the same name, the later one in this order wins: built-in, plugin,
`skills.extraDirs`, `~/.claude/skills`, `~/.agents/skills`, `~/.moxxy/skills`, `./.claude/skills`, `./.agents/skills`,
`./.moxxy/skills`. Moxxy's own folder wins over the shared ones at the same level.

Moxxy also offers your skills, and those of the plugins you installed, to Claude Code, Codex,
OpenCode and Antigravity. It does not list the ones from a folder the agent reads itself: Claude Code
reads `.claude/skills`, Codex `.agents/skills`, OpenCode both. So Claude Code still gets the skills of `.agents/skills` from Moxxy, and Codex those of
`.claude/skills`, each once.

The desktop Skills view has a **Workspace skills** box with a workspace picker: it shows the chosen
workspace's `.moxxy/skills`, `.claude/skills` and `.agents/skills` (the active workspace until you pick
another). Under it is **Global** (`~/.moxxy/skills`, and `~/.claude/skills`, `~/.agents/skills` when
turned on). Each card from another folder than `~/.moxxy/skills` names its folder. Only
`~/.moxxy/skills` is edited there; the other folders are shown read-only. A skill saved in several
folders is shown once: the copy the agent loads, by the order above. The home `~/.claude/skills` and
`~/.agents/skills` are listed only while they are turned on.

Moxxy ignores files named `._*.md` in both the Skills view and the agent. macOS can create these
files to store metadata when copying a skill. Keep the skill itself in a file such as `design.md`.

A file whose frontmatter fails the limits below is skipped by the agent, and so is a project's link that
leads out of the project; the desktop Skills view lists both with the reason. `allowed-tools` may be a list or one string (`Read Grep`, `Read, Bash(git:*)`),
as the Agent Skills format writes it. `triggers` and `tags` may be a list or one string too. Fields
Moxxy does not know, such as `metadata:` with fields of its own, are left alone.

## Frontmatter

```yaml
---
name: <kebab-case slug, lowercase letters/numbers/hyphens, aim for <=60 chars, hard limit 120>
description: <one sentence, aim for <=120 chars, hard limit 1024 — the router shows this to the model>
triggers: [<2-5 short phrases the user might say>]
allowed-tools: [<tool names the model needs>]
---
```

## Body

The body is the instructions. Keep it under 30 lines. Numbered steps preferred.

Good:

```md
1. Read the file with Read.
2. Identify the largest exported function.
3. Edit it into two smaller pieces.
4. Run `pnpm typecheck` to confirm.
```

Bad: prose paragraphs that re-explain things the model already knows.

## Self-creation

The agent can author skills for itself. When a user prompt matches no existing skill, the loop invokes the built-in `synthesize_skill` tool: the model drafts a skill, the user approves via the permission prompt, the file lands in `~/.moxxy/skills/<slug>.md`, and the registry hot-reloads. Next time you say something similar, the agent routes through the structured skill.

You can disable auto-synthesis in `moxxy.config.ts`:

```ts
import { defineConfig } from '@moxxy/config';

export default defineConfig({
  plugins: {
    '@moxxy/synthesize-skill': { enabled: false },
  },
});
```
