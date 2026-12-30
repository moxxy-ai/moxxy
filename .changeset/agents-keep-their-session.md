---
'@moxxy/sdk': minor
'@moxxy/cli': patch
---

A conversation goes on in the agent's own session whenever that session can still be opened. When it is gone, one sentence in the chat says so and the agent goes on with the whole conversation; when it cannot be opened right now, Moxxy asks whether to try again or to start a new one.

For plugin authors: an agent connection yields `session_replaced` with a `notice` for the chat (`agentSessionReplacedNotice` reads it from an event), asks under `SESSION_QUESTION_ID`, and finds `unattended` in the request of a turn that a schedule, a webhook or a workflow started.
