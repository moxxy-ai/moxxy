---
'@moxxy/sdk': minor
'@moxxy/core': minor
'@moxxy/config': patch
'@moxxy/desktop-host': patch
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

A project's skills come from that project. A link in its `.moxxy/skills`, `.claude/skills` or `.agents/skills` leads only inside the project, and its `moxxy.config.yaml` names only skill folders of the project. A new skill for the project is saved inside it. Your own folders work as before: a link in `~/.moxxy/skills` can lead to another folder, and `skills.extraDirs` in `~/.moxxy/config.yaml` can name any folder. The desktop Skills view says when a workspace skill is a link out of the workspace.

For plugin authors: `discoverSkills` and `startSkillDiscovery` take `cwd`, and `@moxxy/sdk/server` gains `projectFolder`, `repositoryRoot`, `isInsideFolder`, `leadsInto` and `staysInFolder`.
