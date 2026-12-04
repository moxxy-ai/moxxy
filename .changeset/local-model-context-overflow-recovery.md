---
'@moxxy/sdk': minor
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

A long request no longer stops at the context window: Moxxy forecasts the size of every request (instructions, tool definitions and history, calibrated by the provider's last measurement), summarizes the finished steps of the running turn when it would not fit, trusts the sizes a server reports when it rejects one, and retries only a request that really got smaller. Fixes local models such as KERN at 64K dying at 65 663 / 65 536 tokens. The desktop context gauge tells the last measured size, the forecast of the next request and the rejected sizes apart.
