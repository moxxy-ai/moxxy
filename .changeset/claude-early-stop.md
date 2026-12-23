---
'@moxxy/plugin-provider-claude-code': patch
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

Stop works on Claude Code from the first moment. Pressed while Claude was still starting, or reading the turns it missed on another agent, it ended only that step: Claude then took up the message and ran it to the end, and pressing Stop again did nothing.
