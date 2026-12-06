---
'@moxxy/sdk': minor
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

A long request no longer stops at the context window: Moxxy sizes every request the way Codex does (the provider's last count plus an estimate of only what was added since), summarizes the finished steps of the running turn once it passes 90% of the usable window, trusts the sizes a server reports when it rejects one, and retries only a request that really got smaller. Fixes local models such as KERN at 64K dying at 65 663 / 65 536 tokens. The desktop context gauge tells the last measured size, the forecast of the next request and the rejected sizes apart.

Switching Auto-approve during a turn preserves the full user request through compaction. When an older turn is summarized first, the loop can still shorten the running turn's completed steps before sending its next request.
