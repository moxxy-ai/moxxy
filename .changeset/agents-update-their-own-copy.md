---
'@moxxy/sdk': minor
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

Updating an agent goes through the tool that installed it, in the folders that tool really uses, so the copy you work with is the one that changes. That holds for pnpm too, whose newer versions keep commands in another folder. After an update that ended with an error Moxxy looks at the agent and says whether the old version still works, the new one does, or it has to be installed again. A copy installed by hand, or with a tool Moxxy does not know, is left to you, and Moxxy says that this is why and what to do.

An agent that is on this computer and does not start says so on its card, in Settings, in the first-run question, in `moxxy agents` and in `moxxy doctor`, each with what brings it back: an update, an install, or the step that is yours. OpenCode from bun is updated together with its install script.

For plugin authors: `AgentCliReport` has `repair`, which says what brings back an agent that does not start.
