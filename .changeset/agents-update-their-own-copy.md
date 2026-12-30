---
'@moxxy/cli': patch
---

Updating an agent goes through the tool that installed it, in the folders that tool really uses, so the copy you work with is the one that changes. That holds for pnpm too, whose newer versions keep commands in another folder. After an update that ended with an error Moxxy looks at the agent and says whether the old version still works, the new one does, or it has to be installed again. A copy installed by hand, or with a tool Moxxy does not know, is left to you, and Moxxy says that this is why and what to do.

OpenCode from bun is updated together with its install script.
