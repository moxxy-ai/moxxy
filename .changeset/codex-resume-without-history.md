---
"@moxxy/plugin-provider-codex-agent": patch
"@moxxy/cli": patch
---

Codex no longer sends a conversation's whole history back to Moxxy when it opens an earlier thread (after a restart, a switch from another agent, or a change of tools), so a very long Codex conversation no longer ends in "runner disconnected" from running out of memory. Codex still keeps and uses the whole thread.
