---
'@moxxy/plugin-provider-acp': patch
'@moxxy/agent-connection-kit': patch
---

With OpenCode, the screenshots of Computer Use and Moxxy Browser are now temporary too. OpenCode runs Moxxy's tools inside its own `execute` tool and reports their pictures a second time; that copy was kept as an ordinary picture, so every screenshot file of the turn stayed on disk and in Media. A copy of a working screenshot is now working too, so after a finished turn only the newest one is left, as with Claude Code and Codex.
